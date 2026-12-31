// Lo que sostiene la base aunque el código se equivoque (REQ-BOL-001; ADR 0011 y 0012), con la credencial de la aplicación
// (`crm_app`) y con la dueña, y lo que sale en la exportación (técnico 9.2.6; Ley 25.326).
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { descubrirFuentes, exportarEsquemaCompleto } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { esLaMismaPersona } from "../dominio/designaciones.ts";
import { fuenteDeMigracionesBoletines } from "./migraciones.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const TABLAS = ["boletines_de_novedades", "designaciones"];
const TEXTO = "Texto que nombra a Rosa Herida";
const PERSONA = "u-persona-reservada";

let base: BaseDePrueba;
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

const emitir = (cambios: Record<string, unknown> = {}) =>
  insertar("boletines_de_novedades", {
    id: `bno_${uuid()}`,
    empresa_id: "concesionaria",
    linea: "belgrano",
    ramal: "c3",
    km: 1,
    tipo: "novedad",
    texto: TEXTO,
    autor: "usuario:u",
    emitido_en: "2027-03-01T10:00:00Z",
    ...cambios,
  });
const designar = (cambios: Record<string, unknown> = {}) =>
  insertar("designaciones", {
    id: `dsg_${uuid()}`,
    empresa_id: "concesionaria",
    linea: "belgrano",
    funcion: "operador_de_control",
    usuario_id: PERSONA,
    vigente_desde: "2027-03-01",
    designado_por: "usuario:u",
    designado_en: "2027-03-01T10:00:00Z",
    actualizada_por: "usuario:u",
    actualizada_en: "2027-03-01T10:00:00Z",
    ...cambios,
  });
async function insertar(tabla: string, fila: Record<string, unknown>) {
  const columnas = Object.keys(fila);
  const { rows } = await base.poolApp.query(
    `insert into boletines.${tabla} (${columnas.join(", ")}) values (${columnas.map((_, i) => `$${i + 1}`).join(", ")})
     returning *`,
    Object.values(fila),
  );
  return rows[0];
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar([fuenteDeMigracionesBoletines]);
  await emitir();
  await designar();
});
afterAll(() => base?.cerrar());

