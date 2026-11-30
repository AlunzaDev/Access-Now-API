import { describe, expect, it } from "vitest";
import { locationText, placementProblem, type PlacementLocality } from "./ticket-placement-policy";

const pista: PlacementLocality = { zonaId: "pista", nombre: "Pista", tipo: "GENERAL", aVenta: true, capacidadEfectiva: 10, boletos: 8 };
const pref: PlacementLocality = { zonaId: "pref", nombre: "Preferente", tipo: "NUMERADA", aVenta: true, capacidadEfectiva: 5, boletos: 0 };

describe("ticket placement policy", () => {
  it("needs no place without localidades and refuses one", () => {
    expect(placementProblem([], {}, 3)).toBeNull();
    expect(placementProblem([], { zonaId: "pista" }, 1)).toMatchObject({ status: 400 });
  });

  it("needs a localidad of the event, on sale, with room", () => {
    expect(placementProblem([pista], {}, 1)?.message).toBe("Elige la localidad del boleto ('zonaId')");
    expect(placementProblem([pista], { zonaId: "otra" }, 1)).toMatchObject({ status: 400 });
    expect(placementProblem([{ ...pista, aVenta: false }], { zonaId: "pista" }, 1)).toEqual({ status: 409, message: "Pista no está a la venta" });
    expect(placementProblem([pista], { zonaId: "pista" }, 2)).toBeNull();
    expect(placementProblem([pista], { zonaId: "pista" }, 3)).toEqual({ status: 409, message: "Pista permite 2 boletos más" });
  });

  it("knows general zones have no seats and a moving ticket keeps its place", () => {
    expect(placementProblem([pista], { zonaId: "pista", asientoId: "a1" }, 1)?.message).toBe("Pista es general: no lleva asiento");
    expect(placementProblem([{ ...pista, boletos: 10 }], { zonaId: "pista" }, 1, 1)).toBeNull();
    expect(placementProblem([pref], { zonaId: "pref", asientoId: "a1" }, 2)?.message).toBe("Un asiento es para un solo boleto");
  });

  it("writes the place for people", () => {
    expect(locationText({ zonaNombre: "Preferente", seccionNombre: "101", filaNombre: "C", asientoNombre: "12" }))
      .toBe("Preferente · Sección 101 · Fila C · Asiento 12");
    expect(locationText({ zonaNombre: "Pista", seccionNombre: "", filaNombre: "", asientoNombre: "" })).toBe("Pista");
    expect(locationText({ zonaNombre: "", seccionNombre: "", filaNombre: "", asientoNombre: "" })).toBe("");
  });
});
