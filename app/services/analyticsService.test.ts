import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import { eq } from "drizzle-orm";

let testDb: ReturnType<typeof createTestDb>;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

import {
  getCompletionAnalytics,
  getCourseRevenue,
  getGrossRevenue,
  getAnalyticsSummary,
  getCourseAnalytics,
  listCourseOwners,
  getRatingSummary,
  getUnansweredQuestionCount,
  getQuizPerformanceMetrics,
  getAnalyticsTrends,
  getCourseDrilldownAnalytics,
} from "./analyticsService";
import { createPurchase } from "./purchaseService";

function addCourse(
  title: string,
  instructorId: number,
  categoryId: number,
  status: schema.CourseStatus = schema.CourseStatus.Published
) {
  return testDb
    .insert(schema.courses)
    .values({
      title,
      slug: title.toLowerCase().replaceAll(" ", "-"),
      description: title,
      salesCopy: `${title} sales copy.`,
      instructorId,
      categoryId,
      status,
    })
    .returning()
    .get();
}

function addLessons(courseId: number, count: number) {
  const module = testDb
    .insert(schema.modules)
    .values({ courseId, title: "Module", position: 1 })
    .returning()
    .get();

  return Array.from({ length: count }, (_, index) =>
    testDb
      .insert(schema.lessons)
      .values({
        moduleId: module.id,
        title: `Lesson ${index + 1}`,
        position: index + 1,
      })
      .returning()
      .get()
  );
}

function addStudent(name: string, email: string) {
  return testDb
    .insert(schema.users)
    .values({ name, email, role: schema.UserRole.Student })
    .returning()
    .get();
}

function enroll(userId: number, courseId: number) {
  testDb.insert(schema.enrollments).values({ userId, courseId }).run();
}

function complete(userId: number, lessonId: number) {
  testDb
    .insert(schema.lessonProgress)
    .values({
      userId,
      lessonId,
      status: schema.LessonProgressStatus.Completed,
    })
    .run();
}

describe("getAnalyticsTrends", () => {
  let base: ReturnType<typeof seedBaseData>;

  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
  });

  it("returns zero-filled daily revenue and enrollment buckets for 7d", () => {
    const now = new Date("2026-02-15T12:00:00.000Z");
    testDb
      .insert(schema.purchases)
      .values([
        {
          userId: base.user.id,
          courseId: base.course.id,
          amountPaid: 1_250,
          createdAt: "2026-02-09T18:00:00.000Z",
        },
        {
          userId: base.user.id,
          courseId: base.course.id,
          amountPaid: 750,
          createdAt: "2026-02-09T21:00:00.000Z",
        },
      ])
      .run();
    testDb
      .insert(schema.enrollments)
      .values({
        userId: base.user.id,
        courseId: base.course.id,
        enrolledAt: "2026-02-13T08:00:00.000Z",
      })
      .run();

    expect(getAnalyticsTrends(base.instructor.id, "7d", now)).toEqual([
      { date: "2026-02-08", revenueCents: 0, enrollments: 0 },
      { date: "2026-02-09", revenueCents: 2_000, enrollments: 0 },
      { date: "2026-02-10", revenueCents: 0, enrollments: 0 },
      { date: "2026-02-11", revenueCents: 0, enrollments: 0 },
      { date: "2026-02-12", revenueCents: 0, enrollments: 0 },
      { date: "2026-02-13", revenueCents: 0, enrollments: 1 },
      { date: "2026-02-14", revenueCents: 0, enrollments: 0 },
      { date: "2026-02-15", revenueCents: 0, enrollments: 0 },
    ]);
  });

  it("returns a zero-filled bucket for every calendar day in a 30d range", () => {
    const now = new Date("2026-02-15T12:00:00.000Z");
    testDb
      .insert(schema.purchases)
      .values({
        userId: base.user.id,
        courseId: base.course.id,
        amountPaid: 3_000,
        createdAt: "2026-01-25T08:00:00.000Z",
      })
      .run();

    expect(getAnalyticsTrends(base.instructor.id, "30d", now)).toEqual(
      expect.arrayContaining([
        { date: "2026-01-16", revenueCents: 0, enrollments: 0 },
        { date: "2026-01-25", revenueCents: 3_000, enrollments: 0 },
        { date: "2026-02-15", revenueCents: 0, enrollments: 0 },
      ])
    );
    expect(getAnalyticsTrends(base.instructor.id, "30d", now)).toHaveLength(31);
  });

  it("returns zero-filled weekly buckets for 90d", () => {
    const now = new Date("2026-02-15T12:00:00.000Z");
    testDb
      .insert(schema.purchases)
      .values({
        userId: base.user.id,
        courseId: base.course.id,
        amountPaid: 2_500,
        createdAt: "2026-01-07T10:00:00.000Z",
      })
      .run();
    testDb
      .insert(schema.enrollments)
      .values({
        userId: base.user.id,
        courseId: base.course.id,
        enrolledAt: "2026-01-09T10:00:00.000Z",
      })
      .run();

    expect(getAnalyticsTrends(base.instructor.id, "90d", now)).toEqual([
      { date: "2025-11-17", revenueCents: 0, enrollments: 0 },
      { date: "2025-11-24", revenueCents: 0, enrollments: 0 },
      { date: "2025-12-01", revenueCents: 0, enrollments: 0 },
      { date: "2025-12-08", revenueCents: 0, enrollments: 0 },
      { date: "2025-12-15", revenueCents: 0, enrollments: 0 },
      { date: "2025-12-22", revenueCents: 0, enrollments: 0 },
      { date: "2025-12-29", revenueCents: 0, enrollments: 0 },
      { date: "2026-01-05", revenueCents: 2_500, enrollments: 1 },
      { date: "2026-01-12", revenueCents: 0, enrollments: 0 },
      { date: "2026-01-19", revenueCents: 0, enrollments: 0 },
      { date: "2026-01-26", revenueCents: 0, enrollments: 0 },
      { date: "2026-02-02", revenueCents: 0, enrollments: 0 },
      { date: "2026-02-09", revenueCents: 0, enrollments: 0 },
    ]);
  });

  it("starts all-time weekly buckets at the earliest scoped activity", () => {
    const now = new Date("2026-02-15T12:00:00.000Z");
    testDb
      .insert(schema.purchases)
      .values({
        userId: base.user.id,
        courseId: base.course.id,
        amountPaid: 1_000,
        createdAt: "2026-01-15T10:00:00.000Z",
      })
      .run();
    testDb
      .insert(schema.enrollments)
      .values({
        userId: base.user.id,
        courseId: base.course.id,
        enrolledAt: "2026-02-10T10:00:00.000Z",
      })
      .run();

    expect(getAnalyticsTrends(base.instructor.id, "all", now)).toEqual([
      { date: "2026-01-12", revenueCents: 1_000, enrollments: 0 },
      { date: "2026-01-19", revenueCents: 0, enrollments: 0 },
      { date: "2026-01-26", revenueCents: 0, enrollments: 0 },
      { date: "2026-02-02", revenueCents: 0, enrollments: 0 },
      { date: "2026-02-09", revenueCents: 0, enrollments: 1 },
    ]);
    expect(getAnalyticsTrends(base.instructor.id + 999, "all", now)).toEqual(
      []
    );
  });
});

