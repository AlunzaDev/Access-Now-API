import { currentAuditWrite } from "../../../config/audit-context";
import type {
  FreeSeats,
  NewTicketSecret,
  ScanOrigin,
  TicketDatasource,
  TicketListFilters,
} from "../../../domain/datasources/ticket/ticket.datasource";
import type { TicketValues } from "../../../domain/dtos/ticket/ticket.dto";
import { toPage, type Page, type PageRequest } from "../../../domain/dtos/shared/pagination";
import { TicketEntity, type TicketHistoryItem } from "../../../domain/entities/ticket/ticket.entity";
import { CustomError } from "../../../domain/errors/custom.error";
import {
  accessRejection,
  CAPACITY_SALE_STATUSES,
  canIssueTickets,
  validateTicketCapacity,
} from "../../../domain/policies/ticket/ticket-policy";
import {
  locationText,
  type TicketLocation,
  type TicketPlacement,
} from "../../../domain/policies/ticket/ticket-placement-policy";
import { freeSeats, placeTickets, type MovingTicket } from "./ticket-placement";
import { doorAdmits, wrongDoorMessage } from "../../../domain/policies/ticket/door-access-policy";
import type { Prisma, Ticket } from "../../../generated/prisma/client";
import { PostgresDatabase } from "../../prisma/postgres.database";
import { isUuid, withPrismaErrors } from "../../prisma/prisma-errors";

const eventSelect = {
  nombre: true,
  fechaInicio: true,
  fechaFin: true,
  horaInicio: true,
  horaFin: true,
  estado: true,
  project: { select: { zonaHoraria: true } },
} as const;

/** Large batches insert in bulk; give the transaction room beyond Prisma's 5 s default. */
const BATCH_TRANSACTION = { timeout: 60_000, maxWait: 10_000 } as const;

type TicketRow = Ticket & { event: Record<string, unknown> };
/** The event's dates are in its project's time zone. */
const toEntity = ({ event, ...row }: TicketRow) => {
  const { project, ...eventFields } = event as { project?: { zonaHoraria?: string } } & Record<string, unknown>;
  return TicketEntity.fromObject({ ...row, event: { ...eventFields, zonaHoraria: project?.zonaHoraria } } as unknown as Record<string, unknown>);
};
const activeStatuses = CAPACITY_SALE_STATUSES;

const historyItem = (row: {
  id: string;
  tipo: string;
  detalle: unknown;
  terminalId: string | null;
  actorId: string | null;
  actorNombre: string;
  createdAt: Date;
}): TicketHistoryItem => ({
  id: row.id,
  tipo: row.tipo,
  detalle: row.detalle as Record<string, unknown>,
  terminalId: row.terminalId,
  actor: { id: row.actorId, nombre: row.actorNombre },
  creadoEn: row.createdAt.getTime(),
});

/** The columns that keep a ticket's place (none when the event has no localidades). */
const locationData = (location: TicketLocation | null) => location ? {
  zoneId: location.zoneId,
  seatId: location.seatId,
  zonaNombre: location.zonaNombre,
  seccionNombre: location.seccionNombre,
  filaNombre: location.filaNombre,
  asientoNombre: location.asientoNombre,
} : {};

/** Names of the active doors that let a zone in (to tell the holder where to go). */
const doorsServing = async (transaction: Prisma.TransactionClient, projectId: string, zoneId: string) =>
  (await transaction.venueDoor.findMany({
    where: { projectId, estado: true, zones: { some: { zoneId } } },
    select: { nombre: true },
    orderBy: [{ orden: "asc" }, { nombre: "asc" }],
  })).map((door) => door.nombre);

export class TicketPostgresDatasource implements TicketDatasource {
  private get client() { return PostgresDatabase.client; }

  /**
   * Locks the event (concurrent sales wait here) and decides where `requested` tickets go: in a
   * localidad and seat when the event has localidades, or only within its manual capacity.
   */
  private async lockAndPlace(
    transaction: Prisma.TransactionClient,
    projectId: string,
    eventId: string,
    requested: number,
    placement: TicketPlacement,
    moving?: MovingTicket,
  ): Promise<Array<TicketLocation | null>> {
    const rows = await transaction.$queryRaw<Array<{ capacidad: number | null; estado: boolean }>>`
      SELECT capacidad, estado FROM eventos
      WHERE id = ${eventId}::uuid AND proyecto_id = ${projectId}::uuid
      FOR UPDATE
    `;
    if (!rows.length) throw CustomError.notFound("Evento no encontrado");
    const inactive = canIssueTickets(rows[0].estado);
    if (inactive) throw CustomError.conflict(inactive);
    const locations = await placeTickets(transaction, eventId, placement, requested, moving);
    // With localidades each one holds its own capacity (checked above); without them, the event's.
    if (locations.every((location) => location === null) && !moving) {
      const active = await transaction.ticket.count({
        where: { projectId, eventId, estadoVenta: { in: [...activeStatuses] } },
      });
      const error = validateTicketCapacity(rows[0].capacidad, active, requested);
      if (error) throw CustomError.conflict(error);
    }
    return locations;
  }

