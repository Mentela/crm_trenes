// Inicio de los trabajos de restitución y normalización del tramo (T1-28; REQ-SUC-004, REQ-SUC-005 y REQ-SUC-033).
// Las reglas están en `dominio/normalizacion.ts`; acá, en una transacción, se carga y se autoriza el suceso (contrato
// 7.2.10.2: lo que el usuario no ve responde 404), se cumple el reloj que corresponde en `relojes_del_suceso`, se
// audita y se publica el evento.
//
// - Técnico 8.3.1: el inicio de los trabajos cumple el reloj obligatorio de restitución, a tiempo o «cumplido tarde».
// - Contrato 7.6.4.1: la normalización cumple el reloj objetivo de restablecimiento, guarda la hora real y la
//   interrupción del suceso hasta ese momento, y pasa el suceso a «normalizado». Solo se normaliza un suceso informado:
//   el dato 8 del aviso (daños en la vía) tiene que estar cargado o marcado «no aplica» para decidir la precaución.
// - Anexo IV 5.2: con daños en la vía, el boletín de precaución de velocidad o la constancia fundada de que no hace
//   falta. La constancia queda en la normalización; el evento lleva solo el número del boletín.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import {
  hayDanosEnLaVia,
  type PedidoDePrecaucion,
  validarInicioDeTrabajos,
  validarNormalizacion,
} from "../dominio/normalizacion.ts";
import { auditado } from "../dominio/textosEnLaAuditoria.ts";
import { fotosDeSucesos, registrarCambiosDelInformado } from "./cambiosDelInformado.ts";
import {
  actorDe,
  ahoraDe,
  condicionDe,
  conservarDe,
  type Db,
  type DependenciasDelPlan,
  iso,
  limiteDeListado,
  type Trx,
  versionCambiada,
} from "./comun.ts";
import { recursoDe, sucesoAutorizado } from "./delSuceso.ts";
import { consultaDeSucesos, fotoDe, sucesoDe } from "./sucesos.ts";

const NORMALIZACION = "Normalización";
const recursoDelSuceso = (id: string) => `sucesos.suceso/${id}`;
const recursoDeNormalizacion = (id: string) => `sucesos.normalizacion/${id}`;

/** Un reloj de 24 h ya cumplido: a tiempo o tarde (después del vencimiento). */
export type RelojCumplido = { vence: string; cumplidoEn: string; estado: "cumplido" | "cumplido_tarde" };

export type InicioDeTrabajos = { inicioTrabajos: string; version: number };

export type InicioDeTrabajosRegistrado = {
  sucesoId: string;
  inicioTrabajos: string;
  /** La versión nueva del suceso. */
  version: number;
  /** El reloj de restitución (solo el accidente que interrumpe lo abre). */
  restitucion: RelojCumplido | null;
};

export type PedidoDeNormalizacion = PedidoDePrecaucion & { normalizadoEn: string; version: number };

export type NormalizacionDelSuceso = {
  id: string;
  sucesoId: string;
  numero: string;
  linea: string;
  ramal: string;
  normalizadoEn: string;
  /** Del suceso a la normalización, con su duración en minutos; null si no interrumpió la circulación. */
  interrupcion: { desde: string; hasta: string; minutos: number } | null;
  danosEnLaVia: boolean;
  boletinDePrecaucion: string | null;
  fundamentoSinPrecaucion: string | null;
  /** El reloj objetivo de restablecimiento (solo si el suceso interrumpió la circulación). */
  restablecimiento: RelojCumplido | null;
  /** La versión del suceso. */
  version: number;
  registradoPor: string;
  registradoEn: string;
};

const conflicto = (titulo: string, detalle: string) =>
  new ErrorDeDominio({ codigo: "conflicto", titulo, estado: 409, detalle });

/** Cumple el reloj (si está abierto) y dice cómo quedó. */
async function cumplirReloj(trx: Trx, sucesoId: string, clave: string, cumplidoEn: Date) {
  await trx
    .updateTable("sucesos.relojes_del_suceso")
    .set({ cumplido_en: cumplidoEn, actualizado_en: sql<Date>`now()` })
    .where("suceso_id", "=", sucesoId)
    .where("clave", "=", clave)
    .where("cumplido_en", "is", null)
    .where("descartado_en", "is", null)
    .execute();
  return relojCumplido(trx, sucesoId, clave);
}

async function relojCumplido(db: Db | Trx, sucesoId: string, clave: string): Promise<RelojCumplido | null> {
  const reloj = await db
    .selectFrom("sucesos.relojes_del_suceso")
    .select(["vence", "cumplido_en"])
    .where("suceso_id", "=", sucesoId)
    .where("clave", "=", clave)
    .executeTakeFirst();
  return relojCumplidoDe(reloj?.vence ?? null, reloj?.cumplido_en ?? null);
}

