import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { describe, expect, it } from "vitest";
import {
  exigirConcesionario,
  exigirMismoHallazgo,
  exigirMismosControles,
  exigirOtraPersona,
  exigirQuienPidio,
  MAXIMO_DE_FOTOS_POR_CIERRE,
  MOTIVO_DEL_CIERRE_MAXIMO,
  validarMotivoDelRechazo,
  validarMotivoDelRetiro,
  validarPedidoDeCierre,
} from "./cierreDeFotos.ts";
import { exigirLoMismoQueAlPedir } from "./cierreDePdf.ts";

const usuario = (roles: Usuario["roles"]): Usuario => ({
  id: "u",
  nombre: "u",
  empresa: "concesionaria",
  roles,
  alcance: { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});
const fotos = (n: number) => Array.from({ length: n }, (_, i) => `fob_${i}`);
const campos = (accion: () => unknown) => {
  try {
    accion();
  } catch (error) {
    return (error as { errores: { campo: string }[] }).errores.map((e) => e.campo);
  }
  return [];
};

describe("el pedido de cierre de fotos perdidas (T1-398)", () => {
  it("REQ-BIE-005: lleva motivo escrito y al menos una foto, y dice todas las faltas juntas", () => {
    expect(validarPedidoDeCierre({ motivo: "  Se perdieron  ", fotos: ["fob_1"] })).toEqual({
      motivo: "Se perdieron",
      fotos: ["fob_1"],
    });
    expect(campos(() => validarPedidoDeCierre({ motivo: "   ", fotos: [] }))).toEqual(["motivo", "fotos"]);
    expect(campos(() => validarPedidoDeCierre({}))).toEqual(["motivo", "fotos"]);
    expect(
      campos(() => validarPedidoDeCierre({ motivo: "x".repeat(MOTIVO_DEL_CIERRE_MAXIMO + 1), fotos: ["a"] })),
    ).toEqual(["motivo"]);
  });

  it("REQ-BIE-005: admite hasta el tope de fotos por pedido, sin repetir ninguna", () => {
    const motivo = "Se perdieron";
    expect(validarPedidoDeCierre({ motivo, fotos: fotos(MAXIMO_DE_FOTOS_POR_CIERRE) }).fotos).toHaveLength(20);
    expect(campos(() => validarPedidoDeCierre({ motivo, fotos: fotos(MAXIMO_DE_FOTOS_POR_CIERRE + 1) }))).toEqual([
      "fotos",
    ]);
    expect(campos(() => validarPedidoDeCierre({ motivo, fotos: ["a", "a"] }))).toEqual(["fotos"]);
  });

  it("REQ-BIE-005: el rechazo lleva su motivo", () => {
    expect(validarMotivoDelRechazo(" Falta buscarlas en el teléfono ")).toBe("Falta buscarlas en el teléfono");
    expect(campos(() => validarMotivoDelRechazo(" "))).toEqual(["motivo"]);
    expect(campos(() => validarMotivoDelRechazo(null))).toEqual(["motivo"]);
  });

  it("REQ-BIE-005: solo el rol concesionario, y responde otra persona que la que pidió, sin contar mayúsculas", () => {
    expect(() => exigirConcesionario(usuario(["concesionario", "datos_reservados"]))).not.toThrow();
    for (const rol of ["subcontratista", "operador", "cnrt", "datos_reservados"] as const) {
      expect(() => exigirConcesionario(usuario([rol]))).toThrow(expect.objectContaining({ estado: 403 }));
    }
    expect(() => exigirOtraPersona("usuario:ana", "usuario:beto")).not.toThrow();
    for (const actor of ["usuario:ana", "usuario:Ana", " usuario:ana "]) {
      expect(() => exigirOtraPersona("usuario:ana", actor)).toThrow(
        expect.objectContaining({ codigo: "separacion-de-funciones", estado: 403 }),
      );
    }
  });
});

describe("el retiro del pedido (T1-417)", () => {
  it("REQ-BIE-005: lleva su motivo, y lo retira solo quien pidió, sin contar mayúsculas", () => {
    expect(validarMotivoDelRetiro(" Apareció la copia ")).toBe("Apareció la copia");
    for (const motivo of [undefined, null, "", " \n", "x".repeat(MOTIVO_DEL_CIERRE_MAXIMO + 1)]) {
      expect(campos(() => validarMotivoDelRetiro(motivo))).toEqual(["motivo"]);
    }
    for (const actor of ["usuario:ana", "usuario:Ana", " usuario:ana "]) {
      expect(() => exigirQuienPidio("usuario:ana", actor)).not.toThrow();
    }
    expect(() => exigirQuienPidio("usuario:ana", "usuario:beto")).toThrow(
      expect.objectContaining({ codigo: "no-es-quien-pidio", estado: 403 }),
    );
  });
});

describe("lo que responde el almacén al confirmar (T1-398)", () => {
  it("REQ-BIE-005: con otro hallazgo que el del pedido se rechaza y nombra solo las fotos que cambiaron", () => {
    const delPedido = [
      { fotoId: "fob_1", hallazgo: "archivo-ausente" },
      { fotoId: "fob_2", hallazgo: "sin-retencion-compliance" },
      { fotoId: "fob_3", hallazgo: "archivo-ausente" },
    ] as const;
    expect(() => exigirMismoHallazgo(delPedido, [...delPedido].reverse())).not.toThrow();
    const cambio = () =>
      exigirMismoHallazgo(delPedido, [
        { fotoId: "fob_1", hallazgo: "sin-retencion-compliance" },
        { fotoId: "fob_2", hallazgo: "archivo-ausente" },
        { fotoId: "fob_3", hallazgo: "archivo-ausente" },
      ]);
    expect(cambio).toThrow(expect.objectContaining({ codigo: "foto-con-otro-hallazgo", estado: 409 }));
    expect(campos(cambio)).toEqual(["fotos/fob_1", "fotos/fob_2"]);
  });
  it("REQ-BIE-005: con el mismo hallazgo pero otra versión u otra huella también se rechaza (T1-536)", () => {
    const con = (version: string, huella: string | null) =>
      [{ fotoId: "fob_1", hallazgo: "otra-huella", encontrado: { version, huella } }] as const;
    expect(() => exigirMismoHallazgo(con("v1", "aa"), con("v1", "aa"))).not.toThrow();
    expect(() => exigirMismoHallazgo(con("v1", null), con("v1", null))).not.toThrow();
    for (const ahora of [con("v2", "aa"), con("v1", "bb"), con("v1", null)]) {
      const cambio = () => exigirMismoHallazgo(con("v1", "aa"), ahora);
      expect(cambio).toThrow(expect.objectContaining({ codigo: "foto-con-otro-hallazgo", estado: 409 }));
      expect(campos(cambio)).toEqual(["fotos/fob_1"]);
    }
    const sinDecirlo = [{ fotoId: "fob_1", hallazgo: "sin-retencion-compliance", encontrado: null }] as const;
    const conElla = [{ ...sinDecirlo[0], encontrado: { version: "v1", huella: null } }];
    expect(() => exigirMismoHallazgo(sinDecirlo, conElla)).toThrow(expect.objectContaining({ estado: 409 }));
  });
  it("REQ-BIE-005: si en una de las dos lecturas no se llegó a la huella, alcanza con la misma versión y el mismo tamaño (T1-565)", () => {
    type Visto = { version: string; huella: string | null; tamano?: number | null };
    const seConfirma = (alPedir: Visto, ahora: Visto) => {
      const con = (encontrado: Visto) => [{ fotoId: "fob_1", hallazgo: "archivo-sin-huella", encontrado }] as const;
      const pdf = (visto: Visto) => ({ hallazgo: "tamano-distinto", ...visto }) as const;
      const pasa = (accion: () => void) => {
        try {
          accion();
          return true;
        } catch (error) {
          expect(error).toMatchObject({ estado: 409 });
          return false;
        }
      };
      const resultado = pasa(() => exigirMismoHallazgo(con(alPedir), con(ahora)));
      // El de los PDF usa la misma regla.
      expect(pasa(() => exigirLoMismoQueAlPedir(pdf(alPedir), pdf(ahora)))).toBe(resultado);
      return resultado;
    };
    const sin = { version: "v1", huella: null, tamano: 10 };
    const conHuella = { ...sin, huella: "aa" };
    for (const [una, otra] of [
      [sin, conHuella],
      [conHuella, conHuella],
      [sin, sin],
      // Los pedidos de antes no dicen el tamaño: valen como antes.
      [{ ...conHuella, tamano: null }, conHuella],
      [{ ...sin, tamano: null }, sin],
    ] as const) {
      expect(seConfirma(una, otra)).toBe(true);
      expect(seConfirma(otra, una)).toBe(true);
    }
    for (const [una, otra] of [
      [sin, { ...conHuella, version: "v2" }],
      [sin, { ...conHuella, tamano: 11 }],
      [sin, { ...sin, tamano: 11 }],
      [conHuella, { ...conHuella, huella: "bb" }],
      [{ ...sin, tamano: null }, conHuella],
      [
        { ...sin, tamano: null },
        { ...conHuella, tamano: null },
      ],
    ] as const) {
      expect(seConfirma(una, otra)).toBe(false);
      expect(seConfirma(otra, una)).toBe(false);
    }
  });
  it("REQ-BIE-005: con un control salteado que el pedido no decía se rechaza y nombra la foto pedida, nunca el control; con menos, no (T1-423)", () => {
    const delPedido = [
      { fotoId: "fob_1", controlId: "fob_c1", hallazgo: "archivo-ausente" },
      { fotoId: "fob_2", controlId: "fob_c1", hallazgo: "archivo-ausente" },
    ] as const;
    expect(() => exigirMismosControles(delPedido, delPedido)).not.toThrow();
    expect(() => exigirMismosControles(delPedido, delPedido.slice(1))).not.toThrow();
    const otro = () =>
      exigirMismosControles(delPedido, [
        delPedido[0],
        { fotoId: "fob_2", controlId: "fob_c1", hallazgo: "sin-retencion-compliance" },
        { fotoId: "fob_2", controlId: "fob_c2", hallazgo: "archivo-ausente" },
      ]);
    expect(otro).toThrow(expect.objectContaining({ codigo: "controles-distintos", estado: 409 }));
    expect(campos(otro)).toEqual(["fotos/fob_2"]);
    expect(otro).toThrow(expect.not.objectContaining({ detalle: expect.stringContaining("fob_c") }));
  });
});
