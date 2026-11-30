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
const tag = `loc-${randomUUID().slice(0, 8)}`;
const password = "Secreta123";
let server: Server;
let baseUrl = "";
let token = "";
const ids = { project: "", other: "", event: "", pista: "", pref: "", foreign: "" };

const call = async (method: string, path: string, body?: unknown) => {
  const response = await fetch(`${baseUrl}/api/proyectos/${ids.project}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: (await response.json()) as Json };
};
const localities = (body?: unknown) => call(body ? "PUT" : "GET", `/eventos/${ids.event}/localidades`, body);

describe("localidades del evento", () => {
  beforeAll(async () => {
    await PostgresDatabase.connect({ databaseUrl: process.env.DATABASE_URL!, poolMax: 4 });
    await db().user.create({
      data: { nombre: "Super", apellido: tag, correo: `super-${tag}@example.test`, rol: "SUPER_ROLE", password: bcryptPlugin.hash(password) },
    });
    ids.project = (await db().project.create({ data: { nombre: tag, clave: tag.toUpperCase() } })).id;
    ids.other = (await db().project.create({ data: { nombre: `${tag}-o`, clave: `${tag}-O`.toUpperCase() } })).id;
    ids.pista = (await db().venueZone.create({
      data: { projectId: ids.project, nombre: "Pista", clave: "PISTA", tipo: "GENERAL", capacidad: 100 },
    })).id;
    // A numbered zone with 10 seats, one of them blocked: it holds 9.
    const pref = await db().venueZone.create({ data: { projectId: ids.project, nombre: "Preferente", clave: "PREF", tipo: "NUMERADA" } });
    ids.pref = pref.id;
    const section = await db().venueSection.create({ data: { zoneId: pref.id, nombre: "101" } });
    const row = await db().venueRow.create({ data: { sectionId: section.id, nombre: "A" } });
    await db().venueSeat.createMany({
      data: Array.from({ length: 10 }, (_, index) => ({ rowId: row.id, nombre: String(index + 1), orden: index + 1, estado: index !== 0 })),
    });
    ids.foreign = (await db().venueZone.create({
      data: { projectId: ids.other, nombre: "Ajena", clave: "AJENA", tipo: "GENERAL", capacidad: 5 },
    })).id;
    ids.event = (await db().event.create({
      data: { projectId: ids.project, nombre: tag, fechaInicio: new Date(), fechaFin: new Date(), horaInicio: "00:00", horaFin: "23:59", capacidad: 50 },
    })).id;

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
    await db().project.deleteMany({ where: { id: { in: [ids.project, ids.other] } } });
    await db().user.deleteMany({ where: { apellido: tag } });
    await PostgresDatabase.disconnect();
  });

  it("opens zones as localidades and takes the event's capacity from them", async () => {
    expect((await localities()).body).toEqual({ localidades: [], capacidad: null, capacidadAVenta: null });

    const saved = await localities({ localidades: [{ zonaId: ids.pista, capacidad: 80 }, { zonaId: ids.pref }] });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ capacidad: 89, capacidadAVenta: 89 });
    expect(saved.body.localidades[0]).not.toHaveProperty("eventoId");
    expect(saved.body.localidades).toEqual([
      expect.objectContaining({ zonaId: ids.pista, capacidad: 80, capacidadZona: 100, capacidadEfectiva: 80, aVenta: true, boletos: 0 }),
      expect.objectContaining({
        zonaId: ids.pref, capacidad: null, capacidadZona: 9, capacidadEfectiva: 9,
        zona: expect.objectContaining({ nombre: "Preferente", clave: "PREF", tipo: "NUMERADA" }),
        creadoPor: expect.objectContaining({ nombre: expect.stringContaining("Super") }),
      }),
    ]);

    const event = await call("GET", `/eventos/${ids.event}`);
    expect(event.body).toMatchObject({ capacidad: 89, localidades: 2 });
    const patch = await call("PATCH", `/eventos/${ids.event}`, { capacidad: 10 });
    expect(patch.status).toBe(409);
  });

  it("rejects zones of another project, too much capacity and bad bodies", async () => {
    expect((await localities({ localidades: [{ zonaId: ids.foreign }] })).status).toBe(400);
    const tooMuch = await localities({ localidades: [{ zonaId: ids.pista, capacidad: 101 }] });
    expect(tooMuch).toMatchObject({ status: 400, body: { message: "Pista tiene 100 lugares: su capacidad no puede pasar de ahí" } });
    expect((await localities({ localidades: [{ zonaId: ids.pista }, { zonaId: ids.pista }] })).status).toBe(400);
    expect((await localities({ localidades: [{ zonaId: ids.pista, precio: 5 }] })).status).toBe(400);
    expect((await localities({ zonas: [] })).status).toBe(400);
  });

  it("never loses tickets and only issues them in a localidad on sale", async () => {
    await db().ticket.createMany({
      data: Array.from({ length: 5 }, (_, index) => ({
        projectId: ids.project, eventId: ids.event, zoneId: ids.pista, folio: `${tag}-${index}`, estadoVenta: "VENDIDO" as const,
      })),
    });
    const removed = await localities({ localidades: [{ zonaId: ids.pref }] });
    expect(removed).toMatchObject({ status: 409, body: { message: "Pista ya tiene 5 boletos: no se puede quitar; cierra su venta" } });
    expect((await localities({ localidades: [{ zonaId: ids.pista, capacidad: 4 }, { zonaId: ids.pref }] })).status).toBe(409);

    const closed = await localities({ localidades: [{ zonaId: ids.pista, capacidad: 80, aVenta: false }, { zonaId: ids.pref, aVenta: false }] });
    expect(closed.status).toBe(200);
    expect(closed.body).toMatchObject({ capacidad: 89, capacidadAVenta: 0 });
    expect(closed.body.localidades[0].boletos).toBe(5);

    const batch = await call("POST", "/boletos/lote", { eventoId: ids.event, cantidad: 1, zonaId: ids.pista });
    expect(batch).toMatchObject({ status: 409, body: { message: "Pista no está a la venta" } });
    await localities({ localidades: [{ zonaId: ids.pista, capacidad: 80 }, { zonaId: ids.pref, aVenta: false }] });
    expect((await call("POST", "/boletos/lote", { eventoId: ids.event, cantidad: 1, zonaId: ids.pista })).status).toBe(201);
  });
});
