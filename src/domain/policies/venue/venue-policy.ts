/**
 * Rules of a project's venue: zone kinds, how rows and seats are named when generated in bulk,
 * and the limits of one operation.
 */

export const VENUE_ZONE_TYPES = ["GENERAL", "NUMERADA"] as const;
export type VenueZoneType = (typeof VENUE_ZONE_TYPES)[number];

export const ROW_NAMING = ["LETRAS", "NUMEROS"] as const;
export type RowNaming = (typeof ROW_NAMING)[number];

export const MAX_ROWS_PER_GENERATION = 200;
export const MAX_SEATS_PER_ROW = 500;
export const MAX_SEATS_PER_OPERATION = 20_000;
export const MAX_SEATS_PER_BATCH = 5_000;

export const ZONE_KEY_MAX = 10;
/** Colors given to new zones in turn when none is chosen. */
export const ZONE_COLORS = ["#2563EB", "#16A34A", "#DC2626", "#9333EA", "#EA580C", "#0891B2", "#CA8A04", "#DB2777"] as const;

/** A zone key: 1 to 10 uppercase letters, digits or dashes (PREF, GRAL, VIP-1). */
export const isZoneKey = (value: string) => new RegExp(`^[A-Z0-9-]{1,${ZONE_KEY_MAX}}$`).test(value);
export const isHexColor = (value: string) => /^#[0-9A-F]{6}$/.test(value);

/**
 * Key suggested from a zone name when none is given: its letters and digits without accents, up to
 * six ("Preferente A" → PREFER), made unique with a number (PREFER2).
 */
export const suggestZoneKey = (nombre: string, taken: string[]): string => {
  const base =
    nombre.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) || "ZONA";
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${base.slice(0, ZONE_KEY_MAX - String(suffix).length)}${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
};

/** Color of the n-th zone of a project (0-based), cycling through ZONE_COLORS. */
export const zoneColor = (index: number): string => ZONE_COLORS[index % ZONE_COLORS.length];

/** A GENERAL zone needs a capacity and holds no sections; a NUMERADA one counts its seats. */
export const validateZoneKind = (
  tipo: VenueZoneType,
  capacidad: number | null,
  sectionCount: number,
): string | null => {
  if (tipo === "GENERAL") {
    if (capacidad === null || !Number.isInteger(capacidad) || capacidad < 1) {
      return "Una zona general necesita su capacidad (entero mayor a 0)";
    }
    if (sectionCount > 0) return "La zona tiene secciones: bórralas antes de hacerla general";
  }
  return null;
};

/** The capacity of a zone: its own for GENERAL, its available seats for NUMERADA. */
export const zoneCapacity = (zone: { tipo: VenueZoneType; capacidad: number | null; asientosDisponibles: number }) =>
  zone.tipo === "GENERAL" ? (zone.capacidad ?? 0) : zone.asientosDisponibles;

/** "A" → 1, "Z" → 26, "AA" → 27 (spreadsheet columns). null when it is not letters. */
export const lettersToNumber = (letters: string): number | null => {
  if (!/^[A-Z]+$/.test(letters)) return null;
  return [...letters].reduce((total, letter) => total * 26 + (letter.charCodeAt(0) - 64), 0);
};

/** 1 → "A", 26 → "Z", 27 → "AA". */
export const numberToLetters = (value: number): string => {
  let rest = value;
  let letters = "";
  while (rest > 0) {
    const index = (rest - 1) % 26;
    letters = String.fromCharCode(65 + index) + letters;
    rest = Math.floor((rest - 1) / 26);
  }
  return letters;
};

/**
 * Names of `count` rows starting at `start` ("A" → A, B, C…; "1" → 1, 2, 3…), with an optional
 * prefix ("Fila "). Error text when the start does not match the naming.
 */
export const rowNames = (
  naming: RowNaming,
  start: string,
  count: number,
  prefix = "",
): string[] | { error: string } => {
  const first = naming === "LETRAS" ? lettersToNumber(start.trim().toUpperCase()) : Number(start);
  if (first === null || !Number.isInteger(first) || first < 1) {
    return { error: naming === "LETRAS" ? "'inicio' debe ser una o más letras (A, B… AA)" : "'inicio' debe ser un número entero mayor a 0" };
  }
  return Array.from({ length: count }, (_, index) => {
    const value = first + index;
    return `${prefix}${naming === "LETRAS" ? numberToLetters(value) : String(value)}`;
  });
};

/** Seat names from `from`, consecutive: 1, 2, 3… */
export const seatNames = (from: number, count: number): string[] =>
  Array.from({ length: count }, (_, index) => String(from + index));

/** The number after the highest numeric seat of a row (1 when it has none). */
export const nextSeatNumber = (names: string[]): number =>
  names.reduce((highest, name) => (/^\d+$/.test(name) ? Math.max(highest, Number(name)) : highest), 0) + 1;

/** Checks a bulk generation before touching the database. */
export const validateGeneration = (rows: number, seatsPerRow: number): string | null => {
  if (!Number.isInteger(rows) || rows < 1 || rows > MAX_ROWS_PER_GENERATION) {
    return `'filas' debe ser un entero entre 1 y ${MAX_ROWS_PER_GENERATION}`;
  }
  if (!Number.isInteger(seatsPerRow) || seatsPerRow < 0 || seatsPerRow > MAX_SEATS_PER_ROW) {
    return `'asientosPorFila' debe ser un entero entre 0 y ${MAX_SEATS_PER_ROW}`;
  }
  if (rows * seatsPerRow > MAX_SEATS_PER_OPERATION) {
    return `Una operación crea máximo ${MAX_SEATS_PER_OPERATION.toLocaleString("es-MX")} asientos`;
  }
  return null;
};

/** Names already taken among the ones to create (a generation never overwrites). */
export const duplicatedNames = (existing: string[], wanted: string[]): string[] => {
  const taken = new Set(existing.map((name) => name.toLowerCase()));
  return wanted.filter((name) => taken.has(name.toLowerCase()));
};
