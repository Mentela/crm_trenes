// Avisos del reloj de la comunicación del sistema de tráfico (REQ-TRA-002), para cada línea sin una comunicación vigente
// a la AC (dominio/reloj.ts): 30 y 7 días antes del día 120 de la transición y antes de la TdP y, vencido cada hito, una
// vez por día hábil mientras siga así. Lo corre la tarea programada del worker (`src/worker.ts`) una vez por día; es
// idempotente: cada aviso se guarda una sola vez (índices únicos por línea) y solo entonces se audita y se publica
// `trafico.comunicacion-del-sistema-pendiente`. Si cambian las fechas de la transición, el hito nuevo vuelve a avisar.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { filtroDeAlcance, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, esIdDe, nuevoId, relojDelSistema } from "@crm/nucleo";
import { type Calendario, calendarioAdministrativo, fechaCivilAR } from "@crm/plazos";
import { type DatosComunicacionPendiente, EVENTOS_DE_TRAFICO } from "../contratos.ts";
import type { TablasDeTrafico } from "../db/esquema.ts";
import type { DecisionDeSistema, FaltaDelAviso } from "../dominio/catalogos.ts";
import { type Comunicado, comunicacionVigente } from "../dominio/decision.ts";
import {
  type AvisoDebido,
  type AvisoVencido,
  avisosDebidos,
  avisosDeLoVencido,
  diasEntre,
  type Hito,
  type Transicion,
} from "../dominio/reloj.ts";
import {
  alcanceDeLectura,
  condicionDeLinea,
  type Db,
  type DependenciasDeTrafico,
  exigirConcesionario,
  limiteDeListado,
} from "./comun.ts";

/** Quien emite los avisos: el worker, no una persona. */
export const ACTOR_DE_AVISOS = "sistema:trafico.avisos-de-comunicacion";

/** La concesión que vigila el reloj: sus fechas mandan, y cada una de sus líneas avisa aunque no haya cargado nada. */
export type ConcesionVigilada = Transicion & {
  /** Empresa de la concesionaria en la identidad. */
  empresa: string;
  lineas: readonly string[];
};

export type LogDeAvisos = { warn(objeto: object, mensaje?: string): void };

export type OpcionesDeAvisos = {
  /** Sin la concesión solo se vigilan las líneas con la transición cargada, con las fechas de ese registro. */
  concesion?: ConcesionVigilada;
  /** Días hábiles en los que se avisa lo vencido; por omisión, los administrativos (`@crm/plazos`). */
  calendario?: Calendario;
  log?: LogDeAvisos;
};

/** La decisión de cada línea con lo que se le comunicó a la AC, en el orden en que se presentó. */
function decisionesConComunicados(db: Db) {
  return db
    .selectFrom("trafico.decisiones_de_sistema as d")
    .select([
      "d.id",
      "d.empresa_id",
      "d.linea",
      "d.decision",
      "d.sistema",
      sql<string>`d.firma_del_contrato::text`.as("firma_del_contrato"),
      sql<string>`d.toma_de_posesion::text`.as("toma_de_posesion"),
      sql<Comunicado[]>`coalesce((
        select json_agg(json_build_object('decision', c.decision, 'sistema', c.sistema)
                        order by c.comunicada_el, c.registrada_en, c.id)
          from trafico.comunicaciones_de_sistema c where c.decision_id = d.id), '[]'::json)`.as("comunicados"),
    ])
    .orderBy("d.id");
}

type DecisionConComunicados = Awaited<ReturnType<ReturnType<typeof decisionesConComunicados>["execute"]>>[number];

type LineaVigilada = {
  empresaId: string;
  linea: string;
  transicion: Transicion;
  decision:
    | (Pick<DecisionConComunicados, "id" | "sistema" | "comunicados"> & { decision: DecisionDeSistema | null })
    | null;
};

/**
 * Las líneas que se vigilan: todas las de la concesión, con sus fechas (la decisión puede faltar o traer otras: se usan
 * las de la concesión y la diferencia queda en el log), y las decisiones que no son de la concesión, con las suyas.
 */
function lineasVigiladas(
  decisiones: readonly DecisionConComunicados[],
  { concesion, log }: OpcionesDeAvisos,
): LineaVigilada[] {
  const delRegistro = (d: DecisionConComunicados): Transicion => ({
    firmaDelContrato: d.firma_del_contrato,
    tomaDePosesion: d.toma_de_posesion,
  });
  const esDeLaConcesion = (d: DecisionConComunicados) =>
    concesion !== undefined && d.empresa_id === concesion.empresa && concesion.lineas.includes(d.linea);

  const deLaConcesion = (concesion?.lineas ?? []).map((linea): LineaVigilada => {
    const { empresa, firmaDelContrato, tomaDePosesion } = concesion as ConcesionVigilada;
    const decision = decisiones.find((d) => esDeLaConcesion(d) && d.linea === linea) ?? null;
    if (
      decision &&
      (decision.firma_del_contrato !== firmaDelContrato || decision.toma_de_posesion !== tomaDePosesion)
    ) {
      log?.warn(
        {
          decisionId: decision.id,
          empresaId: empresa,
          linea,
          deLaDecision: delRegistro(decision),
          deLaConcesion: { firmaDelContrato, tomaDePosesion },
        },
        "las fechas de la decisión del sistema de tráfico no son las de la concesión: los avisos usan las de la concesión",
      );
    }
    return { empresaId: empresa, linea, transicion: { firmaDelContrato, tomaDePosesion }, decision };
  });
  const lasDemas = decisiones
    .filter((d) => !esDeLaConcesion(d))
    .map(
      (d): LineaVigilada => ({
        empresaId: d.empresa_id,
        linea: d.linea,
        transicion: delRegistro(d),
        decision: d,
      }),
    );
  return [...deLaConcesion, ...lasDemas];
}

