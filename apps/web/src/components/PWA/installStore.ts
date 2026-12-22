import { useSyncExternalStore } from "react";
import { trackEvent } from "@/lib/analytics";
import { installVariant } from "./installLogic";

interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

let prompt: InstallEvent | undefined;
let installed = false;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function notify() {
  listeners.forEach((listener) => listener());
}

function snapshot() {
  const bridge = (
    window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }
  ).Capacitor;
  return installVariant({
    standalone:
      installed ||
      window.matchMedia("(display-mode: standalone)").matches ||
      ("standalone" in navigator && navigator.standalone === true),
    native: bridge?.isNativePlatform?.() ?? false,
    userAgent: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints,
    hasPrompt: Boolean(prompt),
  });
}
export function useInstallVariant() {
  return useSyncExternalStore(subscribe, snapshot, () => null);
}

export const manualRequest = "nthumods:install";
export function requestInstallHint() {
  window.dispatchEvent(new Event(manualRequest));
}

// Registered by main before React mounts, including while route chunks load.
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installed = false;
    prompt = event as InstallEvent;
    trackEvent("pwa_lifecycle", {
      action: "prompt_available",
      platform: "web",
    });
    notify();
  });
  window.addEventListener("appinstalled", () => {
    installed = true;
    prompt = undefined;
    trackEvent("pwa_lifecycle", { action: "installed", platform: "web" });
    notify();
  });
  window
    .matchMedia?.("(display-mode: standalone)")
    ?.addEventListener?.("change", notify);
}

export async function install() {
  const event = prompt;
  if (!event) return;
  prompt = undefined;
  trackEvent("pwa_lifecycle", { action: "prompt_click", platform: "web" });
  try {
    await event.prompt();
    const choice = await event.userChoice;
    trackEvent("pwa_lifecycle", {
      action:
        choice.outcome === "accepted" ? "prompt_accepted" : "prompt_dismissed",
      platform: choice.platform || "web",
    });
  } finally {
    notify();
  }
}
