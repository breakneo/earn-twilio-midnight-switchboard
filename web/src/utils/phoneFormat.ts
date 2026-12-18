/**
 * Formats an E.164 phone number for human-readable Station 9 display.
 * NANP numbers (+1XXXXXXXXXX) format as `+1 (XXX) XXX-XXXX`.
 * Non-NANP numbers are returned trimmed as-is.
 */
export function formatDirectDialNumber(raw: string | null | undefined): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  const digitsOnly = trimmed.replace(/\D/g, "");
  if (digitsOnly.length === 11 && digitsOnly.startsWith("1")) {
    const area = digitsOnly.slice(1, 4);
    const prefix = digitsOnly.slice(4, 7);
    const line = digitsOnly.slice(7, 11);
    return `+1 (${area}) ${prefix}-${line}`;
  }
  return trimmed;
}

/**
 * Produces a valid RFC 3966 `tel:` URI (e.g. `tel:+12293215933`) from an
 * E.164 or formatted phone string.
 */
export function toTelHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;
  const prefix = trimmed.startsWith("+") || digits.length >= 11 ? "+" : "";
  return `tel:${prefix}${digits}`;
}
