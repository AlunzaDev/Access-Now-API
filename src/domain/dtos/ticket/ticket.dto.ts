import { isValidEmail } from "../../policies/shared/email-format";
import { TICKET_SALE_STATUSES, type TicketSaleStatus } from "../../policies/ticket/ticket-policy";
import type { TicketPlacement } from "../../policies/ticket/ticket-placement-policy";
import { isUuid } from "../../helpers/uuid";

export type TicketValues = {
  titularNombre: string;
  titularCorreo: string;
  titularTelefono: string;
  estadoVenta: TicketSaleStatus;
};

const fields = ["eventoId", "titularNombre", "titularCorreo", "titularTelefono", "estadoVenta"];
const PLACEMENT_FIELDS = ["zonaId", "asientoId", "seccionId"] as const;

/** zonaId / asientoId / seccionId of a body, each an id when present. */
const readPlacement = (body: Record<string, unknown>, allowed: ReadonlyArray<keyof TicketPlacement>): [string?, TicketPlacement?] => {
  const placement: TicketPlacement = {};
  for (const key of allowed) {
    if (body[key] === undefined || body[key] === null || body[key] === "") continue;
    if (!isUuid(body[key])) return [`'${key}' debe ser un id`];
    placement[key] = String(body[key]);
  }
  return [undefined, placement];
};
const writableStatuses: TicketSaleStatus[] = ["DISPONIBLE", "RESERVADO", "VENDIDO"];
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";

const parse = (body: Record<string, unknown>, extra: readonly string[] = []): [string?, Partial<TicketValues>?] => {
  const unknown = Object.keys(body).filter((key) => !fields.includes(key) && !extra.includes(key));
  if (unknown.length) return [`Campos no permitidos: ${unknown.join(", ")}`];
  if (body.titularCorreo !== undefined && text(body.titularCorreo) && !isValidEmail(text(body.titularCorreo))) {
    return ["'titularCorreo' no tiene un formato válido"];
  }
  if (body.estadoVenta !== undefined &&
      (!TICKET_SALE_STATUSES.includes(body.estadoVenta as TicketSaleStatus) ||
       !writableStatuses.includes(body.estadoVenta as TicketSaleStatus))) {
    return ["'estadoVenta' no es válido"];
  }
  const values: Partial<TicketValues> = {};
  if (body.titularNombre !== undefined) values.titularNombre = text(body.titularNombre);
  if (body.titularCorreo !== undefined) values.titularCorreo = text(body.titularCorreo).toLowerCase();
  if (body.titularTelefono !== undefined) values.titularTelefono = text(body.titularTelefono);
  if (body.estadoVenta !== undefined) values.estadoVenta = body.estadoVenta as TicketSaleStatus;
  return [undefined, values];
};

export class CreateTicketDto {
  private constructor(
    public readonly eventId: string,
    public readonly values: TicketValues,
    public readonly placement: TicketPlacement,
  ) {}

  static create(body: Record<string, unknown>): [string?, CreateTicketDto?] {
    const [error, parsed] = parse(body, PLACEMENT_FIELDS);
    if (error) return [error];
    const [placementError, placement] = readPlacement(body, PLACEMENT_FIELDS);
    if (placementError) return [placementError];
    if (typeof body.eventoId !== "string" || !body.eventoId) return ["'eventoId' es requerido"];
    const hasHolder = Boolean(parsed?.titularNombre || parsed?.titularCorreo || parsed?.titularTelefono);
    return [undefined, new CreateTicketDto(body.eventoId, {
      titularNombre: "",
      titularCorreo: "",
      titularTelefono: "",
      estadoVenta: hasHolder ? "VENDIDO" : "DISPONIBLE",
      ...parsed,
    }, placement!)];
  }
}

export class UpdateTicketDto {
  private constructor(public readonly values: Partial<TicketValues>) {}

  static create(body: Record<string, unknown>): [string?, UpdateTicketDto?] {
    if (!Object.keys(body).length) return ["Envía al menos un campo para actualizar"];
    if (body.eventoId !== undefined) return ["Campos no permitidos: eventoId"];
    const [error, values] = parse(body);
    return error ? [error] : [undefined, new UpdateTicketDto(values ?? {})];
  }
}

export class CreateTicketBatchDto {
  private constructor(
    public readonly eventId: string,
    public readonly cantidad: number,
    public readonly placement: TicketPlacement,
  ) {}

  static create(body: Record<string, unknown>): [string?, CreateTicketBatchDto?] {
    const unknown = Object.keys(body).filter((key) => !["eventoId", "cantidad", "zonaId", "seccionId"].includes(key));
    if (unknown.length) return [`Campos no permitidos: ${unknown.join(", ")}`];
    if (!Number.isInteger(body.cantidad) || Number(body.cantidad) < 1 || Number(body.cantidad) > 1000) {
      return ["'cantidad' debe ser un entero entre 1 y 1000"];
    }
    if (typeof body.eventoId !== "string" || !body.eventoId) return ["'eventoId' es requerido"];
    const [placementError, placement] = readPlacement(body, ["zonaId", "seccionId"]);
    if (placementError) return [placementError];
    return [undefined, new CreateTicketBatchDto(body.eventoId, Number(body.cantidad), placement!)];
  }
}

/** PATCH /boletos/:id/ubicacion: move a ticket to another localidad or seat of its event. */
export class MoveTicketDto {
  private constructor(public readonly placement: TicketPlacement) {}

  static create(body: Record<string, unknown>): [string?, MoveTicketDto?] {
    const unknown = Object.keys(body).filter((key) => !(PLACEMENT_FIELDS as readonly string[]).includes(key));
    if (unknown.length) return [`Campos no permitidos: ${unknown.join(", ")}`];
    const [error, placement] = readPlacement(body, PLACEMENT_FIELDS);
    if (error) return [error];
    if (!placement!.zonaId) return ["'zonaId' es requerido"];
    return [undefined, new MoveTicketDto(placement!)];
  }
}
