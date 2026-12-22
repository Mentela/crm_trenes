// Comunicaciones con constancia del suceso (T1-73; REQ-SUC-006, REQ-SUC-026 y REQ-SUC-028): el hecho relevante al
// Concedente y a la CNRT (contrato 24.3.1), el arrollamiento al registro de la CNRT y a la ART (CCT LF art. 34) y el
// informe del suceso con tren de pasajeros a la CNRT con copia al operador (Acuerdo Marco SOFSE–BCyL 2014, arts. 7 y
// 8). El texto lo redacta `dominio/comunicaciones.ts` con los datos no personales del suceso; quien envía confirma la
// huella del texto que leyó (409 si el suceso cambió), y cada destino queda en `comunicaciones_del_suceso` con el
// texto, su huella SHA-256 (la constancia de lo enviado), canal, destinatario, hora y, si se tiene, la constancia de
// recepción. El envío del hecho relevante cumple su reloj de 24 h a la hora del envío. Cada envío, en una transacción
// que audita y publica `sucesos.comunicacion-enviada` (sin destinatarios ni texto).
//
// T1-172 (contrato 24.3.1: lo que prueba el envío es la constancia, no lo que declara quien registra): el envío lo
// registra solo el concesionario de la empresa del suceso (403 para el resto); `enviadaEn` va con zona horaria; un
// envío retroactivo (más de 15 min antes del registro) nunca cumple el reloj a la hora declarada: lo cumple a la hora
// del registro. Si cada destino tiene una evidencia del suceso con huella asociada (`constancias_de_comunicacion`,
// 0028), en el envío o después, y la hora declarada cae en plazo pero la del registro no (vencimiento inclusivo), el
// reloj queda «a validar» por otro usuario (`a_validar_en`, 0029; la validación es T1-358), ni cumplido ni vencido,
// con su fila en `cumplimientos_de_reloj`, su auditoría y su evento; si el registro ya está en plazo, cumple a esa hora
// sin validar nada (revisión de la PR #384). Los datos reservados se buscan como palabras completas, sin contar los
// números que el texto cita por el suceso o la norma.
//
// T1-358 (contrato 24.3.1; anexo IV 5.5): el envío «a validar» lo aprueba o lo rechaza otro usuario con el cargo de
// Jefe de UP (`validarEnvio`; reglas en `dominio/validacionDeEnvio.ts`, tabla en 0030). El reloj cumple recién con la
// aprobación de cada destino, a la hora declarada; con uno rechazado queda fuera de plazo, a la del registro, sin esperar
// al otro. Lo validado no cambia. El fundamento de la decisión no lo ve todo el que ve el suceso: `visibles`, por donde
// pasa toda comunicación que sale, lo reserva según `veElFundamento` (decisión del 2026-12-22).
//
// Autorización por recurso (contrato 7.2.10.2): toda operación carga el suceso (por su id, o el de la comunicación) y
// llama `exigir`; el listado filtra el alcance en la consulta con `filtroDeAlcance`. Lo que no se ve responde 404.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { rolesDelConcesionarioValidos, textoDeCargo, tieneRol, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId, prohibido } from "@crm/nucleo";
import { EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { huellaDelTexto } from "../dominio/avisos.ts";
import {
  type CanalDeComunicacion,
  COMUNICACIONES,
  cargadaAntesDelEnvio,
  contieneDatosReservadosEnLaComunicacion,
  cumplimientoDelEnvio,
  type DatosDeLaComunicacion,
  datosPublicosDeLaComunicacion,
  type EnvioADestino,
  esEnvioRetroactivo,
  esTipoDeComunicacion,
  exigirInstanteConZona,
  type MotivoDelCumplimiento,
  type PapelDelDestino,
  redactarComunicacion,
  TIPOS_DE_COMUNICACION,
  type TipoDeComunicacionConConstancia,
  validarCambiaElPlazo,
  validarEnvioDeComunicacion,
} from "../dominio/comunicaciones.ts";
import { convenioDe } from "../dominio/convenios.ts";
import { DESTINOS, type Destino } from "../dominio/derivacion.ts";
import { validarQuienFirma } from "../dominio/expediente.ts";
import {
  cumplimientoTrasLaValidacion,
  type DecisionSobreElEnvio,
  exigirEnvioValidable,
  exigirOtroValidador,
  validarFundamentoDeLaDecision,
  veElFundamento,
} from "../dominio/validacionDeEnvio.ts";
import { datosReservados, textoConDatosReservados } from "./avisos.ts";
import {
  actorDe,
  ahoraDe,
  condicionDe,
  conservarDe,
  type Db,
  type DependenciasDelPlan,
  iso,
  limiteDeListado,
  sinDuplicado,
  type Trx,
} from "./comun.ts";
import { recursoDe, type SucesoDelExpediente, sucesoAutorizado } from "./delSuceso.ts";

const COMUNICACION = "Comunicación";
const recursoDeLaComunicacion = (id: string) => `sucesos.comunicacion/${id}`;
const recursoDelReloj = (id: string) => `sucesos.reloj/${id}`;

export type NuevaComunicacion = {
  tipo: TipoDeComunicacionConConstancia;
  /** SHA-256 del texto que se leyó en `GET /sucesos/:id/comunicaciones`: sale ese texto o ninguno. */
  huella: string;
  canal: CanalDeComunicacion;
  /** ISO 8601 con zona (`Z` u offset): cuándo salió. Sin zona, 422. */
  enviadaEn: string;
  /** Uno por cada destino de la comunicación, con la evidencia que lo prueba si ya se tiene. */
  envios: EnvioADestino[];
};

/** La evidencia del suceso que se asocia como constancia de un envío ya registrado. */
export type NuevaConstancia = { evidenciaId: string };

/** Una evidencia del suceso con huella que prueba el envío a ese destino (0028). */
export type ConstanciaVisible = {
  id: string;
  evidenciaId: string;
  /** En el registro del envío o después. */
  momento: "envio" | "posterior";
  asociadaPor: string;
  asociadaEn: string;
};

/** Lo que otro usuario decidió sobre la hora declarada de un envío retroactivo a validar (0030, T1-358). */
export type ValidacionDeEnvioVisible = {
  decision: DecisionSobreElEnvio;
  /** Null si no se le muestra a quien lee: lo dice `fundamentoReservado` (contrato 24.3.1; `veElFundamento`). */
  fundamento: string | null;
  /** Hay un fundamento escrito y no se muestra. Toda decisión lo tiene: null nunca quiere decir que falte. */
  fundamentoReservado: boolean;
  /** El cargo de Jefe de UP con el que decidió, como lo ocupaba (ADR 0013). Null si no se le muestra el fundamento. */
  cargoOcupado: string | null;
  /** Null si no se le muestra el fundamento: la regla solo habilita la decisión y la fecha. */
  decididaPor: string | null;
  decididaEn: string;
};

/** La decisión como está guardada, con su fundamento: no sale del caso de uso sin pasar por `validacionVisible`. */
type ValidacionGuardada = {
  decision: DecisionSobreElEnvio;
  fundamento: string;
  cargoOcupado: string;
  decididaPor: string;
  decididaEn: string;
};

/** Aprobar o rechazar un envío a validar, con su fundamento. */
export type NuevaValidacionDeEnvio = { decision: DecisionSobreElEnvio; fundamento: string };

export type DestinoVisible = { destino: Destino; nombre: string; papel: PapelDelDestino };

/** Una comunicación que corresponde al suceso, con el texto que saldría y si ya salió. */
export type ComunicacionQueCorresponde = {
  tipo: TipoDeComunicacionConConstancia;
  nombre: string;
  norma: string;
  destinos: DestinoVisible[];
  asunto: string;
  texto: string;
  huella: string;
  enviada: boolean;
  /** Vencimiento del reloj que cumple (hecho relevante, 24 h), o null si no tiene reloj. */
  vence: string | null;
};

/** Lo enviado a un destino, con la huella del texto como constancia. */
export type ComunicacionVisible = {
  id: string;
  sucesoId: string;
  tipo: string;
  destino: string | null;
  papel: PapelDelDestino | null;
  destinatario: string;
  canal: string;
  asunto: string;
  huella: string;
  enviadaEn: string | null;
  /** Nota libre sobre la recepción (T1-73): no prueba el envío. */
  constancia: string | null;
  /** Las evidencias del suceso que prueban el envío (T1-172). */
  constancias: ConstanciaVisible[];
  /** La decisión sobre la hora declarada, si era un envío a validar y ya se decidió (T1-358); si no, null. */
  validacion: ValidacionDeEnvioVisible | null;
  registradoPor: string;
  registradoEn: string;
};

export type ComunicacionConTexto = ComunicacionVisible & { texto: string };

export type ComunicacionListada = ComunicacionVisible & { numero: string; linea: string; ramal: string };

export type ComunicacionEnviada = {
  sucesoId: string;
  tipo: TipoDeComunicacionConConstancia;
  asunto: string;
  texto: string;
  huella: string;
  canal: string;
  enviadaEn: string;
  /** Registrada más de 15 minutos después de `enviadaEn` (contrato 24.3.1; plan/decisiones.md, T1-172). */
  retroactiva: boolean;
  /** Vencimiento del reloj que cumple y si salió a tiempo; null si la comunicación no tiene reloj. */
  vence: string | null;
  /**
   * A qué hora quedó cumplido el reloj: la del envío, o la del registro si es retroactivo sin constancia. Null si no
   * tiene reloj o si quedó a validar.
   */
  cumplidoEn: string | null;
  enPlazo: boolean | null;
  /**
   * Retroactivo con la evidencia de cada destino (revisión de la PR #384): la hora declarada del envío, a validar por
   * otro usuario. Mientras tanto el reloj no está cumplido en plazo ni vencido. Null en los demás.
   */
  aValidarEn: string | null;
  envios: ComunicacionVisible[];
};

/** El reloj del hecho relevante después de asociar una constancia: el cumplimiento vigente y si se movió. */
export type RelojTrasLaConstancia = {
  vence: string;
  /** Null si el reloj quedó a validar. */
  cumplidoEn: string | null;
  enPlazo: boolean | null;
  /** La hora declarada del envío, a validar por otro usuario; null si no quedó a validar. */
  aValidarEn: string | null;
  /** Siempre false desde la revisión de la PR #384: una constancia posterior deja el reloj a validar, no lo mueve. */
  movido: boolean;
};

export type ConstanciaAsociada = { comunicacion: ComunicacionVisible; reloj: RelojTrasLaConstancia | null };

/** El reloj del hecho relevante después de validar un envío: cumple con cada destino aprobado o con el primer rechazo. */
export type RelojTrasLaValidacion = Omit<RelojTrasLaConstancia, "movido">;

export type EnvioDecidido = { comunicacion: ComunicacionVisible; reloj: RelojTrasLaValidacion };

export type FiltroDeComunicaciones = {
  linea?: string;
  ramal?: string;
  tipo?: string;
  despuesDe?: string;
  limite?: number;
};

// --- Lectura --------------------------------------------------------------------------------------------------------

const consultaDeComunicaciones = (db: Db | Trx) =>
  db
    .selectFrom("sucesos.comunicaciones_del_suceso as c")
    // La empresa, la línea y el ramal del suceso deciden quién ve el fundamento de una validación.
    .innerJoin("sucesos.sucesos as s", "s.id", "c.suceso_id")
    .select([
      "s.empresa_id",
      "s.linea",
      "s.ramal",
      "c.id",
      "c.suceso_id",
      "c.tipo",
      "c.destino",
      "c.papel",
      "c.destinatario",
      "c.canal",
      "c.asunto",
      "c.huella",
      "c.enviada_en",
      "c.constancia",
      "c.registrado_por",
      "c.registrado_en",
    ]);

type FilaDeComunicacion = Awaited<ReturnType<ReturnType<typeof consultaDeComunicaciones>["executeTakeFirstOrThrow"]>>;

const comunicacionDe = (
  f: FilaDeComunicacion,
  constancias: ConstanciaVisible[],
  validacion: ValidacionDeEnvioVisible | null,
): ComunicacionVisible => ({
  id: f.id,
  sucesoId: f.suceso_id,
  tipo: f.tipo,
  destino: f.destino,
  papel: f.papel,
  destinatario: f.destinatario,
  canal: f.canal,
  asunto: f.asunto,
  huella: f.huella,
  enviadaEn: f.enviada_en ? iso(f.enviada_en) : null,
  constancia: f.constancia,
  constancias,
  validacion,
  registradoPor: f.registrado_por,
  registradoEn: iso(f.registrado_en),
});

/** Las constancias de cada comunicación, en el orden en que se asociaron. */
async function constanciasDe(
  db: Db | Trx,
  comunicaciones: readonly string[],
): Promise<Map<string, ConstanciaVisible[]>> {
  const porComunicacion = new Map<string, ConstanciaVisible[]>();
  if (comunicaciones.length === 0) return porComunicacion;
  const filas = await db
    .selectFrom("sucesos.constancias_de_comunicacion")
    .select(["id", "comunicacion_id", "evidencia_id", "momento", "asociada_por", "asociada_en"])
    .where("comunicacion_id", "in", [...comunicaciones])
    .orderBy("asociada_en")
    .orderBy("id")
    .execute();
  for (const f of filas) {
    const lista = porComunicacion.get(f.comunicacion_id) ?? [];
    lista.push({
      id: f.id,
      evidenciaId: f.evidencia_id,
      momento: f.momento,
      asociadaPor: f.asociada_por,
      asociadaEn: iso(f.asociada_en),
    });
    porComunicacion.set(f.comunicacion_id, lista);
  }
  return porComunicacion;
}

/** La decisión de cada comunicación que ya la tiene. */
async function validacionesDe(
  db: Db | Trx,
  comunicaciones: readonly string[],
): Promise<Map<string, ValidacionGuardada>> {
  if (comunicaciones.length === 0) return new Map();
  const filas = await db
    .selectFrom("sucesos.validaciones_de_comunicacion")
    .select(["comunicacion_id", "decision", "fundamento", "cargo_ocupado", "decidida_por", "decidida_en"])
    .where("comunicacion_id", "in", [...comunicaciones])
    .execute();
  return new Map(
    filas.map((f) => [
      f.comunicacion_id,
      {
        decision: f.decision,
        fundamento: f.fundamento,
        cargoOcupado: f.cargo_ocupado,
        decididaPor: f.decidida_por,
        decididaEn: iso(f.decidida_en),
      },
    ]),
  );
}

/** Si ya se rechazó el envío del hecho relevante a un destino: el reloj quedó fuera de plazo (contrato 24.3.1). */
async function algunEnvioRechazado(trx: Trx, sucesoId: string): Promise<boolean> {
  const rechazo = await trx
    .selectFrom("sucesos.validaciones_de_comunicacion")
    .select("id")
    .where("suceso_id", "=", sucesoId)
    .where("decision", "=", "rechazada")
    .limit(1)
    .executeTakeFirst();
  return rechazo !== undefined;
}

/**
 * La decisión como la ve el usuario (contrato 24.3.1; `veElFundamento`): entera, o solo la decisión y la fecha, sin el
 * fundamento, ni quién decidió, ni con qué cargo.
 */
function validacionVisible(
  usuario: Usuario,
  f: FilaDeComunicacion,
  guardada: ValidacionGuardada | undefined,
): ValidacionDeEnvioVisible | null {
  if (!guardada) return null;
  const suceso = { empresa: f.empresa_id, linea: f.linea, ramal: f.ramal };
  if (veElFundamento(actorDe(usuario), usuario, guardada, suceso)) return { ...guardada, fundamentoReservado: false };
  return {
    decision: guardada.decision,
    fundamento: null,
    fundamentoReservado: true,
    cargoOcupado: null,
    decididaPor: null,
    decididaEn: guardada.decididaEn,
  };
}

/** Las filas como las ve el usuario, cada una con sus constancias y su validación. */
async function visibles<F extends FilaDeComunicacion>(db: Db | Trx, usuario: Usuario, filas: readonly F[]) {
  const ids = filas.map((f) => f.id);
  const constancias = await constanciasDe(db, ids);
  const validaciones = await validacionesDe(db, ids);
  return filas.map((f) => ({
    fila: f,
    visible: comunicacionDe(f, constancias.get(f.id) ?? [], validacionVisible(usuario, f, validaciones.get(f.id))),
  }));
}

/** Lo que el suceso guardado aporta a las comunicaciones: solo datos no personales (Ley 25.326). */
async function contextoDeComunicacion(db: Db | Trx, sucesoId: string) {
  const s = await db
    .selectFrom("sucesos.sucesos")
    .select([
      "numero",
      "linea",
      "ramal",
      "km",
      "hora_suceso",
      "hora_conocimiento",
      "clase",
      "categoria",
      "subtipo",
      "gravedad",
      "victimas_fatales",
      "heridos_graves",
      "heridos_leves",
      "interrumpe",
      "afecta_via_principal",
      "tren",
      "motivos_de_hecho_relevante",
      "descarte_de_hecho_relevante",
    ])
    .where("id", "=", sucesoId)
    .executeTakeFirstOrThrow();
  const vinculo = await db
    .selectFrom("sucesos.vinculos_con_convenio")
    .select(["convenio", "tren"])
    .where("suceso_id", "=", sucesoId)
    .executeTakeFirst();
  const arrollamiento = await db
    .selectFrom("sucesos.arrollamientos_del_suceso")
    .select("id")
    .where("suceso_id", "=", sucesoId)
    .executeTakeFirst();
  const reloj = await db
    .selectFrom("sucesos.relojes_del_suceso")
    .select(["id", "vence", "cumplido_en", "descartado_en"])
    .where("suceso_id", "=", sucesoId)
    .where("clave", "=", "hecho_relevante")
    .executeTakeFirst();
  const convenio = vinculo ? convenioDe(vinculo.convenio) : null;
  const datos: DatosDeLaComunicacion = {
    numero: s.numero,
    linea: s.linea,
    ramal: s.ramal,
    km: Number(s.km),
    horaSuceso: new Date(s.hora_suceso),
    horaConocimiento: new Date(s.hora_conocimiento),
    clase: s.clase,
    categoria: s.categoria,
    subtipo: s.subtipo,
    gravedad: s.gravedad,
    victimas: { fatales: s.victimas_fatales, heridosGraves: s.heridos_graves, heridosLeves: s.heridos_leves },
    interrumpe: s.interrumpe,
    afectaViaPrincipal: s.afecta_via_principal,
    tren: s.tren,
    motivos: s.motivos_de_hecho_relevante,
    convenio: vinculo && convenio ? { nombre: convenio.nombre, operador: convenio.operador, tren: vinculo.tren } : null,
  };
  /** Por qué no corresponde cada tipo; null si corresponde. */
  const porQueNo: Record<TipoDeComunicacionConConstancia, string | null> = {
    // Contrato 24.3.1: corre mientras haya motivos y nadie lo haya descartado con fundamento.
    hecho_relevante:
      s.motivos_de_hecho_relevante.length === 0
        ? "El suceso no tiene motivos de hecho relevante"
        : s.descarte_de_hecho_relevante
          ? "El hecho relevante se descartó con fundamento"
          : null,
    // CCT LF art. 34: colisión con persona con el conductor identificado, registrada por T1-31.
    arrollamiento: arrollamiento
      ? null
      : "El suceso no tiene un arrollamiento registrado (colisión con persona con el legajo del conductor)",
    // Acuerdo Marco SOFSE arts. 7 y 8: el suceso vinculado al convenio del tren de pasajeros (T1-32).
    informe_pasajeros: vinculo ? null : "El suceso no está vinculado a un convenio de pasajeros",
  };
  return { datos, porQueNo, reloj, horaSuceso: new Date(s.hora_suceso) };
}

const destinosDe = (tipo: TipoDeComunicacionConConstancia): DestinoVisible[] =>
  COMUNICACIONES[tipo].destinos.map(({ destino, papel }) => ({ destino, nombre: DESTINOS[destino].nombre, papel }));

/** Las comunicaciones que corresponden al suceso, con el texto que saldría y su huella, y las ya enviadas. */
export async function comunicacionesDelSuceso(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
): Promise<{ sucesoId: string; comunicaciones: ComunicacionQueCorresponde[]; enviadas: ComunicacionVisible[] }> {
  await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  const { datos, porQueNo, reloj } = await contextoDeComunicacion(deps.db, sucesoId);
  const enviadas = (
    await visibles(
      deps.db,
      usuario,
      await consultaDeComunicaciones(deps.db)
        .where("c.suceso_id", "=", sucesoId)
        .orderBy("c.registrado_en")
        .orderBy("c.id")
        .execute(),
    )
  ).map((v) => v.visible);
  const comunicaciones = TIPOS_DE_COMUNICACION.filter((tipo) => porQueNo[tipo] === null).map((tipo) => {
    const { asunto, texto } = redactarComunicacion(tipo, datos);
    return {
      tipo,
      nombre: COMUNICACIONES[tipo].nombre,
      norma: COMUNICACIONES[tipo].norma,
      destinos: destinosDe(tipo),
      asunto,
      texto,
      huella: huellaDelTexto(texto),
      // Como en el envío: solo cuentan las filas con destino (las de antes de 0016 no la dan por enviada).
      enviada: enviadas.some((e) => e.tipo === tipo && e.destino !== null),
      vence: tipo === "hecho_relevante" && reloj ? iso(reloj.vence) : null,
    };
  });
  return { sucesoId, comunicaciones, enviadas };
}

/** Una comunicación por su id, con su texto, si el usuario ve su suceso; si no, 404 con el id pedido. */
export async function leerComunicacion(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  comunicacionId: string,
): Promise<ComunicacionConTexto> {
  const fila = await consultaDeComunicaciones(deps.db)
    .select("c.texto")
    .where("c.id", "=", comunicacionId)
    .executeTakeFirst();
  if (!fila) throw noEncontrado(COMUNICACION, comunicacionId);
  await sucesoAutorizado(deps.db, usuario, "leer", fila.suceso_id, { tipo: COMUNICACION, id: comunicacionId });
  const [leida] = await visibles(deps.db, usuario, [fila]);
  if (!leida) throw noEncontrado(COMUNICACION, comunicacionId);
  return { ...leida.visible, texto: fila.texto };
}

/** Las comunicaciones que el usuario puede ver, de todos sus sucesos: el alcance se filtra en la consulta. */
export async function listarComunicaciones(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  filtro: FiltroDeComunicaciones = {},
): Promise<{ comunicaciones: ComunicacionListada[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeComunicaciones(deps.db)
    .select("s.numero")
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .orderBy("c.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("s.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("s.ramal", "=", filtro.ramal);
  if (filtro.tipo && esTipoDeComunicacion(filtro.tipo)) consulta = consulta.where("c.tipo", "=", filtro.tipo);
  if (filtro.despuesDe) consulta = consulta.where("c.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    comunicaciones: (await visibles(deps.db, usuario, pagina)).map(({ fila: f, visible }) => ({
      ...visible,
      numero: f.numero,
      linea: f.linea,
      ramal: f.ramal,
    })),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

// --- Envío ----------------------------------------------------------------------------------------------------------

const conflicto = (titulo: string, detalle: string) =>
  new ErrorDeDominio({ codigo: "conflicto", titulo, estado: 409, detalle });

/**
 * Contrato 24.3.1: registrar el envío da por cumplido el reloj de 24 h del hecho relevante, así que es un acto del
 * concesionario de la empresa del suceso (contrato 7.2.10.2: cada empresa responde por lo suyo). Recibe 403 quien no
 * tiene el rol `concesionario`, quien lo combina con subcontratista, operador o CNRT, y el concesionario de otra
 * empresa aunque tenga el suceso en su alcance. Va después de `sucesoAutorizado`: fuera del alcance sigue siendo 404.
 */
function exigirConcesionarioDelSuceso(usuario: Usuario, suceso: SucesoDelExpediente): void {
  if (
    !tieneRol(usuario, "concesionario") ||
    !rolesDelConcesionarioValidos(usuario) ||
    usuario.empresa !== suceso.empresa_id
  ) {
    throw prohibido(
      "El envío de la comunicación y su constancia los registra el concesionario del suceso (contrato 24.3.1)",
    );
  }
}

const evidenciaAjena = (...campos: string[]) =>
  new ErrorDeDominio({
    codigo: "constancia-invalida",
    titulo: "La constancia no es una evidencia de este suceso",
    detalle: "La constancia del envío es una evidencia ya cargada en este suceso, con su huella (T1-29)",
    errores: campos.map((campo) => ({ campo, mensaje: "No es una evidencia cargada de este suceso" })),
  });

const constanciaAnteriorAlEnvio = (...campos: string[]) =>
  new ErrorDeDominio({
    codigo: "constancia-invalida",
    titulo: "La constancia es anterior al envío",
    detalle:
      "La constancia del envío (el acuse o la respuesta del destinatario, o el comprobante del canal) no puede estar cargada antes de la hora declarada del envío, salvo el margen de carga y de reloj de 15 minutos (contrato 24.3.1)",
    errores: campos.map((campo) => ({ campo, mensaje: "La evidencia se cargó antes de la hora declarada del envío" })),
  });

/**
 * Las evidencias pedidas que son del suceso y ya estaban cargadas a `hasta` (la hora de la asociación), con su hora de
 * carga. Lo que no se encuentra no dice por qué: ni si existe en otro suceso (contrato 7.2.10.2).
 */
async function evidenciasDelSuceso(trx: Trx, sucesoId: string, ids: readonly string[], hasta: Date) {
  if (ids.length === 0) return new Map<string, Date>();
  const filas = await trx
    .selectFrom("sucesos.evidencias_del_suceso")
    .select(["id", "cargada_en"])
    .where("suceso_id", "=", sucesoId)
    .where("id", "in", [...ids])
    .where("cargada_en", "<=", hasta)
    .execute();
  return new Map(filas.map((f) => [f.id, new Date(f.cargada_en)]));
}

/** Registra un cumplimiento del reloj en el historial (0028): el vigente queda en el reloj. */
async function registrarCumplimiento(
  trx: Trx,
  deps: DependenciasDelPlan,
  c: {
    sucesoId: string;
    relojId: string;
    cumplidoEn: Date;
    motivo: MotivoDelCumplimiento;
    tipo: string;
    actor: string;
    ahora: Date;
  },
) {
  await trx
    .insertInto("sucesos.cumplimientos_de_reloj")
    .values({
      id: nuevoId("cdr"),
      suceso_id: c.sucesoId,
      reloj_id: c.relojId,
      cumplido_en: c.cumplidoEn,
      motivo: c.motivo,
      comunicacion_tipo: c.tipo,
      registrado_por: c.actor,
      registrado_en: c.ahora,
      conservar_hasta: conservarDe(deps),
    })
    .execute();
}

/**
 * Registra el envío de una comunicación con constancia a todos sus destinos: el texto redactado del suceso guardado,
 * su huella (que tiene que ser la que se leyó), canal, hora con zona, destinatario, la nota de recepción y la evidencia
 * del suceso que lo prueba, si se tienen. 403 si no es el concesionario del suceso; 422 si no corresponde al suceso, el
 * envío no es válido o la evidencia no es del suceso; 409 si ya salió o el texto cambió. El hecho relevante cumple su
 * reloj de 24 h a la hora del envío si no es retroactivo; retroactivo sin constancia, a la hora del registro; retroactivo
 * con la evidencia de cada destino, queda a validar por otro usuario con la hora del registro como cumplimiento
 * comprobado (contrato 24.3.1; revisión de la PR #384). Publica `sucesos.comunicacion-enviada`.
 */
export async function enviarComunicacion(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
  entrada: NuevaComunicacion,
): Promise<ComunicacionEnviada> {
  return enTransaccion(deps.db, async (trx) => {
    const suceso = await sucesoAutorizado(trx, usuario, "escribir", sucesoId);
    exigirConcesionarioDelSuceso(usuario, suceso);
    // Bloquea el suceso: una edición o un envío simultáneos esperan y ven lo que quedó.
    await trx.selectFrom("sucesos.sucesos").select("id").where("id", "=", sucesoId).forUpdate().execute();
    const tipo = entrada.tipo;
    const ya = await trx
      .selectFrom("sucesos.comunicaciones_del_suceso")
      .select("id")
      .where("suceso_id", "=", sucesoId)
      .where("tipo", "=", tipo)
      .where("destino", "is not", null)
      .executeTakeFirst();
    if (ya) throw conflicto("La comunicación ya se envió", "Cada comunicación sale una sola vez, como se envió");
    const { datos, porQueNo, reloj, horaSuceso } = await contextoDeComunicacion(trx, sucesoId);
    const motivo = porQueNo[tipo];
    if (motivo !== null) {
      throw new ErrorDeDominio({
        codigo: "comunicacion-no-corresponde",
        titulo: "El suceso no lleva esa comunicación",
        detalle: motivo,
        errores: [{ campo: "tipo", mensaje: motivo }],
      });
    }
    const { asunto, texto } = redactarComunicacion(tipo, datos);
    const huella = huellaDelTexto(texto);
    if (entrada.huella !== huella) {
      throw conflicto(
        "El texto de la comunicación cambió",
        "El suceso cambió desde que se leyó el texto: volvé a leerlo y confirmá el que sale",
      );
    }
    const ahora = ahoraDe(deps);
    const enviadaEn = exigirInstanteConZona(entrada.enviadaEn, "enviadaEn");
    const envios = validarEnvioDeComunicacion(
      { canal: entrada.canal, enviadaEn, envios: entrada.envios },
      { tipo, horaSuceso, ahora },
    );
    // Contrato 24.3.1: la constancia es una evidencia de este suceso ya cargada con su huella (T1-29).
    const evidenciaDe = new Map<string, string>();
    for (const envio of entrada.envios) {
      if (envio.evidenciaId) evidenciaDe.set(envio.destino, envio.evidenciaId);
    }
    const delSuceso = await evidenciasDelSuceso(trx, sucesoId, [...evidenciaDe.values()], ahora);
    const ajenas = envios.filter((e) => {
      const evidenciaId = evidenciaDe.get(e.destino);
      return evidenciaId !== undefined && !delSuceso.has(evidenciaId);
    });
    if (ajenas.length > 0) throw evidenciaAjena(...ajenas.map((e) => `envios.${e.destino}.evidenciaId`));
    const anteriores = envios.filter((e) => {
      const cargadaEn = delSuceso.get(evidenciaDe.get(e.destino) ?? "");
      return cargadaEn !== undefined && cargadaAntesDelEnvio(cargadaEn, enviadaEn);
    });
    if (anteriores.length > 0) {
      throw constanciaAnteriorAlEnvio(...anteriores.map((e) => `envios.${e.destino}.evidenciaId`));
    }
    // SO-001 IV.3.1.4 y Ley 25.326: ningún texto enviado lleva los datos personales reservados del suceso. Se comparan
    // palabras completas, sin los números que el texto cita por el suceso o por la norma (T1-172).
    if (
      contieneDatosReservadosEnLaComunicacion(
        `${asunto}\n${texto}`,
        await datosReservados(trx, sucesoId),
        datosPublicosDeLaComunicacion(tipo, datos),
      )
    ) {
      throw textoConDatosReservados();
    }
    const conservar = conservarDe(deps);
    const actor = actorDe(usuario);
    const ids: string[] = [];
    for (const envio of envios) {
      const id = nuevoId("com");
      ids.push(id);
      await sinDuplicado(
        trx
          .insertInto("sucesos.comunicaciones_del_suceso")
          .values({
            id,
            suceso_id: sucesoId,
            tipo,
            destino: envio.destino,
            papel: envio.papel,
            destinatario: envio.destinatario,
            canal: entrada.canal,
            asunto,
            texto,
            huella,
            enviada_en: enviadaEn,
            constancia: envio.constancia,
            conservar_hasta: conservar,
            registrado_por: actor,
            registrado_en: ahora,
          })
          .execute(),
        "La comunicación ya se envió a ese destino",
      );
      const evidenciaId = evidenciaDe.get(envio.destino);
      if (evidenciaId) {
        await trx
          .insertInto("sucesos.constancias_de_comunicacion")
          .values({
            id: nuevoId("cdc"),
            suceso_id: sucesoId,
            comunicacion_id: id,
            evidencia_id: evidenciaId,
            momento: "envio",
            asociada_por: actor,
            asociada_en: ahora,
            conservar_hasta: conservar,
          })
          .execute();
      }
    }
    let vence: Date | null = null;
    let cumplidoEn: Date | null = null;
    let aValidarEn: Date | null = null;
    if (tipo === "hecho_relevante" && reloj && !reloj.descartado_en) {
      vence = new Date(reloj.vence);
      // Contrato 24.3.1: la comunicación al Concedente y a la CNRT con hora y constancia cumple el reloj. La hora
      // declarada de un envío retroactivo no la prueba quien registra: con la evidencia de cada destino queda a validar
      // por otro usuario (`a_validar_en`, 0029) solo si cae en plazo y el registro no; mientras tanto, el reloj guarda la
      // hora del registro. Si el registro ya está en plazo, cumple a esa hora sin validar nada.
      const { aValidarEn: declarada, ...cumplimiento } = cumplimientoDelEnvio({
        enviadaEn,
        registradoEn: ahora,
        conConstancia: envios.every((e) => evidenciaDe.has(e.destino)),
        vence,
      });
      const cumplido = await trx
        .updateTable("sucesos.relojes_del_suceso")
        .set({
          cumplido_en: cumplimiento.cumplidoEn,
          a_validar_en: declarada ?? null,
          actualizado_en: sql<Date>`now()`,
        })
        .where("id", "=", reloj.id)
        .where("cumplido_en", "is", null)
        .where("descartado_en", "is", null)
        .returning("cumplido_en")
        .executeTakeFirst();
      if (cumplido) {
        await registrarCumplimiento(trx, deps, {
          sucesoId,
          relojId: reloj.id,
          ...cumplimiento,
          tipo,
          actor,
          ahora,
        });
      }
      cumplidoEn = cumplido?.cumplido_en ?? (reloj.cumplido_en ? new Date(reloj.cumplido_en) : null);
      if (cumplido && declarada) {
        aValidarEn = declarada;
        cumplidoEn = null;
      }
    }
    const filas = await consultaDeComunicaciones(trx).where("c.id", "in", ids).orderBy("c.id").execute();
    const guardadas = await visibles(trx, usuario, filas);
    const enviadas = envios.map((e) => {
      const guardada = guardadas.find((g) => g.fila.destino === e.destino);
      if (!guardada) throw new Error(`Falta la comunicación guardada a ${e.destino}`);
      return guardada.visible;
    });
    for (const visible of enviadas) {
      await auditar<TablasDeSucesos>(trx, {
        actor: actorDe(usuario),
        accion: "enviar",
        recurso: recursoDeLaComunicacion(visible.id),
        despues: visible,
      });
    }
    const enviada: ComunicacionEnviada = {
      sucesoId,
      tipo,
      asunto,
      texto,
      huella,
      canal: entrada.canal,
      enviadaEn: iso(enviadaEn),
      retroactiva: esEnvioRetroactivo(enviadaEn, ahora),
      vence: vence ? iso(vence) : null,
      cumplidoEn: cumplidoEn ? iso(cumplidoEn) : null,
      enPlazo: vence && cumplidoEn ? cumplidoEn.getTime() <= vence.getTime() : null,
      aValidarEn: aValidarEn ? iso(aValidarEn) : null,
      envios: enviadas,
    };
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.comunicacionEnviada,
      datos: {
        ...recursoDe(suceso),
        tipo,
        comunicaciones: enviadas.map((v) => ({
          comunicacionId: v.id,
          destino: v.destino as Destino,
          papel: v.papel as PapelDelDestino,
        })),
        canal: entrada.canal,
        enviadaEn: enviada.enviadaEn,
        huella,
        vence: enviada.vence,
        cumplidoEn: enviada.cumplidoEn,
        enPlazo: enviada.enPlazo,
        aValidarEn: enviada.aValidarEn,
      },
    });
    return enviada;
  });
}