/** Un reloj cumplido, a tiempo o tarde; null si no existe o sigue abierto. */
function relojCumplidoDe(venceEn: Date | string | null, cumplidoEn: Date | string | null): RelojCumplido | null {
  if (!venceEn || !cumplidoEn) return null;
  const vence = new Date(venceEn);
  const cumplido = new Date(cumplidoEn);
  return {
    vence: iso(vence),
    cumplidoEn: iso(cumplido),
    estado: cumplido.getTime() <= vence.getTime() ? "cumplido" : "cumplido_tarde",
  };
}

/** El suceso bloqueado para escribir, ya autorizado, con la versión que se editó. */
async function sucesoParaEscribir(trx: Trx, usuario: Usuario, sucesoId: string, version: number) {
  await sucesoAutorizado(trx, usuario, "escribir", sucesoId);
  const fila = await consultaDeSucesos(trx).where("s.id", "=", sucesoId).forUpdate().executeTakeFirstOrThrow();
  if (version !== fila.version) throw versionCambiada();
  return fila;
}

/** Técnico 8.3.1 y contrato 7.6.4.5: registra la hora de inicio de los trabajos de restitución (REQ-SUC-004). */
export async function registrarInicioDeTrabajos(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
  pedido: InicioDeTrabajos,
): Promise<InicioDeTrabajosRegistrado> {
  return enTransaccion(deps.db, async (trx) => {
    const fila = await sucesoParaEscribir(trx, usuario, sucesoId, pedido.version);
    if (!fila.interrumpe) {
      throw conflicto(
        "El suceso no interrumpe la circulación",
        "Sin interrupción no hay trabajos de restitución que registrar",
      );
    }
    if (fila.inicio_trabajos) {
      throw conflicto("El inicio de los trabajos ya está registrado", "Se registra una sola vez");
    }
    if (fila.normalizado_en) throw conflicto("El suceso ya está normalizado", "No se registra un inicio posterior");
    const inicio = validarInicioDeTrabajos({
      inicioTrabajos: new Date(pedido.inicioTrabajos),
      horaConocimiento: new Date(fila.hora_conocimiento),
      ahora: ahoraDe(deps),
    });
    const anterior = sucesoDe(fila);
    const antes = await fotosDeSucesos(trx, [sucesoId]);
    await trx
      .updateTable("sucesos.sucesos")
      .set({ inicio_trabajos: inicio, version: sql<number>`version + 1`, actualizado_en: sql<Date>`now()` })
      .where("id", "=", sucesoId)
      .execute();
    await registrarCambiosDelInformado(trx, antes);
    const restitucion = await cumplirReloj(trx, sucesoId, "restitucion", inicio);
    const suceso = sucesoDe(await consultaDeSucesos(trx).where("s.id", "=", sucesoId).executeTakeFirstOrThrow());
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "registrar-inicio-de-trabajos",
      recurso: recursoDelSuceso(sucesoId),
      antes: { inicioTrabajos: anterior.inicioTrabajos, version: anterior.version },
      despues: { inicioTrabajos: suceso.inicioTrabajos, version: suceso.version, restitucion },
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.sucesoActualizado,
      datos: { ...fotoDe(suceso), cambios: ["inicioTrabajos"] },
    });
    return { sucesoId, inicioTrabajos: iso(inicio), version: suceso.version, restitucion };
  });
}

const consultaDeNormalizaciones = (db: Db | Trx) =>
  db
    .selectFrom("sucesos.normalizaciones_del_suceso as n")
    .innerJoin("sucesos.sucesos as s", "s.id", "n.suceso_id")
    // El reloj objetivo de restablecimiento del suceso, en la misma consulta (sin una por fila en los listados).
    .leftJoin("sucesos.relojes_del_suceso as r", (j) =>
      j.onRef("r.suceso_id", "=", "n.suceso_id").on("r.clave", "=", "restablecimiento"),
    )
    .select([
      "n.id",
      "n.suceso_id",
      "n.normalizado_en",
      "n.interrupcion_desde",
      "n.interrupcion_hasta",
      "n.duracion_minutos",
      "n.danos_en_la_via",
      "n.boletin_de_precaucion",
      "n.fundamento_sin_precaucion",
      "n.registrado_por",
      "n.registrado_en",
      "s.numero",
      "s.linea",
      "s.ramal",
      "s.version",
      "r.vence as restablecimiento_vence",
      "r.cumplido_en as restablecimiento_cumplido_en",
    ]);

type FilaDeNormalizacion = Awaited<ReturnType<ReturnType<typeof consultaDeNormalizaciones>["executeTakeFirstOrThrow"]>>;

