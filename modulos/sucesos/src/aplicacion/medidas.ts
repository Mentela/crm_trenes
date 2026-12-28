// Medidas preventivas y correctivas del suceso con evidencia de eficacia (T1-30; REQ-SUC-013). Las reglas están en
// `dominio/investigacion.ts`; acá, en una transacción, se carga y se autoriza el suceso del que cuelga la medida (por
// su id o por el de la medida; contrato 7.2.10.2: lo que el usuario no ve responde 404), se escribe, se audita y se
// publica.
//
// - Técnico 8.2.1; contrato 7.6.3.1: las medidas de la investigación propia (el cronograma de su informe) y las que
//   pidan la CNRT, la JST u otra autoridad, con responsable y vencimiento (el que fijó la autoridad o uno razonable).
// - Técnico 8.3.5; contrato 7.6.4.4: pasa a «cumplida» con evidencia documental adjunta (las evidencias de la medida,
//   preservadas como las del suceso en `@crm/archivos`) y a «verificada» con la evaluación de su eficacia.
// - Una medida vencida sin cumplir avisa una sola vez: lo corre la tarea `sucesos.medidas-vencidas` de `src/worker.ts`.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { type DatosAlertaDeMedida, EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { MARCA_DE_RESERVADO } from "../dominio/exportacion.ts";
import {
  type EstadoDeMedida,
  medidaVencida,
  type NuevaMedida,
  type OrigenDeMedida,
  responsableParaEventos,
  validarCumplimiento,
  validarNuevaMedida,
  validarVerificacion,
} from "../dominio/investigacion.ts";
import { auditado } from "../dominio/textosEnLaAuditoria.ts";
import {
  actorDe,
  ahoraDe,
  condicionDe,
  conservarDe,
  type Db,
  type DependenciasDelPlan,
  hoyDe,
  iso,
  limiteDeListado,
  type Trx,
  versionCambiada,
} from "./comun.ts";
import { recursoDe, sucesoAutorizado } from "./delSuceso.ts";
import { type Evidencia, type NuevaEvidencia, registrarEvidencia } from "./evidencias.ts";
import { reservadosPara } from "./reservasAMano.ts";
import type { DependenciasDeSucesos } from "./sucesos.ts";
import { auditarCambio } from "./textosDeLaAuditoria.ts";

const MEDIDA = "Medida";
const recursoDeLaMedida = (id: string) => `sucesos.medida/${id}`;

/** El responsable para un evento: solo si es un cargo del catálogo (T1-129; Ley 25.326), si no, sin el campo. */
const conResponsable = (responsable: string) => {
  const publicable = responsableParaEventos(responsable);
  return publicable === undefined ? {} : { responsable: publicable };
};

/** Quién escribe las alertas de medidas vencidas en la auditoría. */
export const ACTOR_DE_LAS_ALERTAS_DE_MEDIDAS = "sistema:sucesos.medidas-vencidas";

export type PedidoDeMedida = {
  origen: OrigenDeMedida;
  autoridad?: string | null;
  descripcion: string;
  responsable: string;
  vence: string;
};

export type PedidoDeCumplimiento = { cumplidaEn: string; version: number };
export type PedidoDeVerificacion = { verificadaEn: string; evaluacionDeEficacia: string; version: number };

export type Medida = {
  id: string;
  sucesoId: string;
  numero: string;
  linea: string;
  ramal: string;
  origen: OrigenDeMedida;
  autoridad: string | null;
  descripcion: string;
  responsable: string;
  /** `AAAA-MM-DD`. */
  vence: string;
  estado: EstadoDeMedida;
  /** Pendiente con el vencimiento ya pasado (hora argentina). */
  vencida: boolean;
  /** Cuándo avisó la alerta de vencida, si ya avisó. */
  alertadaEn: string | null;
  /** El informe de investigación del que sale (solo las de la investigación propia). */
  informeId: string | null;
  cumplidaEn: string | null;
  verificadaEn: string | null;
  evaluacionDeEficacia: string | null;
  /** Ids de las evidencias adjuntas, por hora de carga. */
  evidencias: string[];
  version: number;
  registradoPor: string;
  registradoEn: string;
};

export type FiltroDeMedidas = {
  linea?: string;
  ramal?: string;
  estado?: EstadoDeMedida;
  /** `true`: solo las pendientes con el vencimiento ya pasado; `false`: todas menos esas. */
  vencidas?: boolean;
  despuesDe?: string;
  limite?: number;
};

