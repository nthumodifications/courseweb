export const buildSyllabusPdfUrl = (supabaseUrl: string, courseId: string) =>
  `${supabaseUrl}/storage/v1/object/public/syllabus/${encodeURIComponent(courseId)}.pdf`;