function normalizacionDe(f: FilaDeNormalizacion): NormalizacionDelSuceso {
  return {
    id: f.id,
    sucesoId: f.suceso_id,
    numero: f.numero,
    linea: f.linea,
    ramal: f.ramal,
    normalizadoEn: iso(f.normalizado_en),
    interrupcion:
      f.interrupcion_desde && f.interrupcion_hasta
        ? { desde: iso(f.interrupcion_desde), hasta: iso(f.interrupcion_hasta), minutos: f.duracion_minutos ?? 0 }
        : null,
    danosEnLaVia: f.danos_en_la_via,
    boletinDePrecaucion: f.boletin_de_precaucion,
    fundamentoSinPrecaucion: f.fundamento_sin_precaucion,
    restablecimiento: relojCumplidoDe(f.restablecimiento_vence, f.restablecimiento_cumplido_en),
    version: f.version,
    registradoPor: f.registrado_por,
    registradoEn: iso(f.registrado_en),
  };
}

/**
 * Contrato 7.6.4.1 y técnico 24.3.3: normaliza el tramo (REQ-SUC-005), con la precaución de velocidad resuelta si el
 * suceso dañó la vía (anexo IV 5.2; REQ-SUC-033).
 */
export async function normalizarSuceso(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
  pedido: PedidoDeNormalizacion,
): Promise<NormalizacionDelSuceso> {
  return enTransaccion(deps.db, async (trx) => {
    const fila = await sucesoParaEscribir(trx, usuario, sucesoId, pedido.version);
    if (fila.estado !== "informado") {
      throw conflicto(
        "Solo se normaliza un suceso informado",
        fila.estado === "registrado"
          ? "Completá los once datos del aviso (o su «no aplica» fundado) e informalo antes de normalizarlo"
          : `Está ${fila.estado.replace("_", " ")}`,
      );
    }
    const danosEnLaVia = hayDanosEnLaVia(fila.danos_via_m === null ? null : Number(fila.danos_via_m));
    const normalizacion = validarNormalizacion({
      normalizadoEn: new Date(pedido.normalizadoEn),
      horaSuceso: new Date(fila.hora_suceso),
      horaConocimiento: new Date(fila.hora_conocimiento),
      inicioTrabajos: fila.inicio_trabajos ? new Date(fila.inicio_trabajos) : null,
      // Técnico 8.3.1: el reloj de restitución corre para el accidente que interrumpe (`dominio/relojes.ts`).
      exigeInicioDeTrabajos: fila.clase === "accidente" && fila.interrumpe,
      interrumpe: fila.interrumpe,
      danosEnLaVia,
      ahora: ahoraDe(deps),
      boletinDePrecaucion: pedido.boletinDePrecaucion ?? null,
      sinPrecaucion: pedido.sinPrecaucion ?? null,
    });
    const anterior = sucesoDe(fila);
    const antes = await fotosDeSucesos(trx, [sucesoId]);
    const id = nuevoId("nor");
    await trx
      .insertInto("sucesos.normalizaciones_del_suceso")
      .values({
        id,
        suceso_id: sucesoId,
        normalizado_en: normalizacion.normalizadoEn,
        interrupcion_desde: normalizacion.interrupcion?.desde ?? null,
        interrupcion_hasta: normalizacion.interrupcion?.hasta ?? null,
        danos_en_la_via: danosEnLaVia,
        boletin_de_precaucion: normalizacion.precaucion.boletin,
        fundamento_sin_precaucion: normalizacion.precaucion.fundamento,
        conservar_hasta: conservarDe(deps),
        registrado_por: actorDe(usuario),
      })
      .execute();
    await trx
      .updateTable("sucesos.sucesos")
      .set({
        estado: "normalizado",
        normalizado_en: normalizacion.normalizadoEn,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", sucesoId)
      .execute();
    await registrarCambiosDelInformado(trx, antes);
    await cumplirReloj(trx, sucesoId, "restablecimiento", normalizacion.normalizadoEn);
    const suceso = sucesoDe(await consultaDeSucesos(trx).where("s.id", "=", sucesoId).executeTakeFirstOrThrow());
    const registrada = normalizacionDe(
      await consultaDeNormalizaciones(trx).where("n.id", "=", id).executeTakeFirstOrThrow(),
    );
    // La constancia fundada de que no hace falta precaución (anexo IV 5.2) está en la normalización, que es inalterable:
    // la auditoría dice que la hay y de qué fila es (T1-471).
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoDeNormalizacion(id),
      despues: auditado("normalizacion", registrada),
    });
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "normalizar",
      recurso: recursoDelSuceso(sucesoId),
      antes: { estado: anterior.estado, normalizadoEn: anterior.normalizadoEn, version: anterior.version },
      despues: { estado: suceso.estado, normalizadoEn: suceso.normalizadoEn, version: suceso.version },
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.sucesoNormalizado,
      datos: {
        ...recursoDe({ ...fila, id: sucesoId }),
        normalizadoEn: registrada.normalizadoEn,
        interrupcion: registrada.interrupcion
          ? { inicio: registrada.interrupcion.desde, fin: registrada.interrupcion.hasta }
          : null,
        boletinDePrecaucion: registrada.boletinDePrecaucion,
      },
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.sucesoActualizado,
      datos: { ...fotoDe(suceso), cambios: ["estado", "normalizadoEn"] },
    });
    return registrada;
  });
}

