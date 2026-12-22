import { appendDatedItems } from "@/helpers/datedItems";
import useDictionary from "@/dictionaries/useDictionary";
import { Download, Image, Loader2 } from "lucide-react";
import Timetable from "./Timetable";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import { toPng } from "html-to-image";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { createTimetableFromCoursesAndCustomItems } from "@/helpers/timetable";
import { MinimalCourse } from "@/types/courses";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Button,
  ScrollArea,
  Switch,
  toast,
} from "@courseweb/ui";
import { DialogTrigger } from "@radix-ui/react-dialog";
import { useSettings } from "@/hooks/contexts/settings";
import { filterHiddenCourses } from "@/helpers/timetableVisibility";
import { setTimetableCourseCodeDisplay } from "./timetableExport";
import { intlLocale } from "@/helpers/contentLanguage";
import { trackEvent } from "@/lib/analytics";

const DownloadTimetableComponent = ({
  semester: semesterProp,
}: {
  semester?: string;
}) => {
  const dict = useDictionary();
  const { language } = useSettings();
  const {
    getSemesterCourses,
    getSemesterCustomItems,
    semester: timetableSemester,
    colorMap,
    preferences,
  } = useUserTimetable();
  const semester = semesterProp ?? timetableSemester;
  const ref = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);
  const [generatedImg, setGeneratedImg] = useState<string | null>(null);

  const timetableData = createTimetableFromCoursesAndCustomItems(
    filterHiddenCourses(
      getSemesterCourses(semester),
      preferences.hiddenCourses,
    ) as MinimalCourse[],
    getSemesterCustomItems(semester),
    colorMap,
    preferences.taSlots,
  );

  const handleConvert = useCallback(() => {
    if (ref.current === null) {
      return;
    }
    setLoading(true);
    toPng(ref.current!, {
      cacheBust: true,
      pixelRatio: 3,
    })
      .then((dataUrl) => {
        setGeneratedImg(dataUrl);
        // Create a more user-friendly filename with current date
        const now = new Date();
        const dateStr = now
          .toLocaleDateString(intlLocale(language), {
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          })
          .replaceAll("/", "-");
        const timeStr = now
          .toLocaleTimeString(intlLocale(language), {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          })
          .replaceAll(":", "");
        const filename = `${dict.dialogs.DownloadTimetableDialog.image_filename_prefix}_${dateStr}_${timeStr}.png`;

        const link = document.createElement("a");
        link.download = filename;
        link.href = dataUrl;
        link.target = "_blank";

        // Try to trigger download
        try {
          link.click();
          trackEvent("timetable_export", {
            export_format: "png",
            course_count: getSemesterCourses(semester).length,
            semester,
          });
          // Show success toast
          toast({
            title: dict.dialogs.DownloadTimetableDialog.success_toast_title,
            description:
              dict.dialogs.DownloadTimetableDialog.success_toast_description.replace(
                "{filename}",
                filename,
              ),
          });
        } catch (downloadError) {
          console.error("Download failed:", downloadError);
          toast({
            title: dict.dialogs.DownloadTimetableDialog.download_error,
            description:
              dict.dialogs.DownloadTimetableDialog.download_error_description,
            variant: "destructive",
          });
        }
      })
      .catch((err) => {
        console.error("Image generation failed:", err);
        toast({
          title: dict.dialogs.DownloadTimetableDialog.download_error,
          description:
            dict.dialogs.DownloadTimetableDialog.download_error_description,
          variant: "destructive",
        });
      })
      .finally(() => {
        setLoading(false);
      });
  }, [ref, dict]);

  const handleClose = (v: boolean) => {
    if (!v) setGeneratedImg(null);
  };

  const handleCopy = () => {
    if (generatedImg === null) return;
    // base64 to blob
    const byteString = atob(generatedImg.split(",")[1]);
    const ab = new ArrayBuffer(byteString.length);
    const ia = new Uint8Array(ab);
    for (let i = 0; i < byteString.length; i++) {
      ia[i] = byteString.codePointAt(i) ?? 0;
    }
    const blob = new Blob([ab], { type: "image/png" });

    if (navigator.clipboard?.write) {
      navigator.clipboard
        .write([
          new ClipboardItem({
            "image/png": blob,
          }),
        ])
        .then(() => {
          toast({
            title: dict.dialogs.DownloadTimetableDialog.copy_image_success,
            description:
              dict.dialogs.DownloadTimetableDialog.copy_image_success,
          });
        })
        .catch((err) => {
          console.error("Copy failed:", err);
          toast({
            title: dict.dialogs.DownloadTimetableDialog.copy_image_failed,
            description:
              dict.dialogs.DownloadTimetableDialog
                .copy_image_failed_description,
            variant: "destructive",
          });
        });
    } else {
      toast({
        title: dict.dialogs.DownloadTimetableDialog.copy_image_unsupported,
        description:
          dict.dialogs.DownloadTimetableDialog
            .copy_image_unsupported_description,
        variant: "destructive",
      });
    }
  };

  return (
    <>
      <Button onClick={handleConvert} variant="outline" disabled={loading}>
        {loading ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <>
            {/* eslint-disable-next-line jsx-a11y/alt-text */}
            <Image className="w-4 h-4 mr-2" />{" "}
            {dict.dialogs.DownloadTimetableDialog.buttons.image}
          </>
        )}
      </Button>
      <div className="relative overflow-hidden">
        <div
          className="absolute min-h-[915px] w-[539px] px-2 pt-4 pb-8 grid place-items-center bg-background"
          ref={ref}
        >
          <div className="w-[414px]">
            <Timetable timetableData={timetableData} vertical />
          </div>
        </div>
      </div>
      <Dialog open={generatedImg !== null} onOpenChange={handleClose}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="font-bold text-lg">
              {dict.dialogs.DownloadTimetableDialog.success_title}
            </DialogTitle>
            <DialogDescription>
              {dict.dialogs.DownloadTimetableDialog.success_description}
            </DialogDescription>
          </DialogHeader>
          <ScrollArea className="max-h-[70dvh]">
            {generatedImg && (
              <button
                type="button"
                onClick={handleCopy}
                className="border-0 bg-transparent p-0 cursor-pointer hover:opacity-80 transition-opacity"
                title={dict.dialogs.DownloadTimetableDialog.copy_image_title}
              >
                <img
                  src={generatedImg}
                  alt={dict.dialogs.DownloadTimetableDialog.image_alt}
                />
              </button>
            )}
          </ScrollArea>
          <div className="flex gap-2">
            <Button onClick={handleCopy} variant="outline" className="flex-1">
              <Image className="w-4 h-4 mr-2" />
              {dict.dialogs.DownloadTimetableDialog.copy_image}
            </Button>
            <Button
              onClick={() => handleClose(false)}
              variant="outline"
              className="flex-1"
            >
              {dict.dialogs.DownloadTimetableDialog.close}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

