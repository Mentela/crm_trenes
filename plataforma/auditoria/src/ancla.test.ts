// T1-213: `anclarCabeza` no publica la huella de un registro que `historialDelModulo` depura (Ley 25.326, art. 4 y
// 5; técnico 9.1.4 y 9.2.5). Ver «Qué se ancla» en SPEC.md.
import { fileURLToPath } from "node:url";
import type { Kysely } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type Anclaje,
  anclarCabeza,
  auditar,
  comprobarRegistro,
  GENESIS,
  historialDelModulo,
  huellaDeRegistro,
  type RegistroDeAuditoria,
  verificarCadena,
} from "./index.ts";

const carpeta = fileURLToPath(new URL("../db/migraciones", import.meta.url));
const abiertas: BaseDePrueba[] = [];

async function baseMigrada() {
  const base = await crearBaseDePrueba();
  abiertas.push(base);
  await base.migrar([{ esquema: "auditoria", carpeta }]);
  return base;
}

// Cada test cierra las bases que creó al terminar, en serie, y las de beforeAll se cierran al final: acumularlas
// hasta el afterAll agotaba las conexiones del Postgres de CI (max_connections por omisión, 100) mientras corren
// otros archivos (T1-292).
let abiertasAntes = 0;
beforeEach(() => {
  abiertasAntes = abiertas.length;
});
afterEach(async () => {
  for (const abierta of abiertas.splice(abiertasAntes).reverse()) await abierta.cerrar();
});
afterAll(async () => {
  for (const abierta of abiertas.splice(0).reverse()) await abierta.cerrar();
});

type Db = Kysely<Record<string, never>>;

const comun = (db: Db, estado: string) =>
  auditar(db, {
    actor: "usuario:ana",
    accion: "modificar",
    recurso: "sucesos.suceso/S-1",
    antes: null,
    despues: { estado, ramal: "C", km: 101 },
  });

/** Un pedido de una autoridad: el historial le quita `motivo` y `solicitante` para cualquier otra autoridad. */
const pedidoDeAutoridad = (db: Db, campo: "antes" | "despues" = "despues") => {
  const pedido = { autoridad: "JST", motivo: "investigación del descarrilamiento", solicitante: { nombre: "Inés" } };
  return auditar(db, {
    actor: "usuario:beto",
    accion: "registrar-pedido",
    recurso: "sucesos.suceso/S-1",
    antes: campo === "antes" ? pedido : null,
    despues: campo === "despues" ? pedido : null,
  });
};

const guardado = (r: RegistroDeAuditoria) => ({ secuencia: r.secuencia, huella: r.huella });
const anclar = (db: Db, opciones: { anclajes?: Anclaje[] } = {}) => {
  const publicados: Anclaje[] = [];
  return anclarCabeza(db, async (a) => void publicados.push(a), opciones).then((anclaje) => ({ anclaje, publicados }));
};