/** Guarda, audita y publica un aviso en una transacción; `null` si ya se había emitido. */
function emitirAviso(
  db: Db,
  { empresaId, linea, decision }: LineaVigilada,
  aviso: AvisoDebido | AvisoVencido,
  hoy: string,
): Promise<DatosComunicacionPendiente | null> {
  const decisionId = decision?.id ?? null;
  const falta: FaltaDelAviso = decision?.decision ? "comunicacion" : "decision";
  return enTransaccion(db, async (trx) => {
    if (aviso.umbralDias !== null) {
      // Un aviso de antes de la migración 0003 no está en el índice único por línea: no se repite.
      const yaEmitido = await trx
        .selectFrom("trafico.avisos_de_comunicacion")
        .select("id")
        .where("empresa_id", "=", empresaId)
        .where("linea", "=", linea)
        .where("hito", "=", aviso.hito)
        .where("umbral_dias", "=", aviso.umbralDias)
        .where("vence_el", "=", aviso.venceEl)
        .where("falta", "is", null)
        .executeTakeFirst();
      if (yaEmitido) return null;
    }
    const insertado = await trx
      .insertInto("trafico.avisos_de_comunicacion")
      .values({
        id: nuevoId("avt"),
        empresa_id: empresaId,
        linea,
        decision_id: decisionId,
        hito: aviso.hito,
        umbral_dias: aviso.umbralDias,
        vence_el: aviso.venceEl,
        falta,
        avisado_el: aviso.umbralDias === null ? hoy : null,
      })
      // Los índices únicos por línea (migración 0003): con dos corridas a la vez, la segunda espera y no inserta.
      .onConflict((c) => c.doNothing())
      .returning("id")
      .executeTakeFirst();
    if (!insertado) return null;
    const datos: DatosComunicacionPendiente = { avisoId: insertado.id, decisionId, empresaId, linea, falta, ...aviso };
    await auditar<TablasDeTrafico>(trx, {
      actor: ACTOR_DE_AVISOS,
      accion: "crear",
      recurso: `trafico.aviso-de-comunicacion/${insertado.id}`,
      despues: datos,
    });
    await publicar(trx, { ...EVENTOS_DE_TRAFICO.comunicacionDelSistemaPendiente, datos });
    return datos;
  });
}

/**
 * Emite los avisos que correspondan en `ahora` y todavía no se emitieron, de todas las empresas (lo corre el sistema,
 * no un usuario); devuelve los que emitió.
 */
export async function avisarComunicacionesPendientes(
  db: Db,
  ahora: Date,
  opciones: OpcionesDeAvisos = {},
): Promise<DatosComunicacionPendiente[]> {
  const calendario = opciones.calendario ?? calendarioAdministrativo();
  const hoy = fechaCivilAR(ahora);
  const emitidos: DatosComunicacionPendiente[] = [];
  for (const vigilada of lineasVigiladas(await decisionesConComunicados(db).execute(), opciones)) {
    const { decision, transicion } = vigilada;
    // Vigente es lo último que se le comunicó a la AC: los comunicados llegan en el orden en que se presentaron.
    if (decision && comunicacionVigente(decision, decision.comunicados)) continue;
    for (const aviso of [...avisosDebidos(transicion, ahora), ...avisosDeLoVencido(transicion, ahora, calendario)]) {
      const datos = await emitirAviso(db, vigilada, aviso, hoy);
      if (datos) emitidos.push(datos);
    }
  }
  return emitidos;
}

export type AvisoDeComunicacion = {
  id: string;
  empresaId: string;
  linea: string;
  decisionId: string | null;
  /** Qué faltaba al emitir el aviso; `null` en los emitidos antes de que se guardara. */
  falta: FaltaDelAviso | null;
  hito: Hito;
  umbralDias: number | null;
  /** El aviso se emitió con el hito ya vencido. */
  vencido: boolean;
  venceEl: string;
  /** Días civiles que faltan hoy para el vencimiento; negativo si ya pasó. */
  restanteDias: number;
  emitidoEn: string;
  /** La línea hoy tiene la comunicación vigente (contrato 5.2.2 inc. 2). */
  resuelto: boolean;
};

