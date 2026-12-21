import { useEffect, useState } from "react";
import { Button } from "@courseweb/ui";
import { ResponsiveDialog } from "@/app/[lang]/(mods-pages)/student/planner/components/responsive-dialog";
import useDictionary from "@/dictionaries/useDictionary";
import { useAccountActions } from "@/hooks/useAccountActions";
import { usePushNotifications } from "@/lib/push/usePushNotifications";
import { detectPushSupport } from "@/lib/push/push";
import {
  checkPrompt,
  reminderMinutes,
  saveAnswer,
  snooze,
} from "@/lib/push/reminderPrompt";

type Props = { close: () => void };

export default function ReminderPrompt({ close }: Props) {
  const { handleLogin } = useAccountActions();
  const { status, subscribed, preferences, subscribe, isBusy } =
    usePushNotifications();
  const copy = useDictionary().settings.notifications;
  const prompt = copy.prompt;
  const [minutes, setMinutes] = useState<(typeof reminderMinutes)[number]>(10);
  const [attempted, setAttempted] = useState(false);
  const signedOut = status === "signed-out";
  const enabled = subscribed && !!preferences.classReminderMinutes;
  const ready = status === "ready" || signedOut;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (status === "loading") return;
    if (enabled || (!attempted && !ready)) {
      close();
      return;
    }
    if (open) return;
    // Let course search restore focus before opening a second modal.
    const timer = window.setInterval(() => {
      if (
        document.querySelector(
          '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], dialog[open]',
        )
      )
        return;
      window.clearInterval(timer);
      // Recheck permission and cross-tab dismissals without counting another add.
      if (checkPrompt(0, detectPushSupport().supported, enabled)) setOpen(true);
      else close();
    }, 200);
    return () => window.clearInterval(timer);
  }, [enabled, attempted, ready, status, close, open]);
  if (!open) return null;
  const answer = (later = false) => {
    saveAnswer(later ? snooze(Date.now()) : "dismissed");
    close();
  };
  const enable = () => {
    if (signedOut) {
      answer();
      handleLogin();
      return;
    }
    setAttempted(true);
    saveAnswer("dismissed");
    void subscribe({ classReminderMinutes: minutes });
  };
  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => {
        if (!open && !isBusy) answer();
      }}
      title={prompt.title}
      description={prompt.description}
      contentClassName="sm:max-w-md"
    >
      <div className="space-y-4 max-md:pb-4">
        <div
          className="grid grid-cols-4 gap-1 rounded-lg bg-muted/70 p-1"
          role="group"
          aria-label={copy.class_start}
        >
          {reminderMinutes.map((value) => (
            <Button
              key={value}
              size="sm"
              variant="ghost"
              aria-pressed={minutes === value}
              disabled={isBusy}
              className="px-1 aria-pressed:bg-background aria-pressed:text-primary"
              onClick={() => setMinutes(value)}
            >
              {prompt.minutes.replace("{minutes}", String(value))}
            </Button>
          ))}
        </div>
        {!ready && (
          <p role="alert" className="text-sm text-destructive">
            {status === "permission-denied"
              ? copy.states.permission_denied
              : copy.states.error}
          </p>
        )}
        <div className="flex flex-col gap-2">
          <Button
            disabled={isBusy || status === "permission-denied"}
            onClick={enable}
          >
            {signedOut ? prompt.signin : prompt.enable}
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="secondary"
              disabled={isBusy}
              onClick={() => answer()}
            >
              {prompt.decline}
            </Button>
            <Button
              variant="ghost"
              className="text-muted-foreground"
              disabled={isBusy}
              onClick={() => answer(true)}
            >
              {prompt.later}
            </Button>
          </div>
        </div>
      </div>
    </ResponsiveDialog>
  );
}
