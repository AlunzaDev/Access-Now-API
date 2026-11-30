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
const tag = `ven-${randomUUID().slice(0, 8)}`;
const password = "Secreta123";
const correo = (name: string) => `${name}-${tag}@example.test`;
let server: Server;
let baseUrl = "";
let token = "";
let projectId = "";

const call = async (method: string, path: string, body?: unknown) => {
  const response = await fetch(`${baseUrl}/api/proyectos/${projectId}/recinto${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: (await response.json()) as Json };
};

const expectApiError = (result: { status: number; body: Json }, statusCode: number) => {
  expect(result.status).toBe(statusCode);
  expect(result.body).toMatchObject({ ok: false, statusCode });
};

describe("recinto del proyecto", () => {
  let numbered = "";
  let section = "";

  beforeAll(async () => {
    await PostgresDatabase.connect({ databaseUrl: process.env.DATABASE_URL!, poolMax: 4 });
    await db().user.create({
      data: { nombre: "Super", apellido: tag, correo: correo("super"), rol: "SUPER_ROLE", password: bcryptPlugin.hash(password) },
    });
    projectId = (await db().project.create({ data: { nombre: tag, clave: tag.toUpperCase() } })).id;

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
      body: JSON.stringify({ correo: correo("super"), password }),
    });
    token = ((await login.json()) as Json).token;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    await db().ticket.deleteMany({ where: { projectId } });
    await db().project.deleteMany({ where: { id: projectId } });
    await db().user.deleteMany({ where: { apellido: tag } });
    await PostgresDatabase.disconnect();
  });

  it("creates a general zone with capacity and rejects sections in it", async () => {
    expectApiError(await call("POST", "/zonas", { nombre: "Pista", tipo: "GENERAL" }), 400);
    const created = await call("POST", "/zonas", { nombre: "Pista", tipo: "GENERAL", capacidad: 3000 });
    expect(created.status).toBe(201);
    const zone = created.body.zonas.find((item: Json) => item.nombre === "Pista");
    expect(zone).toMatchObject({ tipo: "GENERAL", capacidad: 3000, secciones: [] });
    expect(created.body.resumen.capacidad).toBe(3000);
    expectApiError(await call("POST", `/zonas/${zone.id}/secciones`, { nombre: "Norte" }), 409);
  });

  it("gives zones a key, color and order, and the database enforces the zone rules", async () => {
    const first = await call("POST", "/zonas", { nombre: "Palco", tipo: "GENERAL", capacidad: 50, clave: "pal", color: "#16a34a" });
    expect(first.status).toBe(201);
    const palco = first.body.zonas.find((item: Json) => item.nombre === "Palco");
    expect(palco).toMatchObject({ clave: "PAL", color: "#16A34A" });

    const second = await call("POST", "/zonas", { nombre: "Palco Oro", tipo: "GENERAL", capacidad: 20 });
    const oro = second.body.zonas.find((item: Json) => item.nombre === "Palco Oro");
    expect(oro.clave).toBe("PALCOO");
    expect(oro.orden).toBeGreaterThan(palco.orden);
    expect(oro.color).toMatch(/^#[0-9A-F]{6}$/);

    expectApiError(await call("PATCH", `/zonas/${oro.id}`, { clave: "PAL" }), 409);
    expectApiError(await call("POST", "/zonas", { nombre: "Otra", clave: "no válida" }), 400);
    expectApiError(await call("POST", "/zonas", { nombre: "Otra", color: "verde" }), 400);
    const reordered = await call("PATCH", `/zonas/${oro.id}`, { orden: 0 });
    expect(reordered.body.zonas[0].id).toBe(oro.id);

    await expect(db().venueZone.update({ where: { id: palco.id }, data: { capacidad: null } })).rejects.toThrow();
    await expect(db().venueZone.update({ where: { id: palco.id }, data: { clave: "minúscula" } })).rejects.toThrow();
  });

  it("generates rows with seats in bulk and never overwrites", async () => {
    const zones = await call("POST", "/zonas", { nombre: "Preferente", tipo: "NUMERADA" });
    numbered = zones.body.zonas.find((item: Json) => item.nombre === "Preferente").id;
    const withSection = await call("POST", `/zonas/${numbered}/secciones`, { nombre: "101" });
    section = withSection.body.zonas.find((item: Json) => item.id === numbered).secciones[0].id;

    const generated = await call("POST", `/secciones/${section}/filas/generar`, {
      filas: 3, nomenclatura: "LETRAS", inicio: "A", asientosPorFila: 10, numerarDesde: 1,
    });
    expect(generated.status).toBe(201);
    expect(generated.body).toMatchObject({ filas: 3, asientos: 30 });
    expect(generated.body.mapa.filas.map((row: Json) => row.nombre)).toEqual(["A", "B", "C"]);
    expect(generated.body.mapa.filas[0].asientos).toHaveLength(10);

    expectApiError(await call("POST", `/secciones/${section}/filas/generar`, {
      filas: 2, nomenclatura: "LETRAS", inicio: "C", asientosPorFila: 5, numerarDesde: 1,
    }), 409);
    expectApiError(await call("POST", `/secciones/${section}/filas/generar`, {
      filas: 0, nomenclatura: "LETRAS", inicio: "A", asientosPorFila: 5, numerarDesde: 1,
    }), 400);

    const layout = await call("GET", "/");
    expect(layout.body.zonas.find((item: Json) => item.id === numbered).secciones[0]).toMatchObject({
      filas: 3, asientos: 30, asientosDisponibles: 30,
    });
  });

  it("creates one row with its seats in a single operation", async () => {
    const created = await call("POST", `/secciones/${section}/filas`, { nombre: "VIP", asientos: 6, numerarDesde: 101 });
    expect(created.status).toBe(201);
    const vip = created.body.filas.find((row: Json) => row.nombre === "VIP");
    expect(vip.asientos.map((seat: Json) => seat.nombre)).toEqual(["101", "102", "103", "104", "105", "106"]);
    const empty = await call("POST", `/secciones/${section}/filas`, { nombre: "Vacía" });
    expect(empty.body.filas.find((row: Json) => row.nombre === "Vacía").asientos).toEqual([]);
    expectApiError(await call("POST", `/secciones/${section}/filas`, { nombre: "X", asientos: 501 }), 400);
    expectApiError(await call("POST", `/secciones/${section}/filas`, { nombre: "VIP", asientos: 2 }), 409);
    await call("DELETE", `/filas/${vip.id}`);
    await call("DELETE", `/filas/${empty.body.filas.find((row: Json) => row.nombre === "Vacía").id}`);
  });

  it("adds seats continuing the numbering and rejects duplicates", async () => {
    const map = await call("GET", `/secciones/${section}/mapa`);
    const rowA = map.body.filas[0];
    const added = await call("POST", `/filas/${rowA.id}/asientos/agregar`, { cantidad: 2 });
    expect(added.status).toBe(201);
    const seats = added.body.mapa.filas[0].asientos.map((seat: Json) => seat.nombre);
    expect(seats.slice(-2)).toEqual(["11", "12"]);
    expectApiError(await call("POST", `/filas/${rowA.id}/asientos/agregar`, { cantidad: 1, desde: 5 }), 409);
    expectApiError(await call("POST", `/filas/${rowA.id}/asientos`, { nombre: "1" }), 409);
  });

  it("blocks seats, discounts them and refuses deleting seats with tickets", async () => {
    const map = await call("GET", `/secciones/${section}/mapa`);
    const [first, second, third] = map.body.filas[1].asientos;
    const blocked = await call("POST", "/asientos/estado", { ids: [first.id, second.id], estado: false });
    expect(blocked.body).toEqual({ actualizados: 2 });
    const layout = await call("GET", "/");
    expect(layout.body.resumen.asientosBloqueados).toBe(2);

    const event = await db().event.create({
      data: { projectId, nombre: tag, fechaInicio: new Date(), fechaFin: new Date(), horaInicio: "10:00", horaFin: "23:00" },
    });
    // A sold seat: its zone is a localidad of the event (the database requires it).
    await db().eventZone.create({ data: { eventId: event.id, zoneId: numbered } });
    await db().ticket.create({
      data: { projectId, eventId: event.id, folio: `${tag}-1`, zoneId: numbered, seatId: third.id },
    });
    expectApiError(await call("POST", "/asientos/eliminar", { ids: [first.id, third.id] }), 409);
    expectApiError(await call("DELETE", `/zonas/${numbered}`), 409);
    expect(await call("POST", "/asientos/eliminar", { ids: [first.id] })).toMatchObject({
      status: 200, body: { eliminados: 1 },
    });
    expectApiError(await call("POST", "/asientos/estado", { ids: [randomUUID()], estado: true }), 404);
  });
});