describe("getCourseDrilldownAnalytics", () => {
  beforeEach(() => {
    testDb = createTestDb();
  });

  it("reports completion for modules and lessons across enrolled students", () => {
    const { user, course } = seedBaseData(testDb);
    const secondStudent = addStudent(
      "Module Drilldown Student",
      "module-drilldown@example.com"
    );
    const [firstLesson, secondLesson] = addLessons(course.id, 2);
    enroll(user.id, course.id);
    enroll(secondStudent.id, course.id);
    complete(user.id, firstLesson.id);
    complete(user.id, secondLesson.id);
    complete(secondStudent.id, firstLesson.id);

    expect(getCourseDrilldownAnalytics(course.id).curriculum).toEqual([
      {
        moduleId: expect.any(Number),
        moduleTitle: "Module",
        completedStudents: 1,
        completionPercent: 50,
        lessons: [
          {
            lessonId: firstLesson.id,
            lessonTitle: "Lesson 1",
            completedStudents: 2,
            completionPercent: 100,
          },
          {
            lessonId: secondLesson.id,
            lessonTitle: "Lesson 2",
            completedStudents: 1,
            completionPercent: 50,
          },
        ],
      },
    ]);
  });

  it("returns empty-safe completion and quiz metrics", () => {
    const { course } = seedBaseData(testDb);
    const [lesson] = addLessons(course.id, 1);

    const analytics = getCourseDrilldownAnalytics(course.id);

    expect(analytics.curriculum).toEqual([
      {
        moduleId: expect.any(Number),
        moduleTitle: "Module",
        completedStudents: 0,
        completionPercent: null,
        lessons: [
          {
            lessonId: lesson.id,
            lessonTitle: "Lesson 1",
            completedStudents: 0,
            completionPercent: null,
          },
        ],
      },
    ]);
    expect(analytics.quizPerformance).toEqual([]);
    expect(analytics.quizAverageScore).toBeNull();
    expect(analytics.quizPassRate).toBeNull();
    expect(analytics.completionRate).toBeNull();
    expect(analytics.averageProgress).toBeNull();
  });

  it("returns an unattempted quiz with empty performance metrics", () => {
    const { course } = seedBaseData(testDb);
    const [lesson] = addLessons(course.id, 1);
    const quiz = testDb
      .insert(schema.quizzes)
      .values({
        lessonId: lesson.id,
        title: "Unattempted Quiz",
        passingScore: 0.8,
      })
      .returning()
      .get();

    expect(getCourseDrilldownAnalytics(course.id).quizPerformance).toEqual([
      {
        quizId: quiz.id,
        quizTitle: "Unattempted Quiz",
        lessonTitle: "Lesson 1",
        passingScorePercent: 80,
        attemptedStudents: 0,
        averageScorePercent: null,
        passRatePercent: null,
        attemptCount: 0,
      },
    ]);
  });

  it("splits revenue, team seats, and countries within the selected range", () => {
    const { user, instructor, course } = seedBaseData(testDb);
    testDb
      .update(schema.courses)
      .set({ price: 10_000 })
      .where(eq(schema.courses.id, course.id))
      .run();
    const now = new Date("2026-02-15T12:00:00.000Z");
    const purchases = testDb
      .insert(schema.purchases)
      .values([
        {
          userId: user.id,
          courseId: course.id,
          amountPaid: 10_000,
          country: "US",
          createdAt: "2026-02-12T12:00:00.000Z",
        },
        {
          userId: instructor.id,
          courseId: course.id,
          amountPaid: 5_000,
          country: "IN",
          createdAt: "2026-02-11T12:00:00.000Z",
        },
        {
          userId: user.id,
          courseId: course.id,
          amountPaid: 20_000,
          country: "GB",
          createdAt: "2026-02-10T12:00:00.000Z",
        },
        {
          userId: user.id,
          courseId: course.id,
          amountPaid: 99_000,
          country: "US",
          createdAt: "2026-02-01T12:00:00.000Z",
        },
      ])
      .returning()
      .all();
    const team = testDb.insert(schema.teams).values({}).returning().get();
    testDb
      .insert(schema.coupons)
      .values(
        [0, 1, 2].map((index) => ({
          teamId: team.id,
          courseId: course.id,
          purchaseId: purchases[2].id,
          code: `COURSE-SEAT-${index}`,
          redeemedByUserId: index === 0 ? user.id : null,
          redeemedAt: index === 0 ? "2026-02-11T12:00:00.000Z" : null,
        }))
      )
      .run();

    expect(getCourseDrilldownAnalytics(course.id, "7d", now)).toMatchObject({
      grossRevenueCents: 35_000,
      revenueByType: {
        individual: { revenueCents: 10_000, purchaseCount: 1 },
        ppp: { revenueCents: 5_000, purchaseCount: 1 },
        team: { revenueCents: 20_000, purchaseCount: 1 },
      },
      teamSeats: {
        total: 3,
        redeemed: 1,
        available: 2,
        utilizationPercent: 33,
      },
      countrySummary: [
        {
          code: "GB",
          name: "United Kingdom",
          revenueCents: 20_000,
          purchaseCount: 1,
        },
        {
          code: "US",
          name: "United States",
          revenueCents: 10_000,
          purchaseCount: 1,
        },
        {
          code: "IN",
          name: "India",
          revenueCents: 5_000,
          purchaseCount: 1,
        },
      ],
    });
  });

  it("keeps completion cumulative while filtering enrollments and quiz attempts", () => {
    const { user, course } = seedBaseData(testDb);
    const secondStudent = addStudent(
      "Course Drilldown Student",
      "course-drilldown@example.com"
    );
    const [lesson] = addLessons(course.id, 1);
    testDb
      .insert(schema.enrollments)
      .values([
        {
          userId: user.id,
          courseId: course.id,
          enrolledAt: "2026-02-01T12:00:00.000Z",
        },
        {
          userId: secondStudent.id,
          courseId: course.id,
          enrolledAt: "2026-02-12T12:00:00.000Z",
        },
      ])
      .run();
    complete(user.id, lesson.id);
    const quiz = testDb
      .insert(schema.quizzes)
      .values({
        lessonId: lesson.id,
        title: "Drilldown Quiz",
        passingScore: 0.75,
      })
      .returning()
      .get();
    testDb
      .insert(schema.quizAttempts)
      .values([
        {
          userId: user.id,
          quizId: quiz.id,
          score: 0.4,
          passed: false,
          attemptedAt: "2026-02-01T12:00:00.000Z",
        },
        {
          userId: secondStudent.id,
          quizId: quiz.id,
          score: 0.6,
          passed: false,
          attemptedAt: "2026-02-12T12:00:00.000Z",
        },
        {
          userId: secondStudent.id,
          quizId: quiz.id,
          score: 0.9,
          passed: true,
          attemptedAt: "2026-02-13T12:00:00.000Z",
        },
      ])
      .run();

    expect(
      getCourseDrilldownAnalytics(
        course.id,
        "7d",
        new Date("2026-02-15T12:00:00.000Z")
      )
    ).toMatchObject({
      enrollmentCount: 1,
      totalEnrollmentCount: 2,
      completionRate: 50,
      averageProgress: 50,
      curriculum: [
        {
          lessons: [
            {
              lessonId: lesson.id,
              completedStudents: 1,
              completionPercent: 50,
            },
          ],
        },
      ],
      quizPerformance: [
        {
          quizTitle: "Drilldown Quiz",
          lessonTitle: "Lesson 1",
          passingScorePercent: 75,
          attemptedStudents: 1,
          averageScorePercent: 90,
          passRatePercent: 100,
          attemptCount: 2,
        },
      ],
      quizAverageScore: 90,
      quizPassRate: 100,
    });
  });

  it("provides revenue and enrollment trends scoped to the course", () => {
    const { user, instructor, course, category } = seedBaseData(testDb);
    const otherCourse = addCourse(
      "Other Trend Course",
      instructor.id,
      category.id
    );
    const now = new Date("2026-02-15T12:00:00.000Z");
    testDb
      .insert(schema.purchases)
      .values([
        {
          userId: user.id,
          courseId: course.id,
          amountPaid: 2_000,
          createdAt: "2026-02-11T12:00:00.000Z",
        },
        {
          userId: user.id,
          courseId: otherCourse.id,
          amountPaid: 9_000,
          createdAt: "2026-02-11T12:00:00.000Z",
        },
      ])
      .run();
    testDb
      .insert(schema.enrollments)
      .values({
        userId: user.id,
        courseId: course.id,
        enrolledAt: "2026-02-12T12:00:00.000Z",
      })
      .run();

    const analytics = getCourseDrilldownAnalytics(course.id, "7d", now);

    expect(analytics.trends).toContainEqual({
      date: "2026-02-11",
      revenueCents: 2_000,
      enrollments: 0,
    });
    expect(analytics.trends).toContainEqual({
      date: "2026-02-12",
      revenueCents: 0,
      enrollments: 1,
    });
    expect(analytics.trends).not.toContainEqual(
      expect.objectContaining({ revenueCents: 9_000 })
    );
  });
});

