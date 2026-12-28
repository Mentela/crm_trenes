// Acta del inventario inicial firmada fuera del sistema, con su PDF y la huella comunicada y encadenada (REQ-BIE-006;
// contrato 5.4.2, 6.1 y 34.3; ADR 0017, opción A + D; T1-167).
//
// A: congelar guarda el contenido y su huella, sin nada que diga que alguien firmó; la huella se imprime en el acta y
// las partes la firman como la firmen. Después, un paso propio carga el PDF del acta firmada (almacén con bloqueo
// COMPLIANCE) y la «constancia de quién firmó según el acta» de cada parte, con quién la cargó y cuándo.
// D: la carga del acta y cada comunicación fehaciente de la huella (contrato 34.3) se encadenan en la auditoría, y el
// módulo guarda la secuencia y la huella de ese registro. La verificación compara contra ese registro, que comprueba
// `comprobarRegistro` de `@crm/auditoria` (T1-182) sin leer el esquema `auditoria`, y lee cada PDF con `almacen.leer`,
// que verifica su SHA-256. Quién firmó lo verifica una persona mirando el PDF: el sistema no lo afirma.
//
// Lo que entra en COMPLIANCE no se borra: antes de subir nada, el inventario se busca con la empresa del usuario, se
// exige escribir sobre su empresa y línea, y el archivo se valida (solo PDF, hasta el tamaño máximo de las cargas).
import { type Almacen, type AlmacenS3, validarClaveComun } from "@crm/archivos";
import { auditar, historialDelModulo, type PaginaDelHistorial } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, type Recurso, type Usuario } from "@crm/identidad";
import { conflicto, ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import {
  type DatosActaDelInventarioCargada,
  type DatosHuellaDelInventarioComunicada,
  EVENTOS_DE_BIENES,
} from "../contratos.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import {
  type ConstanciaDeParte,
  type ConstanciaGuardada,
  type DestinatarioDeLaHuella,
  type EntradaDeComunicacion,
  type EntradaDeConstancias,
  faltaComunicarA,
  type MedioFehaciente,
  validarComunicacion,
  validarConstancias,
} from "../dominio/actaDelInventario.ts";
import { fechaArgentina } from "../dominio/bienes.ts";
import { huellaDeContenido } from "../dominio/huella.ts";
import { actorDe, ahoraDe, type DependenciasDeBienes } from "./bienes.ts";
import { type Db, instante, type Trx } from "./comun.ts";
import {
  type ArchivoGuardadoDelActa,
  almacenDeLasActas,
  contenidoContraElAlmacen,
  contraElRegistro as contraElRegistroDe,
  incompleto,
  type PdfNuevo,
  type RegistroEncadenado,
  subirPdf,
  validarPdf,
} from "./evidencias.ts";
import {
  alertarContenidoAlterado,
  alertarLecturaFallida,
  alertarManipulacion,
  alertarSinVerificar,
  contraElHistorial,
  type LogDeLaVerificacion,
  type ManipulacionDeUnPdf,
  type PdfAlterado,
  type PdfSinVerificar,
  type PdfVerificado,
} from "./historialDeLosPdfDelActa.ts";
import { asentarIntencionDePdf, registrarIntencionDePdf } from "./intencionesDePdfDelActa.ts";
import { type DuenoDeLosTextos, guardarTextos } from "./textosDeLaAuditoria.ts";

export type { ArchivoGuardadoDelActa, PdfNuevo, RegistroEncadenado } from "./evidencias.ts";

export const TIPO_DEL_INVENTARIO = "InventarioInicial";
/** El tipo con que se audita el inventario: el recurso es `bienes.inventario-inicial/<id>`. */
const TIPO_EN_LA_AUDITORIA = "inventario-inicial";
export const recursoDeInventario = (id: string) => `bienes.${TIPO_EN_LA_AUDITORIA}/${id}`;
export const recursoDelInventario = (inventario: { id?: string; empresaId: string; linea: string }): Recurso => ({
  tipo: TIPO_DEL_INVENTARIO,
  ...(inventario.id ? { id: inventario.id } : {}),
  empresa: inventario.empresaId,
  linea: inventario.linea,
});

/** Acciones con que se encadenan en la auditoría el congelamiento, la carga del acta y cada comunicación. */
export const ACCIONES_ENCADENADAS = {
  congelar: "congelar",
  cargarActa: "cargar-acta",
  comunicarHuella: "comunicar-huella",
} as const;

/** El acta firmada fuera del sistema, cargada con su PDF y la constancia de quién firmó según el acta. */
export type ActaDelInventario = {
  id: string;
  /** La huella del contenido del inventario al cargarla: la que va impresa en el acta. */
  huellaDelContenido: string;
  archivo: ArchivoGuardadoDelActa;
  /**
   * Constancia de quién firmó según el acta: lo que figura en el PDF, cargado por una persona. Del documento lleva solo el
   * id con que está guardado (T1-499).
   */
  constancias: ConstanciaGuardada[];
  cargadaPor: string;
  cargadaEn: string;
  registro: RegistroEncadenado;
};

