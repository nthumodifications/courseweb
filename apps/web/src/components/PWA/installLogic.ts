export function installVariant({
  standalone,
  native,
  userAgent,
  touchPoints,
  hasPrompt,
}: {
  standalone: boolean;
  native: boolean;
  userAgent: string;
  touchPoints: number;
  hasPrompt: boolean;
}) {
  if (standalone || native) return null;
  if (
    /iPhone|iPad|iPod/.test(userAgent) ||
    (/Macintosh/.test(userAgent) && touchPoints > 1)
  ) {
    return /Version\/.*Safari\//.test(userAgent) &&
      !/CriOS|FxiOS|EdgiOS|OPiOS|Line\/|Instagram|FBAN|FBAV/i.test(userAgent)
      ? "safari"
      : "browser";
  }
  return hasPrompt ? "prompt" : null;
}

export function shouldShowHint({
  variant,
  returning,
  seen,
  blocked,
}: {
  variant: ReturnType<typeof installVariant>;
  returning: boolean;
  seen: boolean;
  blocked: boolean;
}) {
  return Boolean(variant && returning && !seen && !blocked);
}
