import { useState, useEffect } from "react";
import useDictionary from "@/dictionaries/useDictionary";
import {
  Button,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  cn,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from "@courseweb/ui";
import { trackEvent } from "@/lib/analytics";
import { useQuery } from "@tanstack/react-query";
import client from "@/config/api";
import { SettingItem } from "./SettingItem";
import { Check, ChevronDown } from "lucide-react";
import { readAiSettings, writeAiSettings } from "@/lib/credentialStorage";

const CURRENT_ROC_YEAR = new Date().getFullYear() - 1911;
const ENTRANCE_YEARS = Array.from({ length: 8 }, (_, index) =>
  String(CURRENT_ROC_YEAR - index),
);

interface DepartmentOption {
  college: string;
  department: string;
  availableYears: string[];
}

interface AISettings {
  department?: string;
  entranceYear?: string;
  useCustomKey: boolean;
  apiKey?: string;
}

export function AIPreferencesPanel() {
  const dict = useDictionary();
  const [settings, setSettings] = useState<AISettings>({
    useCustomKey: false,
  });
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<
    "success" | "auth" | "quota" | "unavailable" | "error" | null
  >(null);
  const [testedModel, setTestedModel] = useState<string | null>(null);
  const [isDepartmentPickerOpen, setIsDepartmentPickerOpen] = useState(false);

  // Load departments from API using React Query
  const {
    data: departments = [],
    isLoading: isLoadingDepts,
    isError: isDepartmentsError,
  } = useQuery<DepartmentOption[]>({
    queryKey: ["graduation-departments"],
    queryFn: async () => {
      const response = await client.graduation.colleges.$get();
      const data = await response.json();

      // Flatten colleges->departments structure
      const deptOptions: DepartmentOption[] = [];
      data.colleges.forEach((college) => {
        college.departments.forEach((dept) => {
          deptOptions.push({
            college: college.name,
            department: dept.name,
            availableYears: dept.years.map((y) => y.year),
          });
        });
      });

      return deptOptions;
    },
  });

  // Load settings from localStorage
  useEffect(() => {
    try {
      const prefs = localStorage.getItem("ai_user_preferences");
      const aiSettings = readAiSettings();

      if (prefs) {
        const parsed = JSON.parse(prefs);
        setSettings((prev) => ({
          ...prev,
          department: parsed.department,
          entranceYear: parsed.entranceYear,
        }));
      }

      if (aiSettings) {
        setSettings((prev) => ({
          ...prev,
          useCustomKey: aiSettings.useCustomKey,
          apiKey: aiSettings.apiKey,
        }));
      }
    } catch {}
  }, []);

  // Persist changes immediately so AI preferences match every other setting
  const updateSettings = (updater: (prev: AISettings) => AISettings) => {
    setSettings((prev) => {
      const next = updater(prev);
      try {
        localStorage.setItem(
          "ai_user_preferences",
          JSON.stringify({
            department: next.department,
            entranceYear: next.entranceYear,
          }),
        );
        writeAiSettings({
          useCustomKey: next.useCustomKey,
          apiKey: next.apiKey,
        });
      } catch {
        // ignore storage failures
      }
      return next;
    });
  };

  // Test API key
  const testApiKey = async () => {
    if (!settings.apiKey) return;

    setIsTesting(true);
    setTestResult(null);
    setTestedModel(null);

    try {
      const response = await fetch(
        `${import.meta.env.VITE_COURSEWEB_API_URL}/ai/test-key`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ apiKey: settings.apiKey }),
        },
      );

      const result = (await response.json().catch(() => null)) as {
        ok?: boolean;
        model?: string;
        code?: "auth" | "quota" | "unavailable";
      } | null;
      const status = response.ok && result?.ok ? "success" : result?.code;
      setTestResult(status || "error");
      setTestedModel(result?.model || null);

      trackEvent("ai_chat_action", {
        action: "api_key_test",
        surface: "settings",
        result: status || "error",
      });
    } catch {
      setTestResult("error");
      trackEvent("ai_chat_action", {
        action: "api_key_test",
        surface: "settings",
        result: "error",
      });
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <div className="divide-y divide-border">
      <div className="py-4">
        <h3 className="text-sm font-bold">{dict.settings.ai.profile.title}</h3>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {dict.settings.ai.profile.description}
        </p>
      </div>

      <SettingItem
        id="setting-ai-department"
        title={dict.settings.ai.profile.department.label}
        control={
          <Popover
            open={isDepartmentPickerOpen}
            onOpenChange={setIsDepartmentPickerOpen}
            modal={true}
          >
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                role="combobox"
                aria-expanded={isDepartmentPickerOpen}
                aria-haspopup="listbox"
                className="w-[160px] justify-between px-3 [&>span]:line-clamp-1"
              >
                <span>
                  {settings.department ||
                    dict.settings.ai.profile.department.placeholder}
                </span>
                <ChevronDown
                  className="h-4 w-4 opacity-50"
                  aria-hidden="true"
                />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-[160px] p-0" align="start">
              <Command>
                <CommandInput placeholder={dict.common.search} autoFocus />
                <CommandList>
                  <CommandEmpty>{dict.common.no_results}</CommandEmpty>
                  <CommandGroup>
                    {isLoadingDepts ? (
                      <CommandItem value="loading" disabled>
                        {dict.common.loading}
                      </CommandItem>
                    ) : isDepartmentsError ? (
                      <CommandItem value="error" disabled>
                        {dict.common.error}
                      </CommandItem>
                    ) : (
                      departments.map((dept) => (
                        <CommandItem
                          key={`${dept.department}-${dept.college}`}
                          value={`${dept.department} (${dept.college})`}
                          keywords={[dept.department, dept.college]}
                          onSelect={() => {
                            updateSettings((s) => ({
                              ...s,
                              department: dept.department,
                            }));
                            setIsDepartmentPickerOpen(false);
                          }}
                        >
                          <Check
                            aria-hidden="true"
                            className={cn(
                              "mr-2 h-4 w-4",
                              settings.department === dept.department
                                ? "opacity-100"
                                : "opacity-0",
                            )}
                          />
                          {dept.department} ({dept.college})
                        </CommandItem>
                      ))
                    )}
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
        }
      />

      <SettingItem
        id="setting-ai-entrance-year"
        title={dict.settings.ai.profile.entrance_year.label}
        control={
          <Select
            value={settings.entranceYear}
            onValueChange={(v) =>
              updateSettings((s) => ({ ...s, entranceYear: v }))
            }
          >
            <SelectTrigger className="w-[160px]">
              <SelectValue
                placeholder={dict.settings.ai.profile.entrance_year.placeholder}
              />
            </SelectTrigger>
            <SelectContent>
              {ENTRANCE_YEARS.map((year) => (
                <SelectItem key={year} value={year}>
                  {year}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />

      <SettingItem
        id="setting-ai-api-key"
        title={dict.settings.ai.api_key.title}
        description={dict.settings.ai.api_key.description}
        control={
          <Switch
            checked={settings.useCustomKey}
            onCheckedChange={(v) => {
              updateSettings((s) => ({ ...s, useCustomKey: v }));
              trackEvent("ai_chat_action", {
                action: "settings_save",
                surface: "settings",
                key_mode: v ? "custom_key" : "default_key",
              });
            }}
          />
        }
      />

      {settings.useCustomKey && (
        <>
          <SettingItem
            id="setting-ai-api-key-value"
            title={dict.settings.ai.api_key.label}
            control={
              <div className="flex w-[min(60vw,480px)] flex-col gap-2">
                <Input
                  id="apiKey"
                  type="password"
                  value={settings.apiKey || ""}
                  onChange={(e) =>
                    updateSettings((s) => ({ ...s, apiKey: e.target.value }))
                  }
                  placeholder={dict.settings.ai.api_key.placeholder}
                />
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-primary underline underline-offset-4"
                >
                  {dict.settings.ai.api_key.get_key}
                </a>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {dict.settings.ai.api_key.free_tier}
                </p>
              </div>
            }
          />

          <div className="flex flex-row flex-wrap items-center justify-end gap-4 py-4">
            <Button
              variant="outline"
              onClick={testApiKey}
              disabled={!settings.apiKey || isTesting}
            >
              {isTesting
                ? dict.settings.ai.api_key.testing
                : dict.settings.ai.api_key.test}
            </Button>

            {testResult === "success" && (
              <p className="text-sm text-primary">
                {dict.settings.ai.api_key.valid}
                {testedModel ? ` (${testedModel})` : ""}
              </p>
            )}
            {testResult === "auth" && (
              <p className="text-sm text-destructive">
                {dict.settings.ai.api_key.invalid}
              </p>
            )}
            {testResult === "quota" && (
              <p className="text-sm text-destructive">
                {dict.settings.ai.api_key.quota}
              </p>
            )}
            {testResult === "unavailable" && (
              <p className="text-sm text-destructive">
                {dict.settings.ai.api_key.unavailable}
              </p>
            )}
            {testResult === "error" && (
              <p className="text-sm text-destructive">
                {dict.settings.ai.api_key.test_failed}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
