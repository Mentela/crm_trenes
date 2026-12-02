import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { camposLeidos, MOTIVO_MAXIMO, validarMotivoDeLectura } from "./datosReservados.ts";

const persona = (cambios: Record<string, string | null> = {}) => ({
  nombre: null,
  documento: null,
  legajo: null,
  domicilio: null,
  contacto: null,
  lesiones: null,
  ...cambios,
});

describe("motivo de la lectura de los datos reservados", () => {
  it("REQ-SUC-024: es obligatorio, sin espacios de más y de hasta 500 caracteres", () => {
    expect(validarMotivoDeLectura("  Pedido de la JST  ")).toBe("Pedido de la JST");
    for (const motivo of [undefined, null, "", "   ", "x".repeat(MOTIVO_MAXIMO + 1)]) {
      try {
        validarMotivoDeLectura(motivo);
        expect.unreachable(`aceptó ${JSON.stringify(motivo)}`);
      } catch (error) {
        expect(error).toBeInstanceOf(ErrorDeDominio);
        expect(error).toMatchObject({ estado: 422, codigo: "motivo-obligatorio" });
      }
    }
    expect(validarMotivoDeLectura("x".repeat(MOTIVO_MAXIMO))).toHaveLength(MOTIVO_MAXIMO);
  });
});

describe("campos leídos", () => {
  it("REQ-SUC-024: nombra los campos con valor que salieron, en un orden fijo y sin ningún valor", () => {
    const campos = camposLeidos({
      personas: [persona({ nombre: "María Testigo", lesiones: "Contusión" }), persona({ documento: "30111222" })],
      documentos: [{ tipo: "denuncia" }, { tipo: "informe_tercero" }],
      pedidosDeInforme: [
        { agente: { nombre: null, legajo: "LEG-1" }, descargo: { id: "des_1" } },
        { agente: { nombre: "Ramón", legajo: null }, descargo: null },
      ],
    });
    expect(campos).toEqual([
      "personas.nombre",
      "personas.documento",
      "personas.lesiones",
      "documentos.informe_tercero",
      "documentos.denuncia",
      "pedidosDeInforme.agente.nombre",
      "pedidosDeInforme.agente.legajo",
      "pedidosDeInforme.contenido",
      "descargos.contenido",
    ]);
    expect(JSON.stringify(campos)).not.toMatch(/María|30111222|Contusión|LEG-1|Ramón/);
  });

  it("REQ-SUC-007: sin datos reservados cargados, no nombra ningún campo", () => {
    expect(camposLeidos({ personas: [persona()], documentos: [], pedidosDeInforme: [] })).toEqual([]);
  });
});
