import type { EventLocality } from "../../../domain/entities/event/event-locality.entity";
import { localityCapacity } from "../../../domain/policies/event/event-locality-policy";
import { CAPACITY_SALE_STATUSES } from "../../../domain/policies/ticket/ticket-policy";
import type { VenueZoneType } from "../../../domain/policies/venue/venue-policy";
import { Prisma } from "../../../generated/prisma/client";

/** Anything that runs raw SQL: the client or a transaction. */
type Sql = Pick<Prisma.TransactionClient, "$queryRaw">;

/**
 * What a zone holds now, the same rule as the venue overview: nothing when inactive, its cupo
 * when GENERAL, and its available seats (seat, row and section active) when NUMERADA.
 */
const ZONE_CAPACITY = Prisma.raw(`
  CASE
    WHEN NOT z.estado THEN 0
    WHEN z.tipo = 'GENERAL' THEN COALESCE(z.capacidad, 0)
    ELSE (
      SELECT COUNT(*) FROM proyecto_secciones s
      JOIN proyecto_filas f ON f.seccion_id = s.id
      JOIN proyecto_asientos a ON a.fila_id = f.id
      WHERE s.zona_id = z.id AND s.estado AND f.estado AND a.estado
    )
  END`);

type LocalityRow = {
  evento_id: string;
  zona_id: string;
  capacidad: number | null;
  a_venta: boolean;
  nombre: string;
  clave: string;
  color: string;
  tipo: VenueZoneType;
  zona_estado: boolean;
  capacidad_zona: number;
  boletos: number;
  created_at: Date;
  updated_at: Date;
  creado_por_id: string | null;
  creado_por_nombre: string;
  actualizado_por_id: string | null;
  actualizado_por_nombre: string;
};

/** The localidades of some events, with what their zones hold and their active tickets. */
export const localityRows = async (sql: Sql, eventIds: string[]): Promise<Array<EventLocality & { eventoId: string }>> => {
  if (eventIds.length === 0) return [];
  const rows = await sql.$queryRaw<LocalityRow[]>`
    SELECT ez.evento_id, ez.zona_id, ez.capacidad, ez.a_venta,
           z.nombre, z.clave, z.color, z.tipo::text AS tipo, z.estado AS zona_estado,
           (${ZONE_CAPACITY})::int AS capacidad_zona,
           (SELECT COUNT(*) FROM boletos b
             WHERE b.evento_id = ez.evento_id AND b.zona_id = ez.zona_id
               AND b.estado_venta::text = ANY(${[...CAPACITY_SALE_STATUSES]}))::int AS boletos,
           ez.created_at, ez.updated_at, ez.creado_por_id, ez.creado_por_nombre,
           ez.actualizado_por_id, ez.actualizado_por_nombre
    FROM evento_zonas ez
    JOIN proyecto_zonas z ON z.id = ez.zona_id
    WHERE ez.evento_id = ANY(${eventIds}::uuid[])
    ORDER BY z.orden, z.nombre
  `;
  return rows.map((row) => ({
    eventoId: row.evento_id,
    zonaId: row.zona_id,
    zona: { nombre: row.nombre, clave: row.clave, color: row.color, tipo: row.tipo, estado: row.zona_estado },
    capacidadZona: row.capacidad_zona,
    capacidad: row.capacidad,
    capacidadEfectiva: localityCapacity(row.capacidad, row.capacidad_zona),
    aVenta: row.a_venta,
    boletos: row.boletos,
    creadoEn: row.created_at.getTime(),
    actualizadoEn: row.updated_at.getTime(),
    creadoPor: { id: row.creado_por_id, nombre: row.creado_por_nombre },
    actualizadoPor: { id: row.actualizado_por_id, nombre: row.actualizado_por_nombre },
  }));
};

/** The project's zones among `ids` with what each holds now. */
export const zoneCapacities = async (sql: Sql, projectId: string, ids: string[]) => {
  if (ids.length === 0) return [];
  return sql.$queryRaw<Array<{ id: string; nombre: string; capacidad: number }>>`
    SELECT z.id, z.nombre, (${ZONE_CAPACITY})::int AS capacidad
    FROM proyecto_zonas z
    WHERE z.proyecto_id = ${projectId}::uuid AND z.id = ANY(${ids}::uuid[])
  `;
};
