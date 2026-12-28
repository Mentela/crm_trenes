// Un texto que PostgreSQL no admite (U+0000 o un surrogate sin pareja) responde 422 en todas las rutas de la API
// (REQ-PLA-003; contrato 24.3.3). Las rutas y los campos salen de los esquemas que declara cada módulo: una ruta nueva
// queda cubierta sin sumar nada acá. El recorrido de los esquemas es propio de este archivo, no el de `@crm/nucleo`, así
// los dos se controlan entre sí. Se atiende como crm_app; lo guardado se mira con la dueña de la base.
import type { BaseDePrueba } from "@crm/db/pruebas";
import type { PermisoDeRuta, Usuario, Verificador } from "@crm/identidad";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import type { FastifyInstance, RouteOptions } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { RUTA_OPENAPI } from "./openapi.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";
import { modulos } from "./registro.ts";

const SECRETO = "Rosa Razón";
const NULO = { caracter: "\u0000", motivo: "el carácter nulo (U+0000)" };
const SURROGATE = { caracter: "\ud800", motivo: "un surrogate UTF-16 sin pareja" };

const NO_UTF_8 = { status: 400, codigo: "cuerpo-no-utf-8" };
/** Cuerpos JSON que se guardarían cambiados (T1-523), con lo que responde la API. */
const JSON_COMUN = "application/json";
const MAL_CODIFICADOS = {
  "en Latin-1": { payload: Buffer.from('{"texto":"Rosa Raz\xf3n"}', "latin1"), tipo: JSON_COMUN, ...NO_UTF_8 },
  "cortado al final": { payload: Buffer.from('{"texto":"Rosa Raz\xc3', "latin1"), tipo: JSON_COMUN, ...NO_UTF_8 },
  "inválido en el medio": { payload: Buffer.from('{"a":"Ro\xff\xfesa"}', "latin1"), tipo: JSON_COMUN, ...NO_UTF_8 },
  "que declara otra codificación": {
    payload: Buffer.from('{"texto":"Rosa Raz\xf3n"}', "latin1"),
    tipo: `${JSON_COMUN}; charset=iso-8859-1`,
    status: 415,
    codigo: "http-415",
  },
};

/** Mínimos para que ningún test pase en vacío: lo que hay hoy, redondeado hacia abajo. Si crece, no hay que tocarlos. */
const MINIMO = { rutas: 370, conCampos: 360, deLaDireccion: 200, deLaConsulta: 400, delCuerpo: 1_800 };

/** Las rutas que escriben sin declarar un cuerpo: la acción la dicen el camino y el usuario, y no leen nada más. */
const SIN_CUERPO = [
  "DELETE /bienes/reclamos/:id/constatacion",
  "PATCH /bienes/reclamos/:id/constatacion",
  "POST /acceso/operadores/:id/confirmacion",
  "POST /acceso/solicitudes/:id/aprobacion",
  "POST /bienes/cierres-de-fotos/:id/confirmacion",
  "POST /bienes/inventarios-iniciales/:id/verificacion",
  "POST /bienes/pedidos-de-congelamiento/:id/confirmacion",
  "POST /bienes/reclamos/:id/constatacion/confirmacion",
  "POST /bienes/reclamos/:id/verificacion",
  "POST /exportacion/pedidos/:id/aprobar",
  "POST /red/actas-de-tdp/:actaId/confirmacion",
  "POST /sucesos/:id/arrollamiento",
  "POST /sucesos/:id/expediente/verificacion",
];

// ---------------------------------------------------------------------------------------------------------------------
// Los campos de un esquema

type Esquema = Record<string, unknown>;
type Parte = "params" | "querystring" | "body";
/** Un campo de texto: cómo lo nombra el error y un valor mínimo que solo lo lleva a él, con el texto en su lugar. */
type Campo = { campo: string; mensaje: "No" | "La clave no"; con: (texto: string) => unknown };

