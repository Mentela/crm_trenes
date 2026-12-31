// Un texto que PostgreSQL no admite (REQ-ACC-001): toda ruta que recibe texto responde 422 con el campo, sin repetir lo
// recibido y sin escribir nada. Se atiende como crm_app; las tablas, la auditoría y el outbox (que crm_app no lee) se
// miran con la dueña. Los recursos están en el estado que cada ruta pide, así que con un texto común la ruta escribiría.
// El control es de la API, no del módulo: acá lo monta el entorno de los tests con la regla de `@crm/nucleo` (T1-521).
import { sql } from "@crm/db";
import { ROLES } from "@crm/db/pruebas";
import type { Usuario } from "@crm/identidad";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criteriosDePrueba, type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { evidencia as evidenciaNueva } from "../fiscalizacion.test-utils.ts";
import { crearPluginDeAcceso } from "./index.ts";

type Metodo = "GET" | "POST";
type Cuerpo = Record<string, unknown>;

/** Una ruta con todos los textos que recibe: `ruta.`, `consulta.` o `cuerpo.` y el camino del campo. */
type Caso = {
  metodo: Metodo;
  ruta: string;
  usuario?: Usuario;
  /** El id del recurso, listo para la acción. */
  id?: () => string;
  cuerpo?: () => Cuerpo;
  textos: string[];
};

const { concesionarioA, concesionarioB, concesionarioConReservados, operadorNorte } = USUARIOS;

const NO_ADMITIDOS = [
  { nombre: "U+0000", caracter: "\u0000", mensaje: "No puede contener el carácter nulo (U+0000)" },
  { nombre: "surrogate alto suelto", caracter: "\ud800", mensaje: "No puede contener un surrogate UTF-16 sin pareja" },
  { nombre: "surrogate bajo suelto", caracter: "\udc00", mensaje: "No puede contener un surrogate UTF-16 sin pareja" },
];

const SECRETO = "Rosa Razón";

let entorno: Entorno;
const ids: Record<string, string> = {};

const id = (clave: string) => () => {
  const valor = ids[clave];
  if (!valor) throw new Error(`Falta sembrar ${clave}`);
  return valor;
};

async function pedir(usuario: Usuario, metodo: Metodo, url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: {
      authorization: `Bearer ${await entorno.token(usuario)}`,
      ...(cuerpo === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(cuerpo === undefined ? {} : { payload: JSON.stringify(cuerpo) }),
  });
}

async function crear(usuario: Usuario, url: string, cuerpo?: Cuerpo): Promise<string> {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect([200, 201], respuesta.body).toContain(respuesta.statusCode);
  return respuesta.json().id;
}

const operadorNuevo = (empresa: string, causa: string | null = null): Cuerpo => ({
  operadorEmpresaId: empresa,
  razonSocial: `Operador ${empresa} SA`,
  linea: "belgrano",
  inscripcion: { numero: "RNOF-1", inscriptoEl: "2026-05-10", constancia: "Disposición 1", venceEl: "2030-05-10" },
  vinculacion: { vinculado: causa !== null, causa, vigenteDesde: "2026-05-10", fundamento: "Declaración jurada" },
});

const convenioNuevo = (): Cuerpo => ({
  solicitudId: ids.solicitudAprobada,
  firmadoPorOperadorEl: "2026-07-05",
  firmadoPorConcesionarioEl: "2026-07-05",
  clausulas: { acceso: "3", seguridadYMantenimiento: "5", peaje: "7", resolucionDeConflictos: "12" },
  modeloVersionId: ids.modeloUtilizable,
});

const versionNueva = (titulo: string): Cuerpo => ({ titulo, referencia: "EX-1", cambios: "Ninguno" });
const presentacion = (dia: string): Cuerpo => ({ presentadaEl: dia, constancia: "Nota 1" });

const UNIDADES = "/acceso/material-rodante";
const unidadNueva = (identificacion: string): Cuerpo => ({
  operadorId: ids.operador,
  identificacion,
  tipo: "vagon",
  taraKg: 20_000,
});
const acreditacionNueva = (codigo: string): Cuerpo => ({
  codigo,
  descripcion: "Plan de emergencias",
  exigibleDesde: "2027-01-01",
});
const TEXTOS_DE_LA_EVIDENCIA = [
  "ruta.id",
  "cuerpo.condicion",
  "cuerpo.venceEl",
  "cuerpo.responsable",
  "cuerpo.archivo.tipo",
  "cuerpo.archivo.contenido",
];

