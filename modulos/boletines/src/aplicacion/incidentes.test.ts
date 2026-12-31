// El boletín de incidente que nace de un suceso (REQ-BOL-001; SO-001 IV.3.2.1; ADR 0003 y 0009 §3): el suscriptor corre
// con la credencial del worker (`crm_worker`, ADR 0018), en la transacción que recibe, contra PostgreSQL real.
import { crearDb, crearPool, enTransaccion, type Kysely } from "@crm/db";
import type { Evento } from "@crm/eventos";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AHORA, type Entorno, eventoDeSuceso, PROHIBIDOS, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { crearSuscriptoresDeBoletines } from "../worker.ts";

const RUTA = "/boletines/novedades";
let entorno: Entorno;
let pool: ReturnType<typeof crearPool>;
let dbWorker: Kysely<object>;

beforeAll(async () => {
  entorno = await prepararEntorno();
  pool = crearPool({ url: entorno.base.urlWorker });
  dbWorker = crearDb<object>(pool);
});
afterAll(async () => {
  await pool?.end();
  await entorno?.cerrar();
});

/** Como lo corre el despachador: cada evento en su transacción. */
async function recibir(evento: Evento): Promise<void> {
  const [suscriptor] = crearSuscriptoresDeBoletines({ reloj: entorno.reloj });
  await enTransaccion(dbWorker, (trx) => suscriptor?.manejar(evento, trx) ?? Promise.reject(new Error("falta")));
}
const boletinesDe = async (evento: Evento) =>
  entorno.dbDuena
    .selectFrom("boletines.boletines_de_novedades")
    .selectAll()
    .where("suceso_id", "=", (evento.datos as { sucesoId: string }).sucesoId)
    .execute();
const serie = async (linea: string) =>
  (
    await entorno.dbDuena
      .selectFrom("boletines.boletines_de_novedades")
      .select("numero")
      .where("linea", "=", linea)
      .orderBy("numero")
      .execute()
  ).map((f) => f.numero);

