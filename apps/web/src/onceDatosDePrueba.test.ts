// La API de sucesos de prueba del e2e (`e2e/api-sucesos-falsa.ts`) aplica la misma regla de los once datos que el
// módulo (REQ-SUC-001; SO-PE-001 V.1.1.1). El módulo no publica `dominio/onceDatos.ts`, así que la API de prueba usa una
// réplica (`e2e/once-datos-de-prueba.ts`) y este test le manda los mismos avisos a la API real (`@crm/sucesos/http`,
// montada como en `apps/api`, contra PostgreSQL) y a la de prueba, y compara lo que responden (revisión de la PR #140,
// T1-132). Si la de prueba aceptara lo que la real rechaza, el e2e de sucesos daría verde con la pantalla mal.
import { readFileSync } from "node:fs";
import path from "node:path";
import { crearDb, descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { crearVerificador, identidad, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { crearEmisorDePrueba, type EmisorDePrueba } from "@crm/identidad/pruebas";
import { aProblema, ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { type ConsultasDeRed, FUERA_DE_LA_CONCESION } from "@crm/red-ferroviaria/contratos";
import { crearPluginDeSucesos } from "@crm/sucesos/http";
import type { Page, Route } from "@playwright/test";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApiDeSucesosFalsa } from "../e2e/api-sucesos-falsa.ts";
import {
  ESQUEMA_DE_LA_LECTURA,
  ESQUEMA_DE_LA_VERIFICACION,
  ESQUEMA_DEL_ALTA,
} from "../e2e/esquema-del-aviso-de-prueba.ts";

const TOKEN_DE_PRUEBA = "token-del-e2e";
/** La ruta que verifica si un alta sin confirmar quedó registrada (T1-327). */
const VERIFICACION = "/sucesos/altas-propias/verificacion";

const CONCESIONARIO: Usuario = {
  id: "u-e2e",
  nombre: "Concesionario",
  empresa: "emp-once-datos",
  roles: ["concesionario"],
  alcance: { empresas: ["emp-once-datos"], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
};

/** El puerto de red (ADR 0009 §2) en memoria: la regla de los once datos no depende del tramo. */
const RED: ConsultasDeRed = {
  tramo: async (_conexion, consulta) => ({ ...consulta, dentro: false, situacion: FUERA_DE_LA_CONCESION }),
  jurisdiccion: async () => null,
};

/**
 * Los títulos de los 4xx de `apps/api/src/app.ts` (`TITULOS_4XX`). `apps/web` no puede importar una app (`pnpm limites`),
 * así que se copian y el test de abajo los contrasta con el código fuente de `apps/api`.
 */
const TITULOS_4XX: Record<number, string> = {
  400: "Solicitud inválida",
  404: "Recurso no encontrado",
  405: "Método no permitido",
  413: "La solicitud es demasiado grande",
  415: "Tipo de contenido no soportado",
  429: "Demasiadas solicitudes",
};

/** Normaliza los 4xx de Fastify igual que `normalizar` de `apps/api/src/app.ts`: problem+json con los errores de validación. */
function normalizar(error: unknown): unknown {
  if (error instanceof ErrorDeDominio) return error;
  const e = error as Partial<FastifyError>;
  const estado = typeof e.statusCode === "number" ? e.statusCode : 0;
  if (estado < 400 || estado > 499) return error;
  return new ErrorDeDominio({
    codigo: e.validation ? "validacion" : `http-${estado}`,
    titulo: TITULOS_4XX[estado] ?? "Solicitud rechazada",
    estado,
    ...(e.validation
      ? {
          errores: e.validation.map((v) => ({
            campo: v.instancePath || String(v.params?.missingProperty ?? ""),
            mensaje: v.message ?? "valor inválido",
          })),
        }
      : {}),
  });
}

type Respuesta = { estado: number; cuerpo: Record<string, unknown> };

let base: BaseDePrueba;
let app: FastifyInstance;
let emisor: EmisorDePrueba;
/** El esquema del cuerpo de `POST /sucesos` tal como lo registra el plugin real (el módulo no lo publica por un export). */
let esquemaReal: Record<string, unknown> | undefined;
/** El de `POST /sucesos/:id/datos-reservados/lecturas` (`pedidoDeLectura` del módulo), tomado de la misma forma. */
let esquemaRealDeLaLectura: Record<string, unknown> | undefined;
/** El de `POST /sucesos/altas-propias/verificacion` (`altaPorVerificar` del módulo, T1-327), tomado de la misma forma. */
let esquemaRealDeLaVerificacion: Record<string, unknown> | undefined;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const raiz = path.resolve(import.meta.dirname, "../../..");
  const fuentes = (await descubrirFuentes(raiz)).filter((f) =>
    ["auditoria", "eventos", "informes", "sucesos"].includes(f.esquema),
  );
  await base.migrar(fuentes);
  emisor = await crearEmisorDePrueba();
  app = Fastify();
  app.setErrorHandler((error, request, reply) => {
    const problema = aProblema(normalizar(error), { instance: request.url });
    if (problema.status >= 500) console.error(error);
    reply.status(problema.status).type("application/problem+json").send(problema);
  });
  app.addHook("onRoute", (opciones) => {
    const metodos = [opciones.method].flat();
    const cuerpo = (opciones.schema as { body?: Record<string, unknown> } | undefined)?.body;
    if (opciones.url === "/sucesos" && metodos.includes("POST")) esquemaReal = cuerpo;
    if (opciones.url === "/sucesos/:id/datos-reservados/lecturas" && metodos.includes("POST")) {
      esquemaRealDeLaLectura = cuerpo;
    }
    if (opciones.url === VERIFICACION && metodos.includes("POST")) esquemaRealDeLaVerificacion = cuerpo;
  });
  await app.register(identidad, {
    // La empresa concesionaria habilita el rol `datos_reservados` de la lectura (ADR 0004; REQ-SUC-024).
    verificar: crearVerificador({
      emisor: emisor.emisor,
      audiencia: emisor.audiencia,
      claves: emisor.claves,
      empresaConcesionaria: CONCESIONARIO.empresa,
    }),
    auditarConsulta: async () => {},
  });
  await app.register(
    crearPluginDeSucesos({
      db: crearDb(base.pool),
      concesion: { tomaDePosesion: new Date("2027-03-01T00:00:00-03:00"), finDeConcesion: "2077-02-28" },
      reloj: relojFijo("2027-06-01T12:00:00-03:00"),
      consultasDeRed: RED,
    }),
  );
  await app.ready();
});

afterAll(async () => {
  await app?.close();
  await base?.cerrar();
});

/** El alta en la API real. */
async function enLaReal(aviso: unknown): Promise<Respuesta> {
  const r = await app.inject({
    method: "POST",
    url: "/sucesos",
    headers: { authorization: `Bearer ${await emisor.tokenDe(CONCESIONARIO)}` },
    payload: aviso as object,
  });
  return { estado: r.statusCode, cuerpo: r.json() };
}

/**
 * El alta en la API de prueba, por el mismo camino que en el e2e: la ruta que instala en la página atiende el pedido.
 * La página y la ruta son dobles mínimos de Playwright: solo lo que la API de prueba usa.
 */
async function enLaDePrueba(aviso: unknown): Promise<Respuesta> {
  return (await instalarLaDePrueba())("POST", "/sucesos", aviso);
}

type Pedir = (metodo: "GET" | "POST", ruta: string, cuerpo?: unknown) => Promise<Respuesta>;

/** Instala una API de prueba (con su estado) y devuelve cómo pedirle, como lo haría la página con ese token. */
async function instalarLaDePrueba(token = TOKEN_DE_PRUEBA, ahora?: () => number): Promise<Pedir> {
  let atender: ((route: Route) => unknown) | undefined;
  const pagina = {
    route: async (_url: unknown, h: (route: Route) => unknown) => {
      atender = h;
    },
  };
  const api = await new ApiDeSucesosFalsa(pagina as unknown as Page, token).instalar();
  if (ahora) api.ahora = ahora;
  return async (metodo, ruta, cuerpo) => {
    let respuesta: Respuesta | undefined;
    const pedido = {
      request: () => ({
        url: () => `http://localhost/api${ruta}`,
        headers: () => ({ authorization: `Bearer ${token}` }),
        method: () => metodo,
        postDataJSON: () => (cuerpo === undefined ? null : JSON.parse(JSON.stringify(cuerpo))),
      }),
      fulfill: async (r: { status?: number; json?: unknown; body?: string }) => {
        respuesta = {
          estado: r.status ?? 200,
          cuerpo: (r.json ?? JSON.parse(r.body ?? "null")) as Record<string, unknown>,
        };
      },
    };
    await atender?.(pedido as unknown as Route);
    if (!respuesta) throw new Error(`La API de prueba no respondió ${metodo} ${ruta}`);
    return respuesta;
  };
}

/** Lo que importa de la respuesta para la regla: el estado y, según el caso, los errores o los datos que faltan. */
const loQueImporta = ({ estado, cuerpo }: Respuesta) =>
  estado === 201
    ? { estado, datosFaltantes: cuerpo.datosFaltantes }
    : { estado, titulo: cuerpo.title, errores: cuerpo.errores };

async function comparar(aviso: unknown) {
  const real = loQueImporta(await enLaReal(aviso));
  expect(loQueImporta(await enLaDePrueba(aviso))).toEqual(real);
  return real;
}

/**
 * Lo que manda la pantalla del aviso nuevo (`cuerpoDelAviso` del módulo) con los once datos cargados. Sin conductor o
 * jefe de tren la pantalla manda `null`, que la API real acepta como ausente desde T1-173 (los casos están abajo).
 */
const aviso = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 138.42,
  horaSuceso: "2027-04-10T08:15:00-03:00",
  horaConocimiento: "2027-04-10T08:20:00-03:00",
  clase: "incidente",
  categoria: null,
  subtipo: null,
  gravedad: "incidente",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
  interrumpe: false,
  marcas: { incendio: false, derrame: false, danoAmbiental: false },
  afectaViaPrincipal: true,
  tren: "Tren 2045",
  locomotora: "GT22 9015",
  conductor: { nombre: "Juan Pérez" },
  jefeTren: { nombre: "Ana Gómez" },
  origen: "Tucumán",
  destino: "Rosario",
  magnitud: { vagones: [], detalle: "Dos vagones descarrilados" },
  danosViaM: 0,
  clima: "Despejado",
  accesoVehicular: true,
  otrosDatos: "Sin pérdida de carga",
  noAplica: [],
  ...cambios,
});

