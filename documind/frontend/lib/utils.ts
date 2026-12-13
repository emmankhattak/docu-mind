/** Turn a thrown API error (often FastAPI's {"detail": ...} body) into a readable sentence. */
export function describeError(err: unknown): string {
  const raw = (err instanceof Error ? err.message : String(err)).replace(/^Error:\s*/, "");
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed?.detail === "string") return parsed.detail;
    if (Array.isArray(parsed?.detail) && parsed.detail[0]?.msg) return String(parsed.detail[0].msg);
  } catch {
    // Not JSON: use the text as it is.
  }
  return raw || "Something went wrong";
}

/**
 * The model sometimes cites with full-width brackets (【3】, 【3, 4】, 【3†L1-L5】)
 * instead of [3]. Rewrite only those to the [n] markers the sources use, so the
 * citations become clickable. ASCII text such as a range "[0, 1]" is left alone.
 */
export function normalizeCitations(text: string): string {
  return text.replace(
    /[【［]\s*(\d+(?:\s*[,，、]\s*\d+)*)(?:\s*†[^】］]*)?\s*[】］]/g,
    (_match, numbers: string) => numbers.split(/\s*[,，、]\s*/).map(n => `[${n}]`).join(""),
  );
}

/** File-name-safe version of a title. */
export function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "conversation";
}
