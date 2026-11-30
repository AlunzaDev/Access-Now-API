import type { EventValues } from "../../dtos/event/event.dto";
import type { Page, PageRequest } from "../../dtos/shared/pagination";
import type { EventEntity } from "../../entities/event/event.entity";
import type { EventLocality } from "../../entities/event/event-locality.entity";
import type { LocalityZone, WantedLocality } from "../../policies/event/event-locality-policy";

export type EventListFilters = { projectId: string; buscar?: string; estado?: boolean };

export interface EventDatasource {
  create(projectId: string, values: EventValues): Promise<EventEntity>;
  list(filters: EventListFilters, page: PageRequest): Promise<Page<EventEntity>>;
  findById(projectId: string, id: string): Promise<EventEntity | null>;
  update(projectId: string, id: string, values: Partial<EventValues>): Promise<EventEntity | null>;
  delete(projectId: string, id: string): Promise<EventEntity | null>;

  localities(eventId: string): Promise<EventLocality[]>;
  /** The project's zones among `ids`, with what each holds now. */
  zoneCapacities(projectId: string, ids: string[]): Promise<LocalityZone[]>;
  /** Replaces the event's localidades in one transaction (keeps who created the ones that stay). */
  replaceLocalities(eventId: string, localities: WantedLocality[]): Promise<void>;
}