describe("API de sucesos de prueba: la regla de los once datos es la del módulo", () => {
  it("REQ-SUC-001: con los once datos cargados las dos registran el suceso sin datos faltantes", async () => {
    expect(await comparar(aviso())).toEqual({ estado: 201, datosFaltantes: [] });
  });

  it("REQ-SUC-001: sin los datos opcionales las dos registran el suceso con los mismos nueve faltantes", async () => {
    const vacio = aviso({
      afectaViaPrincipal: null,
      tren: null,
      locomotora: null,
      conductor: undefined,
      jefeTren: undefined,
      origen: null,
      destino: null,
      magnitud: null,
      danosViaM: null,
      clima: null,
      accesoVehicular: null,
      otrosDatos: null,
    });
    const real = await comparar(vacio);
    expect(real).toMatchObject({ estado: 201 });
    expect(real.datosFaltantes).toHaveLength(9);
  });

  it.each([
    ["sin zona horaria", "2027-04-10T08:15:00"],
    ["con una fecha que no existe", "2027-02-30T08:15:00-03:00"],
    ["con una hora que no existe", "2027-04-10T24:15:00-03:00"],
    ["con solo la fecha", "2027-04-10"],
    ["vacía", null],
  ])("REQ-SUC-001: la fecha y hora del suceso %s la rechazan las dos", async (_caso, horaSuceso) => {
    expect(await comparar(aviso({ horaSuceso }))).toMatchObject({ estado: 422 });
  });

  it("REQ-SUC-001: la hora de conocimiento falta o es anterior a la del suceso y las dos rechazan el alta", async () => {
    expect(await comparar(aviso({ horaConocimiento: null }))).toMatchObject({ estado: 422 });
    expect(await comparar(aviso({ horaConocimiento: "2027-04-10T08:00:00-03:00" }))).toMatchObject({ estado: 422 });
  });

  it("REQ-SUC-001: el km tiene que ser un número desde cero; el cero vale", async () => {
    expect(await comparar(aviso({ km: -0.5 }))).toMatchObject({ estado: 422 });
    expect(await comparar(aviso({ km: null }))).toMatchObject({ estado: 422 });
    expect(await comparar(aviso({ km: 0 }))).toEqual({ estado: 201, datosFaltantes: [] });
  });

  it("REQ-SUC-001: sin ramal ni km las dos rechazan el alta con los mismos errores", async () => {
    const real = await comparar(aviso({ ramal: null, km: null }));
    expect(real.errores).toHaveLength(2);
  });

  it("REQ-SUC-001: el conductor y el jefe de tren cuentan con el nombre o el legajo, como los recibe la API real", async () => {
    expect(
      await comparar(aviso({ conductor: { legajo: "L-1234" }, jefeTren: { nombre: "Ana Gómez", legajo: null } })),
    ).toEqual({ estado: 201, datosFaltantes: [] });
    expect(await comparar(aviso({ conductor: { nombre: "   ", legajo: "" } }))).toEqual({
      estado: 201,
      datosFaltantes: ["conductor"],
    });
    expect(await comparar(aviso({ jefeTren: undefined }))).toEqual({ estado: 201, datosFaltantes: ["conductor"] });
  });

  it("REQ-SUC-001: el conductor o el jefe de tren en null, como los manda la pantalla vacíos, las dos los registran como faltantes", async () => {
    // T1-173: `null` vale lo mismo que ausente; el dato 3 de los once queda faltante (contrato 24.3.1).
    for (const cambios of [{ conductor: null, jefeTren: null }, { conductor: null }, { jefeTren: null }]) {
      expect(await comparar(aviso(cambios))).toEqual({ estado: 201, datosFaltantes: ["conductor"] });
    }
    expect(
      await comparar(aviso({ conductor: null, noAplica: [{ dato: "conductor", fundamento: "Sin datos" }] })),
    ).toEqual({ estado: 201, datosFaltantes: [] });
  });

  it("REQ-SUC-001: el conductor o el jefe de tren con propiedades extra: las dos las descartan y cuentan lo declarado", async () => {
    // Fastify valida con `removeAdditional`: el documento o el contacto no llegan, y el nombre o el legajo siguen valiendo.
    expect(
      await comparar(
        aviso({
          conductor: { nombre: "Juan Pérez", documento: "20111222" },
          jefeTren: { legajo: "L-5678", contacto: "x" },
        }),
      ),
    ).toEqual({ estado: 201, datosFaltantes: [] });
    expect(await comparar(aviso({ conductor: { documento: "20111222" } }))).toEqual({
      estado: 201,
      datosFaltantes: ["conductor"],
    });
  });

  it("REQ-SUC-001: el conductor o el jefe de tren que no es objeto ni se convierte a null lo rechazan las dos con 400", async () => {
    // Un arreglo no se desenvuelve a un objeto ni a null: solo a lo que se convierte (los casos de abajo).
    for (const persona of ["Juan Pérez", 7, true, ["Juan Pérez"], [], [1, 2], [{ nombre: "Juan" }], [null]]) {
      for (const campo of ["conductor", "jefeTren"]) {
        expect(await comparar(aviso({ [campo]: persona }))).toMatchObject({ estado: 400 });
      }
    }
    // El primer error corta, en el orden del esquema: el conductor antes que el jefe de tren.
    expect(await comparar(aviso({ conductor: "Juan", jefeTren: 7 }))).toMatchObject({ estado: 400 });
    expect(await comparar(aviso({ conductor: { nombre: { de: "x" } } }))).toMatchObject({ estado: 400 });
    expect(await comparar(aviso({ jefeTren: { legajo: "L".repeat(41) } }))).toMatchObject({ estado: 400 });
  });

  it('REQ-SUC-001: por la coerción del esquema "", 0 y false valen null en las dos, y el nombre o el legajo se pasan a texto', async () => {
    for (const persona of ["", 0, false, [""], [0], [false]]) {
      expect(await comparar(aviso({ conductor: persona }))).toEqual({ estado: 201, datosFaltantes: ["conductor"] });
    }
    expect(await comparar(aviso({ conductor: { nombre: [null], legajo: [""] } }))).toEqual({
      estado: 201,
      datosFaltantes: ["conductor"],
    });
    expect(await comparar(aviso({ conductor: { nombre: 7, legajo: false } }))).toEqual({
      estado: 201,
      datosFaltantes: [],
    });
  });

  it("REQ-SUC-001: «no aplica» con un dato que no es de los once lo rechazan las dos con 400 del esquema", async () => {
    expect(await comparar(aviso({ noAplica: [{ dato: "desconocido", fundamento: "No corresponde" }] }))).toMatchObject({
      estado: 400,
    });
    const segunda = aviso({
      tren: null,
      noAplica: [
        { dato: "tren", fundamento: "Sin tren" },
        { dato: "Tren", fundamento: "Sin tren" },
      ],
    });
    expect(await comparar(segunda)).toMatchObject({ estado: 400 });
    // El resto del esquema de la marca: obligatorias, objeto, hasta once; el fundamento se convierte a texto.
    for (const noAplica of [
      [{ dato: "tren" }],
      [{ fundamento: "x" }],
      [null],
      "tren",
      { dato: "tren" },
      [{ dato: {} }],
    ]) {
      expect(await comparar(aviso({ tren: null, noAplica }))).toMatchObject({ estado: 400 });
    }
    const doce = Array.from({ length: 12 }, () => ({ dato: "clima", fundamento: "Túnel" }));
    expect(await comparar(aviso({ noAplica: doce }))).toMatchObject({ estado: 400 });
    expect(await comparar(aviso({ tren: null, noAplica: [{ dato: "tren", fundamento: null }] }))).toMatchObject({
      estado: 422,
    });
    expect(await comparar(aviso({ tren: null, noAplica: [{ dato: ["tren"], fundamento: 7, otra: 1 }] }))).toEqual({
      estado: 201,
      datosFaltantes: [],
    });
    // El esquema corta antes que la regla: con el alta incompleta, el 400 gana al 422.
    expect(await comparar(aviso({ km: null, noAplica: [{ dato: "nada", fundamento: "" }] }))).toMatchObject({
      estado: 400,
    });
  });

  it("REQ-SUC-001: «no aplica» para la fecha y hora o para el lugar lo rechazan las dos", async () => {
    for (const dato of ["fecha_hora", "lugar"]) {
      expect(await comparar(aviso({ noAplica: [{ dato, fundamento: "No corresponde" }] }))).toMatchObject({
        estado: 422,
      });
    }
  });

  it("REQ-SUC-001: «no aplica» sin fundamento o repetido lo rechazan las dos", async () => {
    const sinFundamento = aviso({ tren: null, noAplica: [{ dato: "tren", fundamento: "   " }] });
    expect(await comparar(sinFundamento)).toMatchObject({ estado: 422 });
    const repetido = aviso({
      clima: null,
      noAplica: [
        { dato: "clima", fundamento: "Túnel" },
        { dato: "clima", fundamento: "Túnel" },
      ],
    });
    expect(await comparar(repetido)).toMatchObject({ estado: 422 });
  });

  it("REQ-SUC-001: «no aplica» con fundamento justifica el dato que falta en las dos", async () => {
    const conMarca = aviso({ tren: null, locomotora: null, noAplica: [{ dato: "tren", fundamento: "Sin tren" }] });
    expect(await comparar(conMarca)).toEqual({ estado: 201, datosFaltantes: [] });
  });

  it("REQ-SUC-001: con el alta incompleta las dos responden por el alta antes que por las marcas", async () => {
    const real = await comparar(aviso({ km: null, noAplica: [{ dato: "lugar", fundamento: "" }] }));
    expect(real).toMatchObject({ estado: 422 });
  });
});

