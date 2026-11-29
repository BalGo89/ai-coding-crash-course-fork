import { and, asc, count, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "~/db";
import { getUnansweredQuestions } from "~/services/commentService";
import {
  CourseStatus,
  courses,
  courseRatings,
  enrollments,
  lessonProgress,
  LessonProgressStatus,
  lessons,
  modules,
  purchases,
  quizAttempts,
  quizzes,
  users,
} from "~/db/schema";

export type CompletionMetrics = {
  completionRate: number | null;
  averageProgress: number | null;
};

type StudentProgress = {
  userId: number;
  completedLessons: number;
};

const eligibleStatuses = [CourseStatus.Published, CourseStatus.Archived];

function rate(value: number): number {
  return Math.round(value * 100);
}

function getCourseStudentProgress(courseId: number): {
  lessonCount: number;
  students: StudentProgress[];
} {
  const courseLessons = db
    .select({ id: lessons.id })
    .from(lessons)
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .where(eq(modules.courseId, courseId))
    .all();

  const enrolledStudents = db
    .select({ userId: enrollments.userId })
    .from(enrollments)
    .where(eq(enrollments.courseId, courseId))
    .all();
  const studentIds = [...new Set(enrolledStudents.map(({ userId }) => userId))];

  if (courseLessons.length === 0 || studentIds.length === 0) {
    return { lessonCount: courseLessons.length, students: [] };
  }

  const lessonIds = courseLessons.map(({ id }) => id);
  const completedRows = db
    .select({
      userId: lessonProgress.userId,
      lessonId: lessonProgress.lessonId,
    })
    .from(lessonProgress)
    .where(
      and(
        inArray(lessonProgress.userId, studentIds),
        inArray(lessonProgress.lessonId, lessonIds),
        eq(lessonProgress.status, LessonProgressStatus.Completed)
      )
    )
    .all();

  const completedLessonsByStudent = new Map<number, Set<number>>();
  for (const row of completedRows) {
    const completed = completedLessonsByStudent.get(row.userId) ?? new Set();
    completed.add(row.lessonId);
    completedLessonsByStudent.set(row.userId, completed);
  }

  return {
    lessonCount: courseLessons.length,
    students: studentIds.map((userId) => ({
      userId,
      completedLessons: completedLessonsByStudent.get(userId)?.size ?? 0,
    })),
  };
}

function metrics(
  lessonCount: number,
  students: StudentProgress[]
): CompletionMetrics {
  if (lessonCount === 0 || students.length === 0) {
    return { completionRate: null, averageProgress: null };
  }

  const fullyCompleted = students.filter(
    ({ completedLessons }) => completedLessons >= lessonCount
  ).length;
  const progressTotal = students.reduce(
    (total, { completedLessons }) =>
      total + Math.min(completedLessons / lessonCount, 1),
    0
  );

  return {
    completionRate: rate(fullyCompleted / students.length),
    averageProgress: rate(progressTotal / students.length),
  };
}

export function getCompletionAnalytics(instructorId: number | null = null) {
  const conditions = [
    inArray(courses.status, [CourseStatus.Published, CourseStatus.Archived]),
  ];
  if (instructorId !== null) {
    conditions.push(eq(courses.instructorId, instructorId));
  }

  const scopedCourses = db
    .select({
      courseId: courses.id,
      title: courses.title,
      status: courses.status,
      instructorId: courses.instructorId,
      instructorName: users.name,
    })
    .from(courses)
    .innerJoin(users, eq(courses.instructorId, users.id))
    .where(and(...conditions))
    .orderBy(courses.createdAt)
    .all();

  const revenueByCourse = new Map(
    getCourseRevenue(instructorId ?? undefined).map((course) => [
      course.courseId,
      course.grossRevenueCents,
    ])
  );
  const studentCourseProgress: {
    lessonCount: number;
    students: StudentProgress[];
  }[] = [];
  const courseRows = scopedCourses.map((course) => {
    const progress = getCourseStudentProgress(course.courseId);
    studentCourseProgress.push(progress);
    return {
      ...course,
      enrollmentCount: progress.students.length,
      grossRevenueCents: revenueByCourse.get(course.courseId) ?? 0,
      ...metrics(progress.lessonCount, progress.students),
    };
  });

  const aggregate = studentCourseProgress
    .filter(({ lessonCount }) => lessonCount > 0)
    .flatMap(({ lessonCount, students }) =>
      students.map((student) => ({
        ...student,
        progress: Math.min(student.completedLessons / lessonCount, 1),
      }))
    );

  return {
    grossRevenueCents: getGrossRevenue(instructorId ?? undefined),
    ...metrics(
      1,
      aggregate.map((student) => ({
        userId: student.userId,
        completedLessons: student.progress,
      }))
    ),
    courses: courseRows,
  };
}

export function getGrossRevenue(instructorId?: number): number {
  const conditions = [inArray(courses.status, eligibleStatuses)];
  if (instructorId !== undefined) {
    conditions.push(eq(courses.instructorId, instructorId));
  }

  const result = db
    .select({
      amount: sql<number>`coalesce(sum(${purchases.amountPaid}), 0)`,
    })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(and(...conditions))
    .get();

  return Number(result?.amount ?? 0);
}

export function getCourseRevenue(instructorId?: number) {
  const conditions = [inArray(courses.status, eligibleStatuses)];
  if (instructorId !== undefined) {
    conditions.push(eq(courses.instructorId, instructorId));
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
    .where(and(...conditions))
    .groupBy(courses.id)
    .orderBy(asc(courses.title))
    .all()
    .map((course) => ({
      ...course,
      grossRevenueCents: Number(course.grossRevenueCents),
    }));
}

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
