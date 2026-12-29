// El registro de una verificación entra en la auditoría (`LIMITES_DE_AUDITORIA`) con todo reescrito,
// en las filas y en el almacén, mientras entre el de los mismos PDF sanos (T1-372). El resto se prueba por la ruta, contra
// el MinIO real, en `http/historialDeLaConstatacion.test.ts`.
import { MAXIMO_DE_VERSIONES_POR_CLAVE } from "@crm/archivos";
import { LIMITES_DE_AUDITORIA } from "@crm/auditoria";
import { describe, expect, it } from "vitest";
import {
  historialesParaAuditar,
  type ManipulacionDeUnPdf,
  type PdfVerificado,
  recortarTexto,
  TOPE_DE_ENTRADAS_AUDITADAS,
} from "./historialDeLosPdfDelActa.ts";
import { type ArchivosLeidos, sinLeerNada } from "./lecturaDeLosPdf.ts";
import { type RegistroPorAcotar, registroDeLaTerminada, registroQueEntra } from "./registroDeLaVerificacion.ts";

const uuid = "0a1b2c3d-0a1b-2c3d-4e5f-0a1b2c3d4e5f";
const bytes = (registro: unknown) => Buffer.byteLength(JSON.stringify(registro));
const ENTRAN = LIMITES_DE_AUDITORIA.bytes;

type Reescrito = { clave?: string; version?: string; registro?: string };

/** El registro de `cuantos` PDF; con `reescrito`, todos manipulados hasta el tope de versiones. */
function verificacionDe(cuantos: number, reescrito?: Reescrito): [RegistroPorAcotar, ArchivosLeidos] {
  const leidos = sinLeerNada();
  const pdfs: PdfVerificado[] = Array.from({ length: cuantos }, (_, n) => {
    const documentoId = `ccc_${String(n).padStart(36, "0")}`;
    const clave = `bienes/concesionaria/reclamos/rac_${uuid}/comunicaciones/${documentoId}.pdf`;
    return {
      comprobado: "constancia-de-envio",
      documentoId,
      clave: recortarTexto(reescrito?.clave ?? clave),
      version: recortarTexto(reescrito?.version ?? uuid),
      motivos: reescrito ? ["huella-no-coincide", "re-subida-despues-de-un-borrado"] : [],
    };
  });
  if (reescrito) {
    for (const { motivos: _, version, ...pdf } of pdfs) {
      leidos.alterados.push({ ...pdf, version, motivo: "huella-no-coincide" });
      const manipulacion: ManipulacionDeUnPdf = {
        ...pdf,
        motivo: "re-subida-despues-de-un-borrado",
        problema: "se borró y se volvió a subir",
        registrada: { version, modificado: new Date(Date.UTC(2027, 2, 1)) },
        versionVigente: uuid,
        historial: Array.from({ length: MAXIMO_DE_VERSIONES_POR_CLAVE - 1 }, (_, n) => ({
          version: uuid,
          marcaDeBorrado: n === 0,
          modificado: new Date(Date.UTC(2027, 2, 1, 0, n + 1)),
        })),
      };
      leidos.manipulaciones.push(manipulacion);
    }
  }
  const comprobaciones = pdfs.flatMap(({ documentoId }) => [
    {
      comprobado: "constancia-de-envio",
      contra: "almacen",
      coincide: !reescrito,
      detalle:
        `Constancia de la comunicación ${documentoId}: ` +
        "el almacén lo tiene con su SHA-256 y una sola versión, la registrada",
    },
    {
      comprobado: "constancia-de-envio",
      contra: "registro-de-la-comunicacion",
      coincide: reescrito?.registro === undefined,
      detalle:
        reescrito?.registro ??
        `La comunicación ${documentoId} (nota_con_cargo, 2027-03-12) coincide con el registro 138 de la auditoría`,
    },
  ]);
  const archivos = pdfs.map(({ motivos: _, ...pdf }) => ({
    ...pdf,
    problema: reescrito ? "se borró y se volvió a subir" : null,
  }));
  const { registro } = reescrito ?? {};
  return [
    {
      fijo: { reclamoId: `rac_${uuid}`, integro: !reescrito, quienConstato: "x".repeat(260) },
      detalle: { comprobaciones, archivos },
      pdfs,
      contraElRegistro: new Map(registro === undefined ? [] : pdfs.map((p) => [p.documentoId, registro])),
      comprobaciones: { sinPdf: [], habia: comprobaciones.length },
    },
    leidos,
  ];
}

