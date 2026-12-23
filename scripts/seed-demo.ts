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
import type { AccountsFeeStatus, ArrearSubject, Bench, ExamSubject, Seat } from "../src/lib/data-store";

const EXAM_ID = 1;
const CLEARED: AccountsFeeStatus = { collegeFees: "No Due", hostelFees: "N/A", busFees: "No Due", fine: "Paid" };
const DUES: AccountsFeeStatus = { collegeFees: "Pending", hostelFees: "No Due", busFees: "N/A", fine: "Pending" };

type Step = "review" | "cleared" | "approved" | "rejected" | "issued";
type DemoApplication = { usn: string; step: Step; fees: AccountsFeeStatus; note?: string; arrears?: ArrearSubject[] };

const NEW_STUDENTS = [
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

const SEATS = [
  ["1RV22CS001", "1RV22EC019"], ["1RV22IS006", "1RV22CS014"], ["1RV22CS031", "1RV22CS099"],
  ["1RV22CS029", "1RV22CS045"], ["1RV22CS052", "1RV22CS070"], ["1RV22CS088", "1RV22CS095"],
];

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

  // 1. Timetable: first paper today, same gaps between papers
  const exam = await dataStore.getExaminationById(EXAM_ID);
  if (!exam) throw new Error(`Examination ${EXAM_ID} not found`);
  const first = exam.subjects.map((s) => s.examDate).sort()[0];
  const shift = Math.round((Date.parse(today) - Date.parse(first)) / DAY);
  const move = (list: ExamSubject[]) => list.map((s) => ({ ...s, examDate: addDays(s.examDate, shift) }));
  if (shift !== 0) {
    const saved = await dataStore.updateExamination(EXAM_ID, {
      startDate: today,
      endDate: addDays(exam.endDate, shift),
      subjects: move(exam.subjects),
    });
    if (!saved) throw new Error("Could not move the timetable");
    for (const t of (await dataStore.getHallTickets()).filter((t) => t.examinationId === EXAM_ID)) {
      const { error } = await supabase.from("hall_tickets").update({ subjects: move(t.subjects) }).eq("id", t.id);
      if (error) throw error;
    }
  }
  await dataStore.createBroadcast({
    examinationId: EXAM_ID,
    semester: 4,
    title: "IV Semester Hall Ticket Applications Open",
    description: "Verify your registered subjects, report any arrears, and upload your fee receipt.",
    deadline: addDays(today, 7),
    academicYear: exam.academicYear,
    actorId: staff,
  });

  // 2. Students
  for (const s of NEW_STUDENTS) {
    if (await dataStore.getStudentByUsn(s.usn)) continue;
    await dataStore.createStudent({
      studentId: `STU-2022-${s.usn.slice(-3)}`,
      usn: s.usn,
      name: s.name,
      dob: "2004-06-15",
      gender: s.gender,
      email: `${s.name.toLowerCase().replace(" ", ".")}@example.com`,
      phone: "+91 00000 00000",
      address: "Mangaluru, Karnataka",
      departmentId: 1,
      courseId: 1,
      semester: 4,
      section: "A",
      academicYear: exam.academicYear,
      photoUrl: null,
      attendancePercentage: s.attendance,
      feeStatus: "Pending",
    });
  }

  // 3. Applications, taken through the same steps as in the app
  for (const demo of APPLICATIONS) {
    const student = await dataStore.getStudentByUsn(demo.usn);
    if (!student) throw new Error(`Student ${demo.usn} not found`);
    if (await dataStore.getApplicationByStudentId(student.id, EXAM_ID)) continue;

    const app = await dataStore.submitExamApplication({
      studentId: student.id,
      examinationId: EXAM_ID,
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

  // 4. Seating for the first paper
  const students = await dataStore.getStudents();
  const branches: Record<number, string> = { 1: "CSE", 2: "ISE", 3: "ECE" };
  const seat = (benchNumber: number, position: "L" | "R", usn?: string): Seat => {
    const student = students.find((s) => s.usn === usn);
    return {
      seatId: `B${benchNumber}-${position}`,
      benchNumber,
      position,
      ...(student && {
        studentId: student.id,
        studentName: student.name,
        usn: student.usn,
        branch: branches[student.departmentId],
        subjectCode: exam.subjects[0].subjectCode,
      }),
    };
  };
  const benches: Bench[] = Array.from({ length: 10 }, (_, i) => ({
    benchNumber: i + 1,
    benchCode: `B-${String(i + 1).padStart(2, "0")}`,
    leftSeat: seat(i + 1, "L", SEATS[i]?.[0]),
    rightSeat: seat(i + 1, "R", SEATS[i]?.[1]),
  }));
  const plan = (await dataStore.getSeatingPlans({ examinationId: EXAM_ID })).find((p) => p.roomName === "Hall C-201");
  await dataStore.saveSeatingPlan({
    id: plan?.id,
    roomName: "Hall C-201",
    examinationId: EXAM_ID,
    examinationName: exam.name,
    examDate: today,
    session: exam.session,
    totalBenches: benches.length,
    benchesPerRow: 2,
    benches,
  });

  console.log(`Showcase data ready. First paper: ${today}`);
  for (const a of await dataStore.getApplications()) {
    console.log(`  ${a.usn}  ${a.studentName.padEnd(20)} ${a.stage}`);
  }
}

main().catch((err) => {
  console.error("Demo seed failed:", err);
  process.exit(1);
});
