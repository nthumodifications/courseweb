/** A tiny course catalogue and enough of the search API to browse it. */
type Course = Record<string, unknown> & { raw_id: string; semester: string };

const NAMES = ["資料結構", "作業系統", "演算法", "線性代數", "離散數學"];
const CLASSES = ["資工系115BA", "資工系114BA", "電機系115BA", "資工系115M"];

const semesterCourses = (semester: string): Course[] =>
  NAMES.map((name, index) => {
    const course = String(1000 + index);
    return {
      raw_id: `${semester}CS  ${course}00`,
      objectID: `${semester}CS  ${course}00`,
      semester,
      department: index === 3 ? "MATH" : "CS",
      course,
      class: "0",
      name_zh: name,
      name_en: `Course ${index}`,
      credits: 3,
      capacity: 50,
      reserve: 0,
      language: index % 2 ? "英" : "中",
      ge_target: "",
      ge_type: "",
      note: "",
      closed_mark: "",
      prerequisites: "",
      restrictions: "",
      no_extra_selection: false,
      cross_discipline: [],
      teacher_zh: ["王小明"],
      teacher_en: ["WANG, XIAO-MING"],
      first_specialization: [],
      second_specialization: [],
      times: ["M1M2"],
      separate_times: ["M1", "M2"],
      compulsory_for: [],
      elective_for: [],
      for_class: [CLASSES[index % CLASSES.length]],
      tags: [],
      venues: ["台達館105"],
      enrolled: 8,
      courseLevel: "1000",
      audience: [],
      brief: "",
      keywords: [],
    };
  });

export const COURSES = ["11420", "11510", "11520"].flatMap(semesterCourses);

const values = (course: Course, facet: string) => {
  const value = course[facet];
  return (Array.isArray(value) ? value : [value])
    .filter((item) => item !== undefined && item !== null)
    .map(String);
};

const matches = (course: Course, filter: string) => {
  const at = filter.indexOf(":");
  return values(course, filter.slice(0, at)).includes(filter.slice(at + 1));
};

export const searchFallback = (params: URLSearchParams) => {
  const filters = JSON.parse(params.get("facetFilters") ?? "[]") as (
    | string
    | string[]
  )[];
  const query = params.get("q") ?? "";
  const hits = COURSES.filter(
    (course) =>
      filters.every((group) =>
        [group].flat().some((filter) => matches(course, filter)),
      ) && String(course.name_zh).includes(query),
  );
  // A single facet arrives as a bare name, several as a JSON array.
  const requested = params.get("facets") ?? "";
  const facetNames = requested.startsWith("[")
    ? (JSON.parse(requested) as string[])
    : [requested].filter(Boolean);
  const facets: Record<string, Record<string, number>> = {};
  for (const facet of facetNames) {
    const counts: Record<string, number> = {};
    for (const course of hits)
      for (const value of values(course, facet))
        counts[value] = (counts[value] ?? 0) + 1;
    facets[facet] = counts;
  }
  return {
    success: true,
    data: {
      hits,
      nbHits: hits.length,
      page: 0,
      nbPages: 1,
      hitsPerPage: 20,
      processingTimeMS: 1,
      exhaustiveNbHits: true,
      query,
      params: "",
      facets,
    },
  };
};