  private async createOne(
    transaction: Prisma.TransactionClient,
    projectId: string,
    eventId: string,
    values: TicketValues,
    secret: NewTicketSecret,
    location: TicketLocation | null,
  ) {
    const audit = currentAuditWrite();
    return transaction.ticket.create({
      data: {
        ...values,
        ...locationData(location),
        projectId,
        eventId,
        folio: secret.folio,
        creadoPorId: audit.actorId,
        creadoPorNombre: audit.actorNombre,
        actualizadoPorId: audit.actorId,
        actualizadoPorNombre: audit.actorNombre,
        credentials: { create: {
          tokenHash: secret.tokenHash,
          tokenCiphertext: secret.tokenCiphertext,
          tokenIv: secret.tokenIv,
          tokenTag: secret.tokenTag,
        } },
        history: {
          create: {
            tipo: values.estadoVenta === "VENDIDO" ? "VENDIDO" : "GENERADO",
            detalle: {
              ...(values.titularNombre ? { titularNombre: values.titularNombre } : {}),
              ...(location ? { ubicacion: locationText(location) } : {}),
            },
            actorId: audit.actorId,
            actorNombre: audit.actorNombre,
          },
        },
      },
      include: { event: { select: eventSelect } },
    });
  }

  async create(projectId: string, eventId: string, values: TicketValues, secret: NewTicketSecret, placement: TicketPlacement) {
    return withPrismaErrors(() => this.client.$transaction(async (transaction) => {
      const [location] = await this.lockAndPlace(transaction, projectId, eventId, 1, placement);
      return toEntity(await this.createOne(transaction, projectId, eventId, values, secret, location));
    }));
  }

  /**
   * Up to 1000 tickets in three bulk inserts (tickets, credentials, history) inside one
   * transaction: all or nothing, and capacity checked under the event lock.
   */
  async createBatch(projectId: string, eventId: string, secrets: NewTicketSecret[], placement: TicketPlacement) {
    return withPrismaErrors(() => this.client.$transaction(async (transaction) => {
      const locations = await this.lockAndPlace(transaction, projectId, eventId, secrets.length, placement);
      const audit = currentAuditWrite();
      const actor = { actorId: audit.actorId, actorNombre: audit.actorNombre };
      const created = await transaction.ticket.createManyAndReturn({
        data: secrets.map((secret, index) => ({
          projectId,
          eventId,
          ...locationData(locations[index]),
          folio: secret.folio,
          creadoPorId: audit.actorId,
          creadoPorNombre: audit.actorNombre,
          actualizadoPorId: audit.actorId,
          actualizadoPorNombre: audit.actorNombre,
        })),
        select: { id: true, folio: true },
      });
      const idByFolio = new Map(created.map((row) => [row.folio, row.id]));
      await transaction.ticketCredential.createMany({
        data: secrets.map((secret) => ({
          ticketId: idByFolio.get(secret.folio)!,
          tokenHash: secret.tokenHash,
          tokenCiphertext: secret.tokenCiphertext,
          tokenIv: secret.tokenIv,
          tokenTag: secret.tokenTag,
        })),
      });
      await transaction.ticketEvent.createMany({
        data: created.map((row) => ({ ticketId: row.id, tipo: "GENERADO" as const, detalle: { lote: secrets.length }, ...actor })),
      });
      const rows = await transaction.ticket.findMany({
        where: { id: { in: created.map((row) => row.id) } },
        include: { event: { select: eventSelect } },
      });
      const byFolio = new Map(rows.map((row) => [row.folio, toEntity(row)]));
      return secrets.map((secret) => byFolio.get(secret.folio)!);
    }, BATCH_TRANSACTION));
  }

  async list(filters: TicketListFilters, page: PageRequest): Promise<Page<TicketEntity>> {
    const where: Prisma.TicketWhereInput = {
      projectId: filters.projectId,
      ...(filters.eventId ? { eventId: filters.eventId } : {}),
      ...(filters.estadoVenta ? { estadoVenta: filters.estadoVenta } : {}),
      ...(filters.zonaId ? { zoneId: filters.zonaId } : {}),
      ...(filters.buscar ? {
        OR: [
          { folio: { contains: filters.buscar, mode: "insensitive" } },
          { titularNombre: { contains: filters.buscar, mode: "insensitive" } },
          { titularCorreo: { contains: filters.buscar, mode: "insensitive" } },
        ],
      } : {}),
    };
    const [rows, total] = await Promise.all([
      this.client.ticket.findMany({
        where,
        include: { event: { select: eventSelect } },
        orderBy: { createdAt: "desc" },
        skip: page.desde,
        take: page.limite,
      }),
      this.client.ticket.count({ where }),
    ]);
    return toPage(rows.map((row) => toEntity(row)), total);
  }

