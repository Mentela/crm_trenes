// Emisión del parte diario y del registro semestral, y constancia de su envío a la CNRT (T1-72; REQ-SUC-014, REQ-SUC-015
// y REQ-SUC-018; técnico 8.4.1; contrato 7.6.5.1; SO-PE-001 V.1.5, V.1.12 y formulario /01).
//
// - Emitir: se lee todo el período de una sola foto de la base, sin páginas ni topes, y `@crm/informes` guarda los datos
//   (JSON canónico) y el PDF. Uno por empresa, línea, período, versión de plantilla y corte: pedirlo de nuevo devuelve el
//   mismo, aunque los sucesos hayan cambiado; una corrección sale con otro corte. Nada emitido se modifica ni se borra.
// - Reservar a mano: quien emite marca la causa o la medida que nombra a alguien que el filtro no reconoce, con un motivo
//   (T1-494; `reservasAMano.ts`). La CNRT ve que se reservó a mano, sin el motivo ni quién. Si otra causa u otra medida del
//   documento dice lo mismo que una reservada, de la empresa que sea, no se emite hasta que alguien lo decida (T1-559).
// - Enviar: el sistema no manda nada. Una persona anota que lo mandó, con la hora, el canal, a quién y la constancia. Si el
//   documento lleva en claro un texto reservado a mano, tiene que confirmarlo con un motivo (T1-494).
// - Validar: un envío cargado tarde con una hora declarada en plazo la aprueba o rechaza otra persona, como el hecho
//   relevante (`plan/decisiones.md`, 2026-12-18; T1-358). Anulado el que se rechazó, uno nuevo se valida una vez más (T1-474).
// - Anular: un envío cargado por error, o que rebotó, deja de contar con una causa de una lista y un motivo escrito, y queda
//   en el historial (T1-452, T1-474).
//
// Autorización (contrato 7.2.10.2): el documento lleva todos los sucesos de la línea, sea cual sea la empresa que los cargó
// (técnico 8.4.1); el suyo es el concesionario obligado. Lo lee quien ve todas las empresas y la línea entera; los demás
// reciben 404. Lo emite solo quien las ve todas: con menos saldría incompleto, y responde 403. Emitir, registrar el envío,
// validarlo y anularlo son del concesionario de esa empresa (contrato 7.6.5.1). La CNRT lee el documento y sus envíos, con la
// causa de una anulación, y sin a quién se mandó, la constancia, el motivo escrito ni quién anuló (Ley 25.326, art. 4). Sin
// un envío registrado, o con todos anulados porque nunca se mandó, lo ve solo el concesionario: a los demás, 404 y fuera del
// listado (`documentosEnviados.ts`). De un envío anulado así ven que se registró y que se anuló, sin nada que lo nombre (T1-633).
import { type ArchivoLeido, type TipoArchivo, validarArchivo } from "@crm/archivos";
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import {
  type Alcance,
  type CargoOcupado,
  exigir,
  rolesDelConcesionarioValidos,
  SIN_RESTRICCION,
  textoDeCargo,
  tieneRol,
  type Usuario,
} from "@crm/identidad";
import { crearInformes, type Informes, type RegistroDePlantillas, type Verificacion } from "@crm/informes";
import { ErrorDeDominio, esIdDe, noEncontrado, nuevoId, prohibido } from "@crm/nucleo";
import { fechaCivilAR, finDelDiaAR, sumarDias } from "@crm/plazos";
import {
  type DatosDocumentoEnviadoALaCnrt,
  type DatosDocumentoParaLaCnrtEmitido,
  type DatosEnvioALaCnrtAnulado,
  type DatosEnvioALaCnrtValidado,
  EVENTOS_DE_SUCESOS,
} from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { contieneDatosReservadosEnLaComunicacion, exigirInstanteConZona } from "../dominio/comunicaciones.ts";
import { validarQuienFirma } from "../dominio/expediente.ts";
import { MARCA_DE_RESERVADO } from "../dominio/exportacion.ts";
import { LINEAS_DE_LA_CONCESION, type LineaDeLaConcesion, lineaDeLaConcesion } from "../dominio/lineas.ts";
import { type DocumentoRemitido, seRemiteElParte } from "../dominio/parteYRegistro.ts";
import {
  type DatosDelRegistroEmitido,
  PLANTILLA_DEL_DOCUMENTO,
  PLANTILLAS_A_LA_CNRT,
} from "../dominio/plantillasALaCnrt.ts";
import {
  type CausaDeAnulacion,
  cumplimientoDeLaRemision,
  datosDelParteEmitido,
  datosDelRegistroEmitido,
  type EnvioRegistrado,
  type EstadoDeLaRemision,
  enviosAValidar,
  type TextoReservado,
  validarCausaDeLaAnulacion,
  validarEnvioDelDocumento,
  validarMotivoDeLaAnulacion,
} from "../dominio/remisionALaCnrt.ts";
import {
  type ConfirmacionEnClaro,
  exigirConfirmacionEnClaro,
  exigirCopiasDecididas,
  exigirLasMismasReservas,
  exigirLoReservadoAntes,
  huellaDelTexto,
  medidasEnClaro,
  type PedidoDeReserva,
  type Reserva,
  reservasDelDocumento,
  type TextoEnClaro,
  textosEnClaro,
  validarReservas,
} from "../dominio/reservasAMano.ts";
import {
  type DecisionSobreElEnvio,
  exigirOtroValidador,
  validarFundamentoDeLaDecision,
  veElFundamento,
} from "../dominio/validacionDeEnvio.ts";
import { datosReservadosDe, personasReservadasDe } from "./avisos.ts";
import {
  actorDe,
  ahoraDe,
  condicionDe,
  conservarDe,
  type Db,
  enFoto,
  iso,
  limiteDeListado,
  sinDuplicado,
  type Trx,
  veTodasLasEmpresas,
} from "./comun.ts";
import {
  type EnvioAnuladoSinDocumento,
  enviadoOVisible,
  enviosAnuladosSinDocumento,
  veLoEmitidoSinEnviar,
} from "./documentosEnviados.ts";
import { almacenDeEvidencias } from "./evidencias.ts";
import { guardarHuellas } from "./huellasDeLaAuditoria.ts";
import { emitirConRegistro } from "./informes.ts";
import {
  corteDelRegistro,
  diaDelParte,
  filasParaEmitir,
  invalido,
  parteParaEmitir,
  relojDelSemestre,
  semestrePedido,
} from "./parteYRegistro.ts";
import {
  bloquearReservas,
  guardarReservas,
  origenesDe,
  reservasAnteriores,
  reservasDeUnDocumento,
  textosReservadosAMano,
} from "./reservasAMano.ts";
import type { DependenciasDeSucesos } from "./sucesos.ts";
import { guardarMotivoDeEnvioEnClaro } from "./textosDeLaAuditoria.ts";

export type PedidoDeDocumento = {
  tipo: DocumentoRemitido;
  linea: string;
  /** El día del parte (`AAAA-MM-DD`) o el número del semestre del registro, como texto. */
  periodo: string;
  /** Instante ISO 8601 con zona: lo cargado hasta ahí. Desde el fin del período y no posterior a ahora. */
  corte: string;
  /** Las causas y las medidas que tienen que salir reservadas aunque el filtro no las reconozca (Ley 25.326; T1-494). */
  reservas?: PedidoDeReserva[];
};

export type EnvioDelDocumentoALaCnrt = {
  id: string;
  documentoId: string;
  huella: string;
  enviadoEn: string;
  registradoEn: string;
  canal: string;
  /** Null para quien no es del concesionario de la empresa (Ley 25.326, art. 4). */
  destinatario: string | null;
  constancia: string | null;
  registradoPor: string | null;
  archivo: { huella: string; tipo: string } | null;
  /** La hora declarada en plazo la tiene que decidir otra persona. */
  aValidar: boolean;
  /** Está a validar y lo puede decidir quien pregunta (`exigirQuienValida`). */
  puedeValidar: boolean;
  validacion: { id: string; decision: DecisionSobreElEnvio; decididaEn: string; fundamento: string | null } | null;
  /**
   * Con el envío a validar, el rechazo del período que lo precede: hay que nombrarlo al decidir. Con el envío ya decidido, el
   * que nombró esa decisión (T1-474). El fundamento, con la misma regla que el de `validacion`.
   */
  rechazoAnterior: {
    id: string;
    /** Null, como `documentoId`, si quien mira no ve ese documento porque nunca se mandó (T1-553). */
    envioId: string | null;
    documentoId: string | null;
    decididaEn: string;
    fundamento: string | null;
  } | null;
  /**
   * Si se anuló: no cuenta para la remisión. La causa la ve quien ve el documento (null: anulado antes de que se pidiera);
   * el motivo y quién, null para quien no es del concesionario de la empresa.
   */
  anulacion: {
    id: string;
    anuladoEn: string;
    causa: CausaDeAnulacion | null;
    anuladoPor: string | null;
    motivo: string | null;
  } | null;
};

