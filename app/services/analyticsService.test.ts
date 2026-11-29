import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";

let testDb: ReturnType<typeof createTestDb>;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

import { getCourseRevenue, getGrossRevenue } from "./analyticsService";
import { createPurchase } from "./purchaseService";

describe("analyticsService earnings", () => {
  let base: ReturnType<typeof seedBaseData>;

  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
  });

  it("sums every amount paid for eligible courses as gross revenue", () => {
    createPurchase(base.user.id, base.course.id, 4_999, "US");
    createPurchase(base.instructor.id, base.course.id, 2_500, "IN");

    expect(getGrossRevenue()).toBe(7_499);
  });

  it("groups gross revenue by course without changing the recorded amounts", () => {
    const secondCourse = testDb
      .insert(schema.courses)
      .values({
        title: "Archived Course",
        slug: "archived-course",
        description: "An archived course",
        salesCopy: "## Archived course",
        instructorId: base.instructor.id,
        categoryId: base.category.id,
        status: schema.CourseStatus.Archived,
      })
      .returning()
      .get();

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
    const otherInstructor = testDb
      .insert(schema.users)
      .values({
        name: "Other Instructor",
        email: "other@example.com",
        role: schema.UserRole.Instructor,
      })
      .returning()
      .get();
    const otherCourse = testDb
      .insert(schema.courses)
      .values({
        title: "Other Published Course",
        slug: "other-published",
        description: "Another instructor's course",
        salesCopy: "## Another course",
        instructorId: otherInstructor.id,
        categoryId: base.category.id,
        status: schema.CourseStatus.Published,
      })
      .returning()
      .get();
    const draftCourse = testDb
      .insert(schema.courses)
      .values({
        title: "Draft Course",
        slug: "draft-course",
        description: "A draft course",
        salesCopy: "## Draft course",
        instructorId: base.instructor.id,
        categoryId: base.category.id,
        status: schema.CourseStatus.Draft,
      })
      .returning()
      .get();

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
