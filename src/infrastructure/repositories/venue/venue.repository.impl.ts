import type { VenueDatasource } from "../../../domain/datasources/venue/venue.datasource";
import type { VenueRepository } from "../../../domain/repository/venue/venue.repository";

export class VenueRepositoryImpl implements VenueRepository {
  constructor(private readonly datasource: VenueDatasource) {}

  getLayout: VenueRepository["getLayout"] = (...args) => this.datasource.getLayout(...args);
  getSectionMap: VenueRepository["getSectionMap"] = (...args) => this.datasource.getSectionMap(...args);
  findDoor: VenueRepository["findDoor"] = (...args) => this.datasource.findDoor(...args);
  createDoor: VenueRepository["createDoor"] = (...args) => this.datasource.createDoor(...args);
  updateDoor: VenueRepository["updateDoor"] = (...args) => this.datasource.updateDoor(...args);
  deleteDoor: VenueRepository["deleteDoor"] = (...args) => this.datasource.deleteDoor(...args);
  zonesInProject: VenueRepository["zonesInProject"] = (...args) => this.datasource.zonesInProject(...args);
  findZone: VenueRepository["findZone"] = (...args) => this.datasource.findZone(...args);
  zoneKeys: VenueRepository["zoneKeys"] = (...args) => this.datasource.zoneKeys(...args);
  createZone: VenueRepository["createZone"] = (...args) => this.datasource.createZone(...args);
  updateZone: VenueRepository["updateZone"] = (...args) => this.datasource.updateZone(...args);
  deleteZone: VenueRepository["deleteZone"] = (...args) => this.datasource.deleteZone(...args);
  findSection: VenueRepository["findSection"] = (...args) => this.datasource.findSection(...args);
  createSection: VenueRepository["createSection"] = (...args) => this.datasource.createSection(...args);
  updateSection: VenueRepository["updateSection"] = (...args) => this.datasource.updateSection(...args);
  deleteSection: VenueRepository["deleteSection"] = (...args) => this.datasource.deleteSection(...args);
  sectionRows: VenueRepository["sectionRows"] = (...args) => this.datasource.sectionRows(...args);
  findRow: VenueRepository["findRow"] = (...args) => this.datasource.findRow(...args);
  createRows: VenueRepository["createRows"] = (...args) => this.datasource.createRows(...args);
  updateRow: VenueRepository["updateRow"] = (...args) => this.datasource.updateRow(...args);
  deleteRow: VenueRepository["deleteRow"] = (...args) => this.datasource.deleteRow(...args);
  addSeats: VenueRepository["addSeats"] = (...args) => this.datasource.addSeats(...args);
  findSeat: VenueRepository["findSeat"] = (...args) => this.datasource.findSeat(...args);
  updateSeat: VenueRepository["updateSeat"] = (...args) => this.datasource.updateSeat(...args);
  seatsInProject: VenueRepository["seatsInProject"] = (...args) => this.datasource.seatsInProject(...args);
  setSeatsState: VenueRepository["setSeatsState"] = (...args) => this.datasource.setSeatsState(...args);
  deleteSeats: VenueRepository["deleteSeats"] = (...args) => this.datasource.deleteSeats(...args);
  ticketsOf: VenueRepository["ticketsOf"] = (...args) => this.datasource.ticketsOf(...args);
  seatsWithTickets: VenueRepository["seatsWithTickets"] = (...args) => this.datasource.seatsWithTickets(...args);
  terminalsOfDoor: VenueRepository["terminalsOfDoor"] = (...args) => this.datasource.terminalsOfDoor(...args);
}