export type RemisionDelPeriodo = {
  vence: string;
  estado: EstadoDeLaRemision;
  cumplidaEn: string | null;
  aValidarEn: string | null;
};

export type DocumentoALaCnrt = {
  id: string;
  empresa: string;
  linea: string;
  tipo: DocumentoRemitido;
  periodo: string;
  plantilla: string;
  version: number;
  corte: string;
  /** SHA-256 del PDF. */
  huella: string;
  sucesos: number;
  /** Los textos libres que salieron «[reservado]»: revisalos antes de enviarlo (Ley 25.326; contrato 24). */
  textosReservados: TextoReservado[];
  emitidoEn: string;
  emitidoPor: string | null;
  /** Cómo está la remisión de su período, con todos los envíos del período. */
  remision: RemisionDelPeriodo;
};

export type DocumentoConEnvios = DocumentoALaCnrt & { envios: EnvioDelDocumentoALaCnrt[] };

export type FiltroDeDocumentos = {
  tipo?: DocumentoRemitido;
  linea?: string;
  periodo?: string;
  despuesDe?: string;
  limite?: number;
};

export type NuevoEnvioDelDocumento = {
  /** La huella del PDF que se mandó: tiene que ser la del documento emitido. */
  huella: string;
  enviadoEn: string;
  canal: string;
  destinatario: string;
  constancia: string;
  archivo?: { tipo: string; contenido: Uint8Array } | null;
  /** El documento lleva en claro un texto reservado a mano y ya se mandó así: por qué (Ley 25.326; T1-494). */
  confirmaEnClaro?: ConfirmacionEnClaro;
};

/**
 * Documentos de una empresa, línea, tipo y período, con todas sus versiones y cortes. Es de operación (el pliego no fija
 * número) y holgado: cada rectificación es uno. Corta al cliente que reintenta con el corte en «ahora», porque cada corte
 * distinto deja otro PDF en un almacén que no se vacía.
 */
export const DOCUMENTOS_MAXIMOS_POR_PERIODO = 50;

/** Envíos de un documento. Es de operación (el pliego no fija número): el almacén con bloqueo no se vacía. */
export const ENVIOS_MAXIMOS_POR_DOCUMENTO = 50;

/**
 * Tamaño del archivo que prueba un envío: un acuse o un correo en PDF. Entra en base64 en el cuerpo común de la API (1 MiB):
 * una ruta de cuerpo grande suma además el tope de `apps/api` (T1-319).
 */
export const TAMANO_MAXIMO_DEL_ACUSE = 700 * 1024;

const DOCUMENTO = "Documento para la CNRT";
const ENVIO = "Envío a la CNRT";
const recursoDelDocumento = (id: string) => `sucesos.documento-a-la-cnrt/${id}`;
const recursoDelEnvio = (id: string) => `sucesos.envio-a-la-cnrt/${id}`;
const EXTENSIONES: Record<TipoArchivo, string> = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf" };
const TIPOS_DE_ARCHIVO = Object.keys(EXTENSIONES) as TipoArchivo[];

const conflicto = (codigo: string, titulo: string, detalle: string) =>
  new ErrorDeDominio({ codigo, titulo, estado: 409, detalle });

const informesDe = (deps: DependenciasDeSucesos, plantillas: RegistroDePlantillas): Informes =>
  crearInformes({
    db: deps.db,
    almacen: almacenDeEvidencias(deps),
    plantillas,
    ...(deps.reloj ? { reloj: deps.reloj } : {}),
  });

// --- Autorización ---------------------------------------------------------------------------------------------------

type DeUnaLinea = { empresa: string; linea: string };

/** Concesionario de la empresa del documento, sin otro rol que lo vede: el obligado a remitirlo (contrato 7.6.5.1). */
const esDelConcesionario = (usuario: Usuario, empresa: string) =>
  tieneRol(usuario, "concesionario") && rolesDelConcesionarioValidos(usuario) && usuario.empresa === empresa;

/**
 * Leer un documento o su envío: 404 a quien no ve la línea entera con los sucesos de todas las empresas, que es lo que
 * lleva. El recurso va sin ramal, así `exigir` ya deja fuera a quien está limitado a algunos.
 */
function exigirLectura(usuario: Usuario, recurso: DeUnaLinea & { tipo: string; id: string }) {
  exigir(usuario, "leer", recurso);
  if (!veTodasLasEmpresas(usuario.alcance)) throw noEncontrado(recurso.tipo, recurso.id);
}

/**
 * Emitir (técnico 8.4.1; contrato 24: incompleto cuenta como no presentado): el concesionario con todas las empresas y la
 * línea entera en su alcance. A uno limitado se le dice por qué, en lugar de un documento parcial; una línea que no ve, 404.
 */
function exigirEmision(usuario: Usuario, linea: string) {
  const conTodo: Alcance = { ...usuario.alcance, empresas: SIN_RESTRICCION, ramales: SIN_RESTRICCION };
  const recurso = { tipo: DOCUMENTO, id: linea, empresa: usuario.empresa, linea };
  exigirConcesionario({ ...usuario, alcance: conTodo }, recurso);
  if (!veTodasLasEmpresas(usuario.alcance)) {
    throw prohibido(
      "Lo emite quien ve los sucesos de todas las empresas en la línea entera: con tu alcance saldría incompleto, y " +
        "incompleto cuenta como no presentado (técnico 8.4.1; contrato 24)",
    );
  }
}

/** La línea entera (sin ramal): 404 si no la ve toda. Después, 403 a quien la ve y no es del concesionario. */
function exigirConcesionario(usuario: Usuario, recurso: DeUnaLinea & { tipo: string; id: string }) {
  exigir(usuario, "escribir", recurso);
  if (!esDelConcesionario(usuario, recurso.empresa)) {
    throw prohibido("Lo que se presenta a la CNRT es del concesionario obligado a remitirlo (contrato 7.6.5.1)");
  }
}

/**
 * Quién decide sobre un envío a validar, con el cargo que ocupa (contrato 24; anexo IV 5.5; ADR 0013): el concesionario que
 * es Jefe de UP de la línea y no registró el envío ni, tras un rechazo, el rechazado: quien declaró la hora rechazada no la
 * aprueba en el envío que cargó otra persona. 403 si no.
 */
function exigirQuienValida(usuario: Usuario, envio: FilaDeEnvio, rechazado?: FilaDeEnvio): CargoOcupado {
  const { id, empresa_id: empresa, linea } = envio;
  exigirConcesionario(usuario, { tipo: ENVIO, id, empresa, linea });
  const cargo = validarQuienFirma("jefe_up", usuario, { empresaDelSuceso: empresa, empresaOperadora: null, linea });
  const actor = actorDe(usuario);
  exigirOtroValidador(actor, { registradoPor: envio.registrado_por, evidencias: [] });
  if (rechazado?.registrado_por === actor) {
    throw prohibido("Tras un rechazo decide otra persona: tampoco quien registró el envío rechazado (contrato 24)");
  }
  return cargo;
}

/** La misma regla, dicha sin intentarlo: para que la pantalla no ofrezca lo que se va a rechazar. */
function puedeDecidir(usuario: Usuario, envio: FilaDeEnvio, rechazado?: FilaDeEnvio): boolean {
  try {
    exigirQuienValida(usuario, envio, rechazado);
    return true;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return false;
    throw error;
  }
}

// --- Lectura --------------------------------------------------------------------------------------------------------

/** Los documentos que el usuario puede ver según su envío (contrato 7.6.5.1). Falta el alcance, que mira cada lectura. */
const consultaDeDocumentos = (db: Db | Trx, usuario: Usuario) =>
  db
    .selectFrom("sucesos.documentos_a_la_cnrt as d")
    .where(enviadoOVisible(veLoEmitidoSinEnviar(usuario), sql.ref("d.id")))
    .select([
      "d.id",
      "d.empresa_id",
      "d.linea",
      "d.tipo",
      "d.periodo",
      "d.plantilla",
      "d.version_plantilla",
      "d.corte",
      "d.huella",
      "d.textos_reservados",
      "d.emitido_por",
      "d.emitido_en",
      sql<number>`jsonb_array_length(d.sucesos)`.as("sucesos"),
    ]);