/** El alta y después el suceso como lo devuelve `GET /sucesos/:id`, en la real. */
async function altaYDetalleEnLaReal(aviso: unknown): Promise<Respuesta> {
  const alta = await enLaReal(aviso);
  expect(alta.estado).toBe(201);
  const r = await app.inject({
    method: "GET",
    url: `/sucesos/${alta.cuerpo.id as string}`,
    headers: { authorization: `Bearer ${await emisor.tokenDe(CONCESIONARIO)}` },
  });
  return { estado: r.statusCode, cuerpo: r.json() };
}

/** Lo mismo en la de prueba: el detalle sale del estado de la misma instancia. */
async function altaYDetalleEnLaDePrueba(aviso: unknown): Promise<Respuesta> {
  const pedir = await instalarLaDePrueba();
  const alta = await pedir("POST", "/sucesos", aviso);
  expect(alta.estado).toBe(201);
  return pedir("GET", `/sucesos/${alta.cuerpo.id as string}`);
}

/** Lo que el esquema coerciona y la pantalla del detalle muestra. */
const coercionados = ({ estado, cuerpo }: Respuesta) => ({
  estado,
  km: cuerpo.km,
  danosViaM: cuerpo.danosViaM,
  afectaViaPrincipal: cuerpo.afectaViaPrincipal,
});