/** Lo que este recorrido entiende. Otra palabra (`$ref`, `patternProperties`, `not`…) es un error, no un campo de menos. */
const PALABRAS = new Set(
  (
    "type properties additionalProperties items oneOf anyOf allOf required description title enum const format pattern " +
    "minLength maxLength minimum maximum exclusiveMinimum exclusiveMaximum multipleOf minItems maxItems uniqueItems " +
    "minProperties maxProperties propertyNames contentEncoding contentMediaType default examples"
  ).split(" "),
);

/** Los campos de un esquema; `todos`: también los que no son textos (en la dirección y la consulta todo llega como texto). */
function camposDe(esquema: Esquema, campo: string, todos: boolean): Campo[] {
  const desconocida = Object.keys(esquema).find((palabra) => !PALABRAS.has(palabra));
  if (desconocida) throw new Error(`${campo || "la raíz"} usa \`${desconocida}\`, que este test no recorre`);
  const campos: Campo[] = [];
  const tipos = [esquema.type ?? []].flat();
  const valores = [esquema.enum ?? [], esquema.const ?? []].flat();
  const esTexto = tipos.includes("string") || (tipos.length === 0 && valores.some((v) => typeof v === "string"));
  const compuesto = tipos.includes("object") || tipos.includes("array");
  if (campo !== "" && (esTexto || (todos && tipos.length > 0 && !compuesto))) {
    campos.push({ campo, mensaje: "No", con: (texto) => texto });
  }
  const dentroDe = (esquemaDeAdentro: unknown, nombre: string, envolver: (valor: unknown) => unknown) => {
    for (const uno of camposDe(esquemaDeAdentro as Esquema, nombre, todos)) {
      campos.push({ ...uno, con: (texto) => envolver(uno.con(texto)) });
    }
  };
  for (const [clave, dentro] of Object.entries((esquema.properties ?? {}) as Esquema)) {
    dentroDe(dentro, campo ? `${campo}.${clave}` : clave, (valor) => ({ [clave]: valor }));
  }
  if (typeof esquema.additionalProperties === "object") {
    // Las claves son datos del usuario: se nombran por su posición, y la clave también se guarda.
    const libre = `${campo}[clave 1]`;
    campos.push({ campo: libre, mensaje: "La clave no", con: (texto) => ({ [texto]: null }) });
    dentroDe(esquema.additionalProperties, libre, (valor) => ({ libre: valor }));
  }
  if (esquema.items) dentroDe(esquema.items, `${campo}[0]`, (valor) => [valor]);
  for (const alternativa of [esquema.oneOf, esquema.anyOf, esquema.allOf].flatMap((lista) => lista ?? [])) {
    dentroDe(alternativa, campo, (valor) => valor);
  }
  // Un campo que declaran dos alternativas es uno solo.
  return campos.filter((uno, i) => campos.findIndex((o) => o.campo === uno.campo && o.mensaje === uno.mensaje) === i);
}

/** Los objetos de un esquema que no dicen qué hacer con una clave sin declarar: llegaría al caso de uso sin control. */
function objetosAbiertos(esquema: unknown, lugar: string): string[] {
  if (typeof esquema !== "object" || esquema === null) return [];
  const uno = esquema as Esquema;
  const esObjeto = [uno.type ?? []].flat().includes("object") || uno.properties !== undefined;
  const cerrado = uno.additionalProperties === false || typeof uno.additionalProperties === "object";
  return [
    ...(esObjeto && !cerrado ? [lugar] : []),
    ...Object.entries((uno.properties ?? {}) as Esquema).flatMap(([c, d]) => objetosAbiertos(d, `${lugar}.${c}`)),
    ...objetosAbiertos(uno.additionalProperties, `${lugar}.*`),
    ...objetosAbiertos(uno.items, `${lugar}[]`),
    ...[uno.oneOf, uno.anyOf, uno.allOf].flatMap((l) => l ?? []).flatMap((a, i) => objetosAbiertos(a, `${lugar}|${i}`)),
  ];
}

