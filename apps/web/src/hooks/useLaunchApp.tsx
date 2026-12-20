import { apps } from "@/const/apps";
import { useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { trackEvent } from "@/lib/analytics";

const useLaunchApp = (
  app: (typeof apps)[number],
  launchSource:
    | "apps_page"
    | "sidebar"
    | "bottom_nav"
    | "command_palette"
    | "pinned_widget"
    | "other" = "apps_page",
) => {
  const navigate = useNavigate();
  const { lang } = useParams<{ lang: string }>();

  const launchFn = useCallback(() => {
    const isExternal = app.href.startsWith("http");
    trackEvent("app_launch", {
      app_id: app.id,
      launch_source: launchSource,
      is_external: isExternal,
    });
    if (isExternal) {
      window.open(app.href, "_blank");
    } else {
      navigate(`/${lang}${app.href}`);
    }
  }, [navigate, app, lang, launchSource]);

  return [launchFn] as const;
};

export default useLaunchApp;
