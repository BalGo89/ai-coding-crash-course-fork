import { Link, useSearchParams } from "react-router";
import type { Route } from "./+types/dashboard";
import { getUserEnrolledCourses } from "~/services/enrollmentService";
import {
  calculateProgress,
  getCompletedLessonCount,
  getTotalLessonCount,
  getNextIncompleteLesson,
} from "~/services/progressService";
import { getCurrentUserId } from "~/lib/session";
import { getUserById } from "~/services/userService";
import {
  getAnalyticsSummary,
  getCourseAnalytics,
  listCourseOwners,
} from "~/services/analyticsService";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "~/components/ui/card";
import { Button } from "~/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Skeleton } from "~/components/ui/skeleton";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  GraduationCap,
  PlayCircle,
} from "lucide-react";
import { CourseImage } from "~/components/course-image";
import { data, isRouteErrorResponse } from "react-router";
import { UserRole } from "~/db/schema";

export function meta() {
  return [
    { title: "Dashboard — Cadence" },
    { name: "description", content: "Your enrolled courses and progress" },
  ];
}

export async function loader({ request, url }: Route.LoaderArgs) {
  const currentUserId = await getCurrentUserId(request);

  if (!currentUserId) {
    throw data("Select a user from the DevUI panel to view your dashboard.", {
      status: 401,
    });
  }

  const currentUser = getUserById(currentUserId);
  if (!currentUser) {
    throw data("Select a user from the DevUI panel to view your dashboard.", {
      status: 401,
    });
  }

  const enrolledCourses = getUserEnrolledCourses(currentUserId);

  const coursesWithProgress = enrolledCourses.map((enrollment) => {
    const progress = calculateProgress(
      currentUserId,
      enrollment.courseId,
      false,
      false
    );
    const completedLessons = getCompletedLessonCount(
      currentUserId,
      enrollment.courseId
    );
    const totalLessons = getTotalLessonCount(enrollment.courseId);
    const nextLesson = getNextIncompleteLesson(
      currentUserId,
      enrollment.courseId
    );
    const isCompleted = enrollment.completedAt !== null;

    return {
      ...enrollment,
      progress,
      completedLessons,
      totalLessons,
      nextLessonId: nextLesson?.id ?? null,
      isCompleted,
    };
  });

  const completedCourses = coursesWithProgress.filter((c) => c.isCompleted);
  const inProgressCourses = coursesWithProgress.filter((c) => !c.isCompleted);
  const isAdmin = currentUser.role === UserRole.Admin;
  const isAnalyticsUser = isAdmin || currentUser.role === UserRole.Instructor;
  const parsedInstructorId = Number(url.searchParams.get("instructor"));
  const instructorId = isAdmin
    ? Number.isInteger(parsedInstructorId) && parsedInstructorId > 0
      ? parsedInstructorId
      : null
    : isAnalyticsUser
      ? currentUserId
      : null;
  const view =
    url.searchParams.get("view") === "learning" ? "learning" : "analytics";

  return {
    inProgressCourses,
    completedCourses,
    isAnalyticsUser,
    isAdmin,
    instructorId,
    view,
    summary: isAnalyticsUser ? getAnalyticsSummary(instructorId) : null,
    courses: isAnalyticsUser ? getCourseAnalytics(instructorId) : [],
    instructors: isAdmin ? listCourseOwners() : [],
  };
}

function DashboardCardSkeleton() {
  return (
    <Card className="flex flex-col">
      <Skeleton className="aspect-video rounded-b-none rounded-t-lg" />
      <CardHeader>
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-4 w-full" />
      </CardHeader>
      <CardContent className="flex-1">
        <div className="mb-2 flex items-center justify-between">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-10" />
        </div>
        <Skeleton className="h-2 w-full rounded-full" />
      </CardContent>
      <CardFooter>
        <Skeleton className="h-10 w-full" />
      </CardFooter>
    </Card>
  );
}

export function HydrateFallback() {
  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      <div className="mb-8">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="mt-2 h-5 w-64" />
      </div>
      <Skeleton className="mb-4 h-6 w-32" />
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <DashboardCardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}

