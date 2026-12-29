// El expediente del suceso (T1-24; REQ-SUC-008 y REQ-SUC-011): se abre con los datos que deciden qué documentos exige,
// se le cargan los documentos de los formularios del SO-PE-001 (con versiones y firmas) y se presenta a Seguridad
// Operacional solo completo, lo que cumple el reloj de 5 días hábiles. Cada escritura, en una transacción que audita y
// publica su evento (outbox).
//
// Autorización por recurso (contrato 7.2.10.2): toda operación carga el suceso del que cuelga (por su id, o por el del
// documento o la firma) y llama `exigir` antes de leer o escribir; el listado filtra el alcance en la consulta. Lo que
// no se ve responde 404.
//
// Documentos reservados (Ley 25.326; `DOCUMENTOS_RESERVADOS` de `dominio/expediente.ts`): el informe /03 y la denuncia
// se ven como existentes, con sus firmas, y cuentan para la completitud, pero su contenido, su motivo de corrección y su
// huella no salen por ninguna ruta. La auditoría y los eventos no llevan el contenido, el motivo ni la huella de ningún
// documento, reservado o no (`documentoAuditado`, T1-471). La lectura auditada de los reservados es T1-87.
import { createHash } from "node:crypto";
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, textoDeCargo, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import {
  CARGO_DEL_FIRMANTE,
  CARGOS_DEL_OPERADOR,
  DOCUMENTOS_DEL_EXPEDIENTE,
  type Faltante,
  FIRMANTES,
  type Firmante,
  faltantesDelExpediente,
  requisitosDelExpediente,
  type SucesoParaExpediente,
  type TipoDeDocumento,
  validarCambioDelExpediente,
  validarEmpresaOperadoraConOperador,
  validarExpediente,
  validarFirmante,
  validarQuienFirma,
  validarQuienPresenta,
} from "../dominio/expediente.ts";
import {
  actorDe,
  ahoraDe,
  camposCambiados,
  comoTexto,
  condicionDe,
  conservarDe,
  type Db,
  type DependenciasDelPlan,
  definidos,
  iso,
  limiteDeListado,
  sinDuplicado,
  type Trx,
  versionCambiada,
} from "./comun.ts";
import {
  alcanceDe,
  consultaDelSuceso,
  es404,
  recursoDe,
  type SucesoDelExpediente,
  sucesoAutorizado,
} from "./delSuceso.ts";
import { emitirOrdenesDePaso } from "./pasoANivel.ts";

export type PasoANivel = "regular" | "cruce_irregular";

/** Lo que el alta del suceso no registra y decide qué documentos exige el expediente (`SucesoParaExpediente`). */
export type DatosDelExpediente = {
  conOperador: boolean;
  conDanos: boolean;
  pasoANivel: PasoANivel | null;
  /** La empresa operadora del tren (SO-PE-001 V.5): solo un usuario suyo firma por el operador. */
  empresaOperadora?: string | null;
};

export type CambiosDelExpediente = Partial<DatosDelExpediente> & { version: number };

export type FirmaDelDocumento = {
  id: string;
  firmante: Firmante;
  firmadoPor: string;
  /**
   * El cargo con el que firmó, como lo ocupaba quien firmó (`cargo`, `cargo@linea` o `cargo@linea/ramal`; ADR 0013).
   * Null solo en las firmas anteriores a T1-91, que no lo comprobaban.
   */
  cargoOcupado: string | null;
  firmadoEn: string;
};

/** Un documento con su versión vigente. Si es reservado, sin contenido, huella ni motivo. */
export type DocumentoDelSuceso = {
  id: string;
  sucesoId: string;
  tipo: TipoDeDocumento;
  nombre: string;
  formulario: string;
  reservado: boolean;
  versionId: string;
  version: number;
  contenido: Record<string, string> | null;
  huella: string | null;
  motivo: string | null;
  /** Las firmas de la versión vigente: las de una versión anterior no la cierran. */
  firmas: FirmaDelDocumento[];
  registradoPor: string;
  registradoEn: string;
};

export type VersionDelDocumento = {
  id: string;
  numero: number;
  contenido: Record<string, string> | null;
  huella: string | null;
  motivo: string | null;
  firmas: FirmaDelDocumento[];
  registradoPor: string;
  registradoEn: string;
};

export type DocumentoConVersiones = DocumentoDelSuceso & { versiones: VersionDelDocumento[] };

export type FirmaRegistrada = FirmaDelDocumento & {
  sucesoId: string;
  documentoId: string;
  versionId: string;
  version: number;
  /** La huella de lo firmado; null si el documento es reservado. */
  huella: string | null;
};

export type RequisitoDelExpediente = {
  tipo: TipoDeDocumento;
  nombre: string;
  formulario: string;
  norma: string;
  motivo: string;
  firmas: Firmante[];
};

export type Expediente = DatosDelExpediente & {
  empresaOperadora: string | null;
  id: string;
  sucesoId: string;
  numero: string;
  version: number;
  presentadoEn: string | null;
  presentadoPor: string | null;
  /** El reloj de 5 días hábiles (técnico 8.3.2 y 8.3.3), si corre para el suceso. */
  reloj: { inicio: string; vence: string; cumplidoEn: string | null } | null;
  completo: boolean;
  requisitos: RequisitoDelExpediente[];
  faltantes: Faltante[];
  documentos: DocumentoDelSuceso[];
  conservarHasta: string;
  registradoPor: string;
  registradoEn: string;
  actualizadoEn: string;
};

export type ExpedienteListado = {
  id: string;
  sucesoId: string;
  numero: string;
  linea: string;
  ramal: string;
  vence: string | null;
  presentadoEn: string | null;
};

export type FiltroDeExpedientes = {
  estado?: "pendiente" | "presentado";
  linea?: string;
  ramal?: string;
  despuesDe?: string;
  limite?: number;
};

const recursoDelExpediente = (id: string) => `sucesos.expediente/${id}`;
const recursoDelDocumento = (id: string) => `sucesos.documento/${id}`;
const recursoDeLaFirma = (id: string) => `sucesos.firma/${id}`;

/** La empresa operadora que registró el expediente del suceso, si la hay. */
async function empresaOperadoraDe(db: Db | Trx, sucesoId: string) {
  const fila = await db
    .selectFrom("sucesos.expedientes_del_suceso")
    .select("empresa_operadora")
    .where("suceso_id", "=", sucesoId)
    .executeTakeFirst();
  return fila?.empresa_operadora ?? null;
}

