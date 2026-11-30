import type { Page, PageRequest } from "../../dtos/shared/pagination";
import type { TicketValues } from "../../dtos/ticket/ticket.dto";
import type { TicketEntity, TicketHistoryItem } from "../../entities/ticket/ticket.entity";
import type { TicketSaleStatus } from "../../policies/ticket/ticket-policy";
import type { TicketPlacement } from "../../policies/ticket/ticket-placement-policy";

export type TicketListFilters = {
  projectId: string;
  eventId?: string;
  estadoVenta?: TicketSaleStatus;
  /** Tickets of one localidad. */
  zonaId?: string;
  buscar?: string;
};

/** The free seats of one section for an event, to pick one. */
export type FreeSeats = {
  seccion: { id: string; nombre: string };
  zona: { id: string; nombre: string };
  filas: Array<{ id: string; nombre: string; asientos: Array<{ id: string; nombre: string }> }>;
};

export type EncryptedTicketToken = { tokenCiphertext: string; tokenIv: string; tokenTag: string };
export type NewTicketSecret = EncryptedTicketToken & { token: string; tokenHash: string; folio: string };
export type TicketValidation = { ticket: TicketEntity; granted: boolean; message: string };

/** Where a scan happened: the gateway that asked and, if it says, the terminal (by MAC). */
export type ScanOrigin = { gatewayId: string; terminalMac?: string };

export interface TicketDatasource {
  create(projectId: string, eventId: string, values: TicketValues, secret: NewTicketSecret, placement: TicketPlacement): Promise<TicketEntity>;
  createBatch(projectId: string, eventId: string, secrets: NewTicketSecret[], placement: TicketPlacement): Promise<TicketEntity[]>;
  /** Moves a ticket to another localidad or seat of its event (under the event lock). */
  move(projectId: string, id: string, placement: TicketPlacement): Promise<TicketEntity | null>;
  /** Free seats of a section of a numbered localidad of the event; null if it is not one. */
  freeSeats(projectId: string, eventId: string, sectionId: string): Promise<FreeSeats | null>;
  list(filters: TicketListFilters, page: PageRequest): Promise<Page<TicketEntity>>;
  findById(projectId: string, id: string): Promise<TicketEntity | null>;
  update(projectId: string, id: string, values: Partial<TicketValues>): Promise<TicketEntity | null>;
  cancel(projectId: string, id: string): Promise<TicketEntity | null>;
  reissue(projectId: string, id: string, secret: EncryptedTicketToken & { tokenHash: string }): Promise<TicketEntity | null>;
  getActiveCredential(projectId: string, id: string): Promise<EncryptedTicketToken | null>;
  history(projectId: string, id: string): Promise<TicketHistoryItem[] | null>;
  countActive(projectId: string, eventId: string): Promise<number>;
  /** Every ticket of the event, cancelled ones included (they keep history). */
  countByEvent(projectId: string, eventId: string): Promise<number>;
  /** Consumes a valid ticket atomically; null when no active QR has that hash in the project. */
  validateAccess(projectId: string, tokenHash: string, origin: ScanOrigin): Promise<TicketValidation | null>;
}
