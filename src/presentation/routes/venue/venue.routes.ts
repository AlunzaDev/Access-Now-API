import { Router } from "express";
import type { AuthMiddleware } from "../../../api/middlewares";
import { buildVenueController } from "../../dependencies";

/** /api/proyectos/:proyectoId/recinto: reading needs any related module; changes need `projects`. */
export class VenueRoutes {
  static routes(auth: AuthMiddleware): Router {
    const router = Router({ mergeParams: true });
    const controller = buildVenueController();
    const read = auth.requireModules("projects", "scanners", "events", "tickets");
    const write = auth.requireModules("projects");
    router.use(auth.requireAuth, auth.requireProjectAccess());

    router.get("/", read, controller.getLayout);
    router.get("/secciones/:id/mapa", read, controller.getSectionMap);

    router.post("/puertas", write, controller.createDoor);
    router.patch("/puertas/:id", write, controller.updateDoor);
    router.delete("/puertas/:id", write, controller.deleteDoor);

    router.post("/zonas", write, controller.createZone);
    router.patch("/zonas/:id", write, controller.updateZone);
    router.delete("/zonas/:id", write, controller.deleteZone);

    router.post("/zonas/:zonaId/secciones", write, controller.createSection);
    router.patch("/secciones/:id", write, controller.updateSection);
    router.delete("/secciones/:id", write, controller.deleteSection);

    router.post("/secciones/:seccionId/filas", write, controller.createRow);
    router.post("/secciones/:seccionId/filas/generar", write, controller.generateRows);
    router.patch("/filas/:id", write, controller.updateRow);
    router.delete("/filas/:id", write, controller.deleteRow);

    router.post("/filas/:filaId/asientos", write, controller.createSeat);
    router.post("/filas/:filaId/asientos/agregar", write, controller.addSeats);
    router.post("/asientos/estado", write, controller.setSeatsState);
    router.post("/asientos/eliminar", write, controller.deleteSeats);
    router.patch("/asientos/:id", write, controller.updateSeat);
    router.delete("/asientos/:id", write, controller.deleteSeat);
    return router;
  }
}
