import type { NewRow, VenueElement } from "../../../domain/datasources/venue/venue.datasource";
import type {
  CatalogValues,
  DoorValues,
  GenerateRowsValues,
  NewRowValues,
  ZoneValues,
} from "../../../domain/dtos/venue/venue.dto";
import { CustomError } from "../../../domain/errors/custom.error";
import {
  duplicatedNames,
  nextSeatNumber,
  rowNames,
  seatNames,
  suggestZoneKey,
  validateGeneration,
  validateZoneKind,
  zoneColor,
} from "../../../domain/policies/venue/venue-policy";
import type { VenueRepository } from "../../../domain/repository/venue/venue.repository";

const NOT_FOUND = {
  zone: "Zona no encontrada",
  section: "Sección no encontrada",
  row: "Fila no encontrada",
  seat: "Asiento no encontrado",
  door: "Puerta no encontrada",
} as const;

const preview = (names: string[]) => (names.length > 5 ? `${names.slice(0, 5).join(", ")}…` : names.join(", "));

/**
 * The project's venue: zones (general or numbered), sections, rows, seats and doors. Rows and
 * seats are generated in bulk; elements with tickets are never deleted.
 */
export class VenueService {
  constructor(private readonly venues: VenueRepository) {}

  getLayout(projectId: string) {
    return this.venues.getLayout(projectId);
  }

  async getSectionMap(projectId: string, sectionId: string) {
    const map = await this.venues.getSectionMap(projectId, sectionId);
    if (!map) throw CustomError.notFound(NOT_FOUND.section);
    return map;
  }

  // ---- Doors ----

  async createDoor(projectId: string, values: DoorValues & { nombre: string }) {
    const zonaIds = values.zonaIds ?? [];
    await this.assertZones(projectId, zonaIds);
    return this.venues.createDoor(projectId, { ...values, zonaIds });
  }

  async updateDoor(projectId: string, id: string, values: DoorValues) {
    await this.door(projectId, id);
    if (values.zonaIds) await this.assertZones(projectId, values.zonaIds);
    return this.venues.updateDoor(id, values);
  }

  async deleteDoor(projectId: string, id: string) {
    const door = await this.door(projectId, id);
    const terminals = await this.venues.terminalsOfDoor(id);
    if (terminals > 0) throw CustomError.conflict(`La puerta tiene ${terminals} terminal(es): muévelas a otra puerta antes`);
    await this.assertNoTickets("door", [id], "La puerta");
    await this.venues.deleteDoor(id);
    return door;
  }

  // ---- Zones ----

  async createZone(projectId: string, values: ZoneValues & { nombre: string }) {
    const tipo = values.tipo ?? "NUMERADA";
    const capacidad = tipo === "GENERAL" ? (values.capacidad ?? null) : null;
    const error = validateZoneKind(tipo, capacidad, 0);
    if (error) throw CustomError.badRequest(error);
    const keys = await this.venues.zoneKeys(projectId);
    const clave = values.clave ?? suggestZoneKey(values.nombre, keys.map((zone) => zone.clave));
    if (keys.some((zone) => zone.clave === clave)) throw CustomError.conflict(`Ya existe una zona con la clave ${clave}`);
    const color = values.color ?? zoneColor(keys.length);
    await this.venues.createZone(projectId, { ...values, tipo, capacidad, clave, color });
    return this.venues.getLayout(projectId);
  }

  async updateZone(projectId: string, id: string, values: ZoneValues) {
    const zone = await this.venues.findZone(projectId, id);
    if (!zone) throw CustomError.notFound(NOT_FOUND.zone);
    const tipo = values.tipo ?? zone.tipo;
    const capacidad = tipo === "GENERAL" ? (values.capacidad !== undefined ? values.capacidad : zone.capacidad) : null;
    const error = validateZoneKind(tipo, capacidad, zone.secciones);
    if (error) throw (zone.secciones > 0 && tipo === "GENERAL" ? CustomError.conflict(error) : CustomError.badRequest(error));
    if (values.clave) {
      const keys = await this.venues.zoneKeys(projectId);
      if (keys.some((other) => other.id !== id && other.clave === values.clave)) {
        throw CustomError.conflict(`Ya existe una zona con la clave ${values.clave}`);
      }
    }
    await this.venues.updateZone(id, { ...values, tipo, capacidad });
    return this.venues.getLayout(projectId);
  }

