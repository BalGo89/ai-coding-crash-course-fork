import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { afterAll, beforeAll, expect, it } from "vitest";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDirectory, "..");
const seedDatabaseDirectory = path.join(
  projectRoot,
  `.seed-test-${process.pid}`
);

let database: Database.Database;

beforeAll(() => {
  fs.mkdirSync(seedDatabaseDirectory, { recursive: true });
  execFileSync(
    process.execPath,
    [
      path.join(projectRoot, "node_modules", "tsx", "dist", "cli.mjs"),
      path.join(projectRoot, "scripts", "seed.ts"),
    ],
    { cwd: seedDatabaseDirectory, stdio: "pipe" }
  );
  database = new Database(path.join(seedDatabaseDirectory, "data.db"), {
    readonly: true,
  });
}, 30_000);

afterAll(() => {
  database?.close();
  fs.rmSync(seedDatabaseDirectory, { recursive: true, force: true });
});

it("seeds realistic analytics activity across Sarah's published courses", () => {
  const sarahCourseIds = database
    .prepare(
      `SELECT courses.id
       FROM courses
       JOIN users ON users.id = courses.instructor_id
       WHERE users.email = 'sarah.chen@ralph.dev'
         AND courses.status = 'published'`
    )
    .all()
    .map((row) => (row as { id: number }).id);

  expect(sarahCourseIds.length).toBeGreaterThanOrEqual(2);

  const purchaseTypes = database
    .prepare(
      `SELECT
         MAX(p.amount_paid >= c.price
             AND NOT EXISTS (
               SELECT 1 FROM coupons cp WHERE cp.purchase_id = p.id
             )) AS full_price,
         MAX(p.amount_paid > 0
             AND p.amount_paid < c.price
             AND NOT EXISTS (
               SELECT 1 FROM coupons cp WHERE cp.purchase_id = p.id
             )) AS ppp,
         MAX(EXISTS (
           SELECT 1 FROM coupons cp WHERE cp.purchase_id = p.id
         )) AS team
       FROM purchases p
       JOIN courses c ON c.id = p.course_id
       WHERE p.course_id IN (${sarahCourseIds.map(() => "?").join(", ")})`
    )
    .get(...sarahCourseIds) as {
    full_price: number;
    ppp: number;
    team: number;
  };

  expect(purchaseTypes).toEqual({ full_price: 1, ppp: 1, team: 1 });

  const activityWindows = [
    ["purchases", "created_at"],
    ["enrollments", "enrolled_at"],
    ["course_ratings", "created_at"],
  ] as const;

  for (const [table, timestampColumn] of activityWindows) {
    const window = database
      .prepare(
        `SELECT MIN(${timestampColumn}) AS oldest,
                MAX(${timestampColumn}) AS newest
         FROM ${table}
         WHERE course_id IN (${sarahCourseIds.map(() => "?").join(", ")})`
      )
      .get(...sarahCourseIds) as { oldest: string; newest: string };

    expect(window.oldest).toBeTruthy();
    expect(Date.now() - new Date(window.oldest).getTime()).toBeLessThanOrEqual(
      91 * 24 * 60 * 60 * 1000
    );
    expect(Date.now() - new Date(window.oldest).getTime()).toBeGreaterThan(
      60 * 24 * 60 * 60 * 1000
    );
    expect(new Date(window.newest).getTime()).toBeLessThanOrEqual(Date.now());
  }

  const quizWindow = database
    .prepare(
      `SELECT MIN(qa.attempted_at) AS oldest,
              MAX(qa.attempted_at) AS newest
       FROM quiz_attempts qa
       JOIN quizzes q ON q.id = qa.quiz_id
       JOIN lessons l ON l.id = q.lesson_id
       JOIN modules m ON m.id = l.module_id
       WHERE m.course_id IN (${sarahCourseIds.map(() => "?").join(", ")})`
    )
    .get(...sarahCourseIds) as { oldest: string; newest: string };

  expect(
    Date.now() - new Date(quizWindow.oldest).getTime()
  ).toBeLessThanOrEqual(91 * 24 * 60 * 60 * 1000);
  expect(Date.now() - new Date(quizWindow.oldest).getTime()).toBeGreaterThan(
    60 * 24 * 60 * 60 * 1000
  );

  const progressWindow = database
    .prepare(
      `SELECT MIN(lp.completed_at) AS oldest,
              MAX(lp.completed_at) AS newest
       FROM lesson_progress lp
       JOIN lessons l ON l.id = lp.lesson_id
       JOIN modules m ON m.id = l.module_id
       WHERE m.course_id IN (${sarahCourseIds.map(() => "?").join(", ")})`
    )
    .get(...sarahCourseIds) as { oldest: string; newest: string };

  expect(
    Date.now() - new Date(progressWindow.oldest).getTime()
  ).toBeLessThanOrEqual(91 * 24 * 60 * 60 * 1000);
  expect(
    Date.now() - new Date(progressWindow.oldest).getTime()
  ).toBeGreaterThan(60 * 24 * 60 * 60 * 1000);
  expect(new Date(progressWindow.newest).getTime()).toBeLessThanOrEqual(
    Date.now()
  );

  const completionStates = database
    .prepare(
      `WITH course_sizes AS (
         SELECT c.id AS course_id, COUNT(l.id) AS lesson_count
         FROM courses c
         JOIN modules m ON m.course_id = c.id
         JOIN lessons l ON l.module_id = m.id
         WHERE c.id IN (${sarahCourseIds.map(() => "?").join(", ")})
         GROUP BY c.id
       ),
       learner_progress AS (
         SELECT e.course_id, e.user_id,
                COUNT(lp.id) AS completed_lessons,
                cs.lesson_count
         FROM enrollments e
         JOIN course_sizes cs ON cs.course_id = e.course_id
         LEFT JOIN lesson_progress lp
           ON lp.user_id = e.user_id
          AND lp.status = 'completed'
          AND lp.lesson_id IN (
            SELECT l.id
            FROM lessons l
            JOIN modules m ON m.id = l.module_id
            WHERE m.course_id = e.course_id
          )
         GROUP BY e.course_id, e.user_id, cs.lesson_count
       )
       SELECT
         MAX(completed_lessons = lesson_count) AS fully_completed,
         MAX(completed_lessons > 0 AND completed_lessons < lesson_count) AS partial
       FROM learner_progress`
    )
    .get(...sarahCourseIds) as { fully_completed: number; partial: number };

  expect(completionStates).toEqual({ fully_completed: 1, partial: 1 });
});
