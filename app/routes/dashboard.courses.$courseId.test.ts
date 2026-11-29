import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import { setCurrentUserId } from "~/lib/session";

let testDb: ReturnType<typeof createTestDb>;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

import { loader } from "./dashboard.courses.$courseId";

async function load(courseId: string, userId?: number, query = "") {
  const url = `http://localhost/dashboard/courses/${courseId}${query}`;
  const headers = userId
    ? {
        Cookie: await setCurrentUserId(
          new Request("http://localhost/dashboard"),
          userId
        ),
      }
    : undefined;
  const request = new Request(url, { headers });
  return loader({
    request,
    params: { courseId },
    url: new URL(url),
  } as never);
}

async function expectStatus(promise: Promise<unknown>, expected: number) {
  try {
    await promise;
    throw new Error(`Expected ${expected} response`);
  } catch (error) {
    const response = error as {
      status?: number;
      init?: { status?: number };
    };
    expect(response.status ?? response.init?.status).toBe(expected);
  }
}

describe("course drilldown loader", () => {
  beforeEach(() => {
    testDb = createTestDb();
  });

  it("returns 401, 400, 404, and 403 for their corresponding guards", async () => {
    const { user, instructor, course } = seedBaseData(testDb);

    await expectStatus(load("not-an-id"), 401);
    await expectStatus(load("not-an-id", instructor.id), 400);
    await expectStatus(load("9999", instructor.id), 404);
    await expectStatus(load(String(course.id), user.id), 403);
  });

  it("allows the owning instructor and preserves the normalized range", async () => {
    const { instructor, course } = seedBaseData(testDb);
    testDb
      .update(schema.courses)
      .set({ status: schema.CourseStatus.Draft })
      .run();

    const result = await load(String(course.id), instructor.id, "?range=30d");

    expect(result.course).toMatchObject({
      id: course.id,
      status: schema.CourseStatus.Draft,
    });
    expect(result.range).toBe("30d");
    expect(result.analytics).toBeDefined();
  });

  it("allows an admin but not another instructor", async () => {
    const { instructor, course } = seedBaseData(testDb);
    const admin = testDb
      .insert(schema.users)
      .values({
        name: "Admin",
        email: "admin-course@example.com",
        role: schema.UserRole.Admin,
      })
      .returning()
      .get();
    const otherInstructor = testDb
      .insert(schema.users)
      .values({
        name: "Other",
        email: "other-course@example.com",
        role: schema.UserRole.Instructor,
      })
      .returning()
      .get();

    await expectStatus(load(String(course.id), otherInstructor.id), 403);
    await expect(load(String(course.id), admin.id)).resolves.toMatchObject({
      course: { instructorId: instructor.id },
      isAdmin: true,
    });
  });
});
