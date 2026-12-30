// Leer y cerrar a mano los avisos para quien opera el sistema (ADR 0024 y sus enmiendas; T1-571). Las reglas son de
// `@crm/operacion`; acá están las rutas, que montan registro.ts. Un aviso dice en qué máquina y carpeta puede haber datos
// personales en claro (Ley 25.326, art. 9):
//
// - Las dos rutas exigen el rol `administracion` por nombre: el plugin de identidad responde 403 antes de leer la entrada
//   y la base, y audita cada uso aceptado (ADR 0024, punto 7).
// - Un aviso es de toda la concesión: con el alcance limitado a una línea o a un ramal da 404, como la exportación.
// - La máquina y la ruta salen solo en la respuesta del listado. Ni la auditoría, ni el log, ni un error las llevan (punto
//   8), y tampoco el cursor, que viaja en la dirección.
// - El motivo del cierre es de una lista cerrada, sin texto libre (punto 6).
import { auditar } from "@crm/auditoria";
import type { Kysely } from "@crm/db";
import { type Accion, exigir, usuarioDe } from "@crm/identidad";
import type { Reloj } from "@crm/nucleo";
import {
  ACTOR_DEL_SISTEMA,
  type AvisoDeOperacion,
  cerrarAvisoAMano,
  DIAS_QUE_SE_VE_UN_RESUELTO,
  listarAvisos,
  MOTIVOS_DE_CIERRE_A_MANO,
} from "@crm/operacion";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { esquemaDeProblema } from "./problema.ts";

const AVISOS = "/operacion/avisos";
const RECURSO = "operacion.aviso";
const TAGS = ["Operación del sistema"];

export const AVISOS_POR_PAGINA = 50;
export const MAXIMO_DE_AVISOS_POR_PAGINA = 200;

// ---------------------------------------------------------------------------------------------------------------------
// Paginado. `listarAvisos` trae todos los que se ven y acá se corta la página.

/** El lugar de un aviso en el listado, sin nada de lo que no puede ir en una dirección. */
type Lugar = { resueltoEn: number | null; desde: number; id: string };

const lugarDe = ({ resueltoEn, desde, id }: AvisoDeOperacion): Lugar => ({
  resueltoEn: resueltoEn?.getTime() ?? null,
  desde: desde.getTime(),
  id,
});

/** El orden de `listarAvisos`: los abiertos, del más viejo al más nuevo, y los resueltos, del último al primero. */
function comparar(a: Lugar, b: Lugar): number {
  const porCierre = (b.resueltoEn ?? Number.MAX_SAFE_INTEGER) - (a.resueltoEn ?? Number.MAX_SAFE_INTEGER);
  return porCierre || a.desde - b.desde || (a.id < b.id ? -1 : Number(a.id > b.id));
}

const FORMATO_DEL_CURSOR = "^(abierto|[0-9]{1,15})\\.[0-9]{1,15}\\.avi_[0-9a-f-]{36}$";

const aCursor = ({ resueltoEn, desde, id }: Lugar) => `${resueltoEn ?? "abierto"}.${desde}.${id}`;

/** Con el formato ya validado por el esquema de la ruta. */
function deCursor(cursor: string): Lugar {
  const [resueltoEn, desde, id] = cursor.split(".") as [string, string, string];
  return { resueltoEn: resueltoEn === "abierto" ? null : Number(resueltoEn), desde: Number(desde), id };
}

/**
 * El cursor es un lugar en el orden y no un aviso: si el último de una página se resuelve antes de pedir la siguiente, no
 * se saltea ninguno (ese vuelve a salir, como resuelto).
 */
function paginar(avisos: readonly AvisoDeOperacion[], { despuesDe, limite }: { despuesDe?: string; limite: number }) {
  const anterior = despuesDe === undefined ? null : deCursor(despuesDe);
  const restantes = avisos
    .map((aviso) => ({ aviso, lugar: lugarDe(aviso) }))
    .sort((a, b) => comparar(a.lugar, b.lugar))
    .filter(({ lugar }) => anterior === null || comparar(lugar, anterior) > 0);
  const pagina = restantes.slice(0, limite);
  const ultimo = pagina.at(-1);
  return {
    avisos: pagina.map(({ aviso }) => aviso),
    siguiente: ultimo && restantes.length > limite ? aCursor(ultimo.lugar) : null,
  };
}