/**
 * Bloquea, en el orden de todo el expediente (`BloqueoDelSuceso`), lo que necesita quien le carga un documento: el
 * suceso con FOR KEY SHARE y el expediente con FOR SHARE. Espera a quien edita el suceso o el expediente o lo presenta,
 * y deja pasar a los demás que cargan, corrigen o firman. Devuelve la versión del expediente bloqueado.
 */
async function bloquearParaAgregar(trx: Trx, sucesoId: string) {
  await trx.selectFrom("sucesos.sucesos").select("id").where("id", "=", sucesoId).forKeyShare().execute();
  const fila = await trx
    .selectFrom("sucesos.expedientes_del_suceso")
    .select(["id", "version"])
    .where("suceso_id", "=", sucesoId)
    .forShare()
    .executeTakeFirst();
  return fila ?? null;
}

/**
 * Bloquea lo que necesita quien corrige o firma un documento del suceso, en el orden de todo el expediente: el suceso
 * con FOR NO KEY UPDATE (`BloqueoDelSuceso` `documentos`) y el expediente con FOR SHARE. Las correcciones y firmas del
 * suceso se esperan entre sí en el orden en que llegaron al suceso, sin trabar a quien carga documentos. Se llama
 * después de autorizar: quien no ve el suceso no bloquea ni espera nada (contrato 7.2.10.2). Devuelve lo del
 * expediente bloqueado que decide quién firma.
 */
async function bloquearParaCorregirOFirmar(trx: Trx, sucesoId: string) {
  await trx.selectFrom("sucesos.sucesos").select("id").where("id", "=", sucesoId).forNoKeyUpdate().execute();
  const fila = await trx
    .selectFrom("sucesos.expedientes_del_suceso")
    .select(["id", "con_operador", "empresa_operadora"])
    .where("suceso_id", "=", sucesoId)
    .forShare()
    .executeTakeFirst();
  return fila ?? null;
}

/**
 * El suceso de un documento, autorizado; 404 si el documento no existe o es de otro alcance.
 *
 * Con `delOperador`, un usuario con rol `operador` de la empresa operadora que registró el expediente también llega a
 * los documentos que llevan su firma (el acta conjunta y el informe conjunto final; SO-001 IV.4.5 y SO-PE-001 V.5),
 * con su alcance de línea y ramal sobre el suceso. Al resto del suceso y del expediente no llega (contrato 7.2.10.2).
 */
async function documentoAutorizado(
  db: Db | Trx,
  usuario: Usuario,
  accion: "leer" | "escribir",
  documentoId: string,
  opciones: { delOperador?: boolean } = {},
) {
  const documento = await db
    .selectFrom("sucesos.documentos_del_suceso")
    .select(["id", "suceso_id", "tipo", "reservado", "registrado_por", "registrado_en"])
    .where("id", "=", documentoId)
    .executeTakeFirst();
  if (!documento) throw noEncontrado("Documento", documentoId);
  const pedido = { tipo: "Documento", id: documentoId };
  try {
    return { documento, suceso: await sucesoAutorizado(db, usuario, accion, documento.suceso_id, pedido) };
  } catch (error) {
    const loFirmaElOperador = DOCUMENTOS_DEL_EXPEDIENTE[documento.tipo].firmas.some((f) =>
      CARGOS_DEL_OPERADOR.includes(f),
    );
    if (!opciones.delOperador || !loFirmaElOperador || !usuario.roles.includes("operador") || !es404(error)) {
      throw error;
    }
  }
  const empresaOperadora = await empresaOperadoraDe(db, documento.suceso_id);
  if (empresaOperadora === null || empresaOperadora !== usuario.empresa) throw noEncontrado(pedido.tipo, pedido.id);
  const suceso = await consultaDelSuceso(db).where("s.id", "=", documento.suceso_id).executeTakeFirstOrThrow();
  try {
    exigir(usuario, accion, { ...alcanceDe(suceso), empresa: empresaOperadora });
  } catch (error) {
    if (es404(error)) throw noEncontrado(pedido.tipo, pedido.id);
    throw error;
  }
  return { documento, suceso };
}

// --- Huella del contenido -----------------------------------------------------------------------------------------

/** JSON con las claves ordenadas: el mismo contenido da siempre la misma huella. */
const canonico = (contenido: Record<string, string>) =>
  JSON.stringify(Object.fromEntries(Object.entries(contenido).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))));

/** SHA-256 del contenido: lo que firman las firmas y lo que recalcula la verificación del expediente (REQ-SUC-010). */
export const huellaDe = (contenido: Record<string, string>) =>
  createHash("sha256").update(canonico(contenido)).digest("hex");

// --- Lectura del expediente y sus documentos ----------------------------------------------------------------------

const consultaDelExpediente = (db: Db | Trx) =>
  db
    .selectFrom("sucesos.expedientes_del_suceso as e")
    .select([
      "e.id",
      "e.suceso_id",
      "e.con_operador",
      "e.con_danos",
      "e.paso_a_nivel",
      "e.empresa_operadora",
      "e.version",
      "e.presentado_en",
      "e.presentado_por",
      comoTexto("e", "conservar_hasta"),
      "e.registrado_por",
      "e.registrado_en",
      "e.actualizado_en",
    ]);

type FilaDelExpediente = Awaited<ReturnType<ReturnType<typeof consultaDelExpediente>["executeTakeFirstOrThrow"]>>;

type FilaDeVersion = {
  id: string;
  documento_id: string;
  numero: number;
  contenido: Record<string, unknown>;
  huella: string;
  motivo: string | null;
  registrado_por: string;
  registrado_en: Date;
};

async function versionesDe(db: Db | Trx, documentos: readonly string[], soloVigentes: boolean) {
  if (!documentos.length) return [];
  let consulta = db
    .selectFrom("sucesos.versiones_de_documento")
    .select(["id", "documento_id", "numero", "contenido", "huella", "motivo", "registrado_por", "registrado_en"])
    .where("documento_id", "in", documentos);
  consulta = soloVigentes
    ? consulta.distinctOn("documento_id").orderBy("documento_id").orderBy("numero", "desc")
    : consulta.orderBy("documento_id").orderBy("numero");
  return (await consulta.execute()) as FilaDeVersion[];
}

