import TimetableCourseList from "@/components/Timetable/TimetableCourseList";
import useSelectedSemester from "./useSelectedSemester";

const TimetableCourseListWithSemester = () => {
  const semester = useSelectedSemester();

  return <TimetableCourseList semester={semester} vertical={true} />;
};

export default TimetableCourseListWithSemester;
