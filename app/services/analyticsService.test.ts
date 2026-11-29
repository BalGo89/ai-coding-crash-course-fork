import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";

let testDb: ReturnType<typeof createTestDb>;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

import {
  getAnalyticsSummary,
  getCourseAnalytics,
  listCourseOwners,
} from "./analyticsService";

describe("analyticsService", () => {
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
