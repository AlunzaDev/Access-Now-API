import { currentAuditWrite } from "../../../config/audit-context";
import type {
  NewRow,
  NewSeat,
  RowRecord,
  SectionRecord,
  VenueDatasource,
  VenueElement,
  ZoneRecord,
} from "../../../domain/datasources/venue/venue.datasource";
import type { CatalogValues, DoorValues, ZoneValues } from "../../../domain/dtos/venue/venue.dto";
import type { VenueDoor, VenueLayout, VenueSectionMap } from "../../../domain/entities/venue/venue.entity";
import { zoneCapacity, type VenueZoneType } from "../../../domain/policies/venue/venue-policy";
import type { Prisma, VenueDoor as VenueDoorRow } from "../../../generated/prisma/client";
import { PostgresDatabase } from "../../prisma/postgres.database";
import { isUuid, withPrismaErrors } from "../../prisma/prisma-errors";

type AuditRow = {
  createdAt: Date;
  updatedAt: Date;
  creadoPorId: string | null;
  creadoPorNombre: string;
  actualizadoPorId: string | null;
  actualizadoPorNombre: string;
};

const auditOf = (row: AuditRow) => ({
  creadoEn: row.createdAt.getTime(),
  actualizadoEn: row.updatedAt.getTime(),
  creadoPor: { id: row.creadoPorId, nombre: row.creadoPorNombre },
  actualizadoPor: { id: row.actualizadoPorId, nombre: row.actualizadoPorNombre },
});

const created = () => {
  const audit = currentAuditWrite();
  return {
    creadoPorId: audit.actorId,
    creadoPorNombre: audit.actorNombre,
    actualizadoPorId: audit.actorId,
    actualizadoPorNombre: audit.actorNombre,
  };
};

const updated = () => {
  const audit = currentAuditWrite();
  return { actualizadoPorId: audit.actorId, actualizadoPorNombre: audit.actorNombre };
};

const doorInclude = { zones: { select: { zoneId: true } }, _count: { select: { terminals: true } } } as const;

const doorEntity = (row: VenueDoorRow & { zones: Array<{ zoneId: string }>; _count: { terminals: number } }): VenueDoor => ({
  id: row.id,
  projectId: row.projectId,
  nombre: row.nombre,
  descripcion: row.descripcion,
  orden: row.orden,
  estado: row.estado,
  zonaIds: row.zones.map((zone) => zone.zoneId),
  terminales: row._count.terminals,
  ...auditOf(row),
});

/** Per section: total seats and available ones (seat, row and section active). */
type SeatCount = { seccion_id: string; total: bigint; disponibles: bigint };

export class VenuePostgresDatasource implements VenueDatasource {
  private get db() {
    return PostgresDatabase.client;
  }

