/**
 * Which door a ticket may enter by: a terminal belongs to a door, the door lets some zones in,
 * and the ticket has a zone (its localidad). The same rule runs in the API (online) and in SCAT
 * (offline, with the catalog).
 */

/** The door of the terminal that scanned; null when the scan names no known terminal. */
export type ScanDoor = { nombre: string; zonaIds: string[] };

/**
 * Whether the door lets the ticket's zone in. Without a zone (event without localidades), without
 * a known terminal or with a door that lists no zones there is nothing to restrict.
 */
export const doorAdmits = (ticketZoneId: string | null, door: ScanDoor | null): boolean =>
  !ticketZoneId || !door || door.zonaIds.length === 0 || door.zonaIds.includes(ticketZoneId);

/** What the terminal shows when the zone does not enter by that door. */
export const wrongDoorMessage = (zoneName: string, doorsForZone: string[]): string => {
  const zone = zoneName || "otra zona";
  if (doorsForZone.length === 0) return `Boleto de ${zone}: ninguna puerta le da acceso`;
  const doors = doorsForZone.length === 1
    ? doorsForZone[0]
    : `${doorsForZone.slice(0, -1).join(", ")} o ${doorsForZone[doorsForZone.length - 1]}`;
  return `Boleto de ${zone}: entra por ${doors}`;
};
