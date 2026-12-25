import { describe, expect, it } from "vitest";
import { MARCA_DE_RESERVADO, sinTextosReservados } from "./textosEnLaAuditoria.ts";

describe("los textos que la auditoría no copia", () => {
  it("REQ-PLA-003: tapa cada texto donde esté, también en una lista, y dice qué era, dónde estaba y qué decía", () => {
    const convenio = {
      id: "cnv_1",
      clausulas: { acceso: "a", seguridadYMantenimiento: "s", peaje: "p", resolucionDeConflictos: "r" },
      adendas: [
        { id: "ade_1", referencia: "una" },
        { id: "ade_2", referencia: "otra" },
      ],
    };
    const { auditado, textos } = sinTextosReservados("convenio", convenio);
    expect(auditado).toEqual({
      id: "cnv_1",
      clausulas: {
        acceso: MARCA_DE_RESERVADO,
        seguridadYMantenimiento: MARCA_DE_RESERVADO,
        peaje: MARCA_DE_RESERVADO,
        resolucionDeConflictos: MARCA_DE_RESERVADO,
      },
      adendas: [
        { id: "ade_1", referencia: MARCA_DE_RESERVADO },
        { id: "ade_2", referencia: MARCA_DE_RESERVADO },
      ],
    });
    expect(textos).toHaveLength(6);
    expect(textos.slice(-2)).toEqual([
      { campo: "adendas[].referencia", ruta: "adendas[0].referencia", texto: "una" },
      { campo: "adendas[].referencia", ruta: "adendas[1].referencia", texto: "otra" },
    ]);
    // El registro que recibe no cambia: es el que se responde por la API.
    expect(convenio.clausulas.acceso).toBe("a");
  });

  it("REQ-PLA-003: una versión sin presentar no gana campos, y su resumen de cambios queda en claro", () => {
    const borrador = {
      titulo: "t",
      referencia: "r",
      cambios: "Suma un plazo",
      presentacion: null,
      aprobacion: null,
      respuesta: null,
    };
    expect(sinTextosReservados("version", borrador).auditado).toEqual({
      ...borrador,
      titulo: MARCA_DE_RESERVADO,
      referencia: MARCA_DE_RESERVADO,
    });
  });
});
