import {
  FileText,
  LayoutGrid,
  List,
  Plus,
  Search,
  Table,
  X,
} from "lucide-react";
import { useParams } from "react-router-dom";
import useDictionary from "@/dictionaries/useDictionary";
import { useLocalizedZhData } from "@/hooks/useLocalizedZh";
import { COURSE_SEARCH_PREVIEW as course } from "../Changelog/previews/sampleData";

function CourseName() {
  const { lang } = useParams();
  const localize = useLocalizedZhData();
  return (
    <div className="min-w-0">
      <div className="font-bold text-primary">
        {course.department} {course.course}
      </div>
      <div className="font-medium">
        {lang === "en" ? course.name_en : localize(course.name_zh)}
      </div>
    </div>
  );
}

export default function Courses() {
  const { demo } = useDictionary().help;
  return (
    <div className="space-y-3 rounded-xl border bg-card p-3">
      <div className="flex items-center gap-2 rounded-md border bg-background p-2">
        <Search size={16} />
        {demo.course}
      </div>
      <div className="flex items-center gap-2 text-muted-foreground">
        <span className="mr-auto flex items-center gap-1 rounded-full bg-secondary px-2 py-1 text-secondary-foreground">
          {course.department}
          <X size={12} />
        </span>
        <List className="size-6 rounded bg-primary p-1 text-primary-foreground" />
        <Table size={16} />
        <LayoutGrid size={16} />
      </div>
      <div className="flex items-center justify-between gap-2 border-t pt-2">
        <CourseName />
        <Plus className="size-6 shrink-0 rounded border p-1" />
      </div>
    </div>
  );
}

export function Details() {
  const { demo } = useDictionary().help;
  return (
    <div className="grid grid-cols-2 items-center gap-3 rounded-xl border bg-card p-4">
      <div className="space-y-3">
        <CourseName />
        <div className="flex items-center gap-1 text-muted-foreground">
          <FileText size={14} />
          {demo.syllabus}
        </div>
      </div>
      <div className="space-y-2 border-l pl-3">
        {demo.enrollment}
        <div className="flex h-16 items-end gap-1 border-b">
          {[43, 65, 63, 81, 91, 96, 100].map((percent) => (
            <div
              key={percent}
              className="flex-1 rounded-t bg-primary/70"
              style={{ height: `${percent}%` }}
            />
          ))}
        </div>
        {course.enrolled} / {course.capacity}
      </div>
    </div>
  );
}