const CRITERIOS = "/acceso/criterios-de-asignacion";
const DOCUMENTOS = { procedimiento: "/acceso/procedimiento/versiones", modelo: "/acceso/convenio-modelo/versiones" };

beforeAll(async () => {
  entorno = await prepararEntorno({ bucket: "crm-pruebas-acceso-textos" });
  entorno.reloj.fijar("2026-06-10T10:00:00-03:00");
  ids.operador = await crear(concesionarioA, "/acceso/operadores", operadorNuevo("cargas-norte"));
  ids.concesionaria = await crear(
    concesionarioA,
    "/acceso/operadores",
    operadorNuevo("concesionaria", "concesionario"),
  );
  for (const clave of ["solicitudRecibida", "solicitudAprobada", "solicitudConConvenio"]) {
    ids[clave] = await crear(operadorNorte, "/acceso/solicitudes", { linea: "belgrano", descripcion: "Granos" });
    if (clave !== "solicitudRecibida") await crear(concesionarioA, `/acceso/solicitudes/${ids[clave]}/aprobacion`);
  }
  // Un modelo utilizable por silencio, un convenio firmado con él y otro modelo aprobado después: admite la adenda.
  ids.modeloUtilizable = await crear(concesionarioA, DOCUMENTOS.modelo, versionNueva("Modelo 1"));
  await crear(concesionarioA, `${DOCUMENTOS.modelo}/${ids.modeloUtilizable}/presentacion`, presentacion("2026-06-10"));
  entorno.reloj.fijar("2026-07-10T10:00:00-03:00");
  ids.convenio = await crear(concesionarioA, "/acceso/convenios", {
    ...convenioNuevo(),
    solicitudId: ids.solicitudConConvenio,
  });
  ids.modeloAprobado = await crear(concesionarioA, DOCUMENTOS.modelo, versionNueva("Modelo 2"));
  await crear(concesionarioA, `${DOCUMENTOS.modelo}/${ids.modeloAprobado}/presentacion`, presentacion("2026-07-10"));
  await crear(concesionarioB, `${DOCUMENTOS.modelo}/${ids.modeloAprobado}/aprobacion`, {
    aprobadaEl: "2026-07-10",
    acto: "Resolución 2",
  });
  for (const [documento, ruta] of Object.entries(DOCUMENTOS)) {
    // El borrador corrige la fecha de la presentada: por eso lleva el mismo texto (técnico 5.4.2.3).
    ids[`${documento}Presentada`] = await crear(concesionarioA, ruta, versionNueva("Presentada"));
    await crear(concesionarioA, `${ruta}/${ids[`${documento}Presentada`]}/presentacion`, presentacion("2026-07-10"));
    ids[`${documento}Borrador`] = await crear(concesionarioA, ruta, versionNueva("Presentada"));
  }
  ids.criterios = await crear(concesionarioA, CRITERIOS, criteriosDePrueba());
  ids.unidad = await crear(concesionarioA, UNIDADES, unidadNueva("V-1"));
  ids.acreditacion = await crear(concesionarioA, "/acceso/acreditaciones", acreditacionNueva("plan-1"));
  for (const clave of ["evidenciaPresentada", "evidenciaAceptada"]) {
    ids[clave] = await crear(
      concesionarioA,
      `/acceso/operadores/${ids.operador}/evidencias`,
      evidenciaNueva("inscripcion-rnof"),
    );
  }
  await crear(concesionarioA, `/acceso/evidencias/${ids.evidenciaAceptada}/resolucion`, { resultado: "aceptada" });
});

afterAll(() => entorno?.cerrar());

const lectura = (ruta: string, clave: string): Caso => ({
  metodo: "GET",
  ruta: `${ruta}/:id`,
  id: id(clave),
  textos: ["ruta.id"],
});

