import { useCourseHoverPreview } from "@/hooks/useCourseHoverPreview";
import type { CourseDefinition } from "@/config/supabase";
import useDictionary from "@/dictionaries/useDictionary";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import { RawCourseID, Semester } from "@/types/courses";
import { Heart, Minus, Plus } from "lucide-react";
import { Button } from "@courseweb/ui";
import { lastSemester } from "@courseweb/shared";
import { trackEvent } from "@/lib/analytics";
import { toggleFavourite } from "@/helpers/favourites";

const SelectCourseButton = ({
  courseId,
  course,
  iconOnly = false,
  compact = false,
}: {
  courseId: RawCourseID;
  /** When provided, hovering the add button previews this course on the timetable. */
  course?: CourseDefinition | null;
  iconOnly?: boolean;
  /** 32px icon buttons for dense table rows. */
  compact?: boolean;
}) => {
  const {
    isCourseSelected,
    addCourse,
    deleteCourse,
    favourites,
    setFavourites,
    setHoverCourse,
  } = useUserTimetable();
  const handleAddHover = useCourseHoverPreview(course, setHoverCourse);

  const dict = useDictionary();
  const courseSemester = courseId.slice(0, 5) as Semester;

  const isFavouritable = courseSemester == lastSemester.id;

  const isInFavourites = favourites.includes(courseId);
  const handleToggleFavourite = () => {
    trackEvent("course_favourite_toggle", {
      course_id: courseId,
      action: isInFavourites ? "remove" : "add",
      semester: courseSemester,
    });
    setFavourites((previous) => toggleFavourite(previous, courseId));
  };

  const handleAddCourse = () => {
    handleAddHover(false);
    addCourse(courseId);
  };

  const handleRemoveCourse = () => {
    deleteCourse(courseId);
  };

  return (
    <div className="flex flex-row gap-1">
      {isFavouritable && (
        <Button
          variant="ghost"
          onClick={handleToggleFavourite}
          size={iconOnly ? "icon" : "sm"}
          className={compact ? "h-8 w-8" : undefined}
          aria-label={
            isInFavourites ? dict.a11y.unfavorite : dict.a11y.favorite
          }
          title={isInFavourites ? dict.a11y.unfavorite : dict.a11y.favorite}
        >
          {isInFavourites ? (
            <Heart className="text-red-500 fill-red-500 w-4 h-4" />
          ) : (
            <Heart className="w-4 h-4" />
          )}
        </Button>
      )}
      {isCourseSelected(courseId) ? (
        <Button
          variant={"destructive"}
          onClick={handleRemoveCourse}
          size={iconOnly ? "icon" : "sm"}
          className={compact ? "h-8 w-8" : undefined}
          aria-label={dict.course.item.remove_from_semester}
        >
          <Minus className="w-4 h-4" />
          {!iconOnly && (
            <span className="hidden sm:inline">
              {dict.course.item.remove_from_semester}
            </span>
          )}
        </Button>
      ) : (
        <Button
          variant="outline"
          onClick={handleAddCourse}
          onMouseEnter={() => handleAddHover(true)}
          onMouseLeave={() => handleAddHover(false)}
          size={iconOnly ? "icon" : "sm"}
          className={compact ? "h-8 w-8" : undefined}
          aria-label={dict.course.item.add_to_semester}
        >
          <Plus className="w-4 h-4" />
          {!iconOnly && (
            <span className="hidden sm:inline">
              {dict.course.item.add_to_semester}
            </span>
          )}
        </Button>
      )}
    </div>
  );
};

export default SelectCourseButton;