describe("getCompletionAnalytics", () => {
  let base: ReturnType<typeof seedBaseData>;

  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
  });

  describe("earnings analytics", () => {
    let base: ReturnType<typeof seedBaseData>;

    beforeEach(() => {
      testDb = createTestDb();
      base = seedBaseData(testDb);
    });

    it("sums every amount paid for eligible courses as gross revenue", () => {
      createPurchase(base.user.id, base.course.id, 4_999, "US");
      createPurchase(base.instructor.id, base.course.id, 2_500, "IN");

      expect(getGrossRevenue()).toBe(7_499);
      expect(getCompletionAnalytics().grossRevenueCents).toBe(7_499);
    });

    it("groups gross revenue by course without changing recorded amounts", () => {
      const secondCourse = addCourse(
        "Archived Course",
        base.instructor.id,
        base.category.id,
        schema.CourseStatus.Archived
      );
      createPurchase(base.user.id, base.course.id, 4_999, "US");
      createPurchase(base.instructor.id, base.course.id, 2_500, "IN");
      createPurchase(base.user.id, secondCourse.id, 1_001, "US");

      expect(getCourseRevenue()).toEqual([
        {
          courseId: secondCourse.id,
          title: "Archived Course",
          slug: "archived-course",
          status: schema.CourseStatus.Archived,
          grossRevenueCents: 1_001,
        },
        {
          courseId: base.course.id,
          title: "Test Course",
          slug: "test-course",
          status: schema.CourseStatus.Published,
          grossRevenueCents: 7_499,
        },
      ]);
    });

    it("scopes instructor totals and excludes draft courses", () => {
      const otherInstructor = addStudent(
        "Other Instructor",
        "earnings-other@example.com"
      );
      const otherCourse = addCourse(
        "Other Published Course",
        otherInstructor.id,
        base.category.id
      );
      const draftCourse = addCourse(
        "Draft Course",
        base.instructor.id,
        base.category.id,
        schema.CourseStatus.Draft
      );
      createPurchase(base.user.id, base.course.id, 4_999, "US");
      createPurchase(base.user.id, otherCourse.id, 8_000, "US");
      createPurchase(base.user.id, draftCourse.id, 3_000, "US");

      expect(getGrossRevenue(base.instructor.id)).toBe(4_999);
      expect(getCourseRevenue(base.instructor.id)).toEqual([
        {
          courseId: base.course.id,
          title: "Test Course",
          slug: "test-course",
          status: schema.CourseStatus.Published,
          grossRevenueCents: 4_999,
        },
      ]);
    });

    it("filters revenue and new enrollments while keeping completion cumulative", () => {
      const now = new Date("2026-02-15T12:00:00.000Z");
      const oldStudent = addStudent("Old Student", "old-range@example.com");
      const newStudent = addStudent("New Student", "new-range@example.com");
      const [lesson] = addLessons(base.course.id, 1);
      testDb
        .insert(schema.enrollments)
        .values([
          {
            userId: oldStudent.id,
            courseId: base.course.id,
            enrolledAt: "2026-02-01T12:00:00.000Z",
          },
          {
            userId: newStudent.id,
            courseId: base.course.id,
            enrolledAt: "2026-02-10T12:00:00.000Z",
          },
        ])
        .run();
      complete(oldStudent.id, lesson.id);
      testDb
        .insert(schema.purchases)
        .values([
          {
            userId: oldStudent.id,
            courseId: base.course.id,
            amountPaid: 100,
            createdAt: "2026-02-01T12:00:00.000Z",
          },
          {
            userId: newStudent.id,
            courseId: base.course.id,
            amountPaid: 300,
            createdAt: "2026-02-10T12:00:00.000Z",
          },
        ])
        .run();

      expect(
        getCompletionAnalytics(base.instructor.id, "7d", now)
      ).toMatchObject({
        grossRevenueCents: 300,
        grossRevenueDelta: 200,
        completionRate: 50,
        averageProgress: 50,
        courses: [
          expect.objectContaining({
            enrollmentCount: 1,
            totalEnrollmentCount: 2,
            grossRevenueCents: 300,
          }),
        ],
      });
      expect(getAnalyticsSummary(base.instructor.id, "7d", now)).toEqual({
        uniqueStudents: 1,
        totalEnrollments: 1,
        allTimeUniqueStudents: 2,
        allTimeTotalEnrollments: 2,
        uniqueStudentsDelta: 0,
        totalEnrollmentsDelta: 0,
      });
    });
  });

  it("derives completion and average progress from lesson progress", () => {
    const lessons = addLessons(base.course.id, 4);
    const firstStudent = base.user;
    const secondStudent = addStudent("Second Student", "second@example.com");
    enroll(firstStudent.id, base.course.id);
    enroll(secondStudent.id, base.course.id);

    lessons
      .slice(0, 4)
      .forEach((lesson) => complete(firstStudent.id, lesson.id));
    complete(secondStudent.id, lessons[0].id);

    expect(getCompletionAnalytics(base.instructor.id)).toMatchObject({
      completionRate: 50,
      averageProgress: 63,
      courses: [
        {
          courseId: base.course.id,
          completionRate: 50,
          averageProgress: 63,
        },
      ],
    });
  });

  it("does not rely on enrollment completion timestamps", () => {
    const [lesson] = addLessons(base.course.id, 1);
    testDb
      .insert(schema.enrollments)
      .values({
        userId: base.user.id,
        courseId: base.course.id,
        completedAt: null,
      })
      .run();
    complete(base.user.id, lesson.id);

    expect(getCompletionAnalytics(base.instructor.id).completionRate).toBe(100);
  });

  it("returns null metrics for courses with no enrollments or lessons", () => {
    const noEnrollments = addCourse(
      "No Enrollments",
      base.instructor.id,
      base.category.id
    );
    addLessons(noEnrollments.id, 2);
    const noLessons = addCourse(
      "No Lessons",
      base.instructor.id,
      base.category.id
    );
    enroll(base.user.id, noLessons.id);

    const analytics = getCompletionAnalytics(base.instructor.id);

    expect(analytics.completionRate).toBeNull();
    expect(analytics.averageProgress).toBeNull();
    expect(analytics.courses).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          courseId: noEnrollments.id,
          completionRate: null,
          averageProgress: null,
        }),
        expect.objectContaining({
          courseId: noLessons.id,
          completionRate: null,
          averageProgress: null,
        }),
      ])
    );
  });

  it("includes published and archived courses but excludes drafts and other instructors", () => {
    const archived = addCourse(
      "Archived",
      base.instructor.id,
      base.category.id,
      schema.CourseStatus.Archived
    );
    addCourse(
      "Draft",
      base.instructor.id,
      base.category.id,
      schema.CourseStatus.Draft
    );
    const otherInstructor = testDb
      .insert(schema.users)
      .values({
        name: "Other Instructor",
        email: "other-instructor@example.com",
        role: schema.UserRole.Instructor,
      })
      .returning()
      .get();
    const otherCourse = addCourse(
      "Other Course",
      otherInstructor.id,
      base.category.id
    );

    const analytics = getCompletionAnalytics(base.instructor.id);

    expect(analytics.courses.map((course) => course.courseId)).toEqual(
      expect.arrayContaining([base.course.id, archived.id])
    );
    expect(analytics.courses.map((course) => course.courseId)).not.toContain(
      otherCourse.id
    );
    expect(analytics.courses).toHaveLength(2);
  });

  it("ignores completed progress for users who are not enrolled", () => {
    const [lesson] = addLessons(base.course.id, 1);
    complete(base.user.id, lesson.id);

    expect(getCompletionAnalytics(base.instructor.id)).toMatchObject({
      completionRate: null,
      averageProgress: null,
    });
  });
});

