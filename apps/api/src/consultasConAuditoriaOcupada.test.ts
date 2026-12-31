// T1-687 (REQ-PLA-003; técnico 10.2; Ley 25.326, art. 9): lo que la API audita antes de llegar al módulo, las consultas de la
// CNRT y el uso de las rutas reservadas, deja en el log quién y qué ruta si la auditoría no lo pudo anotar. Con los módulos
// del arranque, atendidos con `crm_app`, y la cabeza de la cadena tomada de verdad por otra conexión durante todo el pedido.
import { sql } from "@crm/db";
import type { BaseDePrueba } from "@crm/db/pruebas";
import type { PermisoDeRuta, Usuario } from "@crm/identidad";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import type { FastifyInstance, RouteOptions } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { crearLog } from "./log.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";

const RASTRO = "No se pudo auditar una consulta de la CNRT o el uso de una ruta reservada: el pedido no se atendió";

// Datos inventados de una persona: en el token, en la consulta de la dirección, en su camino y en el cuerpo.
const NOMBRE = "Norma Reservada";
const EN_LA_CONSULTA = "Juana-de-Prueba";
const DNI = "30111222";
const EN_EL_CAMINO = "ana.perez";
const EN_EL_CUERPO = "Oficio por Ramona de Prueba";
const CONSULTA = `?persona=${EN_LA_CONSULTA}&dni=${DNI}`;

const { cnrt, concesionario } = USUARIOS_DE_EJEMPLO;
const CNRT: Usuario = { ...cnrt, nombre: NOMBRE };
const COMUN: Usuario = { ...concesionario, nombre: NOMBRE };
const ADMINISTRADOR: Usuario = { ...COMUN, roles: ["concesionario", "administracion"] };
const RESERVADO: Usuario = { ...COMUN, roles: ["concesionario", "datos_reservados"] };

type Metodo = "GET" | "HEAD" | "POST";
type Caso = {
  que: string;
  usuario: Usuario;
  metodo: Metodo;
  ruta: string;
  motivo: string;
  accion: "leer" | "escribir";
};

/** Uno por cada clase de ruta que la API audita antes del módulo. */
const CASOS: Caso[] = [
  {
    que: "una consulta de la CNRT",
    usuario: CNRT,
    metodo: "GET",
    ruta: "/sucesos/:id",
    motivo: "consulta-cnrt",
    accion: "leer",
  },
  {
    que: "una consulta de la CNRT por HEAD",
    usuario: CNRT,
    metodo: "HEAD",
    ruta: "/sucesos/:id",
    motivo: "consulta-cnrt",
    accion: "leer",
  },
  {
    que: "una lectura de la CNRT por POST",
    usuario: CNRT,
    metodo: "POST",
    ruta: "/sucesos/:id/expediente/verificacion",
    motivo: "consulta-cnrt",
    accion: "leer",
  },
  {
    que: "una lectura de administración",
    usuario: ADMINISTRADOR,
    metodo: "GET",
    ruta: "/exportacion/pedidos/:id",
    motivo: "administracion",
    accion: "leer",
  },
  {
    que: "una lectura de administración por HEAD",
    usuario: ADMINISTRADOR,
    metodo: "HEAD",
    ruta: "/exportacion/pedidos/:id",
    motivo: "administracion",
    accion: "leer",
  },
  {
    que: "una escritura de administración",
    usuario: ADMINISTRADOR,
    metodo: "POST",
    ruta: "/operacion/avisos/:id/cierre",
    motivo: "administracion",
    accion: "escribir",
  },
  {
    que: "una lectura de datos reservados",
    usuario: RESERVADO,
    metodo: "POST",
    ruta: "/sucesos/:id/datos-reservados/lecturas",
    motivo: "datos_reservados",
    accion: "leer",
  },
  {
    que: "una escritura con datos reservados",
    usuario: RESERVADO,
    metodo: "POST",
    ruta: "/bienes/informes-conjuntos",
    motivo: "datos_reservados",
    accion: "escribir",
  },
];