// ---------------------------------------------------------------------------------------------------------------------
// La API entera

/** El concesionario con los dos roles reservados: tiene permiso en todas las rutas. */
const USUARIO: Usuario = {
  ...USUARIOS_DE_EJEMPLO.concesionario,
  roles: ["concesionario", "administracion", "datos_reservados"],
};
const UN_ID = "00000000-0000-4000-8000-000000000001";

const rutas: RouteOptions[] = [];
const DECLARADA_EN = { params: "params", query: "querystring", body: "body" } as const;

const configuracion = leerConfiguracionDeLosModulos({});
let base: BaseDePrueba;
let app: FastifyInstance;
let verificar: Verificador;
let autorizacion: { authorization: string };

const nombreDe = (ruta: { method: string | string[]; url: string }) => `${ruta.method} ${ruta.url}`;
const parteDe = (ruta: RouteOptions, parte: Parte) =>
  (ruta.schema as Partial<Record<Parte, Esquema>> | undefined)?.[parte];
const permisoDe = (ruta: RouteOptions) => ruta.config?.permiso as PermisoDeRuta;
const esReservada = (ruta: RouteOptions) => typeof permisoDe(ruta) === "object" && "rol" in (permisoDe(ruta) as object);

/** La API entera, con sus módulos reales, atendida como crm_app. */
async function armarApi(alRegistrar: (ruta: RouteOptions) => void): Promise<FastifyInstance> {
  const api = crearApp({
    db: base.dbApp,
    verificar,
    // Este test pide muchas veces seguidas las rutas que suben archivos: sin esto respondería el tope por ventana (429).
    limiteDeSubidasDeLaConstatacion: { pedidos: 10_000, ventanaMs: 60_000 },
    limiteDeSubidasDeLasActas: { pedidos: 10_000, ventanaMs: 60_000 },
    modulos: componerModulos({ pool: base.poolApp, configuracion }),
  });
  // Los plugins se cargan recién en `ready`: este gancho ve todas las rutas, también las propias de `apps/api`.
  api.addHook("onRoute", alRegistrar);
  await api.ready();
  return api;
}

beforeAll(async () => {
  base = await baseMigrada();
  const identidad = await identidadDePrueba({ empresaConcesionaria: configuracion.concesion.empresa });
  verificar = identidad.verificar;
  autorizacion = { authorization: `Bearer ${await identidad.emisor.tokenDe(USUARIO, { expiraEn: "1h" })}` };
  app = await armarApi((ruta) => void rutas.push(ruta));
}, 60_000);

afterAll(async () => {
  await app?.close();
  await base?.cerrar();
});

const sinHead = () => rutas.filter((ruta) => ruta.method !== "HEAD");
const urlDe = (ruta: RouteOptions, cambios: Record<string, string> = {}) =>
  ruta.url.replace(/:([A-Za-z]+)/g, (_, nombre: string) => cambios[nombre] ?? UN_ID);

function pedir(ruta: RouteOptions, url: string, cuerpo?: unknown, api = app) {
  return api.inject({
    method: ruta.method as "GET",
    url,
    headers: { ...autorizacion, ...(cuerpo === undefined ? {} : { "content-type": "application/json" }) },
    ...(cuerpo === undefined ? {} : { payload: JSON.stringify(cuerpo) }),
  });
}

/** Un pedido por cada campo de la ruta, con todo lo demás en su mínima expresión. */
type Pedido = { nombre: string; campo: string; mensaje: string; parte: Parte; url: string; cuerpo?: unknown };

