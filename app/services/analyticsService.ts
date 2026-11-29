import { and, asc, count, eq, inArray, sql } from "drizzle-orm";
import { db } from "~/db";
import { getUnansweredQuestions } from "~/services/commentService";
import {
  CourseStatus,
  courses,
  coupons,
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
import { COUNTRIES, getDiscountForCountry } from "~/lib/ppp";
import type { AnalyticsRange } from "~/lib/analytics";

export type { AnalyticsRange } from "~/lib/analytics";

export type CompletionMetrics = {
  completionRate: number | null;
  averageProgress: number | null;
};

type StudentProgress = {
  userId: number;
  completedLessons: number;
};

const analyticsCourseStatuses = [
  CourseStatus.Published,
  CourseStatus.Archived,
];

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

export function getCompletionAnalytics(
  instructorId: number | null = null,
  range: AnalyticsRange = "all",
  now = new Date()
) {
  const conditions = [
    inArray(courses.status, analyticsCourseStatuses),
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
    getCourseRevenue(instructorId ?? undefined, range, now).map((course) => [
      course.courseId,
      course.grossRevenueCents,
    ])
  );
  const enrollmentsByCourse = new Map(
    getCourseAnalytics(instructorId, range, now).map((course) => [
      course.courseId,
      course.enrollments,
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
      enrollmentCount: enrollmentsByCourse.get(course.courseId) ?? 0,
      totalEnrollmentCount: progress.students.length,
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
  const grossRevenueCents = getGrossRevenue(
    instructorId ?? undefined,
    range,
    now
  );

  return {
    grossRevenueCents,
    grossRevenueDelta: periodDelta(
      grossRevenueCents,
      getGrossRevenue(instructorId ?? undefined, range, now, true),
      range
    ),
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

function priorWindow(range: AnalyticsRange, now: Date) {
  const start = rangeStart(range, now);
  if (!start) return null;
  return new Date(start.getTime() - (now.getTime() - start.getTime()));
}

export function getGrossRevenue(
  instructorId?: number,
  range: AnalyticsRange = "all",
  now = new Date(),
  previous = false
): number {
  const conditions = [inArray(courses.status, analyticsCourseStatuses)];
  if (instructorId !== undefined) {
    conditions.push(eq(courses.instructorId, instructorId));
  }
  const start = previous ? priorWindow(range, now) : rangeStart(range, now);
  const end = previous ? rangeStart(range, now) : now;
  if (start && end) {
    conditions.push(
      sql`${purchases.createdAt} >= ${start.toISOString()}`,
      previous
        ? sql`${purchases.createdAt} < ${end.toISOString()}`
        : sql`${purchases.createdAt} <= ${end.toISOString()}`
    );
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

export function getCourseRevenue(
  instructorId?: number,
  range: AnalyticsRange = "all",
  now = new Date()
) {
  const conditions = [inArray(courses.status, analyticsCourseStatuses)];
  if (instructorId !== undefined) {
    conditions.push(eq(courses.instructorId, instructorId));
  }
  const start = rangeStart(range, now);
  const purchaseCondition = start
    ? and(
        eq(purchases.courseId, courses.id),
        sql`${purchases.createdAt} >= ${start.toISOString()}`,
        sql`${purchases.createdAt} <= ${now.toISOString()}`
      )
    : eq(purchases.courseId, courses.id);

  return db
    .select({
      courseId: courses.id,
      title: courses.title,
      slug: courses.slug,
      status: courses.status,
      grossRevenueCents: sql<number>`coalesce(sum(${purchases.amountPaid}), 0)`,
    })
    .from(courses)
    .leftJoin(purchases, purchaseCondition)
    .where(and(...conditions))
    .groupBy(courses.id)
    .orderBy(asc(courses.title))
    .all()
    .map((course) => ({
      ...course,
      grossRevenueCents: Number(course.grossRevenueCents),
    }));
}

export type QuizPerformanceMetrics = {
  averageScore: number | null;
  passRate: number | null;
  averageScoreDelta?: number | null;
  passRateDelta?: number | null;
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

function utcDay(value: Date) {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate())
  );
}

function utcWeek(value: Date) {
  const day = utcDay(value);
  const daysSinceMonday = (day.getUTCDay() + 6) % 7;
  return new Date(day.getTime() - daysSinceMonday * 24 * 60 * 60 * 1000);
}

export type AnalyticsTrendPoint = {
  date: string;
  revenueCents: number;
  enrollments: number;
};

export function getAnalyticsTrends(
  instructorId: number | null,
  range: AnalyticsRange = "all",
  now = new Date()
): AnalyticsTrendPoint[] {
  return getScopedAnalyticsTrends({ instructorId }, range, now);
}

function getScopedAnalyticsTrends(
  scope: { instructorId: number | null } | { courseId: number },
  range: AnalyticsRange,
  now: Date
): AnalyticsTrendPoint[] {
  const start = rangeStart(range, now);

  const courseConditions =
    "courseId" in scope
      ? [eq(courses.id, scope.courseId)]
      : [inArray(courses.status, analyticsCourseStatuses)];
  if (!("courseId" in scope) && scope.instructorId !== null) {
    courseConditions.push(eq(courses.instructorId, scope.instructorId));
  }
  const revenueRows = db
    .select({ amount: purchases.amountPaid, createdAt: purchases.createdAt })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(
      and(
        ...courseConditions,
        ...(start
          ? [sql`${purchases.createdAt} >= ${start.toISOString()}`]
          : []),
        sql`${purchases.createdAt} <= ${now.toISOString()}`
      )
    )
    .all();
  const enrollmentRows = db
    .select({ enrolledAt: enrollments.enrolledAt })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .where(
      and(
        ...courseConditions,
        ...(start
          ? [sql`${enrollments.enrolledAt} >= ${start.toISOString()}`]
          : []),
        sql`${enrollments.enrolledAt} <= ${now.toISOString()}`
      )
    )
    .all();

  const activityDates = [
    ...revenueRows.map((row) => row.createdAt),
    ...enrollmentRows.map((row) => row.enrolledAt),
  ];
  if (!start && activityDates.length === 0) return [];
  const seriesStart =
    start ??
    new Date(
      Math.min(...activityDates.map((activity) => new Date(activity).getTime()))
    );
  const points = new Map<string, AnalyticsTrendPoint>();
  const weekly = range === "90d" || range === "all";
  const bucketStart = weekly ? utcWeek : utcDay;
  const step = weekly ? 7 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
  for (
    let day = bucketStart(seriesStart);
    day <= bucketStart(now);
    day = new Date(day.getTime() + step)
  ) {
    const date = day.toISOString().slice(0, 10);
    points.set(date, { date, revenueCents: 0, enrollments: 0 });
  }
  for (const row of revenueRows) {
    const point = points.get(
      bucketStart(new Date(row.createdAt)).toISOString().slice(0, 10)
    );
    if (point) point.revenueCents += Number(row.amount);
  }
  for (const row of enrollmentRows) {
    const point = points.get(
      bucketStart(new Date(row.enrolledAt)).toISOString().slice(0, 10)
    );
    if (point) point.enrollments += 1;
  }

  return [...points.values()];
}

function periodDelta(
  current: number | null,
  previous: number | null,
  range: AnalyticsRange
) {
  if (
    range === "all" ||
    current === null ||
    previous === null ||
    previous === 0
  ) {
    return null;
  }
  return Math.round(((current - previous) / previous) * 100);
}

function summarize(attempts: { score: number; passed: boolean }[]) {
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

function selectBestQuizAttempts<
  T extends {
    userId: number;
    quizId: number;
    score: number;
    passed: boolean;
    attemptedAt: string;
  },
>(
  attempts: T[],
  windowStart: Date | null,
  windowEnd: Date,
  inclusiveEnd = true
) {
  const selected = new Map<string, T>();
  for (const attempt of attempts) {
    const attemptedAt = new Date(attempt.attemptedAt);
    if (
      windowStart &&
      (attemptedAt < windowStart ||
        (inclusiveEnd ? attemptedAt > windowEnd : attemptedAt >= windowEnd))
    ) {
      continue;
    }

    const key = `${attempt.userId}:${attempt.quizId}`;
    const current = selected.get(key);
    if (
      !current ||
      attempt.score > current.score ||
      (attempt.score === current.score && attempt.passed && !current.passed)
    ) {
      selected.set(key, attempt);
    }
  }
  return [...selected.values()];
}

export function getQuizPerformanceMetrics(
  instructorId: number | null,
  range: AnalyticsRange = "all",
  now = new Date()
): QuizPerformanceMetrics {
  const courseConditions = [
    inArray(courses.status, analyticsCourseStatuses),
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
    .where(
      inArray(
        courses.id,
        scopedCourses.map((course) => course.id)
      )
    )
    .all();

  const start = rangeStart(range, now);
  const priorStart = start
    ? new Date(start.getTime() - (now.getTime() - start.getTime()))
    : null;
  const selectedAttempts = selectBestQuizAttempts(attempts, start, now);
  const priorAttempts =
    start && priorStart
      ? selectBestQuizAttempts(attempts, priorStart, start, false)
      : [];
  const currentSummary = summarize(selectedAttempts);
  const priorSummary = summarize(priorAttempts);

  return {
    ...currentSummary,
    ...(start
      ? {
          averageScoreDelta: periodDelta(
            currentSummary.averageScore,
            priorSummary.averageScore,
            range
          ),
          passRateDelta: periodDelta(
            currentSummary.passRate,
            priorSummary.passRate,
            range
          ),
        }
      : {}),
    courses: scopedCourses.map((course) => ({
      courseId: course.id,
      courseTitle: course.title,
      ...summarize(
        selectedAttempts.filter((attempt) => attempt.courseId === course.id)
      ),
    })),
  };
}

function scopeCourses(instructorId: number | null) {
  return instructorId === null
    ? inArray(courses.status, analyticsCourseStatuses)
    : and(
        inArray(courses.status, analyticsCourseStatuses),
        eq(courses.instructorId, instructorId)
      );
}

function enrollmentSummary(
  instructorId: number | null,
  start: Date | null,
  end: Date,
  inclusiveEnd = true
) {
  const conditions = [scopeCourses(instructorId)];
  if (start) {
    conditions.push(
      sql`${enrollments.enrolledAt} >= ${start.toISOString()}`,
      inclusiveEnd
        ? sql`${enrollments.enrolledAt} <= ${end.toISOString()}`
        : sql`${enrollments.enrolledAt} < ${end.toISOString()}`
    );
  }
  return db
    .select({
      uniqueStudents: sql<number>`count(distinct ${enrollments.userId})`,
      totalEnrollments: count(enrollments.id),
    })
    .from(courses)
    .leftJoin(enrollments, eq(enrollments.courseId, courses.id))
    .where(and(...conditions))
    .get();
}

export function getAnalyticsSummary(
  instructorId: number | null,
  range: AnalyticsRange = "all",
  now = new Date()
) {
  const start = rangeStart(range, now);
  const result = enrollmentSummary(instructorId, start, now);
  const previous = start
    ? enrollmentSummary(instructorId, priorWindow(range, now), start, false)
    : null;
  const allTime = start ? enrollmentSummary(instructorId, null, now) : null;
  const uniqueStudents = result?.uniqueStudents ?? 0;
  const totalEnrollments = result?.totalEnrollments ?? 0;

  return {
    uniqueStudents,
    totalEnrollments,
    ...(start
      ? {
          allTimeUniqueStudents: allTime?.uniqueStudents ?? 0,
          allTimeTotalEnrollments: allTime?.totalEnrollments ?? 0,
          uniqueStudentsDelta: periodDelta(
            uniqueStudents,
            previous?.uniqueStudents ?? 0,
            range
          ),
          totalEnrollmentsDelta: periodDelta(
            totalEnrollments,
            previous?.totalEnrollments ?? 0,
            range
          ),
        }
      : {}),
  };
}

export function getCourseAnalytics(
  instructorId: number | null,
  range: AnalyticsRange = "all",
  now = new Date()
) {
  const start = rangeStart(range, now);
  const enrollmentCondition = start
    ? and(
        eq(enrollments.courseId, courses.id),
        sql`${enrollments.enrolledAt} >= ${start.toISOString()}`,
        sql`${enrollments.enrolledAt} <= ${now.toISOString()}`
      )
    : eq(enrollments.courseId, courses.id);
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
    .leftJoin(enrollments, enrollmentCondition)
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
    .where(inArray(courses.status, analyticsCourseStatuses))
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
    inArray(courses.status, analyticsCourseStatuses),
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

export type AnalyticsScope = {
  instructorId: number | null;
  range?: AnalyticsRange;
  now?: Date;
};

export function getDashboardAnalytics({
  instructorId,
  range = "all",
  now = new Date(),
}: AnalyticsScope) {
  return {
    completion: getCompletionAnalytics(instructorId, range, now),
    quiz: getQuizPerformanceMetrics(instructorId, range, now),
    trends: getAnalyticsTrends(instructorId, range, now),
    rating: getRatingSummary(instructorId),
    unansweredQuestions: getUnansweredQuestionCount(instructorId),
    summary: getAnalyticsSummary(instructorId, range, now),
    courses: getCourseAnalytics(instructorId, range, now),
  };
}

export type CourseDrilldownAnalytics = {
  enrollmentCount: number;
  totalEnrollmentCount: number;
  completionRate: number | null;
  averageProgress: number | null;
  grossRevenueCents: number;
  revenueByType: {
    individual: { revenueCents: number; purchaseCount: number };
    ppp: { revenueCents: number; purchaseCount: number };
    team: { revenueCents: number; purchaseCount: number };
  };
  teamSeats: {
    total: number;
    redeemed: number;
    available: number;
    utilizationPercent: number;
  };
  countrySummary: {
    code: string;
    name: string;
    revenueCents: number;
    purchaseCount: number;
  }[];
  curriculum: {
    moduleId: number;
    moduleTitle: string;
    completedStudents: number;
    completionPercent: number | null;
    lessons: {
      lessonId: number;
      lessonTitle: string;
      completedStudents: number;
      completionPercent: number | null;
    }[];
  }[];
  quizPerformance: {
    quizId: number;
    quizTitle: string;
    lessonTitle: string;
    passingScorePercent: number;
    attemptedStudents: number;
    averageScorePercent: number | null;
    passRatePercent: number | null;
    attemptCount: number;
  }[];
  quizAverageScore: number | null;
  quizPassRate: number | null;
  trends: AnalyticsTrendPoint[];
  ratingAverage: number | null;
  ratingCount: number;
  unansweredQuestionCount: number;
};

export function getCourseDrilldownAnalytics(
  courseId: number,
  range: AnalyticsRange = "all",
  now = new Date()
): CourseDrilldownAnalytics {
  const course = db
    .select({
      price: courses.price,
      slug: courses.slug,
      instructorId: courses.instructorId,
    })
    .from(courses)
    .where(eq(courses.id, courseId))
    .get();
  const start = rangeStart(range, now);
  const selectedPurchases = db
    .select()
    .from(purchases)
    .where(
      and(
        eq(purchases.courseId, courseId),
        ...(start
          ? [
              sql`${purchases.createdAt} >= ${start.toISOString()}`,
              sql`${purchases.createdAt} <= ${now.toISOString()}`,
            ]
          : [])
      )
    )
    .all();
  const purchaseIds = selectedPurchases.map(({ id }) => id);
  const selectedCoupons =
    purchaseIds.length === 0
      ? []
      : db
          .select()
          .from(coupons)
          .where(inArray(coupons.purchaseId, purchaseIds))
          .all();
  const teamPurchaseIds = new Set(
    selectedCoupons.map(({ purchaseId }) => purchaseId)
  );
  const revenueByType = {
    individual: { revenueCents: 0, purchaseCount: 0 },
    ppp: { revenueCents: 0, purchaseCount: 0 },
    team: { revenueCents: 0, purchaseCount: 0 },
  };
  const countries = new Map<
    string,
    { code: string; name: string; revenueCents: number; purchaseCount: number }
  >();

  for (const purchase of selectedPurchases) {
    const type = teamPurchaseIds.has(purchase.id)
      ? "team"
      : purchase.amountPaid > 0 &&
          ((course?.price !== undefined &&
            purchase.amountPaid < course.price) ||
            getDiscountForCountry(purchase.country) > 0)
        ? "ppp"
        : "individual";
    revenueByType[type].revenueCents += purchase.amountPaid;
    revenueByType[type].purchaseCount += 1;

    const code = purchase.country?.toUpperCase() || "UNKNOWN";
    const country = countries.get(code) ?? {
      code,
      name:
        COUNTRIES.find((candidate) => candidate.code === code)?.name ??
        "Unknown",
      revenueCents: 0,
      purchaseCount: 0,
    };
    country.revenueCents += purchase.amountPaid;
    country.purchaseCount += 1;
    countries.set(code, country);
  }

  const redeemed = selectedCoupons.filter(
    ({ redeemedByUserId, redeemedAt }) =>
      redeemedByUserId !== null || redeemedAt !== null
  ).length;
  const totalSeats = selectedCoupons.length;
  const progress = getCourseStudentProgress(courseId);
  const newEnrollmentConditions = [eq(enrollments.courseId, courseId)];
  if (start) {
    newEnrollmentConditions.push(
      sql`${enrollments.enrolledAt} >= ${start.toISOString()}`,
      sql`${enrollments.enrolledAt} <= ${now.toISOString()}`
    );
  }
  const enrollmentCount = Number(
    db
      .select({ count: count(enrollments.id) })
      .from(enrollments)
      .where(and(...newEnrollmentConditions))
      .get()?.count ?? 0
  );
  const curriculumRows = db
    .select({
      moduleId: modules.id,
      moduleTitle: modules.title,
      modulePosition: modules.position,
      lessonId: lessons.id,
      lessonTitle: lessons.title,
      lessonPosition: lessons.position,
    })
    .from(modules)
    .leftJoin(lessons, eq(lessons.moduleId, modules.id))
    .where(eq(modules.courseId, courseId))
    .orderBy(asc(modules.position), asc(lessons.position))
    .all();
  const lessonIds = curriculumRows.flatMap(({ lessonId }) =>
    lessonId === null ? [] : [lessonId]
  );
  const completedProgress =
    lessonIds.length === 0 || progress.students.length === 0
      ? []
      : db
          .select({
            userId: lessonProgress.userId,
            lessonId: lessonProgress.lessonId,
          })
          .from(lessonProgress)
          .where(
            and(
              inArray(
                lessonProgress.userId,
                progress.students.map(({ userId }) => userId)
              ),
              inArray(lessonProgress.lessonId, lessonIds),
              eq(lessonProgress.status, LessonProgressStatus.Completed)
            )
          )
          .all();
  const completedByLesson = new Map<number, Set<number>>();
  for (const completed of completedProgress) {
    const students = completedByLesson.get(completed.lessonId) ?? new Set();
    students.add(completed.userId);
    completedByLesson.set(completed.lessonId, students);
  }
  const curriculum = curriculumRows.reduce<
    CourseDrilldownAnalytics["curriculum"]
  >((result, row) => {
    let currentModule = result.find(
      ({ moduleId }) => moduleId === row.moduleId
    );
    if (!currentModule) {
      currentModule = {
        moduleId: row.moduleId,
        moduleTitle: row.moduleTitle,
        completedStudents: 0,
        completionPercent: null,
        lessons: [],
      };
      result.push(currentModule);
    }
    if (row.lessonId !== null) {
      const completedStudents = completedByLesson.get(row.lessonId)?.size ?? 0;
      currentModule.lessons.push({
        lessonId: row.lessonId,
        lessonTitle: row.lessonTitle ?? "",
        completedStudents,
        completionPercent:
          progress.students.length === 0
            ? null
            : Math.round((completedStudents / progress.students.length) * 100),
      });
    }
    return result;
  }, []);
  for (const module of curriculum) {
    if (module.lessons.length === 0) continue;
    module.completedStudents = progress.students.filter(({ userId }) =>
      module.lessons.every(
        ({ lessonId }) => completedByLesson.get(lessonId)?.has(userId) ?? false
      )
    ).length;
    module.completionPercent =
      progress.students.length === 0
        ? null
        : Math.round(
            (module.completedStudents / progress.students.length) * 100
          );
  }

  const courseQuizzes = db
    .select({
      quizId: quizzes.id,
      quizTitle: quizzes.title,
      passingScore: quizzes.passingScore,
      lessonTitle: lessons.title,
    })
    .from(quizzes)
    .innerJoin(lessons, eq(quizzes.lessonId, lessons.id))
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .where(eq(modules.courseId, courseId))
    .all();
  const quizIds = courseQuizzes.map(({ quizId }) => quizId);
  const attempts =
    quizIds.length === 0
      ? []
      : db
          .select({
            quizId: quizAttempts.quizId,
            userId: quizAttempts.userId,
            score: quizAttempts.score,
            passed: quizAttempts.passed,
            attemptedAt: quizAttempts.attemptedAt,
          })
          .from(quizAttempts)
          .where(inArray(quizAttempts.quizId, quizIds))
          .all();
  const attemptsInWindow = attempts.filter(({ attemptedAt }) => {
    const attempted = new Date(attemptedAt);
    return (!start || attempted >= start) && attempted <= now;
  });
  const selectedBestAttempts = selectBestQuizAttempts(
    attempts,
    start,
    now
  );
  const quizPerformance = courseQuizzes.map((quiz) => {
    const quizAttemptsInWindow = attemptsInWindow.filter(
      ({ quizId }) => quizId === quiz.quizId
    );
    const selected = selectedBestAttempts.filter(
      ({ quizId }) => quizId === quiz.quizId
    );
    const summary = summarize(selected);
    return {
      quizId: quiz.quizId,
      quizTitle: quiz.quizTitle,
      lessonTitle: quiz.lessonTitle,
      passingScorePercent: Math.round(quiz.passingScore * 100),
      attemptedStudents: selected.length,
      averageScorePercent:
        summary.averageScore === null
          ? null
          : Math.round(summary.averageScore),
      passRatePercent:
        summary.passRate === null ? null : Math.round(summary.passRate),
      attemptCount: quizAttemptsInWindow.length,
    };
  });
  const rating = db
    .select({
      average: sql<number | null>`avg(${courseRatings.rating})`,
      count: count(courseRatings.id),
    })
    .from(courseRatings)
    .where(eq(courseRatings.courseId, courseId))
    .get();
  const unansweredQuestionCount = course
    ? getUnansweredQuestions(course.instructorId).filter(
        (question) => question.courseSlug === course.slug
      ).length
    : 0;
  const completion = metrics(progress.lessonCount, progress.students);
  const quizSummary = summarize(selectedBestAttempts);

  return {
    enrollmentCount,
    totalEnrollmentCount: progress.students.length,
    ...completion,
    grossRevenueCents: selectedPurchases.reduce(
      (total, purchase) => total + purchase.amountPaid,
      0
    ),
    revenueByType,
    teamSeats: {
      total: totalSeats,
      redeemed,
      available: totalSeats - redeemed,
      utilizationPercent:
        totalSeats === 0 ? 0 : Math.round((redeemed / totalSeats) * 100),
    },
    countrySummary: [...countries.values()].sort(
      (left, right) =>
        right.revenueCents - left.revenueCents ||
        left.code.localeCompare(right.code)
    ),
    curriculum,
    quizPerformance,
    quizAverageScore: quizSummary.averageScore,
    quizPassRate: quizSummary.passRate,
    trends: getScopedAnalyticsTrends({ courseId }, range, now),
    ratingAverage:
      rating?.average === null || rating?.average === undefined
        ? null
        : Math.round(rating.average * 10) / 10,
    ratingCount: Number(rating?.count ?? 0),
    unansweredQuestionCount,
  };
}