const POR_RECURSO: Record<string, Caso[]> = {
  operador: [
    { metodo: "GET", ruta: "/acceso/operadores", textos: ["consulta.linea", "consulta.despuesDe"] },
    {
      metodo: "POST",
      ruta: "/acceso/operadores",
      cuerpo: () => operadorNuevo("cargas-sur"),
      textos: [
        "cuerpo.operadorEmpresaId",
        "cuerpo.razonSocial",
        "cuerpo.linea",
        "cuerpo.inscripcion.numero",
        "cuerpo.inscripcion.inscriptoEl",
        "cuerpo.inscripcion.constancia",
        "cuerpo.inscripcion.venceEl",
        "cuerpo.vinculacion.causa",
        "cuerpo.vinculacion.vigenteDesde",
        "cuerpo.vinculacion.fundamento",
      ],
    },
    lectura("/acceso/operadores", "operador"),
    {
      metodo: "POST",
      ruta: "/acceso/operadores/:id/confirmacion",
      usuario: concesionarioB,
      id: id("concesionaria"),
      textos: ["ruta.id"],
    },
    {
      metodo: "POST",
      ruta: "/acceso/operadores/:id/vinculacion",
      id: id("operador"),
      cuerpo: () => ({ vinculado: true, causa: "controlada", vigenteDesde: "2026-07-01", fundamento: "Acta 3" }),
      textos: ["ruta.id", "cuerpo.causa", "cuerpo.vigenteDesde", "cuerpo.fundamento"],
    },
  ],
  solicitud: [
    {
      metodo: "GET",
      ruta: "/acceso/solicitudes",
      textos: ["consulta.linea", "consulta.estado", "consulta.despuesDe"],
    },
    {
      metodo: "POST",
      ruta: "/acceso/solicitudes",
      usuario: operadorNorte,
      cuerpo: () => ({ linea: "belgrano", descripcion: "Granos" }),
      textos: ["cuerpo.linea", "cuerpo.descripcion"],
    },
    lectura("/acceso/solicitudes", "solicitudRecibida"),
    {
      metodo: "POST",
      ruta: "/acceso/solicitudes/:id/aprobacion",
      id: id("solicitudRecibida"),
      textos: ["ruta.id"],
    },
    {
      metodo: "POST",
      ruta: "/acceso/solicitudes/:id/rechazo",
      id: id("solicitudRecibida"),
      cuerpo: () => ({ fundamento: "Sin capacidad" }),
      textos: ["ruta.id", "cuerpo.fundamento"],
    },
  ],
  convenio: [
    { metodo: "GET", ruta: "/acceso/convenios", textos: ["consulta.linea", "consulta.despuesDe"] },
    {
      metodo: "POST",
      ruta: "/acceso/convenios",
      cuerpo: convenioNuevo,
      textos: [
        "cuerpo.solicitudId",
        "cuerpo.firmadoPorOperadorEl",
        "cuerpo.firmadoPorConcesionarioEl",
        "cuerpo.clausulas.acceso",
        "cuerpo.clausulas.seguridadYMantenimiento",
        "cuerpo.clausulas.peaje",
        "cuerpo.clausulas.resolucionDeConflictos",
        "cuerpo.modeloVersionId",
      ],
    },
    lectura("/acceso/convenios", "convenio"),
    {
      metodo: "POST",
      ruta: "/acceso/convenios/:id/adendas",
      id: id("convenio"),
      cuerpo: () => ({ modeloVersionId: ids.modeloAprobado, firmadaEl: "2026-07-10", referencia: "Adenda 1" }),
      textos: ["ruta.id", "cuerpo.modeloVersionId", "cuerpo.firmadaEl", "cuerpo.referencia"],
    },
  ],
  criterios: [
    { metodo: "GET", ruta: CRITERIOS, textos: ["consulta.estado", "consulta.despuesDe"] },
    {
      metodo: "POST",
      ruta: CRITERIOS,
      cuerpo: criteriosDePrueba,
      textos: [
        "cuerpo.factores.seguridadOperacional.medicion",
        "cuerpo.factores.eficiencia.medicion",
        "cuerpo.factores.continuidad.medicion",
        "cuerpo.factores.minimoConflicto.medicion",
        "cuerpo.factores.usoEfectivoHistorico.medicion",
        "cuerpo.cambios",
      ],
    },
    lectura(CRITERIOS, "criterios"),
    { metodo: "POST", ruta: `${CRITERIOS}/:id/publicacion`, id: id("criterios"), textos: ["ruta.id"] },
  ],
  "aptitud y evidencias": [
    { metodo: "GET", ruta: "/acceso/operadores/:id/aptitud", id: id("operador"), textos: ["ruta.id"] },
    {
      metodo: "POST",
      ruta: "/acceso/operadores/:id/evidencias",
      id: id("operador"),
      cuerpo: () => evidenciaNueva("inscripcion-rnof"),
      textos: TEXTOS_DE_LA_EVIDENCIA,
    },
    {
      metodo: "GET",
      ruta: "/acceso/evidencias",
      textos: ["consulta.operadorId", "consulta.unidadId", "consulta.estado", "consulta.despuesDe"],
    },
    lectura("/acceso/evidencias", "evidenciaPresentada"),
    { metodo: "GET", ruta: "/acceso/evidencias/:id/archivo", id: id("evidenciaPresentada"), textos: ["ruta.id"] },
    {
      metodo: "POST",
      ruta: "/acceso/evidencias/:id/archivo/lecturas",
      id: id("evidenciaPresentada"),
      usuario: concesionarioConReservados,
      cuerpo: () => ({ motivo: "Verificarla antes de aceptarla" }),
      textos: ["ruta.id", "cuerpo.motivo"],
    },
    {
      metodo: "POST",
      ruta: "/acceso/evidencias/:id/resolucion",
      id: id("evidenciaPresentada"),
      cuerpo: () => ({ resultado: "rechazada", motivo: "Ilegible" }),
      textos: ["ruta.id", "cuerpo.resultado", "cuerpo.motivo"],
    },
    {
      metodo: "POST",
      ruta: "/acceso/evidencias/:id/revocacion",
      id: id("evidenciaAceptada"),
      cuerpo: () => ({ motivo: "Se dio de baja" }),
      textos: ["ruta.id", "cuerpo.motivo"],
    },
    {
      metodo: "POST",
      ruta: "/acceso/acreditaciones",
      cuerpo: () => acreditacionNueva("plan-2"),
      textos: ["cuerpo.codigo", "cuerpo.descripcion", "cuerpo.exigibleDesde"],
    },
    {
      metodo: "POST",
      ruta: "/acceso/acreditaciones/:id/retiro",
      id: id("acreditacion"),
      cuerpo: () => ({ motivo: "Ya no hace falta" }),
      textos: ["ruta.id", "cuerpo.motivo"],
    },
  ],
  "material rodante": [
    { metodo: "GET", ruta: UNIDADES, textos: ["consulta.operadorId", "consulta.tipo", "consulta.despuesDe"] },
    {
      metodo: "POST",
      ruta: UNIDADES,
      cuerpo: () => unidadNueva("V-2"),
      textos: ["cuerpo.operadorId", "cuerpo.identificacion", "cuerpo.tipo"],
    },
    lectura(UNIDADES, "unidad"),
    {
      metodo: "GET",
      ruta: "/acceso/operadores/:id/formacion",
      id: id("operador"),
      textos: ["ruta.id", "consulta.unidades"],
    },
    {
      metodo: "POST",
      ruta: `${UNIDADES}/:id/evidencias`,
      id: id("unidad"),
      cuerpo: () => evidenciaNueva("habilitacion"),
      textos: TEXTOS_DE_LA_EVIDENCIA,
    },
    {
      metodo: "POST",
      ruta: `${UNIDADES}/:id/correccion`,
      id: id("unidad"),
      cuerpo: () => ({ tipo: "coche", taraKg: 30_000 }),
      textos: ["ruta.id", "cuerpo.tipo"],
    },
    {
      metodo: "POST",
      ruta: `${UNIDADES}/:id/mediciones`,
      id: id("unidad"),
      cuerpo: () => ({ diametroMm: 850, medidaEl: "2026-07-10" }),
      textos: ["ruta.id", "cuerpo.medidaEl"],
    },
    {
      metodo: "POST",
      ruta: "/acceso/diametros-minimos",
      cuerpo: () => ({ tipo: "vagon", minimoMm: 800, fundamento: "Norma", rigeDesde: "2026-07-10" }),
      textos: ["cuerpo.tipo", "cuerpo.fundamento", "cuerpo.rigeDesde"],
    },
  ],
  ...Object.fromEntries(
    Object.entries(DOCUMENTOS).map(([documento, ruta]): [string, Caso[]] => [
      documento,
      [
        { metodo: "GET", ruta, textos: ["consulta.estado", "consulta.despuesDe"] },
        {
          metodo: "POST",
          ruta,
          cuerpo: () => versionNueva("Versión 9"),
          textos: ["cuerpo.titulo", "cuerpo.referencia", "cuerpo.cambios"],
        },
        lectura(ruta, `${documento}Borrador`),
        {
          metodo: "POST",
          ruta: `${ruta}/:id/presentacion`,
          id: id(`${documento}Borrador`),
          cuerpo: () => ({ ...presentacion("2026-07-10"), correccion: "Fecha mal cargada" }),
          textos: ["ruta.id", "cuerpo.presentadaEl", "cuerpo.constancia", "cuerpo.correccion"],
        },
        {
          metodo: "POST",
          ruta: `${ruta}/:id/aprobacion`,
          usuario: concesionarioB,
          id: id(`${documento}Presentada`),
          cuerpo: () => ({ aprobadaEl: "2026-07-10", acto: "Resolución 3" }),
          textos: ["ruta.id", "cuerpo.aprobadaEl", "cuerpo.acto"],
        },
        {
          metodo: "POST",
          ruta: `${ruta}/:id/respuesta`,
          usuario: concesionarioB,
          id: id(`${documento}Presentada`),
          cuerpo: () => ({ resultado: "observada", respondidaEl: "2026-07-10", constancia: "Nota 9" }),
          textos: ["ruta.id", "cuerpo.resultado", "cuerpo.respondidaEl", "cuerpo.constancia"],
        },
      ],
    ]),
  ),
};