type FilaDeDocumento = Awaited<ReturnType<ReturnType<typeof consultaDeDocumentos>["executeTakeFirstOrThrow"]>>;

const consultaDeEnvios = (db: Db | Trx) =>
  db
    .selectFrom("sucesos.envios_a_la_cnrt as e")
    .leftJoin("sucesos.validaciones_de_envio_a_la_cnrt as v", "v.envio_id", "e.id")
    .leftJoin("sucesos.anulaciones_de_envio_a_la_cnrt as a", "a.envio_id", "e.id")
    .select([
      "e.id",
      "e.empresa_id",
      "e.linea",
      "e.tipo",
      "e.periodo",
      "e.documento_id",
      "e.huella",
      "e.enviado_en",
      "e.registrado_en",
      "e.registrado_por",
      "e.canal",
      "e.destinatario",
      "e.constancia",
      "e.archivo_clave",
      "e.archivo_version",
      "e.archivo_huella",
      "e.archivo_tipo",
      "v.id as validacion_id",
      "v.decision",
      "v.fundamento",
      "v.decidida_por",
      "v.decidida_en",
      "v.rechazo_anterior_id",
      "a.id as anulacion_id",
      "a.causa",
      "a.motivo",
      "a.anulado_por",
      "a.anulado_en",
      /** Lo que ve quien no es del concesionario. */
      enviadoOVisible(false, sql.ref("e.documento_id")).as("documento_mandado"),
    ])
    .orderBy("e.registrado_en")
    .orderBy("e.id");

type FilaDeEnvio = Awaited<ReturnType<ReturnType<typeof consultaDeEnvios>["executeTakeFirstOrThrow"]>>;

type Periodo = { empresa_id: string; linea: string; tipo: DocumentoRemitido; periodo: string };

const enviosDelPeriodo = (db: Db | Trx, p: Periodo) =>
  consultaDeEnvios(db)
    .where("e.empresa_id", "=", p.empresa_id)
    .where("e.linea", "=", p.linea)
    .where("e.tipo", "=", p.tipo)
    .where("e.periodo", "=", p.periodo)
    .execute();

const claveDelPeriodo = (p: Periodo) => JSON.stringify([p.empresa_id, p.linea, p.tipo, p.periodo]);

const registrado = (e: FilaDeEnvio): EnvioRegistrado & { fila: FilaDeEnvio } => ({
  fila: e,
  enviadoEn: new Date(e.enviado_en),
  registradoEn: new Date(e.registrado_en),
  conArchivo: e.archivo_clave !== null,
  decision: e.decision,
  trasUnRechazo: e.rechazo_anterior_id !== null,
  anuladoEn: e.anulado_en && new Date(e.anulado_en),
});

/** SO-PE-001 V.1.12: el parte del día D vence al terminar D+1, como en `diasSinParte`; el registro, con su reloj. */
const venceEl = (deps: DependenciasDeSucesos, p: Periodo): Date =>
  p.tipo === "parte_diario"
    ? finDelDiaAR(sumarDias(p.periodo, 1))
    : relojDelSemestre(deps.concesion, semestrePedido(deps.concesion, Number(p.periodo))).vence;

function remisionDe(deps: DependenciasDeSucesos, p: Periodo, envios: readonly FilaDeEnvio[]): RemisionDelPeriodo {
  const vence = venceEl(deps, p);
  const { estado, cumplidaEn, aValidarEn } = cumplimientoDeLaRemision(envios.map(registrado), vence, ahoraDe(deps));
  return {
    vence: iso(vence),
    estado,
    cumplidaEn: cumplidaEn && iso(cumplidaEn),
    aValidarEn: aValidarEn && iso(aValidarEn),
  };
}

function documentoDe(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  f: FilaDeDocumento,
  delPeriodo: readonly FilaDeEnvio[],
): DocumentoALaCnrt {
  return {
    id: f.id,
    empresa: f.empresa_id,
    linea: f.linea,
    tipo: f.tipo,
    periodo: f.periodo,
    plantilla: f.plantilla,
    version: f.version_plantilla,
    corte: iso(f.corte),
    huella: f.huella,
    sucesos: Number(f.sucesos),
    textosReservados: f.textos_reservados,
    emitidoEn: iso(f.emitido_en),
    emitidoPor: esDelConcesionario(usuario, f.empresa_id) ? f.emitido_por : null,
    remision: remisionDe(deps, f, delPeriodo),
  };
}

function envioDe(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  e: FilaDeEnvio,
  delPeriodo: readonly FilaDeEnvio[],
): EnvioDelDocumentoALaCnrt {
  const propio = esDelConcesionario(usuario, e.empresa_id);
  // El documento es de la línea entera: un cargo de un solo ramal no la cubre.
  const deLaLinea = { empresa: e.empresa_id, linea: e.linea, ramal: "" };
  const fundamentoDe = (f: FilaDeEnvio) =>
    f.decidida_por !== null && veElFundamento(actorDe(usuario), usuario, { decididaPor: f.decidida_por }, deLaLinea)
      ? f.fundamento
      : null;
  const remision = remisionDe(deps, e, delPeriodo);
  const aValidar =
    remision.estado === "a_validar" &&
    enviosAValidar(delPeriodo.map(registrado), new Date(remision.vence)).some(({ fila }) => fila.id === e.id);
  const rechazo = e.validacion_id
    ? delPeriodo.find((f) => f.validacion_id !== null && f.validacion_id === e.rechazo_anterior_id)
    : delPeriodo.find((f) => aValidar && f.decision === "rechazada");
  // Que hubo un rechazo lo ve quien ve este envío (contrato 24); de qué documento, solo quien ve ese documento (T1-553).
  const veElRechazado = veLoEmitidoSinEnviar(usuario) || rechazo?.documento_mandado === true;
  return {
    id: e.id,
    documentoId: e.documento_id,
    huella: e.huella,
    enviadoEn: iso(e.enviado_en),
    registradoEn: iso(e.registrado_en),
    canal: e.canal,
    destinatario: propio ? e.destinatario : null,
    constancia: propio ? e.constancia : null,
    registradoPor: propio ? e.registrado_por : null,
    archivo: e.archivo_huella && e.archivo_tipo ? { huella: e.archivo_huella, tipo: e.archivo_tipo } : null,
    aValidar,
    puedeValidar: aValidar && puedeDecidir(usuario, e, rechazo),
    validacion:
      e.validacion_id && e.decision && e.decidida_en
        ? {
            id: e.validacion_id,
            decision: e.decision,
            decididaEn: iso(e.decidida_en),
            fundamento: fundamentoDe(e),
          }
        : null,
    rechazoAnterior:
      rechazo?.validacion_id && rechazo.decidida_en
        ? {
            id: rechazo.validacion_id,
            envioId: veElRechazado ? rechazo.id : null,
            documentoId: veElRechazado ? rechazo.documento_id : null,
            decididaEn: iso(rechazo.decidida_en),
            fundamento: fundamentoDe(rechazo),
          }
        : null,
    anulacion:
      e.anulacion_id && e.anulado_en
        ? {
            id: e.anulacion_id,
            anuladoEn: iso(e.anulado_en),
            causa: e.causa,
            anuladoPor: propio ? e.anulado_por : null,
            motivo: propio ? e.motivo : null,
          }
        : null,
  };
}