  async deleteZone(projectId: string, id: string) {
    if (!(await this.venues.findZone(projectId, id))) throw CustomError.notFound(NOT_FOUND.zone);
    await this.assertNoTickets("zone", [id], "La zona");
    await this.venues.deleteZone(id);
    return this.venues.getLayout(projectId);
  }

  // ---- Sections ----

  async createSection(projectId: string, zoneId: string, values: CatalogValues & { nombre: string }) {
    const zone = await this.venues.findZone(projectId, zoneId);
    if (!zone) throw CustomError.notFound(NOT_FOUND.zone);
    if (zone.tipo === "GENERAL") throw CustomError.conflict("Una zona general no tiene secciones: hazla numerada");
    await this.venues.createSection(zoneId, values);
    return this.venues.getLayout(projectId);
  }

  async updateSection(projectId: string, id: string, values: CatalogValues) {
    await this.section(projectId, id);
    await this.venues.updateSection(id, values);
    return this.venues.getLayout(projectId);
  }

  async deleteSection(projectId: string, id: string) {
    await this.section(projectId, id);
    await this.assertNoTickets("section", [id], "La sección");
    await this.venues.deleteSection(id);
    return this.venues.getLayout(projectId);
  }

  // ---- Rows ----

  /** One row, with `asientos` seats numbered from `numerarDesde`, in one transaction. */
  async createRow(projectId: string, sectionId: string, values: NewRowValues) {
    await this.section(projectId, sectionId);
    const { names, maxOrder } = await this.venues.sectionRows(sectionId);
    const taken = duplicatedNames(names, [values.nombre]);
    if (taken.length > 0) throw CustomError.conflict(`Ya existe la fila ${values.nombre} en la sección`);
    const seats = seatNames(values.numerarDesde, values.asientos).map((nombre, index) => ({ nombre, orden: index + 1 }));
    await this.venues.createRows(sectionId, [
      { nombre: values.nombre, orden: maxOrder + 1, estado: values.estado ?? true, asientos: seats },
    ]);
    return this.getSectionMap(projectId, sectionId);
  }

  /** N rows (A, B, C… or 1, 2, 3…) with M seats each, in one transaction; never overwrites. */
  async generateRows(projectId: string, sectionId: string, values: GenerateRowsValues) {
    await this.section(projectId, sectionId);
    const invalid = validateGeneration(values.filas, values.asientosPorFila);
    if (invalid) throw CustomError.badRequest(invalid);
    const names = rowNames(values.nomenclatura, values.inicio, values.filas, values.prefijo);
    if ("error" in names) throw CustomError.badRequest(names.error);
    const existing = await this.venues.sectionRows(sectionId);
    const taken = duplicatedNames(existing.names, names);
    if (taken.length > 0) throw CustomError.conflict(`Ya existen las filas ${preview(taken)} en la sección`);

    const seats = seatNames(values.numerarDesde, values.asientosPorFila).map((nombre, index) => ({ nombre, orden: index + 1 }));
    const rows: NewRow[] = names.map((nombre, index) => ({ nombre, orden: existing.maxOrder + index + 1, asientos: seats }));
    const created = await this.venues.createRows(sectionId, rows);
    return { filas: rows.length, asientos: created, mapa: await this.getSectionMap(projectId, sectionId) };
  }

  async updateRow(projectId: string, id: string, values: CatalogValues) {
    const row = await this.row(projectId, id);
    await this.venues.updateRow(id, values);
    return this.getSectionMap(projectId, row.sectionId);
  }

  async deleteRow(projectId: string, id: string) {
    const row = await this.row(projectId, id);
    await this.assertNoTickets("row", [id], "La fila");
    await this.venues.deleteRow(id);
    return this.getSectionMap(projectId, row.sectionId);
  }