  async getLayout(projectId: string): Promise<VenueLayout> {
    const [zones, counts, doors] = await Promise.all([
      this.db.venueZone.findMany({
        where: { projectId },
        include: {
          sections: { orderBy: [{ orden: "asc" }, { nombre: "asc" }], include: { _count: { select: { rows: true } } } },
        },
        orderBy: [{ orden: "asc" }, { nombre: "asc" }],
      }),
      this.db.$queryRaw<SeatCount[]>`
        SELECT s.id AS seccion_id,
               COUNT(a.id) AS total,
               COUNT(a.id) FILTER (WHERE a.estado AND f.estado AND s.estado) AS disponibles
        FROM proyecto_secciones s
        JOIN proyecto_zonas z ON z.id = s.zona_id
        LEFT JOIN proyecto_filas f ON f.seccion_id = s.id
        LEFT JOIN proyecto_asientos a ON a.fila_id = f.id
        WHERE z.proyecto_id = ${projectId}::uuid
        GROUP BY s.id
      `,
      this.db.venueDoor.findMany({
        where: { projectId },
        include: doorInclude,
        orderBy: [{ orden: "asc" }, { nombre: "asc" }],
      }),
    ]);
    const bySection = new Map(counts.map((count) => [count.seccion_id, count]));
    const zonas = zones.map((zone) => {
      const secciones = zone.sections.map((section) => {
        const count = bySection.get(section.id);
        return {
          id: section.id,
          nombre: section.nombre,
          descripcion: section.descripcion,
          estado: section.estado,
          orden: section.orden,
          filas: section._count.rows,
          asientos: Number(count?.total ?? 0),
          asientosDisponibles: Number(count?.disponibles ?? 0),
          ...auditOf(section),
        };
      });
      const disponibles = zone.estado ? secciones.reduce((sum, section) => sum + section.asientosDisponibles, 0) : 0;
      return {
        id: zone.id,
        projectId: zone.projectId,
        nombre: zone.nombre,
        descripcion: zone.descripcion,
        tipo: zone.tipo,
        clave: zone.clave,
        color: zone.color,
        orden: zone.orden,
        capacidad: zone.estado ? zoneCapacity({ tipo: zone.tipo, capacidad: zone.capacidad, asientosDisponibles: disponibles }) : 0,
        estado: zone.estado,
        secciones,
        ...auditOf(zone),
      };
    });
    const sections = zonas.flatMap((zone) => zone.secciones);
    const seats = sections.reduce((sum, section) => sum + section.asientos, 0);
    return {
      resumen: {
        capacidad: zonas.reduce((sum, zone) => sum + zone.capacidad, 0),
        zonas: zonas.length,
        secciones: sections.length,
        filas: sections.reduce((sum, section) => sum + section.filas, 0),
        asientos: seats,
        asientosBloqueados: seats - sections.reduce((sum, section) => sum + section.asientosDisponibles, 0),
      },
      zonas,
      puertas: doors.map(doorEntity),
    };
  }

  async getSectionMap(projectId: string, sectionId: string): Promise<VenueSectionMap | null> {
    if (!isUuid(sectionId)) return null;
    const section = await this.db.venueSection.findFirst({
      where: { id: sectionId, zone: { projectId } },
      include: {
        zone: { select: { id: true, nombre: true } },
        rows: {
          orderBy: [{ orden: "asc" }, { nombre: "asc" }],
          include: {
            seats: {
              orderBy: [{ orden: "asc" }, { nombre: "asc" }],
              select: { id: true, nombre: true, orden: true, estado: true, _count: { select: { tickets: true } } },
            },
          },
        },
      },
    });
    if (!section) return null;
    const seats = section.rows.flatMap((row) => row.seats);
    return {
      zona: section.zone,
      seccion: {
        id: section.id,
        nombre: section.nombre,
        descripcion: section.descripcion,
        estado: section.estado,
        orden: section.orden,
        filas: section.rows.length,
        asientos: seats.length,
        asientosDisponibles: section.rows.reduce(
          (sum, row) => sum + (row.estado && section.estado ? row.seats.filter((seat) => seat.estado).length : 0),
          0,
        ),
        ...auditOf(section),
      },
      filas: section.rows.map((row) => ({
        id: row.id,
        nombre: row.nombre,
        orden: row.orden,
        estado: row.estado,
        asientos: row.seats.map((seat) => ({
          id: seat.id,
          nombre: seat.nombre,
          orden: seat.orden,
          estado: seat.estado,
          conBoletos: seat._count.tickets > 0,
        })),
      })),
    };
  }

  async findDoor(projectId: string, id: string): Promise<VenueDoor | null> {
    if (!isUuid(id)) return null;
    const row = await this.db.venueDoor.findFirst({ where: { id, projectId }, include: doorInclude });
    return row ? doorEntity(row) : null;
  }

  async createDoor(projectId: string, { zonaIds, ...values }: DoorValues & { nombre: string; zonaIds: string[] }) {
    const last = await this.db.venueDoor.aggregate({ where: { projectId }, _max: { orden: true } });
    const orden = values.orden ?? (last._max.orden ?? 0) + 1;
    const row = await withPrismaErrors(() => this.db.venueDoor.create({
      data: { projectId, ...values, orden, ...created(), zones: { create: zonaIds.map((zoneId) => ({ zoneId })) } },
      include: doorInclude,
    }));
    return doorEntity(row);
  }

  async updateDoor(id: string, { zonaIds, ...values }: DoorValues) {
    const row = await withPrismaErrors(() => this.db.venueDoor.update({
      where: { id },
      data: {
        ...values,
        ...updated(),
        ...(zonaIds ? { zones: { deleteMany: {}, create: zonaIds.map((zoneId) => ({ zoneId })) } } : {}),
      },
      include: doorInclude,
    }));
    return doorEntity(row);
  }