describe("anclarCabeza: qué registro se ancla", () => {
  it("REQ-PLA-003: cabeza no depurada: el ancla publica la cabeza, igual que hoy", async () => {
    const base = await baseMigrada();
    await comun(base.db, "abierto");
    await pedidoDeAutoridad(base.db);
    const cabeza = await comun(base.db, "en-analisis");

    const { anclaje, publicados } = await anclar(base.db);
    expect(anclaje).toEqual({ secuencia: 3, huella: cabeza.huella });
    expect(anclaje.huella).toBe((await verificarCadena(base.db)).cabeza);
    expect(publicados).toEqual([anclaje]);
  });

  it("REQ-PLA-003: cabeza depurada: el ancla no publica su huella sino la del último registro que no se depura", async () => {
    const base = await baseMigrada();
    await comun(base.db, "abierto");
    const ultimoComun = await comun(base.db, "en-analisis");
    const depurado = await pedidoDeAutoridad(base.db);
    // El historial lo depura para otra autoridad: es el registro que el ancla no tiene que publicar.
    const { registros } = await historialDelModulo("sucesos")(base.db, {
      modulo: "sucesos",
      tipo: "suceso",
      recursos: [{ id: "S-1", empresa: "via-norte", ramal: "C" }],
      empresa: "via-norte",
      autoridad: "CNRT",
    });
    expect(registros.at(-1)).toMatchObject({ secuencia: depurado.secuencia, depurado: true });

    const { anclaje, publicados } = await anclar(base.db);
    expect(anclaje).toEqual({ secuencia: ultimoComun.secuencia, huella: ultimoComun.huella });
    expect(publicados).toEqual([anclaje]);
    expect(publicados.map((a) => a.huella)).not.toContain(depurado.huella);
  });

  it("REQ-PLA-003: varios depurados al final, en `antes` o en `despues`, se saltean todos; sin ninguno que no se depure, se ancla el génesis", async () => {
    const base = await baseMigrada();
    const vacia = await anclar(base.db);
    expect(vacia.anclaje).toEqual({ secuencia: 0, huella: GENESIS });

    const soloDepurados = [await pedidoDeAutoridad(base.db), await pedidoDeAutoridad(base.db, "antes")];
    const { anclaje: genesis } = await anclar(base.db);
    expect(genesis).toEqual({ secuencia: 0, huella: GENESIS });

    const comunDespues = await comun(base.db, "abierto");
    soloDepurados.push(await pedidoDeAutoridad(base.db, "antes"), await pedidoDeAutoridad(base.db));
    const { anclaje } = await anclar(base.db);
    expect(anclaje).toEqual(guardado(comunDespues));
    for (const d of soloDepurados) expect(anclaje.huella).not.toBe(d.huella);
  });

  it("REQ-PLA-003: un `autoridad` sin motivo ni solicitante, o que no es texto, no se depura y se ancla como cualquiera", async () => {
    const base = await baseMigrada();
    await comun(base.db, "abierto");
    await auditar(base.db, {
      actor: "usuario:beto",
      accion: "registrar-pedido",
      recurso: "sucesos.suceso/S-1",
      antes: null,
      despues: { autoridad: "JST", plazo: "48 h" },
    });
    const { anclaje: sinMotivo } = await anclar(base.db);
    expect(sinMotivo.secuencia).toBe(2);

    const raro = await auditar(base.db, {
      actor: "usuario:beto",
      accion: "registrar-pedido",
      recurso: "sucesos.suceso/S-1",
      antes: null,
      despues: { autoridad: { nombre: "JST" }, motivo: "x" },
    });
    expect((await anclar(base.db)).anclaje).toEqual(guardado(raro));
  });

  it("REQ-PLA-003: con el ancla de una cabeza depurada la verificación sigue: verifica la cadena intacta y delata una reescritura", async () => {
    const base = await baseMigrada();
    const primero = await comun(base.db, "abierto");
    const segundo = await comun(base.db, "en-analisis");
    const depurado = await pedidoDeAutoridad(base.db);
    const { anclaje } = await anclar(base.db);
    expect(anclaje.secuencia).toBe(2);

    // La cadena sigue creciendo y se ancla de nuevo contra el ancla anterior.
    await comun(base.db, "cerrado");
    const siguiente = await anclar(base.db, { anclajes: [anclaje] });
    expect(siguiente.anclaje.secuencia).toBe(4);
    const anclajes = [anclaje, siguiente.anclaje];
    expect(await verificarCadena(base.db, { anclajes, lote: 2 })).toMatchObject({ integra: true, registros: 4 });
    expect(await comprobarRegistro(base.db, guardado(primero), { anclajes })).toMatchObject({ estado: "coincide" });
    expect(await comprobarRegistro(base.db, guardado(depurado), { anclajes })).toMatchObject({ estado: "coincide" });

    // Reescribe el registro 2 y rehace la cadena entera con la cabeza (lo que podría el dueño de las tablas).
    const cliente = await base.pool.connect();
    try {
      await cliente.query("set session_replication_role = replica");
      await cliente.query(`update auditoria.registro set despues = '{"estado":"otro"}' where secuencia = 2`);
      const { rows } = await cliente.query<{
        secuencia: string;
        registrado_en: Date;
        actor: string;
        accion: string;
        recurso: string;
        antes: unknown;
        despues: unknown;
      }>("select * from auditoria.registro order by secuencia");
      let anterior = GENESIS;
      for (const fila of rows) {
        const huella = huellaDeRegistro({
          secuencia: Number(fila.secuencia),
          registradoEn: fila.registrado_en,
          actor: fila.actor,
          accion: fila.accion,
          recurso: fila.recurso,
          antes: fila.antes,
          despues: fila.despues,
          huellaAnterior: anterior,
        });
        await cliente.query("update auditoria.registro set huella_anterior = $1, huella = $2 where secuencia = $3", [
          anterior,
          huella,
          fila.secuencia,
        ]);
        anterior = huella;
      }
      await cliente.query("update auditoria.cabeza set huella = $1", [anterior]);
    } finally {
      await cliente.query("reset session_replication_role");
      cliente.release();
    }

    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, registros: 4 });
    expect(await verificarCadena(base.db, { anclajes: [anclaje] })).toMatchObject({
      integra: false,
      primerError: { secuencia: 2, motivo: expect.stringMatching(/anclaje/) },
    });
    expect(await comprobarRegistro(base.db, guardado(segundo), { anclajes: [anclaje] })).toMatchObject({
      estado: "huella-distinta",
    });
  });
});
