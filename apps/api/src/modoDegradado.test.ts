// Modo degradado del STC (ADR 0019; REQ-STC-002; contrato 7.7.2): con una línea sin sistema conectado, con el
// simulador o con su instrumento fuera de vigencia, la API arranca igual. Las rutas de operación de STC y tráfico de esa
// línea responden 503 `stc-no-habilitado` con el motivo; el resto de la API, las otras líneas y la configuración del
// sistema conectado (/stc/sistemas-conectados) siguen normales. Antes de la TdP, «sin-sistema» no degrada.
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
import { crearModoDegradado, type LineaDegradada, lineasQueSeDegradan, stcNoHabilitado } from "./modoDegradado.ts";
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
  let decisionDeBelgrano: { id: string; version: number };
  let decisionDeUrquiza: { id: string };

  beforeAll(async () => {
    base = await baseMigrada();
    const { verificar, emisor } = await identidadDePrueba();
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
      evaluar: componerEvaluacionDelStc({ pool: base.pool, configuracion: CONFIGURACION, reloj }),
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
});
