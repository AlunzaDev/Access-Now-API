import type { Request, Response } from "express";
import { ErrorService } from "../../../api/middlewares/errors/error-handler";
import type { VenueService } from "../../../application/services/venue/venue.service";
import {
  readAddSeats,
  readDoor,
  readGenerateRows,
  readRowOrSeat,
  readSeatBatch,
  readSection,
  readZone,
} from "../../../domain/dtos/venue/venue.dto";
import { bodyOf, routeParam } from "../shared/route-params";

type Handler = (req: Request) => Promise<unknown>;

/** Runs a handler with the API's error contract; `status` for creations. */
const handle = (handler: Handler, status = 200) => async (req: Request, res: Response) => {
  try {
    return res.status(status).json(await handler(req));
  } catch (error) {
    return ErrorService.handleApiError(error, res);
  }
};

/** Rejects a bad body with 400 before calling the service. */
const withBody = <T>(read: (body: Record<string, unknown>) => [string?, T?], next: (req: Request, values: T) => Promise<unknown>, status = 200) =>
  async (req: Request, res: Response) => {
    const [error, values] = read(bodyOf(req));
    if (error) return ErrorService.send(res, 400, error);
    return handle((request) => next(request, values as T), status)(req, res);
  };

const project = (req: Request) => routeParam(req, "proyectoId");
const id = (req: Request) => routeParam(req, "id");

export class VenueController {
  constructor(private readonly service: VenueService) {}

  getLayout = handle((req) => this.service.getLayout(project(req)));
  getSectionMap = handle((req) => this.service.getSectionMap(project(req), id(req)));

  createDoor = withBody((body) => readDoor(body, false), (req, values) =>
    this.service.createDoor(project(req), { ...values, nombre: values.nombre! }), 201);
  updateDoor = withBody((body) => readDoor(body, true), (req, values) => this.service.updateDoor(project(req), id(req), values));
  deleteDoor = handle((req) => this.service.deleteDoor(project(req), id(req)));

  createZone = withBody((body) => readZone(body, false), (req, values) =>
    this.service.createZone(project(req), { ...values, nombre: values.nombre! }), 201);
  updateZone = withBody((body) => readZone(body, true), (req, values) => this.service.updateZone(project(req), id(req), values));
  deleteZone = handle((req) => this.service.deleteZone(project(req), id(req)));

  createSection = withBody((body) => readSection(body, false), (req, values) =>
    this.service.createSection(project(req), routeParam(req, "zonaId"), { ...values, nombre: values.nombre! }), 201);
  updateSection = withBody((body) => readSection(body, true), (req, values) =>
    this.service.updateSection(project(req), id(req), values));
  deleteSection = handle((req) => this.service.deleteSection(project(req), id(req)));

  createRow = withBody((body) => readRowOrSeat(body, false), (req, values) =>
    this.service.createRow(project(req), routeParam(req, "seccionId"), { ...values, nombre: values.nombre! }), 201);
  generateRows = withBody(readGenerateRows, (req, values) =>
    this.service.generateRows(project(req), routeParam(req, "seccionId"), values), 201);
  updateRow = withBody((body) => readRowOrSeat(body, true), (req, values) => this.service.updateRow(project(req), id(req), values));
  deleteRow = handle((req) => this.service.deleteRow(project(req), id(req)));

  createSeat = withBody((body) => readRowOrSeat(body, false), (req, values) =>
    this.service.createSeat(project(req), routeParam(req, "filaId"), { ...values, nombre: values.nombre! }), 201);
  addSeats = withBody(readAddSeats, (req, values) => this.service.addSeats(project(req), routeParam(req, "filaId"), values), 201);
  updateSeat = withBody((body) => readRowOrSeat(body, true), (req, values) => this.service.updateSeat(project(req), id(req), values));
  deleteSeat = handle((req) => this.service.deleteSeat(project(req), id(req)));
  setSeatsState = withBody((body) => readSeatBatch(body, true), (req, values) =>
    this.service.setSeatsState(project(req), values.ids, values.estado!));
  deleteSeats = withBody((body) => readSeatBatch(body, false), (req, values) => this.service.deleteSeats(project(req), values.ids));
}