  async deleteDoor(id: string): Promise<void> {
    await withPrismaErrors(() => this.db.venueDoor.delete({ where: { id } }));
  }

  async zonesInProject(projectId: string, ids: string[]): Promise<string[]> {
    const rows = await this.db.venueZone.findMany({ where: { projectId, id: { in: ids.filter(isUuid) } }, select: { id: true } });
    return rows.map((row) => row.id);
  }

  async findZone(projectId: string, id: string): Promise<ZoneRecord | null> {
    if (!isUuid(id)) return null;
    const zone = await this.db.venueZone.findFirst({
      where: { id, projectId },
      select: { id: true, tipo: true, capacidad: true, _count: { select: { sections: true } } },
    });
    return zone ? { id: zone.id, tipo: zone.tipo, capacidad: zone.capacidad, secciones: zone._count.sections } : null;
  }

  async zoneKeys(projectId: string): Promise<Array<{ id: string; clave: string }>> {
    return this.db.venueZone.findMany({ where: { projectId }, select: { id: true, clave: true } });
  }

  async createZone(
    projectId: string,
    values: ZoneValues & { nombre: string; tipo: VenueZoneType; clave: string; color: string },
  ): Promise<void> {
    const last = await this.db.venueZone.aggregate({ where: { projectId }, _max: { orden: true } });
    const orden = values.orden ?? (last._max.orden ?? 0) + 1;
    await withPrismaErrors(() => this.db.venueZone.create({ data: { projectId, ...values, orden, ...created() } }));
  }

  async updateZone(id: string, values: ZoneValues): Promise<void> {
    await withPrismaErrors(() => this.db.venueZone.update({ where: { id }, data: { ...values, ...updated() } }));
  }

  async deleteZone(id: string): Promise<void> {
    await withPrismaErrors(() => this.db.venueZone.delete({ where: { id } }));
  }

  async findSection(projectId: string, id: string): Promise<SectionRecord | null> {
    if (!isUuid(id)) return null;
    const section = await this.db.venueSection.findFirst({
      where: { id, zone: { projectId } },
      select: { id: true, zoneId: true, zone: { select: { tipo: true } } },
    });
    return section ? { id: section.id, zoneId: section.zoneId, zoneTipo: section.zone.tipo } : null;
  }

  async createSection(zoneId: string, values: CatalogValues & { nombre: string }): Promise<void> {
    const last = await this.db.venueSection.aggregate({ where: { zoneId }, _max: { orden: true } });
    await withPrismaErrors(() => this.db.venueSection.create({
      data: { zoneId, ...values, orden: (last._max.orden ?? 0) + 1, ...created() },
    }));
  }

  async updateSection(id: string, values: CatalogValues): Promise<void> {
    await withPrismaErrors(() => this.db.venueSection.update({ where: { id }, data: { ...values, ...updated() } }));
  }

  async deleteSection(id: string): Promise<void> {
    await withPrismaErrors(() => this.db.venueSection.delete({ where: { id } }));
  }

  async sectionRows(sectionId: string): Promise<{ names: string[]; maxOrder: number }> {
    const rows = await this.db.venueRow.findMany({ where: { sectionId }, select: { nombre: true, orden: true } });
    return { names: rows.map((row) => row.nombre), maxOrder: rows.reduce((max, row) => Math.max(max, row.orden), 0) };
  }

  async findRow(projectId: string, id: string): Promise<RowRecord | null> {
    if (!isUuid(id)) return null;
    const row = await this.db.venueRow.findFirst({
      where: { id, section: { zone: { projectId } } },
      select: { id: true, sectionId: true, seats: { select: { nombre: true, orden: true } } },
    });
    return row
      ? {
          id: row.id,
          sectionId: row.sectionId,
          seatNames: row.seats.map((seat) => seat.nombre),
          maxSeatOrder: row.seats.reduce((max, seat) => Math.max(max, seat.orden), 0),
        }
      : null;
  }

