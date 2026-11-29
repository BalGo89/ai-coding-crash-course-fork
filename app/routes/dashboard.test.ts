import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import { setCurrentUserId } from "~/lib/session";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

  afterEach(() => {
    vi.useRealTimers();
  });

  it("loads range-filtered chart data with a deterministic clock", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-15T12:00:00.000Z"));
    const { instructor, user, course } = seedBaseData(testDb);
    testDb
      .insert(schema.purchases)
      .values({
        userId: user.id,
        courseId: course.id,
        amountPaid: 4_500,
        createdAt: "2026-02-10T08:00:00.000Z",
      })
      .run();
    const cookie = await setCurrentUserId(
      new Request("http://localhost/dashboard"),
      instructor.id
    );
    const request = new Request("http://localhost/dashboard?range=7d", {
      headers: { Cookie: cookie },
    });

    const result = await loader({
      request,
      url: new URL(request.url),
    } as never);

    expect(result.trends).toEqual([
      { date: "2026-02-08", revenueCents: 0, enrollments: 0 },
      { date: "2026-02-09", revenueCents: 0, enrollments: 0 },
      { date: "2026-02-10", revenueCents: 4_500, enrollments: 0 },
      { date: "2026-02-11", revenueCents: 0, enrollments: 0 },
      { date: "2026-02-12", revenueCents: 0, enrollments: 0 },
      { date: "2026-02-13", revenueCents: 0, enrollments: 0 },
      { date: "2026-02-14", revenueCents: 0, enrollments: 0 },
      { date: "2026-02-15", revenueCents: 0, enrollments: 0 },
    ]);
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
