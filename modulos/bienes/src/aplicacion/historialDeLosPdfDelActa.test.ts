// Lo que la verificación del inventario audita del historial de los PDF (T1-356): entra siempre en un registro de la
// auditoría (`LIMITES_DE_AUDITORIA`), aun con todas las claves de un inventario reescritas hasta el tope de versiones.
// El resto se prueba contra el MinIO real en `http/historialDeLosPdfDelActa.test.ts`.
import { MAXIMO_DE_VERSIONES_POR_CLAVE } from "@crm/archivos";
import { LIMITES_DE_AUDITORIA } from "@crm/auditoria";
import { describe, expect, it } from "vitest";
import {
  type ArchivosLeidos,
  type ComunicacionDeLaHuella,
  type LecturaDeUnPdf,
  pdfsParaAuditar,
  TOPE_DE_COMUNICACIONES,
} from "./actaDelInventario.ts";
import type { OtraEntrada } from "./conciliacionDePdfsDelActa.ts";
import {
  historialesParaAuditar,
  type ManipulacionDeUnPdf,
  TOPE_DE_ENTRADAS_AUDITADAS,
} from "./historialDeLosPdfDelActa.ts";

const uuid = "0a1b2c3d-0a1b-2c3d-4e5f-0a1b2c3d4e5f";
const clave = `bienes/concesionaria-de-nombre-largo/inventarios-iniciales/bii_${uuid}/comunicaciones/chi_${uuid}.pdf`;
const entrada = (n: number) => ({
  version: uuid,
  marcaDeBorrado: false,
  modificado: new Date(Date.UTC(2027, 2, 1, 0, n)),
});

const manipulada = (entradas: number): ManipulacionDeUnPdf => ({
  comprobado: "constancia-de-envio",
  documentoId: `chi_${uuid}`,
  motivo: "re-subida-despues-de-un-borrado",
  problema: "se borró y se volvió a subir",
  clave,
  registrada: { version: uuid, modificado: new Date(Date.UTC(2027, 2, 1)) },
  versionVigente: uuid,
  historial: Array.from({ length: entradas }, (_, n) => entrada(n)),
});

describe("historialesParaAuditar", () => {
  it("REQ-BIE-006: con pocos PDF manipulados el historial va entero, del más nuevo al más viejo", () => {
    const [uno] = historialesParaAuditar([manipulada(MAXIMO_DE_VERSIONES_POR_CLAVE - 1)]);
    expect(uno?.historial).toHaveLength(MAXIMO_DE_VERSIONES_POR_CLAVE - 1);
    expect(uno?.historial?.[0]).toEqual(entrada(MAXIMO_DE_VERSIONES_POR_CLAVE - 2));
    expect(uno).not.toHaveProperty("problema");
  });

  it("REQ-BIE-006: con todos los PDF del inventario reescritos hasta el tope, el registro entra en la auditoría y dice cuántas entradas hay", () => {
    const todos = Array.from({ length: TOPE_DE_COMUNICACIONES + 1 }, () => manipulada(MAXIMO_DE_VERSIONES_POR_CLAVE));
    const auditados = historialesParaAuditar(todos);
    expect(auditados.every((a) => a.otrasEntradas === MAXIMO_DE_VERSIONES_POR_CLAVE)).toBe(true);
    expect(auditados.every((a) => (a.historial?.length ?? 0) > 0)).toBe(true);
    // Queda lugar para las comprobaciones de la verificación (dos por PDF, con su detalle).
    expect(JSON.stringify(auditados).length).toBeLessThan(LIMITES_DE_AUDITORIA.bytes * 0.8);
  });

  it("REQ-BIE-006: el registro `verificar` entero, con los historiales al tope y la clave y los motivos de cada PDF, entra en la auditoría", () => {
    const todos = Array.from({ length: TOPE_DE_COMUNICACIONES + 1 }, () => manipulada(MAXIMO_DE_VERSIONES_POR_CLAVE));
    const comunicaciones = todos.map(
      ({ documentoId, registrada }) =>
        ({
          id: documentoId,
          constanciaDeEnvio: { clave, version: registrada.version, huella: "a".repeat(64), tamano: 1 },
        }) as ComunicacionDeLaHuella,
    );
    const lectura: LecturaDeUnPdf = {
      problema: "",
      motivos: ["huella-no-coincide", "re-subida-despues-de-un-borrado"],
      manipulacion: null,
      sinVerificar: null,
      soloSinVerificar: false,
    };
    const leidos: ArchivosLeidos = { porVersion: new Map([[JSON.stringify([clave, uuid]), lectura]]), alterados: [] };
    const archivos = pdfsParaAuditar({ acta: null, comunicaciones }, leidos);
    expect(archivos.every((a) => a.clave === clave && a.version === uuid && a.motivos.length === 2)).toBe(true);
    // Dos comprobaciones por PDF, con un detalle largo.
    const comprobaciones = Array.from({ length: todos.length * 2 }, () => ({
      comprobado: "constancia-de-envio",
      contra: "registro-de-la-comunicacion",
      coincide: false,
      detalle: "x".repeat(200),
    }));
    const registro = { comprobaciones, archivos, historiales: historialesParaAuditar(todos) };
    expect(Buffer.byteLength(JSON.stringify(registro))).toBeLessThan(LIMITES_DE_AUDITORIA.bytes * 0.9);
  });

  it("REQ-BIE-006: si no entran todas las entradas, queda igual la primera marca de borrado, que dice cuándo se borró el PDF", () => {
    const marcaEn = (n: number): OtraEntrada => ({ ...entrada(n), marcaDeBorrado: true });
    const pdf = () => {
      const una = manipulada(MAXIMO_DE_VERSIONES_POR_CLAVE);
      const historial = una.historial?.map((e, n) =>
        n === 0 || n === 50 ? marcaEn(n) : { ...e, marcaDeBorrado: false },
      );
      return { ...una, historial: historial ?? null };
    };
    const auditados = historialesParaAuditar(Array.from({ length: TOPE_DE_COMUNICACIONES + 1 }, pdf));
    const total = auditados.reduce((suma, a) => suma + (a.historial?.length ?? 0), 0);
    expect(total).toBeLessThanOrEqual(TOPE_DE_ENTRADAS_AUDITADAS);
    for (const { historial } of auditados) {
      expect(historial?.[0]).toMatchObject({ modificado: entrada(MAXIMO_DE_VERSIONES_POR_CLAVE - 1).modificado });
      expect(historial?.at(-1)).toEqual(marcaEn(0));
    }
  });
});