/** La normalización del suceso, si el usuario lo ve; 404 si no existe o todavía no se normalizó. */
export async function normalizacionDelSuceso(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
): Promise<NormalizacionDelSuceso> {
  await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  const fila = await consultaDeNormalizaciones(deps.db).where("n.suceso_id", "=", sucesoId).executeTakeFirst();
  if (!fila) throw noEncontrado(NORMALIZACION, sucesoId);
  return normalizacionDe(fila);
}

/** Una normalización por su id: se carga el suceso del que cuelga y se autoriza antes de devolverla. */
export async function leerNormalizacion(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  normalizacionId: string,
): Promise<NormalizacionDelSuceso> {
  const fila = await consultaDeNormalizaciones(deps.db).where("n.id", "=", normalizacionId).executeTakeFirst();
  if (!fila) throw noEncontrado(NORMALIZACION, normalizacionId);
  await sucesoAutorizado(deps.db, usuario, "leer", fila.suceso_id, { tipo: NORMALIZACION, id: normalizacionId });
  return normalizacionDe(fila);
}

export type FiltroDeNormalizaciones = {
  linea?: string;
  ramal?: string;
  /** ISO 8601: normalizadas desde (inclusive) y hasta (exclusive). */
  desde?: string;
  hasta?: string;
  despuesDe?: string;
  limite?: number;
};

/** Las normalizaciones que el usuario puede ver: el alcance se filtra en la consulta (contrato 7.2.10.2). */
export async function listarNormalizaciones(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  filtro: FiltroDeNormalizaciones = {},
): Promise<{ normalizaciones: NormalizacionDelSuceso[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeNormalizaciones(deps.db)
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .orderBy("n.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("s.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("s.ramal", "=", filtro.ramal);
  if (filtro.desde) consulta = consulta.where("n.normalizado_en", ">=", instanteDeFiltro("desde", filtro.desde));
  if (filtro.hasta) consulta = consulta.where("n.normalizado_en", "<", instanteDeFiltro("hasta", filtro.hasta));
  if (filtro.despuesDe) consulta = consulta.where("n.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    normalizaciones: pagina.map(normalizacionDe),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/** Un filtro de fecha que el esquema dejó pasar pero no es un instante (por ejemplo, el 31 de febrero): 422. */
function instanteDeFiltro(campo: string, valor: string): Date {
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) {
    throw new ErrorDeDominio({
      codigo: "validacion",
      titulo: "El filtro no es válido",
      errores: [{ campo, mensaje: "No es un instante válido" }],
    });
  }
  return fecha;
}

export type FiltroDeInterrupciones = Omit<FiltroDeNormalizaciones, "despuesDe" | "limite">;

export type InterrupcionesDelRamal = { linea: string; ramal: string; interrupciones: number; minutos: number };

/**
 * Contrato 7.6.4.1: la duración de las interrupciones por ramal (REQ-SUC-005), sumada en la base sobre las
 * normalizaciones que el usuario puede ver (el alcance se filtra en la consulta).
 */
export async function interrupcionesPorRamal(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  filtro: FiltroDeInterrupciones = {},
): Promise<{ ramales: InterrupcionesDelRamal[] }> {
  let consulta = deps.db
    .selectFrom("sucesos.normalizaciones_del_suceso as n")
    .innerJoin("sucesos.sucesos as s", "s.id", "n.suceso_id")
    .select([
      "s.linea",
      "s.ramal",
      sql<number>`count(*)::int`.as("interrupciones"),
      sql<number>`sum(n.duracion_minutos)::int`.as("minutos"),
    ])
    .where("n.duracion_minutos", "is not", null)
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .groupBy(["s.linea", "s.ramal"])
    .orderBy("s.linea")
    .orderBy("s.ramal");
  if (filtro.linea) consulta = consulta.where("s.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("s.ramal", "=", filtro.ramal);
  if (filtro.desde) consulta = consulta.where("n.normalizado_en", ">=", instanteDeFiltro("desde", filtro.desde));
  if (filtro.hasta) consulta = consulta.where("n.normalizado_en", "<", instanteDeFiltro("hasta", filtro.hasta));
  return { ramales: await consulta.execute() };
}
