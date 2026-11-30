import { randomUUID } from "node:crypto";
import express from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ErrorService } from "../../src/api/middlewares/errors/error-handler";
import { bcryptPlugin } from "../../src/config/plugins/bcrypt.plugin";
import { PostgresDatabase } from "../../src/infrastructure/prisma/postgres.database";
import { AppRoutes } from "../../src/presentation/routes/routes";

type Json = Record<string, any>;

const db = () => PostgresDatabase.client;
const tag = `ubi-${randomUUID().slice(0, 8)}`;
const password = "Secreta123";
let server: Server;
let baseUrl = "";
let token = "";
const ids = { project: "", event: "", plain: "", pista: "", pref: "", s101: "", s102: "", other: "" };
const seat: Record<string, string> = {};

const call = async (method: string, path: string, body?: unknown) => {
  const response = await fetch(`${baseUrl}/api/proyectos/${ids.project}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: (await response.json()) as Json };
};
const ticket = (body: Json) => call("POST", "/boletos", { eventoId: ids.event, ...body });
const batch = (body: Json) => call("POST", "/boletos/lote", { eventoId: ids.event, ...body });

const seats = async (sectionId: string, rows: Record<string, number>, blocked: string[] = []) => {
  for (const [rowName, count] of Object.entries(rows)) {
    const row = await db().venueRow.create({ data: { sectionId, nombre: rowName, orden: rowName.charCodeAt(0) } });
    for (let number = 1; number <= count; number += 1) {
      const key = `${sectionId === ids.s101 ? "101" : "102"}-${rowName}${number}`;
      seat[key] = (await db().venueSeat.create({
        data: { rowId: row.id, nombre: String(number), orden: number, estado: !blocked.includes(key) },
      })).id;
    }
  }
};

describe("ubicación del boleto", () => {
  beforeAll(async () => {
    await PostgresDatabase.connect({ databaseUrl: process.env.DATABASE_URL!, poolMax: 6 });
    await db().user.create({
      data: { nombre: "Super", apellido: tag, correo: `super-${tag}@example.test`, rol: "SUPER_ROLE", password: bcryptPlugin.hash(password) },
    });
    ids.project = (await db().project.create({ data: { nombre: tag, clave: tag.toUpperCase() } })).id;
    ids.pista = (await db().venueZone.create({
      data: { projectId: ids.project, nombre: "Pista", clave: "PISTA", tipo: "GENERAL", capacidad: 3 },
    })).id;
    ids.pref = (await db().venueZone.create({ data: { projectId: ids.project, nombre: "Preferente", clave: "PREF", tipo: "NUMERADA" } })).id;
    ids.other = (await db().venueZone.create({ data: { projectId: ids.project, nombre: "Palco", clave: "PALCO", tipo: "NUMERADA" } })).id;
    ids.s101 = (await db().venueSection.create({ data: { zoneId: ids.pref, nombre: "101", orden: 1 } })).id;
    ids.s102 = (await db().venueSection.create({ data: { zoneId: ids.pref, nombre: "102", orden: 2 } })).id;
    await seats(ids.s101, { A: 3, B: 2 }, ["101-B1"]);
    await seats(ids.s102, { A: 2 });
    const palcoSection = await db().venueSection.create({ data: { zoneId: ids.other, nombre: "P1" } });
    const palcoRow = await db().venueRow.create({ data: { sectionId: palcoSection.id, nombre: "A" } });
    seat.palco = (await db().venueSeat.create({ data: { rowId: palcoRow.id, nombre: "1", orden: 1 } })).id;

    const dates = { fechaInicio: new Date(), fechaFin: new Date(), horaInicio: "00:00", horaFin: "23:59" };
    ids.event = (await db().event.create({ data: { projectId: ids.project, nombre: tag, ...dates } })).id;
    ids.plain = (await db().event.create({ data: { projectId: ids.project, nombre: `${tag}-sin`, ...dates } })).id;
    await db().eventZone.createMany({ data: [{ eventId: ids.event, zoneId: ids.pista }, { eventId: ids.event, zoneId: ids.pref }] });

    const app = express();
    app.use(express.json());
    app.use(AppRoutes.routes);
    app.use(ErrorService.middleware);
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ correo: `super-${tag}@example.test`, password }),
    });
    token = ((await login.json()) as Json).token;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    await db().ticket.deleteMany({ where: { projectId: ids.project } });
    await db().event.deleteMany({ where: { projectId: ids.project } });
    await db().project.deleteMany({ where: { id: ids.project } });
    await db().user.deleteMany({ where: { apellido: tag } });
    await PostgresDatabase.disconnect();
  });

  it("keeps events without localidades as they were", async () => {
    const plain = await call("POST", "/boletos", { eventoId: ids.plain });
    expect(plain).toMatchObject({ status: 201, body: { ubicacion: null } });
    expect((await call("POST", "/boletos", { eventoId: ids.plain, zonaId: ids.pista })).status).toBe(400);
  });

  it("places tickets in general and numbered localidades", async () => {
    expect(await ticket({})).toMatchObject({ status: 400, body: { message: "Elige la localidad del boleto ('zonaId')" } });
    expect((await ticket({ zonaId: ids.other })).status).toBe(400);
    expect((await ticket({ zonaId: ids.pista, asientoId: seat["101-A1"] })).status).toBe(400);

    const general = await ticket({ zonaId: ids.pista });
    expect(general.body.ubicacion).toMatchObject({ zonaId: ids.pista, asientoId: null, texto: "Pista" });

    const auto = await ticket({ zonaId: ids.pref });
    expect(auto.body.ubicacion).toMatchObject({ asientoId: seat["101-A1"], texto: "Preferente · Sección 101 · Fila A · Asiento 1" });
    const chosen = await ticket({ zonaId: ids.pref, asientoId: seat["101-A3"] });
    expect(chosen.body.ubicacion.texto).toBe("Preferente · Sección 101 · Fila A · Asiento 3");

    expect(await ticket({ zonaId: ids.pref, asientoId: seat["101-A3"] })).toMatchObject({
      status: 409, body: { message: "El asiento A-3 ya está ocupado en este evento" },
    });
    expect((await ticket({ zonaId: ids.pref, asientoId: seat["101-B1"] })).status).toBe(409);
    expect((await ticket({ zonaId: ids.pref, asientoId: seat.palco })).status).toBe(400);
  });

  it("assigns seats in batches, all or nothing, and counts the general cupo", async () => {
    expect(await batch({ cantidad: 3, zonaId: ids.pref, seccionId: ids.s101 })).toMatchObject({
      status: 409, body: { message: "Solo quedan 2 asientos libres en la sección 101" },
    });
    const two = await batch({ cantidad: 2, zonaId: ids.pref, seccionId: ids.s101 });
    expect(two.status).toBe(201);
    expect(two.body.items.map((item: Json) => item.ubicacion.texto)).toEqual([
      "Preferente · Sección 101 · Fila A · Asiento 2",
      "Preferente · Sección 101 · Fila B · Asiento 2",
    ]);

    expect((await batch({ cantidad: 2, zonaId: ids.pista })).status).toBe(201);
    expect(await batch({ cantidad: 1, zonaId: ids.pista })).toMatchObject({ status: 409, body: { message: "Pista permite 0 boletos más" } });
  });

  it("lists free seats, frees cancelled ones and moves tickets with history", async () => {
    const free = await call("GET", `/boletos/asientos-libres?eventoId=${ids.event}&seccionId=${ids.s102}`);
    expect(free.body.filas).toEqual([expect.objectContaining({ nombre: "A", asientos: [expect.objectContaining({ nombre: "1" }), expect.objectContaining({ nombre: "2" })] })]);
    expect((await call("GET", `/boletos/asientos-libres?eventoId=${ids.event}&seccionId=${ids.s101}`)).body.filas).toEqual([]);

    const holder = (await call("GET", `/boletos?eventoId=${ids.event}&zonaId=${ids.pref}&limite=50`)).body.items
      .find((item: Json) => item.ubicacion.asientoId === seat["101-A3"]);
    await call("DELETE", `/boletos/${holder.id}`);
    expect((await ticket({ zonaId: ids.pref, asientoId: seat["101-A3"] })).status).toBe(201);

    const moving = (await ticket({ zonaId: ids.pref, seccionId: ids.s102 })).body;
    expect(moving.ubicacion.texto).toBe("Preferente · Sección 102 · Fila A · Asiento 1");
    const moved = await call("PATCH", `/boletos/${moving.id}/ubicacion`, { zonaId: ids.pref, asientoId: seat["102-A2"] });
    expect(moved.body.ubicacion.texto).toBe("Preferente · Sección 102 · Fila A · Asiento 2");
    const history = (await call("GET", `/boletos/${moving.id}`)).body.historial;
    expect(history).toEqual(expect.arrayContaining([
      expect.objectContaining({ tipo: "UBICACION_CAMBIADA", detalle: { de: "Preferente · Sección 102 · Fila A · Asiento 1", a: "Preferente · Sección 102 · Fila A · Asiento 2" } }),
    ]));
    expect((await call("GET", `/boletos?eventoId=${ids.event}&zonaId=${ids.pista}`)).body.total).toBe(3);
  });

  it("sells a seat once even when two sales arrive together", async () => {
    await db().venueSeat.update({ where: { id: seat["101-B1"] }, data: { estado: true } });
    const results = await Promise.all([1, 2, 3].map(() => ticket({ zonaId: ids.pref, asientoId: seat["101-B1"] })));
    expect(results.map((result) => result.status).sort()).toEqual([201, 409, 409]);
  });

  it("is enforced by the database even when the API is bypassed", async () => {
    const base = { projectId: ids.project, eventId: ids.event };
    await expect(db().ticket.create({ data: { ...base, folio: `${tag}-x1`, zoneId: ids.pref } })).rejects.toThrow();
    await expect(db().ticket.create({ data: { ...base, folio: `${tag}-x2`, zoneId: ids.other, seatId: seat.palco } })).rejects.toThrow();
    await expect(db().ticket.create({ data: { ...base, folio: `${tag}-x3`, zoneId: ids.pref, seatId: seat.palco } })).rejects.toThrow();
    await expect(db().ticket.create({ data: { ...base, folio: `${tag}-x4`, zoneId: ids.pref, seatId: seat["101-A1"] } })).rejects.toThrow();
    const otherProject = await db().project.create({ data: { nombre: `${tag}-o`, clave: `${tag}-O`.toUpperCase() } });
    await expect(db().ticket.create({ data: { projectId: otherProject.id, eventId: ids.plain, folio: `${tag}-x5` } })).rejects.toThrow();
    await db().project.delete({ where: { id: otherProject.id } });
  });
});
