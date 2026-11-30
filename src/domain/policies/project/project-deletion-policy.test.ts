import { describe, expect, it } from "vitest";
import { projectDeletionBlocker } from "./project-deletion-policy";

describe("project deletion policy", () => {
  it("allows deleting an unused project", () => {
    expect(projectDeletionBlocker({ eventos: 0, boletos: 0 })).toBeNull();
  });

  it("blocks a project with events or tickets and says what it has", () => {
    expect(projectDeletionBlocker({ eventos: 1, boletos: 0 })).toBe("El proyecto tiene 1 evento: desactívalo en lugar de borrarlo");
    expect(projectDeletionBlocker({ eventos: 3, boletos: 120 })).toBe(
      "El proyecto tiene 3 eventos y 120 boletos: desactívalo en lugar de borrarlo",
    );
    expect(projectDeletionBlocker({ eventos: 0, boletos: 1 })).toContain("1 boleto:");
  });
});
