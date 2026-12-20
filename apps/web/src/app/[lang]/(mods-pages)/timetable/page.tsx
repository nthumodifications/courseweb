import Timetable from "@/components/Timetable/Timetable";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import { useLocalStorage } from "usehooks-ts";
import SemesterSwitcher from "@/components/Timetable/SemesterSwitcher";
import { createTimetableFromCoursesAndCustomItems } from "@/helpers/timetable";
import { MinimalCourse } from "@/types/courses";
import { renderTimetableSlot } from "@/helpers/timetable_course";
import TimetableSidebar from "@/components/Timetable/TimetableSidebar";
import { useSwipeable } from "react-swipeable";
import { useSemesters } from "@/hooks/useSemesters";
import { useHeaderPortal } from "@/components/Portal/HeaderPortal";
import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { serializeJsonLd } from "@/lib/seo";
import { useSettings } from "@/hooks/contexts/settings";
import { trackEvent } from "@/lib/analytics";
import { filterHiddenCourses } from "@/helpers/timetableVisibility";
import useDictionary from "@/dictionaries/useDictionary";
import { intlLocale } from "@/helpers/contentLanguage";
import CourseChangeNotice from "./CourseChangeNotice";

const TimetablePage = () => {
  const semesterInfo = useSemesters();
  const {
    getSemesterCourses,
    getSemesterCustomItems,
    semester,
    setSemester,
    colorMap,
    preferences,
  } = useUserTimetable();
  const [searchParams, setSearchParams] = useSearchParams();
  const [vertical, setVertical] = useLocalStorage("timetable_vertical", true);
  const { language } = useSettings();
  const dict = useDictionary();
  const { setPortalContent, clearPortalContent } = useHeaderPortal();
  const previousSemesterRef = useRef(semester);
  const previousVerticalRef = useRef(vertical);
  const semesterCourses = getSemesterCourses(semester);

  useEffect(() => {
    const requestedSemester = searchParams.get("semester");
    if (!requestedSemester) return;
    if (semesterInfo.some((item) => item.id === requestedSemester)) {
      setSemester(requestedSemester);
    }
    const nextSearchParams = new URLSearchParams(searchParams);
    nextSearchParams.delete("semester");
    setSearchParams(nextSearchParams, { replace: true });
  }, [searchParams, semesterInfo, setSearchParams, setSemester]);

  const timetableData = createTimetableFromCoursesAndCustomItems(
    filterHiddenCourses(
      semesterCourses,
      preferences.hiddenCourses,
    ) as MinimalCourse[],
    getSemesterCustomItems(semester),
    colorMap,
    preferences.taSlots,
  );

  // Track semester switches
  useEffect(() => {
    if (previousSemesterRef.current !== semester) {
      trackEvent("timetable_semester_change", {
        from_semester: previousSemesterRef.current,
        to_semester: semester,
        surface: "timetable",
      });
      previousSemesterRef.current = semester;
    }
  }, [semester]);

  // Track view orientation changes (skip initial mount)
  useEffect(() => {
    if (previousVerticalRef.current !== vertical) {
      previousVerticalRef.current = vertical;
      trackEvent("timetable_view_change", {
        view_type: vertical ? "vertical" : "horizontal",
      });
    }
  }, [vertical]);

  // Set the SemesterSwitcher in the header portal
  useEffect(() => {
    setPortalContent(
      <div className="flex justify-center w-full">
        <SemesterSwitcher semester={semester} setSemester={setSemester} />
      </div>,
    );

    // Clean up when component unmounts
    return () => {
      clearPortalContent();
    };
  }, [semester, setSemester]);

  const handlers = useSwipeable({
    onSwipedLeft: (eventData) => {
      const currentSemesterIndex = semesterInfo.findIndex(
        (semObj) => semObj.id === semester,
      );
      if (currentSemesterIndex < semesterInfo.length - 1) {
        setSemester(semesterInfo[currentSemesterIndex + 1].id);
      }
    },
    onSwipedRight: (eventData) => {
      const currentSemesterIndex = semesterInfo.findIndex(
        (semObj) => semObj.id === semester,
      );
      if (currentSemesterIndex > 0) {
        setSemester(semesterInfo[currentSemesterIndex - 1].id);
      }
    },
  });

  const timetableJsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: dict.timetable.seo.application_name,
      url: `https://nthumods.com/${language}/timetable`,
      applicationCategory: "EducationalApplication",
      operatingSystem: "Web Browser",
      offers: { "@type": "Offer", price: "0", priceCurrency: "TWD" },
    },
    {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: dict.timetable.seo.page_title,
      description: dict.timetable.seo.page_description,
      url: `https://nthumods.com/${language}/timetable`,
      inLanguage: intlLocale(language),
      isPartOf: { "@type": "WebSite", url: "https://nthumods.com" },
    },
  ];

  return (
    <>
      <Helmet>
        <script type="application/ld+json">
          {serializeJsonLd(timetableJsonLd)}
        </script>
      </Helmet>
      <div className="flex flex-col w-full h-full">
        <div
          className={`grid grid-cols-1 md:grid-rows-1 ${!vertical ? "" : "md:grid-cols-[3fr_2fr]"} px-1 py-4 md:p-4 gap-4 md:gap-2`}
        >
          <div className="flex h-full w-full flex-col gap-4" {...handlers}>
            <CourseChangeNotice courses={semesterCourses} semester={semester} />
            <Timetable
              timetableData={timetableData}
              vertical={vertical}
              renderTimetableSlot={renderTimetableSlot}
            />
          </div>
          <TimetableSidebar vertical={vertical} setVertical={setVertical} />
        </div>
      </div>
    </>
  );
};

export default TimetablePage;
