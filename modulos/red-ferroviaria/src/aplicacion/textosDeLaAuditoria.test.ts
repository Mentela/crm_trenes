// Qué fila nombra cada registro auditado (T1-500; Ley 25.326, arts. 4 y 10; técnico 9.2.6; ADR 0015), contra PostgreSQL real
// y como `crm_app`. La cadena no se corrige: un id de otra línea, de otro dato o de una fila de más queda para siempre.
import path from "node:path";
import { descubrirFuentes, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import type { RegistroAuditado } from "../dominio/textosEnLaAuditoria.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

let base: BaseDePrueba<TablasDeRedFerroviaria>;
beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeRedFerroviaria>();
  await base.migrar(await descubrirFuentes(path.resolve(import.meta.dirname, "../../../..")));
});
afterAll(() => base?.cerrar());

/** Audita un alta y devuelve lo que quedó en la cadena. */
async function auditado(de: RegistroAuditado, recurso: string, linea: string, despues: object) {
  await base.dbApp
    .transaction()
    .execute((trx) => auditarSinTextos(trx, { de, actor: "usuario:u", accion: "crear", recurso, linea, despues }));
  const { rows } = await sql<{ despues: { textosGuardados: { campo: string; id: string }[] } }>`
    select despues from auditoria.registro where recurso = ${recurso} order by secuencia desc limit 1`.execute(base.db);
  return rows[0]?.despues.textosGuardados ?? [];
}

const filasDe = async (recurso: string) =>
  (
    await sql<{ id: string; campo: string; texto: string; linea: string }>`
      select id, campo, texto, linea from red_ferroviaria.textos_de_la_auditoria where recurso = ${recurso}
       order by campo, texto`.execute(base.dbApp)
  ).rows;

describe("la fila que nombra cada registro auditado (T1-500)", () => {
  it("REQ-PLA-003: dos obras de líneas distintas con el mismo inspector: cada registro nombra su propia fila, de su línea", async () => {
    const casos = [
      ["red-ferroviaria.obra-de-arte/1", "belgrano"],
      ["red-ferroviaria.obra-de-arte/2", "urquiza"],
    ] as const;
    const ids: string[] = [];
    for (const [recurso, linea] of casos) {
      const guardados = await auditado("calificacion", recurso, linea, { inspector: "Ing. Gloria Secreta" });
      const filas = await filasDe(recurso);
      expect(filas).toEqual([{ id: expect.any(String), campo: "inspector", texto: "Ing. Gloria Secreta", linea }]);
      expect(guardados).toEqual([{ campo: "inspector", id: filas[0]?.id }]);
      ids.push(filas[0]?.id as string);
    }
    expect(new Set(ids).size).toBe(2);
  });

  it("REQ-PLA-003: el mismo texto en dos datos de un registro son dos filas, cada una con su dato", async () => {
    const recurso = "red-ferroviaria.desvio-particular/1";
    const texto = "Campo de Hugo Secreto";
    const guardados = await auditado("desvio", recurso, "belgrano", { titular: texto, descripcion: texto });
    const filas = await filasDe(recurso);
    expect(filas.map((f) => [f.campo, f.texto])).toEqual([
      ["descripcion", texto],
      ["titular", texto],
    ]);
    const idDe = (campo: string) => filas.find((f) => f.campo === campo)?.id;
    expect(guardados).toEqual([
      { campo: "titular", id: idDe("titular") },
      { campo: "descripcion", id: idDe("descripcion") },
    ]);
  });

  it("REQ-PLA-003: tres fotos, dos con el mismo nombre: una fila por nombre, y el registro dice de qué foto es cada una", async () => {
    const recurso = "red-ferroviaria.discrepancia/1";
    const fotos = ["Lucas.jpg", "Marta.jpg", "Lucas.jpg"].map((nombre) => ({ nombre }));
    const guardados = await auditado("discrepancia", recurso, "belgrano", { fuente: { fotos } });
    const filas = await filasDe(recurso);
    expect(filas.map((f) => [f.campo, f.texto])).toEqual([
      ["fuente.fotos[].nombre", "Lucas.jpg"],
      ["fuente.fotos[].nombre", "Marta.jpg"],
    ]);
    const [lucas, marta] = filas.map((f) => f.id);
    expect(guardados).toEqual([
      { campo: "fuente.fotos[0].nombre", id: lucas },
      { campo: "fuente.fotos[1].nombre", id: marta },
      { campo: "fuente.fotos[2].nombre", id: lucas },
    ]);
  });
});