/**
 * Asocia una evidencia del suceso, ya cargada con su huella, como constancia de un envío registrado (contrato 24.3.1):
 * el acuse o la respuesta del destinatario, o el comprobante del canal. Pide lo mismo que el envío (403 si no es el
 * concesionario del suceso); 422 si la evidencia no es de ese suceso, se cargó después de la asociación o antes del
 * envío (más allá del margen); 409 si ya estaba asociada o si el envío ya se validó (T1-358). Si con ella cada destino de un hecho relevante registrado
 * retroactivo tiene su constancia, el reloj queda a validar por otro usuario (no se mueve a la hora del envío): la fila
 * en `cumplimientos_de_reloj` y la auditoría `a-validar` del reloj lo registran. Audita y publica
 * `sucesos.constancia-de-comunicacion-asociada`.
 */
export async function asociarConstancia(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  comunicacionId: string,
  entrada: NuevaConstancia,
): Promise<ConstanciaAsociada> {
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDeComunicaciones(trx).where("c.id", "=", comunicacionId).executeTakeFirst();
    if (!fila) throw noEncontrado(COMUNICACION, comunicacionId);
    const sucesoId = fila.suceso_id;
    const suceso = await sucesoAutorizado(trx, usuario, "escribir", sucesoId, {
      tipo: COMUNICACION,
      id: comunicacionId,
    });
    exigirConcesionarioDelSuceso(usuario, suceso);
    // Bloquea el suceso, como el envío: dos constancias simultáneas mueven el reloj una sola vez.
    await trx.selectFrom("sucesos.sucesos").select("id").where("id", "=", sucesoId).forUpdate().execute();
    // T1-358: lo validado no cambia; la decisión se tomó con las constancias que había.
    if ((await validacionesDe(trx, [comunicacionId])).has(comunicacionId)) {
      throw conflicto("El envío ya se validó", "Las constancias de un envío aprobado o rechazado no cambian");
    }
    const ahora = ahoraDe(deps);
    const evidenciaId = entrada.evidenciaId;
    // Contrato 24.3.1: del mismo suceso, cargada antes de (o al) asociarla y no antes de la hora declarada del envío.
    const cargadaEn = (await evidenciasDelSuceso(trx, sucesoId, [evidenciaId], ahora)).get(evidenciaId);
    if (cargadaEn === undefined) throw evidenciaAjena("evidenciaId");
    if (cargadaAntesDelEnvio(cargadaEn, fila.enviada_en ? new Date(fila.enviada_en) : null)) {
      throw constanciaAnteriorAlEnvio("evidenciaId");
    }
    const actor = actorDe(usuario);
    const constanciaId = nuevoId("cdc");
    await sinDuplicado(
      trx
        .insertInto("sucesos.constancias_de_comunicacion")
        .values({
          id: constanciaId,
          suceso_id: sucesoId,
          comunicacion_id: comunicacionId,
          evidencia_id: evidenciaId,
          momento: "posterior",
          asociada_por: actor,
          asociada_en: ahora,
          conservar_hasta: conservarDe(deps),
        })
        .execute(),
      "La evidencia ya es constancia de esa comunicación",
    );
    await auditar<TablasDeSucesos>(trx, {
      actor,
      accion: "asociar-constancia",
      recurso: recursoDeLaComunicacion(comunicacionId),
      despues: { comunicacionId, sucesoId, constanciaId, evidenciaId, momento: "posterior" },
    });

    let reloj: RelojTrasLaConstancia | null = null;
    const tipo = fila.tipo;
    const enviadaEn = fila.enviada_en ? new Date(fila.enviada_en) : null;
    const guardado =
      tipo === "hecho_relevante"
        ? await trx
            .selectFrom("sucesos.relojes_del_suceso")
            .select(["id", "vence", "cumplido_en", "descartado_en", "a_validar_en"])
            .where("suceso_id", "=", sucesoId)
            .where("clave", "=", "hecho_relevante")
            .forUpdate()
            .executeTakeFirst()
        : undefined;
    if (guardado && !guardado.descartado_en) {
      const vence = new Date(guardado.vence);
      const cumplidoEn = guardado.cumplido_en ? new Date(guardado.cumplido_en) : null;
      let aValidarEn = guardado.a_validar_en ? new Date(guardado.a_validar_en) : null;
      if (
        !aValidarEn &&
        enviadaEn &&
        cumplidoEn &&
        fila.destino !== null &&
        // Contrato 24.3.1: solo si la hora declarada cae en plazo y el cumplimiento comprobado no (inclusivo).
        validarCambiaElPlazo({ enviadaEn, cumplidoEn, vence }) &&
        // T1-358: con un destino rechazado el reloj ya quedó fuera de plazo y otra evidencia no lo reabre.
        !(await algunEnvioRechazado(trx, sucesoId))
      ) {
        // Contrato 24.3.1: al Concedente y a la CNRT; cada destino con su constancia.
        const { rows } = await sql<{ sin: number }>`
          select count(*)::int as sin from sucesos.comunicaciones_del_suceso c
           where c.suceso_id = ${sucesoId} and c.tipo = ${tipo} and c.destino is not null
             and not exists (select 1 from sucesos.constancias_de_comunicacion k where k.comunicacion_id = c.id)`.execute(
          trx,
        );
        if ((rows[0]?.sin ?? 1) === 0) {
          // Revisión de la PR #384: una evidencia cargada ahora no prueba que el envío salió a la hora declarada. El
          // reloj no se mueve: queda a validar por otro usuario (0029), con el cumplimiento comprobado (el registro).
          await trx
            .updateTable("sucesos.relojes_del_suceso")
            .set({ a_validar_en: enviadaEn, actualizado_en: sql<Date>`now()` })
            .where("id", "=", guardado.id)
            .execute();
          await registrarCumplimiento(trx, deps, {
            sucesoId,
            relojId: guardado.id,
            cumplidoEn,
            motivo: "constancia_asociada_a_validar",
            tipo,
            actor,
            ahora,
          });
          await auditar<TablasDeSucesos>(trx, {
            actor,
            accion: "a-validar",
            recurso: recursoDelReloj(guardado.id),
            antes: { sucesoId, clave: "hecho_relevante", cumplidoEn: iso(cumplidoEn), aValidarEn: null },
            despues: {
              sucesoId,
              clave: "hecho_relevante",
              cumplidoEn: iso(cumplidoEn),
              aValidarEn: iso(enviadaEn),
              motivo: "constancia_asociada_a_validar",
              comunicacionId,
              evidenciaId,
            },
          });
          aValidarEn = enviadaEn;
        }
      }
      reloj = {
        vence: iso(vence),
        cumplidoEn: cumplidoEn && !aValidarEn ? iso(cumplidoEn) : null,
        enPlazo: cumplidoEn && !aValidarEn ? cumplidoEn.getTime() <= vence.getTime() : null,
        aValidarEn: aValidarEn ? iso(aValidarEn) : null,
        movido: false,
      };
    }
    const [asociada] = await visibles(trx, usuario, [fila]);
    if (!asociada) throw noEncontrado(COMUNICACION, comunicacionId);
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.constanciaDeComunicacionAsociada,
      datos: {
        ...recursoDe(suceso),
        comunicacionId,
        tipo,
        destino: fila.destino,
        evidenciaId,
        cumplidoEn: reloj?.cumplidoEn ?? null,
        enPlazo: reloj?.enPlazo ?? null,
        cumplimientoMovido: reloj?.movido ?? false,
        aValidarEn: reloj?.aValidarEn ?? null,
      },
    });
    return { comunicacion: asociada.visible, reloj };
  });
}

