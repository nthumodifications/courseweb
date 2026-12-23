import { createContext, useContext } from "react";
import { useDefaultSemesterId } from "@/hooks/useSemesters";

/** The semester a host page is already showing, such as the timetable's. */
export const HostSemesterContext = createContext<string | undefined>(undefined);

/** The semester a course search starts from and falls back to. */
export const useStartingSemester = () => {
  const defaultSemester = useDefaultSemesterId();
  return useContext(HostSemesterContext) ?? defaultSemester;
};