async function firmasDe(db: Db | Trx, versiones: readonly string[]) {
  if (!versiones.length) return new Map<string, FirmaDelDocumento[]>();
  const filas = await db
    .selectFrom("sucesos.firmas_de_documento")
    .select(["id", "version_id", "firmante", "firmado_por", "cargo_ocupado", "firmado_en"])
    .where("version_id", "in", versiones)
    .orderBy("firmado_en")
    .orderBy("id")
    .execute();
  const porVersion = new Map<string, FirmaDelDocumento[]>();
  for (const f of filas) {
    const lista = porVersion.get(f.version_id) ?? [];
    lista.push({
      id: f.id,
      firmante: f.firmante,
      firmadoPor: f.firmado_por,
      cargoOcupado: f.cargo_ocupado,
      firmadoEn: iso(f.firmado_en),
    });
    porVersion.set(f.version_id, lista);
  }
  return porVersion;
}

const contenidoDe = (v: FilaDeVersion) => v.contenido as Record<string, string>;

type FilaDeDocumento = {
  id: string;
  suceso_id: string;
  tipo: TipoDeDocumento;
  reservado: boolean;
  registrado_por: string;
  registrado_en: Date;
};

function documentoDe(d: FilaDeDocumento, vigente: FilaDeVersion, firmas: FirmaDelDocumento[]): DocumentoDelSuceso {
  const definicion = DOCUMENTOS_DEL_EXPEDIENTE[d.tipo];
  return {
    id: d.id,
    sucesoId: d.suceso_id,
    tipo: d.tipo,
    nombre: definicion.nombre,
    formulario: definicion.formulario,
    reservado: d.reservado,
    versionId: vigente.id,
    version: vigente.numero,
    // Ley 25.326: lo reservado se ve como existente, nunca con su contenido.
    contenido: d.reservado ? null : contenidoDe(vigente),
    huella: d.reservado ? null : vigente.huella,
    motivo: d.reservado ? null : vigente.motivo,
    firmas,
    registradoPor: d.registrado_por,
    registradoEn: iso(d.registrado_en),
  };
}

/** Los documentos del suceso con su versión vigente y sus firmas, y lo que necesita la completitud. */
async function documentosDe(db: Db | Trx, sucesoId: string) {
  const documentos = (await db
    .selectFrom("sucesos.documentos_del_suceso")
    .select(["id", "suceso_id", "tipo", "reservado", "registrado_por", "registrado_en"])
    .where("suceso_id", "=", sucesoId)
    .orderBy("registrado_en")
    .orderBy("id")
    .execute()) as FilaDeDocumento[];
  const vigentes = new Map(
    (
      await versionesDe(
        db,
        documentos.map((d) => d.id),
        true,
      )
    ).map((v) => [v.documento_id, v]),
  );
  const firmas = await firmasDe(
    db,
    [...vigentes.values()].map((v) => v.id),
  );
  const vistas: DocumentoDelSuceso[] = [];
  const paraCompletitud = [];
  for (const d of documentos) {
    const vigente = vigentes.get(d.id);
    if (!vigente) continue; // Un documento siempre nace con su versión 1, en la misma transacción.
    const firmasDeLaVigente = firmas.get(vigente.id) ?? [];
    vistas.push(documentoDe(d, vigente, firmasDeLaVigente));
    paraCompletitud.push({
      id: d.id,
      tipo: d.tipo,
      firmas: firmasDeLaVigente.map((f) => f.firmante),
      contenido: contenidoDe(vigente),
    });
  }
  return { vistas, paraCompletitud };
}

/**
 * Si el suceso está vinculado a un convenio de pasajeros, que cuenta como operador (`huboOperador`; REQ-SUC-012 y
 * REQ-SUC-028). El vínculo se registra con el suceso bloqueado: quien presenta o cierra, que también lo bloquea, lo ve.
 */
async function tieneConvenio(db: Db | Trx, sucesoId: string): Promise<boolean> {
  const vinculo = await db
    .selectFrom("sucesos.vinculos_con_convenio")
    .select("id")
    .where("suceso_id", "=", sucesoId)
    .executeTakeFirst();
  return vinculo !== undefined;
}

const paraExpediente = (s: SucesoDelExpediente, e: FilaDelExpediente, conConvenio: boolean): SucesoParaExpediente => ({
  clase: s.clase,
  categoria: s.categoria,
  subtipo: s.subtipo,
  conTerceros: s.con_terceros,
  conOperador: e.con_operador,
  conConvenio,
  conDanos: e.con_danos,
  pasoANivel: e.paso_a_nivel,
});

async function relojDelExpediente(db: Db | Trx, sucesoId: string) {
  const fila = await db
    .selectFrom("sucesos.relojes_del_suceso")
    .select(["inicio", "vence", "cumplido_en"])
    .where("suceso_id", "=", sucesoId)
    .where("clave", "=", "expediente")
    .where("descartado_en", "is", null)
    .executeTakeFirst();
  return fila
    ? { inicio: iso(fila.inicio), vence: iso(fila.vence), cumplidoEn: fila.cumplido_en ? iso(fila.cumplido_en) : null }
    : null;
}

async function armarExpediente(db: Db | Trx, s: SucesoDelExpediente, e: FilaDelExpediente): Promise<Expediente> {
  const { vistas, paraCompletitud } = await documentosDe(db, s.id);
  const suceso = paraExpediente(s, e, await tieneConvenio(db, s.id));
  const faltantes = faltantesDelExpediente(suceso, paraCompletitud);
  return {
    id: e.id,
    sucesoId: s.id,
    numero: s.numero,
    conOperador: e.con_operador,
    conDanos: e.con_danos,
    pasoANivel: e.paso_a_nivel,
    empresaOperadora: e.empresa_operadora,
    version: e.version,
    presentadoEn: e.presentado_en ? iso(e.presentado_en) : null,
    presentadoPor: e.presentado_por,
    reloj: await relojDelExpediente(db, s.id),
    completo: faltantes.length === 0,
    requisitos: requisitosDelExpediente(suceso).map((r) => ({
      tipo: r.tipo,
      nombre: r.nombre,
      formulario: r.formulario,
      norma: r.norma,
      motivo: r.motivo,
      firmas: [...r.firmas],
    })),
    faltantes,
    documentos: vistas,
    conservarHasta: e.conservar_hasta,
    registradoPor: e.registrado_por,
    registradoEn: iso(e.registrado_en),
    actualizadoEn: iso(e.actualizado_en),
  };
}