/** Una comunicación fehaciente de la huella (contrato 34.3), con su constancia de envío o recepción. */
export type ComunicacionDeLaHuella = {
  id: string;
  medio: MedioFehaciente;
  destinatarios: DestinatarioDeLaHuella[];
  fechaDeEnvio: string;
  huellaDelContenido: string;
  huellaDelActa: string;
  constanciaDeEnvio: ArchivoGuardadoDelActa;
  registradaPor: string;
  registradaEn: string;
  registro: RegistroEncadenado;
};

/**
 * Comunicaciones fehacientes de la huella por inventario (contrato 34.3): las tres partes (CNRT, Concedente y BCyL),
 * por más de un medio y con reenvíos de sobra. Cada una suma un PDF que la verificación lee del almacén y un registro
 * que `comprobarRegistro` comprueba recorriendo la cadena: sin tope, la verificación se haría tan lenta como se quiera.
 */
export const TOPE_DE_COMUNICACIONES = 30;

export type PedidoDeActa = EntradaDeConstancias & { archivo?: PdfNuevo | null };

export type PedidoDeComunicacion = EntradaDeComunicacion & { constanciaDeEnvio?: PdfNuevo | null };

// ---------------------------------------------------------------------------------------------------------------------
// Lectura

const numero = (valor: string | number) => Number(valor);

/** El acta de un inventario y sus comunicaciones, en el orden en que se registraron. */
export async function pruebasDelInventario(
  db: Db | Trx,
  inventarioId: string,
): Promise<{ acta: ActaDelInventario | null; comunicaciones: ComunicacionDeLaHuella[] }> {
  const fila = await db
    .selectFrom("bienes.actas_de_inventario_inicial")
    .selectAll()
    .where("inventario_id", "=", inventarioId)
    .executeTakeFirst();
  const acta: ActaDelInventario | null = fila
    ? {
        id: fila.id,
        huellaDelContenido: fila.huella_del_contenido,
        archivo: {
          clave: fila.archivo_clave,
          version: fila.archivo_version,
          huella: fila.archivo_huella,
          tamano: numero(fila.archivo_tamano),
        },
        constancias: fila.constancias as ConstanciaGuardada[],
        cargadaPor: fila.cargada_por,
        cargadaEn: instante(fila.cargada_en),
        registro: { secuencia: numero(fila.auditoria_secuencia), huella: fila.auditoria_huella },
      }
    : null;
  const filas = await db
    .selectFrom("bienes.comunicaciones_de_la_huella")
    .selectAll()
    .select(sql<string>`fecha_de_envio::text`.as("fecha_de_envio"))
    .where("inventario_id", "=", inventarioId)
    .orderBy("registrada_en")
    .orderBy("id")
    .execute();
  const comunicaciones = filas.map(
    (c): ComunicacionDeLaHuella => ({
      id: c.id,
      medio: c.medio as MedioFehaciente,
      destinatarios: c.destinatarios as DestinatarioDeLaHuella[],
      fechaDeEnvio: c.fecha_de_envio,
      huellaDelContenido: c.huella_del_contenido,
      huellaDelActa: c.huella_del_acta,
      constanciaDeEnvio: {
        clave: c.constancia_clave,
        version: c.constancia_version,
        huella: c.constancia_huella,
        tamano: numero(c.constancia_tamano),
      },
      registradaPor: c.registrada_por,
      registradaEn: instante(c.registrada_en),
      registro: { secuencia: numero(c.auditoria_secuencia), huella: c.auditoria_huella },
    }),
  );
  return { acta, comunicaciones };
}

// ---------------------------------------------------------------------------------------------------------------------
// Autorización y archivo, antes de subir nada

type InventarioParaElActa = {
  id: string;
  empresaId: string;
  linea: string;
  fechaDelActa: string;
  huella: string;
  contenido: unknown;
};

/**
 * El inventario de la empresa del usuario (nunca la del cuerpo) con `exigir(usuario, "escribir", …)` sobre su empresa
 * y línea: si no existe, es de otra empresa o está fuera del alcance, 404; sin permiso de escritura, 403.
 */
async function inventarioParaEscribir(db: Db | Trx, usuario: Usuario, id: string): Promise<InventarioParaElActa> {
  const fila = await db
    .selectFrom("bienes.inventarios_iniciales")
    .select([
      "id",
      "empresa_id",
      "linea",
      sql<string>`fecha_del_acta::text`.as("fecha_del_acta"),
      "huella",
      "contenido",
    ])
    .where("id", "=", id)
    .where("empresa_id", "=", usuario.empresa)
    .executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO_DEL_INVENTARIO, id);
  const inventario = {
    id: fila.id,
    empresaId: fila.empresa_id,
    linea: fila.linea,
    fechaDelActa: fila.fecha_del_acta,
    huella: fila.huella,
    contenido: fila.contenido,
  };
  exigir(usuario, "escribir", recursoDelInventario(inventario));
  return inventario;
}

/** El contenido tiene que seguir dando su huella: no se imprime ni se comunica la huella de algo alterado. */
function huellaVigente(inventario: InventarioParaElActa): string {
  const huella = huellaDeContenido(inventario.contenido);
  if (huella !== inventario.huella) {
    throw conflicto(
      `El contenido del inventario ${inventario.id} no da la huella guardada: verificalo antes de cargar su acta`,
    );
  }
  return huella;
}

