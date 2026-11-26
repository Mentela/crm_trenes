import { describe, expect, it } from "vitest";
import { textoDelPie } from "./pie.ts";

describe("pie de las pantallas", () => {
  it("fuera del modo desarrollo no muestra texto de desarrollo", () => {
    expect(textoDelPie(false)).toBe("CRM ferroviario");
  });

  it("en desarrollo recuerda en qué etapa está la construcción", () => {
    expect(textoDelPie(true)).toBe("CRM ferroviario · en construcción, etapa 0");
  });
});
