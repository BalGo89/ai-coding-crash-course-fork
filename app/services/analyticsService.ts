import { and, eq, inArray, or } from "drizzle-orm";
import { db } from "~/db";
import {
  courses,
  CourseStatus,
  lessons,
  modules,
  quizAttempts,
  quizzes,
} from "~/db/schema";

export type AnalyticsRange = "7d" | "30d" | "90d" | "all";

type BestAttempt = {
  courseId: number;
  score: number;
  passed: boolean;
};

export type QuizPerformanceMetrics = {
  averageScore: number | null;
  passRate: number | null;
  courses: {
    courseId: number;
    courseTitle: string;
    averageScore: number | null;
    passRate: number | null;
  }[];
};

function rangeStart(range: AnalyticsRange, now: Date) {
  if (range === "all") return null;

  const days = Number.parseInt(range, 10);
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

function summarize(attempts: BestAttempt[]) {
  if (attempts.length === 0) {
    return { averageScore: null, passRate: null };
  }

  return {
    averageScore:
      (attempts.reduce((total, attempt) => total + attempt.score, 0) /
        attempts.length) *
      100,
    passRate:
      (attempts.filter((attempt) => attempt.passed).length / attempts.length) *
      100,
  };
}

export function getQuizPerformanceMetrics(
  instructorId: number | null,
  range: AnalyticsRange = "all",
  now = new Date()
): QuizPerformanceMetrics {
  const courseConditions = [
    or(
      eq(courses.status, CourseStatus.Published),
      eq(courses.status, CourseStatus.Archived)
    )!,
  ];
  if (instructorId !== null) {
    courseConditions.push(eq(courses.instructorId, instructorId));
  }

  const scopedCourses = db
    .select({ id: courses.id, title: courses.title })
    .from(courses)
    .where(and(...courseConditions))
    .orderBy(courses.id)
    .all();

  if (scopedCourses.length === 0) {
    return { averageScore: null, passRate: null, courses: [] };
  }

  const attempts = db
    .select({
      courseId: courses.id,
      userId: quizAttempts.userId,
      quizId: quizAttempts.quizId,
      score: quizAttempts.score,
      passed: quizAttempts.passed,
      attemptedAt: quizAttempts.attemptedAt,
    })
    .from(quizAttempts)
    .innerJoin(quizzes, eq(quizAttempts.quizId, quizzes.id))
    .innerJoin(lessons, eq(quizzes.lessonId, lessons.id))
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .innerJoin(courses, eq(modules.courseId, courses.id))
    .where(inArray(courses.id, scopedCourses.map((course) => course.id)))
    .all();

  const start = rangeStart(range, now);
  const bestAttempts = new Map<string, BestAttempt>();

  for (const attempt of attempts) {
    const attemptedAt = new Date(attempt.attemptedAt);
    if (start && (attemptedAt < start || attemptedAt > now)) continue;

    const key = `${attempt.userId}:${attempt.quizId}`;
    const current = bestAttempts.get(key);
    if (
      !current ||
      attempt.score > current.score ||
      (attempt.score === current.score && attempt.passed && !current.passed)
    ) {
      bestAttempts.set(key, {
        courseId: attempt.courseId,
        score: attempt.score,
        passed: attempt.passed,
      });
    }
  }

  const selectedAttempts = [...bestAttempts.values()];

  return {
    ...summarize(selectedAttempts),
    courses: scopedCourses.map((course) => ({
      courseId: course.id,
      courseTitle: course.title,
      ...summarize(
        selectedAttempts.filter((attempt) => attempt.courseId === course.id)
      ),
    })),
  };
}
