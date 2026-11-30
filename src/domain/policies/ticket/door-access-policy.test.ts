import { describe, expect, it } from "vitest";
import { doorAdmits, wrongDoorMessage } from "./door-access-policy";

const norte = { nombre: "Puerta Norte", zonaIds: ["pref", "vip"] };

describe("door access policy", () => {
  it("admits the zones of the door", () => {
    expect(doorAdmits("pref", norte)).toBe(true);
    expect(doorAdmits("pista", norte)).toBe(false);
  });

  it("does not restrict what it cannot tell", () => {
    expect(doorAdmits(null, norte)).toBe(true);
    expect(doorAdmits("pista", null)).toBe(true);
    expect(doorAdmits("pista", { nombre: "Puerta Sur", zonaIds: [] })).toBe(true);
  });

  it("tells the holder where to go", () => {
    expect(wrongDoorMessage("Pista", ["Puerta Sur"])).toBe("Boleto de Pista: entra por Puerta Sur");
    expect(wrongDoorMessage("Pista", ["Puerta Sur", "Puerta Este", "Acceso 3"])).toBe("Boleto de Pista: entra por Puerta Sur, Puerta Este o Acceso 3");
    expect(wrongDoorMessage("Pista", [])).toBe("Boleto de Pista: ninguna puerta le da acceso");
  });
});