let base: BaseDePrueba;
let app: FastifyInstance;
let tokenDe: (usuario: Usuario) => Promise<string>;
let escrito = "";
const montadas: RouteOptions[] = [];

beforeAll(async () => {
  base = await baseMigrada();
  const { verificar, emisor } = await identidadDePrueba({ empresaConcesionaria: concesionario.empresa });
  tokenDe = (usuario) => emisor.tokenDe(usuario);
  app = crearApp({
    db: base.dbApp,
    verificar,
    log: crearLog("trace", {
      write: (texto: string) => {
        escrito += texto;
      },
    }),
    modulos: componerModulos({ pool: base.poolApp, configuracion: leerConfiguracionDeLosModulos({}) }),
  });
  app.addHook("onRoute", (ruta) => void montadas.push(ruta));
  await app.ready();
}, 60_000);
beforeEach(() => {
  escrito = "";
});
afterAll(async () => {
  await app?.close();
  await base?.cerrar();
});

const pedir = async (usuario: Usuario, method: Metodo, ruta: string) =>
  app.inject({
    method,
    url: ruta.replace(":id", EN_EL_CAMINO) + CONSULTA,
    headers: { authorization: `Bearer ${await tokenDe(usuario)}` },
    ...(method === "POST" ? { payload: { motivo: EN_EL_CUERPO } } : {}),
  });

/** Otra conexión toma la cabeza de la auditoría durante todo el pedido. */
async function conLaAuditoriaOcupada<R>(hacer: () => Promise<R>): Promise<R> {
  const otra = await base.pool.connect();
  try {
    await otra.query("begin");
    await otra.query("select secuencia from auditoria.tomar_cabeza()");
    return await hacer();
  } finally {
    await otra.query("rollback");
    otra.release();
  }
}

/** Lo que un pedido puede dejar guardado: registros de la auditoría y eventos. */
async function guardado() {
  const { rows } = await sql<{ registros: number; eventos: number }>`
    select (select count(*)::int from auditoria.registro) as registros,
           (select count(*)::int from eventos.outbox) as eventos`.execute(base.db);
  return rows[0];
}

const lineas = () =>
  escrito
    .split("\n")
    .filter(Boolean)
    .map((linea) => JSON.parse(linea) as Record<string, unknown>);
/** Las líneas del rastro, enteras salvo la hora, el proceso y la máquina. */
const rastros = () =>
  lineas()
    .filter(({ msg }) => msg === RASTRO)
    .map(({ time: _hora, pid: _proceso, hostname: _maquina, ...resto }) => resto);

const rastroDe = ({ usuario, motivo, ruta }: Pick<Caso, "usuario" | "motivo" | "ruta">, traceId: unknown) => ({
  level: 50,
  proceso: "api",
  traceId,
  usuario: usuario.id,
  motivo,
  ruta,
  msg: RASTRO,
});

/** Ley 25.326, art. 9: ni el log entero ni la respuesta repiten lo que vino en la consulta, el token o el cuerpo. */
function exigirSinDatosPersonales(cuerpo: string) {
  for (const dato of [EN_LA_CONSULTA, DNI, "persona=", NOMBRE, EN_EL_CUERPO]) {
    expect(escrito).not.toContain(dato);
    expect(cuerpo).not.toContain(dato);
  }
  // El rastro lleva la ruta declarada: tampoco lo que vino en el camino.
  expect(JSON.stringify(rastros())).not.toContain(EN_EL_CAMINO);
}

