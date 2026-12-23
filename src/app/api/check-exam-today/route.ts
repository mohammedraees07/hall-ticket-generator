import { NextRequest, NextResponse } from "next/server";
import { dataStore, type Examination, type ExamSubject, type HallTicket } from "@/lib/data-store";
import { subjectsForDepartment } from "@/lib/exam-subjects";
import { getAuthContext } from "@/lib/auth/supabase-server";
import { getTodayIst } from "@/lib/utils";
import { handleApiError, ApiError } from "@/lib/errors/api-error";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const usn = searchParams.get("usn")?.trim();
    const dateParam = searchParams.get("date")?.trim();

    if (!usn) {
      throw new ApiError("Registration Number / USN is required", 400);
    }

    const cleanUsn = usn.toUpperCase();
    const student = await dataStore.getStudentByUsn(cleanUsn);

    if (!student) {
      return NextResponse.json({
        found: false,
        message: `No candidate found matching registration number "${cleanUsn}".`,
      });
    }

    const settings = await dataStore.getSettings();
    const todayStr = dateParam || getTodayIst();

    // A student can hold tickets for several examinations: prefer a valid one
    // with a paper on the check date, then any valid one.
    const exams = await dataStore.getExaminations();
    const hallTickets = await dataStore.getHallTicketsByStudentId(student.id);
    const validTickets = hallTickets.filter((t) => t.status === "Valid");
    const catalogue = await dataStore.getSubjects();
    const papersOf = (exam?: Examination) =>
      subjectsForDepartment(exam?.subjects || [], catalogue, student.department);
    const hasPaperOnDate = (t: HallTicket) =>
      [...papersOf(exams.find((e) => e.id === t.examinationId)), ...(t.subjects || [])].some(
        (s) => s.examDate === todayStr
      );
    const activeTicket = validTickets.find(hasPaperOnDate) || validTickets[0] || hallTickets[0] || null;

    const activeExam = activeTicket
      ? exams.find((e) => e.id === activeTicket.examinationId)
      : exams.find((e) => e.semester === student.semester && e.status === "Published");

    // A Principal-approved exception covers fee dues and attendance shortage
    const applications = await dataStore.getApplications({ studentId: student.id });
    const hasException = applications.some(
      (a) => a.examinationId === activeExam?.id && a.principalStatus.status === "Approved"
    );
    const isFeeCleared = student.feeStatus === "Cleared" || hasException;
    const isAttendanceEligible = student.attendancePercentage >= settings.minAttendance || hasException;
    const isCompliant = isFeeCleared && isAttendanceEligible;

    // Subjects list: Synchronize with live active examination timetable
    let candidateSubjects: ExamSubject[] = [];
    if (activeExam?.subjects && activeExam.subjects.length > 0) {
      candidateSubjects = [...papersOf(activeExam)];
      // If ticket has additional subjects (e.g. Arrears / Backlogs) not in the main exam, merge them
      if (activeTicket?.subjects) {
        for (const tSub of activeTicket.subjects) {
          if (!candidateSubjects.some((s) => s.subjectCode.toUpperCase() === tSub.subjectCode.toUpperCase())) {
            candidateSubjects.push(tSub);
          }
        }
      }
    } else if (activeTicket?.subjects && activeTicket.subjects.length > 0) {
      candidateSubjects = [...activeTicket.subjects];
    }

    // Look for subject scheduled on check date
    const todaySubject = candidateSubjects.find((sub) => sub.examDate === todayStr) || null;

    // Find next upcoming exam if not today
    const upcomingSubjects = candidateSubjects
      .filter((sub) => sub.examDate > todayStr)
      .sort((a, b) => a.examDate.localeCompare(b.examDate));
    const nextExam = upcomingSubjects[0] || null;

    // Check seating plan allocation for bench info
    // Only this examination's plans count, and the plan made for the check date wins
    const seatingPlans = (await dataStore.getSeatingPlans())
      .filter((p) => p.examinationId === activeExam?.id)
      .sort((a, b) => Number(b.examDate === todayStr) - Number(a.examDate === todayStr));
    let seatAllocation: {
      roomName: string;
      benchCode: string;
      position: "Left Seat" | "Right Seat";
    } | null = null;

    for (const plan of seatingPlans) {
      for (const bench of plan.benches) {
        if (bench.leftSeat?.usn?.toUpperCase() === cleanUsn) {
          seatAllocation = {
            roomName: plan.roomName,
            benchCode: bench.benchCode,
            position: "Left Seat",
          };
          break;
        }
        if (bench.rightSeat?.usn?.toUpperCase() === cleanUsn) {
          seatAllocation = {
            roomName: plan.roomName,
            benchCode: bench.benchCode,
            position: "Right Seat",
          };
          break;
        }
      }
      if (seatAllocation) break;
    }

    // Determine allocated room & bench
    const allocatedHall = seatAllocation?.roomName || todaySubject?.room || candidateSubjects[0]?.room || activeTicket?.center || "Hall C-201";
    const allocatedBench = seatAllocation ? `${seatAllocation.benchCode} (${seatAllocation.position})` : (todaySubject ? "General Desk" : "Unassigned Desk");

    // Determine Entry Clearance
    let entryPermitted = false;
    let gateStatus: "PERMITTED" | "NO_EXAM_TODAY" | "BARRED_FEES" | "BARRED_ATTENDANCE" | "NO_TICKET";
    let gatePassMessage = "";

    if (!isFeeCleared) {
      gateStatus = "BARRED_FEES";
      gatePassMessage = "ENTRY DENIED: Semester tuition fee dues are pending. Clearance from Accounts Office required.";
    } else if (!isAttendanceEligible) {
      gateStatus = "BARRED_ATTENDANCE";
      gatePassMessage = `ENTRY DENIED: Attendance shortage (${student.attendancePercentage}% < ${settings.minAttendance}% minimum threshold).`;
    } else if (todaySubject && activeTicket?.status !== "Valid") {
      gateStatus = "NO_TICKET";
      gatePassMessage = activeTicket
        ? "ENTRY DENIED: Hall ticket has been revoked. Contact the Examination Cell."
        : "ENTRY DENIED: No hall ticket has been issued for this examination.";
    } else if (todaySubject) {
      entryPermitted = true;
      gateStatus = "PERMITTED";
      gatePassMessage = `ENTRY AUTHORIZED: Candidate is scheduled for ${todaySubject.subjectCode} (${todaySubject.subjectName}) today from ${todaySubject.startTime} to ${todaySubject.endTime}.`;
    } else {
      gateStatus = "NO_EXAM_TODAY";
      gatePassMessage = `NO EXAM TODAY: Candidate has no examination scheduled for ${todayStr}.`;
    }

    // This endpoint is public, so the ticket's verification code goes to staff only
    const auth = await getAuthContext(req);
    const isStaff = auth?.role === "ADMIN" || auth?.role === "STAFF";

    return NextResponse.json({
      found: true,
      checkDate: todayStr,
      student: {
        id: student.id,
        name: student.name,
        usn: student.usn,
        department: student.department,
        course: student.course,
        semester: student.semester,
        section: student.section,
        photoUrl: student.photoUrl,
        attendancePercentage: student.attendancePercentage,
        feeStatus: student.feeStatus,
        isCompliant,
      },
      hasExamToday: Boolean(todaySubject),
      entryPermitted,
      gateStatus,
      gatePassMessage,
      allocatedHall,
      allocatedBench,
      seatAllocation: seatAllocation
        ? {
            roomName: seatAllocation.roomName,
            benchCode: seatAllocation.benchCode,
            position: seatAllocation.position,
            allocatedBench,
          }
        : null,
      todaySubject: todaySubject
        ? {
            ...todaySubject,
            allocatedRoom: seatAllocation?.roomName || todaySubject.room || allocatedHall,
            allocatedBench,
          }
        : null,
      nextExam,
      hallTicket: activeTicket
        ? {
            number: activeTicket.number,
            ...(isStaff ? { verifyCode: activeTicket.verifyCode } : {}),
            status: activeTicket.status,
          }
        : null,
      allSubjects: candidateSubjects,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
