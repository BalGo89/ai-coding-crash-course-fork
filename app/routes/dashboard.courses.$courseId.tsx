import {
  data,
  isRouteErrorResponse,
  Link,
  useRouteError,
  useSearchParams,
} from "react-router";
import { z } from "zod";
import type { Route } from "./+types/dashboard.courses.$courseId";
import { requireStaff, requireUserId } from "~/lib/access.server";
import { parseParams } from "~/lib/validation";
import { getCourseById } from "~/services/courseService";
import {
  getCourseDrilldownAnalytics,
  type AnalyticsRange,
} from "~/services/analyticsService";
import { parseAnalyticsRange, withAnalyticsRange } from "~/lib/analytics";
import { formatPrice } from "~/lib/utils";
import { Card, CardContent, CardHeader } from "~/components/ui/card";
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
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  DollarSign,
  FileEdit,
  Globe,
  MessageCircle,
  Ticket,
  Trophy,
  Users,
} from "lucide-react";

const paramsSchema = z.object({
  courseId: z.coerce.number().int().positive(),
});

export function meta({ loaderData }: Route.MetaArgs) {
  return [
    {
      title: loaderData?.course
        ? `${loaderData.course.title} Analytics — Cadence`
        : "Course Analytics — Cadence",
    },
  ];
}

export async function loader({ params, request }: Route.LoaderArgs) {
  await requireUserId(request);
  const { courseId } = parseParams(params, paramsSchema);
  const course = getCourseById(courseId);
  if (!course) {
    throw data("Course not found.", { status: 404 });
  }

  const access = await requireStaff(request, courseId);
  const searchParams = new URL(request.url).searchParams;
  const range = parseAnalyticsRange(searchParams.get("range"));
  const instructorParam = Number(searchParams.get("instructor"));
  const instructorId =
    access.isAdmin && Number.isInteger(instructorParam) && instructorParam > 0
      ? instructorParam
      : null;

  return {
    course,
    range,
    instructorId,
    isAdmin: access.isAdmin,
    analytics: getCourseDrilldownAnalytics(courseId, range),
  };
}

function MetricCard({
  label,
  value,
  detail,
  icon,
}: {
  label: string;
  value: string | number;
  detail?: string;
  icon: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent className="p-6">
        <div className="flex items-center justify-between gap-4">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          {icon}
        </div>
        <p className="mt-2 text-3xl font-bold">{value}</p>
        {detail && (
          <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
        )}
      </CardContent>
    </Card>
  );
}

function Percent({ value }: { value: number | null }) {
  return <>{value === null ? "—" : `${value}%`}</>;
}

export function HydrateFallback() {
  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6 lg:p-8">
      <Skeleton className="h-5 w-48" />
      <Skeleton className="h-10 w-80" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-32" />
        ))}
      </div>
      <Skeleton className="h-80" />
    </div>
  );
}