describe("esquema boletines", () => {
  it("la API y el worker descubren las migraciones del módulo", async () => {
    expect(await descubrirFuentes(RAIZ)).toContainEqual(fuenteDeMigracionesBoletines);
  });

  it("REQ-BOL-001: un boletín emitido no se edita ni se borra: lo rechaza la base, a la aplicación y a la dueña", async () => {
    for (const pool of [base.poolApp, base.pool]) {
      for (const consulta of [
        "update boletines.boletines_de_novedades set texto = 'otro'",
        "update boletines.boletines_de_novedades set numero = 7",
        ...TABLAS.map((tabla) => `delete from boletines.${tabla}`),
        ...TABLAS.map((tabla) => `truncate boletines.${tabla}`),
      ]) {
        await expect(pool.query(consulta), consulta).rejects.toMatchObject({ code: "42501" });
      }
    }
  });

  it("REQ-BOL-001: el número lo pone la base aunque la aplicación mande otro", async () => {
    const { rows } = await base.pool.query("select max(numero)::int as n from boletines.boletines_de_novedades");
    expect((await emitir({ numero: 900 })).numero).toBe(rows[0]?.n + 1);
    expect((await emitir({ linea: "urquiza" })).numero).toBe(1);
  });

  it("REQ-BOL-001: un boletín de incidente lleva siempre su suceso, los demás nunca, y un suceso tiene uno solo", async () => {
    const suceso = { tipo: "incidente", suceso_id: "suc_1", suceso_numero: "BEL-2027-0001", evento_id: "evt_1" };
    await emitir(suceso);
    await expect(emitir({ ...suceso, evento_id: "evt_2" })).rejects.toMatchObject({ code: "23505" });
    await expect(emitir({ ...suceso, suceso_id: "suc_2" })).rejects.toMatchObject({ code: "23505" });
    for (const mal of [{ tipo: "incidente" }, { suceso_id: "suc_3" }, { ...suceso, suceso_numero: null }]) {
      await expect(emitir(mal)).rejects.toMatchObject({ code: "23514" });
    }
  });

  it("REQ-BOL-001: la línea y el km de la concesión se exigen a lo que emite una persona, no al incidente de un suceso", async () => {
    let i = 0;
    const incidente = (cambios: object) => {
      const n = ++i;
      const vinculo = { suceso_id: `suc_borde_${n}`, suceso_numero: "ROC-2027-0001", evento_id: `evt_borde_${n}` };
      return emitir({ tipo: "incidente", ...vinculo, ...cambios });
    };
    expect(await incidente({ linea: "roca", km: 999_999.999 })).toMatchObject({ numero: 1, km: "999999.999" });
    for (const mal of [{ linea: "Roca Sur" }, { linea: "" }, { km: -0.001 }]) {
      await expect(incidente(mal), JSON.stringify(mal)).rejects.toMatchObject({ code: "23514" });
    }
    for (const tipo of ["novedad", "alerta"]) {
      expect((await emitir({ tipo, km: 99_999 })).km).toBe("99999.000");
      for (const mal of [{ linea: "roca" }, { km: 99_999.001 }]) {
        await expect(emitir({ tipo, ...mal }), JSON.stringify(mal)).rejects.toMatchObject({ code: "23514" });
      }
    }
  });

  it("REQ-BOL-001: la base y el dominio reconocen igual a la misma persona", async () => {
    const pares = ["u-1 U-1", "u-1 u-10", "u-ñ U-Ñ", "u-σ U-Σ", "u-i U-İ", "u-ß U-SS"].map((p) => p.split(" "));
    for (const [a = "", b = ""] of pares) {
      const { rows } = await base.poolApp.query(
        "select boletines.clave_de_persona($1) = boletines.clave_de_persona($2) as misma",
        [a, b],
      );
      expect(rows[0]?.misma, `${a} ${b}`).toBe(esLaMismaPersona(a, b));
    }
  });

  it("REQ-BOL-001: la base rechaza una designación propia, una superpuesta y cambiar de quién o para qué es", async () => {
    await expect(designar({ usuario_id: "U", linea: "urquiza" })).rejects.toMatchObject({ code: "23514" });
    // También si solo el alta es propia y el último cambio figura de otra persona.
    const propia = { usuario_id: "u-auto", linea: "urquiza", actualizada_por: "usuario:otra" };
    for (const designado_por of ["usuario:u-auto", "usuario:U-Auto"]) {
      await expect(designar({ ...propia, designado_por }), designado_por).rejects.toMatchObject({ code: "23514" });
    }
    await expect(designar({ usuario_id: PERSONA.toUpperCase() })).rejects.toMatchObject({ code: "23P01" });
    const cambiar = (que: string) =>
      base.poolApp.query(`update boletines.designaciones set ${que}, version = version + 1 where usuario_id = $1`, [
        PERSONA,
      ]);
    for (const que of [
      "usuario_id = 'otra'",
      "linea = 'urquiza'",
      "empresa_id = 'otra'",
      "designado_por = 'usuario:x'",
    ]) {
      await expect(cambiar(que), que).rejects.toMatchObject({ code: "42501" });
    }
    await expect(cambiar(`actualizada_por = 'usuario:${PERSONA}'`)).rejects.toMatchObject({ code: "23514" });
    await cambiar("revocada_en = now()");
    await expect(cambiar("revocada_en = null")).rejects.toMatchObject({ code: "42501" });
  });

  it("cada tabla lleva empresa_id y línea con índice, y el boletín además el ramal (contrato 7.2.10.2)", async () => {
    const { rows } = await base.pool.query<{ indexdef: string }>(
      "select indexdef from pg_indexes where schemaname = 'boletines'",
    );
    const indices = rows.map((r) => r.indexdef);
    expect(indices.some((d) => d.includes("boletines_de_novedades") && d.includes("(empresa_id, linea, ramal)"))).toBe(
      true,
    );
    expect(indices.some((d) => d.includes("designaciones") && d.includes("(empresa_id, linea)"))).toBe(true);
  });

  it("REQ-BOL-001: sin los datos reservados no salen el texto ni la persona designada; con ellos, sí", async () => {
    const destino = await mkdtemp(path.join(tmpdir(), "crm-boletines-exportacion-"));
    try {
      const exportar = async (incluirReservados: boolean) => {
        const carpeta = path.join(destino, String(incluirReservados));
        const manifiesto = await exportarEsquemaCompleto(base.db, {
          esquema: "boletines",
          destino: carpeta,
          formato: "json",
          incluirReservados,
        });
        const archivos = (await readdir(carpeta)).filter((a) => !a.startsWith("manifiesto"));
        const textos = await Promise.all(archivos.map((a) => readFile(path.join(carpeta, a), "utf8")));
        return { manifiesto, todo: textos.join("\n") };
      };
      const sin = await exportar(false);
      expect(sin.todo).toContain("concesionaria");
      for (const dato of [TEXTO, PERSONA]) expect(sin.todo).not.toContain(dato);
      expect(JSON.stringify(sin.manifiesto)).toContain("texto");
      const con = await exportar(true);
      for (const dato of [TEXTO, PERSONA]) expect(con.todo).toContain(dato);
    } finally {
      await rm(destino, { recursive: true, force: true });
    }
  });
});