const conflicto = (titulo: string, detalle: string) =>
  new ErrorDeDominio({ codigo: "conflicto", titulo, estado: 409, detalle });

const consultaDeMedidas = (db: Db | Trx) =>
  db
    .selectFrom("sucesos.medidas_del_suceso as m")
    .innerJoin("sucesos.sucesos as s", "s.id", "m.suceso_id")
    .leftJoin("sucesos.alertas_de_medida as a", "a.medida_id", "m.id")
    .select([
      "m.id",
      "m.suceso_id",
      "m.origen",
      "m.autoridad",
      "m.descripcion",
      "m.responsable",
      sql<string>`m.vence::text`.as("vence"),
      "m.estado",
      "m.informe_id",
      "m.cumplida_en",
      "m.verificada_en",
      "m.evaluacion_de_eficacia",
      "m.version",
      "m.registrado_por",
      "m.registrado_en",
      "a.avisado_en as alertada_en",
      "s.numero",
      "s.linea",
      "s.ramal",
      // Las evidencias de la medida, en la misma consulta (sin una por fila en los listados).
      sql<string[]>`array(select e.id from sucesos.evidencias_del_suceso e
        where e.medida_id = m.id order by e.cargada_en, e.id)`.as("evidencias"),
    ]);

type FilaDeMedida = Awaited<ReturnType<ReturnType<typeof consultaDeMedidas>["executeTakeFirstOrThrow"]>>;

const medidaDe = (f: FilaDeMedida, hoy: string): Medida => ({
  id: f.id,
  sucesoId: f.suceso_id,
  numero: f.numero,
  linea: f.linea,
  ramal: f.ramal,
  origen: f.origen,
  autoridad: f.autoridad,
  descripcion: f.descripcion,
  responsable: f.responsable,
  vence: f.vence,
  estado: f.estado,
  vencida: medidaVencida({ estado: f.estado, vence: f.vence }, hoy),
  alertadaEn: f.alertada_en ? iso(f.alertada_en) : null,
  informeId: f.informe_id,
  cumplidaEn: f.cumplida_en ? iso(f.cumplida_en) : null,
  verificadaEn: f.verificada_en ? iso(f.verificada_en) : null,
  evaluacionDeEficacia: f.evaluacion_de_eficacia,
  evidencias: f.evidencias,
  version: f.version,
  registradoPor: f.registrado_por,
  registradoEn: iso(f.registrado_en),
});

const leerMedidaDe = async (deps: DependenciasDelPlan, db: Db | Trx, id: string) =>
  medidaDe(await consultaDeMedidas(db).where("m.id", "=", id).executeTakeFirstOrThrow(), hoyDe(deps));

/** Ley 25.326, art. 10: la descripción reservada a mano sale «[reservado]» a quien no ve el original (T1-494). */
async function conLoReservado(db: Db | Trx, usuario: Usuario, medidas: Medida[]): Promise<Medida[]> {
  const reservados = await reservadosPara(
    db,
    usuario,
    medidas.map((m) => m.sucesoId),
  );
  if (!reservados) return medidas;
  return medidas.map((m) => (reservados.medida(m.id) ? { ...m, descripcion: MARCA_DE_RESERVADO } : m));
}

const paraElUsuario = async (db: Db | Trx, usuario: Usuario, medida: Medida) =>
  (await conLoReservado(db, usuario, [medida]))[0] as Medida;

/** La hora del suceso, para validar fechas de la medida contra ella. */
async function horaDelSuceso(db: Db | Trx, sucesoId: string) {
  const { hora_suceso } = await db
    .selectFrom("sucesos.sucesos")
    .select("hora_suceso")
    .where("id", "=", sucesoId)
    .executeTakeFirstOrThrow();
  return new Date(hora_suceso);
}

/**
 * Técnico 8.2.1 y 8.3.4; contrato 7.6.3.1: registra una medida del suceso. La de la investigación propia entra al
 * cronograma del informe de investigación, que tiene que existir y no estar firmado (409); las de la CNRT, la JST u
 * otra autoridad se registran en cualquier momento, también con el suceso cerrado.
 */