  async createRows(sectionId: string, rows: NewRow[]): Promise<number> {
    const audit = created();
    return withPrismaErrors(() => this.db.$transaction(async (transaction) => {
      const inserted = await transaction.venueRow.createManyAndReturn({
        data: rows.map((row) => ({ sectionId, nombre: row.nombre, orden: row.orden, estado: row.estado ?? true, ...audit })),
        select: { id: true, nombre: true },
      });
      const idByName = new Map(inserted.map((row) => [row.nombre, row.id]));
      const seats: Prisma.VenueSeatCreateManyInput[] = rows.flatMap((row) =>
        row.asientos.map((seat) => ({
          rowId: idByName.get(row.nombre)!,
          nombre: seat.nombre,
          orden: seat.orden,
          estado: seat.estado ?? true,
          ...audit,
        })));
      if (seats.length > 0) await transaction.venueSeat.createMany({ data: seats });
      return seats.length;
    }, { timeout: 60_000, maxWait: 10_000 }));
  }

  async updateRow(id: string, values: CatalogValues): Promise<void> {
    const { descripcion: _ignored, ...changes } = values;
    await withPrismaErrors(() => this.db.venueRow.update({ where: { id }, data: { ...changes, ...updated() } }));
  }

  async deleteRow(id: string): Promise<void> {
    await withPrismaErrors(() => this.db.venueRow.delete({ where: { id } }));
  }

  async addSeats(rowId: string, seats: NewSeat[]): Promise<number> {
    const audit = created();
    const result = await withPrismaErrors(() => this.db.venueSeat.createMany({
      data: seats.map((seat) => ({ rowId, nombre: seat.nombre, orden: seat.orden, estado: seat.estado ?? true, ...audit })),
    }));
    return result.count;
  }

  async findSeat(projectId: string, id: string): Promise<{ id: string; rowId: string } | null> {
    if (!isUuid(id)) return null;
    return this.db.venueSeat.findFirst({ where: { id, row: { section: { zone: { projectId } } } }, select: { id: true, rowId: true } });
  }

  async updateSeat(id: string, values: CatalogValues): Promise<void> {
    const { descripcion: _ignored, ...changes } = values;
    await withPrismaErrors(() => this.db.venueSeat.update({ where: { id }, data: { ...changes, ...updated() } }));
  }

  async seatsInProject(projectId: string, ids: string[]): Promise<string[]> {
    const rows = await this.db.venueSeat.findMany({
      where: { id: { in: ids.filter(isUuid) }, row: { section: { zone: { projectId } } } },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async setSeatsState(ids: string[], estado: boolean): Promise<number> {
    const result = await this.db.venueSeat.updateMany({ where: { id: { in: ids } }, data: { estado, ...updated() } });
    return result.count;
  }

  async deleteSeats(ids: string[]): Promise<number> {
    const result = await withPrismaErrors(() => this.db.venueSeat.deleteMany({ where: { id: { in: ids } } }));
    return result.count;
  }

  async ticketsOf(element: VenueElement, ids: string[]): Promise<number> {
    const where: Record<VenueElement, Prisma.TicketWhereInput> = {
      zone: {
        OR: [
          { zoneId: { in: ids } },
          { section: { zoneId: { in: ids } } },
          { row: { section: { zoneId: { in: ids } } } },
          { seat: { row: { section: { zoneId: { in: ids } } } } },
        ],
      },
      section: { OR: [{ sectionId: { in: ids } }, { row: { sectionId: { in: ids } } }, { seat: { row: { sectionId: { in: ids } } } }] },
      row: { OR: [{ rowId: { in: ids } }, { seat: { rowId: { in: ids } } }] },
      seat: { seatId: { in: ids } },
      door: { doorId: { in: ids } },
    };
    return this.db.ticket.count({ where: where[element] });
  }

  async seatsWithTickets(ids: string[]): Promise<string[]> {
    const rows = await this.db.ticket.findMany({
      where: { seatId: { in: ids } },
      select: { seatId: true },
      distinct: ["seatId"],
    });
    return rows.flatMap((row) => (row.seatId ? [row.seatId] : []));
  }

  async terminalsOfDoor(id: string): Promise<number> {
    return this.db.device.count({ where: { doorId: id } });
  }
}