let quizBase: ReturnType<typeof seedBaseData>;

function createCourse(
  title: string,
  slug: string,
  status = schema.CourseStatus.Published
) {
  return testDb
    .insert(schema.courses)
    .values({
      title,
      slug,
      description: `${title} description`,
      salesCopy: `${title} sales copy.`,
      instructorId: quizBase.instructor.id,
      categoryId: quizBase.category.id,
      status,
    })
    .returning()
    .get();
}

function createQuiz(courseId: number, title: string) {
  const module = testDb
    .insert(schema.modules)
    .values({ courseId, title: `${title} module`, position: 1 })
    .returning()
    .get();
  const lesson = testDb
    .insert(schema.lessons)
    .values({ moduleId: module.id, title: `${title} lesson`, position: 1 })
    .returning()
    .get();

  return testDb
    .insert(schema.quizzes)
    .values({ lessonId: lesson.id, title, passingScore: 0.7 })
    .returning()
    .get();
}

describe("analyticsService quiz performance", () => {
  beforeEach(() => {
    testDb = createTestDb();
    quizBase = seedBaseData(testDb);
  });

  it("uses each student's best attempt per quiz for overview and course metrics", () => {
    const quiz = createQuiz(quizBase.course.id, "TypeScript quiz");
    const secondStudent = testDb
      .insert(schema.users)
      .values({
        name: "Second Student",
        email: "second@example.com",
        role: schema.UserRole.Student,
      })
      .returning()
      .get();

    testDb
      .insert(schema.quizAttempts)
      .values([
        {
          userId: quizBase.user.id,
          quizId: quiz.id,
          score: 0.4,
          passed: false,
        },
        { userId: quizBase.user.id, quizId: quiz.id, score: 0.8, passed: true },
        {
          userId: secondStudent.id,
          quizId: quiz.id,
          score: 0.6,
          passed: false,
        },
      ])
      .run();

    const metrics = getQuizPerformanceMetrics(quizBase.instructor.id);

    expect(metrics).toEqual({
      averageScore: 70,
      passRate: 50,
      courses: [
        {
          courseId: quizBase.course.id,
          courseTitle: quizBase.course.title,
          averageScore: 70,
          passRate: 50,
        },
      ],
    });
  });

  it("includes published and archived courses but excludes drafts and other instructors", () => {
    const archived = createCourse(
      "Archived Course",
      "archived-course",
      schema.CourseStatus.Archived
    );
    createCourse("Draft Course", "draft-course", schema.CourseStatus.Draft);
    const otherInstructor = testDb
      .insert(schema.users)
      .values({
        name: "Other Instructor",
        email: "other-instructor@example.com",
        role: schema.UserRole.Instructor,
      })
      .returning()
      .get();
    testDb
      .insert(schema.courses)
      .values({
        title: "Other Course",
        slug: "other-course",
        description: "Other course",
        salesCopy: "Other course sales copy.",
        instructorId: otherInstructor.id,
        categoryId: quizBase.category.id,
        status: schema.CourseStatus.Published,
      })
      .run();

    const metrics = getQuizPerformanceMetrics(quizBase.instructor.id);

    expect(metrics.courses.map((course) => course.courseId)).toEqual([
      quizBase.course.id,
      archived.id,
    ]);
    expect(metrics.averageScore).toBeNull();
    expect(metrics.passRate).toBeNull();
  });

  it("uses only attempts inside the selected time range before choosing the best", () => {
    const quiz = createQuiz(quizBase.course.id, "Recent quiz");
    testDb
      .insert(schema.quizAttempts)
      .values([
        {
          userId: quizBase.user.id,
          quizId: quiz.id,
          score: 0.9,
          passed: true,
          attemptedAt: "2026-01-01T12:00:00.000Z",
        },
        {
          userId: quizBase.user.id,
          quizId: quiz.id,
          score: 0.5,
          passed: false,
          attemptedAt: "2026-02-01T12:00:00.000Z",
        },
        {
          userId: quizBase.user.id,
          quizId: quiz.id,
          score: 1,
          passed: true,
          attemptedAt: "2026-03-01T12:00:00.000Z",
        },
      ])
      .run();

    const metrics = getQuizPerformanceMetrics(
      quizBase.instructor.id,
      "30d",
      new Date("2026-02-15T12:00:00.000Z")
    );

    expect(metrics.averageScore).toBe(50);
    expect(metrics.passRate).toBe(0);
  });

  it("compares bounded quiz performance with the preceding equal window", () => {
    const quiz = createQuiz(quizBase.course.id, "Quiz trends");
    testDb
      .insert(schema.quizAttempts)
      .values([
        {
          userId: quizBase.user.id,
          quizId: quiz.id,
          score: 0.5,
          passed: false,
          attemptedAt: "2026-02-01T12:00:00.000Z",
        },
        {
          userId: quizBase.user.id,
          quizId: quiz.id,
          score: 0.75,
          passed: true,
          attemptedAt: "2026-02-10T12:00:00.000Z",
        },
      ])
      .run();

    expect(
      getQuizPerformanceMetrics(
        quizBase.instructor.id,
        "7d",
        new Date("2026-02-15T12:00:00.000Z")
      )
    ).toMatchObject({
      averageScore: 75,
      passRate: 100,
      averageScoreDelta: 50,
      passRateDelta: null,
    });
  });

  it("prefers a passed result when the best score is tied", () => {
    const quiz = createQuiz(quizBase.course.id, "Tie breaker quiz");
    testDb
      .insert(schema.quizAttempts)
      .values([
        {
          userId: quizBase.user.id,
          quizId: quiz.id,
          score: 0.7,
          passed: false,
        },
        { userId: quizBase.user.id, quizId: quiz.id, score: 0.7, passed: true },
      ])
      .run();

    const metrics = getQuizPerformanceMetrics(quizBase.instructor.id);

    expect(metrics.averageScore).toBe(70);
    expect(metrics.passRate).toBe(100);
  });
});

