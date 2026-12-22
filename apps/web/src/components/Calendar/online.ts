import { onlineManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
const subscribe = (notify: () => void) => onlineManager.subscribe(notify);
export const useOnlineManager = () =>
  useSyncExternalStore(subscribe, () => onlineManager.isOnline());