const CASOS = Object.values(POR_RECURSO).flat();

function conTexto(cuerpo: Cuerpo, [paso = "", ...resto]: string[], texto: unknown): Cuerpo {
  return { ...cuerpo, [paso]: resto.length > 0 ? conTexto(cuerpo[paso] as Cuerpo, resto, texto) : texto };
}

/** Pide la ruta con `texto` en ese campo y todo lo demás bien. */
function pedirCon(caso: Caso, donde: string, texto: unknown) {
  const [parte = "", ...camino] = donde.split(".");
  const enLaUrl = encodeURIComponent(String(texto).toWellFormed());
  const url =
    caso.ruta.replace(":id", parte === "ruta" ? enLaUrl : (caso.id?.() ?? "")) +
    (parte === "consulta" ? `?${camino[0]}=${enLaUrl}` : "");
  const cuerpo = caso.cuerpo?.();
  return pedir(
    caso.usuario ?? concesionarioA,
    caso.metodo,
    url,
    cuerpo && parte === "cuerpo" ? conTexto(cuerpo, camino, texto) : cuerpo,
  );
}

/** Todas las filas de todas las tablas del módulo, la auditoría y el outbox, con su versión de fila. */
async function todoLoGuardado() {
  const { rows: tablas } = await sql<{ esquema: string; tabla: string }>`
    select schemaname as esquema, tablename as tabla from pg_tables
     where schemaname = 'acceso' or (schemaname, tablename) in (('auditoria', 'registro'), ('eventos', 'outbox'))
     order by 1, 2`.execute(entorno.dbDuena);
  expect(tablas.length).toBeGreaterThanOrEqual(9);
  const guardado: Record<string, unknown> = {};
  for (const { esquema, tabla } of tablas) {
    const { rows } = await sql`
      select xmin::text, xmax::text, t::text as fila from ${sql.table(`${esquema}.${tabla}`)} t order by 3`.execute(
      entorno.dbDuena,
    );
    guardado[`${esquema}.${tabla}`] = rows;
  }
  return guardado;
}

