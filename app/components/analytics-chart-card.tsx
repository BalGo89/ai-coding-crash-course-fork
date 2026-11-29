import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AnalyticsTrendPoint } from "~/services/analyticsService";
import { Card, CardContent, CardHeader } from "~/components/ui/card";

type Metric = "revenueCents" | "enrollments";

export function AnalyticsChartCard({
  title,
  description,
  data,
  metric,
  color,
  formatValue,
  formatAxisValue = formatValue,
}: {
  title: string;
  description: string;
  data: AnalyticsTrendPoint[];
  metric: Metric;
  color: string;
  formatValue: (value: number) => string;
  formatAxisValue?: (value: number) => string;
}) {
  return (
    <Card className="min-w-0">
      <CardHeader>
        <h2 className="font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </CardHeader>
      <CardContent className="h-72">
        {data.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            No activity for this period
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={data}
              margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
            >
              <CartesianGrid
                stroke="var(--border)"
                strokeDasharray="3 3"
                vertical={false}
              />
              <XAxis
                dataKey="date"
                axisLine={false}
                tickLine={false}
                minTickGap={28}
                tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                tickFormatter={(value) => formatDate(String(value))}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                width={56}
                allowDecimals={false}
                tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                tickFormatter={(value) => formatAxisValue(Number(value))}
              />
              <Tooltip
                cursor={{ stroke: "var(--border)" }}
                labelFormatter={(label) => formatDate(String(label), true)}
                formatter={(value) => [formatValue(Number(value)), title]}
                contentStyle={{
                  background: "var(--popover)",
                  border: "1px solid var(--border)",
                  borderRadius: "var(--radius-md)",
                  color: "var(--popover-foreground)",
                }}
                labelStyle={{ color: "var(--muted-foreground)" }}
              />
              <Area
                type="monotone"
                dataKey={metric}
                stroke={color}
                fill={color}
                fillOpacity={0.18}
                strokeWidth={2}
                activeDot={{ r: 4 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}

function formatDate(value: string, long = false) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    ...(long ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00.000Z`));
}
