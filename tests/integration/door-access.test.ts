import express from "express";
import { createHash, randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ErrorService } from "../../src/api/middlewares/errors/error-handler";
import { bcryptPlugin } from "../../src/config/plugins/bcrypt.plugin";
import { PostgresDatabase } from "../../src/infrastructure/prisma/postgres.database";
import { AppRoutes } from "../../src/presentation/routes/routes";

// A ticket enters only by a door that lets its zone in (terminal → door → zones).
type Json = Record<string, any>;

const db = () => PostgresDatabase.client;
const tag = `door-${randomUUID().slice(0, 8)}`;
const PASSWORD = "Secreta123";
const MAC = { norte: "AA:BB:CC:DD:90:01", sur: "AA:BB:CC:DD:90:02", libre: "AA:BB:CC:DD:90:03" };
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
let server: Server;
let base = "";

const call = async (
  method: string,
  path: string,
  { body, token, fingerprint }: { body?: unknown; token?: string; fingerprint?: string } = {},
) => {
  const response = await fetch(`${base}/api${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(fingerprint ? { "X-Device-Fingerprint": fingerprint } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: (await response.json()) as Json };
};

describe("acceso por puerta", () => {
  const ids = { project: "", gateway: "", event: "", pista: "", pref: "" };
  let token = "";
  const gatewayToken = randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");
  const fingerprint = `fp-${tag}`;
  const asGateway = { token: gatewayToken, fingerprint };
  const validate = (qr: string, terminalMac?: string) =>
    call("POST", "/v1/tickets/validate", { ...asGateway, body: { token: qr, ...(terminalMac ? { terminalMac } : {}) } });
  const sell = async (zonaId: string) =>
    (await call("POST", `/proyectos/${ids.project}/boletos`, { token, body: { eventoId: ids.event, zonaId, titularNombre: "Ada" } })).body;

  beforeAll(async () => {
    await PostgresDatabase.connect({ databaseUrl: process.env.DATABASE_URL!, poolMax: 4 });
    await db().user.create({
      data: { nombre: "Super", apellido: tag, correo: `super-${tag}@example.test`, rol: "SUPER_ROLE", password: bcryptPlugin.hash(PASSWORD) },
    });
    ids.project = (await db().project.create({ data: { nombre: tag, clave: tag.toUpperCase() } })).id;
    ids.pista = (await db().venueZone.create({ data: { projectId: ids.project, nombre: "Pista", clave: "PISTA", tipo: "GENERAL", capacidad: 50 } })).id;
    ids.pref = (await db().venueZone.create({ data: { projectId: ids.project, nombre: "Preferente", clave: "PREF", tipo: "GENERAL", capacidad: 50 } })).id;
    const door = (nombre: string, orden: number, zoneIds: string[]) => db().venueDoor.create({
      data: { projectId: ids.project, nombre, orden, zones: { create: zoneIds.map((zoneId) => ({ zoneId })) } },
    });
    const norte = await door("Puerta Norte", 1, [ids.pref]);
    const sur = await door("Puerta Sur", 2, [ids.pista]);
    const libre = await door("Acceso libre", 3, []);
    ids.gateway = (await db().device.create({
      data: {
        projectId: ids.project, tipo: "GATEWAY", nombre: "Gateway", ip: "10.9.0.1",
        deviceTokenHash: sha256(gatewayToken), deviceFingerprint: fingerprint, enrolledAt: new Date(),
      },
    })).id;
    for (const [key, doorId] of [["norte", norte.id], ["sur", sur.id], ["libre", libre.id]] as const) {
      await db().device.create({
        data: { projectId: ids.project, tipo: "TERMINAL", nombre: key, ip: "10.9.0.10", mac: MAC[key], gatewayId: ids.gateway, doorId, sentido: "ENTRADA" },
      });
    }
    ids.event = (await db().event.create({
      data: { projectId: ids.project, nombre: tag, fechaInicio: new Date("2020-01-01"), fechaFin: new Date("2099-12-31"), horaInicio: "00:00", horaFin: "23:59" },
    })).id;
    await db().eventZone.createMany({ data: [{ eventId: ids.event, zoneId: ids.pista }, { eventId: ids.event, zoneId: ids.pref }] });

    const app = express();
    app.use(express.json());
    app.use(AppRoutes.routes);
    app.use(ErrorService.middleware);
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    token = (await call("POST", "/auth/login", { body: { correo: `super-${tag}@example.test`, password: PASSWORD } })).body.token;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    await db().ticket.deleteMany({ where: { projectId: ids.project } });
    await db().event.deleteMany({ where: { projectId: ids.project } });
    await db().device.deleteMany({ where: { projectId: ids.project, tipo: "TERMINAL" } });
    await db().project.deleteMany({ where: { id: ids.project } });
    await db().user.deleteMany({ where: { apellido: tag } });
    await PostgresDatabase.disconnect();
  });

  it("rejects a ticket at a door that does not serve its zone, without using it", async () => {
    const ticket = await sell(ids.pista);
    const wrong = await validate(ticket.token, MAC.norte);
    expect(wrong.body).toMatchObject({ acceso: "RECHAZADO", message: "Boleto de Pista: entra por Puerta Sur", boleto: { ubicacion: "Pista" } });
    const history = await db().ticketEvent.findMany({ where: { ticketId: ticket.id, tipo: "ACCESO_RECHAZADO" } });
    expect(history[0].detalle).toMatchObject({ motivo: "Boleto de Pista: entra por Puerta Sur", terminalMac: MAC.norte });

    const right = await validate(ticket.token, MAC.sur);
    expect(right.body).toMatchObject({ acceso: "CONCEDIDO" });
  });

  it("lets in where it cannot restrict: a door without zones or a scan without terminal", async () => {
    expect((await validate((await sell(ids.pista)).token, MAC.libre)).body.acceso).toBe("CONCEDIDO");
    expect((await validate((await sell(ids.pref)).token)).body.acceso).toBe("CONCEDIDO");
  });

  it("gives the gateway each ticket's zone and each terminal's zones for offline", async () => {
    const sold = await sell(ids.pref);
    const catalog = await call("GET", "/v1/tickets/catalogo", asGateway);
    expect(catalog.body.boletos.find((item: Json) => item.id === sold.id)).toMatchObject({ zonaId: ids.pref, zona: "Preferente" });
    expect(catalog.body.terminales).toEqual([
      { mac: MAC.norte, puerta: "Puerta Norte", zonaIds: [ids.pref] },
      { mac: MAC.sur, puerta: "Puerta Sur", zonaIds: [ids.pista] },
      { mac: MAC.libre, puerta: "Acceso libre", zonaIds: [] },
    ]);
  });
});
