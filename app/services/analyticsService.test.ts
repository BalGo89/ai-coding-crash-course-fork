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

import {
  getRatingSummary,
  getUnansweredQuestionCount,
} from "./analyticsService";

function createCourse(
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
      categoryId: base.category.id,
      status,
    })
    .returning()
    .get();
}

function createStudent(name: string) {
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

function createLesson(courseId: number) {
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
    base = seedBaseData(testDb);
  });

  it("averages all ratings in the instructor's published and archived courses", () => {
    const second = createStudent("Second Student");
    const archived = createCourse(
      base.instructor.id,
      "Archived Course",
      schema.CourseStatus.Archived
    );
    const draft = createCourse(
      base.instructor.id,
      "Draft Course",
      schema.CourseStatus.Draft
    );

    testDb
      .insert(schema.courseRatings)
      .values([
        { userId: base.user.id, courseId: base.course.id, rating: 5 },
        { userId: second.id, courseId: base.course.id, rating: 4 },
        { userId: base.user.id, courseId: archived.id, rating: 3 },
        { userId: second.id, courseId: draft.id, rating: 1 },
      ])
      .run();

    expect(getRatingSummary(base.instructor.id)).toEqual({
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
    const otherCourse = createCourse(otherInstructor.id, "Other Course");
    const students = ["Student Two", "Student Three"].map(createStudent);

    testDb
      .insert(schema.courseRatings)
      .values([
        { userId: base.user.id, courseId: base.course.id, rating: 1 },
        { userId: students[0].id, courseId: otherCourse.id, rating: 5 },
        { userId: students[1].id, courseId: otherCourse.id, rating: 5 },
      ])
      .run();

    expect(getRatingSummary(null)).toEqual({ average: 3.7, count: 3 });
  });

  it("returns an empty rating summary when the scope has no ratings", () => {
    expect(getRatingSummary(base.instructor.id)).toEqual({
      average: null,
      count: 0,
    });
  });

  it("counts the unanswered questions in the requested instructor scope", () => {
    const lesson = createLesson(base.course.id);

    testDb
      .insert(schema.comments)
      .values([
        {
          userId: base.user.id,
          lessonId: lesson.id,
          parentId: null,
          body: "Question one",
        },
        {
          userId: base.user.id,
          lessonId: lesson.id,
          parentId: null,
          body: "Question two",
        },
      ])
      .run();

    expect(getUnansweredQuestionCount(base.instructor.id)).toBe(2);
  });
});
