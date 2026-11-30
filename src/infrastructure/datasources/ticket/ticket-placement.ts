import { CustomError } from "../../../domain/errors/custom.error";
import {
  placementProblem,
  type TicketLocation,
  type TicketPlacement,
} from "../../../domain/policies/ticket/ticket-placement-policy";
import { CAPACITY_SALE_STATUSES } from "../../../domain/policies/ticket/ticket-policy";
import type { Prisma } from "../../../generated/prisma/client";
import { localityRows } from "../event/event-locality.queries";

type Sql = Pick<Prisma.TransactionClient, "$queryRaw">;

type SeatRow = { id: string; nombre: string; fila_id: string; fila: string; seccion_id: string; seccion: string };

/**
 * Free seats of a zone (optionally of one section) for an event, in display order: active seat,
 * row and section, and no active ticket of the event on it.
 */
export const freeSeats = (sql: Sql, eventId: string, zoneId: string, sectionId: string | null, limit: number | null) =>
  sql.$queryRaw<SeatRow[]>`
    SELECT a.id, a.nombre, f.id AS fila_id, f.nombre AS fila, s.id AS seccion_id, s.nombre AS seccion
    FROM proyecto_asientos a
    JOIN proyecto_filas f ON f.id = a.fila_id
    JOIN proyecto_secciones s ON s.id = f.seccion_id
    WHERE s.zona_id = ${zoneId}::uuid
      AND (${sectionId}::uuid IS NULL OR s.id = ${sectionId}::uuid)
      AND a.estado AND f.estado AND s.estado
      AND NOT EXISTS (
        SELECT 1 FROM boletos b
        WHERE b.evento_id = ${eventId}::uuid AND b.asiento_id = a.id
          AND b.estado_venta::text = ANY(${[...CAPACITY_SALE_STATUSES]})
      )
    ORDER BY s.orden, s.nombre, f.orden, f.nombre, a.orden, a.nombre
    LIMIT ${limit}
  `;

type SeatPlace = SeatRow & { zona_id: string; activo: boolean; ocupado: boolean };

const seatPlace = async (sql: Sql, eventId: string, seatId: string): Promise<SeatPlace | null> => {
  const rows = await sql.$queryRaw<SeatPlace[]>`
    SELECT a.id, a.nombre, f.id AS fila_id, f.nombre AS fila, s.id AS seccion_id, s.nombre AS seccion, s.zona_id,
           (a.estado AND f.estado AND s.estado) AS activo,
           EXISTS (
             SELECT 1 FROM boletos b
             WHERE b.evento_id = ${eventId}::uuid AND b.asiento_id = a.id
               AND b.estado_venta::text = ANY(${[...CAPACITY_SALE_STATUSES]})
           ) AS ocupado
    FROM proyecto_asientos a
    JOIN proyecto_filas f ON f.id = a.fila_id
    JOIN proyecto_secciones s ON s.id = f.seccion_id
    WHERE a.id = ${seatId}::uuid
  `;
  return rows[0] ?? null;
};

const sectionZone = async (sql: Sql, sectionId: string) => {
  const rows = await sql.$queryRaw<Array<{ zona_id: string }>>`SELECT zona_id FROM proyecto_secciones WHERE id = ${sectionId}::uuid`;
  return rows[0]?.zona_id ?? null;
};

/** A ticket being moved: it does not compete with itself for its current zone or seat. */
export type MovingTicket = { zoneId: string | null; seatId: string | null };

/**
 * Where `count` new tickets of an event go, under the caller's event lock. Returns one location
 * per ticket, or nulls when the event has no localidades (then only its manual capacity applies,
 * checked by the caller). Throws 400/409 with a message people can read.
 */
export const placeTickets = async (
  sql: Sql,
  eventId: string,
  placement: TicketPlacement,
  count: number,
  moving?: MovingTicket,
): Promise<Array<TicketLocation | null>> => {
  const localities = await localityRows(sql, [eventId]);
  const sameZone = moving?.zoneId && moving.zoneId === placement.zonaId ? 1 : 0;
  const problem = placementProblem(
    localities.map((locality) => ({
      zonaId: locality.zonaId,
      nombre: locality.zona.nombre,
      tipo: locality.zona.tipo,
      aVenta: locality.aVenta,
      capacidadEfectiva: locality.capacidadEfectiva,
      boletos: locality.boletos,
    })),
    placement,
    count,
    sameZone,
  );
  if (problem) throw problem.status === 400 ? CustomError.badRequest(problem.message) : CustomError.conflict(problem.message);
  if (localities.length === 0) return Array.from({ length: count }, () => null);

  const locality = localities.find((item) => item.zonaId === placement.zonaId)!;
  const zone = locality.zona.nombre;
  if (locality.zona.tipo === "GENERAL") {
    return Array.from({ length: count }, () => ({
      zoneId: locality.zonaId, seatId: null, zonaNombre: zone, seccionNombre: "", filaNombre: "", asientoNombre: "",
    }));
  }

  let seats: SeatRow[];
  if (placement.asientoId) {
    const seat = await seatPlace(sql, eventId, placement.asientoId);
    if (!seat || seat.zona_id !== locality.zonaId) throw CustomError.badRequest(`El asiento no es de ${zone}`);
    if (!seat.activo) throw CustomError.conflict(`El asiento ${seat.fila}-${seat.nombre} está bloqueado`);
    if (seat.ocupado && seat.id !== moving?.seatId) {
      throw CustomError.conflict(`El asiento ${seat.fila}-${seat.nombre} ya está ocupado en este evento`);
    }
    seats = [seat];
  } else {
    if (placement.seccionId && (await sectionZone(sql, placement.seccionId)) !== locality.zonaId) {
      throw CustomError.badRequest(`La sección no es de ${zone}`);
    }
    seats = await freeSeats(sql, eventId, locality.zonaId, placement.seccionId ?? null, count);
    if (seats.length < count) {
      const where = placement.seccionId && seats[0] ? ` en la sección ${seats[0].seccion}` : placement.seccionId ? " en esa sección" : ` en ${zone}`;
      throw CustomError.conflict(`Solo quedan ${seats.length} asiento${seats.length === 1 ? "" : "s"} libre${seats.length === 1 ? "" : "s"}${where}`);
    }
  }
  return seats.map((seat) => ({
    zoneId: locality.zonaId,
    seatId: seat.id,
    zonaNombre: zone,
    seccionNombre: seat.seccion,
    filaNombre: seat.fila,
    asientoNombre: seat.nombre,
  }));
};