/** Los textos que declara un esquema de entrada, también en objetos anidados. */
function textosDe(esquema: unknown, camino: string): string[] {
  const { type, properties } = (esquema ?? {}) as { type?: string | string[]; properties?: object };
  if ([type].flat().includes("string")) return [camino];
  return Object.entries(properties ?? {}).flatMap(([clave, dentro]) => textosDe(dentro, `${camino}.${clave}`));
}

describe("textos que la base no admite", () => {
  it("REQ-ACC-001: la lista de rutas y campos de estos tests es la de los esquemas del módulo, y atienden como crm_app", async () => {
    const app = Fastify();
    const delPlugin: Record<string, string[]> = {};
    app.addHook("onRoute", (ruta) => {
      const { params, querystring, body } = ruta.schema ?? {};
      const textos = [...textosDe(params, "ruta"), ...textosDe(querystring, "consulta"), ...textosDe(body, "cuerpo")];
      if (ruta.method !== "HEAD" && textos.length > 0) delPlugin[`${ruta.method} ${ruta.url}`] = textos.sort();
    });
    await app.register(crearPluginDeAcceso(entorno.dependencias));
    await app.ready();
    await app.close();
    expect(Object.fromEntries(CASOS.map((c) => [`${c.metodo} ${c.ruta}`, [...c.textos].sort()]))).toEqual(delPlugin);

    const { rows } = await sql<{ usuario: string }>`select current_user as usuario`.execute(entorno.dependencias.db);
    expect(rows[0]?.usuario).toBe(ROLES.app);
  });

  for (const [recurso, casos] of Object.entries(POR_RECURSO)) {
    describe(recurso, () => {
      for (const caso of casos) {
        it(`REQ-ACC-001: ${caso.metodo} ${caso.ruta} con un texto que la base no admite responde 422 con el campo, sin repetirlo ni guardar nada`, async () => {
          const antes = await todoLoGuardado();
          const obtenido: Record<string, unknown> = {};
          const esperado: Record<string, unknown> = {};
          for (const donde of caso.textos) {
            const [parte, ...camino] = donde.split(".");
            for (const { nombre, caracter, mensaje } of NO_ADMITIDOS) {
              // En la URL un surrogate suelto no se puede escribir: su UTF-8 no es válido (ver el test de abajo).
              if (parte !== "cuerpo" && caracter !== "\u0000") continue;
              const respuesta = await pedirCon(caso, donde, `${SECRETO}${caracter}`);
              const problema = respuesta.json();
              obtenido[`${donde}, ${nombre}`] = {
                status: respuesta.statusCode,
                tipo: respuesta.headers["content-type"],
                codigo: problema.codigo,
                errores: problema.errores,
                // `instance` es la dirección pedida, que en la ruta lleva el id tal como llegó: la pone la API.
                repite: JSON.stringify({ ...problema, instance: "" }).includes(SECRETO),
              };
              esperado[`${donde}, ${nombre}`] = {
                status: 422,
                tipo: "application/problem+json; charset=utf-8",
                codigo: "texto-no-admitido",
                errores: [{ campo: camino.join("."), mensaje }],
                repite: false,
              };
            }
          }
          expect(obtenido).toEqual(esperado);
          expect(await todoLoGuardado()).toEqual(antes);
        });
      }
    });
  }

  const operadorCon = (cambios: Cuerpo) => ({ ...operadorNuevo("cargas-sur"), ...cambios });

  it("REQ-ACC-001: los campos con textos que la base no admite salen todos juntos, los de la dirección y los anidados del cuerpo", async () => {
    const respuesta = await pedir(concesionarioA, "POST", "/acceso/operadores/a%00b/vinculacion", {
      vinculado: true,
      causa: "controlada",
      vigenteDesde: "2026-07-01\u0000",
      fundamento: "Acta\ud800",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(422);
    expect(respuesta.json().errores.map((e: { campo: string }) => e.campo)).toEqual([
      "id",
      "vigenteDesde",
      "fundamento",
    ]);

    const anidado = await pedir(concesionarioA, "POST", "/acceso/operadores", {
      ...operadorNuevo("cargas-sur"),
      operadorEmpresaId: "cargas\u0000",
      inscripcion: { numero: "1\u0000", inscriptoEl: "2026-05-10", constancia: "2\u0000" },
    });
    expect(anidado.statusCode, anidado.body).toBe(422);
    expect(anidado.json().errores.map((e: { campo: string }) => e.campo)).toEqual([
      "operadorEmpresaId",
      "inscripcion.numero",
      "inscripcion.constancia",
    ]);
  });

  it("REQ-ACC-001: el texto dentro de una lista de un elemento, que la API toma como el texto, también responde 422", async () => {
    const antes = await todoLoGuardado();
    for (const [cuerpo, campo] of [
      [operadorCon({ razonSocial: ["Norte\u0000"] }), "razonSocial"],
      [
        operadorCon({ vinculacion: [{ vinculado: false, vigenteDesde: "2026-05-10", fundamento: "a\u0000" }] }),
        "vinculacion.fundamento",
      ],
    ] as const) {
      const respuesta = await pedir(concesionarioA, "POST", "/acceso/operadores", cuerpo);
      expect(respuesta.statusCode, respuesta.body).toBe(422);
      expect(respuesta.json().errores).toMatchObject([{ campo }]);
    }
    expect(await todoLoGuardado()).toEqual(antes);
  });

  it("REQ-ACC-001: en la dirección, un surrogate suelto no es UTF-8 válido: nunca responde 500 ni escribe", async () => {
    const antes = await todoLoGuardado();
    const enLaRuta = await pedir(concesionarioB, "POST", "/acceso/operadores/a%ED%A0%80/confirmacion");
    expect(enLaRuta.statusCode, enLaRuta.body).toBe(400);
    const enLaConsulta = await pedir(concesionarioA, "GET", "/acceso/operadores?despuesDe=a%ED%A0%80");
    expect(enLaConsulta.statusCode, enLaConsulta.body).toBe(200);
    expect(await todoLoGuardado()).toEqual(antes);
  });

  it("REQ-ACC-001: una consulta repetida, un anidamiento muy hondo o una clave que nadie declaró no dan 500 ni repiten lo recibido", async () => {
    const antes = await todoLoGuardado();
    const repetida = await pedir(concesionarioA, "GET", "/acceso/operadores?despuesDe=a%00&despuesDe=b");
    expect(repetida.statusCode, repetida.body).toBe(400);

    // El cuerpo va armado a mano: `JSON.stringify` no llega a esta profundidad.
    const hondo = await entorno.app.inject({
      method: "POST",
      url: "/acceso/solicitudes",
      headers: {
        authorization: `Bearer ${await entorno.token(operadorNorte)}`,
        "content-type": "application/json",
      },
      payload: `{"linea":"belgrano","descripcion":${"[".repeat(200_000)}${"]".repeat(200_000)}}`,
    });
    expect(hondo.statusCode, hondo.body).toBe(400);
    expect(await todoLoGuardado()).toEqual(antes);

    // Fastify descarta la clave sin declarar: la solicitud se registra sin ella.
    const deMas = await pedir(operadorNorte, "POST", "/acceso/solicitudes", {
      linea: "belgrano",
      descripcion: "Granos",
      [`${SECRETO}\u0000`]: "a\u0000",
    });
    expect(deMas.statusCode, deMas.body).toBe(201);
    expect(deMas.body).not.toContain(SECRETO);
  });

  it("REQ-ACC-001: un cuerpo que es solo un texto no nombra un campo vacío: responde 400 por la forma, sin repetirlo ni guardar nada", async () => {
    const antes = await todoLoGuardado();
    for (const texto of [`${SECRETO}\u0000`, `${SECRETO}\ud800`]) {
      const respuesta = await pedir(operadorNorte, "POST", "/acceso/solicitudes", texto);
      expect(respuesta.statusCode, respuesta.body).toBe(400);
      expect(respuesta.body).not.toContain(SECRETO);
    }
    expect(await todoLoGuardado()).toEqual(antes);
  });

  it("REQ-ACC-001: el permiso se mira antes que el texto, y un texto con acentos, saltos de línea y emojis se guarda igual", async () => {
    const mal = { linea: "belgrano", descripcion: "a\u0000" };
    expect((await pedir(USUARIOS.cnrt, "POST", "/acceso/solicitudes", mal)).statusCode).toBe(403);
    const sinToken = await entorno.app.inject({ method: "POST", url: "/acceso/solicitudes", payload: mal });
    expect(sinToken.statusCode).toBe(401);

    const descripcion = "Ñandú, 2 trenes\n\tpor día 🚂 \u0001\ufffd";
    const guardada = await pedir(operadorNorte, "POST", "/acceso/solicitudes", { linea: "belgrano", descripcion });
    expect(guardada.statusCode, guardada.body).toBe(201);
    expect(guardada.json().descripcion).toBe(descripcion);
  });

  // Va último porque escribe: muestra que en esas rutas lo que frena es el texto, y no otra regla sobre la corrección.
  it("REQ-ACC-001: con un texto común, las presentaciones que corrigen una fecha de estos tests sí se guardan", async () => {
    const presentaciones = CASOS.filter((c) => c.ruta.endsWith("/presentacion"));
    expect(presentaciones).toHaveLength(2);
    for (const caso of presentaciones) {
      const respuesta = await pedirCon(caso, "cuerpo.correccion", "Fecha mal cargada");
      expect(respuesta.statusCode, respuesta.body).toBe(200);
    }
  });
});