describe("lo que la API audita antes del módulo, con la auditoría ocupada", () => {
  it.each(CASOS)(
    "REQ-PLA-003: $que contesta 503 con su espera, no guarda ni muestra nada y deja en el log quién, por qué motivo y qué ruta",
    async (caso) => {
      const antes = await guardado();
      const respuesta = await conLaAuditoriaOcupada(() => pedir(caso.usuario, caso.metodo, caso.ruta));

      expect(respuesta.statusCode, respuesta.body).toBe(503);
      expect(respuesta.headers["retry-after"]).toBe("2");
      if (caso.metodo !== "HEAD") {
        expect(respuesta.json()).toEqual({
          type: "https://crm-ferroviario.ar/problemas/auditoria-ocupada",
          title: "La auditoría está ocupada",
          status: 503,
          detail: expect.stringContaining("Volvé a intentarlo en 2 s."),
          codigo: "auditoria-ocupada",
          instance: caso.ruta.replace(":id", EN_EL_CAMINO),
          traceId: respuesta.headers["x-trace-id"],
        });
      }
      expect(await guardado()).toEqual(antes);
      expect(rastros()).toEqual([rastroDe(caso, respuesta.headers["x-trace-id"])]);
      exigirSinDatosPersonales(respuesta.body);

      // Con la auditoría libre, el mismo pedido queda en la cadena y el log no agrega nada.
      escrito = "";
      const libre = await pedir(caso.usuario, caso.metodo, caso.ruta);
      expect(libre.statusCode).not.toBe(503);
      expect((await guardado())?.registros).toBeGreaterThan(antes?.registros ?? Number.NaN);
      expect(rastros()).toEqual([]);
      expect(lineas().filter(({ level }) => Number(level) >= 50)).toEqual([]);
    },
    20_000,
  );

  it("REQ-PLA-003: los casos cubren todas las clases de rutas reservadas y de lecturas que monta la API", () => {
    const deLaApi = new Set<string>();
    for (const { method, config } of montadas) {
      const permiso = config?.permiso as PermisoDeRuta | undefined;
      if (permiso === undefined || permiso === "publico") continue;
      const accion = permiso.accion ?? "leer";
      const rol = "rol" in permiso ? permiso.rol : undefined;
      // Fuera de las reservadas, lo único que se audita antes del módulo es lo que la CNRT puede hacer: leer.
      if (!rol && accion !== "leer") continue;
      for (const metodo of [method].flat()) deLaApi.add(`${rol ?? "consulta-cnrt"} ${accion} ${metodo}`);
    }
    expect([...deLaApi].sort()).toEqual(CASOS.map((c) => `${c.motivo} ${c.accion} ${c.metodo}`).sort());
  });

  it("REQ-PLA-003: una lectura que no se audita se contesta igual y no deja rastro", async () => {
    const respuesta = await conLaAuditoriaOcupada(() => pedir(COMUN, "GET", "/sucesos/:id"));
    expect(respuesta.statusCode, respuesta.body).toBe(404);
    expect(rastros()).toEqual([]);
  });
});

describe("lo que la API audita antes del módulo, si la auditoría falla por otra causa", () => {
  it("REQ-PLA-003: contesta 500, como antes, y también deja el rastro, sin el mensaje de la base", async () => {
    await sql`revoke execute on function auditoria.tomar_cabeza() from crm_app`.execute(base.db);
    let respuesta: Awaited<ReturnType<typeof pedir>>;
    const antes = await guardado();
    try {
      respuesta = await pedir(CNRT, "GET", "/sucesos/:id");
    } finally {
      await sql`grant execute on function auditoria.tomar_cabeza() to crm_app`.execute(base.db);
    }
    expect(respuesta.statusCode, respuesta.body).toBe(500);
    expect(respuesta.json().codigo).toBe("error-interno");
    expect(respuesta.headers).not.toHaveProperty("retry-after");
    expect(await guardado()).toEqual(antes);
    expect(rastros()).toEqual([
      rastroDe({ usuario: CNRT, motivo: "consulta-cnrt", ruta: "/sucesos/:id" }, respuesta.headers["x-trace-id"]),
    ]);
    // La causa la dice, como siempre, la línea del manejador común.
    expect(lineas().filter(({ msg }) => msg === "error no controlado")).toHaveLength(1);
    exigirSinDatosPersonales(respuesta.body);
  });
});
