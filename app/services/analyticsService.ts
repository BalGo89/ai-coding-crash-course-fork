import { and, count, eq, inArray, sql } from "drizzle-orm";
import { db } from "~/db";
import { courses, enrollments, users, CourseStatus } from "~/db/schema";

const analyticsStatuses = [CourseStatus.Published, CourseStatus.Archived];

function scopeCourses(instructorId: number | null) {
  return instructorId === null
    ? inArray(courses.status, analyticsStatuses)
    : and(
        inArray(courses.status, analyticsStatuses),
        eq(courses.instructorId, instructorId)
      );
}

export function getAnalyticsSummary(instructorId: number | null) {
  const result = db
    .select({
      uniqueStudents: sql<number>`count(distinct ${enrollments.userId})`,
      totalEnrollments: count(enrollments.id),
    })
    .from(courses)
    .leftJoin(enrollments, eq(enrollments.courseId, courses.id))
    .where(scopeCourses(instructorId))
    .get();

  return {
    uniqueStudents: result?.uniqueStudents ?? 0,
    totalEnrollments: result?.totalEnrollments ?? 0,
  };
}

export function getCourseAnalytics(instructorId: number | null) {
  return db
    .select({
      courseId: courses.id,
      title: courses.title,
      status: courses.status,
      instructorId: courses.instructorId,
      instructorName: users.name,
      enrollments: count(enrollments.id),
    })
    .from(courses)
    .innerJoin(users, eq(courses.instructorId, users.id))
    .leftJoin(enrollments, eq(enrollments.courseId, courses.id))
    .where(scopeCourses(instructorId))
    .groupBy(courses.id, users.id)
    .orderBy(courses.title)
    .all();
}

export function listCourseOwners() {
  return db
    .selectDistinct({ id: users.id, name: users.name })
    .from(users)
    .innerJoin(courses, eq(courses.instructorId, users.id))
    .where(inArray(courses.status, analyticsStatuses))
    .orderBy(users.name)
    .all();
}