describe("API de sucesos de prueba: el cuerpo del alta pasa por el mismo esquema que en la API real", () => {
  it("REQ-SUC-001: el esquema de la de prueba tiene las mismas propiedades, obligatorias y extras que el de la real", () => {
    expect(esquemaReal).toBeDefined();
    const { properties: propiedadesReales, ...raizReal } = esquemaReal as { properties: Record<string, unknown> };
    const { properties: propiedades, ...raiz } = ESQUEMA_DEL_ALTA;
    expect(raiz).toEqual(raizReal);
    expect(Object.keys(propiedades)).toEqual(Object.keys(propiedadesReales));
  });

  it.each(Object.keys(ESQUEMA_DEL_ALTA.properties))(
    "REQ-SUC-001: la propiedad %s del alta se valida igual en la de prueba que en la real",
    (propiedad) => {
      const propiedadesReales = (esquemaReal as { properties: Record<string, unknown> }).properties;
      expect((ESQUEMA_DEL_ALTA.properties as Record<string, unknown>)[propiedad]).toEqual(propiedadesReales[propiedad]);
    },
  );

  it.each(["linea", "clase", "gravedad", "interrumpe"])(
    "REQ-SUC-001: sin %s, que el esquema exige, las dos responden 400 con el mismo error",
    async (campo) => {
      expect(await comparar(aviso({ [campo]: undefined }))).toMatchObject({ estado: 400 });
    },
  );

  it("REQ-SUC-001: sin linea las dos responden 400 «Solicitud inválida» con el campo linea, como apps/api", async () => {
    expect(await comparar(aviso({ linea: undefined }))).toEqual({
      estado: 400,
      titulo: "Solicitud inválida",
      errores: [{ campo: "linea", mensaje: "must have required property 'linea'" }],
    });
  });

  it("REQ-SUC-001: la normalización de los 400 del test es la de apps/api (título y campo del error)", () => {
    // `apps/web` no puede importar `apps/api` (`pnpm limites`): se contrasta con su código fuente para que la copia de
    // arriba no se aparte sin que nadie lo note.
    const fuente = readFileSync(path.resolve(import.meta.dirname, "../../api/src/app.ts"), "utf8");
    expect(fuente).toContain(`400: "${TITULOS_4XX[400]}"`);
    expect(fuente).toContain('campo: v.instancePath || String(v.params?.missingProperty ?? "")');
    expect(fuente).toContain('titulo: TITULOS_4XX[estado] ?? "Solicitud rechazada"');
  });

  it("REQ-SUC-001: un ramal fuera del pattern del esquema lo rechazan las dos con 400", async () => {
    for (const ramal of ["C3", "c 3", "-c3", "c3/x"]) {
      expect(await comparar(aviso({ ramal }))).toMatchObject({ estado: 400 });
    }
  });

  it("REQ-SUC-001: una hora más larga que el maxLength del esquema la rechazan las dos con 400 antes que la regla", async () => {
    const larga = "2027-04-10T08:15:00.000000000000000-03:00";
    expect(larga.length).toBeGreaterThan(40);
    expect(await comparar(aviso({ horaSuceso: larga }))).toMatchObject({ estado: 400 });
    expect(await comparar(aviso({ horaConocimiento: larga }))).toMatchObject({ estado: 400 });
  });

  it('REQ-SUC-001: km "12.5", danosViaM "3" y afectaViaPrincipal "true" se coercionan igual en las dos', async () => {
    const texto = aviso({ km: "12.5", danosViaM: "3", afectaViaPrincipal: "true" });
    const real = coercionados(await altaYDetalleEnLaReal(texto));
    expect(real).toEqual({ estado: 200, km: 12.5, danosViaM: 3, afectaViaPrincipal: true });
    expect(coercionados(await altaYDetalleEnLaDePrueba(texto))).toEqual(real);
  });

  it("REQ-SUC-001: lo que no se coerciona al tipo del esquema lo rechazan las dos con 400", async () => {
    for (const cambios of [{ km: "doce" }, { danosViaM: "-3" }, { afectaViaPrincipal: "quizás" }, { interrumpe: {} }]) {
      expect(await comparar(aviso(cambios))).toMatchObject({ estado: 400 });
    }
  });

  it("REQ-SUC-001: una propiedad que el esquema no declara la tratan igual las dos", async () => {
    await comparar(aviso({ empresaId: "otra-empresa" }));
  });
});

