// REQ-ACC-021 (técnico 5.4.3.1, 5.6.3 inc. 4 y 6, y 27.8.2): el material rodante de cada operador, por las rutas, con dos
// operadores y atendidas como `crm_app`.
import { randomUUID } from "node:crypto";
import { sql } from "@crm/db";
import type { Evento } from "@crm/eventos";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listarUnidades } from "../aplicacion/index.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { ayudas, evidencia } from "../fiscalizacion.test-utils.ts";
import { crearSuscriptoresDeAcceso } from "../worker.ts";

const { concesionarioA, operadorNorte, operadorSur, concesionarioDelOperador, subcontratista, cnrt } = USUARIOS;
const UNIDADES = "/acceso/material-rodante";
const FALTAN_TODAS = [
  { condicion: "habilitacion", causa: "sin-evidencia" },
  { condicion: "certificacion-tecnica", causa: "sin-evidencia" },
  { condicion: "equipo-compatible", causa: "sin-evidencia" },
  { condicion: "rueda", causa: "sin-medicion" },
];

let entorno: Entorno;
const { pedir, hacer, operador, acreditar, eventos, guardado, conLaAuditoriaOcupada } = ayudas(() => entorno);

const registrar = (operadorId: string, identificacion: string, tipo = "vagon", taraKg = 21_500) =>
  hacer(concesionarioA, UNIDADES, { operadorId, identificacion, tipo, taraKg });
const medir = (id: string, diametroMm: number, medidaEl = "2026-06-10") =>
  hacer(concesionarioA, `${UNIDADES}/${id}/mediciones`, { diametroMm, medidaEl });
const leer = async (id: string) => (await pedir(concesionarioA, "GET", `${UNIDADES}/${id}`)).json();
/** Una unidad con todo en regla. */
const enRegla = async (operadorId: string, identificacion: string, tipo?: string): Promise<string> => {
  const { id } = await registrar(operadorId, identificacion, tipo);
  await acreditar(`${UNIDADES}/${id}`, "habilitacion");
  for (const condicion of ["certificacion-tecnica", "equipo-compatible"]) {
    await acreditar(`${UNIDADES}/${id}`, condicion, { venceEl: null });
  }
  await medir(id, 850);
  return id;
};
const formacion = async (operadorId: string, unidades: string[]) => {
  const url = `/acceso/operadores/${operadorId}/formacion?unidades=${encodeURIComponent(unidades.join(","))}`;
  const respuesta = await pedir(concesionarioA, "GET", url);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json();
};

let norte: string;
let sur: string;

beforeAll(async () => {
  entorno = await prepararEntorno({ bucket: "crm-pruebas-acceso-material" });
  norte = await operador("cargas-norte");
  sur = await operador("cargas-sur");
}, 60_000);
afterAll(() => entorno?.cerrar());