/** Como lo ve la pantalla: el que se cerró solo dice que lo cerró el sistema, con el mismo nombre que en la auditoría. */
const aRespuesta = (aviso: AvisoDeOperacion) => ({
  id: aviso.id,
  tipo: aviso.tipo,
  maquina: aviso.maquina,
  disco: aviso.disco,
  ruta: aviso.ruta,
  codigo: aviso.codigo,
  desde: aviso.desde.toISOString(),
  ultimaRevision: aviso.ultimaRevision.toISOString(),
  resueltoEn: aviso.resueltoEn?.toISOString() ?? null,
  resolucion: aviso.resolucion,
  cerradoPor: aviso.resueltoEn ? (aviso.cerradoPor ?? ACTOR_DEL_SISTEMA) : null,
});

// ---------------------------------------------------------------------------------------------------------------------
// Esquemas

const problema = (description: string) => ({ description, ...esquemaDeProblema });
const texto = (description: string) => ({ type: "string", description }) as const;
const instante = (description: string) => ({ type: "string", format: "date-time", description }) as const;

const ERRORES_DE_AUTORIZACION = {
  401: problema("Sin token o token inválido"),
  403: problema("Sin el rol administracion de la concesión"),
} as const;

const aviso = {
  type: "object",
  required: [
    "id",
    "tipo",
    "maquina",
    "disco",
    "ruta",
    "codigo",
    "desde",
    "ultimaRevision",
    "resueltoEn",
    "resolucion",
    "cerradoPor",
  ],
  additionalProperties: false,
  properties: {
    id: { type: "string" },
    tipo: texto("Qué pasó: `resto-de-exportacion-sin-borrar` o `carpeta-de-exportacion-ilegible`"),
    maquina: texto("El nombre que le da el despliegue. Dos máquinas lo pueden tener repetido por error"),
    disco: texto("Id propio del disco: distingue dos máquinas con el mismo nombre"),
    ruta: texto("Dónde está el problema en ese disco"),
    codigo: texto("Código del sistema (`EACCES`), o `SIN_CODIGO`"),
    desde: instante("Cuándo se vio por primera vez"),
    ultimaRevision: instante(
      "Cuándo lo revisó el worker por última vez. En uno abierto, más de una hora antes de `consultadoEn` quiere decir " +
        "que ese worker puede estar apagado",
    ),
    resueltoEn: { type: ["string", "null"], format: "date-time", description: "`null` si sigue abierto" },
    resolucion: {
      type: ["string", "null"],
      enum: ["ya-no-esta", ...MOTIVOS_DE_CIERRE_A_MANO, null],
      description: "`ya-no-esta` si el worker vio que se arregló; si no, el motivo de quien lo cerró a mano",
    },
    cerradoPor: {
      type: ["string", "null"],
      description: `\`${ACTOR_DEL_SISTEMA}\` si se cerró solo; \`usuario:<id>\` si lo cerró una persona`,
    },
  },
} as const;

const paginaDeAvisos = {
  type: "object",
  required: ["avisos", "siguiente", "consultadoEn"],
  additionalProperties: false,
  properties: {
    avisos: { type: "array", items: aviso },
    siguiente: { type: ["string", "null"], description: "`despuesDe` de la página siguiente" },
    consultadoEn: instante("La hora de la API al responder"),
  },
} as const;