const DownloadTimetableDialog = ({
  icsfileLink,
  semester: semesterProp,
  children,
}: {
  icsfileLink: string;
  /** Semester to export; defaults to the timetable's own. */
  semester?: string;
  children?: ReactNode;
}) => {
  const dict = useDictionary();
  const {
    preferences,
    setPreferences,
    getSemesterCustomItems,
    semester: timetableSemester,
  } = useUserTimetable();
  const semester = semesterProp ?? timetableSemester;
  const semesterCustomItems = getSemesterCustomItems(semester);

  const handleDownloadCalendar = async () => {
    const filename = `${new Date().toISOString()}_timetable.ics`;
    try {
      const hasCourses = new URL(
        icsfileLink,
        window.location.href,
      ).searchParams.get("semester_" + semester);
      const res = hasCourses
        ? await fetch(icsfileLink)
        : new Response(
            "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//NTHUMods//Timetable//EN\r\nEND:VCALENDAR",
          );
      if (!res.ok) throw new Error(`Server error: ${res.status}`);
      const blob = new Blob(
        [appendDatedItems(await res.text(), semesterCustomItems)],
        { type: "text/calendar;charset=utf-8" },
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Calendar download failed:", err);
      toast({
        title: dict.dialogs.DownloadTimetableDialog.download_error,
        description:
          dict.dialogs.DownloadTimetableDialog.download_error_description,
        variant: "destructive",
      });
    }
  };

  return (
    <Dialog>
      <DialogTrigger asChild>
        {children ?? (
          <Button variant="outline">
            <Download className="w-4 h-4 mr-1" />{" "}
            {dict.timetable.actions.download}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {dict.dialogs.DownloadTimetableDialog.title}
          </DialogTitle>
          <DialogDescription>
            {dict.dialogs.DownloadTimetableDialog.description}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-row items-center gap-4 py-4">
          <label
            htmlFor="download-show-course-code"
            className="font-bold flex-1 text-sm"
          >
            {dict.settings.timetable.slot_code}
          </label>
          <Switch
            id="download-show-course-code"
            checked={preferences.display.code}
            onCheckedChange={(showCourseCode) =>
              setPreferences((current) =>
                setTimetableCourseCodeDisplay(current, showCourseCode),
              )
            }
          />
        </div>
        <div className="grid grid-cols-2 gap-4 pt-4">
          <Button onClick={handleDownloadCalendar} variant="outline">
            <Download className="w-4 h-4 mr-2" />
            {dict.dialogs.DownloadTimetableDialog.buttons.ICS}
          </Button>
          <DownloadTimetableComponent semester={semester} />
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default DownloadTimetableDialog;
