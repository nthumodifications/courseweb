import { Fragment } from "react";
import { Link } from "react-router-dom";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@courseweb/ui";
import { InstructorLink } from "@/components/Courses/InstructorLink";
import {
  courseStatisticsKey,
  formatCourseStatistics,
  type CourseStatistic,
} from "./courseGradeStatisticsLogic";

export type CourseGradeStatisticsCopy = {
  title: string;
  semester: string;
  instructor: string;
  enrollment: string;
  average: string;
  standardDeviation: string;
  gpaScale: string;
  percentScale: string;
  contributed: string;
};

export type CourseGradeStatisticsResponse = {
  statistics: readonly CourseStatistic[];
};

type CourseGradeStatisticsProps = {
  lang: string;
  statistics?: readonly CourseStatistic[];
  error?: unknown;
  teacherByCourse: ReadonlyMap<string, readonly string[]>;
  copy: CourseGradeStatisticsCopy;
  compact?: boolean;
};

const CourseGradeStatistics = ({
  lang,
  statistics,
  error,
  teacherByCourse,
  copy,
  compact = false,
}: CourseGradeStatisticsProps) => {
  if (error || !statistics) return null;

  const rows = formatCourseStatistics(statistics);
  if (rows.length === 0) return null;

  const cellClassName = compact ? "break-words px-2 py-2" : "px-2";

  return (
    <div className="flex flex-col gap-2">
      <h3
        className={compact ? "text-xs text-muted-foreground" : "font-bold"}
        id="past-grade-statistics"
      >
        {copy.title}
      </h3>
      <Table className="table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead
              className={compact ? "w-[16%] break-words px-2" : "w-[76px] px-2"}
            >
              {copy.semester}
            </TableHead>
            <TableHead
              className={
                compact ? "w-[26%] break-words px-2" : "w-[100px] px-2"
              }
            >
              {copy.instructor}
            </TableHead>
            <TableHead
              className={compact ? "w-[20%] break-words px-2" : "w-[72px] px-2"}
            >
              {copy.enrollment}
            </TableHead>
            <TableHead
              className={compact ? "w-[17%] break-words px-2" : "w-[88px] px-2"}
            >
              {copy.average}
            </TableHead>
            <TableHead
              className={compact ? "w-[21%] break-words px-2" : "w-[88px] px-2"}
            >
              {copy.standardDeviation}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const teachers =
              teacherByCourse.get(
                courseStatisticsKey(row.semester, row.rawId),
              ) ?? [];
            const scaleLabel =
              row.scale === "gpa" ? copy.gpaScale : copy.percentScale;
            const formattedValues = [
              { key: "average", value: row.averageLabel },
              { key: "std-dev", value: row.stdDevLabel },
            ] as const;

            return (
              <TableRow key={`${row.semester}-${row.rawId}`}>
                <TableCell className={cellClassName}>
                  {row.semesterLabel}
                </TableCell>
                <TableCell className={cellClassName}>
                  {teachers.map((teacher, index) => (
                    <Fragment key={`${teacher}-${index}`}>
                      {index > 0 ? "," : ""}
                      <InstructorLink lang={lang} name={teacher}>
                        {teacher}
                      </InstructorLink>
                    </Fragment>
                  ))}
                </TableCell>
                <TableCell className={cellClassName}>
                  {row.enrollment}
                </TableCell>
                {formattedValues.map(({ key, value }) => (
                  <TableCell key={key} className={cellClassName}>
                    <div className="flex flex-col gap-1 text-xs">
                      <p>{value}</p>
                      <p className="text-muted-foreground">{scaleLabel}</p>
                    </div>
                  </TableCell>
                ))}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <Link
        to={`/${lang}/contribute`}
        className="w-fit text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        {copy.contributed}
      </Link>
    </div>
  );
};

export default CourseGradeStatistics;
