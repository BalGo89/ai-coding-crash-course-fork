import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "~/db";
import { CourseStatus, courses, purchases } from "~/db/schema";

const eligibleStatuses = [CourseStatus.Published, CourseStatus.Archived];

export function getGrossRevenue(instructorId?: number): number {
  const filters = [inArray(courses.status, eligibleStatuses)];
  if (instructorId !== undefined) {
    filters.push(eq(courses.instructorId, instructorId));
  }

  const result = db
    .select({
      amount: sql<number>`coalesce(sum(${purchases.amountPaid}), 0)`,
    })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(and(...filters))
    .get();

  return Number(result?.amount ?? 0);
}

export function getCourseRevenue(instructorId?: number) {
  const filters = [inArray(courses.status, eligibleStatuses)];
  if (instructorId !== undefined) {
    filters.push(eq(courses.instructorId, instructorId));
  }

  return db
    .select({
      courseId: courses.id,
      title: courses.title,
      slug: courses.slug,
      status: courses.status,
      grossRevenueCents: sql<number>`coalesce(sum(${purchases.amountPaid}), 0)`,
    })
    .from(courses)
    .leftJoin(purchases, eq(purchases.courseId, courses.id))
    .where(and(...filters))
    .groupBy(courses.id)
    .orderBy(asc(courses.title))
    .all()
    .map((course) => ({
      ...course,
      grossRevenueCents: Number(course.grossRevenueCents),
    }));
}