async function filaDelExpediente(db: Db | Trx, sucesoId: string, bloquear = false) {
  let consulta = consultaDelExpediente(db).where("e.suceso_id", "=", sucesoId);
  if (bloquear) consulta = consulta.forUpdate();
  return consulta.executeTakeFirst();
}

/**
 * Técnico 8.3: lo que el cierre del suceso (T1-30) necesita saber de su expediente: si se presentó y qué le falta para
 * el cierre (`faltantesDelExpediente(…, "cierre")`: el informe conjunto final con el operador, la constancia de
 * escribano del cruce irregular). Bloquea el expediente y sus documentos: una corrección concurrente espera al cierre.
 * Null si el suceso no tiene expediente.
 */
export async function expedienteParaElCierre(trx: Trx, suceso: SucesoDelExpediente) {
  const fila = await filaDelExpediente(trx, suceso.id, true);
  if (!fila) return null;
  await trx
    .selectFrom("sucesos.documentos_del_suceso")
    .select("id")
    .where("suceso_id", "=", suceso.id)
    .forShare()
    .execute();
  const { paraCompletitud } = await documentosDe(trx, suceso.id);
  return {
    presentado: fila.presentado_en !== null,
    faltantes: faltantesDelExpediente(
      paraExpediente(suceso, fila, await tieneConvenio(trx, suceso.id)),
      paraCompletitud,
      "cierre",
    ),
  };
}

const sinExpediente = (sucesoId: string) =>
  new ErrorDeDominio({
    codigo: "expediente-sin-abrir",
    titulo: "El suceso todavía no tiene expediente",
    estado: 409,
    detalle: `Abrí el expediente del suceso ${sucesoId} antes de cargarle documentos`,
  });

const yaPresentado = () =>
  new ErrorDeDominio({
    codigo: "conflicto",
    titulo: "El expediente ya se presentó",
    estado: 409,
    detalle: "Lo presentado a Seguridad Operacional no cambia (técnico 8.3.2 y 8.3.3)",
  });

/** Lo que audita y publica el expediente: sus datos, sin documentos. */
const datosAuditados = (e: Expediente) => ({
  id: e.id,
  sucesoId: e.sucesoId,
  conOperador: e.conOperador,
  conDanos: e.conDanos,
  pasoANivel: e.pasoANivel,
  empresaOperadora: e.empresaOperadora,
  version: e.version,
  presentadoEn: e.presentadoEn,
  presentadoPor: e.presentadoPor,
});

const datosDelEvento = (s: SucesoDelExpediente, e: Expediente) => ({
  ...recursoDe(s),
  expedienteId: e.id,
  conOperador: e.conOperador,
  conDanos: e.conDanos,
  pasoANivel: e.pasoANivel,
  empresaOperadora: e.empresaOperadora,
  version: e.version,
});

/** La empresa operadora es otra que la del suceso: el concesionario no firma por el operador (SO-PE-001 V.5). */
function validarEmpresaOperadora(suceso: SucesoDelExpediente, empresaOperadora: string | null | undefined) {
  if (empresaOperadora === undefined || empresaOperadora === null || empresaOperadora !== suceso.empresa_id) return;
  throw new ErrorDeDominio({
    codigo: "empresa-operadora-invalida",
    titulo: "La empresa operadora no puede ser la del suceso",
    errores: [{ campo: "empresaOperadora", mensaje: "El acta conjunta la firman dos empresas distintas" }],
  });
}

// --- Casos de uso del expediente ----------------------------------------------------------------------------------

/** Abre el expediente del suceso (uno por suceso) con los datos que deciden qué documentos exige. */
export async function abrirExpediente(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
  datos: DatosDelExpediente,
): Promise<Expediente> {
  return enTransaccion(deps.db, async (trx) => {
    const suceso = await sucesoAutorizado(trx, usuario, "escribir", sucesoId);
    validarEmpresaOperadora(suceso, datos.empresaOperadora);
    validarEmpresaOperadoraConOperador(datos.conOperador, datos.empresaOperadora ?? null);
    const id = nuevoId("exp");
    await sinDuplicado(
      trx
        .insertInto("sucesos.expedientes_del_suceso")
        .values({
          id,
          suceso_id: sucesoId,
          con_operador: datos.conOperador,
          con_danos: datos.conDanos,
          paso_a_nivel: datos.pasoANivel,
          empresa_operadora: datos.empresaOperadora ?? null,
          conservar_hasta: conservarDe(deps),
          registrado_por: actorDe(usuario),
        })
        .execute(),
      "El suceso ya tiene su expediente",
    );
    const expediente = await armarExpediente(trx, suceso, await leerExpedienteDe(trx, sucesoId));
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoDelExpediente(id),
      despues: datosAuditados(expediente),
    });
    await publicar(trx, { ...EVENTOS_DE_SUCESOS.expedienteAbierto, datos: datosDelEvento(suceso, expediente) });
    // SO-PE-001 V.3.3.2 a V.3.3.4: el paso a nivel o el cruce irregular abren sus órdenes (REQ-SUC-032).
    await emitirOrdenesDePaso(deps, trx, usuario, sucesoId);
    return expediente;
  });
}

const leerExpedienteDe = async (db: Db | Trx, sucesoId: string) => {
  const fila = await filaDelExpediente(db, sucesoId);
  if (!fila) throw noEncontrado("Expediente del suceso", sucesoId);
  return fila;
};

/** El expediente del suceso: datos, reloj, requisitos, faltantes y documentos (los reservados, sin contenido). */
export async function leerExpediente(deps: DependenciasDelPlan, usuario: Usuario, sucesoId: string) {
  const suceso = await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  return armarExpediente(deps.db, suceso, await leerExpedienteDe(deps.db, sucesoId));
}

