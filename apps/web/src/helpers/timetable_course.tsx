import TimetableSlotHorizontal from "@/components/Timetable/TimetableSlotHorizontal";
import TimetableSlotVertical from "@/components/Timetable/TimetableSlotVertical";
import {
  CourseTimeslotDataWithFraction,
  TimetableDim,
} from "@/types/timetable";
import {
  TimetableCustomItemDrawer,
  TimetableItemDrawer,
} from "@/components/Timetable/TimetableItemDrawer";

export const renderTimetableSlot = (
  course: CourseTimeslotDataWithFraction,
  tableDim: TimetableDim,
  vertical?: boolean,
  customItemEditable = true,
) => {
  if (course.customItem) {
    return (
      <TimetableCustomItemDrawer
        key={`drawer-${course.customItem.id}-${course.dayOfWeek}-${course.customSlot?.start ?? course.startTime}`}
        item={course.customItem}
        editable={customItemEditable}
      >
        {vertical ? (
          <TimetableSlotVertical
            course={course}
            tableDim={tableDim}
            stackOffset={course.stackOffset}
            stackSize={course.stackSize}
            stackLayer={course.stackLayer}
          />
        ) : (
          <TimetableSlotHorizontal
            course={course}
            tableDim={tableDim}
            stackOffset={course.stackOffset}
            stackSize={course.stackSize}
            stackLayer={course.stackLayer}
          />
        )}
      </TimetableCustomItemDrawer>
    );
  }

  return (
    <TimetableItemDrawer
      key={`drawer-${course.dayOfWeek}-${course.startTime}-${course.endTime}-${course.course.raw_id}`}
      course={course.course}
    >
      {vertical ? (
        <TimetableSlotVertical
          course={course}
          tableDim={tableDim}
          stackOffset={course.stackOffset}
          stackSize={course.stackSize}
          stackLayer={course.stackLayer}
        />
      ) : (
        <TimetableSlotHorizontal
          course={course}
          tableDim={tableDim}
          stackOffset={course.stackOffset}
          stackSize={course.stackSize}
          stackLayer={course.stackLayer}
        />
      )}
    </TimetableItemDrawer>
  );
};
