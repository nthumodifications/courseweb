import { badgeAvailable, useBadgeMode } from "@/components/PWA/AppBadge";
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from "@courseweb/ui";
import useDictionary from "@/dictionaries/useDictionary";
import { useAccountActions } from "@/hooks/useAccountActions";
import { useSettings } from "@/hooks/contexts/settings";
import { usePushNotifications } from "@/lib/push/usePushNotifications";
import { SettingItem } from "./SettingItem";
import { SettingsSection } from "./SettingsSection";

import { reminderMinutes } from "@/lib/push/reminderPrompt";

export const NotificationsSection = ({
  hideHeader = false,
}: {
  hideHeader?: boolean;
} = {}) => {
  const dict = useDictionary();
  const { language } = useSettings();
  const { handleLogin } = useAccountActions();
  const notifications = usePushNotifications();
  const [badge, setBadge] = useBadgeMode();
  const copy = dict.settings.notifications;
  const controlsDisabled =
    notifications.status !== "ready" || notifications.isBusy;
  const dependentControlsDisabled =
    controlsDisabled || !notifications.subscribed;

  const stateDescription = (() => {
    switch (notifications.status) {
      case "signed-out":
        return copy.states.signed_out;
      case "unsupported":
        return copy.states.unsupported;
      case "ios-not-installed":
        return copy.states.ios_not_installed;
      case "permission-denied":
        return copy.states.permission_denied;
      case "not-configured":
        return copy.states.not_configured;
      case "error":
        return copy.states.error;
      case "loading":
        return copy.states.loading;
      default:
        return undefined;
    }
  })();

  const deviceControl =
    notifications.status === "signed-out" ? (
      <div className="flex items-center gap-2">
        <Switch checked={false} disabled />
        <Button variant="outline" size="sm" onClick={handleLogin}>
          {dict.settings.account.signin}
        </Button>
      </div>
    ) : notifications.status === "error" ? (
      <div className="flex items-center gap-2">
        <Switch checked={false} disabled />
        <Button
          variant="outline"
          size="sm"
          onClick={() => void notifications.retry()}
        >
          {copy.retry}
        </Button>
      </div>
    ) : (
      <Switch
        checked={notifications.subscribed}
        disabled={controlsDisabled}
        onCheckedChange={(checked) =>
          void (checked
            ? notifications.subscribe()
            : notifications.unsubscribe())
        }
      />
    );

  return (
    <SettingsSection
      id="notifications"
      title={copy.title}
      hideHeader={hideHeader}
    >
      {badgeAvailable() && (
        <SettingItem
          id="setting-app-badge"
          title={copy.badge.title}
          searchKeywords={Object.values(copy.badge)}
          control={
            <Select
              value={badge}
              onValueChange={(value) => setBadge(value as typeof badge)}
            >
              <SelectTrigger
                className="w-[160px]"
                aria-label={copy.badge.title}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(["off", "classes", "changes"] as const).map((mode) => (
                  <SelectItem key={mode} value={mode}>
                    {copy.badge[mode]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        />
      )}
      <SettingItem
        id="setting-notifications-device"
        title={copy.device.title}
        description={stateDescription}
        searchKeywords={[copy.device.title, ...Object.values(copy.states)]}
        control={deviceControl}
      />
      <SettingItem
        id="setting-notifications-class-start"
        title={copy.class_start}
        description={!notifications.subscribed ? copy.class_hint : undefined}
        control={
          <Select
            disabled={dependentControlsDisabled}
            value={String(
              notifications.preferences.classReminderMinutes ?? "off",
            )}
            onValueChange={(value) =>
              notifications.changePreferences({
                classReminderMinutes:
                  reminderMinutes.find((m) => String(m) === value) ?? null,
              })
            }
          >
            <SelectTrigger
              aria-label={copy.class_start}
              className="h-9 w-auto gap-2"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="off">{copy.class_off}</SelectItem>
              {reminderMinutes.map((m) => (
                <SelectItem key={m} value={String(m)}>
                  {copy.class_before.replace("{minutes}", String(m))}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />
      <SettingItem
        id="setting-notifications-class-end"
        title={copy.class_end}
        control={
          <Switch
            aria-label={copy.class_end}
            checked={notifications.preferences.classEndReminder ?? false}
            disabled={dependentControlsDisabled}
            onCheckedChange={(classEndReminder) =>
              notifications.changePreferences({ classEndReminder })
            }
          />
        }
      />
      <SettingItem
        id="setting-notifications-course-changes"
        title={copy.course_changes.title}
        description={copy.course_changes.description}
        searchKeywords={[
          copy.course_changes.title,
          copy.course_changes.description,
        ]}
        control={
          <Switch
            checked={notifications.preferences.courseChanges}
            disabled={dependentControlsDisabled}
            onCheckedChange={notifications.setCourseChanges}
          />
        }
      />
      <SettingItem
        id="setting-notifications-announcement-digest"
        title={copy.announcement_digest.title}
        description={
          <>
            {copy.announcement_digest.description}{" "}
            <a
              className="text-primary underline underline-offset-4"
              href={`/${language}/announcements`}
            >
              {copy.announcement_digest.announcements_link}
            </a>
          </>
        }
        searchKeywords={[
          copy.announcement_digest.title,
          copy.announcement_digest.description,
          copy.announcement_digest.announcements_link,
        ]}
        control={
          <Switch
            checked={notifications.announcementDigestEnabled}
            disabled={dependentControlsDisabled}
            onCheckedChange={notifications.setAnnouncementDigest}
          />
        }
      />
      <SettingItem
        id="setting-notifications-test"
        title={copy.test.title}
        description={notifications.testSent ? copy.test.sent : undefined}
        searchKeywords={[copy.test.title, copy.test.sent]}
        control={
          <Button
            variant="outline"
            size="sm"
            disabled={dependentControlsDisabled}
            onClick={() => void notifications.sendTest()}
          >
            {copy.test.action}
          </Button>
        }
      />
    </SettingsSection>
  );
};
