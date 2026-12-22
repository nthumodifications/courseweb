import type { TransitionSpeed } from "@/types/theme";

/** The Christmas snowfall runs from 22 to 27 December, both days included. */
const SEASON_MONTH = 11; // December, as Date#getMonth counts it
const SEASON_FIRST_DAY = 22;
const SEASON_LAST_DAY = 27;

/** Whether `date`, in the visitor's own time zone, falls in the season. */
export const isChristmasSeason = (date: Date) =>
  date.getMonth() === SEASON_MONTH &&
  date.getDate() >= SEASON_FIRST_DAY &&
  date.getDate() <= SEASON_LAST_DAY;

/**
 * The snowfall is decoration, so it gives way to anyone who has asked for
 * less motion: the system reduced-motion setting, zen mode, or animations
 * set to instant in the appearance settings.
 */
export const shouldShowChristmasSnowfall = ({
  date,
  prefersReducedMotion,
  zenMode,
  transitionSpeed,
}: {
  date: Date;
  prefersReducedMotion: boolean;
  zenMode: boolean;
  transitionSpeed: TransitionSpeed | undefined;
}) =>
  isChristmasSeason(date) &&
  !prefersReducedMotion &&
  !zenMode &&
  transitionSpeed !== "instant";
