// Modo degradado del STC (ADR 0019; REQ-STC-002; contrato 7.7.2): con una línea sin sistema conectado, con el
// simulador o con su instrumento fuera de vigencia, la API arranca igual. Las rutas de operación de STC y tráfico de esa
// línea responden 503 `stc-no-habilitado` con el motivo; el resto de la API, las otras líneas y la configuración del
// sistema conectado (/stc/sistemas-conectados) siguen normales. Antes de la TdP, «sin-sistema» no degrada.

import { randomUUID } from "node:crypto";
import { request as pedirPorHttp } from "node:http";
import { crearDb, crearPool } from "@crm/db";
import type { BaseDePrueba } from "@crm/db/pruebas";
import type { Usuario } from "@crm/identidad";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import type { Reloj } from "@crm/nucleo";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { componerEvaluacionDelStc, componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { crearLog } from "./log.ts";
import {
  crearModoDegradado,
  esErrorPermanente,
  type LineaDegradada,
  lineasQueSeDegradan,
  stcNoHabilitado,
} from "./modoDegradado.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";

const SISTEMAS = "/stc/sistemas-conectados";
const DECISIONES = "/trafico/decisiones-de-sistema";

describe("qué líneas se degradan (ADR 0019)", () => {
  const sinSistema = (linea: string): LineaDegradada => ({
    linea,
    motivo: "sin-sistema",
    detalle: `La línea ${linea} no tiene un sistema conectado vigente`,
  });
  const conSimulador: LineaDegradada = {
    linea: "urquiza",
    motivo: "simulador",
    detalle: "La línea urquiza tiene configurado el simulador del STC",
  };

  it("REQ-STC-002: antes de la TdP, una línea sin sistema conectado no se degrada; con el simulador, sí", () => {
    const degradadas = lineasQueSeDegradan([sinSistema("belgrano"), conSimulador], {
      hoy: "2027-02-28",
      tomaDePosesion: "2027-03-01",
    });

    expect(degradadas).toEqual([conSimulador]);
  });

  it("REQ-STC-002: desde el día de la TdP, una línea sin sistema conectado se degrada", () => {
    for (const hoy of ["2027-03-01", "2027-03-02"]) {
      expect(
        lineasQueSeDegradan([sinSistema("belgrano"), conSimulador], { hoy, tomaDePosesion: "2027-03-01" }),
      ).toEqual([sinSistema("belgrano"), conSimulador]);
    }
  });

  it("REQ-STC-002: el 503 dice la línea y el motivo, y remite al ADR 0019 y a la configuración por la API", () => {
    const error = stcNoHabilitado([conSimulador]);

    expect(error.estado).toBe(503);
    expect(error.codigo).toBe("stc-no-habilitado");
    expect(error.message).toMatch(/La línea urquiza tiene configurado el simulador del STC/);
    expect(error.message).toMatch(/ADR 0019/);
    expect(error.message).toMatch(/\/stc\/sistemas-conectados/);
    expect(error.message).not.toMatch(/revisión de T1-84/);
  });

  it("REQ-STC-002: el 503 no expone la referencia ni las fechas de la licencia o del contrato (contrato 7.2.10.2)", () => {
    const error = stcNoHabilitado([
      {
        linea: "urquiza",
        motivo: "instrumento-vencido",
        detalle: "La licencia LIC-2024-7 de la línea urquiza venció el 2025-12-31",
      },
      {
        linea: "belgrano",
        motivo: "instrumento-no-vigente",
        detalle: "La contrato CT-9 de la línea belgrano rige desde el 2027-01-01",
      },
    ]);

    expect(error.message).toMatch(/La línea urquiza tiene vencida la licencia o el contrato del STC/);
    expect(error.message).toMatch(/La línea belgrano tiene una licencia o un contrato del STC que todavía no rige/);
    for (const dato of ["LIC-2024-7", "2025-12-31", "CT-9", "2027-01-01"]) expect(error.message).not.toContain(dato);
  });
});

describe("rutas en modo degradado (ADR 0019)", () => {
  // Después de la TdP: «sin-sistema» degrada. El reloj es fijo para que las vigencias no dependan del día del test.
  const CONFIGURACION = leerConfiguracionDeLosModulos({ CONCESION_TOMA_DE_POSESION: "2026-03-01T00:00:00-03:00" });
  const reloj: Reloj = { ahora: () => new Date("2026-12-10T12:00:00-03:00") };
  const vigente = { tipo: "licencia", referencia: "LIC-VIGENTE", vigenteDesde: "2024-01-01", venceEl: "2099-12-31" };
  const real = (linea: string) => ({ linea, tipo: "stc_bcyl", nombre: `STC en ${linea}`, instrumento: vigente });

  let base: BaseDePrueba;
  let app: FastifyInstance;
  let autorizacion: { authorization: string };
  let tokenDe: (usuario: Usuario) => Promise<string>;
  let verificarToken: Awaited<ReturnType<typeof identidadDePrueba>>["verificar"];
  const modulosDeLaApp = () => componerModulos({ pool: base.pool, configuracion: CONFIGURACION });
  let decisionDeBelgrano: { id: string; version: number };
  let decisionDeUrquiza: { id: string };

  beforeAll(async () => {
    base = await baseMigrada();
    const { verificar, emisor } = await identidadDePrueba();
    verificarToken = verificar;
    tokenDe = (usuario) => emisor.tokenDe(usuario);
    autorizacion = { authorization: `Bearer ${await tokenDe(USUARIOS_DE_EJEMPLO.concesionario)}` };
    const modulos = () => componerModulos({ pool: base.pool, configuracion: CONFIGURACION });

    // Antes del modo degradado: el sistema real de urquiza y san-martin (belgrano queda sin sistema) y las decisiones
    // de tráfico de belgrano y urquiza.
    const previa = crearApp({ db: base.db, verificar, modulos: modulos() });
    try {
      for (const linea of ["urquiza", "san-martin"]) {
        const alta = await previa.inject({
          method: "POST",
          url: SISTEMAS,
          headers: autorizacion,
          payload: { ...real(linea), rigeDesde: "2024-01-01" },
        });
        expect(alta.statusCode, alta.body).toBe(201);
      }
      const decision = async (linea: string) => {
        const alta = await previa.inject({
          method: "POST",
          url: DECISIONES,
          headers: autorizacion,
          payload: { linea, firmaDelContrato: "2025-11-02", tomaDePosesion: "2026-03-01" },
        });
        expect(alta.statusCode, alta.body).toBe(201);
        return alta.json();
      };
      decisionDeBelgrano = await decision("belgrano");
      decisionDeUrquiza = await decision("urquiza");
    } finally {
      await previa.close();
    }

    const modoDegradado = crearModoDegradado({
      ...componerEvaluacionDelStc({ pool: base.pool, configuracion: CONFIGURACION, reloj }),
      db: base.db,
      log: crearLog("silent"),
      reloj,
    });
    app = crearApp({ db: base.db, verificar, modulos: modulos(), modoDegradado });
    await app.ready();
    await modoDegradado.iniciar();
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await base?.cerrar();
  });

  const pedir = (method: "GET" | "POST" | "PATCH", url: string, payload?: object) =>
    app.inject({ method, url, headers: autorizacion, ...(payload ? { payload } : {}) });

  function esStcNoHabilitado(respuesta: Awaited<ReturnType<typeof pedir>>, linea: string) {
    expect(respuesta.statusCode, respuesta.body).toBe(503);
    expect(respuesta.headers["content-type"]).toMatch(/application\/problem\+json/);
    expect(respuesta.json()).toMatchObject({ status: 503, codigo: "stc-no-habilitado" });
    expect(respuesta.json().detail).toContain(`La línea ${linea} no tiene un sistema conectado vigente`);
  }

  it("REQ-STC-002: las rutas de tráfico de la línea degradada responden 503 stc-no-habilitado con el motivo", async () => {
    esStcNoHabilitado(await pedir("GET", `${DECISIONES}?linea=belgrano`), "belgrano");
    esStcNoHabilitado(await pedir("GET", `${DECISIONES}/${decisionDeBelgrano.id}`), "belgrano");
    // Sin filtro, el listado traería decisiones de la línea degradada.
    esStcNoHabilitado(await pedir("GET", DECISIONES), "belgrano");
  });

  it("REQ-STC-002: una escritura de tráfico en la línea degradada da 503 y no cambia nada", async () => {
    esStcNoHabilitado(
      await pedir("PATCH", `${DECISIONES}/${decisionDeBelgrano.id}`, {
        version: decisionDeBelgrano.version,
        decision: "mantener_bcyl",
        decididaEl: "2025-12-01",
      }),
      "belgrano",
    );
    esStcNoHabilitado(
      await pedir("POST", DECISIONES, {
        linea: "belgrano",
        firmaDelContrato: "2025-11-02",
        tomaDePosesion: "2026-03-01",
      }),
      "belgrano",
    );
    const { rows } = await base.pool.query<{ version: number }>(
      "select version from trafico.decisiones_de_sistema where id = $1",
      [decisionDeBelgrano.id],
    );
    expect(rows[0]?.version).toBe(decisionDeBelgrano.version);
  });

  it("REQ-STC-002: las rutas de tráfico de otra línea, la salud y otros módulos responden normal", async () => {
    expect((await pedir("GET", `${DECISIONES}?linea=urquiza`)).statusCode).toBe(200);
    expect((await pedir("GET", `${DECISIONES}/${decisionDeUrquiza.id}`)).statusCode).toBe(200);
    expect((await pedir("GET", "/salud")).statusCode).toBe(200);
    expect((await pedir("GET", "/sucesos")).statusCode).toBe(200);
  });

  // ADR 0019 §1; contrato 7.7.2: el corte y su respuesta no cambian porque la dirección separe la consulta con «#».
  it("REQ-STC-002: una dirección con «#» se corta donde la corta el enrutador: el 503 es el mismo y no repite la consulta", async () => {
    // Por la red: `app.inject` no manda el «#».
    await app.listen({ port: 0, host: "127.0.0.1" });
    const { port } = app.server.address() as { port: number };
    const pedirPorLaRed = (method: "GET" | "PATCH", path: string, payload?: object) =>
      new Promise<{ estado: number | undefined; cuerpo: string }>((listo, fallar) => {
        const headers = { ...autorizacion, ...(payload ? { "content-type": "application/json" } : {}) };
        pedirPorHttp({ port, host: "127.0.0.1", method, path, headers }, (respuesta) => {
          let cuerpo = "";
          respuesta.on("data", (parte) => {
            cuerpo += String(parte);
          });
          respuesta.on("end", () => listo({ estado: respuesta.statusCode, cuerpo }));
        })
          .on("error", fallar)
          .end(payload && JSON.stringify(payload));
      });

    const recurso = `${DECISIONES}/${decisionDeBelgrano.id}`;
    for (const consulta of ["#dato=reservado", "#dato=reservado?a=b", "?a=b#dato=reservado", "#a/dato=reservado"]) {
      const cambio = { version: decisionDeBelgrano.version, decision: "mantener_bcyl", decididaEl: "2025-12-01" };
      for (const respuesta of [
        await pedirPorLaRed("GET", `${recurso}${consulta}`),
        await pedirPorLaRed("PATCH", `${recurso}${consulta}`, cambio),
      ]) {
        expect(respuesta.estado, `${consulta} ${respuesta.cuerpo}`).toBe(503);
        expect(JSON.parse(respuesta.cuerpo)).toMatchObject({ codigo: "stc-no-habilitado", instance: recurso });
        expect(respuesta.cuerpo).not.toContain("reservado");
      }
    }
    // Lo que sigue al «#» es la consulta: el filtro por línea vale igual que con «?».
    expect((await pedirPorLaRed("GET", `${DECISIONES}#linea=belgrano`)).estado).toBe(503);
    expect((await pedirPorLaRed("GET", `${DECISIONES}#linea=urquiza`)).estado).toBe(200);
  });

  it("REQ-STC-002: sin token sigue siendo 401, no 503: el modo degradado no dice nada a quien no se autenticó", async () => {
    const respuesta = await app.inject({ method: "GET", url: `${DECISIONES}?linea=belgrano` });
    expect(respuesta.statusCode).toBe(401);
  });

  it("REQ-STC-002: la configuración del sistema conectado responde 200 y, al cargarla, la línea vuelve a operar", async () => {
    expect((await pedir("GET", SISTEMAS)).statusCode).toBe(200);
    expect((await pedir("GET", `${SISTEMAS}?linea=belgrano`)).statusCode).toBe(200);
    // Solo el concesionario la carga: un operador recibe 403 aunque la línea esté degradada.
    const operador = await app.inject({
      method: "POST",
      url: SISTEMAS,
      headers: { authorization: `Bearer ${await tokenDe(USUARIOS_DE_EJEMPLO.operador)}` },
      payload: { ...real("belgrano"), rigeDesde: "2024-01-01" },
    });
    expect(operador.statusCode, operador.body).toBe(403);

    const alta = await pedir("POST", SISTEMAS, { ...real("belgrano"), rigeDesde: "2024-01-01" });
    expect(alta.statusCode, alta.body).toBe(201);

    expect((await pedir("GET", `${DECISIONES}?linea=belgrano`)).statusCode).toBe(200);
    expect((await pedir("GET", `${DECISIONES}/${decisionDeBelgrano.id}`)).statusCode).toBe(200);
  });

  // Un modo degradado con la evaluación fija: urquiza con la licencia vencida (con su referencia y su fecha en el detalle).
  const licenciaVencida: LineaDegradada = {
    linea: "urquiza",
    motivo: "instrumento-vencido",
    detalle: "La licencia LIC-2024-7 de la línea urquiza venció el 2025-12-31",
  };

  async function appConUrquizaVencida() {
    const modo = crearModoDegradado({
      empresa: CONFIGURACION.concesion.empresa,
      evaluar: async () => [licenciaVencida],
      db: base.db,
      log: crearLog("silent"),
      reloj,
    });
    const otra = crearApp({ db: base.db, verificar: verificarToken, modulos: modulosDeLaApp(), modoDegradado: modo });
    await otra.ready();
    await modo.iniciar();
    return otra;
  }

  const sinDatosDelInstrumento = (cuerpo: string) => {
    expect(cuerpo).not.toContain("LIC-2024-7");
    expect(cuerpo).not.toContain("2025-12-31");
  };

  it("REQ-STC-002: quien no tiene la línea degradada de la concesionaria en su alcance no recibe el 503 ni la configuración del STC", async () => {
    const otra = await appConUrquizaVencida();
    try {
      // El operador es de otra empresa: responde el handler (su lista o su 403), no el modo degradado.
      const operador = { authorization: `Bearer ${await tokenDe(USUARIOS_DE_EJEMPLO.operador)}` };
      for (const url of [`${DECISIONES}?linea=urquiza`, DECISIONES, `${DECISIONES}/${decisionDeUrquiza.id}`]) {
        const respuesta = await otra.inject({ method: "GET", url, headers: operador });
        expect(respuesta.statusCode, respuesta.body).not.toBe(503);
        sinDatosDelInstrumento(respuesta.body);
      }
      const edicion = await otra.inject({
        method: "PATCH",
        url: `${DECISIONES}/${decisionDeUrquiza.id}`,
        headers: operador,
        payload: { version: 1, linea: "urquiza" },
      });
      expect(edicion.statusCode, edicion.body).not.toBe(503);
      sinDatosDelInstrumento(edicion.body);
    } finally {
      await otra.close();
    }
  });

  it("REQ-STC-002: una escritura sobre un id que no existe responde 404 aunque el cuerpo nombre la línea degradada", async () => {
    const otra = await appConUrquizaVencida();
    try {
      const respuesta = await otra.inject({
        method: "PATCH",
        url: `${DECISIONES}/${randomUUID()}`,
        headers: autorizacion,
        payload: { version: 1, linea: "urquiza" },
      });
      expect(respuesta.statusCode, respuesta.body).toBe(404);
      sinDatosDelInstrumento(respuesta.body);
    } finally {
      await otra.close();
    }
  });

  it("REQ-STC-002: el concesionario recibe el 503 con el motivo genérico, sin la referencia ni las fechas del instrumento", async () => {
    const otra = await appConUrquizaVencida();
    try {
      const respuesta = await otra.inject({ method: "GET", url: `${DECISIONES}?linea=urquiza`, headers: autorizacion });
      expect(respuesta.statusCode, respuesta.body).toBe(503);
      expect(respuesta.json()).toMatchObject({ codigo: "stc-no-habilitado" });
      expect(respuesta.json().detail).toContain("La línea urquiza tiene vencida la licencia o el contrato del STC");
      sinDatosDelInstrumento(respuesta.body);
    } finally {
      await otra.close();
    }
  });

  it("REQ-STC-002: con una línea degradada, el listado sin línea da 503 siempre (aunque la página no tenga ítems de ella) y pide filtrar; por línea, las otras responden normal", async () => {
    // Belgrano y urquiza tienen decisiones; san-martin, ninguna: la página sin filtro no tiene ítems de san-martin.
    const modo = crearModoDegradado({
      empresa: CONFIGURACION.concesion.empresa,
      evaluar: async () => [{ linea: "san-martin", motivo: "simulador", detalle: "simulador en san-martin" }],
      db: base.db,
      log: crearLog("silent"),
      reloj,
    });
    const otra = crearApp({ db: base.db, verificar: verificarToken, modulos: modulosDeLaApp(), modoDegradado: modo });
    try {
      await otra.ready();
      await modo.iniciar();
      const sinFiltro = await otra.inject({ method: "GET", url: DECISIONES, headers: autorizacion });
      expect(sinFiltro.statusCode, sinFiltro.body).toBe(503);
      expect(sinFiltro.json().detail).toContain("La línea san-martin tiene configurado el simulador del STC");
      expect(sinFiltro.json().detail).toContain("?linea=");
      for (const linea of ["belgrano", "urquiza"]) {
        const porLinea = await otra.inject({
          method: "GET",
          url: `${DECISIONES}?linea=${linea}`,
          headers: autorizacion,
        });
        expect(porLinea.statusCode, porLinea.body).toBe(200);
        expect(porLinea.json().decisiones.length).toBeGreaterThan(0);
      }
    } finally {
      await otra.close();
    }
  });

  it("REQ-STC-002: el modo reevalúa a más tardar al minuto aunque no se invalide (otra réplica cargó la configuración)", async () => {
    let ahora = new Date("2026-12-10T12:00:00-03:00").getTime();
    const relojMovil: Reloj = { ahora: () => new Date(ahora) };
    let evaluaciones = 0;
    let resultado: LineaDegradada[] = [licenciaVencida];
    const modo = crearModoDegradado({
      empresa: CONFIGURACION.concesion.empresa,
      evaluar: async () => {
        evaluaciones += 1;
        return resultado;
      },
      db: base.db,
      log: crearLog("silent"),
      reloj: relojMovil,
    });
    expect(await modo.iniciar()).toEqual([licenciaVencida]);
    // Otra instancia carga la licencia: esta no recibe la invalidación.
    resultado = [];
    ahora += 59_000;
    expect(await modo.vigentes()).toEqual([licenciaVencida]);
    expect(evaluaciones).toBe(1);
    ahora += 1_000;
    expect(await modo.vigentes()).toEqual([]);
    expect(evaluaciones).toBe(2);
  });
});

describe("auditoría de los cambios del modo degradado (ADR 0019 §3; técnico 9.1.4)", () => {
  // Contrato 7.7.2 y técnico 9.1.4: cada cambio del conjunto de líneas degradadas queda en el registro inviolable. Si
  // la auditoría de un cambio falla, el cambio queda pendiente y se vuelve a auditar en las evaluaciones siguientes.
  const empresa = leerConfiguracionDeLosModulos({ CONCESION_TOMA_DE_POSESION: "2026-03-01T00:00:00-03:00" }).concesion
    .empresa;
  const vencida: LineaDegradada = {
    linea: "urquiza",
    motivo: "instrumento-vencido",
    detalle: "La licencia LIC-2024-7 de la línea urquiza venció el 2025-12-31",
  };
  const simulador: LineaDegradada = {
    linea: "belgrano",
    motivo: "simulador",
    detalle: "La línea belgrano tiene configurado el simulador del STC",
  };

  let base: BaseDePrueba;
  beforeAll(async () => {
    base = await baseMigrada();
  }, 60_000);
  afterAll(async () => {
    await base?.cerrar();
  });

  /**
   * Un modo sobre una base propia de una sola conexión como crm_app: con `fallarAuditoria(true)` la sesión pasa a solo
   * lectura y la auditoría falla de verdad en la base (no es un doble), hasta `fallarAuditoria(false)`.
   */
  async function modoDePrueba(
    inicial: readonly LineaDegradada[],
    { topeDePendientes, topeDeCierreMs }: { topeDePendientes?: number; topeDeCierreMs?: number } = {},
  ) {
    const pool = crearPool({ url: base.urlApp, max: 1, idleTimeoutMillis: 0 });
    const db = crearDb<object>(pool);
    let ahora = new Date("2026-12-10T12:00:00-03:00").getTime();
    let resultado = inicial;
    const errores: string[] = [];
    /** Las líneas de error completas del log (el registro de respaldo de lo que no se pudo auditar). */
    const lineasDeError: Record<string, unknown>[] = [];
    const log = crearLog("info", {
      write: (linea: string) => {
        const registro = JSON.parse(linea) as { level: number; msg: string };
        if (registro.level >= 50) {
          errores.push(registro.msg);
          lineasDeError.push(registro);
        }
      },
    });
    const modo = crearModoDegradado({
      empresa,
      evaluar: async () => resultado,
      db,
      log,
      reloj: { ahora: () => new Date(ahora) },
      ...(topeDePendientes ? { topeDePendientes } : {}),
      ...(topeDeCierreMs ? { topeDeCierreMs } : {}),
    });
    return {
      modo,
      errores,
      lineasDeError,
      evaluarDe: (lineas: readonly LineaDegradada[]) => {
        resultado = lineas;
      },
      /** Pasa el plazo de reevaluación (REEVALUAR_MS): el próximo pedido de operación reevalúa. */
      pasarUnMinuto: () => {
        ahora += 60_000;
        return new Date(ahora).toISOString();
      },
      fallarAuditoria: (fallar: boolean) =>
        pool.query(`set default_transaction_read_only = ${fallar ? "on" : "off"}`).then(() => undefined),
      cerrar: () => db.destroy(),
    };
  }

  async function cambiosAuditados() {
    const { rows } = await base.pool.query<{ despues: { lineasDegradadas: unknown[]; evaluadoEn: string } }>(
      "select despues from auditoria.registro where actor = 'sistema:api.modo-degradado' " +
        "and despues->>'momento' = 'cambio' order by secuencia",
    );
    return rows.map((r) => r.despues);
  }

  it("REQ-STC-002: si falla la auditoría de un cambio, la evaluación siguiente lo vuelve a auditar y queda un solo registro, con el momento en que se evaluó", async () => {
    const antes = (await cambiosAuditados()).length;
    const prueba = await modoDePrueba([vencida]);
    try {
      expect(await prueba.modo.iniciar()).toEqual([vencida]);

      await prueba.fallarAuditoria(true);
      prueba.evaluarDe([]);
      const evaluadoEn = prueba.pasarUnMinuto();
      // El pedido no espera a la auditoría: responde con el estado nuevo y el error queda en el log.
      expect(await prueba.modo.vigentes()).toEqual([]);
      expect(prueba.errores).toContain("no se pudo auditar el cambio del modo degradado");
      expect((await cambiosAuditados()).length).toBe(antes);

      await prueba.fallarAuditoria(false);
      prueba.pasarUnMinuto();
      expect(await prueba.modo.vigentes()).toEqual([]);
      // Sin cambio nuevo, el reintento corre en segundo plano (el pedido no lo espera): se espera para mirar la base.
      await prueba.modo.esperarAuditoria();
      const cambios = (await cambiosAuditados()).slice(antes);
      expect(cambios).toEqual([{ momento: "cambio", lineasDegradadas: [], evaluadoEn }]);

      // Ya auditado: las evaluaciones siguientes sin cambio no lo repiten.
      prueba.pasarUnMinuto();
      await prueba.modo.vigentes();
      await prueba.modo.esperarAuditoria();
      expect((await cambiosAuditados()).slice(antes)).toHaveLength(1);
    } finally {
      await prueba.cerrar();
    }
  });

  it("REQ-STC-002: mientras la auditoría sigue fallando, el cambio sigue pendiente; un cambio intermedio no se pierde y se auditan los dos, en orden", async () => {
    const antes = (await cambiosAuditados()).length;
    const prueba = await modoDePrueba([vencida]);
    try {
      await prueba.modo.iniciar();

      await prueba.fallarAuditoria(true);
      prueba.evaluarDe([]);
      const primero = prueba.pasarUnMinuto();
      expect(await prueba.modo.vigentes()).toEqual([]);
      // Sigue fallando: el cambio sigue pendiente, sin registro.
      prueba.pasarUnMinuto();
      expect(await prueba.modo.vigentes()).toEqual([]);
      await prueba.modo.esperarAuditoria();
      expect((await cambiosAuditados()).length).toBe(antes);
      // Otro cambio mientras tanto (el simulador en belgrano), que tampoco se puede auditar.
      prueba.evaluarDe([simulador]);
      const segundo = prueba.pasarUnMinuto();
      expect(await prueba.modo.vigentes()).toEqual([simulador]);
      expect((await cambiosAuditados()).length).toBe(antes);
      expect(prueba.errores.length).toBeGreaterThanOrEqual(3);

      await prueba.fallarAuditoria(false);
      prueba.pasarUnMinuto();
      expect(await prueba.modo.vigentes()).toEqual([simulador]);
      await prueba.modo.esperarAuditoria();
      expect((await cambiosAuditados()).slice(antes)).toEqual([
        { momento: "cambio", lineasDegradadas: [], evaluadoEn: primero },
        { momento: "cambio", lineasDegradadas: [simulador], evaluadoEn: segundo },
      ]);
    } finally {
      await prueba.cerrar();
    }
  });

  it("REQ-STC-002: cada fallo de la auditoría deja en el log de error el contenido completo de cada cambio pendiente (el log es el registro de respaldo)", async () => {
    const prueba = await modoDePrueba([vencida]);
    try {
      await prueba.modo.iniciar();
      await prueba.fallarAuditoria(true);
      prueba.evaluarDe([]);
      const primero = prueba.pasarUnMinuto();
      await prueba.modo.vigentes();
      prueba.evaluarDe([simulador]);
      const segundo = prueba.pasarUnMinuto();
      await prueba.modo.vigentes();

      const fallos = prueba.lineasDeError.filter((l) => l.msg === "no se pudo auditar el cambio del modo degradado");
      expect(fallos.at(-1)).toMatchObject({
        cambiosPendientes: 2,
        pendientes: [
          { momento: "cambio", lineasDegradadas: [], evaluadoEn: primero },
          { momento: "cambio", lineasDegradadas: [simulador], evaluadoEn: segundo },
        ],
      });
    } finally {
      await prueba.modo.cerrar();
      await prueba.cerrar();
    }
  });

  it("REQ-STC-002: al cerrar, un último intento audita los cambios pendientes", async () => {
    const antes = (await cambiosAuditados()).length;
    const prueba = await modoDePrueba([vencida]);
    try {
      await prueba.modo.iniciar();
      await prueba.fallarAuditoria(true);
      prueba.evaluarDe([]);
      const evaluadoEn = prueba.pasarUnMinuto();
      await prueba.modo.vigentes();
      expect((await cambiosAuditados()).length).toBe(antes);

      await prueba.fallarAuditoria(false);
      await prueba.modo.cerrar();
      expect((await cambiosAuditados()).slice(antes)).toEqual([
        { momento: "cambio", lineasDegradadas: [], evaluadoEn },
      ]);
    } finally {
      await prueba.cerrar();
    }
  });

  it("REQ-STC-002: si al cerrar la auditoría sigue fallando, la cola completa queda en el log de error", async () => {
    const prueba = await modoDePrueba([vencida]);
    try {
      await prueba.modo.iniciar();
      await prueba.fallarAuditoria(true);
      prueba.evaluarDe([simulador]);
      const evaluadoEn = prueba.pasarUnMinuto();
      await prueba.modo.vigentes();

      await prueba.modo.cerrar();
      expect(
        prueba.lineasDeError.find(
          (l) => l.msg === "la API se cierra con cambios del modo degradado sin auditar: quedan solo en este log",
        ),
      ).toMatchObject({
        cambiosPendientes: 1,
        pendientes: [{ momento: "cambio", lineasDegradadas: [simulador], evaluadoEn }],
      });
    } finally {
      await prueba.cerrar();
    }
  });

  it("REQ-STC-002: con la base colgada al cerrar, la cola completa queda en el log de error antes de esperar y cerrar() vuelve al vencer su tope", async () => {
    const antes = (await cambiosAuditados()).length;
    const prueba = await modoDePrueba([vencida], { topeDeCierreMs: 300 });
    // Otra sesión toma la cabeza de la auditoría: el registro del último intento queda esperando el bloqueo (colgado).
    const bloqueo = await base.pool.connect();
    try {
      await prueba.modo.iniciar();
      await prueba.fallarAuditoria(true);
      prueba.evaluarDe([simulador]);
      const evaluadoEn = prueba.pasarUnMinuto();
      await prueba.modo.vigentes();
      await prueba.fallarAuditoria(false);
      await bloqueo.query("begin");
      await bloqueo.query("select * from auditoria.cabeza for update");

      const cerrado = prueba.modo.cerrar().then(() => "cerrado");
      // Antes de esperar nada, el respaldo ya está en el log.
      expect(
        prueba.lineasDeError.find(
          (l) =>
            l.msg ===
            "la API se cierra con cambios del modo degradado sin auditar: quedan en este log y se intenta auditarlos por última vez",
        ),
      ).toMatchObject({
        cambiosPendientes: 1,
        pendientes: [{ momento: "cambio", lineasDegradadas: [simulador], evaluadoEn }],
      });
      const tope = new Promise((listo) => setTimeout(() => listo("colgado"), 5000));
      expect(await Promise.race([cerrado, tope])).toBe("cerrado");
      expect(
        prueba.lineasDeError.find(
          (l) => l.msg === "la API se cierra con cambios del modo degradado sin auditar: quedan solo en este log",
        ),
      ).toMatchObject({
        topeDeCierreMs: 300,
        cambiosPendientes: 1,
        pendientes: [{ momento: "cambio", lineasDegradadas: [simulador], evaluadoEn }],
      });
      expect((await cambiosAuditados()).length).toBe(antes);
    } finally {
      await bloqueo.query("rollback").catch(() => undefined);
      bloqueo.release();
      await prueba.modo.esperarAuditoria();
      await prueba.cerrar();
    }
  });

  it("REQ-STC-002: con la cola llena y nada que fusionar (tope menor que 3), el cambio más viejo sale de ella solo después de quedar completo en el log de error", async () => {
    const antes = (await cambiosAuditados()).length;
    const prueba = await modoDePrueba([vencida], { topeDePendientes: 2 });
    try {
      await prueba.modo.iniciar();
      await prueba.fallarAuditoria(true);
      prueba.evaluarDe([]);
      const primero = prueba.pasarUnMinuto();
      await prueba.modo.vigentes();
      prueba.evaluarDe([simulador]);
      const segundo = prueba.pasarUnMinuto();
      await prueba.modo.vigentes();
      prueba.evaluarDe([vencida]);
      const tercero = prueba.pasarUnMinuto();
      await prueba.modo.vigentes();

      const descartes = prueba.lineasDeError.filter((l) => "cambioNoAuditado" in l);
      expect(descartes).toHaveLength(1);
      expect(descartes[0]).toMatchObject({
        tope: 2,
        cambioNoAuditado: { momento: "cambio", lineasDegradadas: [], evaluadoEn: primero },
      });

      await prueba.fallarAuditoria(false);
      prueba.pasarUnMinuto();
      await prueba.modo.vigentes();
      await prueba.modo.esperarAuditoria();
      expect((await cambiosAuditados()).slice(antes)).toEqual([
        { momento: "cambio", lineasDegradadas: [simulador], evaluadoEn: segundo },
        { momento: "cambio", lineasDegradadas: [vencida], evaluadoEn: tercero },
      ]);
    } finally {
      await prueba.cerrar();
    }
  });

  it("REQ-STC-002: superado el tope, la cola queda en el tope, conserva el primero y el último y fusiona los intermedios, que quedan completos en el log de error", async () => {
    const antes = (await cambiosAuditados()).length;
    const prueba = await modoDePrueba([vencida], { topeDePendientes: 3 });
    try {
      await prueba.modo.iniciar();
      await prueba.fallarAuditoria(true);
      const evaluadoEn: string[] = [];
      for (const lineas of [[], [simulador], [vencida], [], [simulador]]) {
        prueba.evaluarDe(lineas);
        evaluadoEn.push(prueba.pasarUnMinuto());
        await prueba.modo.vigentes();
      }
      const [c1, c2, c3, c4, c5] = evaluadoEn;

      // Ningún cambio salió de la cola sin auditar: solo hubo fusiones.
      expect(prueba.lineasDeError.filter((l) => "cambioNoAuditado" in l)).toEqual([]);
      const fusiones = prueba.lineasDeError.filter((l) => "cambiosFusionados" in l);
      expect(fusiones).toHaveLength(2);
      expect(fusiones[0]).toMatchObject({
        tope: 3,
        cambiosFusionados: [
          { momento: "cambio", lineasDegradadas: [simulador], evaluadoEn: c2 },
          { momento: "cambio", lineasDegradadas: [vencida], evaluadoEn: c3 },
        ],
        // El fusionado dice lo que rige desde `hasta` (el último de los fusionados): en c2 regía [simulador], no [vencida].
        fusionado: { lineasDegradadas: [vencida], evaluadoEn: c3, fusion: { cambios: 2, desde: c2, hasta: c3 } },
      });
      expect(fusiones[1]).toMatchObject({
        cambiosFusionados: [
          { lineasDegradadas: [vencida], evaluadoEn: c3, fusion: { cambios: 2, desde: c2, hasta: c3 } },
          { momento: "cambio", lineasDegradadas: [], evaluadoEn: c4 },
        ],
        fusionado: { lineasDegradadas: [], evaluadoEn: c4, fusion: { cambios: 3, desde: c2, hasta: c4 } },
      });
      // La cola quedó en el tope: el último fallo la loguea completa.
      const fallos = prueba.lineasDeError.filter((l) => l.msg === "no se pudo auditar el cambio del modo degradado");
      expect(fallos.at(-1)).toMatchObject({ cambiosPendientes: 3 });

      await prueba.fallarAuditoria(false);
      prueba.pasarUnMinuto();
      await prueba.modo.vigentes();
      await prueba.modo.esperarAuditoria();
      expect((await cambiosAuditados()).slice(antes)).toEqual([
        { momento: "cambio", lineasDegradadas: [], evaluadoEn: c1 },
        {
          momento: "cambio",
          lineasDegradadas: [],
          // Desde c4 rige [] (no desde c2, en que regía [simulador]); entre c2 y c4 hubo 3 cambios, completos solo en el log.
          evaluadoEn: c4,
          fusion: { cambios: 3, desde: c2, hasta: c4 },
        },
        { momento: "cambio", lineasDegradadas: [simulador], evaluadoEn: c5 },
      ]);
    } finally {
      await prueba.cerrar();
    }
  });

  it("REQ-STC-002: 23514 (check_violation del trigger de auditoria.registro cuando registrado_en retrocede, p. ej. tras un failover con el reloj atrasado) es transitorio; el resto de la clase 23 es permanente", () => {
    expect(esErrorPermanente(Object.assign(new Error("registrado_en retrocede"), { code: "23514" }))).toBe(false);
    expect(esErrorPermanente(Object.assign(new Error("no nulo"), { code: "23502" }))).toBe(true);
    expect(esErrorPermanente(Object.assign(new Error("clave foránea"), { code: "23503" }))).toBe(true);
  });

  it("REQ-STC-002: un 23514 de la base (registrado_en de la cabeza adelantado, como tras un failover con el reloj atrasado) deja el cambio en la cola, logueado completo como transitorio, y el intento siguiente lo audita", async () => {
    const antes = (await cambiosAuditados()).length;
    const prueba = await modoDePrueba([vencida]);
    // La cabeza de la auditoría queda una hora adelante de la base: el trigger rechaza todo INSERT con 23514
    // (registrado_en retrocede) hasta que la base la alcance. Con session_replication_role = replica se toca la cabeza
    // sin pasar por encadenar(), como en los tests de la cadena.
    const cabeza = await base.pool.connect();
    const moverCabeza = async (registradoEn: string) => {
      await cabeza.query("set session_replication_role = replica");
      try {
        await cabeza.query("update auditoria.cabeza set registrado_en = $1::timestamptz", [registradoEn]);
      } finally {
        await cabeza.query("reset session_replication_role");
      }
    };
    let original: string | undefined;
    try {
      await prueba.modo.iniciar();
      const { rows } = await cabeza.query<{ registrado_en: string; adelantado: string }>(
        "select registrado_en::text, (clock_timestamp() + interval '1 hour')::text as adelantado from auditoria.cabeza",
      );
      original = rows[0]?.registrado_en;
      await moverCabeza(rows[0]?.adelantado ?? "");

      prueba.evaluarDe([simulador]);
      const evaluadoEn = prueba.pasarUnMinuto();
      expect(await prueba.modo.vigentes()).toEqual([simulador]);
      expect(
        prueba.lineasDeError.find((l) => l.msg === "no se pudo auditar el cambio del modo degradado"),
      ).toMatchObject({
        falla: { codigo: "23514" },
        cambiosPendientes: 1,
        pendientes: [{ momento: "cambio", lineasDegradadas: [simulador], evaluadoEn }],
      });
      // No se trató como permanente: no salió de la cola.
      expect(prueba.lineasDeError.some((l) => "cambioNoAuditado" in l)).toBe(false);
      expect((await cambiosAuditados()).length).toBe(antes);

      // La base alcanza a la cabeza: el intento siguiente (en segundo plano, sin cambio nuevo) lo audita.
      await moverCabeza(original ?? "");
      original = undefined;
      prueba.pasarUnMinuto();
      await prueba.modo.vigentes();
      await prueba.modo.esperarAuditoria();
      expect((await cambiosAuditados()).slice(antes)).toEqual([
        { momento: "cambio", lineasDegradadas: [simulador], evaluadoEn },
      ]);
    } finally {
      if (original) await moverCabeza(original).catch(() => undefined);
      cabeza.release();
      await prueba.modo.esperarAuditoria();
      await prueba.cerrar();
    }
  });

  it("REQ-STC-002: un SQLSTATE de clase 23 de la base que no es 23514 es permanente: el cambio sale de la cola, completo al log de error, y el siguiente se audita", async () => {
    const antes = (await cambiosAuditados()).length;
    const prueba = await modoDePrueba([vencida]);
    const marca = `rechazo-${randomUUID()}`;
    const rechazada: LineaDegradada = { ...simulador, detalle: `La base rechaza este registro (${marca})` };
    // Un trigger de prueba hace que la base rechace con 23505 (unique_violation) solo el registro que trae la marca.
    await base.pool.query(`
      create function auditoria.rechazar_de_prueba() returns trigger language plpgsql as $$
      begin
        if new.despues::text like '%${marca}%' then
          raise exception 'rechazo de prueba' using errcode = 'unique_violation';
        end if;
        return new;
      end;
      $$;
      create trigger rechazar_de_prueba before insert on auditoria.registro
        for each row execute function auditoria.rechazar_de_prueba();`);
    try {
      await prueba.modo.iniciar();
      prueba.evaluarDe([rechazada]);
      const evaluadoEn = prueba.pasarUnMinuto();
      expect(await prueba.modo.vigentes()).toEqual([rechazada]);
      expect(prueba.lineasDeError.find((l) => "cambioNoAuditado" in l)).toMatchObject({
        falla: { codigo: "23505" },
        cambioNoAuditado: { momento: "cambio", lineasDegradadas: [rechazada], evaluadoEn },
      });

      prueba.evaluarDe([]);
      const siguiente = prueba.pasarUnMinuto();
      await prueba.modo.vigentes();
      expect((await cambiosAuditados()).slice(antes)).toEqual([
        { momento: "cambio", lineasDegradadas: [], evaluadoEn: siguiente },
      ]);
    } finally {
      await base.pool.query(
        "drop trigger if exists rechazar_de_prueba on auditoria.registro; drop function if exists auditoria.rechazar_de_prueba()",
      );
      await prueba.modo.esperarAuditoria();
      await prueba.cerrar();
    }
  });

  it("REQ-STC-002: un error permanente de la auditoría (el registro no se puede guardar) saca el cambio de la cola, completo al log, y los siguientes se auditan", async () => {
    const antes = (await cambiosAuditados()).length;
    const prueba = await modoDePrueba([vencida]);
    // jsonb no admite U+0000: la auditoría lo rechaza (auditoria-fuera-de-limite) en cada intento, por más que se reintente.
    const invalida: LineaDegradada = { ...simulador, detalle: "detalle con \u0000 que jsonb rechaza" };
    try {
      await prueba.modo.iniciar();
      prueba.evaluarDe([invalida]);
      const evaluadoEn = prueba.pasarUnMinuto();
      expect(await prueba.modo.vigentes()).toEqual([invalida]);
      expect(prueba.lineasDeError.find((l) => "cambioNoAuditado" in l)).toMatchObject({
        falla: { codigo: "auditoria-fuera-de-limite" },
        cambioNoAuditado: { momento: "cambio", lineasDegradadas: [invalida], evaluadoEn },
      });

      prueba.evaluarDe([]);
      const siguiente = prueba.pasarUnMinuto();
      await prueba.modo.vigentes();
      expect((await cambiosAuditados()).slice(antes)).toEqual([
        { momento: "cambio", lineasDegradadas: [], evaluadoEn: siguiente },
      ]);
    } finally {
      await prueba.cerrar();
    }
  });

  it("REQ-STC-002: sin cambio nuevo, el pedido no espera el reintento de la auditoría, que corre en segundo plano y uno a la vez", async () => {
    const prueba = await modoDePrueba([vencida]);
    try {
      await prueba.modo.iniciar();
      await prueba.fallarAuditoria(true);
      prueba.evaluarDe([]);
      prueba.pasarUnMinuto();
      await prueba.modo.vigentes();
      const fallosAntes = prueba.errores.length;

      prueba.pasarUnMinuto();
      await prueba.modo.vigentes();
      // El reintento todavía no terminó cuando el pedido ya respondió.
      expect(prueba.errores.length).toBe(fallosAntes);
      // Otro pedido mientras tanto no lanza un segundo reintento.
      prueba.pasarUnMinuto();
      await prueba.modo.vigentes();
      await prueba.modo.esperarAuditoria();
      expect(prueba.errores.length).toBe(fallosAntes + 1);
    } finally {
      await prueba.cerrar();
    }
  });

  it("REQ-STC-002: son permanentes los rechazos de la auditoría y los SQLSTATE de clase 22 y 23; la conexión, la solo lectura y la serialización son transitorios", () => {
    expect(esErrorPermanente(Object.assign(new Error("dato inválido"), { code: "22P05" }))).toBe(true);
    expect(esErrorPermanente(Object.assign(new Error("restricción"), { code: "23505" }))).toBe(true);
    expect(esErrorPermanente(Object.assign(new Error("conexión"), { code: "08006" }))).toBe(false);
    expect(esErrorPermanente(Object.assign(new Error("solo lectura"), { code: "25006" }))).toBe(false);
    expect(esErrorPermanente(Object.assign(new Error("serialización"), { code: "40001" }))).toBe(false);
    expect(esErrorPermanente(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" }))).toBe(false);
    expect(esErrorPermanente(new Error("sin código"))).toBe(false);
  });

  it("REQ-STC-002: si falla la auditoría del arranque, el arranque falla", async () => {
    const prueba = await modoDePrueba([vencida]);
    try {
      await prueba.fallarAuditoria(true);
      await expect(prueba.modo.iniciar()).rejects.toThrow(/read-only/);
    } finally {
      await prueba.cerrar();
    }
  });
});
