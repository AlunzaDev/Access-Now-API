import { describe, expect, it } from "vitest";
import { capacityFromLocalities, localityCapacity, validateLocalities } from "./event-locality-policy";

const zones = [
  { id: "pista", nombre: "Pista", capacidad: 3000 },
  { id: "pref", nombre: "Preferente", capacidad: 200 },
];

describe("event locality policy", () => {
  it("caps a localidad by its zone and sums the event", () => {
    expect(localityCapacity(null, 200)).toBe(200);
    expect(localityCapacity(150, 200)).toBe(150);
    expect(localityCapacity(250, 200)).toBe(200);
    const localities = [
      { capacidad: null, capacidadZona: 3000, aVenta: true },
      { capacidad: 100, capacidadZona: 200, aVenta: false },
    ];
    expect(capacityFromLocalities(localities)).toBe(3100);
    expect(capacityFromLocalities(localities, true)).toBe(3000);
    expect(capacityFromLocalities([])).toBeNull();
  });

  it("accepts zones of the project within their capacity", () => {
    expect(validateLocalities([{ zonaId: "pista", capacidad: null, aVenta: true }], zones, [], 0)).toBeNull();
    expect(validateLocalities([{ zonaId: "otra", capacidad: null, aVenta: true }], zones, [], 0)).toMatchObject({ status: 400 });
    expect(validateLocalities([{ zonaId: "pref", capacidad: 201, aVenta: true }], zones, [], 0)).toEqual({
      status: 400,
      message: "Preferente tiene 200 lugares: su capacidad no puede pasar de ahí",
    });
  });

  it("never loses tickets", () => {
    const current = [{ zonaId: "pref", nombre: "Preferente", boletos: 30 }];
    expect(validateLocalities([], zones, current, 30)?.message).toBe("Preferente ya tiene 30 boletos: no se puede quitar; cierra su venta");
    expect(validateLocalities([{ zonaId: "pref", capacidad: 20, aVenta: true }], zones, current, 30)).toMatchObject({ status: 409 });
    expect(validateLocalities([{ zonaId: "pref", capacidad: 30, aVenta: true }], zones, current, 30)).toBeNull();
    expect(validateLocalities([{ zonaId: "pref", capacidad: 50, aVenta: false }], zones, current, 30)).toBeNull();
    expect(validateLocalities([{ zonaId: "pref", capacidad: null, aVenta: true }], zones, [], 500)?.message).toBe(
      "El evento tiene 500 boletos y sus localidades suman 200 lugares",
    );
  });
});