describe("el registro de cada unidad", () => {
  it("REQ-ACC-021: nace sin habilitar, publica su tara y no se repite en el operador", async () => {
    const respuesta = await pedir(concesionarioA, "POST", UNIDADES, {
      operadorId: norte,
      identificacion: " gt-100 ",
      tipo: "locomotora",
      taraKg: 108_000,
      operadorEmpresaId: "cargas-sur",
      empresaId: "cargas-sur",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const unidad = respuesta.json();
    expect(respuesta.headers.location).toBe(`${UNIDADES}/${unidad.id}`);
    expect(unidad).toMatchObject({
      identificacion: "GT-100",
      empresaId: "concesionaria",
      operadorEmpresaId: "cargas-norte",
      linea: "belgrano",
      habilitada: false,
      faltas: FALTAN_TODAS,
      rueda: null,
      minimoMm: null,
      compatibilidadDeStc: null,
      conservarHasta: "2087-02-28",
    });
    expect(await eventos("acceso.unidad-registrada")).toEqual([
      {
        unidadId: unidad.id,
        empresaId: "concesionaria",
        operadorEmpresaId: "cargas-norte",
        linea: "belgrano",
        operadorId: norte,
        identificacion: "GT-100",
        tipo: "locomotora",
        taraKg: 108_000,
      },
    ]);
    const cuerpo = { identificacion: "GT-100", tipo: "locomotora", taraKg: 1 };
    expect((await pedir(concesionarioA, "POST", UNIDADES, { operadorId: norte, ...cuerpo })).statusCode).toBe(409);
    expect((await pedir(concesionarioA, "POST", UNIDADES, { operadorId: sur, ...cuerpo })).statusCode).toBe(201);
  });

  it("REQ-ACC-021: un número fuera de rango responde 422 con su campo, nunca 500, y no guarda nada", async () => {
    const { id } = await registrar(norte, "V-RANGO");
    const antes = await guardado();
    const unidad = { operadorId: norte, identificacion: "V-1", tipo: "vagon" };
    const casos: [string, object, string][] = [
      ...[0, -1, 1.5, 2_147_483_648, 1e300].map((taraKg): [string, object, string] => [
        UNIDADES,
        { ...unidad, taraKg },
        "taraKg",
      ]),
      [`${UNIDADES}/${id}/correccion`, { tipo: "vagon", taraKg: 2_147_483_648 }, "taraKg"],
      ...[0, -5, 850.55, 10_000, 1e300].map((diametroMm): [string, object, string] => [
        `${UNIDADES}/${id}/mediciones`,
        { diametroMm, medidaEl: "2026-06-10" },
        "diametroMm",
      ]),
      [`${UNIDADES}/${id}/mediciones`, { diametroMm: 850, medidaEl: "2026-06-11" }, "medidaEl"],
      ...[0, 10_000, 800.01].map((minimoMm): [string, object, string] => [
        "/acceso/diametros-minimos",
        { tipo: "vagon", minimoMm, fundamento: "Norma", rigeDesde: "2026-06-10" },
        "minimoMm",
      ]),
      [
        "/acceso/diametros-minimos",
        { tipo: "vagon", minimoMm: 800, fundamento: "Norma", rigeDesde: "2026-06-09" },
        "rigeDesde",
      ],
      [UNIDADES, { ...unidad, identificacion: "V-Ñ", taraKg: 1 }, "identificacion"],
    ];
    for (const [url, cuerpo, campo] of casos) {
      const respuesta = await pedir(concesionarioA, "POST", url, cuerpo);
      expect(respuesta.statusCode, `${JSON.stringify(cuerpo)} ${respuesta.body}`).toBe(422);
      expect(respuesta.json().errores.map((e: { campo: string }) => e.campo)).toEqual([campo]);
    }
    expect(await guardado()).toEqual(antes);
  });

  it("REQ-ACC-021: corregir la tara guarda lo anterior en la auditoría y la vuelve a publicar", async () => {
    const { id } = await registrar(norte, "V-TARA");
    const corregida = await hacer(concesionarioA, `${UNIDADES}/${id}/correccion`, { tipo: "coche", taraKg: 40_000 });
    expect(corregida).toMatchObject({ tipo: "coche", taraKg: 40_000, version: 2 });
    expect(await eventos("acceso.unidad-corregida")).toMatchObject([{ unidadId: id, tipo: "coche", taraKg: 40_000 }]);
    const { rows } = await sql<{ antes: object }>`
      select antes from auditoria.registro where recurso = ${`acceso.unidad/${id}`} and accion = 'corregir'`.execute(
      entorno.dbDuena,
    );
    expect(rows).toMatchObject([{ antes: { tipo: "vagon", taraKg: 21_500 } }]);
  });
});

describe("si una formación se puede declarar apta", () => {
  it("REQ-ACC-021: con todo en regla sí; el mínimo de rueda es el configurado, y sin configurar no se puede", async () => {
    const id = await enRegla(norte, "V-200");
    expect((await formacion(norte, ["V-200"])).unidades).toMatchObject([
      { unidadId: id, faltas: [{ condicion: "rueda", causa: "sin-minimo-configurado" }] },
    ]);
    const minimo = { tipo: "vagon", minimoMm: 840.5, fundamento: "Norma de ruedas", rigeDesde: "2026-06-10" };
    await hacer(concesionarioA, "/acceso/diametros-minimos", minimo);
    expect(await formacion(norte, ["v-200"])).toEqual({
      operadorId: norte,
      apta: true,
      unidades: [{ identificacion: "V-200", unidadId: id, faltas: [] }],
    });
    // Un mínimo que rige después no cuenta todavía.
    await hacer(concesionarioA, "/acceso/diametros-minimos", { ...minimo, minimoMm: 900, rigeDesde: "2026-07-01" });
    expect((await formacion(norte, ["V-200"])).apta).toBe(true);
    expect((await pedir(operadorNorte, "GET", "/acceso/diametros-minimos")).json().minimos).toHaveLength(2);
  });

  it("REQ-ACC-021: una rueda bajo el mínimo no es apta, y vale la última medición por su fecha", async () => {
    const id = await enRegla(norte, "V-201");
    await medir(id, 840.4);
    expect(await leer(id)).toMatchObject({
      habilitada: false,
      rueda: { diametroMm: 840.4, medidaEl: "2026-06-10" },
      minimoMm: 840.5,
      faltas: [{ condicion: "rueda", causa: "bajo-el-minimo" }],
    });
    // Una medición vieja cargada tarde no tapa a la última.
    await medir(id, 860, "2026-06-01");
    expect((await formacion(norte, ["V-200", "V-201"])).apta).toBe(false);
    await medir(id, 840.5);
    expect((await formacion(norte, ["V-200", "V-201"])).apta).toBe(true);
  });

  it("REQ-ACC-021: con una unidad sin habilitación, vencida, revocada, sin registrar o de otro operador, la formación no es apta", async () => {
    await registrar(norte, "V-300");
    await enRegla(sur, "V-SUR");
    const causas = async (unidad: string) => {
      const evaluada = await formacion(norte, ["V-200", unidad]);
      expect(evaluada.apta).toBe(false);
      expect(evaluada.unidades[0].faltas).toEqual([]);
      return evaluada.unidades[1].faltas;
    };
    expect(await causas("V-300")).toEqual(FALTAN_TODAS);
    expect(await causas("NO-ESTA")).toEqual([{ condicion: "unidad", causa: "sin-registrar" }]);
    expect(await causas("V-SUR")).toEqual([{ condicion: "unidad", causa: "sin-registrar" }]);

    const id = await enRegla(norte, "V-301");
    const { condiciones } = await leer(id);
    await hacer(concesionarioA, `/acceso/evidencias/${condiciones[0].evidenciaId}/revocacion`, {
      motivo: "Descarriló",
    });
    expect(await causas("V-301")).toEqual([{ condicion: "habilitacion", causa: "revocada" }]);

    entorno.reloj.fijar("2027-06-10T23:00:00-03:00");
    await hacer(concesionarioA, "/acceso/diametros-minimos", {
      tipo: "vagon",
      minimoMm: 840.5,
      fundamento: "Norma de ruedas",
      rigeDesde: "2027-06-10",
    });
    expect((await formacion(norte, ["V-200"])).apta).toBe(true);
    entorno.reloj.fijar("2027-06-11T00:05:00-03:00");
    expect((await formacion(norte, ["V-200"])).unidades[0].faltas).toEqual([
      { condicion: "habilitacion", causa: "vencida" },
    ]);
    entorno.reloj.fijar("2027-06-01T12:00:00-03:00");
  });

  it("REQ-ACC-021: la habilitación lleva vencimiento; una unidad no cambia si el operador es apto", async () => {
    const { id } = await registrar(norte, "V-400");
    const sinFecha = await pedir(
      operadorNorte,
      "POST",
      `${UNIDADES}/${id}/evidencias`,
      evidencia("habilitacion", { venceEl: null }),
    );
    expect(sinFecha.statusCode, sinFecha.body).toBe(422);
    const antes = (await guardado()).aptitudes;
    await acreditar(`${UNIDADES}/${id}`, "habilitacion", { venceEl: "2028-01-01" });
    expect((await guardado()).aptitudes).toBe(antes);
    expect((await eventos("acceso.evidencia-resuelta")).at(-1)).toMatchObject({
      unidadId: id,
      condicion: "habilitacion",
      estado: "aceptada",
      venceEl: "2028-01-01",
    });
  });
});

describe("la compatibilidad que informa STC (ADR 0009 §3)", () => {
  const recibir = async (datos: object, id: string = randomUUID(), version = 1) => {
    const { concesion } = entorno.dependencias;
    const [suscriptor] = crearSuscriptoresDeAcceso({ concesion, reloj: entorno.reloj });
    expect(suscriptor).toMatchObject({ tipos: ["stc.terminal.compatibilidad"] });
    const evento = { id, tipo: "stc.terminal.compatibilidad", version, datos } as Evento;
    await entorno.db.transaction().execute(async (trx) => {
      await suscriptor?.manejar(evento, trx as never);
    });
  };
  const mensaje = {
    operador: "cargas-norte",
    locomotora: "l-500",
    identificador: "TERM-1",
    version: "3.2",
    compatible: false,
    ultimaVerificacion: "2027-05-10T12:00:00Z",
  };
  const guardadas = async () =>
    (await sql`select 1 from acceso.compatibilidades_de_stc`.execute(entorno.dbDuena)).rows.length;

  it("REQ-ACC-021: con un equipo incompatible la formación no es apta, aunque haya una evidencia cargada a mano", async () => {
    await hacer(concesionarioA, "/acceso/diametros-minimos", {
      tipo: "locomotora",
      minimoMm: 800,
      fundamento: "Norma de ruedas",
      rigeDesde: "2027-06-01",
    });
    // Llega antes que la unidad, con un campo de más, y se cruza por operador e identificación.
    await recibir({ ...mensaje, otroCampo: 1 });
    const id = await enRegla(norte, "L-500", "locomotora");
    expect(await leer(id)).toMatchObject({
      habilitada: false,
      compatibilidadDeStc: { compatible: false, identificador: "TERM-1", version: "3.2" },
      faltas: [{ condicion: "equipo-compatible", causa: "incompatible" }],
    });
    expect((await formacion(norte, ["L-500"])).apta).toBe(false);

    const nuevo = randomUUID();
    await recibir({ ...mensaje, compatible: true, ultimaVerificacion: "2027-05-12T09:00:00-03:00" }, nuevo);
    expect((await formacion(norte, ["L-500"])).apta).toBe(true);
    // Uno anterior que llega tarde no pisa al último, y el mismo dos veces es uno.
    await recibir({ ...mensaje, ultimaVerificacion: "2027-05-11T12:00:00Z" });
    const antes = { ...(await guardado()), stc: await guardadas() };
    await recibir({ ...mensaje, compatible: true, ultimaVerificacion: "2027-05-12T09:00:00-03:00" }, nuevo);
    expect({ ...(await guardado()), stc: await guardadas() }).toEqual(antes);
    expect((await formacion(norte, ["L-500"])).apta).toBe(true);
  });

  it("REQ-ACC-021: una verificación con fecha futura no tapa las siguientes ni da por compatible al equipo antes de esa fecha", async () => {
    entorno.reloj.fijar("2027-06-01T12:00:00-03:00");
    const id = await enRegla(norte, "L-600", "locomotora");
    const de = (compatible: boolean, ultimaVerificacion: string) =>
      recibir({ ...mensaje, locomotora: "L-600", compatible, ultimaVerificacion });
    const compatible = async () => (await leer(id)).compatibilidadDeStc?.compatible ?? null;

    await de(false, "2027-05-20T12:00:00Z");
    await de(true, "2027-06-20T12:00:00-03:00");
    expect(await compatible()).toBe(false);
    expect((await formacion(norte, ["L-600"])).apta).toBe(false);
    // Desde su fecha cuenta, porque no llegó otra.
    entorno.reloj.fijar("2027-06-20T12:00:01-03:00");
    expect(await compatible()).toBe(true);

    // Una de verdad, recibida después, manda, también cuando pasa la fecha de la futura.
    entorno.reloj.fijar("2027-06-01T12:00:00-03:00");
    await de(true, "2027-06-10T12:00:00-03:00");
    entorno.reloj.fijar("2027-06-02T12:00:00-03:00");
    await de(false, "2027-06-02T11:00:00-03:00");
    expect(await compatible()).toBe(false);
    entorno.reloj.fijar("2027-06-25T12:00:00-03:00");
    expect(await compatible()).toBe(false);

    // Un equipo incompatible no espera a su fecha: es el lado seguro.
    entorno.reloj.fijar("2027-06-26T12:00:00-03:00");
    await de(true, "2027-06-26T11:00:00-03:00");
    expect(await compatible()).toBe(true);
    await de(false, "2027-07-30T12:00:00-03:00");
    expect(await compatible()).toBe(false);

    // Los relojes no son idénticos: unos minutos de adelanto se aceptan.
    entorno.reloj.fijar("2027-06-27T12:00:00-03:00");
    await de(true, "2027-06-27T12:04:00-03:00");
    expect(await compatible()).toBe(true);
    entorno.reloj.fijar("2027-06-28T12:00:00-03:00");
    await de(false, "2027-06-28T11:00:00-03:00");
    await de(true, "2027-06-28T12:06:00-03:00");
    expect(await compatible()).toBe(false);
    entorno.reloj.fijar("2027-06-01T12:00:00-03:00");
  });

  describe("una fecha futura no le gana a ninguna recibida después, tampoco cuando llega", () => {
    const DIA = "2027-06-01T";
    const FUTURA = "2027-06-20T12:00:00-03:00";
    /** Recibe a una hora del 1 de junio lo que STC verificó en ese instante. */
    const aLas = (locomotora: string) => async (hora: string, compatible: boolean, ultimaVerificacion: string) => {
      entorno.reloj.fijar(`${DIA}${hora}-03:00`);
      await recibir({ ...mensaje, locomotora, compatible, ultimaVerificacion });
    };
    /** Una locomotora con todo en regla hasta 2028: lo único que puede cambiar es lo que diga STC. */
    const locomotora = async (identificacion: string) => {
      entorno.reloj.fijar(`${DIA}09:00:00-03:00`);
      const id = await enRegla(norte, identificacion, "locomotora");
      await acreditar(`${UNIDADES}/${id}`, "habilitacion", { venceEl: "2028-01-01" });
      return id;
    };
    /** Lo mismo en la unidad y en la formación, ese día y pasada la fecha futura, sin que llegue nada más. */
    const siempre = async (id: string, identificacion: string, causa: string | null, verificadaEn: string) => {
      const faltas = causa === null ? [] : [{ condicion: "equipo-compatible", causa }];
      for (const instante of [`${DIA}10:02:00-03:00`, "2027-06-20T12:00:01-03:00", "2027-08-01T12:00:00-03:00"]) {
        entorno.reloj.fijar(instante);
        const unidad = await leer(id);
        expect(unidad.faltas, instante).toEqual(faltas);
        expect(unidad.compatibilidadDeStc.verificadaEn, instante).toBe(new Date(verificadaEn).toISOString());
        const evaluada = await formacion(norte, [identificacion]);
        expect(evaluada, instante).toMatchObject({ apta: causa === null, unidades: [{ faltas }] });
      }
    };
    afterAll(() => entorno.reloj.fijar(`${DIA}12:00:00-03:00`));

    it("REQ-ACC-021: un incompatible verificado antes de recibir la futura y entregado después sigue contando", async () => {
      const id = await locomotora("L-610");
      const recibida = aLas("L-610");
      await recibida("10:00:00", true, FUTURA);
      await recibida("10:01:00", false, `${DIA}09:59:30-03:00`);
      await siempre(id, "L-610", "incompatible", `${DIA}09:59:30-03:00`);
    });

    it("REQ-ACC-021: de dos futuras seguidas, la primera ya no cuenta", async () => {
      const id = await locomotora("L-620");
      const recibida = aLas("L-620");
      await recibida("09:30:00", false, `${DIA}09:29:00-03:00`);
      await recibida("10:00:00", true, "2027-06-10T12:00:00-03:00");
      await recibida("10:01:00", true, FUTURA);
      const compatible = async (instante: string) => {
        entorno.reloj.fijar(instante);
        const { apta } = await formacion(norte, ["L-620"]);
        expect((await leer(id)).compatibilidadDeStc.compatible, instante).toBe(apta);
        return apta;
      };
      expect(await compatible(`${DIA}10:02:00-03:00`)).toBe(false);
      expect(await compatible("2027-06-10T12:00:01-03:00")).toBe(false);
      expect(await compatible("2027-06-20T12:00:01-03:00")).toBe(true);
      // Una futura incompatible, después de una futura compatible, cuenta en el acto y también pasada la fecha.
      await recibida("10:01:30", false, "2027-07-30T12:00:00-03:00");
      await siempre(id, "L-620", "incompatible", "2027-07-30T12:00:00-03:00");
    });

    it("REQ-ACC-021: una futura incompatible cuenta en el acto, y una compatible anterior que llega tarde no la tapa", async () => {
      const id = await locomotora("L-630");
      const recibida = aLas("L-630");
      await recibida("10:00:00", false, FUTURA);
      await recibida("10:01:00", true, `${DIA}09:59:30-03:00`);
      await siempre(id, "L-630", "incompatible", FUTURA);
      await recibida("10:01:30", true, `${DIA}10:01:10-03:00`);
      await siempre(id, "L-630", null, `${DIA}10:01:10-03:00`);
    });

    it("REQ-ACC-021: entre las que no son futuras, una vieja que llega tarde no tapa a la más nueva", async () => {
      for (const [identificacion, nueva] of [
        ["L-640", true],
        ["L-650", false],
      ] as const) {
        const id = await locomotora(identificacion);
        const recibida = aLas(identificacion);
        await recibida("09:59:55", nueva, `${DIA}09:59:50-03:00`);
        await recibida("10:00:00", true, FUTURA);
        await recibida("10:01:00", !nueva, `${DIA}09:59:30-03:00`);
        await siempre(id, identificacion, nueva ? null : "incompatible", `${DIA}09:59:50-03:00`);
      }
    });

    it("REQ-ACC-021: la revocación del equipo se compara con la que vale, no con la futura", async () => {
      const id = await locomotora("L-660");
      const recibida = aLas("L-660");
      const { condiciones } = await leer(id);
      const equipo = condiciones.find((c: { condicion: string }) => c.condicion === "equipo-compatible").evidenciaId;
      entorno.reloj.fijar(`${DIA}09:59:45-03:00`);
      await hacer(concesionarioA, `/acceso/evidencias/${equipo}/revocacion`, { motivo: "No transmite" });
      await recibida("10:00:00", true, FUTURA);
      await recibida("10:01:00", true, `${DIA}09:59:30-03:00`);
      await siempre(id, "L-660", "revocada", `${DIA}09:59:30-03:00`);
    });
  });

  it("REQ-ACC-021: revocar el equipo después de la última verificación de STC cuenta hasta que STC verifique de nuevo", async () => {
    entorno.reloj.fijar("2027-06-01T12:00:00-03:00");
    const id = await enRegla(norte, "L-700", "locomotora");
    const verificar = (ultimaVerificacion: string) =>
      recibir({ ...mensaje, locomotora: "L-700", compatible: true, ultimaVerificacion });
    await verificar("2027-05-31T12:00:00-03:00");
    expect((await formacion(norte, ["L-700"])).apta).toBe(true);
    const { condiciones } = await leer(id);
    const equipo = condiciones.find((c: { condicion: string }) => c.condicion === "equipo-compatible").evidenciaId;
    await hacer(concesionarioA, `/acceso/evidencias/${equipo}/revocacion`, { motivo: "El posicionador no transmite" });
    const falta = [{ condicion: "equipo-compatible", causa: "revocada" }];
    expect((await leer(id)).faltas).toEqual(falta);

    // Ni una evidencia nueva ni una verificación anterior que llega tarde alcanzan.
    entorno.reloj.fijar("2027-06-02T12:00:00-03:00");
    await acreditar(`${UNIDADES}/${id}`, "equipo-compatible", { venceEl: null });
    await verificar("2027-06-01T11:00:00-03:00");
    expect((await leer(id)).faltas).toEqual(falta);
    await verificar("2027-06-02T11:00:00-03:00");
    expect((await leer(id)).faltas).toEqual([]);
    entorno.reloj.fijar("2027-06-01T12:00:00-03:00");
  });

  it("REQ-ACC-021: uno que no se puede leer falla sin guardar nada ni repetir lo que traía", async () => {
    const antes = await guardadas();
    for (const [datos, campos] of [
      [{ ...mensaje, compatible: "sí" }, "compatible"],
      [{ ...mensaje, ultimaVerificacion: "2027-13-45T00:00:00Z", locomotora: " " }, "locomotora, ultimaVerificacion"],
      [{}, "operador, locomotora, identificador, version, compatible, ultimaVerificacion"],
    ] as const) {
      await expect(recibir(datos)).rejects.toThrow(`stc.terminal.compatibilidad no se puede leer: ${campos}`);
    }
    await expect(recibir(mensaje, randomUUID(), 2)).rejects.toThrow("version del evento");
    expect(await guardadas()).toBe(antes);
  });
});

describe("quién hace qué (contrato 7.2.10.2)", () => {
  it("REQ-ACC-021: medir, registrar, corregir y fijar mínimos es del concesionario; el operador, 403 también en lo propio", async () => {
    const { id } = await registrar(norte, "V-500");
    const antes = await guardado();
    const acciones: [string, object, boolean][] = [
      [UNIDADES, { operadorId: norte, identificacion: "V-501", tipo: "vagon", taraKg: 1 }, true],
      [`${UNIDADES}/${id}/correccion`, { tipo: "vagon", taraKg: 1 }, true],
      [`${UNIDADES}/${id}/mediciones`, { diametroMm: 900, medidaEl: "2026-06-10" }, true],
      [
        "/acceso/diametros-minimos",
        { tipo: "vagon", minimoMm: 1, fundamento: "Ninguno", rigeDesde: "2028-06-10" },
        false,
      ],
    ];
    for (const [url, cuerpo, deUnOperador] of acciones) {
      for (const quien of [operadorNorte, concesionarioDelOperador, subcontratista, cnrt]) {
        const respuesta = await pedir(quien, "POST", url, cuerpo);
        expect(respuesta.statusCode, `${quien.id} ${url} ${respuesta.body}`).toBe(403);
      }
      const ajeno = await pedir(operadorSur, "POST", url, cuerpo);
      expect(ajeno.statusCode, `${url} ${ajeno.body}`).toBe(deUnOperador ? 404 : 403);
    }
    expect(await guardado()).toEqual(antes);
  });

  it("REQ-ACC-021: una unidad ajena no sale en el listado y por id responde 404", async () => {
    const { id } = await registrar(norte, "V-600");
    for (const [metodo, url, cuerpo] of [
      ["GET", `${UNIDADES}/${id}`],
      ["GET", `/acceso/operadores/${norte}/formacion?unidades=V-600`],
      ["POST", `${UNIDADES}/${id}/evidencias`, evidencia("habilitacion")],
    ] as const) {
      expect((await pedir(operadorSur, metodo, url, cuerpo)).statusCode, url).toBe(404);
    }
    const vistas = (await pedir(operadorSur, "GET", UNIDADES)).json().unidades;
    expect(new Set(vistas.map((u: { operadorId: string }) => u.operadorId))).toEqual(new Set([sur]));
    expect((await pedir(operadorSur, "GET", `${UNIDADES}?operadorId=${norte}`)).json().unidades).toEqual([]);
    const pagina = (await pedir(operadorNorte, "GET", `${UNIDADES}?tipo=vagon&limite=2`)).json();
    expect(pagina.unidades).toHaveLength(2);
    expect(pagina.siguiente).toBe(pagina.unidades[1].id);
  });

  it("REQ-ACC-021: con la auditoría ocupada, 503 y nada a medias", async () => {
    const { id } = await registrar(norte, "V-700");
    const antes = await guardado();
    for (const [url, cuerpo] of [
      [UNIDADES, { operadorId: norte, identificacion: "V-701", tipo: "vagon", taraKg: 1 }],
      [`${UNIDADES}/${id}/mediciones`, { diametroMm: 900, medidaEl: "2026-06-10" }],
    ] as const) {
      const respuesta = await conLaAuditoriaOcupada(() => pedir(concesionarioA, "POST", url, cuerpo));
      expect(respuesta.statusCode, respuesta.body).toBe(503);
    }
    expect(await guardado()).toEqual(antes);
  }, 20_000);

  it("REQ-ACC-021: listar no hace una consulta por unidad", async () => {
    let consultas = 0;
    const db = entorno.db.withPlugin({
      transformQuery: ({ node }) => {
        consultas += 1;
        return node;
      },
      transformResult: async ({ result }) => result,
    });
    const contar = async (limite: number) => {
      consultas = 0;
      const { unidades } = await listarUnidades({ ...entorno.dependencias, db }, concesionarioA, { limite });
      expect(unidades).toHaveLength(limite);
      return consultas;
    };
    expect(await contar(1)).toBe(2);
    expect(await contar(8)).toBe(2);
  });
});
