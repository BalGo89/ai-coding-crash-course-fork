import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "~/db";
import {
  CourseStatus,
  courses,
  enrollments,
  lessonProgress,
  LessonProgressStatus,
  lessons,
  modules,
  purchases,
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