// --- La lectura de los datos reservados (T1-245; REQ-SUC-024; Ley 25.326) ------------------------------------------

/** Quien puede leer los datos reservados: el rol `datos_reservados` además del de carga, en la misma empresa. */
const PROTECCION_DE_DATOS: Usuario = {
  ...CONCESIONARIO,
  id: "u-e2e-datos",
  roles: ["concesionario", "datos_reservados"],
};

/**
 * Un token como los del e2e para la API de prueba, que solo mira los roles de la carga (`realm_access.roles`): sin
 * firma válida, la real no lo aceptaría, por eso la real usa el emisor de prueba.
 */
const tokenDeLaDePrueba = (roles: readonly string[]) =>
  `cabecera.${Buffer.from(JSON.stringify({ realm_access: { roles } })).toString("base64url")}.firma`;

/** Lo que importa de la lectura: el estado y, si la rechazan, el título, el código y los errores. */
const loQueImportaDeLaLectura = ({ estado, cuerpo }: Respuesta) =>
  estado === 200 ? { estado } : { estado, titulo: cuerpo.title, codigo: cuerpo.codigo, errores: cuerpo.errores };

/** La lectura en la real, sobre un suceso recién registrado (o sobre uno que no existe) y con el usuario dado. */
async function leerEnLaReal(pedido: unknown, opciones: { usuario?: Usuario; existe?: boolean } = {}) {
  const { usuario = PROTECCION_DE_DATOS, existe = true } = opciones;
  let id = "00000000-0000-4000-8000-000000000000";
  if (existe) {
    const alta = await enLaReal(aviso());
    expect(alta.estado).toBe(201);
    id = alta.cuerpo.id as string;
  }
  const r = await app.inject({
    method: "POST",
    url: `/sucesos/${id}/datos-reservados/lecturas`,
    headers: { authorization: `Bearer ${await emisor.tokenDe(usuario)}` },
    payload: pedido as object,
  });
  return { estado: r.statusCode, cuerpo: r.json() } as Respuesta;
}