/** Con cuántos PDF sanos el registro entero es el último que entra. */
const LOS_QUE_ENTRAN = (() => {
  const sano = (cuantos: number) => {
    const [{ fijo, detalle }] = verificacionDe(cuantos);
    return { ...fijo, ...detalle };
  };
  let n = 1;
  while (bytes(sano(n + 1)) <= ENTRAN) n += 1;
  return n;
})();

type Registro = {
  archivos: { documentoId: string; motivos: string[]; contraElRegistro?: string; clave: string }[];
  historiales?: { historial: { marcaDeBorrado: boolean }[] }[];
  recortado?: { entradasDelHistorial?: { habia: number; guardadas: number } };
};
const acotado = (cuantos: number, reescrito?: Reescrito) =>
  registroQueEntra(...verificacionDe(cuantos, reescrito)) as Registro;

const NADA_COINCIDE =
  "no coincide con el registro 138 de la auditoría: constatacionId, medio, destinatarios, fechaDeEnvio, " +
  "huellaDelActa, constanciaDeEnvio, registradaPor, registradaEn";
const larga = (caracter: string) => caracter.repeat(140 * 1024);

describe("registroQueEntra", () => {
  it.each<[string, Reescrito]>([
    ["los PDF borrados y vueltos a subir", {}],
    ["además, todas las columnas de las filas reescritas", { registro: NADA_COINCIDE }],
    ["además, la clave y la versión de 140 KiB", { registro: NADA_COINCIDE, clave: larga("x"), version: larga("🚆") }],
  ])(
    "REQ-BIE-007: con %s entra con cualquier cantidad de PDF que entre sana, y dice de cada uno por qué no coincide",
    (_, reescrito) => {
      expect(LOS_QUE_ENTRAN).toBeGreaterThan(150);
      for (const cuantos of [1, 2, 31, 40, 60, 90, 120, LOS_QUE_ENTRAN - 1, LOS_QUE_ENTRAN]) {
        const registro = acotado(cuantos, reescrito);
        expect(bytes(registro), `${cuantos} PDF`).toBeLessThanOrEqual(ENTRAN);
        expect(new Set(registro.archivos.map((a) => a.documentoId)).size).toBe(cuantos);
        // Resumido, el motivo va en cada PDF; entero, en sus comprobaciones y en `historiales`.
        if (registro.historiales) expect(registro.historiales).toHaveLength(cuantos);
        else {
          for (const { motivos, contraElRegistro } of registro.archivos) {
            expect(motivos).toEqual(["huella-no-coincide", "re-subida-despues-de-un-borrado"]);
            expect(contraElRegistro).toBe(reescrito.registro);
          }
        }
      }
    },
  );

  it("REQ-BIE-007: si no se recorta nada, el registro no dice que se recortó; si se recorta, cuántas entradas había y cuántas quedaron", () => {
    expect(acotado(1, {})).not.toHaveProperty("recortado");
    // Entra entero, con el tope de siempre.
    expect(acotado(40, {}).recortado).toEqual({
      entradasDelHistorial: { habia: 40 * (MAXIMO_DE_VERSIONES_POR_CLAVE - 1), guardadas: TOPE_DE_ENTRADAS_AUDITADAS },
    });
    const { historiales, recortado } = acotado(60, {});
    const guardadas = historiales?.map((h) => h.historial) ?? [];
    expect(guardadas).toHaveLength(60);
    // La primera marca de borrado, siempre.
    for (const entradas of guardadas) expect(entradas.at(-1)).toMatchObject({ marcaDeBorrado: true });
    expect(recortado?.entradasDelHistorial).toEqual({
      habia: 60 * (MAXIMO_DE_VERSIONES_POR_CLAVE - 1),
      guardadas: guardadas.flat().length,
    });
  });

  it("REQ-BIE-007: lo visto por una verificación que no terminó también entra, junto y por PDF", () => {
    const [{ fijo }, leidos] = verificacionDe(LOS_QUE_ENTRAN, { clave: larga("x"), version: larga("y") });
    const registro = registroQueEntra({ fijo, detalle: { alterados: leidos.alterados }, pdfs: [] }, leidos) as Registro;
    expect(bytes(registro)).toBeLessThanOrEqual(ENTRAN);
    expect(registro.archivos).toHaveLength(LOS_QUE_ENTRAN);
    for (const { motivos, clave } of registro.archivos) {
      expect(motivos).toEqual(["huella-no-coincide", "re-subida-despues-de-un-borrado"]);
      // Recortada dos veces, dice igual cuánto medía la de la fila.
      expect(clave).toMatch(/^x+… \(recortado: tiene 143360 caracteres\)$/);
    }
  });

  it("REQ-BIE-007: un id de más de 300 bytes, que se nombra recortado, no pierde lo que no coincidió con su registro", () => {
    const [por, leidos] = verificacionDe(LOS_QUE_ENTRAN, { registro: NADA_COINCIDE });
    const ids = por.pdfs.map((_, n) => `ccc_${n}${"i".repeat(400)}`);
    const registro = registroQueEntra(
      {
        ...por,
        pdfs: por.pdfs.map((pdf, n) => ({ ...pdf, documentoId: recortarTexto(ids[n] ?? "") })),
        contraElRegistro: new Map(ids.map((id, n) => [id, `el registro ${n} no existe en la auditoría`])),
      },
      { ...leidos, alterados: [], manipulaciones: [] },
    ) as Registro;
    expect(registro).toHaveProperty("recortado");
    expect(registro.archivos.map((a) => a.contraElRegistro)).toEqual(
      ids.map((_, n) => `el registro ${n} no existe en la auditoría`),
    );
  });

  /** El de una verificación íntegra que terminó, con `cuantos` PDF sanos. */
  const sano = (cuantos: number) => {
    const [{ fijo, ...por }, leidos] = verificacionDe(cuantos);
    const terminada = { ...por, fijo: { ...fijo, integro: true } };
    return { terminada, registro: registroDeLaTerminada(terminada, leidos) as Registro };
  };

  it("REQ-BIE-007: el de una verificación íntegra que entra entero es, byte a byte, el que se armaba sin acotar", () => {
    for (const cuantos of [0, 1, 31, LOS_QUE_ENTRAN]) {
      const { terminada, registro } = sano(cuantos);
      expect(JSON.stringify(registro)).toBe(JSON.stringify({ ...terminada.fijo, ...terminada.detalle }));
    }
  });

  it("REQ-BIE-007: el de una verificación íntegra que no entra entero va resumido: cada PDF sin motivos, y qué se resumió", () => {
    for (const cuantos of [LOS_QUE_ENTRAN + 1, 300]) {
      const { registro } = sano(cuantos);
      expect(bytes(registro), `${cuantos} PDF`).toBeLessThanOrEqual(ENTRAN);
      expect(registro).toMatchObject({ integro: true, comprobaciones: [] });
      expect(registro).not.toHaveProperty("historiales");
      expect(new Set(registro.archivos.map((a) => a.documentoId)).size).toBe(cuantos);
      for (const archivo of registro.archivos) {
        expect(archivo.motivos).toEqual([]);
        expect(archivo).not.toHaveProperty("contraElRegistro");
        expect(archivo).not.toHaveProperty("historial");
      }
      expect(registro.recortado).toEqual({
        comprobaciones: { habia: cuantos * 2, guardadas: 0 },
        resumen: expect.stringMatching(/motivos vacío y sin contraElRegistro, coincide/),
      });
    }
  });

  it("REQ-BIE-006: el registro que entra entero es el mismo que se armaba sin acotar, sin nada más", () => {
    const [{ fijo, ...por }, leidos] = verificacionDe(5, { registro: NADA_COINCIDE });
    const noIntegro = { ...por, fijo: { ...fijo, integro: false } };
    expect(JSON.stringify(registroDeLaTerminada(noIntegro, leidos))).toBe(
      JSON.stringify({
        ...noIntegro.fijo,
        ...noIntegro.detalle,
        historiales: historialesParaAuditar(leidos.manipulaciones),
      }),
    );
    const [{ fijo: sano, ...elResto }] = verificacionDe(5);
    const integro = { ...elResto, fijo: { ...sano, integro: true } };
    expect(registroDeLaTerminada(integro, sinLeerNada())).toEqual({ ...integro.fijo, ...integro.detalle });
  });
});
