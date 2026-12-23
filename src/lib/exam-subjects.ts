import type { ExamSubject, Subject } from "@/lib/data-store";

/**
 * One examination can hold the papers of several branches. Returns the papers a
 * student of the given department sits: papers the catalogue assigns to another
 * department are left out. If nothing is assigned to the department, all papers
 * are returned, so an exam with an incomplete catalogue still works.
 */
export function subjectsForDepartment(
  examSubjects: ExamSubject[],
  catalogue: Subject[],
  department: string
): ExamSubject[] {
  const ownerOf = new Map(catalogue.map((s) => [s.code.toUpperCase(), s.department]));
  const own = examSubjects.filter((s) => ownerOf.get(s.subjectCode.toUpperCase()) === department);
  if (own.length === 0) return examSubjects;
  return examSubjects.filter((s) => {
    const owner = ownerOf.get(s.subjectCode.toUpperCase());
    return !owner || owner === department;
  });
}
