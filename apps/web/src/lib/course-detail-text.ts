export const hasPriorityRestriction = (restrictions: string) =>
  /優先|优先/.test(restrictions);

export const getOpenEnrollmentRestriction = (restrictions: string) =>
  restrictions.match(
    /第\s*[0-9０-９一二三四五六七八九十]+\s*次[選选][課课]起[開开]放全校/,
  )?.[0];

export const hasCourseWeekTag = (tags: readonly string[], weeks: 16 | 18) =>
  tags.some((tag) => tag === `${weeks}周` || tag === `${weeks}週`);

export const hasNoExtraSelectionTag = (tags: readonly string[]) =>
  tags.some((tag) => /不可加[簽签]/.test(tag));
