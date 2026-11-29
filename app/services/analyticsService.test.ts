import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";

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
