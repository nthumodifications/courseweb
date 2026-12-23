import type { MouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { Button, cn } from "@courseweb/ui";
import useDictionary from "@/dictionaries/useDictionary";
import { lastCourseSearch } from "./courseSearchRouting";

/**
 * Returns to the page the visitor came from, filters and scroll included. When
 * this tab has no earlier page, it opens the last course search instead.
 */
const BackToCoursesButton = ({
  lang,
  className,
}: {
  lang: string;
  className?: string;
}) => {
  const dict = useDictionary();
  const navigate = useNavigate();
  const goBack = (event: MouseEvent<HTMLAnchorElement>) => {
    const { idx } = (window.history.state ?? {}) as { idx?: unknown };
    const modified =
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    if (modified || typeof idx !== "number" || idx <= 0) return;
    event.preventDefault();
    navigate(-1);
  };
  return (
    <Button
      variant="ghost"
      asChild
      size="sm"
      className={cn("w-fit", className)}
    >
      <Link
        to={{ pathname: `/${lang}/courses`, search: lastCourseSearch() }}
        onClick={goBack}
      >
        <ChevronLeft className="mr-2 h-4 w-4" />
        {dict.common.back}
      </Link>
    </Button>
  );
};

export default BackToCoursesButton;