/** El documento, si el usuario ve todo lo que lleva; si no, si no lo ve por no estar enviado o si no existe, el mismo 404. */
async function documentoVisible(db: Db | Trx, usuario: Usuario, id: string): Promise<FilaDeDocumento> {
  const fila = await consultaDeDocumentos(db, usuario).where("d.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(DOCUMENTO, id);
  exigirLectura(usuario, { tipo: DOCUMENTO, id, empresa: fila.empresa_id, linea: fila.linea });
  return fila;
}

/** El envío, si el usuario ve su documento; si no, el mismo 404 que si no existe. */
async function envioVisible(db: Db | Trx, usuario: Usuario, id: string): Promise<FilaDeEnvio> {
  const fila = await consultaDeEnvios(db)
    .where("e.id", "=", id)
    .where(enviadoOVisible(veLoEmitidoSinEnviar(usuario), sql.ref("e.documento_id")))
    .executeTakeFirst();
  if (!fila) throw noEncontrado(ENVIO, id);
  exigirLectura(usuario, { tipo: ENVIO, id, empresa: fila.empresa_id, linea: fila.linea });
  return fila;
}

/** Un documento emitido, con sus envíos y cómo está la remisión de su período. */
export async function leerDocumentoALaCnrt(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  id: string,
): Promise<DocumentoConEnvios> {
  const fila = await documentoVisible(deps.db, usuario, id);
  const delPeriodo = await enviosDelPeriodo(deps.db, fila);
  return {
    ...documentoDe(deps, usuario, fila, delPeriodo),
    envios: delPeriodo.filter((e) => e.documento_id === id).map((e) => envioDe(deps, usuario, e, delPeriodo)),
  };
}

const cursorDe = (f: FilaDeDocumento) => Buffer.from(`${iso(f.emitido_en)}|${f.id}`).toString("base64url");

/** La cota va entera en el cursor: seguir no depende de que exista ni de que se vea el documento que nombra. */
function leerCursor(cursor: string): { emitidoEn: Date; id: string } {
  const [en = "", id = "", ...resto] = Buffer.from(cursor, "base64url").toString("utf8").split("|");
  const emitidoEn = new Date(en);
  if (resto.length > 0 || Number.isNaN(emitidoEn.getTime()) || iso(emitidoEn) !== en || !esIdDe("inf", id)) {
    throw invalido("cursor-invalido", "Cursor inválido", "despuesDe", "Usá el `siguiente` de la página anterior", 400);
  }
  return { emitidoEn, id };
}

/**
 * Los documentos emitidos de las líneas que el usuario ve enteras y con todas las empresas, del más reciente al más viejo. A
 * quien no es del concesionario, solo los que constan como mandados (`enviadoOVisible`).
 */
export async function listarDocumentosALaCnrt(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  filtro: FiltroDeDocumentos,
): Promise<{ veTodasLasEmpresas: boolean; documentos: DocumentoALaCnrt[]; siguiente: string | null }> {
  const alcance = condicionDe(usuario, "leer", "d");
  // Contrato 7.2.10.2: quien está limitado a unas empresas o a unos ramales no ve ninguno. Se le dice que es por su
  // alcance, sin mirar si hay alguno: si no, una remisión vencida sin documentos no se distingue de una que no puede ver.
  if (!veTodasLasEmpresas(usuario.alcance)) return { veTodasLasEmpresas: false, documentos: [], siguiente: null };
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeDocumentos(deps.db, usuario)
    .where(alcance)
    .orderBy("d.emitido_en", "desc")
    .orderBy("d.id", "desc")
    .limit(limite + 1);
  if (filtro.tipo) consulta = consulta.where("d.tipo", "=", filtro.tipo);
  if (filtro.linea) consulta = consulta.where("d.linea", "=", filtro.linea);
  if (filtro.periodo) consulta = consulta.where("d.periodo", "=", filtro.periodo);
  if (filtro.despuesDe) {
    const { emitidoEn, id } = leerCursor(filtro.despuesDe);
    consulta = consulta.where(sql<boolean>`(d.emitido_en, d.id) < (${emitidoEn}::timestamptz, ${id}::text)`);
  }
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  const ultimo = pagina.at(-1);
  if (!ultimo) return { veTodasLasEmpresas: true, documentos: [], siguiente: null };
  const envios = await consultaDeEnvios(deps.db)
    .where((eb) =>
      eb.or(
        pagina.map((f) =>
          eb.and([
            eb("e.empresa_id", "=", f.empresa_id),
            eb("e.linea", "=", f.linea),
            eb("e.tipo", "=", f.tipo),
            eb("e.periodo", "=", f.periodo),
          ]),
        ),
      ),
    )
    .execute();
  const porPeriodo = Map.groupBy(envios, claveDelPeriodo);
  return {
    veTodasLasEmpresas: true,
    documentos: pagina.map((f) => documentoDe(deps, usuario, f, porPeriodo.get(claveDelPeriodo(f)) ?? [])),
    siguiente: filas.length > limite ? cursorDe(ultimo) : null,
  };
}

export type PeriodoRemitido = Pick<EnvioAnuladoSinDocumento, "tipo" | "linea" | "periodo">;

/**
 * Los envíos anulados de una línea, tipo y período cuyo documento el usuario no ve (T1-633), con el alcance del listado de
 * documentos. Van todos, sin páginas: los topes por período y por documento los acotan, y un cursor llevaría un id.
 */
export async function listarEnviosAnulados(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  periodo: PeriodoRemitido,
): Promise<{ veTodasLasEmpresas: boolean; envios: EnvioAnuladoSinDocumento[] }> {
  const envios = await enviosAnuladosSinDocumento(deps.db, usuario, periodo);
  return { veTodasLasEmpresas: veTodasLasEmpresas(usuario.alcance), envios };
}

/** El PDF tal como quedó guardado (el almacén comprueba su huella al leerlo). */
export async function pdfDelDocumentoALaCnrt(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  id: string,
): Promise<Uint8Array> {
  const documento = await documentoVisible(deps.db, usuario, id);
  const informe = await informesDe(deps, PLANTILLAS_A_LA_CNRT).obtener({ empresa: documento.empresa_id, id });
  return (await almacenDeEvidencias(deps).leer(informe.archivo)).contenido;
}

/**
 * Regenera el documento con su versión de la plantilla, su corte y los datos guardados al emitirlo, y compara las huellas
 * con el PDF guardado (REQ-SUC-014 y REQ-SUC-015): no relee los sucesos, que pueden haber cambiado.
 */
export async function verificarDocumentoALaCnrt(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  id: string,
  plantillas: RegistroDePlantillas = PLANTILLAS_A_LA_CNRT,
): Promise<Verificacion> {
  const documento = await documentoVisible(deps.db, usuario, id);
  return informesDe(deps, plantillas).verificar({ empresa: documento.empresa_id, id });
}

// --- Emisión --------------------------------------------------------------------------------------------------------

/** Otra emisión del mismo período, versión y corte confirmó primero: esta se deshace entera y vale la otra. */
class YaEmitido extends Error {}

type PeriodoPedido =
  | { tipo: "parte_diario"; periodo: string; fin: Date }
  | { tipo: "registro_semestral"; periodo: string; fin: Date; semestre: ReturnType<typeof semestrePedido> };

function periodoPedido(deps: DependenciasDeSucesos, pedido: PedidoDeDocumento): PeriodoPedido {
  if (pedido.tipo === "parte_diario") {
    const dia = diaDelParte(deps, pedido.periodo);
    if (!seRemiteElParte(deps.concesion.tomaDePosesion, dia)) {
      throw invalido("dia-anterior-a-la-concesion", "Día inválido", "periodo", "Es anterior a la toma de posesión");
    }
    return { tipo: pedido.tipo, periodo: dia, fin: finDelDiaAR(dia) };
  }
  const semestre = semestrePedido(deps.concesion, /^[1-9]\d{0,2}$/.test(pedido.periodo) ? Number(pedido.periodo) : 0);
  return { tipo: pedido.tipo, periodo: String(semestre.numero), fin: semestre.fin, semestre };
}

/** Un documento inalterable no puede nombrar una línea que no existe: diría «Sin novedades» de ella (contrato 24). */
function lineaPedida(id: string): LineaDeLaConcesion {
  const linea = lineaDeLaConcesion(id);
  if (linea) return linea;
  const validas = LINEAS_DE_LA_CONCESION.map((l) => l.id).join(", ");
  throw invalido("linea-fuera-de-la-concesion", "La línea no es de la concesión", "linea", `Son: ${validas}`);
}

async function documentosDelPeriodo(db: Db | Trx, p: Periodo): Promise<number> {
  const { cantidad } = await db
    .selectFrom("sucesos.documentos_a_la_cnrt")
    .select(sql<number>`count(*)::int`.as("cantidad"))
    .where("empresa_id", "=", p.empresa_id)
    .where("linea", "=", p.linea)
    .where("tipo", "=", p.tipo)
    .where("periodo", "=", p.periodo)
    .executeTakeFirstOrThrow();
  return cantidad;
}

const demasiadosDocumentos = () =>
  conflicto(
    "demasiados-documentos",
    "El período ya tiene demasiados documentos emitidos",
    `El tope es ${DOCUMENTOS_MAXIMOS_POR_PERIODO} por línea, tipo y período: usá uno de los ya emitidos`,
  );

/** Lo que lleva el documento, leído de una sola foto de la base. */
const leerContenido = (
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  empresa: string,
  { id: linea, nombre }: LineaDeLaConcesion,
  periodo: PeriodoPedido,
  corte: Date,
  marcas: readonly Reserva[],
) =>
  enFoto(deps, async (trx) => {
    const encabezado = { empresa, linea: nombre, corte, leidoEn: ahoraDe(deps) };
    if (periodo.tipo === "parte_diario") {
      const pedido = { dia: periodo.periodo, linea, cargadoHasta: corte };
      const { parte, empresaDe } = await parteParaEmitir(trx, usuario, pedido);
      const sucesos = [...parte.novedadesDelDia, ...parte.novedadesAnteriores].map((n) => n.sucesoId);
      const datos = datosDelParteEmitido(parte, { ...encabezado, empresaDe });
      return { datos, sucesos, reservados: [], reservas: [], exigirDecididos: async () => {} };
    }
    const { semestre } = periodo;
    const filas = await filasParaEmitir(trx, usuario, { semestre, linea, corte });
    const sucesos = filas.map((f) => f.sucesoId);
    const { numero, desde, hasta } = semestre;
    // De la misma foto que los textos: lo que se comprueba es lo que se emite.
    const reservas = reservasDelDocumento(marcas, filas, await origenesDe(trx, marcas));
    const { datos, reservados, enClaro } = datosDelRegistroEmitido(filas, {
      ...encabezado,
      semestre: { numero, desde, hasta },
      personasDe: await personasReservadasDe(trx, sucesos),
      reservas,
    });
    /** Con lo que lleva este documento y lo reservado hasta ahora, sea de la empresa que sea (T1-559). */
    const exigirDecididos = async (db: Trx) => {
      const anteriores = await reservasAnteriores(db);
      exigirLoReservadoAntes(marcas, filas, anteriores, empresa);
      exigirCopiasDecididas(marcas, enClaro, anteriores, empresa);
    };
    await exigirDecididos(trx);
    return { datos, sucesos, reservados, reservas, exigirDecididos };
  });

/**
 * Emite el parte de un día o el registro de un semestre ya terminados (contrato 24: incompleto cuenta como no presentado),
 * con lo cargado hasta el corte. `nuevo: false` si ya estaba emitido con esa versión y ese corte. La emisión, las reservas a
 * mano, su auditoría y su evento confirman juntos.
 */
export async function emitirDocumentoALaCnrt(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  pedido: PedidoDeDocumento,
  plantillas: RegistroDePlantillas = PLANTILLAS_A_LA_CNRT,
): Promise<DocumentoConEnvios & { nuevo: boolean }> {
  const deLaLinea = { empresa: usuario.empresa, linea: pedido.linea };
  exigirEmision(usuario, pedido.linea);
  const linea = lineaPedida(pedido.linea);
  const marcas = validarReservas(pedido.tipo, pedido.reservas);
  const periodo = periodoPedido(deps, pedido);
  const corte = corteDelRegistro(deps, pedido.corte);
  if (corte.getTime() < periodo.fin.getTime()) {
    // En hora argentina y al minuto, como se carga el corte en la pantalla.
    const desde = sumarDias(fechaCivilAR(periodo.fin), 1).split("-").reverse().join("/");
    throw invalido(
      "periodo-sin-terminar",
      "El período no terminó a la fecha de corte",
      "corte",
      `Tiene que ser desde el ${desde} 00:00, hora argentina: antes, el documento saldría incompleto`,
    );
  }
  const plantilla = PLANTILLA_DEL_DOCUMENTO[periodo.tipo];
  const { version } = plantillas.obtener(plantilla);
  const delPeriodo = {
    empresa_id: deLaLinea.empresa,
    linea: deLaLinea.linea,
    tipo: periodo.tipo,
    periodo: periodo.periodo,
  };
  const yaEmitido = () =>
    deps.db
      .selectFrom("sucesos.documentos_a_la_cnrt")
      .select("id")
      .where("empresa_id", "=", deLaLinea.empresa)
      .where("linea", "=", deLaLinea.linea)
      .where("tipo", "=", periodo.tipo)
      .where("periodo", "=", periodo.periodo)
      .where("version_plantilla", "=", version)
      .where("corte", "=", corte)
      .executeTakeFirst();
  // Se cuenta antes de buscar el ya emitido: si otra emisión de este corte ocupa ahora el último lugar, se devuelve esa.
  const lleno = (await documentosDelPeriodo(deps.db, delPeriodo)) >= DOCUMENTOS_MAXIMOS_POR_PERIODO;
  const existente = await yaEmitido();
  const elYaEmitido = async (id: string) => {
    exigirLasMismasReservas(marcas, await reservasDeUnDocumento(deps.db, id));
    return { ...(await leerDocumentoALaCnrt(deps, usuario, id)), nuevo: false };
  };
  if (existente) return elYaEmitido(existente.id);
  if (lleno) throw demasiadosDocumentos();

  const informes = informesDe(deps, plantillas);
  const { datos, sucesos, reservados, reservas, exigirDecididos } = await leerContenido(
    deps,
    usuario,
    deLaLinea.empresa,
    linea,
    periodo,
    corte,
    marcas,
  );
  try {
    const { id, nuevo } = await emitirConRegistro(
      { db: deps.db, conservarHasta: conservarDe(deps) },
      informes,
      { ...deLaLinea, plantilla, version, corte, datos },
      async (trx, informe) => {
        await bloquearPeriodo(trx, delPeriodo);
        const fila = await trx
          .insertInto("sucesos.documentos_a_la_cnrt")
          .values({
            id: informe.id,
            ...delPeriodo,
            plantilla,
            version_plantilla: version,
            corte,
            huella: informe.huella,
            sucesos: JSON.stringify(sucesos),
            textos_reservados: JSON.stringify(reservados),
            emitido_por: actorDe(usuario),
            emitido_en: informe.emitidoEn,
            conservar_hasta: conservarDe(deps),
          })
          .onConflict((c) => c.constraint("un_documento_por_version_y_corte").doNothing())
          .returning("id")
          .executeTakeFirst();
        if (!fila) throw new YaEmitido();
        // Con el período bloqueado y esta fila ya contada: dos emisiones a la vez no pasan el tope.
        if ((await documentosDelPeriodo(trx, delPeriodo)) > DOCUMENTOS_MAXIMOS_POR_PERIODO)
          throw demasiadosDocumentos();
        // Otra vez, con el turno de las reservas: otra emisión, de cualquier línea o empresa, pudo reservar un texto después de la
        // lectura. El parte no lleva textos: no espera.
        if (periodo.tipo === "registro_semestral") await bloquearReservas(trx);
        await exigirDecididos(trx);
        const evento: DatosDocumentoParaLaCnrtEmitido = {
          documentoId: informe.id,
          empresaId: deLaLinea.empresa,
          linea: deLaLinea.linea,
          documento: periodo.tipo,
          periodo: periodo.periodo,
          plantilla,
          version,
          corte: iso(corte),
          huella: informe.huella,
          sucesos: sucesos.length,
          emitidoEn: iso(informe.emitidoEn),
        };
        const registro = { actor: actorDe(usuario), recurso: recursoDelDocumento(informe.id) };
        const deLasReservas = await guardarReservas(
          trx,
          { id: informe.id, ...deLaLinea },
          { ...registro, conservarHasta: conservarDe(deps), en: informe.emitidoEn },
          reservas,
        );
        // Ley 25.326, art. 4: el registro semestral lleva causas y medidas escritas a mano, y con la huella de sus datos se
        // puede probar un nombre (T1-501). El parte no lleva textos: su huella queda. La del PDF también: prueba qué se mandó.
        const deLosDatos =
          periodo.tipo === "registro_semestral"
            ? await guardarHuellas(
                trx,
                { ...registro, conservarHasta: conservarDe(deps) },
                { datos: informe.huellaDatos, ...deLasReservas.huellas },
              )
            : { huellaDatos: informe.huellaDatos };
        await auditar<TablasDeSucesos>(trx, {
          ...registro,
          accion: "emitir",
          despues: { ...evento, ...deLosDatos, ...deLasReservas.auditado, textosReservados: reservados.length },
        });
        await publicar(trx, { ...EVENTOS_DE_SUCESOS.documentoParaLaCnrtEmitido, datos: evento });
      },
    );
    // `nuevo: false` si otra emisión idéntica ganó la carrera dentro de `emitir`.
    return nuevo ? { ...(await leerDocumentoALaCnrt(deps, usuario, id)), nuevo } : elYaEmitido(id);
  } catch (error) {
    if (!(error instanceof YaEmitido)) throw error;
    const ganador = await yaEmitido();
    if (!ganador) throw error;
    return elYaEmitido(ganador.id);
  }
}

// --- Envío ----------------------------------------------------------------------------------------------------------

/** Serializa las emisiones, los envíos, las validaciones y las anulaciones de un período: cada uno decide con los anteriores a la vista. */
const bloquearPeriodo = (trx: Trx, p: Periodo) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`sucesos.a-la-cnrt:${claveDelPeriodo(p)}`}, 0))`.execute(trx);

/** Uno anulado no cuenta: el mismo envío se puede volver a registrar bien. */
async function exigirEnvioNuevo(
  db: Db | Trx,
  envio: { documentoId: string; enviadoEn: Date; canal: string; destinatario: string },
) {
  const repetido = await db
    .selectFrom("sucesos.envios_a_la_cnrt as e")
    .leftJoin("sucesos.anulaciones_de_envio_a_la_cnrt as a", "a.envio_id", "e.id")
    .select("e.id")
    .where("e.documento_id", "=", envio.documentoId)
    .where("e.enviado_en", "=", envio.enviadoEn)
    .where("e.canal", "=", envio.canal)
    .where("e.destinatario", "=", envio.destinatario)
    .where("a.id", "is", null)
    .executeTakeFirst();
  if (repetido) {
    throw conflicto(
      "envio-ya-registrado",
      "Ese envío ya está registrado",
      "El mismo documento, a la misma hora, por el mismo canal y al mismo destinatario",
    );
  }
}

/** Cuenta también los anulados: su archivo sigue en el almacén. */
async function exigirCupo(db: Db | Trx, documentoId: string) {
  const { cantidad } = await db
    .selectFrom("sucesos.envios_a_la_cnrt")
    .select(sql<number>`count(*)::int`.as("cantidad"))
    .where("documento_id", "=", documentoId)
    .executeTakeFirstOrThrow();
  if (cantidad >= ENVIOS_MAXIMOS_POR_DOCUMENTO) {
    throw conflicto(
      "demasiados-envios",
      "El documento ya tiene demasiados envíos",
      `El tope es ${ENVIOS_MAXIMOS_POR_DOCUMENTO} por documento`,
    );
  }
}

/** Corta `verificar` cuando ya leyó los datos: sin generar el PDF ni ir al almacén. */
class DatosLeidos extends Error {
  readonly datos: DatosDelRegistroEmitido;
  constructor(datos: DatosDelRegistroEmitido) {
    super("Datos leídos");
    this.datos = datos;
  }
}

/**
 * Los datos con los que se emitió un registro semestral. Son de `@crm/informes`, que los guarda y no los devuelve, pero se los
 * da a la plantilla para regenerar el documento: se leen ahí, con su versión.
 */
async function datosDelRegistroYaEmitido(deps: DependenciasDeSucesos, db: Db | Trx, d: FilaDeDocumento) {
  const plantillas: RegistroDePlantillas = {
    ...PLANTILLAS_A_LA_CNRT,
    obtener(id, version) {
      const plantilla = PLANTILLAS_A_LA_CNRT.obtener(id, version);
      return {
        ...plantilla,
        validar(datos) {
          throw new DatosLeidos(plantilla.validar(datos) as DatosDelRegistroEmitido);
        },
      };
    },
  };
  try {
    await informesDe({ ...deps, db }, plantillas).verificar({ empresa: d.empresa_id, id: d.id });
  } catch (error) {
    if (error instanceof DatosLeidos) return error.datos;
    throw error;
  }
  throw new Error(`No se leyeron los datos de ${d.id}`);
}

/**
 * Los textos que el documento lleva en claro y hoy están reservados a mano, ahí o en otro lugar que dice lo mismo, por la
 * empresa que sea (Ley 25.326, art. 4; T1-559). El parte no lleva textos.
 */
async function textosReservadosEnClaro(
  deps: DependenciasDeSucesos,
  db: Db | Trx,
  documento: FilaDeDocumento,
): Promise<TextoEnClaro[]> {
  if (documento.tipo === "parte_diario") return [];
  const decisiones = await reservasAnteriores(db);
  if (decisiones.every((d) => d.enClaro)) return [];
  const { sucesos } = await db
    .selectFrom("sucesos.documentos_a_la_cnrt")
    .select("sucesos")
    .where("id", "=", documento.id)
    .executeTakeFirstOrThrow();
  const { filas } = await datosDelRegistroYaEmitido(deps, db, documento);
  if (sucesos.length === 0) return [];
  const informes = await db
    .selectFrom("sucesos.informes_de_investigacion")
    .select(["id", "suceso_id"])
    .where("suceso_id", "=", sql<string>`any(${sucesos})`)
    .execute();
  const cumplidas = await db
    .selectFrom("sucesos.medidas_del_suceso")
    .select(["id", "suceso_id", "descripcion", "cumplida_en"])
    .where("suceso_id", "=", sql<string>`any(${sucesos})`)
    .where("cumplida_en", "is not", null)
    .orderBy("cumplida_en")
    .orderBy("id")
    .execute();
  const informeDe = new Map(informes.map((i) => [i.suceso_id, i.id]));
  const propias = await reservasDeUnDocumento(db, documento.id);
  const tapadas = new Set(propias.filter((d) => !d.enClaro).map((d) => d.id));
  const dejadas = new Set(propias.filter((d) => d.enClaro).map((d) => d.id));
  const medidasDe = Map.groupBy(
    cumplidas.map((m) => ({
      ...m,
      cumplidaEn: iso(m.cumplida_en as Date),
      decidida: dejadas.has(m.id),
    })),
    (m) => m.suceso_id,
  );
  // Una fila por suceso, en el mismo orden: así los guarda la emisión.
  const emitidas = filas.map(({ numero, causas, medidas }, i) => {
    const sucesoId = sucesos[i] as string;
    return {
      sucesoId,
      numero,
      informeId: informeDe.get(sucesoId) ?? null,
      causas,
      medidas: medidasEnClaro(medidas, medidasDe.get(sucesoId) ?? [], tapadas),
    };
  });
  return textosEnClaro(emitidas, decisiones);
}

const aEventoDeRemision = (r: RemisionDelPeriodo) => ({
  vence: r.vence,
  estado: r.estado,
  cumplidaEn: r.cumplidaEn,
  aValidarEn: r.aValidarEn,
});

/**
 * Registra que una persona mandó el documento a la CNRT (SO-PE-001 V.1.12; contrato 7.6.5.1), con la hora, el canal, a
 * quién, la constancia y, si lo hay, el archivo que lo prueba. Si el documento lleva en claro un texto reservado a mano, hay
 * que confirmar que ya se mandó así, con un motivo: con el envío lo ven la CNRT y los demás externos (T1-494). El envío, su
 * auditoría y su evento confirman juntos. El archivo se sube antes, fuera de la transacción: si el registro falla queda en el
 * almacén sin fila que lo nombre.
 */
export async function registrarEnvioALaCnrt(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  documentoId: string,
  entrada: NuevoEnvioDelDocumento,
): Promise<EnvioDelDocumentoALaCnrt & { remision: RemisionDelPeriodo }> {
  const documento = await documentoVisible(deps.db, usuario, documentoId);
  const deLaLinea = { empresa: documento.empresa_id, linea: documento.linea };
  exigirConcesionario(usuario, { tipo: DOCUMENTO, id: documentoId, ...deLaLinea });
  if (entrada.huella !== documento.huella) {
    throw conflicto(
      "huella-distinta",
      "El archivo enviado no es el documento emitido",
      "La huella no coincide con la del PDF emitido: registrá el envío sobre el documento que se mandó",
    );
  }
  const enviadoEn = exigirInstanteConZona(entrada.enviadoEn, "enviadoEn");
  const ahora = ahoraDe(deps);
  const valido = validarEnvioDelDocumento(
    { ...entrada, enviadoEn },
    { emitidoEn: new Date(documento.emitido_en), ahora },
  );
  const envio = { documentoId, enviadoEn, canal: valido.canal, destinatario: valido.destinatario };
  // Antes de subir el archivo, que queda en un almacén que no se puede vaciar; dentro de la transacción, por si entran dos.
  await exigirCupo(deps.db, documentoId);
  await exigirEnvioNuevo(deps.db, envio);
  const exigirConfirmacion = async (db: Db | Trx) => {
    const enClaro = await textosReservadosEnClaro(deps, db, documento);
    const citado = { id: documentoId, corte: iso(documento.corte) };
    return { enClaro, motivo: exigirConfirmacionEnClaro(citado, enClaro, entrada.confirmaEnClaro) };
  };
  await exigirConfirmacion(deps.db);

  const id = nuevoId("env");
  let archivo: { clave: string; version: string; huella: string; tipo: string } | null = null;
  if (entrada.archivo) {
    const { tipo, contenido } = entrada.archivo;
    validarArchivo({ tipo, contenido }, { tamanoMaximo: TAMANO_MAXIMO_DEL_ACUSE, tiposPermitidos: TIPOS_DE_ARCHIVO });
    const clave = `sucesos/envios-a-la-cnrt/${id}.${EXTENSIONES[tipo as TipoArchivo]}`;
    archivo = await almacenDeEvidencias(deps).subir({ clave, tipo, contenido });
  }

  return enTransaccion(deps.db, async (trx) => {
    await bloquearPeriodo(trx, documento);
    await exigirCupo(trx, documentoId);
    await exigirEnvioNuevo(trx, envio);
    // Otra vez, con el turno de las reservas: una emisión, de cualquier línea o empresa, pudo reservar un texto mientras tanto.
    if (documento.tipo === "registro_semestral") await bloquearReservas(trx);
    const { enClaro, motivo } = await exigirConfirmacion(trx);
    await trx
      .insertInto("sucesos.envios_a_la_cnrt")
      .values({
        id,
        empresa_id: documento.empresa_id,
        linea: documento.linea,
        tipo: documento.tipo,
        periodo: documento.periodo,
        documento_id: documentoId,
        huella: documento.huella,
        enviado_en: enviadoEn,
        canal: valido.canal,
        destinatario: valido.destinatario,
        constancia: valido.constancia,
        archivo_clave: archivo?.clave ?? null,
        archivo_version: archivo?.version ?? null,
        archivo_huella: archivo?.huella ?? null,
        archivo_tipo: archivo?.tipo ?? null,
        registrado_por: actorDe(usuario),
        registrado_en: ahora,
        conservar_hasta: conservarDe(deps),
      })
      .execute();
    const delPeriodo = await enviosDelPeriodo(trx, documento);
    const fila = delPeriodo.find((e) => e.id === id) as FilaDeEnvio;
    const remision = remisionDe(deps, documento, delPeriodo);
    const evento: DatosDocumentoEnviadoALaCnrt = {
      envioId: id,
      documentoId,
      empresaId: documento.empresa_id,
      linea: documento.linea,
      documento: documento.tipo,
      periodo: documento.periodo,
      huella: documento.huella,
      canal: valido.canal,
      enviadoEn: iso(enviadoEn),
      registradoEn: iso(ahora),
      remision: aEventoDeRemision(remision),
    };
    const registro = { actor: actorDe(usuario), recurso: recursoDelEnvio(id) };
    const campoDelMotivo = "enClaro.motivo";
    // Ley 25.326: el motivo puede nombrar a una persona. En la auditoría, su referencia y el compromiso de su huella.
    const confirmado =
      motivo === null
        ? {}
        : {
            enClaro: {
              // De unas medidas iguales que no se pueden distinguir, cuántas lleva y entre cuáles: la auditoría no se corrige.
              textos: enClaro.map(({ sucesoId, campo, id: deQue, dudosas }) => ({
                ...{ sucesoId, campo },
                ...(dudosas ?? { id: deQue }),
              })),
              motivo: MARCA_DE_RESERVADO,
            },
            ...(await guardarMotivoDeEnvioEnClaro(
              trx,
              registro,
              { id, ...deLaLinea },
              { campo: campoDelMotivo, texto: motivo },
            )),
            ...(await guardarHuellas(
              trx,
              { ...registro, conservarHasta: conservarDe(deps) },
              { [campoDelMotivo]: huellaDelTexto(motivo) },
            )),
          };
    await auditar<TablasDeSucesos>(trx, {
      ...registro,
      accion: "registrar-envio",
      // Ley 25.326: a quién se mandó y la constancia pueden nombrar a una persona; en la auditoría, solo su largo.
      despues: {
        ...evento,
        largoDeDestinatario: valido.destinatario.length,
        largoDeConstancia: valido.constancia.length,
        archivo: archivo && { huella: archivo.huella, tipo: archivo.tipo },
        ...confirmado,
      },
    });
    await publicar(trx, { ...EVENTOS_DE_SUCESOS.documentoEnviadoALaCnrt, datos: evento });
    return { ...envioDe(deps, usuario, fila, delPeriodo), remision };
  });
}

/** El archivo que prueba el envío: solo el concesionario de la empresa, y cada descarga queda auditada (Ley 25.326). */
export async function archivoDelEnvioALaCnrt(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  id: string,
): Promise<ArchivoLeido> {
  const envio = await envioVisible(deps.db, usuario, id);
  if (!esDelConcesionario(usuario, envio.empresa_id)) {
    throw prohibido("La constancia del envío puede llevar datos personales: la ve el concesionario (Ley 25.326)");
  }
  if (!envio.archivo_clave || !envio.archivo_version) throw noEncontrado("Archivo del envío", id);
  const archivo = await almacenDeEvidencias(deps).leer({ clave: envio.archivo_clave, version: envio.archivo_version });
  await enTransaccion(deps.db, (trx) =>
    auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "leer-constancia",
      recurso: recursoDelEnvio(id),
      despues: { huella: envio.archivo_huella },
    }),
  );
  return archivo;
}

// --- Validación de un envío cargado tarde ---------------------------------------------------------------------------

/** El fundamento lo lee la CNRT: no lleva datos personales de los sucesos del documento (Ley 25.326; SO-001 IV.3.1.4). */
async function exigirFundamentoSinReservados(trx: Trx, documentoId: string, fundamento: string) {
  const { sucesos } = await trx
    .selectFrom("sucesos.documentos_a_la_cnrt")
    .select("sucesos")
    .where("id", "=", documentoId)
    .executeTakeFirstOrThrow();
  const reservados = [...(await datosReservadosDe(trx, sucesos)).values()].flat();
  if (contieneDatosReservadosEnLaComunicacion(fundamento, reservados, [])) {
    throw invalido(
      "datos-reservados",
      "El fundamento lleva datos personales reservados",
      "fundamento",
      "Contiene un nombre, documento, legajo o contacto reservado de un suceso del documento (Ley 25.326)",
    );
  }
  // Art. 10 (T1-559): ni entero un texto que se reservó a mano, de cualquier documento y empresa, porque nombra a alguien.
  if (contieneDatosReservadosEnLaComunicacion(fundamento, await textosReservadosAMano(trx), [])) {
    throw invalido(
      "datos-reservados",
      "El fundamento lleva un texto reservado a mano",
      "fundamento",
      "Contiene entera una causa o una medida que se reservó a mano: decilo con otras palabras (Ley 25.326)",
    );
  }
}

/**
 * Aprueba o rechaza la hora declarada de un envío cargado después del plazo (`plan/decisiones.md`, 2026-12-18 y
 * 2026-12-22, para el hecho relevante; acá por analogía: anexo IV 5.5). Decide un Jefe de UP de la línea que no lo
 * registró, una sola vez. Aprobado, la remisión cumple a la hora declarada; rechazado, a la del registro. Con un rechazo
 * en el período hay una validación más, y solo si el envío rechazado se anuló (`enviosAValidar`, T1-474): quien decide
 * nombra en `rechazoAnteriorId` el rechazo que vio (`rechazoAnterior`), y queda con su decisión. Esa tampoco la toma quien
 * registró el envío rechazado; sí puede quien lo rechazó.
 */
export async function validarEnvioALaCnrt(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  envioId: string,
  entrada: { decision: DecisionSobreElEnvio; fundamento: string; rechazoAnteriorId?: string | null },
): Promise<EnvioDelDocumentoALaCnrt & { remision: RemisionDelPeriodo }> {
  return enTransaccion(deps.db, async (trx) => {
    const visto = await envioVisible(trx, usuario, envioId);
    const { empresa_id: empresa, linea } = visto;
    const cargo = textoDeCargo(exigirQuienValida(usuario, visto));
    const actor = actorDe(usuario);
    const fundamento = validarFundamentoDeLaDecision(entrada.fundamento);

    await bloquearPeriodo(trx, visto);
    // Con el turno de las reservas, para comparar el fundamento: la que se confirma mientras tanto también cuenta.
    await bloquearReservas(trx);
    const antes = await enviosDelPeriodo(trx, visto);
    const envio = antes.find((e) => e.id === envioId) as FilaDeEnvio;
    if (envio.anulacion_id) {
      throw conflicto("envio-anulado", "El envío está anulado", "Un envío anulado no cuenta: no hay nada que validar");
    }
    if (envio.decision) {
      throw conflicto("envio-ya-validado", "El envío ya se validó", "Se decide una sola vez: lo validado no cambia");
    }
    const { aValidar, rechazoAnterior } = envioDe(deps, usuario, envio, antes);
    if (!aValidar) {
      throw conflicto(
        "envio-no-validable",
        "El envío no está a validar",
        "La remisión ya cumple a su hora, el envío no tiene archivo o una hora en plazo, u otro del período se rechazó: " +
          "tras un rechazo se valida una vez más, sobre un envío registrado después de anular el rechazado",
      );
    }
    // Otra vez, ya con el período bloqueado: recién acá se sabe qué rechazo lo precede.
    exigirQuienValida(
      usuario,
      envio,
      antes.find((e) => e.id === rechazoAnterior?.envioId),
    );
    const rechazoAnteriorId = rechazoAnterior?.id ?? null;
    if (rechazoAnteriorId !== (entrada.rechazoAnteriorId ?? null)) {
      throw conflicto(
        "rechazo-anterior-distinto",
        "El rechazo anterior del período no es el que indicaste",
        "Mirá `rechazoAnterior` en el envío: si hay uno, leé su fundamento y mandá su id en `rechazoAnteriorId`",
      );
    }
    // Lo último: compara con textos de sucesos que quien decide puede no ver. Antes, un envío que ya no se puede decidir
    // respondería distinto según el texto, y serviría para probarlos (Ley 25.326, art. 10).
    await exigirFundamentoSinReservados(trx, visto.documento_id, fundamento);
    const ahora = ahoraDe(deps);
    await sinDuplicado(
      trx
        .insertInto("sucesos.validaciones_de_envio_a_la_cnrt")
        .values({
          id: nuevoId("vec"),
          envio_id: envioId,
          empresa_id: empresa,
          linea,
          decision: entrada.decision,
          fundamento,
          cargo_ocupado: cargo,
          decidida_por: actor,
          decidida_en: ahora,
          rechazo_anterior_id: rechazoAnteriorId,
          conservar_hasta: conservarDe(deps),
        })
        .execute(),
      "Ese envío ya se validó",
    );
    const despues = await enviosDelPeriodo(trx, visto);
    const remision = remisionDe(deps, visto, despues);
    const evento: DatosEnvioALaCnrtValidado = {
      envioId,
      documentoId: visto.documento_id,
      empresaId: empresa,
      linea,
      documento: visto.tipo,
      periodo: visto.periodo,
      decision: entrada.decision,
      decididaEn: iso(ahora),
      ...(rechazoAnteriorId ? { rechazoAnteriorId } : {}),
      remision: aEventoDeRemision(remision),
    };
    await auditar<TablasDeSucesos>(trx, {
      actor,
      accion: "validar",
      recurso: recursoDelEnvio(envioId),
      antes: { validacion: null, remision: remisionDe(deps, visto, antes) },
      // Ni el fundamento ni el cargo: la exportación completa lleva la auditoría sin los reservados (Ley 25.326, art. 4).
      despues: { ...evento, fundamento: MARCA_DE_RESERVADO },
    });
    await publicar(trx, { ...EVENTOS_DE_SUCESOS.envioALaCnrtValidado, datos: evento });
    return { ...envioDe(deps, usuario, despues.find((e) => e.id === envioId) as FilaDeEnvio, despues), remision };
  });
}

// --- Anulación de un envío mal registrado ---------------------------------------------------------------------------

/**
 * Anula un envío cargado por error o que rebotó (T1-452; contrato 24; anexo IV 5.5): queda en el historial con quién, cuándo
 * y por qué, y la remisión del período se calcula sin él. La causa, de una lista, la ve la CNRT; el motivo escrito y quién,
 * no (T1-474; Ley 25.326). Lo hace el concesionario que puede emitir, también quien lo registró: anular, por sí solo, nunca
 * mejora el cumplimiento, porque ni quita un rechazo. Con `cargado_por_error` o `documento_equivocado`, si no queda otro envío
 * el documento deja de verlo quien no es del concesionario (T1-553), que ve solo que se anuló, cuándo y la causa (T1-633). Una sola vez y sin vuelta atrás. Si el envío tiene una
 * decisión, hay que nombrarla en `validacionId`: quien anula sabe que la deja sin efecto, y una validación que entró mientras
 * tanto lo frena con 409.
 */
export async function anularEnvioALaCnrt(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  envioId: string,
  entrada: { causa?: string; motivo?: string; validacionId?: string | null },
): Promise<EnvioDelDocumentoALaCnrt & { remision: RemisionDelPeriodo }> {
  return enTransaccion(deps.db, async (trx) => {
    const visto = await envioVisible(trx, usuario, envioId);
    const { empresa_id: empresa, linea } = visto;
    exigirConcesionario(usuario, { tipo: ENVIO, id: envioId, empresa, linea });
    const motivo = validarMotivoDeLaAnulacion(entrada.motivo);
    const causa = validarCausaDeLaAnulacion(entrada.causa);

    // El mismo candado, y en el mismo lugar, que el registro y la validación: lo de abajo ve lo que dejó el anterior.
    await bloquearPeriodo(trx, visto);
    const antes = await enviosDelPeriodo(trx, visto);
    const envio = antes.find((e) => e.id === envioId) as FilaDeEnvio;
    if (envio.anulacion_id) {
      throw conflicto("envio-ya-anulado", "El envío ya está anulado", "Se anula una sola vez: la anulación no cambia");
    }
    if (envio.validacion_id !== (entrada.validacionId ?? null)) {
      throw conflicto(
        "validacion-distinta",
        "La decisión sobre el envío no es la que indicaste",
        "Mirá el envío: si está validado e igual no vale, anulalo con el id de su validación en `validacionId`",
      );
    }
    const id = nuevoId("ane");
    const actor = actorDe(usuario);
    const ahora = ahoraDe(deps);
    await trx
      .insertInto("sucesos.anulaciones_de_envio_a_la_cnrt")
      .values({
        id,
        envio_id: envioId,
        validacion_id: envio.validacion_id,
        empresa_id: empresa,
        linea,
        causa,
        motivo,
        anulado_por: actor,
        anulado_en: ahora,
        conservar_hasta: conservarDe(deps),
      })
      .execute();
    const despues = await enviosDelPeriodo(trx, visto);
    const remision = remisionDe(deps, visto, despues);
    const evento: DatosEnvioALaCnrtAnulado = {
      envioId,
      anulacionId: id,
      documentoId: visto.documento_id,
      empresaId: empresa,
      linea,
      documento: visto.tipo,
      periodo: visto.periodo,
      anuladoEn: iso(ahora),
      causa,
      remision: aEventoDeRemision(remision),
    };
    await auditar<TablasDeSucesos>(trx, {
      actor,
      accion: "anular-envio",
      recurso: recursoDelEnvio(envioId),
      antes: { anulacion: null, validacion: envio.validacion_id, remision: remisionDe(deps, visto, antes) },
      // Ley 25.326: el motivo puede nombrar a una persona y está en su tabla; en la auditoría, la marca y su largo.
      despues: { ...evento, motivo: MARCA_DE_RESERVADO, largoDeMotivo: motivo.length },
    });
    await publicar(trx, { ...EVENTOS_DE_SUCESOS.envioALaCnrtAnulado, datos: evento });
    return { ...envioDe(deps, usuario, despues.find((e) => e.id === envioId) as FilaDeEnvio, despues), remision };
  });
}