export default function CourseDrilldown({ loaderData }: Route.ComponentProps) {
  const { course, analytics, range, instructorId } = loaderData;
  const [searchParams, setSearchParams] = useSearchParams();
  const query = new URLSearchParams();
  if (instructorId) query.set("instructor", String(instructorId));
  if (range !== "all") query.set("range", range);
  const dashboardUrl = `/dashboard${query.size ? `?${query}` : ""}`;

  const rangeLabel =
    range === "all" ? "All time" : `Last ${Number.parseInt(range, 10)} days`;

  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      <Link
        to={dashboardUrl}
        className="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Back to Analytics
      </Link>

      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">{course.title}</h1>
          <p className="mt-1 text-muted-foreground">
            Course analytics · {rangeLabel}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select
            value={range}
            onValueChange={(value) =>
              setSearchParams(
                withAnalyticsRange(searchParams, value as AnalyticsRange)
              )
            }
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
          <Button asChild variant="outline">
            <Link to={`/instructor/${course.id}`}>
              <FileEdit className="size-4" /> Edit Course
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to={`/instructor/${course.id}/students`}>
              <Users className="size-4" /> Student Roster
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/instructor/questions">
              <MessageCircle className="size-4" /> Questions
            </Link>
          </Button>
        </div>
      </div>

      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <MetricCard
          label="Gross revenue"
          value={formatPrice(analytics.grossRevenueCents)}
          detail="Total paid · No platform fee"
          icon={<DollarSign className="size-4 text-muted-foreground" />}
        />
        <MetricCard
          label={range === "all" ? "Enrollments" : "New enrollments"}
          value={analytics.enrollmentCount}
          detail={
            range === "all"
              ? `${analytics.totalEnrollmentCount} unique students`
              : `${analytics.totalEnrollmentCount} enrolled all time`
          }
          icon={<Users className="size-4 text-muted-foreground" />}
        />
        <MetricCard
          label="Average quiz score"
          value={formatMetric(analytics.quizAverageScore)}
          detail="Best attempt per student and quiz"
          icon={<Trophy className="size-4 text-muted-foreground" />}
        />
        <MetricCard
          label="Quiz pass rate"
          value={formatMetric(analytics.quizPassRate)}
          detail="Best attempt per student and quiz"
          icon={<Trophy className="size-4 text-muted-foreground" />}
        />
        <MetricCard
          label="Full completion"
          value={
            analytics.completionRate === null
              ? "—"
              : `${analytics.completionRate}%`
          }
          detail="Cumulative · All-time"
          icon={<CheckCircle2 className="size-4 text-muted-foreground" />}
        />
        <Card>
          <CardContent className="p-6">
            <p className="text-sm font-medium text-muted-foreground">
              Student rating
            </p>
            <div className="mt-2">
              {analytics.ratingAverage === null ? (
                <p className="text-3xl font-bold">—</p>
              ) : (
                <StarRating
                  average={analytics.ratingAverage}
                  count={analytics.ratingCount}
                  size="md"
                />
              )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {analytics.ratingCount} ratings
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="mb-8 grid gap-4 md:grid-cols-2">
        <AnalyticsChartCard
          title="Revenue over time"
          description="Gross revenue in each period"
          data={analytics.trends}
          metric="revenueCents"
          color="var(--chart-1)"
          formatValue={formatPrice}
          formatAxisValue={formatCompactPrice}
        />
        <AnalyticsChartCard
          title="Enrollments over time"
          description="New course enrollments in each period"
          data={analytics.trends}
          metric="enrollments"
          color="var(--chart-2)"
          formatValue={(value) => value.toLocaleString("en-US")}
          formatAxisValue={(value) => value.toLocaleString("en-US")}
        />
      </div>

      <section className="mb-8 grid gap-4 lg:grid-cols-3">
        {(["individual", "ppp", "team"] as const).map((type) => (
          <Card key={type}>
            <CardHeader>
              <div className="flex items-center gap-2">
                {type === "team" ? (
                  <Ticket className="size-4 text-muted-foreground" />
                ) : (
                  <DollarSign className="size-4 text-muted-foreground" />
                )}
                <h2 className="font-semibold">
                  {type === "individual"
                    ? "Individual"
                    : type === "ppp"
                      ? "PPP"
                      : "Team seats"}
                </h2>
              </div>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">
                {formatPrice(analytics.revenueByType[type].revenueCents)}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {analytics.revenueByType[type].purchaseCount} purchases
              </p>
            </CardContent>
          </Card>
        ))}
      </section>

      <div className="mb-8 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Ticket className="size-5 text-muted-foreground" />
              <h2 className="font-semibold">Team seat utilization</h2>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-3 gap-4 text-center">
              <div>
                <p className="text-2xl font-bold">
                  {analytics.teamSeats.total}
                </p>
                <p className="text-xs text-muted-foreground">Purchased</p>
              </div>
              <div>
                <p className="text-2xl font-bold">
                  {analytics.teamSeats.redeemed}
                </p>
                <p className="text-xs text-muted-foreground">Redeemed</p>
              </div>
              <div>
                <p className="text-2xl font-bold">
                  {analytics.teamSeats.utilizationPercent}%
                </p>
                <p className="text-xs text-muted-foreground">Utilization</p>
              </div>
            </div>
            <div className="mt-5 h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-primary"
                style={{
                  width: `${analytics.teamSeats.utilizationPercent}%`,
                }}
              />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {analytics.teamSeats.available} seats still available
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Globe className="size-5 text-muted-foreground" />
              <h2 className="font-semibold">Revenue by country</h2>
            </div>
          </CardHeader>
          <CardContent>
            {analytics.countrySummary.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No purchases in this range.
              </p>
            ) : (
              <div className="divide-y">
                {analytics.countrySummary.map((country) => (
                  <div
                    key={country.code}
                    className="flex items-center justify-between gap-4 py-2 text-sm"
                  >
                    <div>
                      <p className="font-medium">{country.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {country.purchaseCount} purchases · {country.code}
                      </p>
                    </div>
                    <span className="font-medium">
                      {formatPrice(country.revenueCents)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <section className="mb-8 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold">Curriculum completion</h2>
            <p className="text-sm text-muted-foreground">
              Average progress: <Percent value={analytics.averageProgress} /> ·
              Cumulative · All-time
            </p>
          </div>
          <Link
            to="/instructor/questions"
            className="text-sm font-medium text-primary hover:underline"
          >
            {analytics.unansweredQuestionCount} unanswered questions
          </Link>
        </div>
        {analytics.curriculum.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              This course has no lessons yet.
            </CardContent>
          </Card>
        ) : (
          analytics.curriculum.map((module) => (
            <Card key={module.moduleId}>
              <CardHeader>
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2">
                    <BookOpen className="size-4 text-muted-foreground" />
                    <h3 className="font-semibold">{module.moduleTitle}</h3>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {module.completedStudents}/
                    {analytics.totalEnrollmentCount} completed ·{" "}
                    <Percent value={module.completionPercent} />
                  </p>
                </div>
                {module.completionPercent !== null && (
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full bg-primary"
                      style={{ width: `${module.completionPercent}%` }}
                    />
                  </div>
                )}
              </CardHeader>
              <CardContent className="space-y-3">
                {module.lessons.map((lesson) => (
                  <div key={lesson.lessonId}>
                    <div className="flex items-center justify-between gap-4 text-sm">
                      <span>{lesson.lessonTitle}</span>
                      <span className="text-muted-foreground">
                        {lesson.completedStudents}/
                        {analytics.totalEnrollmentCount} completed ·{" "}
                        <Percent value={lesson.completionPercent} />
                      </span>
                    </div>
                    {lesson.completionPercent !== null && (
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full bg-primary"
                          style={{ width: `${lesson.completionPercent}%` }}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
          ))
        )}
      </section>

      <section>
        <div className="mb-4">
          <h2 className="text-xl font-semibold">Quiz performance</h2>
          <p className="text-sm text-muted-foreground">
            Best attempt per student · {rangeLabel}
          </p>
        </div>
        <Card className="overflow-hidden">
          {analytics.quizPerformance.length === 0 ? (
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              No quizzes in this course.
            </CardContent>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/50 text-left">
                  <tr>
                    <th className="px-4 py-3 font-medium">Title</th>
                    <th className="px-4 py-3 font-medium">Lesson</th>
                    <th className="px-4 py-3 text-right font-medium">
                      Threshold
                    </th>
                    <th className="px-4 py-3 text-right font-medium">
                      Attempted / enrolled
                    </th>
                    <th className="px-4 py-3 text-right font-medium">
                      Average best score
                    </th>
                    <th className="px-4 py-3 text-right font-medium">
                      Pass rate
                    </th>
                    <th className="px-4 py-3 text-right font-medium">
                      Total attempts
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {analytics.quizPerformance.map((quiz) => (
                    <tr key={quiz.quizId}>
                      <td className="px-4 py-3 font-medium">
                        {quiz.quizTitle}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {quiz.lessonTitle}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {quiz.passingScorePercent}%
                      </td>
                      <td className="px-4 py-3 text-right">
                        {quiz.attemptedStudents}/
                        {analytics.totalEnrollmentCount}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Percent value={quiz.averageScorePercent} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Percent value={quiz.passRatePercent} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        {quiz.attemptCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </section>
    </div>
  );
}

function formatMetric(value: number | null) {
  return value === null ? "—" : `${Math.round(value)}%`;
}

function formatCompactPrice(cents: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(cents / 100);
}

export function ErrorBoundary() {
  const error = useRouteError();
  if (isRouteErrorResponse(error)) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center p-8 text-center">
        <AlertTriangle className="mb-4 size-12 text-destructive" />
        <h1 className="text-2xl font-bold">{error.status}</h1>
        <p className="mt-2 text-muted-foreground">{String(error.data)}</p>
        <Button asChild className="mt-6">
          <Link to="/dashboard">Back to Dashboard</Link>
        </Button>
      </div>
    );
  }
  throw error;
}
