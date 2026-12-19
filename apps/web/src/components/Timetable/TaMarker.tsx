import { createContext, useContext } from "react";

// Shared and imported timetables carry no personal course flags.
export const PersonalTimetableContext = createContext(true);
export const usePersonalTimetable = () => useContext(PersonalTimetableContext);

export function TaMarker() {
  return (
    <span className="mr-1 inline-block text-[0.8em] font-medium text-current opacity-80">
      (TA)
    </span>
  );
}
