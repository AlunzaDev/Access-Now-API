import type { VenueZoneType } from "../../policies/venue/venue-policy";
import type { AuditFields } from "../shared/audit.entity";

/**
 * A project's venue. The overview carries counts, never every seat: a stadium has tens of
 * thousands. The seats of one section come in its map (`VenueSectionMap`).
 */

export type VenueDoor = AuditFields & {
  id: string;
  projectId: string;
  nombre: string;
  descripcion: string;
  orden: number;
  estado: boolean;
  zonaIds: string[];
  /** Terminals (lanes) of the door. */
  terminales: number;
};

export type VenueSectionSummary = AuditFields & {
  id: string;
  nombre: string;
  descripcion: string;
  estado: boolean;
  orden: number;
  filas: number;
  asientos: number;
  asientosDisponibles: number;
};

export type VenueZone = AuditFields & {
  id: string;
  projectId: string;
  nombre: string;
  descripcion: string;
  tipo: VenueZoneType;
  /** Short code for tickets and the scanner (PREF). */
  clave: string;
  /** #RRGGBB for the map and the ticket. */
  color: string;
  orden: number;
  /** GENERAL: its own capacity. NUMERADA: its available seats. */
  capacidad: number;
  estado: boolean;
  secciones: VenueSectionSummary[];
};

export type VenueSummary = {
  capacidad: number;
  zonas: number;
  secciones: number;
  filas: number;
  asientos: number;
  asientosBloqueados: number;
};

export type VenueLayout = { resumen: VenueSummary; zonas: VenueZone[]; puertas: VenueDoor[] };

/** A seat on the map: available (`estado`) or blocked, and whether tickets point to it. */
export type VenueMapSeat = { id: string; nombre: string; orden: number; estado: boolean; conBoletos: boolean };
export type VenueMapRow = { id: string; nombre: string; orden: number; estado: boolean; asientos: VenueMapSeat[] };

export type VenueSectionMap = {
  seccion: VenueSectionSummary;
  zona: { id: string; nombre: string };
  filas: VenueMapRow[];
};
