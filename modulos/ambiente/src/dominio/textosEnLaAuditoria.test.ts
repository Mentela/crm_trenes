// Qué textos se sacan de un registro antes de auditarlo (REQ-PLA-003; Ley 25.326, arts. 4 y 10).
import { describe, expect, it } from "vitest";
import { sinTextosReservados } from "./textosEnLaAuditoria.ts";

describe("sinTextosReservados", () => {
  it("REQ-PLA-003: tapa un campo, cada elemento de una lista y un campo anidado, con el lugar exacto de cada texto", () => {
    expect(sinTextosReservados("registroSocial", { id: "r", partes: ["Ana", "Luis"], asunto: "Paso" })).toEqual({
      auditado: { id: "r", partes: ["[reservado]", "[reservado]"], asunto: "[reservado]" },
      textos: [
        { campo: "partes[]", ruta: "partes[0]", texto: "Ana" },
        { campo: "partes[]", ruta: "partes[1]", texto: "Luis" },
        { campo: "asunto", ruta: "asunto", texto: "Paso" },
      ],
    });
    const { auditado, textos } = sinTextosReservados("pedido", {
      documentos: [
        { id: "a", descripcion: "Plano" },
        { id: "b", descripcion: "Acta" },
      ],
      respuesta: { texto: "Va", huella: "h" },
    });
    expect(auditado).toEqual({
      documentos: [
        { id: "a", descripcion: "[reservado]" },
        { id: "b", descripcion: "[reservado]" },
      ],
      respuesta: { texto: "[reservado]", huella: "h" },
    });
    expect(textos.map((t) => t.ruta)).toEqual([
      "documentos[0].descripcion",
      "documentos[1].descripcion",
      "respuesta.texto",
    ]);
  });

  it("REQ-PLA-003: lo que no está o es nulo queda como estaba, y el registro de origen no cambia", () => {
    const reclamo = { reclamante: "Ana", contacto: null, respuesta: null, canal: "nota" };
    expect(sinTextosReservados("reclamo", reclamo)).toEqual({
      auditado: { reclamante: "[reservado]", contacto: null, respuesta: null, canal: "nota" },
      textos: [{ campo: "reclamante", ruta: "reclamante", texto: "Ana" }],
    });
    expect(reclamo.reclamante).toBe("Ana");
    expect(sinTextosReservados("pasivoDetectado", { comunicacion: null })).toEqual({
      auditado: { comunicacion: null },
      textos: [],
    });
    expect(sinTextosReservados("inspeccion", { id: "i" })).toEqual({ auditado: { id: "i" }, textos: [] });
  });
});