  async findById(projectId: string, id: string) {
    if (!isUuid(id)) return null;
    const row = await this.client.ticket.findFirst({
      where: { id, projectId },
      include: { event: { select: eventSelect } },
    });
    return row ? toEntity(row) : null;
  }

  async update(projectId: string, id: string, values: Partial<TicketValues>) {
    const current = await this.findById(projectId, id);
    if (!current) return null;
    const audit = currentAuditWrite();
    const holderChanged = ["titularNombre", "titularCorreo", "titularTelefono"]
      .some((field) => field in values);
    const eventType = holderChanged
      ? "REASIGNADO"
      : values.estadoVenta === "DISPONIBLE"
        ? "ASIGNADO"
        : values.estadoVenta ?? "ASIGNADO";
    const row = await withPrismaErrors(() => this.client.ticket.update({
      where: { id },
      data: {
        ...values,
        actualizadoPorId: audit.actorId,
        actualizadoPorNombre: audit.actorNombre,
        history: {
          create: {
            tipo: eventType,
            detalle: values,
            actorId: audit.actorId,
            actorNombre: audit.actorNombre,
          },
        },
      },
      include: { event: { select: eventSelect } },
    }));
    return toEntity(row);
  }

  async move(projectId: string, id: string, placement: TicketPlacement) {
    const current = await this.client.ticket.findFirst({
      where: { id, projectId },
      select: { eventId: true, zoneId: true, seatId: true, zonaNombre: true, seccionNombre: true, filaNombre: true, asientoNombre: true },
    });
    if (!current) return null;
    return withPrismaErrors(() => this.client.$transaction(async (transaction) => {
      const [location] = await this.lockAndPlace(transaction, projectId, current.eventId, 1, placement, {
        zoneId: current.zoneId,
        seatId: current.seatId,
      });
      if (!location) throw CustomError.badRequest("El evento no tiene localidades: el boleto no lleva ubicación");
      const audit = currentAuditWrite();
      const row = await transaction.ticket.update({
        where: { id },
        data: {
          ...locationData(location),
          actualizadoPorId: audit.actorId,
          actualizadoPorNombre: audit.actorNombre,
          history: {
            create: {
              tipo: "UBICACION_CAMBIADA",
              detalle: { de: locationText(current), a: locationText(location) },
              actorId: audit.actorId,
              actorNombre: audit.actorNombre,
            },
          },
        },
        include: { event: { select: eventSelect } },
      });
      return toEntity(row);
    }));
  }

  async freeSeats(projectId: string, eventId: string, sectionId: string): Promise<FreeSeats | null> {
    if (!isUuid(eventId) || !isUuid(sectionId)) return null;
    const section = await this.client.venueSection.findFirst({
      where: {
        id: sectionId,
        zone: { projectId, tipo: "NUMERADA", events: { some: { eventId } } },
        // The event is of the project too (a section of another project's event never matches).
      },
      select: { id: true, nombre: true, zone: { select: { id: true, nombre: true } } },
    });
    if (!section || !(await this.client.event.count({ where: { id: eventId, projectId } }))) return null;
    const seats = await freeSeats(this.client, eventId, section.zone.id, section.id, null);
    const rows = new Map<string, FreeSeats["filas"][number]>();
    for (const seat of seats) {
      const row = rows.get(seat.fila_id) ?? { id: seat.fila_id, nombre: seat.fila, asientos: [] };
      row.asientos.push({ id: seat.id, nombre: seat.nombre });
      rows.set(seat.fila_id, row);
    }
    return { seccion: { id: section.id, nombre: section.nombre }, zona: section.zone, filas: [...rows.values()] };
  }

  async cancel(projectId: string, id: string) {
    const current = await this.findById(projectId, id);
    if (!current) return null;
    const audit = currentAuditWrite();
    const row = await this.client.ticket.update({
      where: { id },
      data: {
        estadoVenta: "CANCELADO",
        canceladoEn: new Date(),
        actualizadoPorId: audit.actorId,
        actualizadoPorNombre: audit.actorNombre,
        credentials: { updateMany: { where: { revocadoEn: null }, data: { revocadoEn: new Date() } } },
        history: { create: { tipo: "CANCELADO", actorId: audit.actorId, actorNombre: audit.actorNombre } },
      },
      include: { event: { select: eventSelect } },
    });
    return toEntity(row);
  }

