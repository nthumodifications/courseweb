import { ResponsiveDialog } from "@/app/[lang]/(mods-pages)/student/planner/components/responsive-dialog";
import TimetablePreferences from "@/app/[lang]/(mods-pages)/settings/TimetablePreferences";
import TimetablePreview from "@/app/[lang]/(mods-pages)/settings/TimetablePreview";
import { TimetableThemeList } from "@/app/[lang]/(mods-pages)/settings/TimetableThemeList";
import useDictionary from "@/dictionaries/useDictionary";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";

interface TimetableCustomizationPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function TimetableCustomizationPanel({
  open,
  onOpenChange,
}: TimetableCustomizationPanelProps) {
  const dict = useDictionary();
  const { preferences, setPreferences } = useUserTimetable();

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={dict.timetable.sidebar.customize_appearance}
      contentClassName="sm:max-w-2xl max-h-[85vh] overflow-y-auto"
    >
      <div className="flex flex-col divide-y divide-border">
        <TimetablePreview />
        <TimetableThemeList />
        <TimetablePreferences
          settings={preferences}
          onSettingsChange={setPreferences}
        />
      </div>
    </ResponsiveDialog>
  );
}