// --- Validación de un envío retroactivo (T1-358) ----------------------------------------------------------------------

/**
 * Aprueba o rechaza la hora declarada de un envío retroactivo «a validar» (contrato 24.3.1; anexo IV 5.5; decisiones del
 * 2026-12-18 en `plan/decisiones.md`). Decide un `concesionario` de la empresa del suceso que ocupa el cargo de Jefe de
 * UP en su línea y su ramal (ADR 0013, opción A; 403 si no) y que no registró el envío ni cargó o asoció su evidencia
 * (403). De otra empresa, 404 aunque el suceso esté en su alcance: no revela que existe. 422 sin fundamento, si el envío
 * no es retroactivo o si no tiene evidencia; 409 si ya se validó o si su reloj no está a validar.
 *
 * El reloj cumple a la hora declarada cuando se aprueba el envío a cada destino exigido; mientras falte uno, sigue a
 * validar. Con el primer rechazo queda fuera de plazo, a la hora del registro: la obligación es con los dos. La decisión
 * del otro destino se puede registrar después (contrato 24.3.3) y no cambia el resultado. Audita la decisión (y el
 * reloj, si con ella cumple) y publica `sucesos.comunicacion-validada`.
 */
export async function validarEnvio(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  comunicacionId: string,
  entrada: NuevaValidacionDeEnvio,
): Promise<EnvioDecidido> {
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDeComunicaciones(trx).where("c.id", "=", comunicacionId).executeTakeFirst();
    if (!fila) throw noEncontrado(COMUNICACION, comunicacionId);
    const sucesoId = fila.suceso_id;
    const pedida = { tipo: COMUNICACION, id: comunicacionId };
    const visto = await sucesoAutorizado(trx, usuario, "escribir", sucesoId, pedida);
    // Contrato 7.2.10.2: quien no es de la empresa del suceso no sabe que hay un envío a validar.
    if (usuario.empresa !== visto.empresa_id) throw noEncontrado(COMUNICACION, comunicacionId);
    // Bloquea el suceso, como el envío y la constancia: de dos validaciones simultáneas, la segunda ve la primera.
    const suceso = await sucesoAutorizado(trx, usuario, "escribir", sucesoId, pedida, "actualizar");
    if (!rolesDelConcesionarioValidos(usuario)) {
      throw prohibido("El envío lo valida un usuario del concesionario, sin otro rol (contrato 24.3.1)");
    }
    const cargoOcupado = textoDeCargo(
      validarQuienFirma("jefe_up", usuario, {
        empresaDelSuceso: suceso.empresa_id,
        empresaOperadora: null,
        linea: suceso.linea,
        ramal: suceso.ramal,
      }),
    );
    const actor = actorDe(usuario);
    const evidencias = await trx
      .selectFrom("sucesos.constancias_de_comunicacion as k")
      .innerJoin("sucesos.evidencias_del_suceso as e", "e.id", "k.evidencia_id")
      .select(["k.asociada_por", "e.cargada_por"])
      .where("k.comunicacion_id", "=", comunicacionId)
      .execute();
    exigirOtroValidador(actor, {
      registradoPor: fila.registrado_por,
      evidencias: evidencias.map((e) => ({ cargadaPor: e.cargada_por, asociadaPor: e.asociada_por })),
    });
    if ((await validacionesDe(trx, [comunicacionId])).has(comunicacionId)) {
      throw conflicto("El envío ya se validó", "Se decide una sola vez: lo validado no cambia");
    }
    exigirEnvioValidable({
      tipo: fila.tipo,
      destino: fila.destino,
      enviadaEn: fila.enviada_en ? new Date(fila.enviada_en) : null,
      registradoEn: new Date(fila.registrado_en),
      evidencias: evidencias.length,
    });
    const reloj = await trx
      .selectFrom("sucesos.relojes_del_suceso")
      .select(["id", "vence", "cumplido_en", "a_validar_en"])
      .where("suceso_id", "=", sucesoId)
      .where("clave", "=", "hecho_relevante")
      .forUpdate()
      .executeTakeFirst();
    const cerradoPorRechazo = await algunEnvioRechazado(trx, sucesoId);
    if (!reloj || (!reloj.a_validar_en && !cerradoPorRechazo)) {
      throw conflicto(
        "El envío no está a validar",
        "El reloj ya cumple a la hora del registro, o falta la evidencia del envío a otro destino",
      );
    }
    const fundamento = validarFundamentoDeLaDecision(entrada.fundamento);
    // Ley 25.326 y SO-001 IV.3.1.4: el fundamento lo leen usuarios sin el rol de datos reservados (los cargos del
    // concesionario y la CNRT, `veElFundamento`), así que no lleva los datos reservados del suceso.
    if (
      contieneDatosReservadosEnLaComunicacion(
        fundamento,
        await datosReservados(trx, sucesoId),
        datosPublicosDeLaComunicacion("hecho_relevante", { numero: suceso.numero, km: Number(suceso.km) }),
      )
    ) {
      throw new ErrorDeDominio({
        codigo: "datos-reservados",
        titulo: "El fundamento lleva datos personales reservados",
        detalle: "Los datos de terceros, víctimas y personal son reservados (Ley 25.326): sacalos del fundamento",
        errores: [
          { campo: "fundamento", mensaje: "Contiene un nombre, documento, legajo o contacto reservado del suceso" },
        ],
      });
    }

    const ahora = ahoraDe(deps);
    const validacionId = nuevoId("vdc");
    await sinDuplicado(
      trx
        .insertInto("sucesos.validaciones_de_comunicacion")
        .values({
          id: validacionId,
          suceso_id: sucesoId,
          comunicacion_id: comunicacionId,
          decision: entrada.decision,
          fundamento,
          cargo_ocupado: cargoOcupado,
          decidida_por: actor,
          decidida_en: ahora,
          conservar_hasta: conservarDe(deps),
        })
        .execute(),
      "Ese envío ya se validó",
    );

    const vence = new Date(reloj.vence);
    const envios = await visibles(
      trx,
      usuario,
      await consultaDeComunicaciones(trx)
        .where("c.suceso_id", "=", sucesoId)
        .where("c.tipo", "=", "hecho_relevante")
        .execute(),
    );
    const decidida = envios.find((e) => e.visible.id === comunicacionId)?.visible;
    if (!decidida?.validacion || !decidida.destino) throw noEncontrado(COMUNICACION, comunicacionId);
    const { validacion, destino } = decidida;
    const resultado = cumplimientoTrasLaValidacion(
      envios.flatMap(({ visible: e }) =>
        e.destino && e.enviadaEn
          ? [
              {
                destino: e.destino,
                enviadaEn: new Date(e.enviadaEn),
                registradoEn: new Date(e.registradoEn),
                decision: e.validacion?.decision ?? null,
              },
            ]
          : [],
      ),
      vence,
    );
    // Contrato 24.3.1: con un destino ya rechazado el reloj está cerrado; esta decisión se registra y no lo mueve.
    const cumplimiento = reloj.a_validar_en ? resultado : null;
    await auditar<TablasDeSucesos>(trx, {
      actor,
      accion: "validar",
      recurso: recursoDeLaComunicacion(comunicacionId),
      antes: { comunicacionId, sucesoId, validacion: null },
      despues: {
        comunicacionId,
        sucesoId,
        destino,
        enviadaEn: decidida.enviadaEn,
        // Contrato 24.3.1: ni el texto del fundamento ni su huella (como en `personas.ts`), porque la exportación
        // completa lleva la auditoría también sin los reservados (ADR 0015). Está en la tabla, que es inalterable.
        validacion: {
          id: validacionId,
          decision: entrada.decision,
          fundamento: { reservado: true, tabla: "sucesos.validaciones_de_comunicacion" },
          cargoOcupado,
          decididaPor: actor,
          decididaEn: iso(ahora),
        },
      },
    });
    if (cumplimiento && reloj.a_validar_en) {
      await trx
        .updateTable("sucesos.relojes_del_suceso")
        .set({ cumplido_en: cumplimiento.cumplidoEn, a_validar_en: null, actualizado_en: sql<Date>`now()` })
        .where("id", "=", reloj.id)
        .execute();
      await registrarCumplimiento(trx, deps, {
        sucesoId,
        relojId: reloj.id,
        ...cumplimiento,
        tipo: "hecho_relevante",
        actor,
        ahora,
      });
      await auditar<TablasDeSucesos>(trx, {
        actor,
        accion: "validar",
        recurso: recursoDelReloj(reloj.id),
        antes: {
          sucesoId,
          clave: "hecho_relevante",
          cumplidoEn: reloj.cumplido_en ? iso(reloj.cumplido_en) : null,
          aValidarEn: iso(reloj.a_validar_en),
        },
        despues: {
          sucesoId,
          clave: "hecho_relevante",
          cumplidoEn: iso(cumplimiento.cumplidoEn),
          aValidarEn: null,
          motivo: cumplimiento.motivo,
          comunicacionId,
        },
      });
    }
    const trasLaValidacion: RelojTrasLaValidacion = {
      vence: iso(vence),
      cumplidoEn: resultado ? iso(resultado.cumplidoEn) : null,
      enPlazo: resultado ? resultado.cumplidoEn.getTime() <= vence.getTime() : null,
      aValidarEn: resultado || !reloj.a_validar_en ? null : iso(reloj.a_validar_en),
    };
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.comunicacionValidada,
      datos: {
        ...recursoDe(suceso),
        comunicacionId,
        tipo: fila.tipo,
        destino,
        decision: validacion.decision,
        decididaEn: validacion.decididaEn,
        ...trasLaValidacion,
      },
    });
    return { comunicacion: decidida, reloj: trasLaValidacion };
  });
}
