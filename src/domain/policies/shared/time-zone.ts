/** The time zone of a new project when none is given. */
export const DEFAULT_TIME_ZONE = "America/Mexico_City";

/** An IANA time zone the runtime knows (America/Tijuana, America/Cancun…). */
export const isValidTimeZone = (value: unknown): value is string => {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    new Intl.DateTimeFormat("es-MX", { timeZone: value.trim() });
    return true;
  } catch {
    return false;
  }
};
