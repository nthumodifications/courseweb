import { useState } from "react";
import { useAuth } from "react-oidc-context";
import { useRxCollection } from "rxdb-hooks";
import {
  deleteCourseBackups,
  getSyncedStorageBackupKey,
  getSyncedStorageKey,
  getSyncedStorageNamespace,
} from "./syncedStorage";
import {
  clearCredentialStorage,
  rememberPostSigninRedirect,
} from "@/lib/credentialStorage";
import { cleanupPushSubscriptionOnLogout } from "@/lib/push/push";
import { trackEvent } from "@/lib/analytics";

export const useAccountActions = () => {
  const {
    isAuthenticated,
    signinRedirect,
    user,
    signoutRedirect,
    removeUser,
    clearStaleState,
    revokeTokens,
  } = useAuth();
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false);
  const [keepLocalData, setKeepLocalData] = useState(true);

  const eventsCol = useRxCollection("events");
  const timetableSyncCol = useRxCollection("timetablesync");

  const handleLogin = () => {
    trackEvent("auth_action", { action: "login_start", method: "oidc" });
    rememberPostSigninRedirect(window.location.pathname);
    signinRedirect();
  };

  const handleLogout = async () => {
    trackEvent("auth_action", { action: "logout", method: "oidc" });
    const idTokenHint = user?.id_token;
    await cleanupPushSubscriptionOnLogout(user?.access_token);
    clearCredentialStorage();
    await signoutRedirect({
      id_token_hint: idTokenHint,
      post_logout_redirect_uri: window.location.origin,
    });
    await removeUser();
    await clearStaleState();
    await revokeTokens();
    console.log("logout state", isAuthenticated);
  };

  const handleConfirmLogout = async () => {
    if (!keepLocalData) {
      // Clear local storage except for necessary auth-related items
      const localStorageKeys = [
        "hasVisitedBefore",
        "theme_changable_alert",
        "timetable_vertical",
        "courses",
        "timetable_custom_items",
        "talk_attendance",
        "course_favourites",
        "course_color_map",
        "timetable_theme",
        "user_defined_colors",
        "timetable_display_preferences",
        "timetable-display-settings",
        "grades",
      ];
      localStorageKeys.forEach((key) => {
        // Clear the current account and anonymous namespaces, plus the old
        // unscoped copy. Other account namespaces remain recoverable.
        [
          getSyncedStorageKey(key, user?.profile.sub),
          getSyncedStorageKey(key),
          key,
        ].forEach((storageKey) => {
          localStorage.removeItem(storageKey);
          localStorage.removeItem(getSyncedStorageBackupKey(storageKey));
        });
      });
      deleteCourseBackups(getSyncedStorageNamespace(user?.profile.sub));
      deleteCourseBackups(getSyncedStorageNamespace());

      // Remove the whole identity-scoped database so its event data,
      // timetable checkpoints, and replication metadata are all cleared.
      const calendarDb = eventsCol?.database ?? timetableSyncCol?.database;
      if (calendarDb) {
        await calendarDb.remove();
      } else {
        await eventsCol?.remove();
        await timetableSyncCol?.remove();
      }
      console.log("Local data cleared");
    }
    await handleLogout();
    setLogoutDialogOpen(false);
  };

  return {
    isAuthenticated,
    user,
    handleLogin,
    handleConfirmLogout,
    logoutDialogOpen,
    openLogoutDialog: () => setLogoutDialogOpen(true),
    setLogoutDialogOpen,
    keepLocalData,
    setKeepLocalData,
  };
};