export default function Dashboard({ loaderData }: Route.ComponentProps) {
  const {
    inProgressCourses,
    completedCourses,
    isAnalyticsUser,
    isAdmin,
    instructorId,
    view,
    summary,
    courses,
    instructors,
  } = loaderData;
  const totalCourses = inProgressCourses.length + completedCourses.length;
  const [searchParams, setSearchParams] = useSearchParams();

  function setInstructor(value: string) {
    const next = new URLSearchParams(searchParams);
    if (value === "all") {
      next.delete("instructor");
    } else {
      next.set("instructor", value);
    }
    setSearchParams(next);
  }

  const showAnalytics = isAnalyticsUser && view === "analytics";

  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      {/* Breadcrumb */}
      <nav className="mb-6 text-sm text-muted-foreground">
        <Link to="/" className="hover:text-foreground">
          Home
        </Link>
        <span className="mx-2">/</span>
        <span className="text-foreground">Dashboard</span>
      </nav>

      {isAnalyticsUser && (
        <div className="mb-6 flex gap-2 border-b">
          <Link
            to={{
              pathname: "/dashboard",
              search:
                !isAdmin || instructorId === null
                  ? ""
                  : `?instructor=${instructorId}`,
            }}
            className={`border-b-2 px-3 py-2 text-sm font-medium ${
              showAnalytics
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground"
            }`}
          >
            Analytics
          </Link>
          <Link
            to={{
              pathname: "/dashboard",
              search: `?view=learning${
                !isAdmin || instructorId === null
                  ? ""
                  : `&instructor=${instructorId}`
              }`,
            }}
            className={`border-b-2 px-3 py-2 text-sm font-medium ${
              showAnalytics
                ? "border-transparent text-muted-foreground"
                : "border-primary text-foreground"
            }`}
          >
            My Learning
          </Link>
        </div>
      )}

      {showAnalytics && summary ? (
        <>
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-3xl font-bold">Analytics</h1>
              <p className="mt-1 text-muted-foreground">
                {isAdmin && instructorId === null
                  ? "Performance across every instructor on the platform."
                  : "Performance for your published and archived courses."}
              </p>
            </div>
            {isAdmin && (
              <Select
                value={instructorId === null ? "all" : String(instructorId)}
                onValueChange={setInstructor}
              >
                <SelectTrigger aria-label="Instructor" className="w-56">
                  <SelectValue>
                    {instructors.find((one) => one.id === instructorId)?.name ??
                      "All instructors"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All instructors</SelectItem>
                  {instructors.map((instructor) => (
                    <SelectItem
                      key={instructor.id}
                      value={String(instructor.id)}
                    >
                      {instructor.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="mb-8 grid gap-4 sm:grid-cols-2">
            <Card>
              <CardContent className="p-6">
                <p className="text-sm font-medium text-muted-foreground">
                  Unique students
                </p>
                <p className="mt-2 text-3xl font-bold">
                  {summary.uniqueStudents}
                </p>
                {summary.totalEnrollments !== summary.uniqueStudents && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {summary.totalEnrollments} total enrollments
                  </p>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-6">
                <p className="text-sm font-medium text-muted-foreground">
                  Course enrollments
                </p>
                <p className="mt-2 text-3xl font-bold">
                  {summary.totalEnrollments}
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="font-semibold">Courses</CardHeader>
            <CardContent className="overflow-x-auto">
              {courses.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No published or archived courses.
                </p>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead className="border-b text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Course</th>
                      {isAdmin && (
                        <th className="px-3 py-2 font-medium">Instructor</th>
                      )}
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 text-right font-medium">
                        Enrollments
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {courses.map((course) => (
                      <tr
                        key={course.courseId}
                        className="border-b last:border-0"
                      >
                        <td className="px-3 py-3 font-medium">
                          {course.title}
                        </td>
                        {isAdmin && (
                          <td className="px-3 py-3 text-muted-foreground">
                            {course.instructorName || "—"}
                          </td>
                        )}
                        <td className="px-3 py-3 capitalize">
                          {course.status}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          {course.enrollments || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </>
      ) : (
        <>
          <div className="mb-8">
            <h1 className="text-3xl font-bold">My Dashboard</h1>
            <p className="mt-1 text-muted-foreground">
              Track your learning progress
            </p>
          </div>

          {totalCourses === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <GraduationCap className="mb-4 size-12 text-muted-foreground/50" />
              <h2 className="text-lg font-medium">No enrolled courses</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Browse the catalog to find courses and start learning.
              </p>
              <Link to="/courses" className="mt-4">
                <Button>Browse Courses</Button>
              </Link>
            </div>
          ) : (
            <div className="space-y-8">
              {/* In Progress Courses */}
              {inProgressCourses.length > 0 && (
                <section>
                  <h2 className="mb-4 text-xl font-semibold">In Progress</h2>
                  <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {inProgressCourses.map((course) => (
                      <Card
                        key={course.enrollmentId}
                        className="flex flex-col overflow-hidden pt-0"
                      >
                        <Link
                          to={`/courses/${course.courseSlug}`}
                          className="aspect-video overflow-hidden"
                        >
                          <CourseImage
                            src={course.coverImageUrl}
                            alt={course.courseTitle}
                            className="h-full w-full object-cover transition-transform hover:scale-105"
                          />
                        </Link>
                        <CardHeader>
                          <Link
                            to={`/courses/${course.courseSlug}`}
                            className="text-lg font-semibold leading-tight hover:text-primary"
                          >
                            {course.courseTitle}
                          </Link>
                          <p className="line-clamp-2 text-sm text-muted-foreground">
                            {course.courseDescription}
                          </p>
                        </CardHeader>
                        <CardContent className="flex-1">
                          <div className="mb-2 flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">
                              {course.completedLessons} / {course.totalLessons}{" "}
                              lessons
                            </span>
                            <span className="font-medium">
                              {course.progress}%
                            </span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-primary transition-all"
                              style={{ width: `${course.progress}%` }}
                            />
                          </div>
                        </CardContent>
                        <CardFooter>
                          {course.nextLessonId ? (
                            <Link
                              to={`/courses/${course.courseSlug}/lessons/${course.nextLessonId}`}
                              className="w-full"
                            >
                              <Button className="w-full" variant="outline">
                                <PlayCircle className="mr-2 size-4" />
                                Continue Learning
                              </Button>
                            </Link>
                          ) : (
                            <Link
                              to={`/courses/${course.courseSlug}`}
                              className="w-full"
                            >
                              <Button className="w-full" variant="outline">
                                <BookOpen className="mr-2 size-4" />
                                View Course
                              </Button>
                            </Link>
                          )}
                        </CardFooter>
                      </Card>
                    ))}
                  </div>
                </section>
              )}

              {/* Completed Courses */}
              {completedCourses.length > 0 && (
                <section>
                  <h2 className="mb-4 text-xl font-semibold">Completed</h2>
                  <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {completedCourses.map((course) => (
                      <Card
                        key={course.enrollmentId}
                        className="flex flex-col overflow-hidden pt-0"
                      >
                        <Link
                          to={`/courses/${course.courseSlug}`}
                          className="relative aspect-video overflow-hidden"
                        >
                          <CourseImage
                            src={course.coverImageUrl}
                            alt={course.courseTitle}
                            className="h-full w-full object-cover transition-transform hover:scale-105"
                          />
                          <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                            <CheckCircle2 className="size-12 text-white" />
                          </div>
                        </Link>
                        <CardHeader>
                          <Link
                            to={`/courses/${course.courseSlug}`}
                            className="text-lg font-semibold leading-tight hover:text-primary"
                          >
                            {course.courseTitle}
                          </Link>
                          <p className="line-clamp-2 text-sm text-muted-foreground">
                            {course.courseDescription}
                          </p>
                        </CardHeader>
                        <CardContent className="flex-1">
                          <div className="flex items-center gap-2 text-sm text-green-600">
                            <CheckCircle2 className="size-4" />
                            <span>
                              Completed — {course.totalLessons} lessons
                            </span>
                          </div>
                        </CardContent>
                        <CardFooter>
                          <Link
                            to={`/courses/${course.courseSlug}`}
                            className="w-full"
                          >
                            <Button className="w-full" variant="outline">
                              <BookOpen className="mr-2 size-4" />
                              Review Course
                            </Button>
                          </Link>
                        </CardFooter>
                      </Card>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = "Something went wrong";
  let message = "An unexpected error occurred while loading your dashboard.";

  if (isRouteErrorResponse(error)) {
    if (error.status === 401) {
      title = "Sign in required";
      message =
        typeof error.data === "string"
          ? error.data
          : "Please select a user from the DevUI panel.";
    } else {
      title = `Error ${error.status}`;
      message = typeof error.data === "string" ? error.data : error.statusText;
    }
  }

  return (
    <div className="flex min-h-[50vh] items-center justify-center p-6">
      <div className="text-center">
        <AlertTriangle className="mx-auto mb-4 size-12 text-muted-foreground" />
        <h1 className="mb-2 text-2xl font-bold">{title}</h1>
        <p className="mb-6 text-muted-foreground">{message}</p>
        <div className="flex items-center justify-center gap-3">
          <Link to="/courses">
            <Button variant="outline">Browse Courses</Button>
          </Link>
          <Link to="/">
            <Button>Go Home</Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
