import { createContext, useContext } from "react";
import { useDefaultSemesterId } from "@/hooks/useSemesters";
import useUpcomingSemester from "@/hooks/useUpcomingSemester";

/** The semester a host page is already showing, such as the timetable's. */
export const HostSemesterContext = createContext<string | undefined>(undefined);

/** The semester a course search starts from and falls back to. */
export const useStartingSemester = () => {
  const defaultSemester = useDefaultSemesterId();
  const { upcoming } = useUpcomingSemester();
  return useContext(HostSemesterContext) ?? upcoming ?? defaultSemester;
};