function pedidosDe(ruta: RouteOptions): Pedido[] {
  return (["params", "querystring", "body"] as const).flatMap((parte) => {
    const esquema = parteDe(ruta, parte);
    if (!esquema) return [];
    // En la dirección y la consulta un surrogate suelto no se puede escribir: su UTF-8 no es válido.
    return (parte === "body" ? [NULO, SURROGATE] : [NULO]).flatMap(({ caracter, motivo }) =>
      camposDe(esquema, "", parte !== "body").map(({ campo, mensaje, con }): Pedido => {
        const valor = con(`${SECRETO}${caracter}`);
        const enLaUrl = encodeURIComponent(`${SECRETO}${caracter}`.toWellFormed());
        // Una lista en la consulta es la clave repetida.
        const consulta = campo.endsWith("[0]")
          ? `${campo.slice(0, -3)}=${enLaUrl}&${campo.slice(0, -3)}=b`
          : `${campo}=${enLaUrl}`;
        return {
          nombre: `${nombreDe(ruta)} · ${parte} · ${campo} · ${motivo}`,
          campo,
          mensaje: `${mensaje} puede contener ${motivo}`,
          parte,
          url:
            urlDe(ruta, parte === "params" ? { [campo]: enLaUrl } : {}) +
            (parte === "querystring" ? `?${consulta}` : ""),
          ...(parte === "body" ? { cuerpo: valor } : {}),
        };
      }),
    );
  });
}

/** Todas las filas de todas las tablas de todos los esquemas, con su versión: ni una fila nueva ni una reescrita. */
async function todoLoGuardado(): Promise<Record<string, string[]>> {
  const { rows: tablas } = await base.pool.query<{ nombre: string }>(
    `select format('%I.%I', schemaname, tablename) as nombre from pg_tables
      where schemaname not in ('pg_catalog', 'information_schema') order by 1`,
  );
  expect(tablas.length).toBeGreaterThan(100);
  expect(tablas.map((t) => t.nombre)).toEqual(expect.arrayContaining(["auditoria.registro", "eventos.outbox"]));
  const guardado: Record<string, string[]> = {};
  for (const { nombre } of tablas) {
    const { rows } = await base.pool.query<{ fila: string }>(
      `select t.xmin::text || ' ' || t.xmax::text || ' ' || t::text as fila from ${nombre} t order by 1`,
    );
    guardado[nombre] = rows.map((r) => r.fila);
  }
  return guardado;
}