/** Lo mismo en la de prueba, por la ruta que instala en la página. */
async function leerEnLaDePrueba(pedido: unknown, opciones: { usuario?: Usuario; existe?: boolean } = {}) {
  const { usuario = PROTECCION_DE_DATOS, existe = true } = opciones;
  const pedir = await instalarLaDePrueba(tokenDeLaDePrueba(usuario.roles));
  let id = "00000000-0000-4000-8000-000000000000";
  if (existe) {
    const alta = await pedir("POST", "/sucesos", aviso());
    expect(alta.estado).toBe(201);
    id = alta.cuerpo.id as string;
  }
  return pedir("POST", `/sucesos/${id}/datos-reservados/lecturas`, pedido);
}

async function compararLectura(pedido: unknown, opciones: { usuario?: Usuario; existe?: boolean } = {}) {
  const real = loQueImportaDeLaLectura(await leerEnLaReal(pedido, opciones));
  expect(loQueImportaDeLaLectura(await leerEnLaDePrueba(pedido, opciones))).toEqual(real);
  return real;
}

describe("API de sucesos de prueba: la lectura de los datos reservados pasa por el mismo esquema que en la real", () => {
  it("REQ-SUC-024: el esquema del pedido de lectura de la de prueba es el que registra la ruta real", () => {
    expect(esquemaRealDeLaLectura).toBeDefined();
    expect(ESQUEMA_DE_LA_LECTURA).toEqual(esquemaRealDeLaLectura);
  });

  it("REQ-SUC-024: con un motivo las dos leen", async () => {
    expect(await compararLectura({ motivo: "Respuesta al pedido de la fiscalía 12/2026" })).toEqual({ estado: 200 });
  });

  it("REQ-SUC-024: sin motivo las dos responden 400 «Solicitud inválida» con el campo motivo", async () => {
    expect(await compararLectura({})).toEqual({
      estado: 400,
      titulo: "Solicitud inválida",
      codigo: "validacion",
      errores: [{ campo: "motivo", mensaje: "must have required property 'motivo'" }],
    });
  });

  it("REQ-SUC-024: un motivo numérico las dos lo convierten en texto y leen, como Ajv con coerceTypes", async () => {
    expect(await compararLectura({ motivo: 12 })).toEqual({ estado: 200 });
  });

  it("REQ-SUC-024: un motivo objeto lo rechazan las dos con 400 en /motivo", async () => {
    expect(await compararLectura({ motivo: { texto: "Fiscalía" } })).toEqual({
      estado: 400,
      titulo: "Solicitud inválida",
      codigo: "validacion",
      errores: [{ campo: "/motivo", mensaje: "must be string" }],
    });
  });

  it("REQ-SUC-024: un motivo de 2001 caracteres lo rechazan las dos con 400 del esquema, no con 422", async () => {
    expect(await compararLectura({ motivo: "m".repeat(2001) })).toEqual({
      estado: 400,
      titulo: "Solicitud inválida",
      codigo: "validacion",
      errores: [{ campo: "/motivo", mensaje: "must NOT have more than 2000 characters" }],
    });
  });

  it("REQ-SUC-024: un motivo de 501 caracteres pasa el esquema y lo rechazan las dos con 422 motivo-obligatorio", async () => {
    expect(await compararLectura({ motivo: "m".repeat(501) })).toMatchObject({
      estado: 422,
      codigo: "motivo-obligatorio",
    });
    expect(await compararLectura({ motivo: "   " })).toMatchObject({ estado: 422, codigo: "motivo-obligatorio" });
  });

  it("REQ-SUC-024: una propiedad extra las dos la descartan (removeAdditional) y leen con el motivo", async () => {
    expect(await compararLectura({ motivo: "Fiscalía", sucesoId: "otro" })).toEqual({ estado: 200 });
    expect(await compararLectura({ sucesoId: "otro" })).toMatchObject({ estado: 400 });
  });

  it("REQ-SUC-024: el orden es el de la real: 403 sin el rol, 400 del esquema, 422 del motivo y 404 sin el suceso", async () => {
    // El caso de uso valida el motivo (`validarMotivoDeLectura`) antes de cargar el suceso: el 422 gana al 404.
    expect(await compararLectura({ motivo: 7 }, { usuario: CONCESIONARIO })).toMatchObject({ estado: 403 });
    expect(await compararLectura({}, { usuario: CONCESIONARIO })).toMatchObject({ estado: 403 });
    expect(await compararLectura({}, { existe: false })).toMatchObject({ estado: 400 });
    expect(await compararLectura({ motivo: "   " }, { existe: false })).toMatchObject({ estado: 422 });
    expect(await compararLectura({ motivo: "Fiscalía" }, { existe: false })).toMatchObject({ estado: 404 });
  });
});

