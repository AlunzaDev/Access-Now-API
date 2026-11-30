import { isUuid } from "../../helpers/uuid";
import {
  isHexColor,
  isZoneKey,
  MAX_SEATS_PER_BATCH,
  MAX_SEATS_PER_ROW,
  ROW_NAMING,
  VENUE_ZONE_TYPES,
  type RowNaming,
  type VenueZoneType,
} from "../../policies/venue/venue-policy";

/** Bodies of the venue endpoints. Unknown fields → 400, as everywhere (docs/contrato-api.md). */

const extra = (body: Record<string, unknown>, allowed: string[]) => {
  const unknown = Object.keys(body).filter((key) => !allowed.includes(key));
  return unknown.length > 0 ? `Campos no permitidos: ${unknown.join(", ")}` : null;
};
const name = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim().slice(0, 80) : null);

export type CatalogValues = { nombre?: string; descripcion?: string; estado?: boolean };
export type ZoneValues = CatalogValues & {
  tipo?: VenueZoneType;
  capacidad?: number | null;
  clave?: string;
  color?: string;
  orden?: number;
};
export type DoorValues = CatalogValues & { zonaIds?: string[]; orden?: number };

const readOrder = (value: unknown): [string?, number?] =>
  Number.isInteger(value) && Number(value) >= 0 ? [undefined, Number(value)] : ["'orden' debe ser un entero mayor o igual a 0"];

const readCatalog = (body: Record<string, unknown>, partial: boolean, allowed: string[]): [string?, CatalogValues?] => {
  const unknown = extra(body, allowed);
  if (unknown) return [unknown];
  const values: CatalogValues = {};
  if (!partial || body.nombre !== undefined) {
    const nombre = name(body.nombre);
    if (!nombre) return ["'nombre' es requerido"];
    values.nombre = nombre;
  }
  if (body.descripcion !== undefined) {
    if (typeof body.descripcion !== "string") return ["'descripcion' debe ser texto"];
    values.descripcion = body.descripcion.trim().slice(0, 300);
  }
  if (body.estado !== undefined) {
    if (typeof body.estado !== "boolean") return ["'estado' debe ser boolean"];
    values.estado = body.estado;
  }
  if (partial && Object.keys(body).length === 0) return ["Envía al menos un campo para actualizar"];
  return [undefined, values];
};

/** Zone: name, description, state, kind (GENERAL / NUMERADA), capacity (GENERAL only), key, color and order. */
export const readZone = (body: Record<string, unknown>, partial: boolean): [string?, ZoneValues?] => {
  const [error, values] = readCatalog(body, partial, [
    "nombre", "descripcion", "estado", "tipo", "capacidad", "clave", "color", "orden",
  ]);
  if (error) return [error];
  const zone: ZoneValues = { ...values };
  if (body.tipo !== undefined) {
    if (!VENUE_ZONE_TYPES.includes(body.tipo as VenueZoneType)) return ["'tipo' debe ser GENERAL o NUMERADA"];
    zone.tipo = body.tipo as VenueZoneType;
  }
  if (body.capacidad !== undefined) {
    if (body.capacidad !== null && (!Number.isInteger(body.capacidad) || Number(body.capacidad) < 1)) {
      return ["'capacidad' debe ser un entero mayor a 0"];
    }
    zone.capacidad = body.capacidad as number | null;
  }
  if (body.clave !== undefined) {
    const clave = typeof body.clave === "string" ? body.clave.trim().toUpperCase() : "";
    if (!isZoneKey(clave)) return ["'clave' debe tener de 1 a 10 letras, números o guiones"];
    zone.clave = clave;
  }
  if (body.color !== undefined) {
    const color = typeof body.color === "string" ? body.color.trim().toUpperCase() : "";
    if (!isHexColor(color)) return ["'color' debe ser hexadecimal (#RRGGBB)"];
    zone.color = color;
  }
  if (body.orden !== undefined) {
    const [orderError, orden] = readOrder(body.orden);
    if (orderError) return [orderError];
    zone.orden = orden;
  }
  return [undefined, zone];
};

export const readSection = (body: Record<string, unknown>, partial: boolean) =>
  readCatalog(body, partial, ["nombre", "descripcion", "estado"]);

export const readRowOrSeat = (body: Record<string, unknown>, partial: boolean) =>
  readCatalog(body, partial, ["nombre", "estado"]);

export type NewRowValues = CatalogValues & { nombre: string; asientos: number; numerarDesde: number };

