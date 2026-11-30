import type { VenueZoneType } from "../../policies/venue/venue-policy";
import type { AuditFields } from "../shared/audit.entity";

/** A zone of the venue opened for an event (what the buyer picks). */
export type EventLocality = AuditFields & {
  zonaId: string;
  zona: { nombre: string; clave: string; color: string; tipo: VenueZoneType; estado: boolean };
  /** What the zone holds now: its cupo (GENERAL) or its available seats (NUMERADA). */
  capacidadZona: number;
  /** Its own limit; null = the whole zone. */
  capacidad: number | null;
  /** What it can hold: `capacidad` capped by `capacidadZona`. */
  capacidadEfectiva: number;
  aVenta: boolean;
  /** Active tickets (available, reserved or sold) in it. */
  boletos: number;
};

/** The localidades of an event and their totals. */
export type EventLocalities = {
  localidades: EventLocality[];
  capacidad: number | null;
  capacidadAVenta: number | null;
};
