/**
 * Localidades: the zones of the venue an event opens. A localidad sells up to its own capacity,
 * or the whole zone when it has none, and never more than the zone holds now.
 */

export const MAX_LOCALITIES_PER_EVENT = 200;

/** What a localidad can hold: its capacity, capped by the zone's (blocked seats lower it). */
export const localityCapacity = (capacidad: number | null, capacidadZona: number): number =>
  capacidad === null ? capacidadZona : Math.min(capacidad, capacidadZona);

type LocalityLoad = { capacidad: number | null; capacidadZona: number; aVenta: boolean };

/**
 * The event's capacity from its localidades: the sum of all of them, or of those on sale only
 * (what still admits new tickets). null when the event has no localidades.
 */
export const capacityFromLocalities = (localities: LocalityLoad[], onlyOnSale = false): number | null => {
  if (localities.length === 0) return null;
  return localities
    .filter((locality) => !onlyOnSale || locality.aVenta)
    .reduce((sum, locality) => sum + localityCapacity(locality.capacidad, locality.capacidadZona), 0);
};

export type WantedLocality = { zonaId: string; capacidad: number | null; aVenta: boolean };
export type LocalityZone = { id: string; nombre: string; capacidad: number };
export type CurrentLocality = { zonaId: string; nombre: string; boletos: number };
export type LocalityProblem = { status: 400 | 409; message: string };

const tickets = (count: number) => `${count} boleto${count === 1 ? "" : "s"}`;

/**
 * Checks the new set of localidades of an event before saving it:
 * - every zone belongs to the project, and no localidad asks for more than its zone has (400);
 * - a localidad with tickets is not removed nor left below them, and all the localidades together
 *   still hold every active ticket of the event (409). Closing a sale never loses tickets.
 */
export const validateLocalities = (
  wanted: WantedLocality[],
  zones: LocalityZone[],
  current: CurrentLocality[],
  activeTickets: number,
): LocalityProblem | null => {
  const byId = new Map(zones.map((zone) => [zone.id, zone]));
  if (wanted.some((locality) => !byId.has(locality.zonaId))) {
    return { status: 400, message: "Todas las zonas deben ser del recinto del proyecto" };
  }
  for (const locality of wanted) {
    const zone = byId.get(locality.zonaId)!;
    if (locality.capacidad !== null && locality.capacidad > zone.capacidad) {
      return { status: 400, message: `${zone.nombre} tiene ${zone.capacidad} lugares: su capacidad no puede pasar de ahí` };
    }
  }
  const kept = new Map(wanted.map((locality) => [locality.zonaId, locality]));
  for (const locality of current) {
    const next = kept.get(locality.zonaId);
    if (!next && locality.boletos > 0) {
      return { status: 409, message: `${locality.nombre} ya tiene ${tickets(locality.boletos)}: no se puede quitar; cierra su venta` };
    }
    if (next && next.capacidad !== null && next.capacidad < locality.boletos) {
      return { status: 409, message: `${locality.nombre} tiene ${tickets(locality.boletos)}: su capacidad no puede ser menor` };
    }
  }
  if (wanted.length > 0) {
    const total = capacityFromLocalities(
      wanted.map((locality) => ({ ...locality, capacidadZona: byId.get(locality.zonaId)!.capacidad })),
    )!;
    if (total < activeTickets) {
      return { status: 409, message: `El evento tiene ${tickets(activeTickets)} y sus localidades suman ${total} lugares` };
    }
  }
  return null;
};