/**
 * Ordena dos cargas del acta (o una carga y una comunicación) del mismo inventario. La verificación no lo toma
 * (T1-294): lee en una foto `repeatable read`, en la que una carga en curso no se ve ni a medias, porque su fila y su
 * registro encadenado se escriben en la misma transacción.
 */
export const candadoDelActa = (trx: Trx, inventarioId: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`bienes.acta-del-inventario/${inventarioId}`}, 0))`.execute(trx);

/** 422 antes de subir nada: lo que entra en COMPLIANCE no se borra. */
function exigirLugarParaComunicar(inventarioId: string, comunicaciones: number) {
  if (comunicaciones < TOPE_DE_COMUNICACIONES) return;
  throw new ErrorDeDominio({
    codigo: "tope-de-comunicaciones",
    titulo: "El inventario llegó al tope de comunicaciones de la huella",
    estado: 422,
    detalle:
      `El inventario ${inventarioId} ya tiene ${comunicaciones} comunicaciones de la huella; ` +
      `el tope es ${TOPE_DE_COMUNICACIONES} (contrato 34.3)`,
  });
}

const yaCargada = (inventarioId: string) =>
  conflicto(`El acta del inventario ${inventarioId} ya está cargada: no se edita ni se reemplaza (contrato 5.4.2)`);

// ---------------------------------------------------------------------------------------------------------------------
// Escritura

/**
 * Carga el acta firmada fuera del sistema (REQ-BIE-006; ADR 0017, A + D): el PDF (al almacén, con su SHA-256) y la
 * constancia de quién firmó según el acta de las tres partes. Antes de subir nada: el inventario de la empresa del
 * usuario y `exigir` escribir (404/403), solo PDF (415), hasta el tamaño máximo (413), las tres partes y el PDF (422 con
 * todas las faltas), una sola acta (409) y el almacén configurado (503). En una transacción: la auditoría encadena la
 * huella del contenido, la del PDF y las constancias, y el acta guarda la secuencia y la huella de ese registro.
 */
export async function cargarActaDelInventarioInicial(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  inventarioId: string,
  pedido: PedidoDeActa,
): Promise<ActaDelInventario> {
  const inventario = await inventarioParaEscribir(deps.db, usuario, inventarioId);
  const { pdf, errores: erroresDelPdf } = validarPdf(deps, pedido.archivo, "archivo");
  const { constancias: cargadas, errores } = validarConstancias(
    pedido,
    inventario.fechaDelActa,
    fechaArgentina(ahoraDe(deps)),
  );
  const faltas = [...errores, ...erroresDelPdf];
  if (faltas.length > 0 || !pdf) {
    throw incompleto("acta-incompleta", "Falta lo que figura en el acta o su PDF (contrato 5.4.2)", faltas);
  }
  if ((await pruebasDelInventario(deps.db, inventarioId)).acta) throw yaCargada(inventarioId);
  const almacen = almacenDeLasActas(deps);
  const huellaDelContenido = huellaVigente(inventario);

  const id = nuevoId("aii");
  const clave = `bienes/${inventario.empresaId}/inventarios-iniciales/${inventarioId}/actas/${id}.pdf`;
  validarClaveComun(clave);
  // T1-217: antes de subir, la intención del PDF queda en la base; si la transacción de abajo falla (por ejemplo, otra
  // carga a la par ganó el candado), la conciliación marca el archivo huérfano (ADR 0002: no se borra).
  const intencionId = await registrarIntencionDePdf(deps.db, {
    inventario,
    tipo: "acta",
    documentoId: id,
    clave,
    pdf,
    registradaPor: actorDe(usuario),
    registradaEn: ahoraDe(deps),
  });
  const archivo = await subirPdf(almacen, clave, pdf);

  return enTransaccion(deps.db, async (trx) => {
    await candadoDelActa(trx, inventarioId);
    if ((await pruebasDelInventario(trx, inventarioId)).acta) throw yaCargada(inventarioId);
    await asentarIntencionDePdf(trx, intencionId);
    const cargadaPor = actorDe(usuario);
    const cargadaEn = instante(ahoraDe(deps));
    // T1-499 (Ley 25.326): el documento de quien firmó va a la tabla reservada; el acta y su registro encadenado llevan
    // las mismas constancias, con el id de esa fila, y la verificación las compara como siempre.
    const dueno = { actor: cargadaPor, recurso: recursoDeInventario(inventarioId), empresaId: inventario.empresaId };
    const constancias = await guardarDocumentos(trx, dueno, cargadas);
    const registro = await auditar<TablasDeBienes>(trx, {
      actor: cargadaPor,
      accion: ACCIONES_ENCADENADAS.cargarActa,
      recurso: recursoDeInventario(inventarioId),
      despues: { actaId: id, inventarioId, huellaDelContenido, archivo, constancias, cargadaPor, cargadaEn },
    });
    await trx
      .insertInto("bienes.actas_de_inventario_inicial")
      .values({
        id,
        inventario_id: inventarioId,
        empresa_id: inventario.empresaId,
        linea: inventario.linea,
        huella_del_contenido: huellaDelContenido,
        archivo_clave: archivo.clave,
        archivo_version: archivo.version,
        archivo_huella: archivo.huella,
        archivo_tamano: archivo.tamano,
        constancias: JSON.stringify(constancias),
        cargada_por: cargadaPor,
        cargada_en: cargadaEn,
        auditoria_secuencia: registro.secuencia,
        auditoria_huella: registro.huella,
      })
      .execute();
    const acta: ActaDelInventario = {
      id,
      huellaDelContenido,
      archivo,
      constancias,
      cargadaPor,
      cargadaEn,
      registro: { secuencia: registro.secuencia, huella: registro.huella },
    };
    const datos: DatosActaDelInventarioCargada = {
      actaId: id,
      inventarioId,
      empresaId: inventario.empresaId,
      linea: inventario.linea,
      huellaDelContenido,
      huellaDelActa: archivo.huella,
      partes: constancias.map((c) => c.parte),
      cargadaEn,
      autor: cargadaPor,
    };
    await publicar(trx, { ...EVENTOS_DE_BIENES.actaDelInventarioCargada, datos });
    return acta;
  });
}

/** Las constancias con el documento de cada representante, si vino, cambiado por el id con que quedó guardado. */
async function guardarDocumentos(
  trx: Trx,
  dueno: DuenoDeLosTextos,
  constancias: readonly ConstanciaDeParte[],
): Promise<ConstanciaGuardada[]> {
  const guardadas: ConstanciaGuardada[] = [];
  for (const [i, { documento, ...constancia }] of constancias.entries()) {
    const textos =
      documento === undefined
        ? []
        : [{ campo: "constancias[].documento", ruta: `constancias[${i}].documento`, texto: documento }];
    const [guardado] = await guardarTextos(trx, dueno, textos);
    guardadas.push(guardado ? { ...constancia, documentoId: guardado.id } : constancia);
  }
  return guardadas;
}

/**
 * Registra la comunicación fehaciente de la huella del contenido y la del PDF del acta (contrato 34.3; ADR 0017, D):
 * medio, destinatarios, fecha de envío y la constancia de envío o recepción (PDF, al almacén con su huella). Mismas
 * comprobaciones que la carga del acta antes de subir nada; sin el acta cargada, 422 `acta-sin-cargar`. En una
 * transacción: la auditoría encadena las tres huellas y la comunicación guarda la secuencia y la huella del registro.
 */
export async function registrarComunicacionDeLaHuella(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  inventarioId: string,
  pedido: PedidoDeComunicacion,
): Promise<ComunicacionDeLaHuella> {
  const inventario = await inventarioParaEscribir(deps.db, usuario, inventarioId);
  const { pdf, errores: erroresDelPdf } = validarPdf(deps, pedido.constanciaDeEnvio, "constanciaDeEnvio");
  const { datos, errores } = validarComunicacion(pedido, inventario.fechaDelActa, fechaArgentina(ahoraDe(deps)));
  const faltas = [...errores, ...erroresDelPdf];
  if (faltas.length > 0 || !pdf || !datos) {
    throw incompleto("comunicacion-incompleta", "La comunicación de la huella está incompleta (contrato 34.3)", faltas);
  }
  const { acta, comunicaciones } = await pruebasDelInventario(deps.db, inventarioId);
  if (!acta) {
    throw new ErrorDeDominio({
      codigo: "acta-sin-cargar",
      titulo: "El acta firmada no está cargada",
      estado: 422,
      detalle: "Se comunica la huella del contenido y la del PDF del acta: cargá el acta firmada primero",
    });
  }
  exigirLugarParaComunicar(inventarioId, comunicaciones.length);
  const almacen = almacenDeLasActas(deps);
  const huellaDelContenido = huellaVigente(inventario);

  const id = nuevoId("chi");
  const clave = `bienes/${inventario.empresaId}/inventarios-iniciales/${inventarioId}/comunicaciones/${id}.pdf`;
  validarClaveComun(clave);
  // T1-217: la intención antes de subir, como en la carga del acta.
  const intencionId = await registrarIntencionDePdf(deps.db, {
    inventario,
    tipo: "constancia-de-envio",
    documentoId: id,
    clave,
    pdf,
    registradaPor: actorDe(usuario),
    registradaEn: ahoraDe(deps),
  });
  const constanciaDeEnvio = await subirPdf(almacen, clave, pdf);

  return enTransaccion(deps.db, async (trx) => {
    await candadoDelActa(trx, inventarioId);
    // Otra vez con el candado: dos pedidos a la par pasaron los dos el control de antes de subir.
    const { n } = await trx
      .selectFrom("bienes.comunicaciones_de_la_huella")
      .select((eb) => eb.fn.countAll<string>().as("n"))
      .where("inventario_id", "=", inventarioId)
      .executeTakeFirstOrThrow();
    exigirLugarParaComunicar(inventarioId, Number(n));
    await asentarIntencionDePdf(trx, intencionId);
    const registradaPor = actorDe(usuario);
    const registradaEn = instante(ahoraDe(deps));
    const comunicada = {
      comunicacionId: id,
      inventarioId,
      ...datos,
      huellaDelContenido,
      huellaDelActa: acta.archivo.huella,
      constanciaDeEnvio,
      registradaPor,
      registradaEn,
    };
    const registro = await auditar<TablasDeBienes>(trx, {
      actor: registradaPor,
      accion: ACCIONES_ENCADENADAS.comunicarHuella,
      recurso: recursoDeInventario(inventarioId),
      despues: comunicada,
    });
    await trx
      .insertInto("bienes.comunicaciones_de_la_huella")
      .values({
        id,
        inventario_id: inventarioId,
        acta_id: acta.id,
        empresa_id: inventario.empresaId,
        linea: inventario.linea,
        medio: datos.medio,
        destinatarios: datos.destinatarios,
        fecha_de_envio: datos.fechaDeEnvio,
        huella_del_contenido: huellaDelContenido,
        huella_del_acta: acta.archivo.huella,
        constancia_clave: constanciaDeEnvio.clave,
        constancia_version: constanciaDeEnvio.version,
        constancia_huella: constanciaDeEnvio.huella,
        constancia_tamano: constanciaDeEnvio.tamano,
        registrada_por: registradaPor,
        registrada_en: registradaEn,
        auditoria_secuencia: registro.secuencia,
        auditoria_huella: registro.huella,
      })
      .execute();
    const evento: DatosHuellaDelInventarioComunicada = {
      comunicacionId: id,
      inventarioId,
      empresaId: inventario.empresaId,
      linea: inventario.linea,
      medio: datos.medio,
      destinatarios: datos.destinatarios,
      fechaDeEnvio: datos.fechaDeEnvio,
      huellaDelContenido,
      huellaDelActa: acta.archivo.huella,
      registradaEn,
      autor: registradaPor,
    };
    await publicar(trx, { ...EVENTOS_DE_BIENES.huellaDelInventarioComunicada, datos: evento });
    return {
      id,
      ...datos,
      huellaDelContenido,
      huellaDelActa: acta.archivo.huella,
      constanciaDeEnvio,
      registradaPor,
      registradaEn,
      registro: { secuencia: registro.secuencia, huella: registro.huella },
    };
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Verificación (ADR 0017, D)

/** Qué se comprobó y contra qué. */
export type Comprobacion = {
  /** `contenido`, `pdf-del-acta` o `constancia-de-envio`. */
  comprobado: "contenido" | "pdf-del-acta" | "constancia-de-envio";
  /** Contra qué: la huella guardada, el almacén (que verifica el SHA-256 al leer) o un registro de la auditoría. */
  contra:
    | "huella-guardada"
    | "almacen"
    | "registro-del-congelamiento"
    | "registro-de-la-carga-del-acta"
    | "registro-de-la-comunicacion";
  coincide: boolean;
  /** No se pudo mirar todo y lo que se miró no muestra un problema: no coincide, pero tampoco hay una alteración vista. */
  sinVerificar?: true;
  /** En palabras: qué registro, qué documento o qué no coincidió. Nunca la clave ni la versión del almacén (T1-356). */
  detalle: string;
};

/** Comprueba un registro encadenado de este inventario (ver `contraElRegistro` de `evidencias.ts`). */
const contraElRegistro = (
  trx: Trx,
  registro: RegistroEncadenado | null,
  inventarioId: string,
  accion: string,
  esperado: Record<string, unknown>,
  nombres: Readonly<Record<string, string>> = {},
) => contraElRegistroDe(trx, registro, recursoDeInventario(inventarioId), "este inventario", accion, esperado, nombres);

/** Lo que dio leer un PDF del almacén. */
export type LecturaDeUnPdf = {
  /** Qué no coincidió o no se pudo verificar, en palabras y sin la clave ni la versión; `null` si está sano. */
  problema: string | null;
  /** Lo mismo, por su código, para la auditoría; vacío si está sano. */
  motivos: PdfVerificado["motivos"];
  /** Si su historial no es el de una sola subida. */
  manipulacion: ManipulacionDeUnPdf | null;
  /** Si el almacén no dejó ver su historial. */
  sinVerificar: PdfSinVerificar | null;
  /** El único problema es que no se pudo verificar: la huella sí coincide. */
  soloSinVerificar: boolean;
};

export type ArchivosLeidos = {
  /** Las lecturas por clave y versión registrada: dos filas con la misma clave y otra versión son dos comprobaciones. */
  porVersion: Map<string, LecturaDeUnPdf>;
  /** Los PDF cuyo contenido no es el registrado, desde que se ven: aunque su lectura no haya llegado a terminar. */
  alterados: PdfAlterado[];
};

export const sinLeerNada = (): ArchivosLeidos => ({ porVersion: new Map(), alterados: [] });

const llaveDe = ({ clave, version }: ArchivoGuardadoDelActa) => JSON.stringify([clave, version]);

type AlmacenConHistorial = Almacen & Pick<AlmacenS3, "versionesDe">;

const comprobacion = (
  comprobado: Comprobacion["comprobado"],
  contra: Comprobacion["contra"],
  problema: string | null,
  enOrden: string,
): Comprobacion => ({ comprobado, contra, coincide: problema === null, detalle: problema ?? enOrden });

/** Un PDF que nombra el inventario: de qué documento es (`aii_…` o `chi_…`) y su archivo registrado. */
type PdfDelInventario = {
  comprobado: PdfVerificado["comprobado"];
  documentoId: string;
  archivo: ArchivoGuardadoDelActa;
};

const pdfDelActa = (acta: ActaDelInventario): PdfDelInventario => ({
  comprobado: "pdf-del-acta",
  documentoId: acta.id,
  archivo: acta.archivo,
});

const constanciaDe = (comunicacion: ComunicacionDeLaHuella): PdfDelInventario => ({
  comprobado: "constancia-de-envio",
  documentoId: comunicacion.id,
  archivo: comunicacion.constanciaDeEnvio,
});

const pdfsDe = (pruebas: { acta: ActaDelInventario | null; comunicaciones: ComunicacionDeLaHuella[] }) => [
  ...(pruebas.acta ? [pdfDelActa(pruebas.acta)] : []),
  ...pruebas.comunicaciones.map(constanciaDe),
];

/**
 * Los PDF del inventario con su clave, su versión y lo que no coincidió de cada uno, para el registro `verificar`: el
 * detalle de las comprobaciones, que también sale en la respuesta, no los nombra (T1-356).
 */
export const pdfsParaAuditar = (
  pruebas: { acta: ActaDelInventario | null; comunicaciones: ComunicacionDeLaHuella[] },
  archivos: ArchivosLeidos,
): PdfVerificado[] =>
  pdfsDe(pruebas).map(({ comprobado, documentoId, archivo }) => ({
    comprobado,
    documentoId,
    clave: archivo.clave,
    version: archivo.version,
    motivos: archivos.porVersion.get(llaveDe(archivo))?.motivos ?? [],
  }));

/** La comprobación de un PDF contra el almacén, nombrado por su documento y no por su clave; si no se leyó, no coincide. */
const contraLoLeido = (
  archivos: ArchivosLeidos,
  { comprobado, documentoId, archivo }: PdfDelInventario,
): Comprobacion => {
  const lectura = archivos.porVersion.get(llaveDe(archivo));
  const nombre =
    comprobado === "pdf-del-acta" ? `PDF del acta ${documentoId}` : `Constancia de la comunicación ${documentoId}`;
  const problema = lectura ? lectura.problema : "no se leyó del almacén";
  return {
    ...comprobacion(
      comprobado,
      "almacen",
      problema === null ? null : `${nombre}: ${problema}`,
      `${nombre}: el almacén lo tiene con su SHA-256 y una sola versión, la registrada`,
    ),
    ...(lectura?.soloSinVerificar ? { sinVerificar: true as const } : {}),
  };
};

export type PruebaDelInventario = {
  comprobaciones: Comprobacion[];
  actaCargada: boolean;
  comunicadaA: DestinatarioDeLaHuella[];
  faltaComunicarA: DestinatarioDeLaHuella[];
};

/** Las columnas de la fila del inventario que el registro del congelamiento tiene que repetir, y cómo nombrarlas. */
export type FilaContraElCongelamiento = {
  esperado: Record<string, unknown>;
  nombres: Readonly<Record<string, string>>;
};

const historialDeBienes = historialDelModulo("bienes");

/** Un registro encadenado de este inventario, tal como lo da el historial (sin huellas). */
type RegistroDelInventario = { secuencia: number; accion: string };

/** Las acciones que se cruzan con las filas: las de la carga del acta y de cada comunicación (ADR 0017, D). */
const ACCIONES_CRUZADAS = [ACCIONES_ENCADENADAS.cargarActa, ACCIONES_ENCADENADAS.comunicarHuella] as const;

/**
 * Los registros `cargar-acta` y `comunicar-huella` del inventario en la auditoría, de todas las páginas, con la lectura
 * pública de `@crm/auditoria` atada a este módulo (`historialDelModulo`, T1-187): el módulo no lee el esquema
 * `auditoria`. El historial no devuelve huellas; el cruce con las filas es por secuencia, acción y recurso.
 * El inventario es por empresa y línea, sin ramal: el pedido no lleva `ramales`, así que el ramal del recurso no filtra
 * nada y va vacío (si el historial llegara a exigirlo, falla acá y no se lee de más).
 * T1-294: el historial filtra las acciones en la consulta (T1-293), así los `verificar` y los demás registros del
 * inventario no se leen: con el tope de comunicaciones (`TOPE_DE_COMUNICACIONES`) son a lo sumo 31 registros, una
 * página, por más verificaciones que se hayan hecho.
 */
async function registrosEncadenados(
  trx: Trx,
  inventario: { id: string; empresaId: string },
): Promise<RegistroDelInventario[]> {
  const registros: RegistroDelInventario[] = [];
  let despuesDe: number | null = null;
  do {
    const pagina: PaginaDelHistorial = await historialDeBienes<TablasDeBienes>(trx, {
      modulo: "bienes",
      tipo: TIPO_EN_LA_AUDITORIA,
      recursos: [{ id: inventario.id, empresa: inventario.empresaId, ramal: "" }],
      empresa: inventario.empresaId,
      acciones: ACCIONES_CRUZADAS,
      ...(despuesDe === null ? {} : { despuesDe }),
    });
    for (const r of pagina.registros) registros.push({ secuencia: r.secuencia, accion: r.accion });
    despuesDe = pagina.siguiente;
  } while (despuesDe !== null);
  return registros;
}

/**
 * ADR 0017 (D): cada registro `cargar-acta` y `comunicar-huella` del inventario tiene que tener su fila, y cada fila
 * apuntar a uno de esos registros, distinto del de las demás. Una fila borrada o desenganchada saltando los triggers
 * (`rechazar_borrado`, `constancia_inmutable`) deja su registro sin fila. Solo devuelve lo que no coincide: cada
 * problema es una comprobación con la secuencia en el detalle. Si la fila apunta a un registro que sí es de su acción,
 * lo que guarda lo compara `contraElRegistro` (con `comprobarRegistro`, la única que mira la huella).
 */
function cruceConLasFilas(
  registros: RegistroDelInventario[],
  pruebas: { acta: ActaDelInventario | null; comunicaciones: ComunicacionDeLaHuella[] },
): Comprobacion[] {
  const pasos = [
    {
      accion: ACCIONES_ENCADENADAS.cargarActa,
      comprobado: "pdf-del-acta",
      contra: "registro-de-la-carga-del-acta",
      fila: "El acta",
      tabla: "bienes.actas_de_inventario_inicial",
      filas: pruebas.acta ? [pruebas.acta] : [],
    },
    {
      accion: ACCIONES_ENCADENADAS.comunicarHuella,
      comprobado: "constancia-de-envio",
      contra: "registro-de-la-comunicacion",
      fila: "La comunicación",
      tabla: "bienes.comunicaciones_de_la_huella",
      filas: pruebas.comunicaciones,
    },
  ] as const;
  const problemas: Comprobacion[] = [];
  for (const paso of pasos) {
    const problema = (detalle: string) =>
      problemas.push({ comprobado: paso.comprobado, contra: paso.contra, coincide: false, detalle });
    const delHistorial = new Set(registros.filter((r) => r.accion === paso.accion).map((r) => r.secuencia));
    const filasPorRegistro = new Map<number, string[]>();
    for (const f of paso.filas) {
      filasPorRegistro.set(f.registro.secuencia, [...(filasPorRegistro.get(f.registro.secuencia) ?? []), f.id]);
    }
    for (const secuencia of delHistorial) {
      if (filasPorRegistro.has(secuencia)) continue;
      problema(
        `El registro ${secuencia} de la auditoría (${paso.accion}) de este inventario no tiene su fila en ` +
          `${paso.tabla}: se borró o se desenganchó`,
      );
    }
    for (const [secuencia, ids] of filasPorRegistro) {
      if (!delHistorial.has(secuencia)) {
        problema(
          `${paso.fila} ${ids.join(", ")} apunta al registro ${secuencia}, que no es un registro ` +
            `«${paso.accion}» de este inventario en la auditoría`,
        );
      } else if (ids.length > 1) {
        problema(`Las filas ${ids.join(", ")} apuntan al mismo registro ${secuencia} de la auditoría (${paso.accion})`);
      }
    }
  }
  return problemas;
}

/**
 * Lo que la verificación compara fuera de la fila del inventario: la huella recalculada y las columnas de la línea de
 * base de la fila contra el registro del congelamiento; el PDF del acta contra el almacén y, con las constancias, contra el registro de su carga; cada
 * constancia de envío contra el almacén y cada comunicación contra su registro. Los PDF se leen antes de abrir la
 * transacción (`leerArchivos`) y los registros se comprueban en ella.
 */
export async function pruebaDelInventario(
  trx: Trx,
  inventario: {
    id: string;
    empresaId: string;
    registro: RegistroEncadenado | null;
    huellaRecalculada: string;
    fila: FilaContraElCongelamiento;
  },
  pruebas: { acta: ActaDelInventario | null; comunicaciones: ComunicacionDeLaHuella[] },
  archivos: ArchivosLeidos,
): Promise<PruebaDelInventario> {
  const { id, huellaRecalculada, fila } = inventario;
  const comprobaciones: Comprobacion[] = [];
  const delCongelamiento = await contraElRegistro(
    trx,
    inventario.registro,
    id,
    ACCIONES_ENCADENADAS.congelar,
    { huella: huellaRecalculada, ...fila.esperado },
    fila.nombres,
  );
  comprobaciones.push(
    comprobacion(
      "contenido",
      "registro-del-congelamiento",
      delCongelamiento,
      `El contenido y las columnas de la línea de base coinciden con el registro ${inventario.registro?.secuencia} ` +
        "de la auditoría (congelar)",
    ),
  );
  const { acta, comunicaciones } = pruebas;
  if (acta) {
    comprobaciones.push(contraLoLeido(archivos, pdfDelActa(acta)));
    const delActa = await contraElRegistro(trx, acta.registro, id, ACCIONES_ENCADENADAS.cargarActa, {
      actaId: acta.id,
      huellaDelContenido: huellaRecalculada,
      archivo: acta.archivo,
      constancias: acta.constancias,
    });
    comprobaciones.push(
      comprobacion(
        "pdf-del-acta",
        "registro-de-la-carga-del-acta",
        delActa,
        `El contenido, el PDF y la constancia de quién firmó según el acta coinciden con el registro ` +
          `${acta.registro.secuencia} de la auditoría (cargar-acta)`,
      ),
    );
  }
  for (const c of comunicaciones) {
    comprobaciones.push(contraLoLeido(archivos, constanciaDe(c)));
    const problema = await contraElRegistro(trx, c.registro, id, ACCIONES_ENCADENADAS.comunicarHuella, {
      comunicacionId: c.id,
      medio: c.medio,
      destinatarios: c.destinatarios,
      fechaDeEnvio: c.fechaDeEnvio,
      huellaDelContenido: huellaRecalculada,
      huellaDelActa: acta?.archivo.huella ?? null,
      constanciaDeEnvio: c.constanciaDeEnvio,
    });
    comprobaciones.push(
      comprobacion(
        "constancia-de-envio",
        "registro-de-la-comunicacion",
        problema,
        `La comunicación ${c.id} (${c.medio}, ${c.fechaDeEnvio}) coincide con el registro ${c.registro.secuencia} ` +
          "de la auditoría (comunicar-huella)",
      ),
    );
  }
  comprobaciones.push(...cruceConLasFilas(await registrosEncadenados(trx, inventario), pruebas));
  const comunicadaA = [...new Set(comunicaciones.flatMap((c) => c.destinatarios))];
  return {
    comprobaciones,
    actaCargada: acta !== null,
    comunicadaA,
    faltaComunicarA: faltaComunicarA(comunicaciones),
  };
}

/** El almacén de las actas, con `versionesDe` (`crearAlmacen` de `@crm/archivos` lo trae): sin él, 503. */
function almacenConHistorial(deps: DependenciasDeBienes): AlmacenConHistorial {
  const almacen = almacenDeLasActas(deps);
  if (typeof (almacen as Partial<AlmacenConHistorial>).versionesDe === "function") {
    return almacen as AlmacenConHistorial;
  }
  throw new ErrorDeDominio({
    codigo: "almacen-sin-historial",
    titulo: "El almacén de las actas no puede listar las versiones de un archivo",
    estado: 503,
    detalle: "Sin el historial de cada PDF no se puede saber si se borró y se volvió a subir: no se verifica a medias",
  });
}

/**
 * Lee del almacén el PDF del acta y cada constancia de envío que `leidos` no tiene, y suma a `leidos` qué no coincidió en
 * cada uno (o `null`), por su clave y su versión. Además de la huella de la versión registrada (`contenidoContraElAlmacen`), mira
 * el historial de la clave (`contraElHistorial`, T1-356; contrato 5.4.2 y 34.3): una re-subida con los mismos bytes tiene la misma
 * huella. Cada manipulación se alerta y queda en `leidos` apenas se ve, y el contenido alterado, antes de pedir el
 * historial: si después falla otra lectura, del mismo PDF o de otro, quien llama los tiene para auditarlos. Un PDF que
 * el almacén «no encuentra» espera al historial: `leer` da el mismo 404 si falta el bucket, y eso es una falla del
 * almacén, no una alteración; si el historial ya muestra la manipulación, no se alerta dos veces. Un historial que el almacén no deja ver se alerta y queda `sinVerificar`.
 * Sin acta ni comunicaciones no hace falta el almacén; con alguna, sin almacén, 503.
 */
export async function leerArchivos(
  deps: DependenciasDeBienes,
  inventarioId: string,
  pruebas: { acta: ActaDelInventario | null; comunicaciones: ComunicacionDeLaHuella[] },
  leidos: ArchivosLeidos,
  log?: LogDeLaVerificacion,
): Promise<void> {
  const archivos = pdfsDe(pruebas).filter(({ archivo }) => !leidos.porVersion.has(llaveDe(archivo)));
  if (archivos.length === 0) return;
  const almacen = almacenConHistorial(deps);
  for (const { comprobado, documentoId, archivo } of archivos) {
    const { clave, version } = archivo;
    const delContenido = await contenidoContraElAlmacen(almacen, archivo).catch((error: unknown) => {
      // Sale en la respuesta sin la clave: queda en el log.
      if (error instanceof ErrorDeDominio) {
        alertarLecturaFallida(log, inventarioId, { comprobado, documentoId, clave, version }, error.codigo);
      }
      throw error;
    });
    const anotarAlterado = (motivo: PdfAlterado["motivo"]) => {
      const alterado: PdfAlterado = { comprobado, documentoId, clave, version, motivo };
      leidos.alterados.push(alterado);
      alertarContenidoAlterado(log, inventarioId, alterado);
    };
    if (delContenido && delContenido.motivo !== "no-encontrado") anotarAlterado(delContenido.motivo);
    const historial = await contraElHistorial(almacen, archivo);
    let manipulacion: ManipulacionDeUnPdf | null = null;
    let sinVerificar: PdfSinVerificar | null = null;
    if (historial?.motivo === "sin-permiso") {
      sinVerificar = { comprobado, documentoId, clave, version, motivo: historial.motivo };
      alertarSinVerificar(log, inventarioId, sinVerificar);
    } else if (historial) {
      manipulacion = { ...historial, comprobado, documentoId };
      alertarManipulacion(log, inventarioId, manipulacion);
    }
    if (delContenido?.motivo === "no-encontrado" && !manipulacion) anotarAlterado(delContenido.motivo);
    const problemas = [delContenido, historial].filter((p) => p !== null);
    leidos.porVersion.set(llaveDe(archivo), {
      problema: problemas.length > 0 ? problemas.map((p) => p.problema).join("; ") : null,
      motivos: problemas.map((p) => p.motivo),
      manipulacion,
      sinVerificar,
      soloSinVerificar: sinVerificar !== null && delContenido === null,
    });
  }
}
