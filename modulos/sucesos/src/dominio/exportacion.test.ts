import { describe, expect, it } from "vitest";
import { historialExportable, type RegistroDelHistorial } from "./exportacion.ts";

const registro = (cambios: Partial<RegistroDelHistorial>): RegistroDelHistorial => ({
  secuencia: 1,
  registradoEn: "2027-07-08T15:00:00.000Z",
  actor: "usuario:u-1",
  accion: "crear",
  recurso: "sucesos.suceso/s-1",
  antes: null,
  despues: null,
  huellaAnterior: "0".repeat(64),
  huella: "a".repeat(64),
  ...cambios,
});

describe("historial de auditoría que se exporta", () => {
  it("REQ-SUC-017: de lo reservado no salen huellas ni valores, solo ids; lo demás sale igual", () => {
    const [persona, descargo, firma, documento] = historialExportable([
      registro({
        recurso: "sucesos.persona/p-1",
        despues: {
          id: "p-1",
          sucesoId: "s-1",
          rol: "testigo",
          reservado: true,
          nombre: "Ana",
          huellaHmac: "f".repeat(64),
        },
      }),
      registro({
        recurso: "sucesos.descargo/d-1",
        antes: { id: "d-1", contenido: "lo que dijo", huella: "b".repeat(64) },
        despues: { id: "d-1", reservado: true, recibidoEn: "2027-07-09T10:00:00.000Z" },
      }),
      registro({
        recurso: "sucesos.firma/f-1",
        despues: { id: "f-1", versionId: "v-1", reservado: true, tipo: "denuncia", huella: "c".repeat(64) },
      }),
      registro({
        recurso: "sucesos.documento/doc-1",
        despues: { id: "doc-1", tipo: "relevamiento", huella: "d".repeat(64), reservado: false },
      }),
    ]);

    expect(persona).toMatchObject({ depurado: true, despues: { id: "p-1", sucesoId: "s-1", rol: "testigo" } });
    expect(JSON.stringify(persona)).not.toMatch(/Ana|huellaHmac|f{64}/);
    expect(descargo?.antes).toEqual({ id: "d-1" });
    expect(descargo?.despues).toEqual({ id: "d-1", reservado: true, recibidoEn: "2027-07-09T10:00:00.000Z" });
    expect(firma?.despues).toEqual({ id: "f-1", versionId: "v-1", reservado: true, tipo: "denuncia" });
    // Un documento que no es reservado conserva su huella y el registro sale tal cual, verificable.
    expect(documento).toEqual(
      registro({
        recurso: "sucesos.documento/doc-1",
        despues: { id: "doc-1", tipo: "relevamiento", huella: "d".repeat(64), reservado: false },
      }),
    );
  });
});