/** Cambia los datos que deciden los documentos exigidos, mientras el expediente no se presentó. */
export async function editarExpediente(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
  cambios: CambiosDelExpediente,
): Promise<Expediente> {
  return enTransaccion(deps.db, async (trx) => {
    // Primero el suceso y después el expediente, como todo lo que los toca: una reclasificación, una firma o una
    // presentación simultáneas esperan a esta edición (o esta a ellas) en lugar de pisarse.
    const suceso = await sucesoAutorizado(trx, usuario, "escribir", sucesoId, undefined, "actualizar");
    const fila = await filaDelExpediente(trx, sucesoId, true);
    if (!fila) throw noEncontrado("Expediente del suceso", sucesoId);
    if (fila.presentado_en) throw yaPresentado();
    if (cambios.version !== fila.version) throw versionCambiada();
    validarEmpresaOperadora(suceso, cambios.empresaOperadora);
    const anterior = await armarExpediente(trx, suceso, fila);
    const pedidos = definidos({
      conOperador: cambios.conOperador,
      conDanos: cambios.conDanos,
      pasoANivel: cambios.pasoANivel,
      empresaOperadora: cambios.empresaOperadora,
    });
    // REQ-SUC-008 y REQ-SUC-011: el cambio no libera a nadie de un documento cargado ni del acta con el operador.
    // Los documentos y las firmas se leen con el expediente bloqueado: un alta o una firma concurrentes (FOR SHARE del
    // expediente) esperan.
    const cargados = await trx
      .selectFrom("sucesos.documentos_del_suceso")
      .select("tipo")
      .where("suceso_id", "=", sucesoId)
      .execute();
    const antesDelCambio = {
      suceso: paraExpediente(suceso, fila, await tieneConvenio(trx, sucesoId)),
      empresaOperadora: fila.empresa_operadora,
    };
    validarCambioDelExpediente(
      antesDelCambio,
      {
        suceso: {
          ...antesDelCambio.suceso,
          ...(pedidos.conOperador === undefined ? {} : { conOperador: pedidos.conOperador }),
          ...(pedidos.conDanos === undefined ? {} : { conDanos: pedidos.conDanos }),
          ...(pedidos.pasoANivel === undefined ? {} : { pasoANivel: pedidos.pasoANivel }),
        },
        empresaOperadora: pedidos.empresaOperadora === undefined ? fila.empresa_operadora : pedidos.empresaOperadora,
      },
      cargados.map((d) => d.tipo as TipoDeDocumento),
    );
    if (pedidos.empresaOperadora !== undefined && pedidos.empresaOperadora !== fila.empresa_operadora) {
      // Lo que ya firmó el operador lo firmó esa empresa: no se le cambia la empresa por debajo.
      const firmadoPorElOperador = await trx
        .selectFrom("sucesos.firmas_de_documento")
        .select("id")
        .where("suceso_id", "=", sucesoId)
        .where("firmante", "in", [...CARGOS_DEL_OPERADOR])
        .executeTakeFirst();
      if (firmadoPorElOperador) {
        throw new ErrorDeDominio({
          codigo: "conflicto",
          titulo: "El operador ya firmó",
          estado: 409,
          detalle: "La empresa operadora no cambia después de que firmó: sus firmas son de esa empresa",
        });
      }
    }
    await trx
      .updateTable("sucesos.expedientes_del_suceso")
      .set({
        ...(pedidos.conOperador === undefined ? {} : { con_operador: pedidos.conOperador }),
        ...(pedidos.conDanos === undefined ? {} : { con_danos: pedidos.conDanos }),
        ...(pedidos.pasoANivel === undefined ? {} : { paso_a_nivel: pedidos.pasoANivel }),
        ...(pedidos.empresaOperadora === undefined ? {} : { empresa_operadora: pedidos.empresaOperadora }),
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", fila.id)
      .execute();
    const expediente = await armarExpediente(trx, suceso, await leerExpedienteDe(trx, sucesoId));
    const antes = datosAuditados(anterior);
    const despues = datosAuditados(expediente);
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recursoDelExpediente(fila.id),
      antes,
      despues,
    });
    const { version: _a, ...comparableAntes } = antes;
    const { version: _d, ...comparableDespues } = despues;
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.expedienteActualizado,
      datos: { ...datosDelEvento(suceso, expediente), cambios: camposCambiados(comparableAntes, comparableDespues) },
    });
    await emitirOrdenesDePaso(deps, trx, usuario, sucesoId);
    return expediente;
  });
}

/**
 * Presenta el expediente a Seguridad Operacional (técnico 8.3.2 y 8.3.3; SO-PE-001 V.1.11): solo completo, con todos
 * los documentos y firmas que pide el tipo de suceso (REQ-SUC-008), el acta conjunta firmada por las dos empresas si
 * hubo un operador (REQ-SUC-011), y una sola vez. Cumple el reloj de 5 días hábiles.
 */
export async function presentarExpediente(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
  pedido: { version: number },
): Promise<Expediente> {
  return enTransaccion(deps.db, async (trx) => {
    // El suceso con FOR UPDATE: la clasificación con la que se calcula lo exigido no cambia hasta presentar (una
    // reclasificación simultánea espera, o esta presentación la ve).
    const suceso = await sucesoAutorizado(trx, usuario, "escribir", sucesoId, undefined, "actualizar");
    // Técnico 8.3.2 y 8.3.3: presenta el concesionario dueño del suceso, aunque otros lo tengan en su alcance.
    validarQuienPresenta(usuario, suceso.empresa_id);
    const fila = await filaDelExpediente(trx, sucesoId, true);
    if (!fila) throw noEncontrado("Expediente del suceso", sucesoId);
    if (fila.presentado_en) throw yaPresentado();
    if (pedido.version !== fila.version) throw versionCambiada();
    // Las firmas y versiones se leen bloqueando los documentos: una corrección concurrente espera a la presentación.
    await trx
      .selectFrom("sucesos.documentos_del_suceso")
      .select("id")
      .where("suceso_id", "=", sucesoId)
      .forShare()
      .execute();
    const { paraCompletitud } = await documentosDe(trx, sucesoId);
    // Técnico 8.3.2 y 8.3.3: el expediente completo; con algún documento o firma faltante no se presenta.
    // Vinculado a un convenio de pasajeros, tampoco «sin operador»: lo presentado no cambia y ya nadie podría firmar por él.
    validarExpediente(
      paraExpediente(suceso, fila, await tieneConvenio(trx, sucesoId)),
      paraCompletitud,
      "presentacion",
    );

    const ahora = ahoraDe(deps);
    await trx
      .updateTable("sucesos.expedientes_del_suceso")
      .set({
        presentado_en: ahora,
        presentado_por: actorDe(usuario),
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", fila.id)
      .execute();
    // Contrato 7.6.4.2: la presentación cumple el reloj del expediente (`dominio/relojes.ts`).
    await trx
      .updateTable("sucesos.relojes_del_suceso")
      .set({ cumplido_en: ahora, actualizado_en: sql<Date>`now()` })
      .where("suceso_id", "=", sucesoId)
      .where("clave", "=", "expediente")
      .where("cumplido_en", "is", null)
      .where("descartado_en", "is", null)
      .execute();
    const expediente = await armarExpediente(trx, suceso, await leerExpedienteDe(trx, sucesoId));
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "presentar",
      recurso: recursoDelExpediente(fila.id),
      antes: { ...datosAuditados(expediente), version: fila.version, presentadoEn: null, presentadoPor: null },
      despues: datosAuditados(expediente),
    });
    const vence = expediente.reloj?.vence ?? null;
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.expedientePresentado,
      datos: {
        ...recursoDe(suceso),
        expedienteId: fila.id,
        presentadoEn: iso(ahora),
        vence,
        enPlazo: vence === null || ahora.getTime() <= new Date(vence).getTime(),
      },
    });
    return expediente;
  });
}

