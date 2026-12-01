import {
  FC,
  PropsWithChildren,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useLocalStorage } from "usehooks-ts";
import {
  DEFAULT_THEME_CONFIG,
  DENSITY_VALUES,
  FONT_DEFINITIONS,
  RADIUS_VALUES,
  ThemeBackground,
  ThemeConfig,
  ThemeDensity,
  ThemeFont,
  ThemeRadius,
  TransitionSpeed,
} from "@/types/theme";
import { THEME_PRESET_MAP } from "@/config/themePresets";
import {
  getTransitionDuration,
  getTransitionSpeedAttribute,
} from "@/lib/transitionSettings";
import { trackEvent } from "@/lib/analytics";

interface ThemeContextValue {
  config: ThemeConfig;
  setPreset: (id: string) => void;
  setRadius: (r: ThemeRadius) => void;
  setFontScale: (scale: number) => void;
  setFont: (f: ThemeFont) => void;
  setDensity: (d: ThemeDensity) => void;
  setTransitionSpeed: (speed: TransitionSpeed) => void;
  setBackground: (
    bg: ThemeBackground,
    opts?: { from?: string; to?: string; dir?: string },
  ) => void;
  setAccentOverride: (hsl: string | undefined) => void;
  resetTheme: () => void;
  zenMode: boolean;
  toggleZenMode: () => void;
  compactHeader: boolean;
  toggleCompactHeader: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  config: DEFAULT_THEME_CONFIG,
  setPreset: () => {},
  setRadius: () => {},
  setFontScale: () => {},
  setFont: () => {},
  setDensity: () => {},
  setTransitionSpeed: () => {},
  setBackground: () => {},
  setAccentOverride: () => {},
  resetTheme: () => {},
  zenMode: false,
  toggleZenMode: () => {},
  compactHeader: false,
  toggleCompactHeader: () => {},
});

const applyTransitionSpeedAttribute = (
  root: HTMLElement,
  speed: ThemeConfig["transitionSpeed"],
) => {
  const attribute = getTransitionSpeedAttribute(speed);
  if (attribute) root.dataset.transitionSpeed = attribute;
  else delete root.dataset.transitionSpeed;
};

const applyThemeConfig = (
  config: ThemeConfig,
  isDark: boolean,
  prefersReducedMotion: boolean,
) => {
  const root = document.documentElement;
  const preset =
    THEME_PRESET_MAP[config.preset] ?? THEME_PRESET_MAP["nthumods"];
  const colors = isDark ? preset.colors.dark : preset.colors.light;

  // Apply preset CSS vars
  for (const [key, value] of Object.entries(colors)) {
    root.style.setProperty(`--${key}`, value as string);
  }

  // Derive card/popover from background+foreground when the preset doesn't define them.
  // Without this, themes that omit --card keep the global default (white), causing
  // light text from a dark preset to render on a white card background (unreadable).
  const bgVal = root.style.getPropertyValue("--background");
  const fgVal = root.style.getPropertyValue("--foreground");
  if (!("card" in colors)) {
    root.style.setProperty("--card", bgVal);
    root.style.setProperty("--card-foreground", fgVal);
  }
  if (!("popover" in colors)) {
    root.style.setProperty("--popover", bgVal);
    root.style.setProperty("--popover-foreground", fgVal);
  }

  // Apply accent override (overrides --primary and --ring)
  if (config.accentOverride) {
    root.style.setProperty("--primary", config.accentOverride);
    root.style.setProperty("--ring", config.accentOverride);
    root.style.setProperty("--sidebar-ring", config.accentOverride);
    root.style.setProperty("--sidebar-primary", config.accentOverride);
  }

  // Apply radius
  root.style.setProperty("--radius", RADIUS_VALUES[config.radius]);

  // Apply font scale
  root.style.setProperty("--font-scale", String(config.fontScale));

  // Apply density
  root.style.setProperty(
    "--density-factor",
    String(DENSITY_VALUES[config.density]),
  );
  root.style.setProperty(
    "--transition-duration",
    getTransitionDuration(config.transitionSpeed, prefersReducedMotion),
  );
  applyTransitionSpeedAttribute(root, config.transitionSpeed);

  // Apply background classes on body
  const body = document.body;
  body.classList.remove("bg-gradient", "bg-dots", "bg-lines", "bg-noise");
  if (config.background !== "solid") {
    body.classList.add(`bg-${config.background}`);
  }
  if (config.background === "gradient") {
    root.style.setProperty(
      "--bg-gradient-from",
      config.backgroundGradientFrom ?? "hsl(var(--background))",
    );
    root.style.setProperty(
      "--bg-gradient-to",
      config.backgroundGradientTo ?? "hsl(var(--primary))",
    );
    root.style.setProperty(
      "--bg-gradient-dir",
      config.backgroundGradientDir ?? "135deg",
    );
  }

  // Apply font
  if (config.font && config.font !== "inter") {
    const fontDef = FONT_DEFINITIONS[config.font];
    if (fontDef.googleFamily) {
      const linkId = `nthumods-font-${config.font}`;
      if (!document.getElementById(linkId)) {
        const link = document.createElement("link");
        link.id = linkId;
        link.rel = "stylesheet";
        link.href = `https://fonts.googleapis.com/css2?family=${fontDef.googleFamily}&display=swap`;
        document.head.appendChild(link);
      }
    }
    root.style.setProperty("--font-family", fontDef.cssFamily);
  } else {
    // Use the shared definition so the default keeps its Traditional Chinese
    // fallback instead of dropping to a generic sans-serif for CJK glyphs.
    root.style.setProperty("--font-family", FONT_DEFINITIONS.inter.cssFamily);
  }
};

