import { LINEAS } from "@crm/ui";
import { describe, expect, it } from "vitest";
import { LINEAS_DE_LA_CONCESION } from "../dominio/lineas.ts";

describe("líneas de la concesión", () => {
  it("REQ-SUC-014 y REQ-SUC-018: los documentos para la CNRT nombran las mismas líneas que las pantallas", () => {
    expect(LINEAS_DE_LA_CONCESION).toEqual(LINEAS.map(({ id, nombre }) => ({ id, nombre })));
  });
});
