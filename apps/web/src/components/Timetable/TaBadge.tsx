import { createContext, useContext } from "react";

// Shared and imported timetables carry no personal course flags.
export const PersonalTimetableContext = createContext(true);
export const usePersonalTimetable = () => useContext(PersonalTimetableContext);

export function TaBadge() {
  return (
    <span className="mr-1 inline-block rounded-sm bg-[color-mix(in_srgb,currentColor_16%,transparent)] px-1 align-middle text-[length:max(0.5rem,0.68em)] font-bold leading-tight">
      TA
    </span>
  );
}
