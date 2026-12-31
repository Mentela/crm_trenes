// T1-669 (REQ-PLA-003; contrato 7.2.10.2; Ley 25.326, art. 9): lo que los criterios de asignación auditan aparte, un intento
// rechazado o la lectura de un borrador, deja en el log quién y sobre qué versión si la auditoría no lo pudo anotar. Por las
// rutas, con `crm_app` y con la cabeza de la cadena tomada de verdad por otra conexión durante todo el pedido.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criteriosDePrueba, type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

const RUTA = "/acceso/criterios-de-asignacion";
const PUBLICAR = "No se pudo auditar un intento rechazado de publicar los criterios";
const LEER_RECHAZADA = "No se pudo auditar un intento rechazado de leer borradores de los criterios";
const LEER = "No se pudo auditar la lectura de borradores de los criterios: no se mostraron";

const NOMBRE = "Norma Reservada";
const conNombre = (usuario: Usuario): Usuario => ({ ...usuario, nombre: NOMBRE });
const concesionario = conNombre(USUARIOS.concesionarioA);
const operador = conNombre(USUARIOS.operadorNorte);
const deUnOperador = conNombre(USUARIOS.concesionarioDelOperador);
const subcontratista = conNombre(USUARIOS.subcontratista);

let entorno: Entorno;
let primero: string;
let segundo: string;

async function pedir(usuario: Usuario, metodo: "GET" | "POST" | "HEAD", url: string, cuerpo?: object) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo ? { payload: cuerpo } : {}),
  });
}

async function crear(): Promise<string> {
  const respuesta = await pedir(concesionario, "POST", RUTA, criteriosDePrueba());
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json().id;
}

/** Otra conexión toma la cabeza de la auditoría durante todo el pedido. */
async function conLaAuditoriaOcupada<R>(hacer: () => Promise<R>): Promise<R> {
  const otra = await entorno.base.pool.connect();
  try {
    await otra.query("begin");
    await otra.query("select secuencia from auditoria.tomar_cabeza()");
    return await hacer();
  } finally {
    await otra.query("rollback");
    otra.release();
  }
}

/** Todo lo que un pedido puede dejar guardado: registros, eventos, versiones publicadas y constancias. */
async function guardado() {
  const { rows } = await sql`
    select (select count(*)::int from auditoria.registro) as registros,
           (select count(*)::int from eventos.outbox) as eventos,
           (select count(*)::int from acceso.criterios where publicada_en is not null) as publicadas,
           (select count(*)::int from acceso.constancias_de_criterios) as constancias`.execute(entorno.dbDuena);
  return rows[0];
}

/** Los errores del log desde la línea `desde`, sin lo que pino y Fastify ponen en todas. */
const erroresDelLog = (desde: number) =>
  entorno.log
    .slice(desde)
    .map((linea) => JSON.parse(linea) as Record<string, unknown>)
    .filter(({ level }) => Number(level) >= 50)
    .map(({ level: _nivel, time: _hora, pid: _proceso, hostname: _maquina, reqId, ...resto }) => {
      expect(reqId).toEqual(expect.any(String));
      return resto;
    });

beforeAll(async () => {
  entorno = await prepararEntorno();
  // Un operador registrado: publicar de verdad dejaría su constancia.
  const alta = await pedir(concesionario, "POST", "/acceso/operadores", {
    operadorEmpresaId: "cargas-norte",
    razonSocial: "Cargas del Norte SA",
    linea: "belgrano",
    inscripcion: { numero: "RNOF-1", inscriptoEl: "2026-05-10", constancia: "Disposición 1" },
    vinculacion: { vinculado: false, vigenteDesde: "2026-05-10", fundamento: "Declaración jurada" },
  });
  expect(alta.statusCode, alta.body).toBe(201);
  primero = await crear();
  segundo = await crear();
}, 60_000);

afterAll(() => entorno?.cerrar());

type Caso = [
  que: string,
  usuario: Usuario,
  metodo: "GET" | "POST",
  url: () => string,
  versiones: () => string[],
  mensaje: string,
  estadoSinEspera: number,
];

const CASOS: Caso[] = [
  ["publicar, un operador", operador, "POST", () => `${RUTA}/${primero}/publicacion`, () => [primero], PUBLICAR, 403],
  [
    "publicar, un concesionario de otra empresa",
    deUnOperador,
    "POST",
    () => `${RUTA}/${primero}/publicacion`,
    () => [primero],
    PUBLICAR,
    404,
  ],
  ["leer un borrador ajeno", subcontratista, "GET", () => `${RUTA}/${segundo}`, () => [segundo], LEER_RECHAZADA, 404],
  [
    "pedir los borradores sin poder leerlos",
    operador,
    "GET",
    () => `${RUTA}?estado=borrador`,
    () => [],
    LEER_RECHAZADA,
    200,
  ],
  ["leer un borrador propio", concesionario, "GET", () => `${RUTA}/${segundo}`, () => [segundo], LEER, 200],
  ["listar los borradores propios", concesionario, "GET", () => RUTA, () => [primero, segundo].sort(), LEER, 200],
];

describe("los criterios de asignación con la auditoría ocupada", () => {
  it.each(CASOS)(
    "REQ-PLA-003: %s contesta 503 con su espera, no guarda nada y deja en el log quién y qué versión",
    async (_que, usuario, metodo, url, versiones, mensaje, estadoSinEspera) => {
      const antes = await guardado();
      const desde = entorno.log.length;

      const respuesta = await conLaAuditoriaOcupada(() => pedir(usuario, metodo, url()));

      expect(respuesta.statusCode, respuesta.body).toBe(503);
      expect(respuesta.headers["retry-after"]).toBe("2");
      expect(respuesta.json()).toMatchObject({ codigo: "auditoria-ocupada", status: 503 });
      expect(await guardado()).toEqual(antes);
      // Ley 25.326, art. 9: el id de la persona y el de la versión, y nada más.
      expect(erroresDelLog(desde)).toEqual([{ usuario: usuario.id, versiones: versiones(), msg: mensaje }]);
      const escrito = entorno.log.slice(desde).join("");
      const { factores, cambios } = criteriosDePrueba();
      for (const reservado of [NOMBRE, cambios, ...Object.values(factores).map((f) => f.medicion)]) {
        expect(escrito).not.toContain(reservado);
      }

      // Con la auditoría libre, el mismo pedido queda en la cadena y no hace falta el log.
      const despues = entorno.log.length;
      expect((await pedir(usuario, metodo, url())).statusCode).toBe(estadoSinEspera);
      expect(await guardado()).toEqual({
        ...(antes as object),
        registros: (antes as { registros: number }).registros + Math.max(1, versiones().length),
      });
      expect(erroresDelLog(despues)).toEqual([]);
    },
    20_000,
  );

  it("REQ-PLA-003: si la auditoría falla por otra causa, el intento rechazado también queda en el log", async () => {
    await sql`revoke execute on function auditoria.tomar_cabeza() from crm_app`.execute(entorno.dbDuena);
    const antes = await guardado();
    const desde = entorno.log.length;
    try {
      expect((await pedir(operador, "POST", `${RUTA}/${primero}/publicacion`)).statusCode).toBe(500);
    } finally {
      await sql`grant execute on function auditoria.tomar_cabeza() to crm_app`.execute(entorno.dbDuena);
    }
    expect(await guardado()).toEqual(antes);
    expect(erroresDelLog(desde)).toEqual([{ usuario: operador.id, versiones: [primero], msg: PUBLICAR }]);
  });
});