/** Los expedientes que el usuario puede ver: el alcance se filtra en la consulta (contrato 7.2.10.2). */
export async function listarExpedientes(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  filtro: FiltroDeExpedientes = {},
): Promise<{ expedientes: ExpedienteListado[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = deps.db
    .selectFrom("sucesos.expedientes_del_suceso as e")
    .innerJoin("sucesos.sucesos as s", "s.id", "e.suceso_id")
    .leftJoin("sucesos.relojes_del_suceso as r", (j) =>
      j.onRef("r.suceso_id", "=", "e.suceso_id").on("r.clave", "=", "expediente").on("r.descartado_en", "is", null),
    )
    .select(["e.id", "e.suceso_id", "s.numero", "s.linea", "s.ramal", "e.presentado_en", "r.vence"])
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .orderBy("e.id")
    .limit(limite + 1);
  if (filtro.estado === "pendiente") consulta = consulta.where("e.presentado_en", "is", null);
  if (filtro.estado === "presentado") consulta = consulta.where("e.presentado_en", "is not", null);
  if (filtro.linea) consulta = consulta.where("s.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("s.ramal", "=", filtro.ramal);
  if (filtro.despuesDe) consulta = consulta.where("e.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    expedientes: pagina.map((f) => ({
      id: f.id,
      sucesoId: f.suceso_id,
      numero: f.numero,
      linea: f.linea,
      ramal: f.ramal,
      vence: f.vence ? iso(f.vence) : null,
      presentadoEn: f.presentado_en ? iso(f.presentado_en) : null,
    })),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

// --- Documentos, versiones y firmas -------------------------------------------------------------------------------

/**
 * Lo que audita un documento, reservado o no: ids, tipo, número de versión y las claves de su contenido (T1-471). Nunca los
 * valores, el motivo de la corrección ni la huella: los formularios /02 y /05 llevan los nombres y los legajos del
 * personal (PETG, 06-221 y 06-224; Ley 25.326, arts. 4 y 10), la huella de un contenido corto se recupera probando
 * candidatos, y lo auditado no se puede quitar. Todo eso está en `sucesos.versiones_de_documento`, por `versionId`.
 */
async function documentoAuditado(trx: Trx, d: DocumentoDelSuceso) {
  const { contenido } = await trx
    .selectFrom("sucesos.versiones_de_documento")
    .select("contenido")
    .where("id", "=", d.versionId)
    .executeTakeFirstOrThrow();
  return {
    id: d.id,
    sucesoId: d.sucesoId,
    tipo: d.tipo,
    reservado: d.reservado,
    versionId: d.versionId,
    version: d.version,
    claves: Object.keys(contenido as Record<string, unknown>).sort(),
  };
}

const datosDelDocumento = (s: SucesoDelExpediente, d: DocumentoDelSuceso) => ({
  ...recursoDe(s),
  documentoId: d.id,
  tipo: d.tipo,
  reservado: d.reservado,
  versionId: d.versionId,
  version: d.version,
});

async function documentoVigente(db: Db | Trx, documentoId: string) {
  const d = (await db
    .selectFrom("sucesos.documentos_del_suceso")
    .select(["id", "suceso_id", "tipo", "reservado", "registrado_por", "registrado_en"])
    .where("id", "=", documentoId)
    .executeTakeFirstOrThrow()) as FilaDeDocumento;
  const [vigente] = await versionesDe(db, [documentoId], true);
  if (!vigente) throw new Error(`El documento ${documentoId} no tiene versiones`);
  const firmas = await firmasDe(db, [vigente.id]);
  return documentoDe(d, vigente, firmas.get(vigente.id) ?? []);
}

const textoDe = (valor: string | null | undefined) => (typeof valor === "string" ? valor.trim() : "");

/** Agrega un documento del expediente con su versión 1 (SO-PE-001 V.1.6 a V.1.11 y V.5). */
export async function registrarDocumento(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
  entrada: { tipo: TipoDeDocumento; contenido: Record<string, string> },
): Promise<DocumentoDelSuceso> {
  return enTransaccion(deps.db, async (trx) => {
    // Primero el suceso y después el expediente, en el mismo orden que `editarSuceso`: si no, cada uno espera al otro
    // (40P01).
    const suceso = await sucesoAutorizado(trx, usuario, "escribir", sucesoId, undefined, "compartir");
    const expediente = await bloquearParaAgregar(trx, sucesoId);
    if (!expediente) throw sinExpediente(sucesoId);
    const id = nuevoId("doc");
    const conservar = conservarDe(deps);
    await trx
      .insertInto("sucesos.documentos_del_suceso")
      .values({
        id,
        suceso_id: sucesoId,
        tipo: entrada.tipo,
        conservar_hasta: conservar,
        registrado_por: actorDe(usuario),
      })
      .execute();
    await trx
      .insertInto("sucesos.versiones_de_documento")
      .values({
        id: nuevoId("ver"),
        suceso_id: sucesoId,
        documento_id: id,
        numero: 1,
        contenido: JSON.stringify(entrada.contenido),
        huella: huellaDe(entrada.contenido),
        conservar_hasta: conservar,
        registrado_por: actorDe(usuario),
      })
      .execute();
    const documento = await documentoVigente(trx, id);
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoDelDocumento(id),
      despues: await documentoAuditado(trx, documento),
    });
    await publicar(trx, { ...EVENTOS_DE_SUCESOS.documentoRegistrado, datos: datosDelDocumento(suceso, documento) });
    return documento;
  });
}

