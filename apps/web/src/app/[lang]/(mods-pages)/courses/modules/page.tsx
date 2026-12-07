import { ChevronRight } from "lucide-react";
import { Helmet } from "react-helmet-async";
import { Link, useParams } from "react-router-dom";
import useDictionary from "@/dictionaries/useDictionary";
import { ModuleTermAvailability } from "@/components/Courses/ModuleTermAvailability";
import type { ModuleSearchResult } from "@/lib/modules";
import { contentLanguage } from "@/helpers/contentLanguage";
import { useLocalizedZhData } from "@/hooks/useLocalizedZh";
import { decodeCourseText } from "@/lib/course-text";
import { toPrettySemester } from "@/helpers/semester";
import type { Language } from "@/types/settings";
import { useFillViewportHeight } from "@/hooks/useFillViewportHeight";
import ModuleSearchContainer, {
  type ModuleSearchHit,
} from "./ModuleSearchContainer";

const ModuleSearchResultRow = ({
  result,
  lang,
}: {
  result: ModuleSearchResult;
  lang: Language;
}) => {
  const dict = useDictionary();
  const localizeData = useLocalizedZhData();
  const contentLang = contentLanguage(lang);
  const title =
    contentLang === "en"
      ? decodeCourseText(result.nameEn || result.nameZh)
      : localizeData(decodeCourseText(result.nameZh));
  const instructors = result.instructors
    .map((instructor) =>
      contentLang === "en"
        ? decodeCourseText(instructor.nameEn || instructor.nameZh)
        : localizeData(decodeCourseText(instructor.nameZh)),
    )
    .join(contentLang === "en" ? ", " : "、");

  return (
    <Link
      to={`/${lang}/courses/module/${encodeURIComponent(result.key)}?title=${encodeURIComponent(result.nameZh)}`}
      className="group flex min-w-0 flex-col gap-1.5 py-3 outline-none hover:bg-muted/40 focus-visible:bg-muted/40"
    >
      <div className="flex min-w-0 items-start justify-between gap-4">
        <div className="flex min-w-0 flex-wrap items-baseline gap-2">
          <span className="min-w-0 whitespace-normal font-bold group-hover:underline">
            {title}
          </span>
          <span className="shrink-0 text-sm font-medium text-muted-foreground">
            {result.department} {result.course}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground whitespace-nowrap tabular-nums">
          <span>
            {dict.course.module.recent_offering}{" "}
            {toPrettySemester(result.latestSemester)}
          </span>
          <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
        </div>
      </div>

      <p className="text-sm text-muted-foreground">
        {result.credits.join(" / ")} {dict.course.module.credits_unit}・
        {result.semesters.length} {dict.course.module.semesters_count}
        {instructors ? `・${instructors}` : ""}
      </p>

      <ModuleTermAvailability semesters={result.semesters} size="sm" />
    </Link>
  );
};

const ModulesSearchPage = () => {
  const dict = useDictionary();
  const { lang: rawLang } = useParams<{ lang: string }>();
  const { ref, height } = useFillViewportHeight<HTMLDivElement>();
  const lang = rawLang === "en" || rawLang === "zh-cn" ? rawLang : "zh";

  return (
    <>
      <Helmet>
        <title>{`${dict.course.module.search_title} | NTHUMods`}</title>
      </Helmet>
      <div
        ref={ref}
        data-module-search-viewport
        className="min-w-0 md:min-h-0 md:overflow-hidden md:pb-4"
        style={height == null ? undefined : { height }}
      >
        <ModuleSearchContainer
          renderRow={(hit: ModuleSearchHit) => (
            <ModuleSearchResultRow result={hit} lang={lang} />
          )}
        />
      </div>
    </>
  );
};

export default ModulesSearchPage;