/** POST .../secciones/:id/filas: one row, optionally with its seats (1, 2, 3… from `numerarDesde`). */
export const readNewRow = (body: Record<string, unknown>): [string?, NewRowValues?] => {
  const [error, values] = readCatalog(body, false, ["nombre", "estado", "asientos", "numerarDesde"]);
  if (error) return [error];
  const asientos = body.asientos === undefined ? 0 : body.asientos;
  if (!Number.isInteger(asientos) || Number(asientos) < 0 || Number(asientos) > MAX_SEATS_PER_ROW) {
    return [`'asientos' debe ser un entero entre 0 y ${MAX_SEATS_PER_ROW}`];
  }
  const numerarDesde = body.numerarDesde === undefined ? 1 : body.numerarDesde;
  if (!Number.isInteger(numerarDesde) || Number(numerarDesde) < 1) return ["'numerarDesde' debe ser un entero mayor a 0"];
  return [undefined, { ...values, nombre: values!.nombre!, asientos: Number(asientos), numerarDesde: Number(numerarDesde) }];
};

export const readDoor = (body: Record<string, unknown>, partial: boolean): [string?, DoorValues?] => {
  const [error, values] = readCatalog(body, partial, ["nombre", "descripcion", "estado", "zonaIds", "orden"]);
  if (error) return [error];
  const door: DoorValues = { ...values };
  if (body.zonaIds !== undefined) {
    if (!Array.isArray(body.zonaIds) || !body.zonaIds.every(isUuid)) return ["'zonaIds' debe ser una lista de ids de zonas"];
    door.zonaIds = [...new Set(body.zonaIds as string[])];
  } else if (!partial) door.zonaIds = [];
  if (body.orden !== undefined) {
    const [orderError, orden] = readOrder(body.orden);
    if (orderError) return [orderError];
    door.orden = orden;
  }
  return [undefined, door];
};

export type GenerateRowsValues = {
  filas: number;
  nomenclatura: RowNaming;
  inicio: string;
  prefijo: string;
  asientosPorFila: number;
  numerarDesde: number;
};

/** POST .../secciones/:id/filas/generar: N rows (letters or numbers) with M seats each. */
export const readGenerateRows = (body: Record<string, unknown>): [string?, GenerateRowsValues?] => {
  const unknown = extra(body, ["filas", "nomenclatura", "inicio", "prefijo", "asientosPorFila", "numerarDesde"]);
  if (unknown) return [unknown];
  if (!ROW_NAMING.includes(body.nomenclatura as RowNaming)) return ["'nomenclatura' debe ser LETRAS o NUMEROS"];
  const numerarDesde = body.numerarDesde === undefined ? 1 : body.numerarDesde;
  if (!Number.isInteger(numerarDesde) || Number(numerarDesde) < 1) return ["'numerarDesde' debe ser un entero mayor a 0"];
  if (body.prefijo !== undefined && typeof body.prefijo !== "string") return ["'prefijo' debe ser texto"];
  return [
    undefined,
    {
      filas: Number(body.filas),
      nomenclatura: body.nomenclatura as RowNaming,
      inicio: typeof body.inicio === "string" || typeof body.inicio === "number" ? String(body.inicio) : (body.nomenclatura === "LETRAS" ? "A" : "1"),
      prefijo: typeof body.prefijo === "string" ? body.prefijo.slice(0, 20) : "",
      asientosPorFila: Number(body.asientosPorFila ?? 0),
      numerarDesde: Number(numerarDesde),
    },
  ];
};

/** POST .../filas/:id/asientos/agregar: N more seats, continuing the row's numbering. */
export const readAddSeats = (body: Record<string, unknown>): [string?, { cantidad: number; desde?: number }?] => {
  const unknown = extra(body, ["cantidad", "desde"]);
  if (unknown) return [unknown];
  if (!Number.isInteger(body.cantidad) || Number(body.cantidad) < 1 || Number(body.cantidad) > MAX_SEATS_PER_ROW) {
    return [`'cantidad' debe ser un entero entre 1 y ${MAX_SEATS_PER_ROW}`];
  }
  if (body.desde !== undefined && (!Number.isInteger(body.desde) || Number(body.desde) < 1)) {
    return ["'desde' debe ser un entero mayor a 0"];
  }
  return [undefined, { cantidad: Number(body.cantidad), ...(body.desde !== undefined ? { desde: Number(body.desde) } : {}) }];
};

/** Several seats at once: block or unblock (`estado`) or delete. */
export const readSeatBatch = (body: Record<string, unknown>, withState: boolean): [string?, { ids: string[]; estado?: boolean }?] => {
  const unknown = extra(body, withState ? ["ids", "estado"] : ["ids"]);
  if (unknown) return [unknown];
  if (!Array.isArray(body.ids) || body.ids.length === 0 || !body.ids.every(isUuid)) {
    return ["'ids' debe ser una lista de ids de asientos"];
  }
  if (body.ids.length > MAX_SEATS_PER_BATCH) return [`Máximo ${MAX_SEATS_PER_BATCH} asientos por operación`];
  if (withState && typeof body.estado !== "boolean") return ["'estado' debe ser boolean (true: disponible, false: bloqueado)"];
  return [undefined, { ids: [...new Set(body.ids as string[])], ...(withState ? { estado: body.estado as boolean } : {}) }];
};