/**
 * Corrige un documento: agrega la versión siguiente con su motivo y la anterior queda con sus firmas (REQ-SUC-010).
 * La versión nueva se firma de nuevo: las firmas de la anterior no la cierran.
 */
export async function corregirDocumento(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  documentoId: string,
  entrada: { contenido: Record<string, string>; motivo: string },
): Promise<DocumentoDelSuceso> {
  return enTransaccion(deps.db, async (trx) => {
    // Primero el alcance, sin bloquear nada: quien no ve el documento recibe 404 sin esperar bloqueos ajenos.
    const { documento: pedido } = await documentoAutorizado(trx, usuario, "escribir", documentoId);
    // Suceso, expediente y después el documento: la corrección espera a quien edita el suceso o presenta, y a las
    // correcciones y firmas que llegaron antes. Con las filas bloqueadas, se vuelve a autorizar.
    await bloquearParaCorregirOFirmar(trx, pedido.suceso_id);
    const { documento, suceso } = await documentoAutorizado(trx, usuario, "escribir", documentoId);
    const motivo = textoDe(entrada.motivo);
    if (!motivo) {
      throw new ErrorDeDominio({
        codigo: "correccion-sin-motivo",
        titulo: "La corrección dice su motivo",
        errores: [{ campo: "motivo", mensaje: "Contá por qué se corrige el documento" }],
      });
    }
    // El bloqueo del documento ordena las correcciones concurrentes (y el trigger `version_consecutiva` lo repite).
    await trx
      .selectFrom("sucesos.documentos_del_suceso")
      .select("id")
      .where("id", "=", documentoId)
      .forUpdate()
      .execute();
    const anterior = await documentoVigente(trx, documentoId);
    await trx
      .insertInto("sucesos.versiones_de_documento")
      .values({
        id: nuevoId("ver"),
        suceso_id: documento.suceso_id,
        documento_id: documentoId,
        numero: anterior.version + 1,
        contenido: JSON.stringify(entrada.contenido),
        huella: huellaDe(entrada.contenido),
        motivo,
        conservar_hasta: conservarDe(deps),
        registrado_por: actorDe(usuario),
      })
      .execute();
    const corregido = await documentoVigente(trx, documentoId);
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "corregir",
      recurso: recursoDelDocumento(documentoId),
      antes: await documentoAuditado(trx, anterior),
      despues: await documentoAuditado(trx, corregido),
    });
    await publicar(trx, { ...EVENTOS_DE_SUCESOS.documentoCorregido, datos: datosDelDocumento(suceso, corregido) });
    return corregido;
  });
}

const firmaRegistradaDe = (
  f: {
    id: string;
    firmante: Firmante;
    firmado_por: string;
    cargo_ocupado: string | null;
    firmado_en: Date;
    version_id: string;
    huella: string;
  },
  d: { id: string; suceso_id: string; reservado: boolean },
  numero: number,
): FirmaRegistrada => ({
  id: f.id,
  sucesoId: d.suceso_id,
  documentoId: d.id,
  versionId: f.version_id,
  version: numero,
  firmante: f.firmante,
  huella: d.reservado ? null : f.huella,
  firmadoPor: f.firmado_por,
  cargoOcupado: f.cargo_ocupado,
  firmadoEn: iso(f.firmado_en),
});

/**
 * Firma la versión vigente del documento por el cargo que su formulario pide. `version` es la que vio quien firma: si
 * ya no es la vigente, 409 (no se firma algo que no se leyó).
 */
export async function firmarDocumento(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  documentoId: string,
  entrada: { firmante: Firmante; version: number },
): Promise<FirmaRegistrada> {
  return enTransaccion(deps.db, async (trx) => {
    // Lo que vio quien firma (con su autorización, sin bloquear nada: quien no ve el documento recibe 404 sin esperar
    // bloqueos ajenos) y después los bloqueos. Si en el medio una edición del expediente cambió quién firma (el
    // operador o su empresa), la firma no se pone sobre algo que ya no es lo que leyó (409). Otro cambio del
    // expediente no la frena: lo que exige la firma lo deciden `validarQuienFirma` y la versión vigente.
    const { documento: pedido } = await documentoAutorizado(trx, usuario, "escribir", documentoId, {
      delOperador: true,
    });
    const vista = await filaDelExpediente(trx, pedido.suceso_id);
    const bloqueado = await bloquearParaCorregirOFirmar(trx, pedido.suceso_id);
    if (
      !vista ||
      !bloqueado ||
      vista.con_operador !== bloqueado.con_operador ||
      vista.empresa_operadora !== bloqueado.empresa_operadora
    ) {
      throw expedienteCambiado();
    }
    const { documento, suceso } = await documentoAutorizado(trx, usuario, "escribir", documentoId, {
      delOperador: true,
    });
    validarFirmante(documento.tipo, entrada.firmante);
    // ADR 0013: además de la empresa y el rol de base, quien firma ocupa el cargo en la línea y el ramal del suceso.
    const cargoOcupado = textoDeCargo(
      validarQuienFirma(entrada.firmante, usuario, {
        empresaDelSuceso: suceso.empresa_id,
        empresaOperadora: await empresaOperadoraDe(trx, suceso.id),
        linea: suceso.linea,
        ramal: suceso.ramal,
      }),
    );
    const vigente = await documentoVigente(trx, documentoId);
    if (vigente.version !== entrada.version) {
      throw new ErrorDeDominio({
        codigo: "conflicto",
        titulo: "Esa versión ya no es la vigente",
        estado: 409,
        detalle: `Se firma la versión ${vigente.version}: volvé a leer el documento`,
      });
    }
    const huella = (
      await trx
        .selectFrom("sucesos.versiones_de_documento")
        .select("huella")
        .where("id", "=", vigente.versionId)
        .executeTakeFirstOrThrow()
    ).huella;
    const yaFirmo = await trx
      .selectFrom("sucesos.firmas_de_documento")
      .select("firmante")
      .where("version_id", "=", vigente.versionId)
      .where("firmado_por", "=", actorDe(usuario))
      .executeTakeFirst();
    if (yaFirmo && yaFirmo.firmante !== entrada.firmante) throw firmoOtroCargo(yaFirmo.firmante);
    const id = nuevoId("fir");
    await sinDuplicado(
      conflictoSiNoEsVigente(
        trx
          .insertInto("sucesos.firmas_de_documento")
          .values({
            id,
            suceso_id: documento.suceso_id,
            version_id: vigente.versionId,
            firmante: entrada.firmante,
            huella,
            firmado_por: actorDe(usuario),
            cargo_ocupado: cargoOcupado,
            firmado_en: ahoraDe(deps),
            conservar_hasta: conservarDe(deps),
          })
          .execute(),
      ),
      `La versión ${vigente.version} ya tiene la firma de ese cargo, o ya la firmaste con otro`,
    );
    const fila = await trx
      .selectFrom("sucesos.firmas_de_documento")
      .select(["id", "firmante", "firmado_por", "cargo_ocupado", "firmado_en", "version_id", "huella"])
      .where("id", "=", id)
      .executeTakeFirstOrThrow();
    const firma = firmaRegistradaDe(fila, documento, vigente.version);
    // La huella de lo firmado es la del contenido: está en la firma y en la versión, no en la auditoría (T1-471).
    const { huella: _huella, ...firmaAuditada } = firma;
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "firmar",
      recurso: recursoDeLaFirma(id),
      // El cargo y quién lo ocupaba al firmar (ADR 0013).
      despues: {
        ...firmaAuditada,
        cargo: CARGO_DEL_FIRMANTE[entrada.firmante],
        reservado: documento.reservado,
        tipo: documento.tipo,
      },
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.documentoFirmado,
      datos: {
        ...datosDelDocumento(suceso, vigente),
        firmaId: id,
        firmante: entrada.firmante,
        cargo: CARGO_DEL_FIRMANTE[entrada.firmante],
        cargoOcupado,
        firmadoPor: actorDe(usuario),
      },
    });
    return firma;
  });
}

