/**
 * Strict readers for untrusted log JSON: a missing or null field takes its
 * default, and a field of the wrong type rejects the whole line. Plain property
 * access would instead let a string token count be concatenated into a total the
 * server can never lower.
 */
export type JsonObject = Record<string, unknown>;

export class Malformed extends Error {}

export function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The object, or null when it is missing or null. */
export function optionalObject(value: unknown): JsonObject | null {
  if (value === undefined || value === null) return null;
  if (!isObject(value)) throw new Malformed("expected an object");
  return value;
}

/** The string, or "" when it is missing or null. */
export function text(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new Malformed("expected a string");
  return value;
}

/** The number cut to an integer, or null when it is missing or null. */
export function optionalCount(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Malformed("expected a number");
  }
  // `+ 0` turns -0 into 0.
  return Math.trunc(value) + 0;
}

/** The number cut to an integer, or 0 when it is missing or null. */
export function count(value: unknown): number {
  return optionalCount(value) ?? 0;
}

/** Runs `read` on a JSON object, or returns null when it is invalid or malformed. */
export function decode<T>(
  raw: string,
  read: (value: JsonObject) => T | null,
): T | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObject(value)) return null;
  try {
    return read(value);
  } catch (error) {
    if (error instanceof Malformed) return null;
    throw error;
  }
}

const RFC3339 =
  /^(\d{4}-\d\d-)(\d\d)[Tt ]([01]\d|2[0-3])(:\d\d:)(\d\d)(\.\d+)?([Zz]|[+\-\u2212]\d\d:\d\d)$/;

/**
 * Unix milliseconds of an RFC 3339 timestamp, or null. `Date.parse` alone
 * is too loose: it reads zoneless times as local, 24:00 as the next day and 30
 * February as 2 March. It is also too strict: it rejects leap seconds, read here
 * as the second before. The exact rules matter because a changed date would store
 * the same usage a second time.
 */
export function parseTimestamp(value: string): number | null {
  const match = RFC3339.exec(value);
  if (!match) return null;
  const [, yearMonth, day, hour, minute, second, fraction = "", zone = ""] =
    match;
  const midnight = new Date(`${yearMonth}${day}T00:00:00Z`);
  if (midnight.getUTCDate() !== Number(day)) return null;
  const ts = Date.parse(
    `${yearMonth}${day}T${hour}${minute}${second === "60" ? "59" : second}${fraction}` +
      zone.toUpperCase().replace("\u2212", "-"),
  );
  return Number.isNaN(ts) ? null : ts;
}

export function normaliseEffort(value: string): string | null {
  return value.trim().toLowerCase() || null;
}