  async reissue(projectId: string, id: string, secret: {
    tokenHash: string;
    tokenCiphertext: string;
    tokenIv: string;
    tokenTag: string;
  }) {
    const current = await this.findById(projectId, id);
    if (!current) return null;
    const audit = currentAuditWrite();
    const row = await this.client.ticket.update({
      where: { id },
      data: {
        actualizadoPorId: audit.actorId,
        actualizadoPorNombre: audit.actorNombre,
        credentials: {
          updateMany: { where: { revocadoEn: null }, data: { revocadoEn: new Date() } },
          create: secret,
        },
        history: { create: { tipo: "QR_REEMITIDO", actorId: audit.actorId, actorNombre: audit.actorNombre } },
      },
      include: { event: { select: eventSelect } },
    });
    return toEntity(row);
  }

  async getActiveCredential(projectId: string, id: string) {
    if (!(await this.findById(projectId, id))) return null;
    const credential = await this.client.ticketCredential.findFirst({
      where: { ticketId: id, revocadoEn: null },
      orderBy: { emitidoEn: "desc" },
      select: { tokenCiphertext: true, tokenIv: true, tokenTag: true },
    });
    if (!credential?.tokenCiphertext || !credential.tokenIv || !credential.tokenTag) return null;
    const audit = currentAuditWrite();
    await this.client.ticketEvent.create({ data: {
      ticketId: id,
      tipo: "QR_CONSULTADO",
      actorId: audit.actorId,
      actorNombre: audit.actorNombre,
    } });
    return {
      tokenCiphertext: credential.tokenCiphertext,
      tokenIv: credential.tokenIv,
      tokenTag: credential.tokenTag,
    };
  }

  async history(projectId: string, id: string) {
    if (!(await this.findById(projectId, id))) return null;
    const rows = await this.client.ticketEvent.findMany({ where: { ticketId: id }, orderBy: { createdAt: "desc" } });
    return rows.map(historyItem);
  }

  countByEvent(projectId: string, eventId: string) {
    return this.client.ticket.count({ where: { projectId, eventId } });
  }

  countActive(projectId: string, eventId: string) {
    return this.client.ticket.count({
      where: { projectId, eventId, estadoVenta: { in: [...activeStatuses] } },
    });
  }

  async validateAccess(projectId: string, tokenHash: string, origin: ScanOrigin) {
    return this.client.$transaction(async (transaction) => {
      // SCAT knows its terminals by MAC; only a terminal of that gateway's project is recorded.
      const terminal = origin.terminalMac
        ? await transaction.device.findFirst({
            where: { projectId, tipo: "TERMINAL", mac: origin.terminalMac },
            select: { id: true, door: { select: { nombre: true, zones: { select: { zoneId: true } } } } },
          })
        : null;
      const terminalId = terminal?.id ?? null;
      const scan = { gatewayId: origin.gatewayId, ...(origin.terminalMac ? { terminalMac: origin.terminalMac } : {}) };
      const locked = await transaction.$queryRaw<Array<{ ticket_id: string }>>`
        SELECT bc.boleto_id AS ticket_id
        FROM boleto_credenciales bc
        INNER JOIN boletos b ON b.id = bc.boleto_id
        WHERE bc.token_hash = ${tokenHash}
          AND bc.revocado_en IS NULL
          AND b.proyecto_id = ${projectId}::uuid
        FOR UPDATE OF b
      `;
      if (!locked.length) return null;
      const row = await transaction.ticket.findUniqueOrThrow({
        where: { id: locked[0].ticket_id },
        include: { event: { select: eventSelect } },
      });
      const ticket = toEntity(row);
      const audit = currentAuditWrite();
      const door = terminal?.door ? { nombre: terminal.door.nombre, zonaIds: terminal.door.zones.map((zone) => zone.zoneId) } : null;
      const message = accessRejection(ticket.values.estadoAcceso)
        ?? (doorAdmits(row.zoneId, door) ? null : wrongDoorMessage(row.zonaNombre, await doorsServing(transaction, projectId, row.zoneId!)));
      if (message) {
        await transaction.ticketEvent.create({ data: {
          ticketId: ticket.id,
          terminalId,
          tipo: "ACCESO_RECHAZADO",
          detalle: { motivo: message, ...scan },
          actorId: audit.actorId,
          actorNombre: audit.actorNombre,
        } });
        return { ticket, granted: false, message };
      }
      const usedAt = new Date();
      const updated = await transaction.ticket.update({
        where: { id: ticket.id },
        data: {
          usadoEn: usedAt,
          history: { create: {
            tipo: "ACCESO_CONCEDIDO",
            terminalId,
            detalle: scan,
            actorId: audit.actorId,
            actorNombre: audit.actorNombre,
          } },
        },
        include: { event: { select: eventSelect } },
      });
      return { ticket: toEntity(updated), granted: true, message: "Acceso concedido" };
    });
  }
}