const expedienteCambiado = () =>
  new ErrorDeDominio({
    codigo: "conflicto",
    titulo: "Cambió quién firma mientras firmabas",
    estado: 409,
    detalle: "Otra persona cambió el operador del expediente o su empresa: volvé a leer el documento antes de firmarlo",
  });

/** Una persona firma un solo cargo por versión: el acta conjunta no la completa una sola persona (SO-PE-001 V.5). */
const firmoOtroCargo = (cargo: Firmante) =>
  new ErrorDeDominio({
    codigo: "conflicto",
    titulo: "Ya firmaste esta versión con otro cargo",
    estado: 409,
    detalle: `Firmaste esta versión como ${FIRMANTES[cargo]}: cada cargo lo firma una persona distinta`,
  });

/** La base rechaza una firma sobre una versión que dejó de ser la vigente (una corrección concurrente): 409. */
async function conflictoSiNoEsVigente<T>(trabajo: Promise<T>): Promise<T> {
  try {
    return await trabajo;
  } catch (error) {
    if ((error as { code?: string }).code === "23514") {
      throw new ErrorDeDominio({
        codigo: "conflicto",
        titulo: "Esa versión ya no es la vigente",
        estado: 409,
        detalle: "Otra persona corrigió el documento mientras firmabas: volvé a leerlo",
      });
    }
    throw error;
  }
}

/** Un documento con todas sus versiones y firmas; si es reservado, ninguna con su contenido. */
export async function leerDocumento(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  documentoId: string,
): Promise<DocumentoConVersiones> {
  await documentoAutorizado(deps.db, usuario, "leer", documentoId, { delOperador: true });
  const vigente = await documentoVigente(deps.db, documentoId);
  const versiones = await versionesDe(deps.db, [documentoId], false);
  const firmas = await firmasDe(
    deps.db,
    versiones.map((v) => v.id),
  );
  return {
    ...vigente,
    versiones: versiones.map((v) => ({
      id: v.id,
      numero: v.numero,
      contenido: vigente.reservado ? null : contenidoDe(v),
      huella: vigente.reservado ? null : v.huella,
      motivo: vigente.reservado ? null : v.motivo,
      firmas: firmas.get(v.id) ?? [],
      registradoPor: v.registrado_por,
      registradoEn: iso(v.registrado_en),
    })),
  };
}

/** Una firma por su id, si el usuario ve el suceso del que cuelga o es la que él mismo puso por el operador. */
export async function leerFirma(deps: DependenciasDelPlan, usuario: Usuario, firmaId: string) {
  const fila = await deps.db
    .selectFrom("sucesos.firmas_de_documento as f")
    .innerJoin("sucesos.versiones_de_documento as v", "v.id", "f.version_id")
    .innerJoin("sucesos.documentos_del_suceso as d", "d.id", "v.documento_id")
    .select([
      "f.id",
      "f.firmante",
      "f.firmado_por",
      "f.cargo_ocupado",
      "f.firmado_en",
      "f.version_id",
      "f.huella",
      "f.suceso_id",
      "v.numero",
      "d.id as documento_id",
      "d.reservado",
    ])
    .where("f.id", "=", firmaId)
    .executeTakeFirst();
  if (!fila) throw noEncontrado("Firma", firmaId);
  const pedido = { tipo: "Firma", id: firmaId };
  try {
    await sucesoAutorizado(deps.db, usuario, "leer", fila.suceso_id, pedido);
  } catch (error) {
    // SO-001 IV.4.5 y SO-PE-001 V.5: quien firmó por el operador lee su propia firma, con el alcance con que llega al
    // documento firmado; del resto del suceso, nada (contrato 7.2.10.2).
    const propiaDelOperador = CARGOS_DEL_OPERADOR.includes(fila.firmante) && fila.firmado_por === actorDe(usuario);
    if (!es404(error) || !propiaDelOperador) throw error;
    try {
      await documentoAutorizado(deps.db, usuario, "leer", fila.documento_id, { delOperador: true });
    } catch (otro) {
      if (es404(otro)) throw noEncontrado(pedido.tipo, pedido.id);
      throw otro;
    }
  }
  return firmaRegistradaDe(
    fila,
    { id: fila.documento_id, suceso_id: fila.suceso_id, reservado: fila.reservado },
    fila.numero,
  );
}
