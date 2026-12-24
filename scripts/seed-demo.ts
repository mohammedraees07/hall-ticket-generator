/**
 * Prepares the Supabase database for a showcase. Safe to run again: it skips
 * records that exist and moves the timetable so the first paper is today.
 *
 *   npm run demo:seed
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient, type User } from "@supabase/supabase-js";
import type { AccountsFeeStatus, ArrearSubject, Bench, Examination, ExamSubject, Seat } from "../src/lib/data-store";

const EXAM_ID = 1;
const CLEARED: AccountsFeeStatus = { collegeFees: "No Due", hostelFees: "N/A", busFees: "No Due", fine: "Paid" };
const DUES: AccountsFeeStatus = { collegeFees: "Pending", hostelFees: "No Due", busFees: "N/A", fine: "Pending" };

type Step = "review" | "cleared" | "approved" | "rejected" | "issued";
type NewStudent = { usn: string; name: string; gender: string; attendance: number; branch?: string; semester?: number };
type DemoApplication = { usn: string; step: Step; fees: AccountsFeeStatus; note?: string; arrears?: ArrearSubject[] };

const NEW_STUDENTS: NewStudent[] = [
  { usn: "1RV22CS029", name: "Rahul Sharma", gender: "Male", attendance: 61 },
  { usn: "1RV22CS045", name: "Divya Suresh", gender: "Female", attendance: 83 },
  { usn: "1RV22CS052", name: "Tanvi Hegde", gender: "Female", attendance: 91 },
  { usn: "1RV22CS070", name: "Manoj Kumar", gender: "Male", attendance: 78 },
  { usn: "1RV22CS088", name: "Arjun Reddy", gender: "Male", attendance: 70 },
  { usn: "1RV22CS095", name: "Neha Kulkarni", gender: "Female", attendance: 94 },
];

// Ayaan (1RV22CS099) is left out on purpose, to demonstrate the whole flow live
const APPLICATIONS: DemoApplication[] = [
  { usn: "1RV22EC019", step: "issued", fees: CLEARED },
  { usn: "1RV22CS052", step: "issued", fees: CLEARED, arrears: [{ subjectCode: "CS301", subjectName: "Data Structures & Applications" }] },
  { usn: "1RV22CS095", step: "issued", fees: CLEARED },
  { usn: "1RV22CS070", step: "cleared", fees: CLEARED },
  { usn: "1RV22CS031", step: "cleared", fees: CLEARED },
  { usn: "1RV22CS088", step: "approved", fees: CLEARED, note: "Attendance condoned on medical grounds" },
  { usn: "1RV22CS029", step: "rejected", fees: CLEARED, note: "Attendance shortage without a valid reason" },
  { usn: "1RV22CS045", step: "review", fees: DUES },
];

const CSE_SEATS = [
  ["1RV22CS001", "1RV22EC019"], ["1RV22IS006", "1RV22CS014"], ["1RV22CS031", "1RV22CS099"],
  ["1RV22CS029", "1RV22CS045"], ["1RV22CS052", "1RV22CS070"], ["1RV22CS088", "1RV22CS095"],
];

// Papers per branch, in timetable order. CSE semester 4 already exists.
const PAPERS: Record<number, Record<string, [string, string][]>> = {
  4: {
    ISE: [["IS401", "Computer Networks & Security"], ["IS402", "Software Engineering"], ["IS403", "Web Technologies"]],
    ECE: [["EC401", "Digital Signal Processing"], ["EC402", "Microcontrollers"], ["EC403", "Communication Systems"]],
    MECH: [["ME401", "Applied Thermodynamics"], ["ME402", "Fluid Mechanics"], ["ME403", "Machine Design"]],
    MBA: [["MB401", "Strategic Management"], ["MB402", "Business Analytics"], ["MB403", "Operations Management"]],
  },
  2: {
    CSE: [["CS201", "Data Structures in C"], ["CS202", "Discrete Mathematics"], ["CS203", "Digital Logic Design"]],
    ISE: [["IS201", "Object Oriented Programming"], ["IS202", "Discrete Structures"], ["IS203", "Computer Organization"]],
    ECE: [["EC201", "Network Analysis"], ["EC202", "Electronic Devices"], ["EC203", "Signals & Systems"]],
    MECH: [["ME201", "Engineering Mechanics"], ["ME202", "Material Science"], ["ME203", "Manufacturing Processes"]],
    MBA: [["MB201", "Marketing Management"], ["MB202", "Financial Management"], ["MB203", "Human Resource Management"]],
  },
};

// [name, gender, attendance, step]. Semester 4 has four students per branch, semester 2 has three.
const BRANCH_STUDENTS: Record<number, Record<string, [string, string, number, Step][]>> = {
  4: {
    ISE: [["Sneha Rao", "Female", 90, "issued"], ["Vikram Shetty", "Male", 82, "cleared"], ["Pooja Bhat", "Female", 87, "cleared"], ["Nikhil Gowda", "Male", 80, "review"]],
    ECE: [["Aditya Pai", "Male", 88, "cleared"], ["Kavya Nayak", "Female", 93, "cleared"], ["Suhas Acharya", "Male", 66, "cleared"], ["Ritika Kamath", "Female", 79, "review"]],
    MECH: [["Farhan Khan", "Male", 86, "issued"], ["Deepak Poojary", "Male", 81, "cleared"], ["Akash Hebbar", "Male", 77, "cleared"], ["Swathi Naik", "Female", 84, "review"]],
    MBA: [["Aisha Siddiqui", "Female", 95, "issued"], ["Rakesh Menon", "Male", 83, "cleared"], ["Shreya Prabhu", "Female", 89, "cleared"], ["Varun Alva", "Male", 71, "cleared"]],
  },
  2: {
    CSE: [["Ananya Kini", "Female", 92, "cleared"], ["Imran Sheikh", "Male", 85, "cleared"], ["Tejas Mallya", "Male", 78, "review"]],
    ISE: [["Megha Shenoy", "Female", 88, "cleared"], ["Rohit Bangera", "Male", 69, "cleared"], ["Zoya Fathima", "Female", 91, "review"]],
    ECE: [["Karthik Udupa", "Male", 84, "cleared"], ["Nisha Dsouza", "Female", 90, "cleared"], ["Pranav Baliga", "Male", 76, "review"]],
    MECH: [["Yash Salian", "Male", 80, "cleared"], ["Lavanya Kotian", "Female", 87, "cleared"], ["Sameer Ansari", "Male", 82, "review"]],
    MBA: [["Harshita Jain", "Female", 94, "cleared"], ["Arnav Kapoor", "Male", 79, "cleared"], ["Diya Fernandes", "Female", 86, "review"]],
  },
};
const USN_CODE: Record<string, string> = { CSE: "CS", ISE: "IS", ECE: "EC", MECH: "ME", MBA: "MB" };

const seatedByExam: Record<number, string[]> = { 4: CSE_SEATS.flat(), 2: [] };
for (const [semester, branches] of Object.entries(BRANCH_STUDENTS)) {
  for (const [branch, list] of Object.entries(branches)) {
    list.forEach(([name, gender, attendance, step], i) => {
      const usn = `1RV${semester === "4" ? 22 : 23}${USN_CODE[branch]}${101 + i}`;
      NEW_STUDENTS.push({ usn, name, gender, attendance, branch, semester: Number(semester) });
      APPLICATIONS.push({ usn, step, fees: step === "review" ? DUES : CLEARED });
      seatedByExam[Number(semester)].push(usn);
    });
  }
}

// Students with their own login, for testing issue and notifications. The ones
// without a step have not applied yet, so the whole flow can be tried.
const LOGIN_STUDENTS: { usn: string; name: string; gender: string; attendance: number; branch: string; email: string; step?: Step }[] = [
  { usn: "1RV22CS201", name: "Faizan Ali", gender: "Male", attendance: 89, branch: "CSE", email: "faizan.student@pace.ac.in", step: "cleared" },
  { usn: "1RV22IS201", name: "Nandini Rai", gender: "Female", attendance: 92, branch: "ISE", email: "nandini.student@pace.ac.in", step: "cleared" },
  { usn: "1RV22EC201", name: "Joel Pinto", gender: "Male", attendance: 84, branch: "ECE", email: "joel.student@pace.ac.in", step: "cleared" },
  { usn: "1RV22ME201", name: "Chaitra Gowda", gender: "Female", attendance: 87, branch: "MECH", email: "chaitra.student@pace.ac.in" },
  { usn: "1RV22MB201", name: "Ibrahim Shaikh", gender: "Male", attendance: 90, branch: "MBA", email: "ibrahim.student@pace.ac.in" },
];
for (const { step, email: _email, ...student } of LOGIN_STUDENTS) {
  NEW_STUDENTS.push({ ...student, semester: 4 });
  if (step) APPLICATIONS.push({ usn: student.usn, step, fees: CLEARED });
  seatedByExam[4].push(student.usn);
}

const DAY = 86400000;
const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env");
  const supabase = createClient(url, key, { auth: { persistSession: false } });

  // The store's disk fallback writes to the working directory: keep it away from the project
  process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "hall-ticket-demo-")));
  fs.writeFileSync("exam-applications.json", "[]");
  fs.writeFileSync("exam-hall-tickets.json", "[]");
  fs.writeFileSync("exam-broadcasts.json", "[]");
  const { dataStore } = await import("../src/lib/data-store");
  const { getTodayIst } = await import("../src/lib/utils");
  const { subjectsForDepartment } = await import("../src/lib/exam-subjects");
  const today = getTodayIst();

  const { data: auth, error: authError } = await supabase.auth.admin.listUsers();
  if (authError) throw authError;
  const userWithRole = (role: string) => {
    const found = (auth.users as User[]).find((u) => u.app_metadata?.role === role);
    if (!found) throw new Error(`No ${role} login exists`);
    return found.id;
  };
  const staff = userWithRole("STAFF");
  const accounts = userWithRole("ACCOUNTS");
  const principal = userWithRole("PRINCIPAL");

  // 1. Courses and subjects for every branch
  const departments = await dataStore.getDepartments();
  const departmentOf = (code: string) => {
    const found = departments.find((d) => d.code === code);
    if (!found) throw new Error(`Department ${code} not found`);
    return found;
  };
  if (!(await dataStore.getCourses()).some((c) => c.departmentId === departmentOf("MECH").id)) {
    await dataStore.createCourse({ name: "B.Tech Mechanical Engineering", code: "BT-MECH", departmentId: departmentOf("MECH").id, duration: 4 });
  }
  const courses = await dataStore.getCourses();
  const courseOf = (code: string) => {
    const found = courses.find((c) => c.departmentId === departmentOf(code).id);
    if (!found) throw new Error(`No course for ${code}`);
    return found;
  };
  const knownCodes = new Set((await dataStore.getSubjects()).map((s) => s.code));
  for (const [semester, branches] of Object.entries(PAPERS)) {
    for (const [branch, papers] of Object.entries(branches)) {
      for (const [code, name] of papers) {
        if (knownCodes.has(code)) continue;
        await dataStore.createSubject({
          code, name, courseId: courseOf(branch).id, departmentId: departmentOf(branch).id, semester: Number(semester), credits: 4,
        });
      }
    }
  }
  const catalogue = await dataStore.getSubjects();

  // 2. Timetables: first paper today, then one every three days, for all branches at once
  const timetable = (semester: number, room: string): ExamSubject[] =>
    Object.values(PAPERS[semester]).flatMap((papers) =>
      papers.map(([subjectCode, subjectName], i) => ({
        subjectCode, subjectName, examDate: addDays(today, i * 3), startTime: "09:30", endTime: "12:30", room,
      }))
    );

  const main4 = await dataStore.getExaminationById(EXAM_ID);
  if (!main4) throw new Error(`Examination ${EXAM_ID} not found`);
  const first = main4.subjects.map((s) => s.examDate).sort()[0];
  const shift = Math.round((Date.parse(today) - Date.parse(first)) / DAY);
  const added = timetable(4, "Hall C-201");
  const kept = main4.subjects
    .filter((s) => !added.some((a) => a.subjectCode === s.subjectCode))
    .map((s) => ({ ...s, examDate: addDays(s.examDate, shift) }));
  const exam4 = await dataStore.updateExamination(EXAM_ID, {
    startDate: today, endDate: addDays(main4.endDate, shift), subjects: [...kept, ...added],
  });

  const second = {
    name: "II Semester End Semester Regular Examinations",
    examType: main4.examType, semester: 2, academicYear: main4.academicYear, center: main4.center, session: main4.session,
    description: "Main theory examinations for second semester students.",
    startDate: today, endDate: addDays(today, 12), status: "Published" as const, subjects: timetable(2, "Hall W-102"),
  };
  const existing2 = (await dataStore.getExaminations()).find((e) => e.name === second.name);
  const exam2 = existing2
    ? await dataStore.updateExamination(existing2.id, second)
    : await dataStore.createExamination(second);
  if (!exam4 || !exam2) throw new Error("Could not save the timetables");
  const examOf: Record<number, Examination> = { 4: exam4, 2: exam2 };

  // Issued tickets carry their own copy of the timetable
  for (const t of await dataStore.getHallTickets()) {
    const exam = [exam4, exam2].find((e) => e.id === t.examinationId);
    if (!exam) continue;
    const arrears = t.subjects
      .filter((s) => !exam.subjects.some((e) => e.subjectCode === s.subjectCode))
      .map((s) => ({ ...s, examDate: exam.endDate }));
    const { error } = await supabase
      .from("hall_tickets")
      .update({ subjects: [...subjectsForDepartment(exam.subjects, catalogue, t.department), ...arrears] })
      .eq("id", t.id);
    if (error) throw error;
  }

  for (const [semester, label] of [[4, "IV"], [2, "II"]] as const) {
    await dataStore.createBroadcast({
      examinationId: examOf[semester].id,
      semester,
      title: `${label} Semester Hall Ticket Applications Open`,
      description: "Check your subjects, report any arrears, and upload your fee receipt.",
      deadline: addDays(today, 7),
      academicYear: main4.academicYear,
      actorId: staff,
    });
  }

  // 3. Students
  for (const s of NEW_STUDENTS) {
    if (await dataStore.getStudentByUsn(s.usn)) continue;
    const branch = s.branch || "CSE";
    await dataStore.createStudent({
      studentId: s.branch ? `STU-${s.usn.slice(3)}` : `STU-2022-${s.usn.slice(-3)}`,
      usn: s.usn,
      name: s.name,
      dob: s.semester === 2 ? "2005-06-15" : "2004-06-15",
      gender: s.gender,
      email: `${s.name.toLowerCase().replace(" ", ".")}@example.com`,
      phone: "+91 00000 00000",
      address: "Mangaluru, Karnataka",
      departmentId: departmentOf(branch).id,
      courseId: courseOf(branch).id,
      semester: s.semester || 4,
      section: "A",
      academicYear: main4.academicYear,
      photoUrl: null,
      attendancePercentage: s.attendance,
      feeStatus: "Pending",
    });
  }

  // 4. Applications, taken through the same steps as in the app
  for (const demo of APPLICATIONS) {
    const student = await dataStore.getStudentByUsn(demo.usn);
    if (!student) throw new Error(`Student ${demo.usn} not found`);
    const examId = examOf[student.semester].id;
    if (await dataStore.getApplicationByStudentId(student.id, examId)) continue;

    const app = await dataStore.submitExamApplication({
      studentId: student.id,
      examinationId: examId,
      photoUrl: student.photoUrl,
      subjectsConfirmed: true,
      arrears: demo.arrears || [],
      actorId: staff,
    });
    await dataStore.updateAccountsFeeStatus(app.id, demo.fees, accounts);
    if (demo.step === "approved") {
      await dataStore.updatePrincipalApproval(app.id, { status: "Approved", fineWaiverNote: demo.note }, principal);
    } else if (demo.step === "rejected") {
      await dataStore.updatePrincipalApproval(app.id, { status: "Rejected", rejectionReason: demo.note }, principal);
    } else if (demo.step === "issued") {
      await dataStore.issueHallTicketForApplication(app.id);
    }
  }

  // 5. Seating for the first paper of each examination
  const students = await dataStore.getStudents();
  const seatFor = (exam: Examination, benchNumber: number, position: "L" | "R", usn?: string): Seat => {
    const student = students.find((s) => s.usn === usn);
    if (!student) return { seatId: `B${benchNumber}-${position}`, benchNumber, position };
    return {
      seatId: `B${benchNumber}-${position}`,
      benchNumber,
      position,
      studentId: student.id,
      studentName: student.name,
      usn: student.usn,
      branch: departments.find((d) => d.id === student.departmentId)?.code,
      subjectCode: subjectsForDepartment(exam.subjects, catalogue, student.department).find((s) => s.examDate === today)?.subjectCode,
    };
  };
  for (const [semester, roomName] of [[4, "Hall C-201"], [2, "Hall W-102"]] as const) {
    const exam = examOf[semester];
    const seated = seatedByExam[semester];
    const benches: Bench[] = Array.from({ length: Math.ceil(seated.length / 2) + 2 }, (_, i) => ({
      benchNumber: i + 1,
      benchCode: `B-${String(i + 1).padStart(2, "0")}`,
      leftSeat: seatFor(exam, i + 1, "L", seated[i * 2]),
      rightSeat: seatFor(exam, i + 1, "R", seated[i * 2 + 1]),
    }));
    const plan = (await dataStore.getSeatingPlans({ examinationId: exam.id })).find((p) => p.roomName === roomName);
    await dataStore.saveSeatingPlan({
      id: plan?.id,
      roomName,
      examinationId: exam.id,
      examinationName: exam.name,
      examDate: today,
      session: exam.session,
      totalBenches: benches.length,
      benchesPerRow: 2,
      benches,
    });
  }

  // 6. Student logins. No password is set here: run "npm run demo:passwords -- students"
  for (const s of LOGIN_STUDENTS) {
    if ((auth.users as User[]).some((u) => u.email === s.email)) continue;
    const student = await dataStore.getStudentByUsn(s.usn);
    if (!student) throw new Error(`Student ${s.usn} not found`);
    const { error } = await supabase.auth.admin.createUser({
      email: s.email,
      email_confirm: true,
      app_metadata: { role: "STUDENT", studentId: student.id, usn: s.usn, name: s.name },
      user_metadata: { name: s.name },
    });
    if (error) throw error;
    console.log(`Created login ${s.email}`);
  }

  console.log(`Showcase data ready. First paper: ${today}`);
  for (const a of await dataStore.getApplications()) {
    console.log(`  ${a.branch.padEnd(5)} sem ${a.semester}  ${a.usn}  ${a.studentName.padEnd(20)} ${a.stage}`);
  }
}

main().catch((err) => {
  console.error("Demo seed failed:", err);
  process.exit(1);
});
