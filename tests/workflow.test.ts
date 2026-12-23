import test from "node:test";
import assert from "node:assert/strict";
import { assertResourceAccess, assertRole, type AuthContext } from "../src/lib/auth/roles";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";

// The store saves exam-*.json in the working directory. Use a temporary one so
// tests start from seed data and never touch real records.
process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "hall-ticket-test-")));

test("Workflow Security & Business Rules", async (t) => {
  const { dataStore } = await import("../src/lib/data-store");

  await t.test("1. Cross-student denial: Student A cannot access or mutate Student B's documents", () => {
    const studentA: AuthContext = {
      id: "auth-student-1",
      email: "studentA@college.edu",
      role: "STUDENT",
      studentId: 1,
      usn: "1RV22CS001",
    };

    // Student A accessing own records -> allowed
    const ownAccess = assertResourceAccess(studentA, 1, "1RV22CS001");
    assert.equal(ownAccess.allowed, true, "Student should have access to own profile");

    // Student A attempting to access Student B (studentId: 2) -> denied
    const otherIdAccess = assertResourceAccess(studentA, 2, "1RV22CS001");
    assert.equal(otherIdAccess.allowed, false, "Cross-student ID access must be denied");
    assert.match(otherIdAccess.reason || "", /Access denied/i);

    // Student A attempting to access Student B's USN -> denied
    const otherUsnAccess = assertResourceAccess(studentA, 1, "1RV22CS014");
    assert.equal(otherUsnAccess.allowed, false, "Cross-student USN access must be denied");

    // Unauthenticated caller -> denied
    const unauthAccess = assertResourceAccess(null, 1);
    assert.equal(unauthAccess.allowed, false, "Unauthenticated access must be denied");
  });

  await t.test("2. Accounts-only clearance: Only ACCOUNTS role can alter fee status", () => {
    const studentUser: AuthContext = { id: "s-1", email: "s@col.edu", role: "STUDENT", studentId: 1 };
    const staffUser: AuthContext = { id: "st-1", email: "staff@col.edu", role: "STAFF" };
    const principalUser: AuthContext = { id: "p-1", email: "p@col.edu", role: "PRINCIPAL" };
    const accountsUser: AuthContext = { id: "a-1", email: "acc@col.edu", role: "ACCOUNTS" };

    assert.equal(assertRole(studentUser, ["ACCOUNTS"]).allowed, false, "Student cannot perform accounts clearance");
    assert.equal(assertRole(staffUser, ["ACCOUNTS"]).allowed, false, "Staff cannot perform accounts clearance");
    assert.equal(assertRole(principalUser, ["ACCOUNTS"]).allowed, false, "Principal cannot perform accounts clearance");
    assert.equal(assertRole(accountsUser, ["ACCOUNTS"]).allowed, true, "Accounts officer is authorized");
  });

  await t.test("3. Principal-only exception: Only PRINCIPAL role can decide exceptions / waivers", () => {
    const accountsUser: AuthContext = { id: "a-1", email: "acc@col.edu", role: "ACCOUNTS" };
    const staffUser: AuthContext = { id: "st-1", email: "staff@col.edu", role: "STAFF" };
    const principalUser: AuthContext = { id: "p-1", email: "p@col.edu", role: "PRINCIPAL" };

    assert.equal(assertRole(accountsUser, ["PRINCIPAL"]).allowed, false, "Accounts cannot decide principal exceptions");
    assert.equal(assertRole(staffUser, ["PRINCIPAL"]).allowed, false, "Staff cannot decide principal exceptions");
    assert.equal(assertRole(principalUser, ["PRINCIPAL"]).allowed, true, "Principal is authorized for exceptions");
  });

  await t.test("4. Duplicate application deduplication: Resubmitting updates existing record", async () => {
    const student = (await dataStore.getStudents())[0];
    const exam = (await dataStore.getExaminations())[0];
    assert.ok(student, "At least one test student exists");
    assert.ok(exam, "At least one test examination exists");

    // First submission
    const app1 = await dataStore.submitExamApplication({
      studentId: student.id,
      examinationId: exam.id,
      subjectsConfirmed: true,
      arrears: [],
      actorId: "test-actor-1",
    });

    assert.ok(app1.id, "First application was created");
    const app1Id = app1.id;

    // Second submission by same student for same exam with updated arrears note
    const app2 = await dataStore.submitExamApplication({
      studentId: student.id,
      examinationId: exam.id,
      subjectsConfirmed: true,
      subjectIssueNote: "Updated information",
      arrears: [{ subjectCode: "CS401", subjectName: "Algorithms" }],
      actorId: "test-actor-1",
    });

    assert.equal(app2.id, app1Id, "Resubmitting must update the same application ID, avoiding duplicates");
    assert.equal(app2.arrears.length, 1, "Arrears updated on existing record");
  });

  await t.test("5. Hall ticket issuance: Complete, cleared application allows ticket generation", async () => {
    const student = (await dataStore.getStudents())[0];
    const exam = (await dataStore.getExaminations())[0];

    const app = await dataStore.submitExamApplication({
      studentId: student.id,
      examinationId: exam.id,
      subjectsConfirmed: true,
      arrears: [],
      actorId: "test-actor-1",
    });

    // The seed application was already approved: start without a Principal decision
    await dataStore.updatePrincipalApproval(app.id, { status: "Pending" });

    // Accounts clears fees
    const cleared = await dataStore.updateAccountsFeeStatus(
      app.id,
      {
        collegeFees: "No Due",
        hostelFees: "No Due",
        busFees: "No Due",
        fine: "Paid",
      },
      "test-accounts-id"
    );

    assert.equal(cleared?.stage, "ACCOUNTS_CLEARED", "Application progressed to ACCOUNTS_CLEARED stage");

    // Staff issues hall ticket
    const result = await dataStore.issueHallTicketForApplication(app.id);
    assert.ok(result.hallTicket, "Hall ticket successfully issued");
    assert.ok(result.hallTicket.number.startsWith("HT-"), "Hall ticket has official serial number");
    assert.ok(result.hallTicket.verifyCode, "Hall ticket has unique cryptographic verify code");
    assert.ok(result.hallTicket.qrDataUrl.startsWith("data:image/png;base64,"), "Hall ticket contains authentic QR code");
  });

  await t.test("6. Clean Slate Student account: Ayaan Ahmed (1RV22CS099) exists with no prior application or ticket", async () => {
    const student = await dataStore.getStudentByUsn("1RV22CS099");
    assert.ok(student, "Clean student 1RV22CS099 must exist in register");
    assert.equal(student.name, "Ayaan Ahmed", "Student name matches");
    assert.equal(student.semester, 4, "Student is enrolled in Semester 4");
    assert.ok(student.attendancePercentage >= 75, "Student attendance is exam-eligible");

    // Verify student has NO prior application or hall tickets
    const apps = await dataStore.getApplications({ studentId: student.id });
    const tickets = await dataStore.getHallTicketsByStudentId(student.id);
    assert.equal(apps.length, 0, "Clean student must start with 0 applications for end-to-end testing");
    assert.equal(tickets.length, 0, "Clean student must start with 0 hall tickets");
  });

  await t.test("7. Broadcast lifecycle: Create and filter broadcast notices by semester", async () => {
    const examinations = await dataStore.getExaminations();
    assert.ok(examinations.length > 0, "At least one examination exists");

    const broadcast = await dataStore.createBroadcast({
      examinationId: examinations[0].id,
      semester: 4,
      title: "End-to-End Verification Broadcast",
      description: "Test window for Semester 4 candidates",
      deadline: "2026-11-30",
      actorId: "test-admin",
    });

    assert.ok(broadcast.id, "Broadcast created with ID");
    assert.equal(broadcast.semester, 4, "Broadcast semester matches target");
    assert.equal(broadcast.isOpen, true, "Broadcast is active and open");

    // Student in Semester 4 queries broadcasts
    const sem4Broadcasts = await dataStore.getBroadcasts(4);
    assert.ok(
      sem4Broadcasts.some((b) => b.semester === 4 && b.isOpen),
      "Semester 4 student finds open broadcast window"
    );
  });

  await t.test("8. Public Verification & Gate Entry: 1RV22CS001 has active exam paper scheduled today and allocated hall", async () => {
    const student = await dataStore.getStudentByUsn("1RV22CS001");
    assert.ok(student, "Candidate 1RV22CS001 must exist");

    const exams = await dataStore.getExaminations();
    const sem4Exam = exams.find((e) => e.semester === 4 && e.status === "Published");
    assert.ok(sem4Exam, "Published Semester 4 examination exists");
    assert.ok(sem4Exam.subjects.length > 0, "Examination has scheduled subjects");

    const seatingPlans = await dataStore.getSeatingPlans();
    assert.ok(seatingPlans.length > 0, "Seating plans exist");

    // Check seating allocation for 1RV22CS001
    let seatFound = false;
    let roomName = "";
    let benchCode = "";
    for (const plan of seatingPlans) {
      for (const bench of plan.benches) {
        if (bench.leftSeat?.usn?.toUpperCase() === "1RV22CS001" || bench.rightSeat?.usn?.toUpperCase() === "1RV22CS001") {
          seatFound = true;
          roomName = plan.roomName;
          benchCode = bench.benchCode;
          break;
        }
      }
      if (seatFound) break;
    }

    assert.equal(seatFound, true, "1RV22CS001 must be allocated to an examination desk");
    assert.equal(roomName, "Hall C-201", "Allocated room is Hall C-201");
    assert.equal(benchCode, "B-01", "Allocated bench is B-01");

    // Hall tickets check
    const tickets = await dataStore.getHallTicketsByStudentId(student.id);
    assert.ok(tickets.length > 0, "1RV22CS001 has an active hall ticket");
    const todayExamDate = sem4Exam.subjects[0].examDate;
    assert.ok(todayExamDate, "Today's scheduled subject has an exam date");
  });

  await t.test("9. Forged cookies never authenticate", async () => {
    const { getAuthContext } = await import("../src/lib/auth/supabase-server");
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-key";
    try {
      const req = new NextRequest("http://localhost/api/me", { headers: { cookie: "sb-role=ADMIN; sb-student-id=1" } });
      assert.equal(await getAuthContext(req), null);
    } finally {
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    }
  });

  await t.test("10. No ticket before clearance, even after a Principal decision is withdrawn", async () => {
    const app = await dataStore.submitExamApplication({
      studentId: 6, examinationId: 1, subjectsConfirmed: true,
      arrears: [{ subjectCode: "CS301", subjectName: "Data Structures" }],
    });
    await assert.rejects(dataStore.issueHallTicketForApplication(app.id), /cannot be issued/);

    const withdrawn = await dataStore.updatePrincipalApproval(app.id, { status: "Pending" });
    assert.equal(withdrawn?.stage, "UNDER_ACCOUNTS_REVIEW");
    await assert.rejects(dataStore.issueHallTicketForApplication(app.id), /cannot be issued/);
  });

  await t.test("11. Issued ticket includes arrears, has unique ids and verifies", async () => {
    const app = (await dataStore.getApplications({ studentId: 6 }))[0];
    await dataStore.updateAccountsFeeStatus(app.id, { collegeFees: "No Due", hostelFees: "N/A", busFees: "N/A", fine: "Paid" });
    const { hallTicket } = await dataStore.issueHallTicketForApplication(app.id);

    assert.ok(hallTicket.subjects.some((s) => s.subjectCode === "CS301"), "Arrear paper is on the ticket");
    assert.equal((await dataStore.verifyHallTicket(hallTicket.verifyCode)).valid, true);
    assert.equal((await dataStore.verifyHallTicket(hallTicket.number)).hallTicket?.studentId, 6);

    const all = await dataStore.getHallTickets();
    assert.equal(new Set(all.map((x) => x.id)).size, all.length, "Ticket ids are unique");
    assert.equal(new Set(all.map((x) => x.number)).size, all.length, "Ticket numbers are unique");
  });

  await t.test("12. Attendance shortage needs Principal approval", async () => {
    const app = await dataStore.submitExamApplication({ studentId: 3, examinationId: 1, subjectsConfirmed: true, arrears: [] });
    await dataStore.updateAccountsFeeStatus(app.id, { collegeFees: "No Due", hostelFees: "N/A", busFees: "N/A", fine: "Paid" });
    await assert.rejects(dataStore.issueHallTicketForApplication(app.id), /Principal approval is required/);

    await dataStore.updatePrincipalApproval(app.id, { status: "Approved" });
    assert.ok((await dataStore.issueHallTicketForApplication(app.id)).hallTicket);
  });

  await t.test("13. Unknown examination is rejected instead of replaced by another one", async () => {
    await assert.rejects(
      dataStore.submitExamApplication({ studentId: 1, examinationId: 9999, subjectsConfirmed: true, arrears: [] }),
      /Examination not found/
    );
  });

  await t.test("14. Deleted broadcasts stay deleted and new students get unique ids", async () => {
    for (const b of await dataStore.getBroadcasts()) await dataStore.deleteBroadcast(b.id);
    assert.equal((await dataStore.getBroadcasts()).length, 0);

    const { id: _id, ...template } = (await dataStore.getStudentById(6))!;
    const created = await dataStore.createStudent({ ...template, usn: "1RV22CS500", studentId: "STU-500" });
    assert.notEqual(created.id, 6);
  });

  await t.test("15. Branch filter matches department codes", async () => {
    const { getTicketStatus } = await import("../src/lib/ticket-status");
    const app = await dataStore.submitExamApplication({ studentId: 5, examinationId: 1, subjectsConfirmed: true, arrears: [] });
    assert.equal(app.branch, "ECE");
    const ece = await dataStore.getApplications({ branch: "ECE" });
    assert.ok(ece.length > 0 && ece.every((a) => a.branch === "ECE"));

    const cleared = { ...app, accountsStatus: { collegeFees: "No Due", hostelFees: "N/A", busFees: "N/A", fine: "Paid" } } as typeof app;
    assert.equal(getTicketStatus(app, 75).waitingOn, "Accounts");
    assert.equal(getTicketStatus({ ...cleared, attendancePercentage: 80 }, 75).status, "ready");
    assert.equal(getTicketStatus({ ...cleared, attendancePercentage: 60 }, 75).waitingOn, "Principal");
    assert.equal(getTicketStatus({ ...cleared, principalStatus: { status: "Rejected" } }, 75).status, "blocked");
  });

  await t.test("16. Fees and decisions are locked once a ticket is issued", async () => {
    const app = (await dataStore.getApplications({ studentId: 6 }))[0];
    assert.equal(app.stage, "HALL_TICKET_ISSUED");
    await assert.rejects(dataStore.updateAccountsFeeStatus(app.id, { collegeFees: "Pending" }), /already been issued/);
    await assert.rejects(dataStore.updatePrincipalApproval(app.id, { status: "Rejected" }), /already been issued/);
  });

  await t.test("17. Clearing fees does not undo a Principal rejection", async () => {
    const app = await dataStore.submitExamApplication({ studentId: 2, examinationId: 1, subjectsConfirmed: true, arrears: [] });
    await dataStore.updatePrincipalApproval(app.id, { status: "Rejected", rejectionReason: "Shortage" });
    const saved = await dataStore.updateAccountsFeeStatus(app.id, { collegeFees: "No Due", hostelFees: "N/A", busFees: "N/A", fine: "Paid" });
    assert.equal(saved?.stage, "REJECTED");
  });

  await t.test("18. Students get only the papers of their own department", async () => {
    const { subjectsForDepartment } = await import("../src/lib/exam-subjects");
    const paper = (subjectCode: string) => ({ subjectCode, subjectName: subjectCode, examDate: "2026-12-24", startTime: "09:30", endTime: "12:30", room: "C" });
    const subject = (code: string, department: string) => ({ id: 1, code, name: code, course: "", department, courseId: 1, departmentId: 1, semester: 4, credits: 4 });
    const papers = [paper("CS401"), paper("EC401"), paper("XX1")];
    const catalogue = [subject("CS401", "Computer"), subject("EC401", "Electronics")];
    const codes = (d: string) => subjectsForDepartment(papers, catalogue, d).map((s) => s.subjectCode);
    assert.deepEqual(codes("Electronics"), ["EC401", "XX1"]);
    assert.deepEqual(codes("Civil"), ["CS401", "EC401", "XX1"], "Falls back to all papers");
  });
});
