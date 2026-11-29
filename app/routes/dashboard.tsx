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
import { getCourseRatingSummaries } from "~/services/courseRatingService";
import {
  getAnalyticsSummary,
  getCompletionAnalytics,
  getCourseAnalytics,
  listCourseOwners,
  getQuizPerformanceMetrics,
  getRatingSummary,
  getUnansweredQuestionCount,
  getAnalyticsTrends,
  type AnalyticsRange,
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
import { StarRating } from "~/components/star-rating";
import { AnalyticsChartCard } from "~/components/analytics-chart-card";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  DollarSign,
  GraduationCap,
  PlayCircle,
  MessageCircle,
  Trophy,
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
  const rangeParam = new URL(request.url).searchParams.get("range");
  const range: AnalyticsRange =
    rangeParam === "7d" || rangeParam === "30d" || rangeParam === "90d"
      ? rangeParam
      : "all";
  const now = new Date();
  const completionAnalytics = isAnalyticsUser
    ? getCompletionAnalytics(instructorId, range, now)
    : null;
  const ratingSummaries = getCourseRatingSummaries(
    completionAnalytics?.courses.map((course) => course.courseId) ?? []
  );
  const analytics = completionAnalytics
    ? {
        ...completionAnalytics,
        courses: completionAnalytics.courses.map((course) => ({
          ...course,
          ratingAverage: ratingSummaries.get(course.courseId)?.average ?? null,
          ratingCount: ratingSummaries.get(course.courseId)?.count ?? 0,
        })),
      }
    : null;
  const quizAnalytics = analytics
    ? getQuizPerformanceMetrics(instructorId, range, now)
    : null;
  const ratingSummary = isAnalyticsUser ? getRatingSummary(instructorId) : null;
  const unansweredQuestions = isAnalyticsUser
    ? getUnansweredQuestionCount(instructorId)
    : 0;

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

  return {
    analytics,
    quizAnalytics,
    trends: isAnalyticsUser ? getAnalyticsTrends(instructorId, range, now) : [],
    range,
    ratingSummary,
    unansweredQuestions,
    isAnalyticsUser,
    isAdmin,
    instructorId,
    view,
    summary: isAnalyticsUser
      ? getAnalyticsSummary(instructorId, range, now)
      : null,
    courses: isAnalyticsUser
      ? getCourseAnalytics(instructorId, range, now)
      : [],
    instructors: isAdmin ? listCourseOwners() : [],
    inProgressCourses,
    completedCourses,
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
    analytics,
    quizAnalytics,
    trends,
    range,
    ratingSummary,
    unansweredQuestions,
    isAnalyticsUser,
    isAdmin,
    instructorId,
    view,
    summary,
    instructors,
    inProgressCourses,
    completedCourses,
  } = loaderData;
  const [searchParams, setSearchParams] = useSearchParams();

  function setInstructor(value: string) {
    const next = new URLSearchParams(searchParams);
    if (value === "all") next.delete("instructor");
    else next.set("instructor", value);
    next.delete("view");
    setSearchParams(next);
  }

  function setRange(value: AnalyticsRange) {
    const next = new URLSearchParams(searchParams);
    if (value === "all") next.delete("range");
    else next.set("range", value);
    setSearchParams(next);
  }

  const showAnalytics = isAnalyticsUser && view === "analytics";
  const analyticsParams = new URLSearchParams();
  if (instructorId) analyticsParams.set("instructor", String(instructorId));
  if (range !== "all") analyticsParams.set("range", range);
  const learningParams = new URLSearchParams(analyticsParams);
  learningParams.set("view", "learning");
  const analyticsUrl = `/dashboard${analyticsParams.size ? `?${analyticsParams}` : ""}`;
  const learningUrl = `/dashboard?${learningParams}`;

  if (analytics && showAnalytics) {
    const formatPercent = (value: number | null) =>
      value === null ? "—" : `${value}%`;

    return (
      <div className="mx-auto max-w-7xl p-6 lg:p-8">
        {isAnalyticsUser && (
          <div className="mb-6 flex gap-2 border-b">
            <Link
              to={analyticsUrl}
              className="border-b-2 border-primary px-3 py-2 text-sm font-medium"
            >
              Analytics
            </Link>
            <Link
              to={learningUrl}
              className="border-b-2 border-transparent px-3 py-2 text-sm font-medium text-muted-foreground"
            >
              My Learning
            </Link>
          </div>
        )}
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold">Analytics</h1>
            <p className="mt-1 text-muted-foreground">
              {isAdmin && instructorId === null
                ? "Performance across every instructor on the platform."
                : "Track learner performance across your courses."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Select
              value={range}
              onValueChange={(value) => setRange(value as AnalyticsRange)}
            >
              <SelectTrigger aria-label="Time range" className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7d">Last 7 days</SelectItem>
                <SelectItem value="30d">Last 30 days</SelectItem>
                <SelectItem value="90d">Last 90 days</SelectItem>
                <SelectItem value="all">All time</SelectItem>
              </SelectContent>
            </Select>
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
                  {instructors.map((one) => (
                    <SelectItem key={one.id} value={String(one.id)}>
                      {one.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        </div>

        {summary && (
          <div className="mb-8 grid gap-4 sm:grid-cols-2">
            <Card>
              <CardContent className="p-6">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm text-muted-foreground">
                    {range === "all" ? "Unique students" : "New students"}
                  </p>
                  <DeltaBadge
                    range={range}
                    value={summary.uniqueStudents}
                    delta={summary.uniqueStudentsDelta ?? null}
                  />
                </div>
                <p className="mt-2 text-3xl font-bold">
                  {summary.uniqueStudents}
                </p>
                {range !== "all" && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {summary.allTimeUniqueStudents} unique students all time
                  </p>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-6">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm text-muted-foreground">
                    Course enrollments
                  </p>
                  <DeltaBadge
                    range={range}
                    value={summary.totalEnrollments}
                    delta={summary.totalEnrollmentsDelta ?? null}
                  />
                </div>
                <p className="mt-2 text-3xl font-bold">
                  {summary.totalEnrollments}
                </p>
                {range !== "all" && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {summary.allTimeTotalEnrollments} enrollments all time
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        <div className="mb-8 grid gap-4 sm:grid-cols-2">
          <Card>
            <CardContent className="p-6">
              <p className="text-sm text-muted-foreground">
                Average star rating
              </p>
              {ratingSummary?.average == null ? (
                <p className="mt-2 text-3xl font-semibold">—</p>
              ) : (
                <div className="mt-2">
                  <StarRating
                    average={ratingSummary.average}
                    count={ratingSummary.count}
                    size="md"
                  />
                </div>
              )}
              <p className="mt-2 text-xs text-muted-foreground">
                Across {ratingSummary?.count ?? 0} ratings
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex h-full items-center justify-between gap-4 p-6">
              <div>
                <p className="text-sm text-muted-foreground">
                  Unanswered questions
                </p>
                <p className="mt-2 text-3xl font-semibold">
                  {unansweredQuestions}
                </p>
                <p className="mt-2 text-xs text-muted-foreground">
                  {unansweredQuestions === 0
                    ? "Nothing is waiting on you."
                    : "Students are waiting on a reply."}
                </p>
              </div>
              <Link
                to="/instructor/questions"
                className="inline-flex shrink-0 items-center gap-2 text-sm font-medium text-primary hover:underline"
              >
                <MessageCircle className="size-4" /> View questions
              </Link>
            </CardContent>
          </Card>
        </div>

        <Card className="mb-8 max-w-sm">
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-muted-foreground">
                Gross revenue
              </p>
              <DollarSign className="size-4 text-muted-foreground" />
            </div>
            <div className="mt-2 flex items-center gap-3">
              <p className="text-3xl font-bold">
                {formatRevenue(analytics.grossRevenueCents)}
              </p>
              <DeltaBadge
                range={range}
                value={analytics.grossRevenueCents}
                delta={analytics.grossRevenueDelta}
              />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Total paid · No platform fee
            </p>
          </CardContent>
        </Card>

        <div className="mb-8 grid gap-4 md:grid-cols-2">
          <AnalyticsChartCard
            title="Revenue over time"
            description="Gross revenue in each period"
            data={trends}
            metric="revenueCents"
            color="var(--chart-1)"
            formatValue={formatRevenue}
            formatAxisValue={formatCompactRevenue}
          />
          <AnalyticsChartCard
            title="Enrollments over time"
            description="New course enrollments in each period"
            data={trends}
            metric="enrollments"
            color="var(--chart-2)"
            formatValue={(value) => value.toLocaleString("en-US")}
            formatAxisValue={(value) => value.toLocaleString("en-US")}
          />
        </div>

        {quizAnalytics && (
          <section className="mb-8 space-y-6">
            <div>
              <h2 className="text-xl font-semibold">Quiz performance</h2>
              <p className="text-sm text-muted-foreground">
                Best attempt for each student and quiz
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Card>
                <CardHeader className="flex-row items-center gap-3">
                  <Trophy className="size-5 text-amber-500" />
                  <span className="font-medium">Average score</span>
                </CardHeader>
                <CardContent>
                  <p className="text-3xl font-bold">
                    {formatMetric(quizAnalytics.averageScore)}
                  </p>
                  <DeltaBadge
                    className="mt-2"
                    range={range}
                    value={quizAnalytics.averageScore}
                    delta={quizAnalytics.averageScoreDelta ?? null}
                  />
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="flex-row items-center gap-3">
                  <Trophy className="size-5 text-amber-500" />
                  <span className="font-medium">Pass rate</span>
                </CardHeader>
                <CardContent>
                  <p className="text-3xl font-bold">
                    {formatMetric(quizAnalytics.passRate)}
                  </p>
                  <DeltaBadge
                    className="mt-2"
                    range={range}
                    value={quizAnalytics.passRate}
                    delta={quizAnalytics.passRateDelta ?? null}
                  />
                </CardContent>
              </Card>
            </div>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left">
                  <tr>
                    <th className="px-4 py-3 font-medium">Course</th>
                    <th className="px-4 py-3 text-right font-medium">
                      Average quiz score
                    </th>
                    <th className="px-4 py-3 text-right font-medium">
                      Quiz pass rate
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {quizAnalytics.courses.map((course) => (
                    <tr key={course.courseId}>
                      <td className="px-4 py-3 font-medium">
                        {course.courseTitle}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {formatMetric(course.averageScore)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {formatMetric(course.passRate)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {analytics.courses.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center">
              <GraduationCap className="mx-auto mb-4 size-12 text-muted-foreground/50" />
              <h2 className="text-lg font-medium">No analytics to show yet</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Published and archived courses will appear here.
              </p>
              {!isAdmin && (
                <Link to="/instructor/new" className="mt-4 inline-block">
                  <Button>Create your first course</Button>
                </Link>
              )}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-8">
            <Card>
              <CardHeader>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="font-semibold">Course completion</h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Based on completed lesson progress
                    </p>
                  </div>
                  <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium">
                    All-time
                  </span>
                </div>
              </CardHeader>
              <CardContent>
                <div className="grid gap-6 sm:grid-cols-2">
                  <div>
                    <p className="text-sm text-muted-foreground">
                      Full completion
                    </p>
                    <p className="mt-1 text-3xl font-bold">
                      {formatPercent(analytics.completionRate)}
                    </p>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">
                      Average progress
                    </p>
                    <p className="mt-1 text-3xl font-bold">
                      {formatPercent(analytics.averageProgress)}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="overflow-hidden">
              <CardHeader>
                <h2 className="font-semibold">Course breakdown</h2>
                <p className="text-sm text-muted-foreground">
                  Cumulative completion for currently enrolled students
                </p>
              </CardHeader>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-y bg-muted/50 text-left">
                    <tr>
                      <th className="px-6 py-3 font-medium">Course</th>
                      {isAdmin && (
                        <th className="px-6 py-3 font-medium">Instructor</th>
                      )}
                      <th className="px-6 py-3 font-medium">Status</th>
                      <th className="px-6 py-3 text-right font-medium">
                        Enrollments
                      </th>
                      <th className="px-6 py-3 text-right font-medium">
                        Full completion
                      </th>
                      <th className="px-6 py-3 text-right font-medium">
                        Average progress
                      </th>
                      <th className="px-6 py-3 text-right font-medium">
                        Rating
                      </th>
                      <th className="px-6 py-3 text-right font-medium">
                        Revenue
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.courses.map((course) => (
                      <tr
                        key={course.courseId}
                        className="border-b last:border-0"
                      >
                        <td className="px-6 py-4 font-medium">
                          <Link
                            to={`/dashboard/courses/${course.courseId}${
                              analyticsParams.size ? `?${analyticsParams}` : ""
                            }`}
                            className="text-primary hover:underline"
                          >
                            {course.title}
                          </Link>
                        </td>
                        {isAdmin && (
                          <td className="px-6 py-4 text-muted-foreground">
                            {course.instructorName}
                          </td>
                        )}
                        <td className="px-6 py-4 capitalize text-muted-foreground">
                          {course.status}
                        </td>
                        <td className="px-6 py-4 text-right">
                          {course.enrollmentCount || "—"}
                          {range !== "all" && (
                            <span className="ml-1 text-xs text-muted-foreground">
                              / {course.totalEnrollmentCount} all time
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-4 text-right font-medium">
                          {formatPercent(course.completionRate)}
                        </td>
                        <td className="px-6 py-4 text-right font-medium">
                          {formatPercent(course.averageProgress)}
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex justify-end">
                            {course.ratingAverage === null ? (
                              <span className="text-muted-foreground">—</span>
                            ) : (
                              <StarRating
                                average={course.ratingAverage}
                                count={course.ratingCount}
                              />
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-4 text-right font-medium">
                          {formatRevenue(course.grossRevenueCents)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        )}
      </div>
    );
  }

  const totalCourses = inProgressCourses.length + completedCourses.length;

  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      {isAnalyticsUser && (
        <div className="mb-6 flex gap-2 border-b">
          <Link
            to={analyticsUrl}
            className="border-b-2 border-transparent px-3 py-2 text-sm font-medium text-muted-foreground"
          >
            Analytics
          </Link>
          <Link
            to={learningUrl}
            className="border-b-2 border-primary px-3 py-2 text-sm font-medium"
          >
            My Learning
          </Link>
        </div>
      )}

      {/* Breadcrumb */}
      <nav className="mb-6 text-sm text-muted-foreground">
        <Link to="/" className="hover:text-foreground">
          Home
        </Link>
        <span className="mx-2">/</span>
        <span className="text-foreground">Dashboard</span>
      </nav>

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
                        <span className="font-medium">{course.progress}%</span>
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
                        <span>Completed — {course.totalLessons} lessons</span>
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
    </div>
  );
}

function formatMetric(value: number | null) {
  return value === null ? "—" : `${Math.round(value)}%`;
}

function DeltaBadge({
  range,
  value,
  delta,
  className = "",
}: {
  range: AnalyticsRange;
  value: number | null;
  delta: number | null;
  className?: string;
}) {
  if (range === "all") return null;

  const label =
    delta === null
      ? value !== null && value > 0
        ? "New"
        : "No change"
      : `${delta > 0 ? "+" : ""}${delta}%`;
  const color =
    delta === null || delta === 0
      ? "bg-muted text-muted-foreground"
      : delta > 0
        ? "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300"
        : "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300";

  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${color} ${className}`}
      title="Compared with the previous period"
    >
      {label}
    </span>
  );
}

function formatRevenue(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

function formatCompactRevenue(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(cents / 100);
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
