import { isUuid } from "../../helpers/uuid";
import { MAX_LOCALITIES_PER_EVENT, type WantedLocality } from "../../policies/event/event-locality-policy";

const ITEM_FIELDS = ["zonaId", "capacidad", "aVenta"];

/**
 * PUT /eventos/:id/localidades: `{ localidades: [{ zonaId, capacidad?, aVenta? }] }`, the whole
 * set (an empty list closes every localidad). capacidad null or missing = the whole zone.
 */
export const readLocalities = (body: Record<string, unknown>): [string?, WantedLocality[]?] => {
  const extra = Object.keys(body).filter((key) => key !== "localidades");
  if (extra.length > 0) return [`Campos no permitidos: ${extra.join(", ")}`];
  if (!Array.isArray(body.localidades)) return ["'localidades' debe ser una lista"];
  if (body.localidades.length > MAX_LOCALITIES_PER_EVENT) return [`Máximo ${MAX_LOCALITIES_PER_EVENT} localidades por evento`];

  const values: WantedLocality[] = [];
  for (const [index, raw] of body.localidades.entries()) {
    const item = (raw ?? {}) as Record<string, unknown>;
    const position = `localidades[${index}]`;
    if (typeof raw !== "object" || Array.isArray(raw)) return [`${position} debe ser un objeto`];
    const unknown = Object.keys(item).filter((key) => !ITEM_FIELDS.includes(key));
    if (unknown.length > 0) return [`Campos no permitidos en ${position}: ${unknown.join(", ")}`];
    if (!isUuid(item.zonaId)) return [`${position}.zonaId debe ser el id de una zona`];
    const capacidad = item.capacidad ?? null;
    if (capacidad !== null && (!Number.isInteger(capacidad) || Number(capacidad) < 1)) {
      return [`${position}.capacidad debe ser un entero mayor a 0, o null para toda la zona`];
    }
    if (item.aVenta !== undefined && typeof item.aVenta !== "boolean") return [`${position}.aVenta debe ser boolean`];
    if (values.some((value) => value.zonaId === item.zonaId)) return [`La zona ${String(item.zonaId)} viene repetida`];
    values.push({ zonaId: String(item.zonaId), capacidad: capacidad as number | null, aVenta: item.aVenta !== false });
  }
  return [undefined, values];
};
