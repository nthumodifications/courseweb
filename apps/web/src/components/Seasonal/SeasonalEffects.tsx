import { ErrorBoundary } from "react-error-boundary";
import { Suspense, useEffect, useState } from "react";
import { useTheme } from "@/hooks/contexts/theme";
import { lazyWithRetry } from "@/lib/chunk-recovery";
import { shouldShowChristmasSnowfall } from "./christmasSeason";

// Out of season the snowfall code is never downloaded.
const ChristmasSnowfall = lazyWithRetry(() => import("./ChristmasSnowfall"));

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

const usePrefersReducedMotion = () => {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(
    () =>
      typeof window.matchMedia === "function" &&
      window.matchMedia(REDUCED_MOTION_QUERY).matches,
  );

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(REDUCED_MOTION_QUERY);
    const update = () => setPrefersReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return prefersReducedMotion;
};

/** Date-limited decorations, such as the Christmas snowfall. */
const SeasonalEffects = () => {
  const { config, zenMode } = useTheme();
  const prefersReducedMotion = usePrefersReducedMotion();
  const [today] = useState(() => new Date());

  if (
    !shouldShowChristmasSnowfall({
      date: today,
      prefersReducedMotion,
      zenMode,
      transitionSpeed: config.transitionSpeed,
    })
  ) {
    return null;
  }

  return (
    <ErrorBoundary fallback={null}>
      <Suspense fallback={null}>
        <ChristmasSnowfall />
      </Suspense>
    </ErrorBoundary>
  );
};

export default SeasonalEffects;
