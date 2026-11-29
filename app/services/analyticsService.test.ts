import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";

let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

import { getQuizPerformanceMetrics } from "./analyticsService";

function createCourse(title: string, slug: string, status = schema.CourseStatus.Published) {
  return testDb
    .insert(schema.courses)
    .values({
      title,
      slug,
      description: `${title} description`,
      salesCopy: `${title} sales copy.`,
      instructorId: base.instructor.id,
      categoryId: base.category.id,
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
    base = seedBaseData(testDb);
  });

  it("uses each student's best attempt per quiz for overview and course metrics", () => {
    const quiz = createQuiz(base.course.id, "TypeScript quiz");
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
        { userId: base.user.id, quizId: quiz.id, score: 0.4, passed: false },
        { userId: base.user.id, quizId: quiz.id, score: 0.8, passed: true },
        {
          userId: secondStudent.id,
          quizId: quiz.id,
          score: 0.6,
          passed: false,
        },
      ])
      .run();

    const metrics = getQuizPerformanceMetrics(base.instructor.id);

    expect(metrics).toEqual({
      averageScore: 70,
      passRate: 50,
      courses: [
        {
          courseId: base.course.id,
          courseTitle: base.course.title,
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
        categoryId: base.category.id,
        status: schema.CourseStatus.Published,
      })
      .run();

    const metrics = getQuizPerformanceMetrics(base.instructor.id);

    expect(metrics.courses.map((course) => course.courseId)).toEqual([
      base.course.id,
      archived.id,
    ]);
    expect(metrics.averageScore).toBeNull();
    expect(metrics.passRate).toBeNull();
  });

  it("uses only attempts inside the selected time range before choosing the best", () => {
    const quiz = createQuiz(base.course.id, "Recent quiz");
    testDb
      .insert(schema.quizAttempts)
      .values([
        {
          userId: base.user.id,
          quizId: quiz.id,
          score: 0.9,
          passed: true,
          attemptedAt: "2026-01-01T12:00:00.000Z",
        },
        {
          userId: base.user.id,
          quizId: quiz.id,
          score: 0.5,
          passed: false,
          attemptedAt: "2026-02-01T12:00:00.000Z",
        },
        {
          userId: base.user.id,
          quizId: quiz.id,
          score: 1,
          passed: true,
          attemptedAt: "2026-03-01T12:00:00.000Z",
        },
      ])
      .run();

    const metrics = getQuizPerformanceMetrics(
      base.instructor.id,
      "30d",
      new Date("2026-02-15T12:00:00.000Z")
    );

    expect(metrics.averageScore).toBe(50);
    expect(metrics.passRate).toBe(0);
  });

  it("prefers a passed result when the best score is tied", () => {
    const quiz = createQuiz(base.course.id, "Tie breaker quiz");
    testDb
      .insert(schema.quizAttempts)
      .values([
        { userId: base.user.id, quizId: quiz.id, score: 0.7, passed: false },
        { userId: base.user.id, quizId: quiz.id, score: 0.7, passed: true },
      ])
      .run();

    const metrics = getQuizPerformanceMetrics(base.instructor.id);

    expect(metrics.averageScore).toBe(70);
    expect(metrics.passRate).toBe(100);
  });
});
