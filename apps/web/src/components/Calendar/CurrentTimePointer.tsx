import useTime from "@/hooks/useTime";
import { toTaipeiWallClock } from "@/helpers/dates";
import { useCalendar } from "./calendar_hook";

export const CurrentTimePointer = () => {
  const now = toTaipeiWallClock(useTime(60000));
  const { HOUR_HEIGHT } = useCalendar();
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 z-10 h-px bg-destructive"
      style={{ top: (now.getHours() + now.getMinutes() / 60) * HOUR_HEIGHT }}
    >
      <span className="absolute -top-1 size-2 rounded-full bg-destructive" />
    </div>
  );
};
