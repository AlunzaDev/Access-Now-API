import type { CatalogValues, DoorValues, ZoneValues } from "../../dtos/venue/venue.dto";
import type { VenueDoor, VenueLayout, VenueSectionMap } from "../../entities/venue/venue.entity";
import type { VenueZoneType } from "../../policies/venue/venue-policy";

export type NewSeat = { nombre: string; orden: number; estado?: boolean };
export type NewRow = { nombre: string; orden: number; estado?: boolean; asientos: NewSeat[] };

export type ZoneRecord = { id: string; tipo: VenueZoneType; capacidad: number | null; secciones: number };
export type SectionRecord = { id: string; zoneId: string; zoneTipo: VenueZoneType };
export type RowRecord = { id: string; sectionId: string; seatNames: string[]; maxSeatOrder: number };

/** What still points to a venue element (a reason not to delete it). */
export type VenueElement = "zone" | "section" | "row" | "seat" | "door";

export interface VenueDatasource {
  /** Counts per zone and section, never every seat. */
  getLayout(projectId: string): Promise<VenueLayout>;
  /** Rows and seats of one section, in display order. */
  getSectionMap(projectId: string, sectionId: string): Promise<VenueSectionMap | null>;

  findDoor(projectId: string, id: string): Promise<VenueDoor | null>;
  createDoor(projectId: string, values: Required<Pick<DoorValues, "nombre" | "zonaIds">> & DoorValues): Promise<VenueDoor>;
  updateDoor(id: string, values: DoorValues): Promise<VenueDoor>;
  deleteDoor(id: string): Promise<void>;
  /** Ids of the project's zones among `ids`. */
  zonesInProject(projectId: string, ids: string[]): Promise<string[]>;

  findZone(projectId: string, id: string): Promise<ZoneRecord | null>;
  /** Keys of the project's zones (to suggest a new one and reject repeated ones). */
  zoneKeys(projectId: string): Promise<Array<{ id: string; clave: string }>>;
  createZone(projectId: string, values: ZoneValues & { nombre: string; tipo: VenueZoneType; clave: string; color: string }): Promise<void>;
  updateZone(id: string, values: ZoneValues): Promise<void>;
  deleteZone(id: string): Promise<void>;

  findSection(projectId: string, id: string): Promise<SectionRecord | null>;
  createSection(zoneId: string, values: CatalogValues & { nombre: string }): Promise<void>;
  updateSection(id: string, values: CatalogValues): Promise<void>;
  deleteSection(id: string): Promise<void>;
  /** Row names of a section and its highest order (to append after it). */
  sectionRows(sectionId: string): Promise<{ names: string[]; maxOrder: number }>;

  findRow(projectId: string, id: string): Promise<RowRecord | null>;
  /** Rows with their seats, all in one transaction (all or nothing). Returns seats created. */
  createRows(sectionId: string, rows: NewRow[]): Promise<number>;
  updateRow(id: string, values: CatalogValues): Promise<void>;
  deleteRow(id: string): Promise<void>;
  addSeats(rowId: string, seats: NewSeat[]): Promise<number>;

  findSeat(projectId: string, id: string): Promise<{ id: string; rowId: string } | null>;
  updateSeat(id: string, values: CatalogValues): Promise<void>;
  /** Ids of the project's seats among `ids`. */
  seatsInProject(projectId: string, ids: string[]): Promise<string[]>;
  setSeatsState(ids: string[], estado: boolean): Promise<number>;
  deleteSeats(ids: string[]): Promise<number>;

  /** Tickets pointing to the element or anything under it (a zone counts its seats' tickets). */
  ticketsOf(element: VenueElement, ids: string[]): Promise<number>;
  /** Seats among `ids` with tickets. */
  seatsWithTickets(ids: string[]): Promise<string[]>;
  /** Terminals of a door. */
  terminalsOfDoor(id: string): Promise<number>;
}