describe("boletín de incidente desde un suceso", () => {
  it("REQ-BOL-001: queda vinculado al suceso, numerado, auditado y publicado, con lo mínimo", async () => {
    const evento = eventoDeSuceso();
    await recibir(evento);
    const { sucesoId } = evento.datos as { sucesoId: string };
    const { cuerpo } = await entorno.pedir(USUARIOS.jefatura, "GET", `${RUTA}?tipo=incidente`);
    expect(cuerpo.boletines).toEqual([
      {
        id: expect.stringMatching(/^bno_/),
        numero: 1,
        tipo: "incidente",
        empresaId: "concesionaria",
        linea: "belgrano",
        ramal: "c3",
        km: 87.125,
        texto: "Incidente vinculado al suceso BEL-2027-0001. Sus datos se consultan en el suceso.",
        autor: "sistema:boletines.incidentes-desde-sucesos",
        emitidoEn: new Date(AHORA).toISOString(),
        sucesoId,
        sucesoNumero: "BEL-2027-0001",
      },
    ]);
    const [boletin] = cuerpo.boletines;
    const auditoria = await entorno.auditoria(`boletines.novedad/${boletin.id}`);
    expect(auditoria).toEqual([
      {
        accion: "emitir",
        actor: "sistema:boletines.incidentes-desde-sucesos",
        antes: null,
        despues: { ...boletin, texto: "[reservado]", eventoId: evento.id },
      },
    ]);
    const publicados = await entorno.eventos("boletines.novedad.emitida");
    expect(publicados.map((e) => e.datos)).toMatchObject([{ boletinId: boletin.id, tipo: "incidente", sucesoId }]);

    // Ley 25.326, art. 4 inc. 1: ni personas, ni cantidad de víctimas, ni textos del suceso, en ningún lado.
    const todo = JSON.stringify([await boletinesDe(evento), auditoria, publicados]);
    for (const dato of PROHIBIDOS) expect(todo).not.toContain(dato);
  });

  it("REQ-BOL-001: el mismo evento otra vez, también a la vez, no emite otro ni consume un número", async () => {
    const evento = eventoDeSuceso({ linea: "urquiza" });
    await Promise.all([recibir(evento), recibir(evento), recibir(evento)]);
    await recibir(evento);
    // Otro evento de alta del mismo suceso tampoco: un suceso tiene un boletín de incidente.
    await recibir({ ...evento, id: "evt_otro" });
    expect(await boletinesDe(evento)).toHaveLength(1);
    expect(await serie("urquiza")).toEqual([1]);
    const publicados = await entorno.eventos("boletines.novedad.emitida");
    expect(publicados.filter((e) => e.datos.linea === "urquiza")).toHaveLength(1);
  });

  it("REQ-BOL-001: sucesos simultáneos y en otro orden que el de los hechos dan una serie sin huecos", async () => {
    const eventos = Array.from({ length: 8 }, (_, i) =>
      eventoDeSuceso(
        { linea: "san-martin", numero: `SAN-2027-000${8 - i}` },
        { ocurrido: new Date(Date.UTC(2027, 1, 20 - i)) },
      ),
    );
    await Promise.all([...eventos, ...eventos].map(recibir));
    expect(await serie("san-martin")).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("REQ-BOL-001: un evento que no se puede leer falla solo él, sin repetir sus datos, y los demás siguen", async () => {
    const antes = await entorno.guardado();
    const ilegibles = [
      eventoDeSuceso({ sucesoId: null }),
      eventoDeSuceso({ numero: PROHIBIDOS[2] }),
      eventoDeSuceso({ linea: "roca" }),
      eventoDeSuceso({ ramal: PROHIBIDOS[0] }),
      eventoDeSuceso({ km: "12" }),
      eventoDeSuceso({ empresaId: "" }),
      eventoDeSuceso({}, { datos: null as never }),
      // Una versión que este lector no conoce se ve en las fallas del worker: no se pierde un incidente en silencio.
      eventoDeSuceso({}, { version: 2 }),
    ];
    const bueno = eventoDeSuceso();
    const resultados = await Promise.allSettled([...ilegibles, bueno].map(recibir));
    expect(resultados.map((r) => r.status)).toEqual([...ilegibles.map(() => "rejected"), "fulfilled"]);
    for (const r of resultados) {
      if (r.status !== "rejected") continue;
      expect(r.reason.name).toBe("EventoDeSucesoIlegible");
      for (const dato of PROHIBIDOS) expect(String(r.reason.message)).not.toContain(dato);
    }
    expect(await entorno.guardado()).toEqual({
      ...antes,
      boletines: antes.boletines + 1,
      registros: antes.registros + 1,
      eventos: antes.eventos + 1,
    });
  });

  it("REQ-BOL-001: con la auditoría ocupada falla, no deja nada y al reintentar entra con el número que seguía", async () => {
    const evento = eventoDeSuceso();
    const antes = await entorno.guardado();
    const numeros = await serie("belgrano");
    await expect(entorno.conLaAuditoriaOcupada(() => recibir(evento))).rejects.toMatchObject({
      codigo: "auditoria-ocupada",
    });
    expect(await entorno.guardado()).toEqual(antes);
    await recibir(evento);
    expect((await boletinesDe(evento))[0]?.numero).toBe(numeros.length + 1);
  });

  it("REQ-BOL-001: lo ve quien ya puede ver ese suceso y la concesionaria; nadie más", async () => {
    const evento = eventoDeSuceso({ empresaId: "cargas-sur", numero: "BEL-2027-0900" });
    await recibir(evento);
    const [fila] = await boletinesDe(evento);
    const leer = async (quien: Parameters<Entorno["pedir"]>[0]) =>
      (await entorno.pedir(quien, "GET", `${RUTA}/${fila?.id}`)).estado;
    // El operador que registró el suceso, y la concesionaria aunque el suceso sea de otra empresa.
    expect(await leer(USUARIOS.operador)).toBe(200);
    expect(await leer(USUARIOS.jefatura)).toBe(200);
    expect(await leer(USUARIOS.otroOperador)).toBe(404);
    // Su alcance no llega a la empresa del suceso, aunque sea de su ramal.
    expect(await leer(USUARIOS.subcontratista)).toBe(404);
    // Concesionario y operador a la vez: la plataforma lo rechaza antes de llegar al módulo (contrato 7.2.10.2).
    expect(await leer(USUARIOS.mixto)).toBe(403);
    const vistos = async (quien: Parameters<Entorno["pedir"]>[0]) =>
      (await entorno.pedir(quien, "GET", RUTA)).cuerpo.boletines.map((b: { empresaId: string }) => b.empresaId);
    expect(await vistos(USUARIOS.operador)).toEqual(["cargas-sur"]);
    expect(await vistos(USUARIOS.otroOperador)).toEqual([]);
    expect(await vistos(USUARIOS.jefatura)).toContain("cargas-sur");
  });
});