export type FiltroDeAvisos = { linea?: string; despuesDe?: string; limite?: number };

type CursorDeAvisos = { resuelto: boolean; emitidoEn: string; id: string };

/**
 * Cursor opaco: los valores del último de la página y no solo su id, porque el orden depende de si la línea sigue sin
 * comunicar. Si una línea comunica entre dos páginas, no se saltea ninguno. Si una vuelve a quedar sin comunicación
 * vigente, sus avisos más nuevos que el cursor se ven al volver a pedir la primera página.
 */
const cursorDe = ({ resuelto, emitidoEn, id }: CursorDeAvisos) =>
  Buffer.from(`${resuelto ? 1 : 0}|${emitidoEn}|${id}`).toString("base64url");

/** El `emitido_en` del cursor, con microsegundos: un `Date` los perdería y repetiría o saltearía avisos. */
const INSTANTE_DEL_CURSOR = /^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

function leerCursor(cursor: string): CursorDeAvisos {
  const [grupo, emitidoEn = "", id = ""] = Buffer.from(cursor, "base64url").toString("utf8").split("|");
  const leido = { resuelto: grupo === "1", emitidoEn, id };
  const instante = Date.parse(emitidoEn);
  const valido =
    INSTANTE_DEL_CURSOR.test(emitidoEn) &&
    !Number.isNaN(instante) &&
    // `Date.parse` acepta el 30 de febrero; la base, no.
    new Date(instante).toISOString().slice(0, 19) === emitidoEn.slice(0, 19) &&
    esIdDe("avt", id) &&
    cursorDe(leido) === cursor;
  if (!valido) {
    throw new ErrorDeDominio({
      codigo: "cursor-invalido",
      titulo: "Cursor inválido",
      estado: 400,
      errores: [{ campo: "despuesDe", mensaje: "Usá el `siguiente` de la página anterior" }],
    });
  }
  return leido;
}

const SOLO_EL_CONCESIONARIO = "Los avisos de la comunicación del sistema de tráfico los lee el concesionario";

/**
 * Los avisos de la empresa del usuario, solo para su concesionario (contrato 5.2.1 inc. 7 y 7.2.10.2) y dentro de su
 * alcance de líneas. Primero los de las líneas que hoy siguen sin comunicación vigente y, en cada grupo, los últimos
 * emitidos.
 */
export async function listarAvisos(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  filtro: FiltroDeAvisos = {},
): Promise<{ avisos: AvisoDeComunicacion[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  exigirConcesionario(usuario, usuario.empresa, SOLO_EL_CONCESIONARIO);
  const limite = limiteDeListado(filtro.limite);
  const cursor = filtro.despuesDe === undefined ? null : leerCursor(filtro.despuesDe);

  // Una decisión por línea: a lo sumo tres por empresa.
  const decisiones = await decisionesConComunicados(deps.db).where("d.empresa_id", "=", usuario.empresa).execute();
  const comunicadas = decisiones.filter((d) => comunicacionVigente(d, d.comunicados)).map((d) => d.linea);
  const resuelto = sql<boolean>`(a.linea = any(${comunicadas}::text[]))`;

  let consulta = deps.db
    .selectFrom("trafico.avisos_de_comunicacion as a")
    .select([
      "a.id",
      "a.empresa_id",
      "a.linea",
      "a.decision_id",
      "a.falta",
      "a.hito",
      "a.umbral_dias",
      sql<string>`a.vence_el::text`.as("vence_el"),
      sql<string>`to_char(a.emitido_en at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.as("emitido_en"),
      resuelto.as("resuelto"),
    ])
    .where("a.empresa_id", "=", usuario.empresa)
    .where(condicionDeLinea(alcance, "a"))
    .orderBy(resuelto)
    .orderBy("a.emitido_en", "desc")
    .orderBy("a.id", "desc")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("a.linea", "=", filtro.linea);
  if (cursor) {
    consulta = consulta.where(sql<boolean>`(${resuelto} > ${cursor.resuelto}::boolean
      or (${resuelto} = ${cursor.resuelto}::boolean
          and (a.emitido_en, a.id) < (${cursor.emitidoEn}::timestamptz, ${cursor.id})))`);
  }
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  const hoy = fechaCivilAR((deps.reloj ?? relojDelSistema).ahora());
  const ultima = pagina.at(-1);
  return {
    avisos: pagina.map((fila) => ({
      id: fila.id,
      empresaId: fila.empresa_id,
      linea: fila.linea,
      decisionId: fila.decision_id,
      falta: fila.falta,
      hito: fila.hito,
      umbralDias: fila.umbral_dias,
      vencido: fila.umbral_dias === null,
      venceEl: fila.vence_el,
      restanteDias: diasEntre(hoy, fila.vence_el),
      emitidoEn: fila.emitido_en,
      resuelto: fila.resuelto,
    })),
    siguiente:
      filas.length > limite && ultima
        ? cursorDe({ resuelto: ultima.resuelto, emitidoEn: ultima.emitido_en, id: ultima.id })
        : null,
  };
}