  // ---- Seats ----

  async createSeat(projectId: string, rowId: string, values: CatalogValues & { nombre: string }) {
    const row = await this.row(projectId, rowId);
    if (duplicatedNames(row.seatNames, [values.nombre]).length > 0) {
      throw CustomError.conflict(`Ya existe el asiento ${values.nombre} en la fila`);
    }
    await this.venues.addSeats(rowId, [{ nombre: values.nombre, orden: row.maxSeatOrder + 1, estado: values.estado ?? true }]);
    return this.getSectionMap(projectId, row.sectionId);
  }

  /** N more seats in a row, continuing its numbering (or from `desde`). */
  async addSeats(projectId: string, rowId: string, values: { cantidad: number; desde?: number }) {
    const row = await this.row(projectId, rowId);
    const names = seatNames(values.desde ?? nextSeatNumber(row.seatNames), values.cantidad);
    const taken = duplicatedNames(row.seatNames, names);
    if (taken.length > 0) throw CustomError.conflict(`Ya existen los asientos ${preview(taken)} en la fila`);
    const created = await this.venues.addSeats(
      rowId,
      names.map((nombre, index) => ({ nombre, orden: row.maxSeatOrder + index + 1 })),
    );
    return { asientos: created, mapa: await this.getSectionMap(projectId, row.sectionId) };
  }

  async updateSeat(projectId: string, id: string, values: CatalogValues) {
    const seat = await this.venues.findSeat(projectId, id);
    if (!seat) throw CustomError.notFound(NOT_FOUND.seat);
    await this.venues.updateSeat(id, values);
    return { ok: true };
  }

  async deleteSeat(projectId: string, id: string) {
    return this.deleteSeats(projectId, [id]);
  }

  /** Blocks (`estado: false`) or unblocks seats; a blocked seat is not sold nor counted. */
  async setSeatsState(projectId: string, ids: string[], estado: boolean) {
    await this.assertSeats(projectId, ids);
    return { actualizados: await this.venues.setSeatsState(ids, estado) };
  }

  /** Deletes seats; none is deleted if any of them has tickets. */
  async deleteSeats(projectId: string, ids: string[]) {
    await this.assertSeats(projectId, ids);
    const withTickets = await this.venues.seatsWithTickets(ids);
    if (withTickets.length > 0) {
      throw CustomError.conflict(`${withTickets.length} asiento(s) tienen boletos: bloquéalos en lugar de borrarlos`);
    }
    return { eliminados: await this.venues.deleteSeats(ids) };
  }

  // ---- Helpers ----

  private async door(projectId: string, id: string) {
    const door = await this.venues.findDoor(projectId, id);
    if (!door) throw CustomError.notFound(NOT_FOUND.door);
    return door;
  }

  private async section(projectId: string, id: string) {
    const section = await this.venues.findSection(projectId, id);
    if (!section) throw CustomError.notFound(NOT_FOUND.section);
    return section;
  }

  private async row(projectId: string, id: string) {
    const row = await this.venues.findRow(projectId, id);
    if (!row) throw CustomError.notFound(NOT_FOUND.row);
    return row;
  }

  private async assertZones(projectId: string, ids: string[]) {
    if (ids.length === 0) return;
    const found = await this.venues.zonesInProject(projectId, ids);
    if (found.length !== ids.length) throw CustomError.badRequest("Todas las zonas deben pertenecer al proyecto");
  }

  private async assertSeats(projectId: string, ids: string[]) {
    const found = await this.venues.seatsInProject(projectId, ids);
    if (found.length !== ids.length) throw CustomError.notFound("Algún asiento no existe en el proyecto");
  }

  private async assertNoTickets(element: VenueElement, ids: string[], label: string) {
    const tickets = await this.venues.ticketsOf(element, ids);
    if (tickets > 0) {
      throw CustomError.conflict(`${label} tiene ${tickets} boleto(s): desactívala en lugar de borrarla`);
    }
  }
}
