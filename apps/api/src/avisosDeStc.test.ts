// La toma de posesión vigente en la lectura de los avisos de STC (T1-396): registro.ts se la pasa a `crearPluginDeStc`
// como fecha civil argentina. La API se compone como en el arranque (`crearApp` + `componerModulos`) contra una base
// efímera migrada, y los avisos los emite la tarea real del módulo con un reloj fijo; nunca mocks de la base.
import type { Kysely } from "@crm/db";
import type { BaseDePrueba } from "@crm/db/pruebas";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { crearTareasDeStc } from "@crm/stc/worker";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";

/** La TdP de desarrollo, la anterior y la vigente. Las dos últimas son lejanas: el resultado no depende del día. */
const DE_DESARROLLO = { tomaDePosesion: "2027-03-01", avisadoEl: "2027-01-29" };
const ANTERIOR = { tomaDePosesion: "2099-03-01", avisadoEl: "2099-01-29" };
const VIGENTE = { tomaDePosesion: "2099-06-01", avisadoEl: "2099-05-02" };

let base: BaseDePrueba;
let identidad: Awaited<ReturnType<typeof identidadDePrueba>>;

/** El aviso de 30 días de una línea sin sistema conectado, emitido con la TdP que regía ese día. */
async function avisar({ tomaDePosesion, avisadoEl }: typeof VIGENTE) {
  const tareas = crearTareasDeStc({
    empresa: USUARIOS_DE_EJEMPLO.concesionario.empresa,
    lineas: ["urquiza"],
    tomaDePosesion,
    reloj: { ahora: () => new Date(`${avisadoEl}T12:00:00-03:00`) },
  });
  for (const tarea of tareas) {
    await tarea.manejar({
      trabajoId: "t-1",
      db: base.db as unknown as Kysely<object>,
      senal: new AbortController().signal,
    });
  }
}

/** Los avisos que ve el concesionario en la API compuesta con ese entorno, los que siguen sin resolver primero. */
async function avisosCon(entorno: Record<string, string>) {
  const app = crearApp({
    db: base.db,
    verificar: identidad.verificar,
    modulos: componerModulos({ pool: base.pool, configuracion: leerConfiguracionDeLosModulos(entorno) }),
  });
  try {
    await app.ready();
    const respuesta = await app.inject({
      method: "GET",
      url: "/stc/sistemas-conectados/avisos",
      headers: { authorization: `Bearer ${await identidad.emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario)}` },
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    const { avisos } = respuesta.json() as { avisos: { avisadoEl: string; sinResolver: boolean }[] };
    return avisos.map((a) => [a.avisadoEl, a.sinResolver]);
  } finally {
    await app.close();
  }
}

beforeAll(async () => {
  base = await baseMigrada();
  identidad = await identidadDePrueba();
  for (const tdp of [DE_DESARROLLO, ANTERIOR, VIGENTE]) await avisar(tdp);
}, 60_000);

afterAll(async () => {
  await base?.cerrar();
});

// Contrato 5.2.1 inc. 7; anexo IV 5.5: el sistema de cada línea se define para la TdP, y si se posterga manda la nueva.
describe("avisos de STC con la toma de posesión de la concesión (T1-396)", () => {
  it("REQ-STC-002: un aviso de una TdP anterior figura resuelto y uno de la vigente, sin resolver", async () => {
    // A las 22 h del 1 de junio en Argentina ya es 2 de junio en UTC: con la fecha UTC, el vigente figuraría resuelto.
    const entorno = { CONCESION_TOMA_DE_POSESION: "2099-06-01T22:00:00-03:00", CONCESION_FIN: "2149-05-31" };
    expect(await avisosCon(entorno)).toEqual([
      [VIGENTE.avisadoEl, true],
      [ANTERIOR.avisadoEl, false],
      [DE_DESARROLLO.avisadoEl, false],
    ]);
  });

  it("REQ-STC-002: en desarrollo, sin la TdP configurada, la API arranca y rige la de desarrollo", async () => {
    expect(await avisosCon({})).toEqual([
      [DE_DESARROLLO.avisadoEl, true],
      [VIGENTE.avisadoEl, false],
      [ANTERIOR.avisadoEl, false],
    ]);
  });
});