const useThemeProvider = () => {
  const [config, setConfig] = useLocalStorage<ThemeConfig>(
    "theme_config_v1",
    DEFAULT_THEME_CONFIG,
  );

  const setPreset = useCallback(
    (id: string) => {
      setConfig((prev) => ({ ...prev, preset: id }));
      trackEvent("setting_change", {
        setting_category: "appearance",
        setting_name: "theme_preset",
        setting_value: id,
      });
    },
    [setConfig],
  );

  const setRadius = useCallback(
    (radius: ThemeRadius) => {
      setConfig((prev) => ({ ...prev, radius }));
      trackEvent("setting_change", {
        setting_category: "appearance",
        setting_name: "radius",
        setting_value: radius,
      });
    },
    [setConfig],
  );

  const setFontScale = useCallback(
    (fontScale: number) => {
      setConfig((prev) => ({ ...prev, fontScale }));
      trackEvent("setting_change", {
        setting_category: "appearance",
        setting_name: "font_scale",
        setting_value: fontScale,
      });
    },
    [setConfig],
  );

  const setFont = useCallback(
    (font: ThemeFont) => {
      setConfig((prev) => ({ ...prev, font }));
      trackEvent("setting_change", {
        setting_category: "appearance",
        setting_name: "font",
        setting_value: font,
      });
    },
    [setConfig],
  );

  const setDensity = useCallback(
    (density: ThemeDensity) => {
      setConfig((prev) => ({ ...prev, density }));
      trackEvent("setting_change", {
        setting_category: "appearance",
        setting_name: "density",
        setting_value: density,
      });
    },
    [setConfig],
  );

  const setTransitionSpeed = useCallback(
    (transitionSpeed: TransitionSpeed) => {
      setConfig((prev) => ({ ...prev, transitionSpeed }));
      trackEvent("setting_change", {
        setting_category: "appearance",
        setting_name: "transition_speed",
        setting_value: transitionSpeed,
      });
    },
    [setConfig],
  );

  const setBackground = useCallback(
    (
      background: ThemeBackground,
      opts?: { from?: string; to?: string; dir?: string },
    ) => {
      setConfig((prev) => ({
        ...prev,
        background,
        backgroundGradientFrom: opts?.from ?? prev.backgroundGradientFrom,
        backgroundGradientTo: opts?.to ?? prev.backgroundGradientTo,
        backgroundGradientDir: opts?.dir ?? prev.backgroundGradientDir,
      }));
      trackEvent("setting_change", {
        setting_category: "appearance",
        setting_name: "background",
        setting_value: background,
      });
    },
    [setConfig],
  );

  const setAccentOverride = useCallback(
    (accentOverride: string | undefined) => {
      setConfig((prev) => ({ ...prev, accentOverride }));
      trackEvent("setting_change", {
        setting_category: "appearance",
        setting_name: "accent_override",
        setting_value: accentOverride ? "custom" : "default",
      });
    },
    [setConfig],
  );

  const resetTheme = useCallback(() => {
    setConfig(DEFAULT_THEME_CONFIG);
    trackEvent("setting_change", {
      setting_category: "appearance",
      setting_name: "reset_theme",
      setting_value: true,
    });
  }, [setConfig]);

  const [zenMode, setZenMode] = useLocalStorage<boolean>("zen_mode", false);

  const toggleZenMode = useCallback(
    () =>
      setZenMode((prev) => {
        trackEvent("setting_change", {
          setting_category: "display",
          setting_name: "zen_mode",
          setting_value: !prev,
        });
        return !prev;
      }),
    [setZenMode],
  );

  const [compactHeader, setCompactHeader] = useLocalStorage<boolean>(
    "compact_header",
    false,
  );

  const toggleCompactHeader = useCallback(
    () =>
      setCompactHeader((prev) => {
        trackEvent("setting_change", {
          setting_category: "display",
          setting_name: "compact_header",
          setting_value: !prev,
        });
        return !prev;
      }),
    [setCompactHeader],
  );

  return useMemo(
    () => ({
      config,
      setPreset,
      setRadius,
      setFontScale,
      setFont,
      setDensity,
      setTransitionSpeed,
      setBackground,
      setAccentOverride,
      resetTheme,
      zenMode,
      toggleZenMode,
      compactHeader,
      toggleCompactHeader,
    }),
    [
      config,
      setPreset,
      setRadius,
      setFontScale,
      setFont,
      setDensity,
      setTransitionSpeed,
      setBackground,
      setAccentOverride,
      resetTheme,
      zenMode,
      toggleZenMode,
      compactHeader,
      toggleCompactHeader,
    ],
  );
};

export const useTheme = () => useContext(ThemeContext);

export const ThemeProvider: FC<PropsWithChildren<{ isDark: boolean }>> = ({
  children,
  isDark,
}) => {
  const value = useThemeProvider();
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => setPrefersReducedMotion(preference.matches);
    updatePreference();
    preference.addEventListener("change", updatePreference);
    return () => preference.removeEventListener("change", updatePreference);
  }, []);

  useEffect(() => {
    applyThemeConfig(value.config, isDark, prefersReducedMotion);
  }, [value.config, isDark, prefersReducedMotion]);

  useEffect(() => {
    document.documentElement.classList.toggle("zen-mode", value.zenMode);
  }, [value.zenMode]);

  useEffect(() => {
    document.documentElement.classList.toggle(
      "compact-header",
      value.compactHeader,
    );
  }, [value.compactHeader]);

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
};
