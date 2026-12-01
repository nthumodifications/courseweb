import { GripVertical } from "lucide-react";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import useDictionary from "@/dictionaries/useDictionary";
import { useEffect, useMemo, useRef } from "react";
import { Button, EmptyState, ErrorState } from "@courseweb/ui";
import CourseListItem from "@/components/Courses/CourseListItem";
import CourseListItemSkeleton from "@/components/Courses/CourseListItemSkeleton";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
  TouchSensor,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { useQuery } from "@tanstack/react-query";
import type { CourseDefinition } from "@/config/supabase";
import client from "@/config/api";
import { getFavouriteCourseItems } from "./favouriteCourseItems";
import type { FavouriteCourseItem } from "./favouriteCourseItems";
import { FavouriteCourseActions } from "./FavouriteCourseActions";
import { removeFavourite } from "@/helpers/favourites";
import { getFavouriteCourseConflicts } from "./favouriteCourseConflicts";
import { useSettings } from "@/hooks/contexts/settings";
import { useLocalizedZhData } from "@/hooks/useLocalizedZh";
import { decodeCourseText } from "@/lib/course-text";
import type { MinimalCourse } from "@/types/courses";

const FavouriteCourseActionsContainer = ({
  courseId,
  course,
}: {
  courseId: string;
  course: CourseDefinition | null;
}) => {
  const {
    addCourse,
    deleteCourse,
    isCourseSelected,
    setFavourites,
    setHoverCourse,
  } = useUserTimetable();
  const dict = useDictionary();
  const isHoveringAddRef = useRef(false);

  useEffect(() => {
    return () => {
      if (isHoveringAddRef.current) {
        isHoveringAddRef.current = false;
        setHoverCourse(null);
      }
    };
  }, [setHoverCourse]);

  const unfavourite = () => {
    setFavourites((previous) => removeFavourite(previous, courseId));
  };

  const handleAddHoverChange = (hovering: boolean) => {
    if (!course) return;
    if (hovering) {
      isHoveringAddRef.current = true;
      setHoverCourse(course);
    } else if (isHoveringAddRef.current) {
      isHoveringAddRef.current = false;
      setHoverCourse(null);
    }
  };

  return (
    <FavouriteCourseActions
      courseId={courseId}
      isSelected={isCourseSelected(courseId)}
      labels={{
        addToTimetable: dict.a11y.add_to_timetable,
        remove: dict.a11y.remove,
        unfavorite: dict.a11y.unfavorite,
      }}
      onAdd={addCourse}
      onRemove={deleteCourse}
      onUnfavorite={unfavourite}
      onAddHoverChange={handleAddHoverChange}
    />
  );
};

const FavouriteCourseListItem = ({
  item,
}: {
  item: FavouriteCourseItem<CourseDefinition>;
}) => {
  const course = "course" in item ? item.course : null;
  const courseId = "course" in item ? item.course.raw_id : item.raw_id;
  const { getSemesterCourses } = useUserTimetable();
  const { language } = useSettings();
  const localizeData = useLocalizedZhData();
  const dict = useDictionary();
  const conflicts = useMemo(
    () =>
      course
        ? getFavouriteCourseConflicts(
            course as unknown as MinimalCourse,
            getSemesterCourses(course.semester) as MinimalCourse[],
          )
        : [],
    [course, getSemesterCourses],
  );
  const conflictNames = conflicts.map((conflict) =>
    language === "en"
      ? decodeCourseText(conflict.name_en)
      : localizeData(decodeCourseText(conflict.name_zh)),
  );

  const { attributes, listeners, setNodeRef, transform, transition } =
    useSortable({ id: courseId });

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
  };

  return (
    <div ref={setNodeRef} style={style} className="min-w-0 py-2">
      <CourseListItem
        course={course}
        missingCourseId={!course ? courseId : undefined}
        englishNames={language === "en" ? "replace" : "add"}
        showCourseCode={!course}
        showSyllabusDetails={false}
        showEnrollment={false}
        showAdditionalTags={false}
        showChevron={false}
        compact
        alignSideItemsTop
        actionsAfterTags
        timeConflict={
          conflictNames.length > 0
            ? dict.timetable.conflict_with.replace(
                "{courses}",
                conflictNames.join(language === "en" ? ", " : "、"),
              )
            : undefined
        }
        leading={
          <GripVertical
            className="h-4 w-4 shrink-0 text-muted-foreground"
            {...attributes}
            {...listeners}
          />
        }
        actions={
          <FavouriteCourseActionsContainer
            courseId={courseId}
            course={course}
          />
        }
      />
    </div>
  );
};

export const FavouritesCourseList = ({}: {}) => {
  const dict = useDictionary();
  const { favourites, setFavourites } = useUserTimetable();

  const {
    data: courses = [],
    error,
    refetch,
    isLoading,
  } = useQuery({
    queryKey: ["courses", [...favourites].sort((a, b) => a.localeCompare(b))],
    queryFn: async () => {
      if (favourites.length == 0) return [] as CourseDefinition[];
      const res = await client.course.$get({
        query: {
          courses: [...favourites].sort((a, b) => a.localeCompare(b)),
        },
      });
      if (!res.ok) throw new Error("Failed to load favourite courses");

      const data = await res.json();
      if (!data) throw new Error("No data");
      return data as CourseDefinition[];
    },
  });

  const displayCourseData = useMemo(() => {
    if (isLoading) return [];
    return getFavouriteCourseItems(favourites, courses);
  }, [courses, favourites, isLoading]);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
    useSensor(TouchSensor),
  );

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over) return;
    if (active.id !== over.id) {
      setFavourites((favourites) => {
        const oldIndex = favourites.indexOf(active.id as string);
        const newIndex = favourites.indexOf(over.id as string);

        return arrayMove(favourites, oldIndex, newIndex);
      });
      // const courseCopy = [...favourites];
      // const oldIndex = courseCopy.indexOf(active.id as string);
      // const newIndex = courseCopy.indexOf(over.id as string);
      // const newCourseCopy = arrayMove(courseCopy, oldIndex, newIndex);
      // setFavourites(newCourseCopy);
    }
  }

  if (error) {
    return (
      <ErrorState
        title={dict.common.load_error}
        action={
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            {dict.common.try_again}
          </Button>
        }
      />
    );
  }

  return (
    <div className="flex flex-col">
      <div className="flex flex-col divide-y divide-border">
        {isLoading && <CourseListItemSkeleton />}
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
          modifiers={[restrictToVerticalAxis]}
        >
          <SortableContext
            items={displayCourseData.map((item) =>
              "course" in item ? item.course.raw_id : item.raw_id,
            )}
            strategy={verticalListSortingStrategy}
          >
            {displayCourseData.map((item) => (
              <FavouriteCourseListItem
                key={"course" in item ? item.course.raw_id : item.raw_id}
                item={item}
              />
            ))}
          </SortableContext>
        </DndContext>
        {!isLoading && favourites.length == 0 && (
          <EmptyState title={dict.course.details.no_favourites} />
        )}
      </div>
    </div>
  );
};
export default FavouritesCourseList;