export async function registrarMedida(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  sucesoId: string,
  pedido: PedidoDeMedida,
): Promise<Medida> {
  return enTransaccion(deps.db, async (trx) => {
    // Primero el suceso y después el informe, como el cierre (`BloqueoDelSuceso`): la medida toma el suceso por su clave
    // foránea, y tomarlo recién ahí, con el informe ya bloqueado, los trababa (T1-486).
    const suceso = await sucesoAutorizado(trx, usuario, "escribir", sucesoId, undefined, "compartir");
    const medida: NuevaMedida = validarNuevaMedida(
      {
        origen: pedido.origen,
        autoridad: pedido.autoridad ?? null,
        descripcion: pedido.descripcion,
        responsable: pedido.responsable,
        vence: pedido.vence,
      },
      { horaSuceso: await horaDelSuceso(trx, sucesoId) },
    );
    let informeId: string | null = null;
    if (medida.origen === "investigacion") {
      // Bloquea el informe: una firma concurrente espera a que la medida entre (o no) en el cronograma.
      const informe = await trx
        .selectFrom("sucesos.informes_de_investigacion")
        .select(["id", "firmado_en"])
        .where("suceso_id", "=", sucesoId)
        .forUpdate()
        .executeTakeFirst();
      if (!informe) {
        throw conflicto(
          "El suceso no tiene informe de investigación",
          "Registrá el informe de investigación antes de sumarle medidas (técnico 8.3.4)",
        );
      }
      if (informe.firmado_en) {
        throw conflicto(
          "El informe de investigación ya está firmado",
          "Su cronograma no cambia: una medida nueva de la investigación va en otro informe o con otro origen",
        );
      }
      informeId = informe.id;
    }
    const id = nuevoId("med");
    await trx
      .insertInto("sucesos.medidas_del_suceso")
      .values({
        id,
        suceso_id: sucesoId,
        origen: medida.origen,
        autoridad: medida.autoridad,
        descripcion: medida.descripcion,
        responsable: medida.responsable,
        vence: medida.vence,
        informe_id: informeId,
        conservar_hasta: conservarDe(deps),
        registrado_por: actorDe(usuario),
      })
      .execute();
    const registrada = await leerMedidaDe(deps, trx, id);
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoDeLaMedida(id),
      despues: auditado("medida", registrada),
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.medidaRegistrada,
      datos: {
        ...recursoDe(suceso),
        medidaId: id,
        origen: registrada.origen,
        ...conResponsable(registrada.responsable),
        vence: registrada.vence,
        informeId,
      },
    });
    return registrada;
  });
}

/** Carga la medida y autoriza su suceso; 404 con el id de la medida si no existe o no la ve. */
async function medidaAutorizada(db: Db | Trx, usuario: Usuario, accion: "leer" | "escribir", medidaId: string) {
  const fila = await db
    .selectFrom("sucesos.medidas_del_suceso")
    .select("suceso_id")
    .where("id", "=", medidaId)
    .executeTakeFirst();
  if (!fila) throw noEncontrado(MEDIDA, medidaId);
  return sucesoAutorizado(db, usuario, accion, fila.suceso_id, { tipo: MEDIDA, id: medidaId });
}

/** La medida bloqueada para escribir, con su suceso ya autorizado y la versión que se editó. */
async function medidaParaEscribir(
  deps: DependenciasDelPlan,
  trx: Trx,
  usuario: Usuario,
  medidaId: string,
  version: number,
) {
  const suceso = await medidaAutorizada(trx, usuario, "escribir", medidaId);
  await trx.selectFrom("sucesos.medidas_del_suceso").select("id").where("id", "=", medidaId).forUpdate().execute();
  const medida = await leerMedidaDe(deps, trx, medidaId);
  return { suceso, medida, versionVieja: medida.version !== version };
}

/**
 * Técnico 8.3.5: adjunta a la medida la evidencia documental de que se aplicó o de su eficacia. Se preserva como toda
 * evidencia del suceso (`registrarEvidencia`: bloqueo de objetos, huella SHA-256, autor y horas).
 */
export async function registrarEvidenciaDeMedida(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  medidaId: string,
  entrada: NuevaEvidencia,
): Promise<Evidencia> {
  const suceso = await medidaAutorizada(deps.db, usuario, "escribir", medidaId);
  return registrarEvidencia(deps, usuario, suceso.id, entrada, { medidaId });
}

