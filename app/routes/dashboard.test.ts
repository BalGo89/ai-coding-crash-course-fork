import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import { setCurrentUserId } from "~/lib/session";
import { beforeEach, describe, expect, it, vi } from "vitest";

let testDb: ReturnType<typeof createTestDb>;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

import { loader } from "./dashboard";

describe("dashboard loader analytics filtering", () => {
  beforeEach(() => {
    testDb = createTestDb();
  });

  it("uses the admin instructor URL filter for both KPIs and course rows", async () => {
    const { user, instructor, course, category } = seedBaseData(testDb);
    const admin = testDb
      .insert(schema.users)
      .values({
        name: "Admin",
        email: "admin@example.com",
        role: schema.UserRole.Admin,
      })
      .returning()
      .get();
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
        title: "Other Course",
        slug: "other-course",
        description: "Other",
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
        { userId: user.id, courseId: otherCourse.id },
      ])
      .run();
    const cookie = await setCurrentUserId(
      new Request("http://localhost/dashboard"),
      admin.id
    );
    const request = new Request(
      `http://localhost/dashboard?instructor=${instructor.id}`,
      { headers: { Cookie: cookie } }
    );

    const result = await loader({
      request,
      url: new URL(request.url),
    } as never);

    expect(result).toMatchObject({
      isAdmin: true,
      instructorId: instructor.id,
      summary: { uniqueStudents: 1, totalEnrollments: 1 },
    });
    expect(result.courses).toEqual([
      expect.objectContaining({
        courseId: course.id,
        instructorId: instructor.id,
      }),
    ]);
  });

  it.each([
    ["", "all"],
    ["invalid", "all"],
    ["7d", "7d"],
    ["30d", "30d"],
    ["90d", "90d"],
    ["all", "all"],
  ])("normalizes range=%s to %s", async (value, expected) => {
    const { instructor } = seedBaseData(testDb);
    const cookie = await setCurrentUserId(
      new Request("http://localhost/dashboard"),
      instructor.id
    );
    const request = new Request(
      `http://localhost/dashboard${value ? `?range=${value}` : ""}`,
      { headers: { Cookie: cookie } }
    );

    const result = await loader({
      request,
      url: new URL(request.url),
    } as never);

    expect(result.range).toBe(expected);
  });
});