describe("analyticsService admin filtering", () => {
  beforeEach(() => {
    testDb = createTestDb();
  });

  it("gives admins a platform-wide course view with instructor names", () => {
    const { user, instructor, course, category } = seedBaseData(testDb);
    const secondInstructor = testDb
      .insert(schema.users)
      .values({
        name: "Second Instructor",
        email: "second-instructor@example.com",
        role: schema.UserRole.Instructor,
      })
      .returning()
      .get();
    const secondCourse = testDb
      .insert(schema.courses)
      .values({
        title: "Second Course",
        slug: "second-course",
        description: "Another course",
        salesCopy: "Sales copy",
        instructorId: secondInstructor.id,
        categoryId: category.id,
        status: schema.CourseStatus.Archived,
      })
      .returning()
      .get();
    testDb
      .insert(schema.courses)
      .values({
        title: "Draft Course",
        slug: "draft-course",
        description: "Not included",
        salesCopy: "Sales copy",
        instructorId: instructor.id,
        categoryId: category.id,
        status: schema.CourseStatus.Draft,
      })
      .run();
    testDb
      .insert(schema.enrollments)
      .values([
        { userId: user.id, courseId: course.id },
        { userId: user.id, courseId: secondCourse.id },
      ])
      .run();

    expect(getCourseAnalytics(null)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          courseId: course.id,
          instructorId: instructor.id,
          instructorName: "Test Instructor",
          enrollments: 1,
        }),
        expect.objectContaining({
          courseId: secondCourse.id,
          instructorId: secondInstructor.id,
          instructorName: "Second Instructor",
          enrollments: 1,
        }),
      ])
    );
    expect(getAnalyticsSummary(null)).toEqual({
      uniqueStudents: 1,
      totalEnrollments: 2,
    });
  });

  it("filters both course rows and KPIs by instructor", () => {
    const { user, instructor, course, category } = seedBaseData(testDb);
    const otherInstructor = testDb
      .insert(schema.users)
      .values({
        name: "Other Instructor",
        email: "other-instructor@example.com",
        role: schema.UserRole.Instructor,
      })
      .returning()
      .get();
    const otherStudent = testDb
      .insert(schema.users)
      .values({
        name: "Other Student",
        email: "other-student@example.com",
        role: schema.UserRole.Student,
      })
      .returning()
      .get();
    const otherCourse = testDb
      .insert(schema.courses)
      .values({
        title: "Other Course",
        slug: "other-course",
        description: "Other course",
        salesCopy: "Sales copy",
        instructorId: otherInstructor.id,
        categoryId: category.id,
        status: schema.CourseStatus.Published,
      })
      .returning()
      .get();
    testDb
      .insert(schema.enrollments)
      .values([
        { userId: user.id, courseId: course.id },
        { userId: otherStudent.id, courseId: otherCourse.id },
      ])
      .run();

    expect(getCourseAnalytics(instructor.id)).toEqual([
      expect.objectContaining({
        courseId: course.id,
        instructorId: instructor.id,
        enrollments: 1,
      }),
    ]);
    expect(getAnalyticsSummary(instructor.id)).toEqual({
      uniqueStudents: 1,
      totalEnrollments: 1,
    });
    expect(listCourseOwners()).toEqual(
      expect.arrayContaining([
        { id: instructor.id, name: "Test Instructor" },
        { id: otherInstructor.id, name: "Other Instructor" },
      ])
    );
  });
});