async function publicarCambio(
  trx: Trx,
  usuario: Usuario,
  accion: string,
  suceso: Awaited<ReturnType<typeof sucesoAutorizado>>,
  anterior: Medida,
  medida: Medida,
) {
  await auditarCambio(trx, {
    actor: actorDe(usuario),
    accion,
    recurso: recursoDeLaMedida(medida.id),
    de: "medida",
    origen: { tabla: "medidas_del_suceso", id: medida.id },
    dueno: { sucesoId: suceso.id },
    antes: anterior,
    despues: medida,
  });
  await publicar(trx, {
    ...EVENTOS_DE_SUCESOS.medidaActualizada,
    datos: {
      ...recursoDe(suceso),
      medidaId: medida.id,
      estado: medida.estado,
      cumplidaEn: medida.cumplidaEn,
      verificadaEn: medida.verificadaEn,
    },
  });
}

/** REQ-SUC-013 (técnico 8.3.5): la medida pasa a «cumplida», solo con evidencia adjunta. */
export async function cumplirMedida(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  medidaId: string,
  pedido: PedidoDeCumplimiento,
): Promise<Medida> {
  return enTransaccion(deps.db, async (trx) => {
    const {
      suceso,
      medida: anterior,
      versionVieja,
    } = await medidaParaEscribir(deps, trx, usuario, medidaId, pedido.version);
    if (versionVieja) throw versionCambiada();
    const cumplidaEn = validarCumplimiento({
      estado: anterior.estado,
      evidencias: anterior.evidencias.length,
      cumplidaEn: new Date(pedido.cumplidaEn),
      horaSuceso: await horaDelSuceso(trx, suceso.id),
      ahora: ahoraDe(deps),
    });
    await trx
      .updateTable("sucesos.medidas_del_suceso")
      .set({
        estado: "cumplida",
        cumplida_en: cumplidaEn,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", medidaId)
      .execute();
    const medida = await leerMedidaDe(deps, trx, medidaId);
    await publicarCambio(trx, usuario, "cumplir", suceso, anterior, medida);
    return paraElUsuario(trx, usuario, medida);
  });
}

/** REQ-SUC-013 (técnico 8.3.5; contrato 7.6.4.4): la medida cumplida pasa a «verificada» con su evaluación de eficacia. */
export async function verificarMedida(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  medidaId: string,
  pedido: PedidoDeVerificacion,
): Promise<Medida> {
  return enTransaccion(deps.db, async (trx) => {
    const {
      suceso,
      medida: anterior,
      versionVieja,
    } = await medidaParaEscribir(deps, trx, usuario, medidaId, pedido.version);
    if (versionVieja) throw versionCambiada();
    const verificacion = validarVerificacion({
      estado: anterior.estado,
      cumplidaEn: anterior.cumplidaEn ? new Date(anterior.cumplidaEn) : null,
      evaluacionDeEficacia: pedido.evaluacionDeEficacia,
      verificadaEn: new Date(pedido.verificadaEn),
      ahora: ahoraDe(deps),
    });
    await trx
      .updateTable("sucesos.medidas_del_suceso")
      .set({
        estado: "verificada",
        verificada_en: verificacion.verificadaEn,
        evaluacion_de_eficacia: verificacion.evaluacionDeEficacia,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", medidaId)
      .execute();
    const medida = await leerMedidaDe(deps, trx, medidaId);
    await publicarCambio(trx, usuario, "verificar", suceso, anterior, medida);
    return paraElUsuario(trx, usuario, medida);
  });
}

/** Una medida por su id: se carga el suceso del que cuelga y se autoriza antes de devolverla. */
export async function leerMedida(deps: DependenciasDeSucesos, usuario: Usuario, medidaId: string): Promise<Medida> {
  await medidaAutorizada(deps.db, usuario, "leer", medidaId);
  return paraElUsuario(deps.db, usuario, await leerMedidaDe(deps, deps.db, medidaId));
}

/** Las medidas del suceso, por vencimiento. */
export async function medidasDelSuceso(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  sucesoId: string,
): Promise<{ sucesoId: string; medidas: Medida[] }> {
  await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  const hoy = hoyDe(deps);
  const filas = await consultaDeMedidas(deps.db)
    .where("m.suceso_id", "=", sucesoId)
    .orderBy("m.vence")
    .orderBy("m.id")
    .execute();
  const medidas = filas.map((f) => medidaDe(f, hoy));
  return { sucesoId, medidas: await conLoReservado(deps.db, usuario, medidas) };
}

/** Las medidas que el usuario puede ver, de todos sus sucesos: el alcance se filtra en la consulta. */
export async function listarMedidas(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  filtro: FiltroDeMedidas = {},
): Promise<{ medidas: Medida[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  const hoy = hoyDe(deps);
  let consulta = consultaDeMedidas(deps.db)
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .orderBy("m.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("s.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("s.ramal", "=", filtro.ramal);
  if (filtro.estado) consulta = consulta.where("m.estado", "=", filtro.estado);
  if (filtro.vencidas === true) consulta = consulta.where("m.estado", "=", "pendiente").where("m.vence", "<", hoy);
  if (filtro.vencidas === false) {
    consulta = consulta.where((eb) => eb.or([eb("m.estado", "<>", "pendiente"), eb("m.vence", ">=", hoy)]));
  }
  if (filtro.despuesDe) consulta = consulta.where("m.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    medidas: await conLoReservado(
      deps.db,
      usuario,
      pagina.map((f) => medidaDe(f, hoy)),
    ),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/**
 * REQ-SUC-013: deja la alerta de cada medida vencida sin cumplir que todavía no avisó, una sola vez por medida
 * (idempotente), auditada y publicada en el outbox (`sucesos.alerta-de-medida`) para quien notifique. Devuelve las
 * nuevas. Sin datos personales: ids, ubicación, fechas y el responsable solo si es un cargo del catálogo.
 *
 * La lectura de las vencidas es una foto: antes de avisar, cada medida se bloquea (`for update`) dentro de su
 * transacción y se vuelve a comprobar que siga pendiente y vencida (T1-129). Así una medida cumplida entre la lectura y
 * el aviso no avisa: el cumplimiento la bloquea igual (`medidaParaEscribir`) y uno espera al otro.
 */
export async function avisarMedidasVencidas(deps: DependenciasDelPlan): Promise<DatosAlertaDeMedida[]> {
  const ahora = ahoraDe(deps);
  const hoy = hoyDe(deps);
  const vencidas = await deps.db
    .selectFrom("sucesos.medidas_del_suceso as m")
    .innerJoin("sucesos.sucesos as s", "s.id", "m.suceso_id")
    .select([
      "m.id",
      "m.suceso_id",
      "m.origen",
      "m.responsable",
      sql<string>`m.vence::text`.as("vence"),
      "s.numero",
      "s.empresa_id",
      "s.linea",
      "s.ramal",
      "s.km",
    ])
    .where("m.estado", "=", "pendiente")
    .where("m.vence", "<", hoy)
    .where((eb) =>
      eb.not(
        eb.exists(eb.selectFrom("sucesos.alertas_de_medida as a").select("a.id").whereRef("a.medida_id", "=", "m.id")),
      ),
    )
    .orderBy("m.vence")
    .orderBy("m.id")
    .execute();
  const nuevas: DatosAlertaDeMedida[] = [];
  for (const m of vencidas) {
    const alerta: DatosAlertaDeMedida = {
      sucesoId: m.suceso_id,
      numero: m.numero,
      empresaId: m.empresa_id,
      linea: m.linea,
      ramal: m.ramal,
      km: Number(m.km),
      medidaId: m.id,
      origen: m.origen,
      ...conResponsable(m.responsable),
      vence: m.vence,
      avisadaEn: iso(ahora),
    };
    const nueva = await enTransaccion(deps.db, async (trx) => {
      const vigente = await trx
        .selectFrom("sucesos.medidas_del_suceso")
        .select(["estado", sql<string>`vence::text`.as("vence")])
        .where("id", "=", m.id)
        .forUpdate()
        .executeTakeFirstOrThrow();
      if (!medidaVencida(vigente, hoy)) return false;
      const id = nuevoId("alm");
      const insertada = await trx
        .insertInto("sucesos.alertas_de_medida")
        .values({ id, suceso_id: m.suceso_id, medida_id: m.id, avisado_en: ahora, conservar_hasta: conservarDe(deps) })
        .onConflict((oc) => oc.constraint("una_alerta_por_medida").doNothing())
        .returning("id")
        .executeTakeFirst();
      if (!insertada) return false;
      await auditar<TablasDeSucesos>(trx, {
        actor: ACTOR_DE_LAS_ALERTAS_DE_MEDIDAS,
        accion: "avisar",
        recurso: `sucesos.alerta-de-medida/${id}`,
        despues: alerta,
      });
      await publicar(trx, { ...EVENTOS_DE_SUCESOS.alertaDeMedida, datos: alerta });
      return true;
    });
    if (nueva) nuevas.push(alerta);
  }
  return nuevas;
}