type Pagina = { despuesDe?: string; limite: number };
const pagina = {
  type: "object",
  additionalProperties: false,
  properties: {
    despuesDe: { type: "string", pattern: FORMATO_DEL_CURSOR, description: "El `siguiente` de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: MAXIMO_DE_AVISOS_POR_PAGINA, default: AVISOS_POR_PAGINA },
  },
} as const;

const parametroId = {
  type: "object",
  required: ["id"],
  additionalProperties: false,
  properties: { id: { type: "string", maxLength: 60 } },
} as const;

/** Que el motivo esté en la lista lo controla `cerrarAvisoAMano`, que responde 422 y la nombra. */
const cierre = {
  type: "object",
  required: ["motivo"],
  additionalProperties: false,
  properties: {
    motivo: {
      type: "string",
      maxLength: 60,
      description:
        `Uno de la lista: ${MOTIVOS_DE_CIERRE_A_MANO.map((m) => `\`${m}\``).join(" o ")}. No escribas datos de ` +
        "personas: no se acepta otro texto. El motivo y quién cerró los lee quien tiene el rol administracion, quedan en " +
        "la auditoría, que no se corrige, y salen en la exportación final",
    },
  },
} as const;

// ---------------------------------------------------------------------------------------------------------------------

/** Un aviso no es de una línea ni de un ramal: solo lo alcanza quien ve toda la concesión. */
function exigirTodaLaConcesion(request: FastifyRequest, accion: Accion) {
  const usuario = usuarioDe(request);
  exigir(usuario, accion, { tipo: RECURSO, empresa: usuario.empresa });
  return usuario;
}

export type DependenciasDeLosAvisos = {
  /** La base con `crm_app`, que lee los avisos y solo escribe el cierre a mano (ADR 0024, punto 9). */
  db: Kysely<object>;
  reloj: Reloj;
};

export function crearRutasDeAvisosDeOperacion({ db, reloj }: DependenciasDeLosAvisos): FastifyPluginAsync {
  return async function avisosDeOperacion(app) {
    app.get<{ Querystring: Pagina }>(
      AVISOS,
      {
        config: { permiso: { rol: "administracion", accion: "leer", recurso: RECURSO } },
        schema: {
          summary: `Avisos de operación: los abiertos y los resueltos en los últimos ${DIAS_QUE_SE_VE_UN_RESUELTO} días`,
          description:
            "Primero los abiertos, del más viejo al más nuevo; después los resueltos, del último al primero. Cada " +
            "consulta queda auditada, sin la máquina ni la ruta: se pide al entrar, sin repetirla sola cada tanto.",
          tags: TAGS,
          querystring: pagina,
          response: {
            200: paginaDeAvisos,
            ...ERRORES_DE_AUTORIZACION,
            404: problema("El alcance no llega a toda la concesión"),
          },
        },
      },
      async (request, reply) => {
        exigirTodaLaConcesion(request, "leer");
        const ahora = reloj.ahora();
        const { avisos, siguiente } = paginar(await listarAvisos(db, { ahora }), request.query);
        return reply
          .header("cache-control", "no-store")
          .send({ avisos: avisos.map(aRespuesta), siguiente, consultadoEn: ahora.toISOString() });
      },
    );

    app.post<{ Params: { id: string }; Body: { motivo: string } }>(
      `${AVISOS}/:id/cierre`,
      {
        config: { permiso: { rol: "administracion", accion: "escribir", recurso: RECURSO } },
        schema: {
          summary: "Cerrar a mano el aviso de una máquina dada de baja, con su motivo",
          description:
            "Queda quién lo cerró y cuándo, y se audita. Si el problema seguía y el worker vuelve a verlo, abre otro.",
          tags: TAGS,
          params: parametroId,
          body: cierre,
          response: {
            204: { type: "null", description: "Cerrado" },
            400: problema("Sin motivo, o con uno demasiado largo"),
            ...ERRORES_DE_AUTORIZACION,
            404: problema("No existe, o el alcance no llega a toda la concesión"),
            409: problema("Ya está resuelto: no cambia quién lo cerró"),
            422: problema("El motivo no está en la lista (`motivo-invalido`)"),
          },
        },
      },
      async (request, reply) => {
        const { id } = request.params;
        const actor = `usuario:${exigirTodaLaConcesion(request, "escribir").id}`;
        await cerrarAvisoAMano(db, { id, motivo: request.body.motivo, actor, ahora: reloj.ahora() }, auditar<object>);
        return reply.status(204).send();
      },
    );
  };
}
