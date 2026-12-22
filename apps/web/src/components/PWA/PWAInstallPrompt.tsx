import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  Bell,
  CalendarDays,
  Check,
  Copy,
  Download,
  PlusSquare,
  Share,
  Smartphone,
} from "lucide-react";
import NTHUModsLogo from "@/components/Branding/NTHUModsLogo";
import { Button, toast } from "@courseweb/ui";
import { ResponsiveDialog } from "@/app/[lang]/(mods-pages)/student/planner/components/responsive-dialog";
import useDictionary from "@/dictionaries/useDictionary";
import { trackEvent } from "@/lib/analytics";
import { shouldShowHint } from "./installLogic";
import { install, manualRequest, useInstallVariant } from "./installStore";

const seenKey = "pwaHintSeen";
// Count distinct local calendar days across page loads, never SPA navigations.
function returningVisit() {
  try {
    const key = "pwaFirstDay";
    const today = new Date().toDateString();
    const first = localStorage.getItem(key);
    if (!first) localStorage.setItem(key, today);
    return Boolean(first && first !== today);
  } catch {
    return false;
  }
}
const returning = returningVisit();

export default function PWAInstallPrompt() {
  const dict = useDictionary().pwa;
  const variant = useInstallVariant();
  const { key } = useLocation();
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState<"manual" | "copied" | null>(null);
  const platform = variant === "prompt" ? "web" : "ios";

  useEffect(() => {
    if (!variant) {
      setOpen(false);
      return;
    }
    function show(manual = false) {
      const blocked = Boolean(
        document.querySelector(
          '[role="dialog"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"])',
        ),
      );
      if (blocked) return;
      try {
        if (
          !manual &&
          !shouldShowHint({
            variant,
            returning,
            seen: !!localStorage.getItem(seenKey),
            blocked,
          })
        )
          return;
        localStorage.setItem(seenKey, "true");
      } catch {
        if (!manual) return;
      }
      setFeedback(null);
      setOpen(true);
      trackEvent("pwa_lifecycle", { action: "hint_shown", platform });
      if (variant !== "prompt")
        trackEvent("pwa_lifecycle", { action: "instructions_open", platform });
    }
    const request = () => show(true);
    window.addEventListener(manualRequest, request);
    // Give onboarding and release dialogs priority. Retry on navigation.
    const timer = window.setTimeout(show, 1000);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(manualRequest, request);
    };
  }, [key, variant, platform]);

  if (!variant) return null;
  function dismiss() {
    trackEvent("pwa_lifecycle", { action: "hint_dismissed", platform });
    setOpen(false);
  }
  async function primary() {
    if (variant === "browser" && !feedback) {
      try {
        await navigator.clipboard.writeText(location.href);
        setFeedback("copied");
      } catch {
        setFeedback("manual");
      }
      return;
    }
    if (variant === "prompt") {
      try {
        await install();
      } catch {
        trackEvent("pwa_lifecycle", { action: "prompt_error", platform });
        toast({ title: dict.error });
      }
    }
    setOpen(false);
  }
  const rows =
    variant === "prompt"
      ? ([
          [Smartphone, dict.launch],
          [CalendarDays, dict.timetable],
          [Bell, dict.reminders],
        ] as const)
      : ([
          [Share, dict.share],
          [PlusSquare, dict.home_screen],
          [Check, dict.confirm],
        ] as const);
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) dismiss();
      }}
      title={
        <span className="flex flex-col items-center gap-3 sm:items-start">
          <NTHUModsLogo className="size-12" />
          {dict.title}
        </span>
      }
      contentClassName="sm:max-w-md max-h-[85vh] overflow-y-auto"
      footer={
        <div className="flex w-full gap-2 sm:justify-end">
          <Button
            variant="ghost"
            className="flex-1 sm:flex-none"
            onClick={dismiss}
          >
            {dict.decline}
          </Button>
          <Button className="flex-1 gap-2 sm:flex-none" onClick={primary}>
            {variant === "prompt" ? (
              <>
                <Download className="size-4" />
                {dict.install}
              </>
            ) : variant === "browser" && !feedback ? (
              <>
                <Copy className="size-4" />
                {dict.copy}
              </>
            ) : (
              dict.done
            )}
          </Button>
        </div>
      }
    >
      {variant === "browser" ? (
        <div className="space-y-3 text-sm">
          <p>{dict.safari}</p>
          {feedback && <p role="status">{dict[feedback]}</p>}
          {feedback === "manual" && (
            <input
              className="w-full bg-muted p-2"
              readOnly
              onFocus={(e) => e.target.select()}
              value={location.href}
            />
          )}
        </div>
      ) : (
        <ol className="space-y-3 rounded-xl bg-muted/70 p-4 text-sm">
          {rows.map(([Icon, label], index) => (
            <li key={label} className="flex items-center gap-3">
              {variant === "safari" && (
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-background text-xs font-bold">
                  {index + 1}
                </span>
              )}
              <Icon className="size-4 shrink-0 text-primary" aria-hidden />
              {label}
            </li>
          ))}
        </ol>
      )}
    </ResponsiveDialog>
  );
}