describe("textos que la base no admite, en todas las rutas de la API", () => {
  it("REQ-PLA-003: cada campo de cada ruta con U+0000 o con un surrogate suelto responde 422 con el campo, sin repetirlo ni guardar nada", async () => {
    const antes = await todoLoGuardado();
    const distintas: Record<string, unknown> = {};
    const cuenta = { params: 0, querystring: 0, body: 0 };
    const conCampos = new Set<string>();
    const usosDeReservadas: string[] = [];

    for (const ruta of sinHead()) {
      for (const pedido of pedidosDe(ruta)) {
        const respuesta = await pedir(ruta, pedido.url, pedido.cuerpo);
        cuenta[pedido.parte]++;
        conCampos.add(nombreDe(ruta));
        if (esReservada(ruta)) usosDeReservadas.push(nombreDe(ruta));
        const problema = respuesta.json();
        const obtenido = {
          status: respuesta.statusCode,
          tipo: respuesta.headers["content-type"],
          codigo: problema.codigo,
          titulo: problema.title,
          detalle: problema.detail,
          instancia: problema.instance,
          errores: problema.errores,
          repite: respuesta.body.includes(SECRETO) || respuesta.body.includes(encodeURIComponent(SECRETO)),
        };
        const esperado = {
          status: 422,
          tipo: "application/problem+json; charset=utf-8",
          codigo: "texto-no-admitido",
          titulo: "Un texto tiene un carácter que no se puede guardar",
          detalle: `${pedido.campo}: ${pedido.mensaje}`,
          instancia: ruta.url,
          errores: [{ campo: pedido.campo, mensaje: pedido.mensaje }],
          repite: false,
        };
        if (JSON.stringify(obtenido) !== JSON.stringify(esperado)) distintas[pedido.nombre] = obtenido;
      }
    }
    expect(distintas).toEqual({});

    const despues = await todoLoGuardado();
    // El uso de una ruta reservada se audita siempre, antes de mirar lo que trae (T1-86): es lo único que se escribe.
    const sinRegistro = (guardado: Record<string, string[]>) =>
      Object.fromEntries(Object.entries(guardado).filter(([tabla]) => !/^auditoria\.(registro|cabeza)/.test(tabla)));
    expect(sinRegistro(despues)).toEqual(sinRegistro(antes));
    expect(antes["auditoria.registro"]).toEqual([]);
    expect(despues["auditoria.registro"]).toHaveLength(usosDeReservadas.length);
    const { rows } = await base.pool.query<{ uso: string }>(
      "select (despues->>'metodo') || ' ' || (despues->>'ruta') as uso from auditoria.registro where despues ? 'motivo' order by 1",
    );
    expect(rows.map((r) => r.uso)).toEqual([...usosDeReservadas].sort());

    expect(sinHead().length).toBeGreaterThanOrEqual(MINIMO.rutas);
    expect(conCampos.size).toBeGreaterThanOrEqual(MINIMO.conCampos);
    expect(cuenta.params).toBeGreaterThanOrEqual(MINIMO.deLaDireccion);
    expect(cuenta.querystring).toBeGreaterThanOrEqual(MINIMO.deLaConsulta);
    expect(cuenta.body).toBeGreaterThanOrEqual(MINIMO.delCuerpo);
    // Todos los módulos, exportación incluida, aportan rutas con campos.
    for (const { prefijo } of modulos) {
      expect(
        [...conCampos].some((nombre) => nombre.split(" ")[1]?.startsWith(prefijo)),
        prefijo,
      ).toBe(true);
    }
  });

  it("REQ-PLA-003: ningún objeto del cuerpo ni de la consulta deja pasar claves sin declarar", () => {
    const partes = sinHead().flatMap((ruta) =>
      (["querystring", "body"] as const).flatMap((parte) => {
        const esquema = parteDe(ruta, parte);
        return esquema ? [{ esquema, lugar: `${nombreDe(ruta)} · ${parte}` }] : [];
      }),
    );
    expect(partes.length).toBeGreaterThan(100);
    // La raíz es siempre un objeto: un cuerpo que es solo un texto no tiene un campo que nombrar y no se controla.
    expect(partes.filter(({ esquema }) => esquema.type !== "object").map((p) => p.lugar)).toEqual([]);
    expect(partes.flatMap(({ esquema, lugar }) => objetosAbiertos(esquema, lugar))).toEqual([]);
  });

  it("REQ-PLA-003: una ruta que no declara la dirección, la consulta o el cuerpo tampoco los usa", async () => {
    const escriben = sinHead().filter((r) => ["POST", "PATCH", "PUT", "DELETE"].includes(String(r.method)));
    const sinCuerpo = escriben.filter((r) => !parteDe(r, "body")).map(nombreDe);
    expect(sinCuerpo).toEqual(expect.arrayContaining(SIN_CUERPO));

    // Todas las que dejan algo sin declarar, estén o no en la lista: los GET sin consulta también.
    const revisadas = sinHead().filter((r) => Object.values(DECLARADA_EN).some((parte) => !parteDe(r, parte)));
    expect(revisadas.filter((r) => r.method === "GET" && !parteDe(r, "querystring")).length).toBeGreaterThan(50);

    // Otra API igual, sin la validación de la forma, para que el pedido llegue al manejador de todas. Cada parte sin
    // declarar se cambia por una que avisa si alguien la lee.
    const leidas: string[] = [];
    const atendidas = new Set<string>();
    const sinValidar = await armarApi((ruta) => {
      const manejador = ruta.handler;
      const sinDeclarar = Object.entries(DECLARADA_EN).filter(([, parte]) => !parteDe(ruta, parte));
      ruta.validatorCompiler = () => () => true;
      ruta.handler = function vigilado(request, reply) {
        atendidas.add(nombreDe(ruta));
        for (const [propiedad] of sinDeclarar) {
          const leer = () => void leidas.push(`${nombreDe(ruta)}: ${propiedad}`);
          Object.defineProperty(request, propiedad, { get: leer });
        }
        return manejador.call(this, request, reply);
      };
    });
    try {
      for (const ruta of revisadas) {
        await pedir(ruta, `${urlDe(ruta)}?ajeno=x`, ruta.method === "GET" ? undefined : { ajeno: "x" }, sinValidar);
      }
    } finally {
      await sinValidar.close();
    }
    expect(revisadas.map(nombreDe).filter((nombre) => !atendidas.has(nombre))).toEqual([]);
    expect(leidas).toEqual([]);
    // Y en el código del manejador, por si lo lee después de un error que este pedido no pasó.
    const nombradas = revisadas.flatMap((ruta) =>
      Object.entries(DECLARADA_EN)
        .filter(([propiedad, parte]) => !parteDe(ruta, parte) && String(ruta.handler).includes(`request.${propiedad}`))
        .map(([propiedad]) => `${nombreDe(ruta)}: ${propiedad}`),
    );
    expect(nombradas).toEqual([]);
  });

  it("REQ-PLA-003: fuera de los módulos, la API solo monta la salud y el OpenAPI, que no reciben nada", () => {
    const propias = sinHead().filter(({ url }) => !modulos.some(({ prefijo }) => `${url}/`.startsWith(`${prefijo}/`)));
    expect(propias.map(nombreDe).sort()).toEqual([`GET ${RUTA_OPENAPI}`, "GET /salud"]);
    for (const ruta of propias) {
      for (const parte of Object.values(DECLARADA_EN)) expect(parteDe(ruta, parte), nombreDe(ruta)).toBeUndefined();
    }
  });

  it("REQ-PLA-003: el OpenAPI declara el 422 en toda ruta que recibe algo, sin cambiar el que ya declara el módulo", async () => {
    const documento = (await app.inject({ method: "GET", url: RUTA_OPENAPI })).json();
    const agregadas: string[] = [];
    for (const ruta of sinHead().filter((r) => !(r.schema as { hide?: boolean } | undefined)?.hide)) {
      const camino = documento.paths[ruta.url.replace(/:([A-Za-z]+)/g, "{$1}")];
      const { responses } = camino[String(ruta.method).toLowerCase()];
      const propia = (ruta.schema?.response as Record<string, { description?: string }> | undefined)?.["422"];
      const recibe = Object.values(DECLARADA_EN).some((parte) => parteDe(ruta, parte));
      expect(responses["422"] !== undefined, nombreDe(ruta)).toBe(recibe || propia !== undefined);
      if (propia) expect(responses["422"].description, nombreDe(ruta)).toBe(propia.description);
      else if (recibe) {
        agregadas.push(nombreDe(ruta));
        expect(responses["422"].description, nombreDe(ruta)).toContain("texto-no-admitido");
        expect(Object.keys(responses["422"].content)).toEqual(["application/problem+json"]);
      }
      // Lo demás que declara la ruta sigue estando.
      expect(Object.keys(responses)).toEqual(expect.arrayContaining(Object.keys(ruta.schema?.response ?? {})));
    }
    expect(agregadas.length).toBeGreaterThan(50);
  });

  it("REQ-PLA-003: un cuerpo que no es UTF-8 válido responde 400 en todas las rutas que leen un cuerpo, sin guardar nada", async () => {
    const documento = (await app.inject({ method: "GET", url: RUTA_OPENAPI })).json();
    const leen = sinHead().filter((r) => ["POST", "PATCH", "PUT", "DELETE"].includes(String(r.method)));
    expect(leen.length).toBeGreaterThan(150);
    const antes = await todoLoGuardado();
    const distintas: Record<string, unknown> = {};
    const usosDeReservadas: string[] = [];
    for (const ruta of leen) {
      for (const [nombre, { payload, tipo, ...esperado }] of Object.entries(MAL_CODIFICADOS)) {
        const headers = { ...autorizacion, "content-type": tipo };
        const respuesta = await app.inject({ method: ruta.method as "POST", url: urlDe(ruta), headers, payload });
        if (esReservada(ruta)) usosDeReservadas.push(nombreDe(ruta));
        const obtenido = {
          status: respuesta.statusCode,
          codigo: respuesta.json().codigo,
          repite: respuesta.body.includes("Rosa") || respuesta.body.includes("Raz"),
        };
        if (JSON.stringify(obtenido) !== JSON.stringify({ ...esperado, repite: false })) {
          distintas[`${nombreDe(ruta)} · ${nombre}`] = obtenido;
        }
      }
      if (parteDe(ruta, "body")) {
        const camino = documento.paths[ruta.url.replace(/:([A-Za-z]+)/g, "{$1}")];
        expect(camino[String(ruta.method).toLowerCase()].responses["400"], nombreDe(ruta)).toBeDefined();
        // `text/plain` tiene su propio lector, y ninguna ruta acepta un texto solo.
        const headers = { ...autorizacion, "content-type": "text/plain" };
        const payload = MAL_CODIFICADOS["en Latin-1"].payload;
        const texto = await app.inject({ method: ruta.method as "POST", url: urlDe(ruta), headers, payload });
        if (esReservada(ruta)) usosDeReservadas.push(nombreDe(ruta));
        expect(texto.statusCode, nombreDe(ruta)).toBe(400);
      }
    }
    expect(distintas).toEqual({});

    const despues = await todoLoGuardado();
    // Como con un 422, solo queda el uso de las rutas reservadas, que se audita antes de leer el cuerpo (T1-86).
    const deLaAuditoria = (tabla: string) => /^auditoria\.(registro|cabeza)/.test(tabla);
    for (const tabla of Object.keys(antes).filter((t) => !deLaAuditoria(t))) {
      expect(despues[tabla], tabla).toEqual(antes[tabla]);
    }
    const registros = (guardado: Record<string, string[]>) => guardado["auditoria.registro"]?.length ?? 0;
    expect(registros(despues) - registros(antes)).toBe(usosDeReservadas.length);
  });

  it("REQ-PLA-003: el OpenAPI declara el 400 en toda ruta que usa la consulta, sin cambiar el que ya declara el módulo", async () => {
    const documento = (await app.inject({ method: "GET", url: RUTA_OPENAPI })).json();
    let agregadas = 0;
    for (const ruta of sinHead().filter((r) => parteDe(r, "querystring"))) {
      const { get } = documento.paths[ruta.url.replace(/:([A-Za-z]+)/g, "{$1}")];
      const declarada = (ruta.schema?.response as Record<string, { description?: string }> | undefined)?.["400"];
      if (declarada) expect(get.responses["400"].description, nombreDe(ruta)).toBe(declarada.description);
      else {
        agregadas++;
        expect(get.responses["400"]?.description, nombreDe(ruta)).toContain("consulta-no-utf-8");
      }
      expect(Object.keys(get.responses)).toEqual(expect.arrayContaining(Object.keys(ruta.schema?.response ?? {})));
    }
    expect(agregadas).toBeGreaterThan(10);
  });

  it("REQ-PLA-003: ninguna ruta que escribe usa la consulta, y la que la audita no guarda una mal codificada", async () => {
    const escriben = sinHead().filter((r) => r.method !== "GET");
    expect(escriben.filter((r) => parteDe(r, "querystring")).map(nombreDe)).toEqual([]);
    // Exportar el registro de capacitaciones audita el filtro tal como llegó.
    const url = "/sucesos/plan-de-respuesta/capacitaciones/exportacion?anio=2026&empresa=";
    const antes = await todoLoGuardado();
    const mal = await app.inject({ url: `${url}Raz%F3n`, headers: autorizacion });
    expect(mal.json(), mal.body).toMatchObject({ status: 400, codigo: "consulta-no-utf-8" });
    expect(await todoLoGuardado()).toEqual(antes);
    expect((await app.inject({ url: `${url}Raz%C3%B3n`, headers: autorizacion })).statusCode).toBe(200);
    const { rows } = await base.pool.query(
      "select despues->>'empresa' as e from auditoria.registro where accion = 'exportar' and despues->>'empresa' is not null",
    );
    expect(rows).toEqual([{ e: "Razón" }]);
  });

  // Desde acá los tests escriben, por eso van últimos: con un texto común el mismo pedido se guarda, así que lo que lo frena es el texto.
  it("REQ-PLA-003: un alta completa, que se guardaría, no se guarda con un surrogate suelto ni con U+0000", async () => {
    const url = "/sucesos/plan-de-respuesta/personal";
    const alta = { linea: "belgrano", legajo: "PRE-520", nombre: "Eva", categoria: "operativo" };
    const ruta = rutas.find((r) => r.method === "POST" && r.url === url) as RouteOptions;
    const antes = await todoLoGuardado();
    for (const { caracter } of [NULO, SURROGATE]) {
      const respuesta = await pedir(ruta, url, { ...alta, nombre: `Eva${caracter}` });
      expect(respuesta.statusCode, respuesta.body).toBe(422);
      expect(respuesta.json().errores).toMatchObject([{ campo: "nombre" }]);
    }
    expect(await todoLoGuardado()).toEqual(antes);
    const guardada = await pedir(ruta, url, { ...alta, nombre: "Eva Ñandú 🚂" });
    expect(guardada.statusCode, guardada.body).toBe(201);
    expect(guardada.json().nombre).toBe("Eva Ñandú 🚂");
  });

  // «Razón» en Latin-1, con la «ó» cortada al final y con dos bytes inválidos en el medio.
  const NOMBRES_MAL = ["Raz\xf3n", "Raz\xc3", "Ra\xff\xfezon"];
  const PERSONAL = "/sucesos/plan-de-respuesta/personal";
  const alta = (legajo: string, nombre: string) =>
    `{"linea":"belgrano","legajo":"${legajo}","nombre":"${nombre}","categoria":"operativo"}`;
  const mandar = (method: "POST" | "PATCH", url: string, payload: Buffer) =>
    app.inject({ method, url, headers: { ...autorizacion, "content-type": "application/json" }, payload });

  it.each<["POST" | "PATCH", string, (nombre: string) => string, number]>([
    ["POST", "el alta", (nombre) => alta("PRE-523-A", nombre), 201],
    ["PATCH", "la edición", (nombre) => `{"version":1,"nombre":"${nombre}"}`, 200],
  ])(
    "REQ-PLA-003: %s, %s de una persona del plan de respuesta no guarda un nombre que no es UTF-8 válido",
    async (metodo, _, cuerpo, guardado) => {
      let url = PERSONAL;
      if (metodo === "PATCH") {
        const existente = await mandar("POST", PERSONAL, Buffer.from(alta("PRE-523-B", "Eva")));
        expect(existente.statusCode, existente.body).toBe(201);
        url = `${PERSONAL}/${existente.json().id}`;
      }
      const antes = await todoLoGuardado();
      for (const nombre of NOMBRES_MAL) {
        const respuesta = await mandar(metodo, url, Buffer.from(cuerpo(nombre), "latin1"));
        expect(respuesta.statusCode, respuesta.body).toBe(400);
        expect(respuesta.json().codigo).toBe("cuerpo-no-utf-8");
      }
      expect(await todoLoGuardado()).toEqual(antes);
      // El mismo pedido en UTF-8 se guarda, también con un U+FFFD escrito a propósito.
      const respuesta = await mandar(metodo, url, Buffer.from(cuerpo("Razón \ufffd")));
      expect(respuesta.statusCode, respuesta.body).toBe(guardado);
      const { rows } = await base.pool.query("select nombre from sucesos.personal_del_pre where id = $1", [
        respuesta.json().id,
      ]);
      expect(rows).toEqual([{ nombre: "Razón \ufffd" }]);
    },
  );
});
