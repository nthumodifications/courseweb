import { useParams, useLocation, useNavigate } from "react-router-dom";
import {
  FC,
  PropsWithChildren,
  createContext,
  useContext,
  useEffect,
  useMemo,
} from "react";
import { useLocalStorage } from "usehooks-ts";
import { useCookies } from "react-cookie";
import { Language } from "@/types/settings";
import { apps } from "@/const/apps";
import { updateThemeColor } from "@/lib/theme-color";
import { localizedLocation } from "@/types/locale";
import { trackEvent } from "@/lib/analytics";

const settingsContext = createContext<ReturnType<typeof useSettingsProvider>>({
  language: "zh",
  darkMode: false,
  pinnedApps: [],
  showAcademicCalendar: true,
  homeCampus: "none",
  setHomeCampus: () => {},
  setShowAcademicCalendar: () => {},
  setLanguage: () => {},
  setDarkMode: () => {},
  setTimetableTheme: () => {},
  toggleApp: () => {},
  analytics: true,
  setAnalytics: () => {},
});

const useSettingsProvider = () => {
  const routeLanguage = useParams().lang;
  const language: Language =
    routeLanguage === "en" || routeLanguage === "zh-cn" ? routeLanguage : "zh";
  const navigate = useNavigate();
  const location = useLocation();
  const pathname = location.pathname;
  const [cookies, setCookie, removeCookie] = useCookies([
    "theme",
    "locale",
    "ACIXSTORE",
  ]);
  const [, setTimetableTheme] = useLocalStorage<string>(
    "timetable_theme",
    "pastelColors",
  );
  const [pinnedApps, setPinnedApps] = useLocalStorage<string[]>(
    "pinned_apps",
    [],
  );
  const [analytics, setAnalytics] = useLocalStorage<boolean>("analytics", true);
  const [showAcademicCalendar, _setShowAcademicCalendar] =
    useLocalStorage<boolean>("show_academic_calendar", true);
  const [homeCampus, _setHomeCampus] = useLocalStorage<
    "none" | "main" | "nanda"
  >("bus_home_campus", "none");

  const setShowAcademicCalendar: typeof _setShowAcademicCalendar = (value) => {
    const next =
      typeof value === "function" ? value(showAcademicCalendar) : value;
    _setShowAcademicCalendar(next);
    trackEvent("calendar_action", {
      action: "academic_toggle",
      detail: next ? "on" : "off",
    });
    trackEvent("setting_change", {
      setting_category: "calendar",
      setting_name: "show_academic_calendar",
      setting_value: next,
    });
  };

  const setHomeCampus: typeof _setHomeCampus = (value) => {
    const next = typeof value === "function" ? value(homeCampus) : value;
    _setHomeCampus(next);
    trackEvent("bus_interaction", {
      action: "home_campus_set",
      detail: next,
    });
    trackEvent("setting_change", {
      setting_category: "display",
      setting_name: "home_campus",
      setting_value: next,
    });
  };

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      language === "zh" &&
      (window.localStorage.getItem("zh_script") === '"hans"' ||
        window.localStorage.getItem("zh_script") === "hans")
    ) {
      window.localStorage.removeItem("zh_script");
    }
  }, [language]);

  const setLanguage = (newLang: Language) => {
    if (newLang !== language) {
      trackEvent("language_change", {
        from_language: language,
        to_language: newLang,
      });
      trackEvent("setting_change", {
        setting_category: "display",
        setting_name: "language",
        setting_value: newLang,
      });
    }
    //set cookie of 'locale'
    setCookie("locale", newLang, {
      path: "/",
      expires: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
    });
    navigate(
      localizedLocation(pathname, newLang, location.search, location.hash),
    );
  };

  //check if cookies 'locale' exists, else set it
  useEffect(() => {
    if (typeof window == "undefined") return;
    //check locale from cookie
    const locale = cookies.locale;
    if (locale == undefined) {
      setCookie("locale", language, {
        path: "/",
        expires: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      });
    }
  }, [cookies, language]);

  useEffect(() => {
    if (typeof window == "undefined") return;
    //check theme from cookie
    const theme = cookies.theme;
    if (theme == undefined) {
      if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
        setCookie("theme", "dark", {
          path: "/",
          expires: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
        });
        document.documentElement.classList.add("dark");
        document.documentElement.classList.remove("light");
      } else {
        setCookie("theme", "light", {
          path: "/",
          expires: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
        });
        document.documentElement.classList.add("light");
        document.documentElement.classList.remove("dark");
      }
    }
  }, [cookies]);

  const setDarkMode = (val: boolean) => {
    if (typeof window == "undefined") return;
    trackEvent("setting_change", {
      setting_category: "appearance",
      setting_name: "theme_mode",
      setting_value: val ? "dark" : "light",
    });
    removeCookie("theme");
    setCookie("theme", val ? "dark" : "light", {
      path: "/",
      expires: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
    });
    // set html class to theme
    if (val) {
      document.documentElement.classList.add("dark");
      document.documentElement.classList.remove("light");
    } else {
      document.documentElement.classList.add("light");
      document.documentElement.classList.remove("dark");
    }
  };

  const darkMode = useMemo(() => cookies.theme == "dark", [cookies]);

  useEffect(() => {
    updateThemeColor(
      document.documentElement.classList.contains("dark") ? "dark" : "light",
    );
  }, [darkMode]);

  const toggleApp = (app: string) => {
    const isCurrentlyPinned = pinnedApps.includes(app);
    trackEvent("app_pin_toggle", {
      app_id: app,
      pinned: !isCurrentlyPinned,
    });
    if (isCurrentlyPinned) {
      setPinnedApps(pinnedApps.filter((appId) => appId != app));
    } else {
      setPinnedApps([...pinnedApps, app]);
    }
  };

  //cleanup pinned apps, remove apps that are not in the app list
  useEffect(() => {
    if (typeof window == "undefined") return;
    setPinnedApps(
      pinnedApps.filter((appId) => apps.some((app) => app.id == appId)),
    );
  }, []);

  return {
    language,
    darkMode,
    pinnedApps,
    showAcademicCalendar,
    homeCampus,
    setHomeCampus,
    setShowAcademicCalendar,
    setLanguage,
    setDarkMode,
    setTimetableTheme,
    toggleApp,
    analytics,
    setAnalytics,
  };
};

const useSettings = () => useContext(settingsContext);

const SettingsProvider: FC<PropsWithChildren> = ({ children }) => {
  const settings = useSettingsProvider();

  return (
    <settingsContext.Provider value={settings}>
      {children}
    </settingsContext.Provider>
  );
};

export { useSettings, SettingsProvider };
