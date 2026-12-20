import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type TimeFilterMode = "includes" | "exact";

type TimeFilterModeState = {
  mode: TimeFilterMode;
  setMode: (mode: TimeFilterMode) => void;
};

/** InstantSearch operator for the time facet: "exact" needs every slot. */
export const timeFilterOperator = (mode: TimeFilterMode) =>
  mode === "exact" ? "and" : "or";

const TimeFilterModeContext = createContext<TimeFilterModeState | null>(null);

/**
 * Holds the time filter mode above the filter popover, so it survives the
 * popover closing and every widget on the time facet uses the same operator.
 */
export const TimeFilterModeProvider = ({
  mode,
  setMode,
  children,
}: TimeFilterModeState & { children: ReactNode }) => {
  const value = useMemo(() => ({ mode, setMode }), [mode, setMode]);
  return (
    <TimeFilterModeContext.Provider value={value}>
      {children}
    </TimeFilterModeContext.Provider>
  );
};

/** The shared mode, or a local one when no provider is mounted. */
export const useTimeFilterMode = (): TimeFilterModeState => {
  const shared = useContext(TimeFilterModeContext);
  const [mode, setMode] = useState<TimeFilterMode>("includes");
  return shared ?? { mode, setMode };
};
