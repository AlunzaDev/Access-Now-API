import { currentAuditWrite } from "../../../config/audit-context";
import type { EventDatasource, EventListFilters } from "../../../domain/datasources/event/event.datasource";
import type { EventValues } from "../../../domain/dtos/event/event.dto";
import { toPage, type Page, type PageRequest } from "../../../domain/dtos/shared/pagination";
import { EventEntity } from "../../../domain/entities/event/event.entity";
import type { Event, Prisma } from "../../../generated/prisma/client";
import { PostgresDatabase } from "../../prisma/postgres.database";
import { isUuid, withPrismaErrors } from "../../prisma/prisma-errors";
import type { EventLocality } from "../../../domain/entities/event/event-locality.entity";
import { capacityFromLocalities, type WantedLocality } from "../../../domain/policies/event/event-locality-policy";
import { localityRows, zoneCapacities } from "./event-locality.queries";

const utcDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
/** The event shows its project's time zone (the venue's): it has none of its own. */
const withZone = { project: { select: { zonaHoraria: true } } } as const;
type EventRow = Event & { project: { zonaHoraria: string } };
const toEntity = ({ project, ...row }: EventRow, localities: EventLocality[] = []) => EventEntity.fromObject({
  ...row,
  zonaHoraria: project.zonaHoraria,
  localidades: localities.length,
  capacidad: localities.length > 0 ? capacityFromLocalities(localities) : row.capacidad,
});

export class EventPostgresDatasource implements EventDatasource {
  private get events() { return PostgresDatabase.client.event; }

  /** Events with their capacity from their localidades (one query for the whole page). */
  private async withLocalities(rows: EventRow[]) {
    const localities = await localityRows(PostgresDatabase.client, rows.map((row) => row.id));
    return rows.map((row) => toEntity(row, localities.filter((locality) => locality.eventoId === row.id)));
  }

  async create(projectId: string, values: EventValues): Promise<EventEntity> {
    const audit = currentAuditWrite();
    const row = await withPrismaErrors(() => this.events.create({ data: {
      ...values,
      projectId,
      fechaInicio: utcDate(values.fechaInicio),
      fechaFin: utcDate(values.fechaFin),
      creadoPorId: audit.actorId,
      creadoPorNombre: audit.actorNombre,
      actualizadoPorId: audit.actorId,
      actualizadoPorNombre: audit.actorNombre,
    }, include: withZone }));
    return toEntity(row);
  }

  async list({ projectId, buscar, estado }: EventListFilters, page: PageRequest): Promise<Page<EventEntity>> {
    const where: Prisma.EventWhereInput = {
      projectId,
      ...(buscar ? { nombre: { contains: buscar, mode: "insensitive" } } : {}),
      ...(estado === undefined ? {} : { estado }),
    };
    const [rows, total] = await Promise.all([
      this.events.findMany({
        where,
        include: withZone,
        orderBy: [{ fechaInicio: "desc" }, { id: "desc" }],
        skip: page.desde,
        take: page.limite,
      }),
      this.events.count({ where }),
    ]);
    return toPage(await this.withLocalities(rows), total);
  }

  async findById(projectId: string, id: string): Promise<EventEntity | null> {
    if (!isUuid(id)) return null;
    const row = await this.events.findFirst({ where: { id, projectId }, include: withZone });
    return row ? (await this.withLocalities([row]))[0] : null;
  }

  async update(projectId: string, id: string, values: Partial<EventValues>): Promise<EventEntity | null> {
    if (!(await this.findById(projectId, id))) return null;
    const audit = currentAuditWrite();
    const row = await withPrismaErrors(() => this.events.update({ where: { id }, data: {
      ...values,
      fechaInicio: values.fechaInicio ? utcDate(values.fechaInicio) : undefined,
      fechaFin: values.fechaFin ? utcDate(values.fechaFin) : undefined,
      actualizadoPorId: audit.actorId,
      actualizadoPorNombre: audit.actorNombre,
    }, include: withZone }));
    return (await this.withLocalities([row]))[0];
  }

  async delete(projectId: string, id: string): Promise<EventEntity | null> {
    const event = await this.findById(projectId, id);
    if (!event) return null;
    await this.events.delete({ where: { id } });
    return event;
  }

  async localities(eventId: string): Promise<EventLocality[]> {
    const rows = await localityRows(PostgresDatabase.client, [eventId]);
    return rows.map(({ eventoId: _eventoId, ...locality }) => locality);
  }

  zoneCapacities(projectId: string, ids: string[]) {
    return zoneCapacities(PostgresDatabase.client, projectId, ids);
  }

  async replaceLocalities(eventId: string, localities: WantedLocality[]): Promise<void> {
    const audit = currentAuditWrite();
    const author = { actualizadoPorId: audit.actorId, actualizadoPorNombre: audit.actorNombre };
    await withPrismaErrors(() => PostgresDatabase.client.$transaction(async (transaction) => {
      await transaction.eventZone.deleteMany({
        where: { eventId, zoneId: { notIn: localities.map((locality) => locality.zonaId) } },
      });
      for (const { zonaId, capacidad, aVenta } of localities) {
        await transaction.eventZone.upsert({
          where: { eventId_zoneId: { eventId, zoneId: zonaId } },
          create: { eventId, zoneId: zonaId, capacidad, aVenta, creadoPorId: audit.actorId, creadoPorNombre: audit.actorNombre, ...author },
          update: { capacidad, aVenta, ...author },
        });
      }
      // With localidades the capacity is theirs: drop the manual one so the two never disagree.
      if (localities.length > 0) await transaction.event.update({ where: { id: eventId }, data: { capacidad: null, ...author } });
    }));
  }
}
