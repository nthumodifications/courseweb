import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import supabase from "@/config/supabase";
import useDictionary from "@/dictionaries/useDictionary";
import {
  getEnrollmentSeries,
  hasRecentEnrollmentChange,
  type EnrollmentPoint,
} from "@/lib/enrollment-history";

const ENROLLED = "#7E42AE"; // nthu-700
const MUTED = "hsl(var(--muted-foreground))";

// Points are UTC midnights; read the calendar day back without a zone shift.
const formatDay = (time: number) =>
  format(new Date(new Date(time).toISOString().slice(0, 10) + "T00:00"), "M/d");

/** How this semester's enrollment filled up, one point per day it changed. */
const EnrollmentHistoryChart = ({
  rawId,
  updatedAt,
  compact = false,
}: {
  rawId: string;
  updatedAt: string | null;
  compact?: boolean;
}) => {
  const dict = useDictionary();
  const { data } = useQuery({
    queryKey: ["course", rawId, "enrollment-history"],
    queryFn: async () => {
      const { data: rows, error } = await supabase
        .from("course_enrollment_history")
        .select("recorded_on, enrolled, capacity")
        .eq("raw_id", rawId)
        .order("recorded_on", { ascending: true });
      if (error) throw error;
      return rows;
    },
    staleTime: 60 * 60 * 1000,
    retry: false,
  });

  const series = getEnrollmentSeries(data ?? [], updatedAt);
  if (series.length < 2) return null;
  if (!hasRecentEnrollmentChange(data ?? [], new Date())) return null;
  const capacity = series.at(-1)?.capacity ?? 0;
  const peak = Math.max(...series.map((point) => point.enrolled));

  return (
    <div
      className={compact ? "flex flex-col gap-1 py-2" : "flex flex-col gap-1"}
    >
      {compact ? (
        <span className="text-xs text-muted-foreground">
          {dict.course.details.enrollment_history}
        </span>
      ) : (
        <h3 className="font-bold text-base">
          {dict.course.details.enrollment_history}
        </h3>
      )}
      <div className="h-[120px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={series}
            margin={{ top: 8, right: 36, left: 0, bottom: 0 }}
          >
            <XAxis
              dataKey="time"
              type="number"
              domain={["dataMin", "dataMax"]}
              ticks={[series[0].time, series.at(-1)!.time]}
              tickFormatter={formatDay}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 12, fill: MUTED }}
            />
            <YAxis
              width={32}
              domain={[0, Math.ceil(Math.max(peak, capacity) * 1.1)]}
              allowDecimals={false}
              ticks={[0, capacity || peak]}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 12, fill: MUTED }}
            />
            {capacity > 0 ? (
              <ReferenceLine
                y={capacity}
                stroke="hsl(var(--foreground))"
                strokeOpacity={0.45}
                label={{
                  value: dict.course.module.demand.full,
                  position: "right",
                  fontSize: 12,
                  fill: MUTED,
                }}
              />
            ) : null}
            <Tooltip
              content={({ active, payload }) => {
                const point = payload?.[0]?.payload as
                  | EnrollmentPoint
                  | undefined;
                if (!active || !point) return null;
                return (
                  <div className="rounded-lg border bg-background p-2 text-sm">
                    <div className="font-bold">{formatDay(point.time)}</div>
                    <div>
                      {point.enrolled}
                      {point.capacity ? ` / ${point.capacity}` : ""}{" "}
                      {dict.course.module.demand.seats}
                    </div>
                  </div>
                );
              }}
            />
            <Line
              dataKey="enrolled"
              type="stepAfter"
              stroke={ENROLLED}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

export default EnrollmentHistoryChart;
