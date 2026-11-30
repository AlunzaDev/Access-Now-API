import type { VenueZoneType } from "../venue/venue-policy";

/**
 * Where tickets go. With localidades every ticket has one: a general zone counts its cupo, a
 * numbered zone always gives a seat (the one chosen, or the next free ones in order).
 */

/** What the request asks for: a localidad (zone) and, in a numbered one, a seat or a section. */
export type TicketPlacement = { zonaId?: string; asientoId?: string; seccionId?: string };

export type PlacementLocality = {
  zonaId: string;
  nombre: string;
  tipo: VenueZoneType;
  aVenta: boolean;
  capacidadEfectiva: number;
  /** Active tickets already in it. */
  boletos: number;
};

export type PlacementProblem = { status: 400 | 409; message: string };

/** What a ticket keeps of its place: ids and the names as they were when issued. */
export type TicketLocation = {
  zoneId: string;
  seatId: string | null;
  zonaNombre: string;
  seccionNombre: string;
  filaNombre: string;
  asientoNombre: string;
};

const tickets = (count: number) => `${count} boleto${count === 1 ? "" : "s"}`;

/**
 * Checks a request for `count` tickets against the event's localidades. `alreadyInZone` is 1 when
 * a ticket moves within its own zone (it does not take a second place there).
 */
export const placementProblem = (
  localities: PlacementLocality[],
  placement: TicketPlacement,
  count: number,
  alreadyInZone = 0,
): PlacementProblem | null => {
  if (localities.length === 0) {
    return placement.zonaId || placement.asientoId || placement.seccionId
      ? { status: 400, message: "El evento no tiene localidades: el boleto no lleva ubicación" }
      : null;
  }
  if (!placement.zonaId) return { status: 400, message: "Elige la localidad del boleto ('zonaId')" };
  const locality = localities.find((item) => item.zonaId === placement.zonaId);
  if (!locality) return { status: 400, message: "La zona no es localidad de este evento" };
  if (!locality.aVenta) return { status: 409, message: `${locality.nombre} no está a la venta` };
  if (locality.tipo === "GENERAL" && (placement.asientoId || placement.seccionId)) {
    return { status: 400, message: `${locality.nombre} es general: no lleva asiento` };
  }
  if (placement.asientoId && count > 1) return { status: 400, message: "Un asiento es para un solo boleto" };
  const free = Math.max(0, locality.capacidadEfectiva - (locality.boletos - alreadyInZone));
  if (count > free) return { status: 409, message: `${locality.nombre} permite ${tickets(free)} más` };
  return null;
};

/** "Preferente · Sección 101 · Fila C · Asiento 12", or "Pista" in a general zone; "" without place. */
export const locationText = (location: Pick<TicketLocation, "zonaNombre" | "seccionNombre" | "filaNombre" | "asientoNombre">) =>
  [
    location.zonaNombre,
    location.seccionNombre ? `Sección ${location.seccionNombre}` : "",
    location.filaNombre ? `Fila ${location.filaNombre}` : "",
    location.asientoNombre ? `Asiento ${location.asientoNombre}` : "",
  ].filter(Boolean).join(" · ");
