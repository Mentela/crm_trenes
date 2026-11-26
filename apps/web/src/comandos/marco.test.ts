import { describe, expect, it, vi } from "vitest";
import { opcionesDeAlcance, SIN_RESTRICCION } from "../alcance/alcance.ts";
import { MODULOS } from "../logica/catalogo.ts";
import { buscarComandos, type Comando, opcionesEnOrden } from "./comandos.ts";
import { comandosDelMarco, esDestinoDelMarco, type ParametrosDelMarco } from "./marco.ts";

// Los comandos que trae el marco (T0-34): destinos, alcance y acciones propias de la web.

const { opciones } = opcionesDeAlcance({ lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION });

function parametros(cambios: Partial<ParametrosDelMarco> = {}): ParametrosDelMarco {
  return {
    opcionesDeAlcance: opciones,
    alcanceActual: opciones[0]?.clave ?? null,
    elegirAlcance: vi.fn(),
    tema: "claro",
    cambiarTema: vi.fn(),
    abrirAtajos: vi.fn(),
    moduloActual: null,
    ...cambios,
  };
}

const delGrupo = (comandos: Comando[], grupo: Comando["grupo"]) => comandos.filter((c) => c.grupo === grupo);

describe("comandos del marco", () => {
  it("Ir a: el panorama, los 19 módulos con su código y el sistema de diseño, cada uno con su destino", () => {
    const irA = delGrupo(comandosDelMarco(parametros()), "ir-a");
    expect(irA[0]).toMatchObject({ titulo: "Panorama", destino: "/" });
    expect(irA).toHaveLength(MODULOS.length + 2);
    expect(irA.find((c) => c.titulo === "Sucesos y emergencias")).toMatchObject({
      destino: "/modulos/sucesos",
      detalle: "Operación · etapa 1",
      palabras: expect.arrayContaining(["SUC"]),
    });
    expect(irA.at(-1)).toMatchObject({ titulo: "Sistema de diseño", destino: "/sistema-de-diseno" });
  });

  it("Alcance: cada línea que permite el login, con la vigente marcada; elegir otra la aplica", () => {
    const elegirAlcance = vi.fn();
    const alcance = delGrupo(comandosDelMarco(parametros({ elegirAlcance })), "alcance");
    expect(alcance.map((c) => c.titulo)).toEqual(["Todas las líneas", "Belgrano", "San Martín", "Urquiza"]);
    expect(alcance.filter((c) => c.actual).map((c) => c.titulo)).toEqual(["Todas las líneas"]);
    alcance.find((c) => c.titulo === "Urquiza")?.ejecutar?.();
    expect(elegirAlcance).toHaveBeenCalledWith(expect.objectContaining({ linea: "urquiza", ramal: null }));
  });

  it("Acciones: el tema dice a cuál cambia y lo cambia; la hoja de atajos lleva su tecla", () => {
    const cambiarTema = vi.fn();
    const acciones = delGrupo(comandosDelMarco(parametros({ tema: "oscuro", cambiarTema })), "acciones");
    const tema = acciones.find((c) => c.id === "tema");
    expect(tema?.titulo).toBe("Cambiar al tema claro");
    tema?.ejecutar?.();
    expect(cambiarTema).toHaveBeenCalledWith("claro");
    expect(acciones.find((c) => c.id === "atajos")).toMatchObject({ titulo: "Ver atajos de teclado", atajo: ["?"] });
  });

  it("solo los destinos de Ir a cuentan para Recientes", () => {
    expect(esDestinoDelMarco("/modulos/trafico")).toBe(true);
    expect(esDestinoDelMarco("/")).toBe(true);
    expect(esDestinoDelMarco("/modulos/trafico/nuevo")).toBe(false);
    expect(esDestinoDelMarco("/no-existe")).toBe(false);
  });

  it("REQ-PLA-006: «Nuevo registro» aparece solo dentro de un módulo, es de escritura y la CNRT no lo ve", () => {
    expect(comandosDelMarco(parametros()).some((c) => c.escritura)).toBe(false);
    const enSucesos = comandosDelMarco(parametros({ moduloActual: "sucesos" }));
    const nuevo = enSucesos.find((c) => c.escritura);
    expect(nuevo).toMatchObject({
      grupo: "acciones",
      titulo: "Nuevo registro en Sucesos y emergencias",
      destino: "/modulos/sucesos/nuevo",
    });
    const paraLaCnrt = opcionesEnOrden(buscarComandos(enSucesos, "nuevo", { puedeEscribir: false, recientes: [] }));
    expect(paraLaCnrt).toEqual([]);
  });
});
