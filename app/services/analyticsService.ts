import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "~/db";
import { CourseStatus, courseRatings, courses } from "~/db/schema";
import { getUnansweredQuestions } from "~/services/commentService";

export type RatingSummary = {
  average: number | null;
  count: number;
};

/**
 * Returns a rating-weighted average across Published and Archived courses.
 * Passing null gives the platform-wide Admin view.
 */
export function getRatingSummary(instructorId: number | null): RatingSummary {
  const conditions = [
    inArray(courses.status, [CourseStatus.Published, CourseStatus.Archived]),
  ];

  if (instructorId !== null) {
    conditions.push(eq(courses.instructorId, instructorId));
  }

  const row = db
    .select({
      average: sql<number | null>`avg(${courseRatings.rating})`,
      count: sql<number>`count(*)`,
    })
    .from(courseRatings)
    .innerJoin(courses, eq(courseRatings.courseId, courses.id))
    .where(and(...conditions))
    .get();

  if (!row || row.count === 0 || row.average === null) {
    return { average: null, count: 0 };
  }

  return {
    average: Math.round(row.average * 10) / 10,
    count: row.count,
  };
}

export function getUnansweredQuestionCount(instructorId: number | null) {
  return getUnansweredQuestions(instructorId).length;
}