let adjacentBase: ReturnType<typeof seedBaseData>;

function createAdjacentCourse(
  instructorId: number,
  title: string,
  status = schema.CourseStatus.Published
) {
  return testDb
    .insert(schema.courses)
    .values({
      title,
      slug: title.toLowerCase().replaceAll(" ", "-"),
      description: title,
      salesCopy: title,
      instructorId,
      categoryId: adjacentBase.category.id,
      status,
    })
    .returning()
    .get();
}

function createAdjacentStudent(name: string) {
  return testDb
    .insert(schema.users)
    .values({
      name,
      email: `${name.toLowerCase().replaceAll(" ", "-")}@example.com`,
      role: schema.UserRole.Student,
    })
    .returning()
    .get();
}

function createAdjacentLesson(courseId: number) {
  const module = testDb
    .insert(schema.modules)
    .values({ courseId, title: "Module", position: 1 })
    .returning()
    .get();

  return testDb
    .insert(schema.lessons)
    .values({ moduleId: module.id, title: "Lesson", position: 1 })
    .returning()
    .get();
}

describe("analyticsService adjacent signals", () => {
  beforeEach(() => {
    testDb = createTestDb();
    adjacentBase = seedBaseData(testDb);
  });

  it("averages all ratings in the instructor's published and archived courses", () => {
    const second = createAdjacentStudent("Second Student");
    const archived = createAdjacentCourse(
      adjacentBase.instructor.id,
      "Archived Course",
      schema.CourseStatus.Archived
    );
    const draft = createAdjacentCourse(
      adjacentBase.instructor.id,
      "Draft Course",
      schema.CourseStatus.Draft
    );

    testDb
      .insert(schema.courseRatings)
      .values([
        {
          userId: adjacentBase.user.id,
          courseId: adjacentBase.course.id,
          rating: 5,
        },
        { userId: second.id, courseId: adjacentBase.course.id, rating: 4 },
        { userId: adjacentBase.user.id, courseId: archived.id, rating: 3 },
        { userId: second.id, courseId: draft.id, rating: 1 },
      ])
      .run();

    expect(getRatingSummary(adjacentBase.instructor.id)).toEqual({
      average: 4,
      count: 3,
    });
  });

  it("weights the platform average by ratings rather than course averages", () => {
    const otherInstructor = testDb
      .insert(schema.users)
      .values({
        name: "Other Instructor",
        email: "other-instructor@example.com",
        role: schema.UserRole.Instructor,
      })
      .returning()
      .get();
    const otherCourse = createAdjacentCourse(
      otherInstructor.id,
      "Other Course"
    );
    const students = ["Student Two", "Student Three"].map(
      createAdjacentStudent
    );

    testDb
      .insert(schema.courseRatings)
      .values([
        {
          userId: adjacentBase.user.id,
          courseId: adjacentBase.course.id,
          rating: 1,
        },
        { userId: students[0].id, courseId: otherCourse.id, rating: 5 },
        { userId: students[1].id, courseId: otherCourse.id, rating: 5 },
      ])
      .run();

    expect(getRatingSummary(null)).toEqual({ average: 3.7, count: 3 });
  });

  it("returns an empty rating summary when the scope has no ratings", () => {
    expect(getRatingSummary(adjacentBase.instructor.id)).toEqual({
      average: null,
      count: 0,
    });
  });

  it("counts the unanswered questions in the requested instructor scope", () => {
    const lesson = createAdjacentLesson(adjacentBase.course.id);

    testDb
      .insert(schema.comments)
      .values([
        {
          userId: adjacentBase.user.id,
          lessonId: lesson.id,
          parentId: null,
          body: "Question one",
        },
        {
          userId: adjacentBase.user.id,
          lessonId: lesson.id,
          parentId: null,
          body: "Question two",
        },
      ])
      .run();

    expect(getUnansweredQuestionCount(adjacentBase.instructor.id)).toBe(2);
  });
});
