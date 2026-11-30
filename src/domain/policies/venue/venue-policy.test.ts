import { describe, expect, it } from "vitest";
import {
  duplicatedNames,
  isHexColor,
  isZoneKey,
  lettersToNumber,
  nextSeatNumber,
  numberToLetters,
  rowNames,
  seatNames,
  suggestZoneKey,
  validateGeneration,
  validateZoneKind,
  ZONE_COLORS,
  zoneCapacity,
  zoneColor,
} from "./venue-policy";

describe("venue policy", () => {
  it("knows general and numbered zones", () => {
    expect(validateZoneKind("GENERAL", 5000, 0)).toBeNull();
    expect(validateZoneKind("GENERAL", null, 0)).toContain("capacidad");
    expect(validateZoneKind("GENERAL", 0, 0)).toContain("capacidad");
    expect(validateZoneKind("GENERAL", 100, 2)).toContain("secciones");
    expect(validateZoneKind("NUMERADA", null, 3)).toBeNull();
    expect(zoneCapacity({ tipo: "GENERAL", capacidad: 5000, asientosDisponibles: 0 })).toBe(5000);
    expect(zoneCapacity({ tipo: "NUMERADA", capacidad: null, asientosDisponibles: 480 })).toBe(480);
  });

  it("names rows like a venue does", () => {
    expect(lettersToNumber("A")).toBe(1);
    expect(lettersToNumber("AA")).toBe(27);
    expect(numberToLetters(26)).toBe("Z");
    expect(numberToLetters(28)).toBe("AB");
    expect(rowNames("LETRAS", "Y", 4)).toEqual(["Y", "Z", "AA", "AB"]);
    expect(rowNames("NUMEROS", "9", 3, "Fila ")).toEqual(["Fila 9", "Fila 10", "Fila 11"]);
    expect(rowNames("LETRAS", "1", 2)).toHaveProperty("error");
    expect(rowNames("NUMEROS", "A", 2)).toHaveProperty("error");
  });

  it("numbers seats and continues a row", () => {
    expect(seatNames(1, 3)).toEqual(["1", "2", "3"]);
    expect(nextSeatNumber(["1", "2", "10", "palco"])).toBe(11);
    expect(nextSeatNumber([])).toBe(1);
  });

  it("limits one operation and never overwrites", () => {
    expect(validateGeneration(20, 25)).toBeNull();
    expect(validateGeneration(0, 25)).toContain("'filas'");
    expect(validateGeneration(20, 501)).toContain("'asientosPorFila'");
    expect(validateGeneration(200, 500)).toContain("máximo");
    expect(duplicatedNames(["A", "b"], ["B", "C"])).toEqual(["B"]);
  });

  it("suggests a unique zone key and validates key and color", () => {
    expect(suggestZoneKey("Preferente A", [])).toBe("PREFER");
    expect(suggestZoneKey("Platea baja", ["PLATEA"])).toBe("PLATEA2");
    expect(suggestZoneKey("Platea baja", ["PLATEA", "PLATEA2"])).toBe("PLATEA3");
    expect(suggestZoneKey("Área VIP", [])).toBe("AREAVI");
    expect(suggestZoneKey("¡¡!!", [])).toBe("ZONA");
    expect(isZoneKey("VIP-1")).toBe(true);
    expect(isZoneKey("vip")).toBe(false);
    expect(isZoneKey("ABCDEFGHIJK")).toBe(false);
    expect(isHexColor("#2563EB")).toBe(true);
    expect(isHexColor("#2563eb")).toBe(false);
    expect(zoneColor(0)).toBe(ZONE_COLORS[0]);
    expect(zoneColor(ZONE_COLORS.length + 1)).toBe(ZONE_COLORS[1]);
  });
});