// --- La verificación del alta propia que no se pudo confirmar (T1-327 y T1-366; REQ-SUC-001) ------------------------

const MINUTO = 60_000;
const UN_DIA = 24 * 60 * MINUTO;

/** Un pedido a la real con el usuario dado. */
async function pedirEnLaReal(usuario: Usuario, ruta: string, cuerpo: unknown): Promise<Respuesta> {
  const r = await app.inject({
    method: "POST",
    url: ruta,
    headers: { authorization: `Bearer ${await emisor.tokenDe(usuario)}` },
    payload: cuerpo as object,
  });
  return { estado: r.statusCode, cuerpo: r.json() };
}

type Verificacion = {
  /** Lo que se dio de alta antes de verificar (nada, si no hubo alta). */
  alta?: unknown;
  /** Cuánto hace que se registró, en milisegundos. */
  hace?: number;
  usuario?: Usuario;
};

/** Lo que importa de la verificación: cuántas altas encontró y si es la registrada, o por qué la rechazó. */
const loQueImportaDeLaVerificacion = ({ estado, cuerpo }: Respuesta, registrado: unknown) =>
  estado === 200
    ? { estado, encontradas: (cuerpo.sucesos as { id: string }[]).map((s) => s.id === registrado) }
    : { estado, titulo: cuerpo.title, errores: cuerpo.errores };

let empresas = 0;

/** Da de alta (si se pide) y verifica en las dos, y compara. Cada caso usa su propia empresa: la base es la misma. */
async function compararVerificacion(pedido: unknown, { alta, hace = 0, usuario = CONCESIONARIO }: Verificacion = {}) {
  const empresa = `emp-verificacion-${++empresas}`;
  const propio: Usuario = { ...usuario, empresa, alcance: { ...usuario.alcance, empresas: [empresa] } };

  let registrado: unknown;
  if (alta) {
    const r = await pedirEnLaReal(propio, "/sucesos", alta);
    expect(r.estado).toBe(201);
    registrado = r.cuerpo.id;
    // El conductor y el jefe de tren del alta llevan la misma hora que el suceso: si no, la real no los cuenta.
    await base.pool.query(
      `with s as (
         update sucesos.sucesos set registrado_en = registrado_en - $1 * interval '1 ms' where id = $2
       )
       update sucesos.personas_del_suceso
          set registrado_en = registrado_en - $1 * interval '1 ms',
              actualizado_en = actualizado_en - $1 * interval '1 ms'
        where suceso_id = $2`,
      [hace, registrado],
    );
  }
  const real = loQueImportaDeLaVerificacion(await pedirEnLaReal(propio, VERIFICACION, pedido), registrado);

  let ahora = Date.now();
  const pedir = await instalarLaDePrueba(tokenDeLaDePrueba(usuario.roles), () => ahora);
  let registradoEnLaDePrueba: unknown;
  if (alta) {
    const r = await pedir("POST", "/sucesos", alta);
    expect(r.estado).toBe(201);
    registradoEnLaDePrueba = r.cuerpo.id;
    ahora += hace;
  }
  const dePrueba = loQueImportaDeLaVerificacion(await pedir("POST", VERIFICACION, pedido), registradoEnLaDePrueba);
  expect(dePrueba).toEqual(real);
  return real;
}

const ENCONTRADA = { estado: 200, encontradas: [true] };
const NO_ESTA = { estado: 200, encontradas: [] };

