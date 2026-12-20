import { createContext, useContext } from "react";

// Shared and imported timetables carry no personal course flags.
export const PersonalTimetableContext = createContext(true);
export const usePersonalTimetable = () => useContext(PersonalTimetableContext);

export function TaBadge() {
  return (
    <span className="mr-1 min-w-[1.55em] justify-center inline-flex h-[1lh] items-center rounded-sm bg-[color-mix(in_srgb,currentColor_16%,transparent)] align-baseline">
      {/* Anchor the flex baseline to the parent font, independent of the smaller label. */}
      <span aria-hidden="true">{"\u200b"}</span>
      <span className="text-[0.8em] font-bold leading-none">TA</span>
    </span>
  );
}