describe("API de sucesos de prueba: la verificación del alta propia es la de la API real", () => {
  it("REQ-SUC-001: el esquema de la verificación de la de prueba es el que registra la ruta real", () => {
    expect(esquemaRealDeLaVerificacion).toBeDefined();
    expect(ESQUEMA_DE_LA_VERIFICACION).toEqual(esquemaRealDeLaVerificacion);
  });

  it("REQ-SUC-001: un alta registrada se encuentra en las dos con el mismo cuerpo, y sin alta la lista va vacía", async () => {
    expect(await compararVerificacion({ alta: aviso(), transcurridoMs: 0 }, { alta: aviso() })).toEqual(ENCONTRADA);
    expect(await compararVerificacion({ alta: aviso(), transcurridoMs: UN_DIA })).toEqual(NO_ESTA);
  });

  it("REQ-SUC-001: el contenido se compara normalizado como al guardarlo en las dos", async () => {
    const equivalentes: Record<string, unknown>[] = [
      { tren: "  Tren 2045 " },
      { km: 138.42004 },
      { horaSuceso: "2027-04-10T11:15:00Z" },
      { danosViaM: 0.04 },
      { conductor: { nombre: " Juan Pérez ", legajo: "" } },
      { conTerceros: false, noConformidad: null },
      { victimas: undefined, marcas: undefined, noAplica: undefined },
    ];
    for (const cambios of equivalentes) {
      const pedido = { alta: aviso(cambios), transcurridoMs: 0 };
      expect(await compararVerificacion(pedido, { alta: aviso() }), JSON.stringify(cambios)).toEqual(ENCONTRADA);
    }
  });

  it("REQ-SUC-001: si cambia un dato del alta, ninguna de las dos la encuentra", async () => {
    const distintos: Record<string, unknown>[] = [
      { ramal: "c14" },
      { km: 138.421 },
      { horaSuceso: "2027-04-10T08:16:00-03:00" },
      { horaConocimiento: "2027-04-10T08:21:00-03:00" },
      { victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 1 } },
      { interrumpe: true },
      { marcas: { incendio: false, derrame: true, danoAmbiental: false } },
      { conTerceros: true },
      { afectaViaPrincipal: null },
      { tren: "Tren 2046" },
      { locomotora: null },
      { conductor: { nombre: "Otro Nombre" } },
      { jefeTren: null },
      { magnitud: { vagones: [], detalle: "Un vagón" } },
      { danosViaM: 1 },
      { otrosDatos: null },
      { noAplica: [{ dato: "clima", fundamento: "Túnel" }] },
    ];
    for (const cambios of distintos) {
      const pedido = { alta: aviso(cambios), transcurridoMs: 0 };
      expect(await compararVerificacion(pedido, { alta: aviso() }), JSON.stringify(cambios)).toEqual(NO_ESTA);
    }
  });

  it("REQ-SUC-001: solo cuenta un alta registrada desde el primer envío, con el mismo margen de dos minutos", async () => {
    const alta = aviso();
    const conTranscurrido = (transcurridoMs: number) =>
      compararVerificacion({ alta, transcurridoMs }, { alta, hace: 10 * MINUTO });
    expect(await conTranscurrido(MINUTO)).toEqual(NO_ESTA);
    expect(await conTranscurrido(7 * MINUTO)).toEqual(NO_ESTA);
    expect(await conTranscurrido(9 * MINUTO)).toEqual(ENCONTRADA);
  });

  it("REQ-SUC-001: un cuerpo que el alta rechazaría con 422 no pudo registrarse: las dos devuelven la lista vacía", async () => {
    for (const cambios of [
      { horaConocimiento: "2027-04-10T08:00:00-03:00" },
      { noAplica: [{ dato: "tren", fundamento: "   " }] },
    ]) {
      expect(await compararVerificacion({ alta: aviso(cambios), transcurridoMs: 0 })).toEqual(NO_ESTA);
    }
  });

  it.each([
    ["sin el alta", { transcurridoMs: 0 }],
    ["sin el transcurrido", { alta: aviso() }],
    ["con un transcurrido negativo", { alta: aviso(), transcurridoMs: -1 }],
    ["con un transcurrido con decimales", { alta: aviso(), transcurridoMs: 1.5 }],
    ["con un transcurrido de más de 24 h", { alta: aviso(), transcurridoMs: UN_DIA + 1 }],
    ["sin el ramal del alta", { alta: aviso({ ramal: undefined }), transcurridoMs: 0 }],
    ["con el ramal en null", { alta: aviso({ ramal: null }), transcurridoMs: 0 }],
    ["con el km en texto que no es número", { alta: aviso({ km: "doce" }), transcurridoMs: 0 }],
    ["con el km negativo", { alta: aviso({ km: -0.5 }), transcurridoMs: 0 }],
    ["con un km que no entra en su columna", { alta: aviso({ km: 1e7 }), transcurridoMs: 0 }],
    ["con una hora que no es una fecha", { alta: aviso({ horaSuceso: "ayer a la tarde" }), transcurridoMs: 0 }],
    ["sin la hora de conocimiento", { alta: aviso({ horaConocimiento: undefined }), transcurridoMs: 0 }],
    [
      "con más víctimas de las que entran",
      {
        alta: aviso({ victimas: { fatales: 3e9, heridosGraves: 0, heridosLeves: 0 } }),
        transcurridoMs: 0,
      },
    ],
    ["con más metros de vía de los que entran", { alta: aviso({ danosViaM: 1e9 }), transcurridoMs: 0 }],
    ["con una clase desconocida", { alta: aviso({ clase: "otra" }), transcurridoMs: 0 }],
  ])("REQ-SUC-001: la verificación %s la rechazan las dos con el mismo 400", async (_caso, pedido) => {
    expect(await compararVerificacion(pedido)).toMatchObject({ estado: 400, titulo: "Solicitud inválida" });
  });

  it("REQ-SUC-001: la verificación convierte los tipos y descarta lo no declarado igual que la real", async () => {
    const pedido = { alta: aviso({ km: "138.42", empresaId: "otra" }), transcurridoMs: "0", otra: 1 };
    expect(await compararVerificacion(pedido, { alta: aviso() })).toEqual(ENCONTRADA);
  });

  it("REQ-SUC-001: sin el permiso de alta (la CNRT) las dos responden 403, antes de mirar el cuerpo", async () => {
    const cnrt: Usuario = { ...CONCESIONARIO, id: "u-cnrt", roles: ["cnrt"] };
    expect(await compararVerificacion({}, { usuario: cnrt })).toMatchObject({ estado: 403 });
  });
});
