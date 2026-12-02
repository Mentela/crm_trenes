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
import { type Almacen, huellaSha256, validarArchivo, validarClaveComun } from "@crm/archivos";
import { auditar, comprobarRegistro, type RegistroDeAuditoria } from "@crm/auditoria";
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
  type DestinatarioDeLaHuella,
  type EntradaDeComunicacion,
  type EntradaDeConstancias,
  faltaComunicarA,
  type MedioFehaciente,
  validarComunicacion,
  validarConstancias,
} from "../dominio/actaDelInventario.ts";
import { type ErrorDeCampo, fechaArgentina } from "../dominio/bienes.ts";
import { huellaDeContenido, jsonCanonico } from "../dominio/huella.ts";
import { actorDe, ahoraDe, type DependenciasDeBienes } from "./bienes.ts";
import { type Db, instante, type Trx } from "./comun.ts";
import { tamanoMaximoDe } from "./fotos.ts";

export const TIPO_DEL_INVENTARIO = "InventarioInicial";
export const recursoDeInventario = (id: string) => `bienes.inventario-inicial/${id}`;
export const recursoDelInventario = (inventario: { id?: string; empresaId: string; linea: string }): Recurso => ({
  tipo: TIPO_DEL_INVENTARIO,
  ...(inventario.id ? { id: inventario.id } : {}),
  empresa: inventario.empresaId,
  linea: inventario.linea,
});

/** El acta y la constancia de envío: solo PDF (el almacén acepta también JPEG y PNG). */
const PDF = "application/pdf";

/** Acciones con que se encadenan en la auditoría el congelamiento, la carga del acta y cada comunicación. */
export const ACCIONES_ENCADENADAS = {
  congelar: "congelar",
  cargarActa: "cargar-acta",
  comunicarHuella: "comunicar-huella",
} as const;

/** Un archivo en el almacén: clave, versión, SHA-256 y tamaño en bytes. */
export type ArchivoGuardadoDelActa = { clave: string; version: string; huella: string; tamano: number };

/** El registro de la auditoría que encadena un paso: lo que devolvió `auditar`. */
export type RegistroEncadenado = { secuencia: number; huella: string };

/** El acta firmada fuera del sistema, cargada con su PDF y la constancia de quién firmó según el acta. */
export type ActaDelInventario = {
  id: string;
  /** La huella del contenido del inventario al cargarla: la que va impresa en el acta. */
  huellaDelContenido: string;
  archivo: ArchivoGuardadoDelActa;
  /** Constancia de quién firmó según el acta: lo que figura en el PDF, cargado por una persona. */
  constancias: ConstanciaDeParte[];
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

/** Un PDF tal como llega: tipo y bytes (nulo si no vino o no se pudo leer). */
export type PdfNuevo = { tipo?: string | null; contenido?: Uint8Array | null };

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
        constancias: fila.constancias as ConstanciaDeParte[],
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

type PdfValidado = { contenido: Uint8Array; huella: string };

/**
 * Valida el PDF sin tocar el almacén: solo `application/pdf` (415), hasta el tamaño máximo de las cargas de bienes
 * (413) y con la firma del formato (415). Si no vino, la falta va al 422 junto con las demás.
 */
function validarPdf(
  deps: DependenciasDeBienes,
  archivo: PdfNuevo | null | undefined,
  campo: string,
): { pdf: PdfValidado | null; errores: ErrorDeCampo[] } {
  const contenido = archivo?.contenido;
  if (!contenido || contenido.length === 0) {
    return { pdf: null, errores: [{ campo: `${campo}/contenido`, mensaje: "El PDF, en base64" }] };
  }
  const tipo = archivo?.tipo ?? "";
  if (tipo !== PDF) {
    throw new ErrorDeDominio({
      codigo: "tipo-no-permitido",
      titulo: "Tipo de archivo no permitido",
      estado: 415,
      detalle: `Solo PDF (${PDF}); llegó ${tipo || "sin tipo"}`,
      errores: [{ campo: `${campo}/tipo`, mensaje: `Solo ${PDF}` }],
    });
  }
  const tamanoMaximo = tamanoMaximoDe(deps);
  if (contenido.length > tamanoMaximo) {
    throw new ErrorDeDominio({
      codigo: "archivo-demasiado-grande",
      titulo: "El archivo supera el tamaño máximo",
      estado: 413,
      detalle: `Pesa ${contenido.length} bytes; el máximo es ${tamanoMaximo}`,
    });
  }
  validarArchivo({ tipo, contenido }, { tamanoMaximo, tiposPermitidos: [PDF] });
  return { pdf: { contenido, huella: huellaSha256(contenido) }, errores: [] };
}

function almacenDeLasActas(deps: DependenciasDeBienes): Almacen {
  if (!deps.almacen) {
    throw new ErrorDeDominio({
      codigo: "almacen-no-configurado",
      titulo: "El almacén de las actas no está disponible",
      estado: 503,
      detalle: "La API no tiene configurado el almacén de archivos con bloqueo de objetos",
    });
  }
  return deps.almacen;
}

const incompleto = (codigo: string, titulo: string, errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo,
    titulo,
    estado: 422,
    detalle: errores.map((e) => `${e.campo}: ${e.mensaje}`).join("; "),
    errores,
  });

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

/** Sube el PDF a su clave y comprueba que el almacén guardó el mismo archivo; si no, 502 y nada en la base. */
async function subirPdf(almacen: Almacen, clave: string, pdf: PdfValidado): Promise<ArchivoGuardadoDelActa> {
  let guardado: Awaited<ReturnType<Almacen["subir"]>>;
  try {
    guardado = await almacen.subir({ clave, tipo: PDF, contenido: pdf.contenido });
  } catch (causa) {
    const error = new ErrorDeDominio({
      codigo: "archivo-no-subido",
      titulo: "El almacén no guardó el PDF",
      estado: 502,
      detalle: "No se registró nada: volvé a intentarlo",
    });
    error.cause = causa;
    throw error;
  }
  if (guardado.clave !== clave || guardado.huella !== pdf.huella) {
    throw new ErrorDeDominio({
      codigo: "huella-del-almacen-no-coincide",
      titulo: "El almacén guardó otro archivo",
      estado: 502,
      detalle: "La huella que devolvió el almacén no es la calculada: no se registró nada",
    });
  }
  return { clave, version: guardado.version, huella: pdf.huella, tamano: pdf.contenido.length };
}

/** Ordena dos cargas del acta (o una carga y una comunicación) del mismo inventario. */
const candadoDelActa = (trx: Trx, inventarioId: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`bienes.acta-del-inventario/${inventarioId}`}, 0))`.execute(trx);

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
  const { constancias, errores } = validarConstancias(pedido, inventario.fechaDelActa, fechaArgentina(ahoraDe(deps)));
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
  const archivo = await subirPdf(almacen, clave, pdf);

  return enTransaccion(deps.db, async (trx) => {
    await candadoDelActa(trx, inventarioId);
    if ((await pruebasDelInventario(trx, inventarioId)).acta) throw yaCargada(inventarioId);
    const cargadaPor = actorDe(usuario);
    const cargadaEn = instante(ahoraDe(deps));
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
  const { acta } = await pruebasDelInventario(deps.db, inventarioId);
  if (!acta) {
    throw new ErrorDeDominio({
      codigo: "acta-sin-cargar",
      titulo: "El acta firmada no está cargada",
      estado: 422,
      detalle: "Se comunica la huella del contenido y la del PDF del acta: cargá el acta firmada primero",
    });
  }
  const almacen = almacenDeLasActas(deps);
  const huellaDelContenido = huellaVigente(inventario);

  const id = nuevoId("chi");
  const clave = `bienes/${inventario.empresaId}/inventarios-iniciales/${inventarioId}/comunicaciones/${id}.pdf`;
  validarClaveComun(clave);
  const constanciaDeEnvio = await subirPdf(almacen, clave, pdf);

  return enTransaccion(deps.db, async (trx) => {
    await candadoDelActa(trx, inventarioId);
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
  /** En palabras: qué registro, qué archivo o qué no coincidió. */
  detalle: string;
};

const leidoDe = (registro: RegistroDeAuditoria) => (registro.despues ?? {}) as Record<string, unknown>;

/**
 * Comprueba un registro encadenado: que siga en la cadena con su huella y la cadena íntegra hasta él
 * (`comprobarRegistro`), que sea de este inventario y de esta acción, y que diga lo que se esperaba. Devuelve qué no
 * coincidió, o `null`.
 */
async function contraElRegistro(
  trx: Trx,
  registro: RegistroEncadenado | null,
  inventarioId: string,
  accion: string,
  esperado: Record<string, unknown>,
): Promise<string | null> {
  if (!registro) return "no tiene registro encadenado en la auditoría";
  const resultado = await comprobarRegistro<TablasDeBienes>(trx, registro);
  if (resultado.estado === "no-existe") return `el registro ${registro.secuencia} no existe en la auditoría`;
  if (resultado.estado === "huella-distinta") return `registro ${registro.secuencia}: ${resultado.motivo}`;
  if (resultado.estado === "cadena-rota") {
    return `la cadena de la auditoría está rota en el registro ${resultado.primerError.secuencia}`;
  }
  const leido = resultado.registro;
  if (leido.recurso !== recursoDeInventario(inventarioId) || leido.accion !== accion) {
    return `el registro ${registro.secuencia} no es «${accion}» de este inventario`;
  }
  const despues = leidoDe(leido);
  const distintos = Object.entries(esperado)
    .filter(([clave, valor]) => jsonCanonico(despues[clave] ?? null) !== jsonCanonico(valor ?? null))
    .map(([clave]) => clave);
  if (distintos.length > 0) {
    return `no coincide con el registro ${registro.secuencia} de la auditoría: ${distintos.join(", ")}`;
  }
  return null;
}

/** Lee un archivo del almacén (que verifica su SHA-256 contra el registrado al subirlo) y lo compara con la guardada. */
async function contraElAlmacen(almacen: Almacen, archivo: ArchivoGuardadoDelActa): Promise<string | null> {
  try {
    const leido = await almacen.leer({ clave: archivo.clave, version: archivo.version });
    if (leido.huella !== archivo.huella) return `el almacén tiene otro archivo en ${archivo.clave}`;
    return null;
  } catch (error) {
    if (error instanceof ErrorDeDominio && (error.estado === 404 || error.codigo === "huella-no-coincide")) {
      return `${archivo.clave}: ${error.message}`;
    }
    throw error;
  }
}

/** Lo que dio leer `clave` del almacén; si no se leyó (la fila cambió entre la lectura y la transacción), no coincide. */
const delAlmacen = (archivos: Map<string, string | null>, clave: string): string | null =>
  archivos.has(clave) ? (archivos.get(clave) ?? null) : `${clave}: no se leyó del almacén`;

const comprobacion = (
  comprobado: Comprobacion["comprobado"],
  contra: Comprobacion["contra"],
  problema: string | null,
  enOrden: string,
): Comprobacion => ({ comprobado, contra, coincide: problema === null, detalle: problema ?? enOrden });

export type PruebaDelInventario = {
  comprobaciones: Comprobacion[];
  actaCargada: boolean;
  comunicadaA: DestinatarioDeLaHuella[];
  faltaComunicarA: DestinatarioDeLaHuella[];
};

/**
 * Lo que la verificación compara fuera de la fila del inventario: la huella recalculada contra el registro del
 * congelamiento; el PDF del acta contra el almacén y, con las constancias, contra el registro de su carga; cada
 * constancia de envío contra el almacén y cada comunicación contra su registro. Los PDF se leen antes de abrir la
 * transacción (`leerArchivos`) y los registros se comprueban en ella.
 */
export async function pruebaDelInventario(
  trx: Trx,
  inventario: { id: string; registro: RegistroEncadenado | null; huellaRecalculada: string },
  pruebas: { acta: ActaDelInventario | null; comunicaciones: ComunicacionDeLaHuella[] },
  archivos: Map<string, string | null>,
): Promise<PruebaDelInventario> {
  const { id, huellaRecalculada } = inventario;
  const comprobaciones: Comprobacion[] = [];
  const delCongelamiento = await contraElRegistro(trx, inventario.registro, id, ACCIONES_ENCADENADAS.congelar, {
    huella: huellaRecalculada,
  });
  comprobaciones.push(
    comprobacion(
      "contenido",
      "registro-del-congelamiento",
      delCongelamiento,
      `Coincide con el registro ${inventario.registro?.secuencia} de la auditoría (congelar)`,
    ),
  );
  const { acta, comunicaciones } = pruebas;
  if (acta) {
    comprobaciones.push(
      comprobacion(
        "pdf-del-acta",
        "almacen",
        delAlmacen(archivos, acta.archivo.clave),
        `El almacén tiene el PDF ${acta.archivo.clave} con su SHA-256`,
      ),
    );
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
    comprobaciones.push(
      comprobacion(
        "constancia-de-envio",
        "almacen",
        delAlmacen(archivos, c.constanciaDeEnvio.clave),
        `El almacén tiene la constancia ${c.constanciaDeEnvio.clave} con su SHA-256`,
      ),
    );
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
  const comunicadaA = [...new Set(comunicaciones.flatMap((c) => c.destinatarios))];
  return {
    comprobaciones,
    actaCargada: acta !== null,
    comunicadaA,
    faltaComunicarA: faltaComunicarA(comunicaciones),
  };
}

/**
 * Lee del almacén el PDF del acta y cada constancia de envío, por su clave: qué no coincidió en cada uno (o `null`).
 * Sin acta ni comunicaciones no hace falta el almacén; con alguna, sin almacén, 503.
 */
export async function leerArchivos(
  deps: DependenciasDeBienes,
  pruebas: { acta: ActaDelInventario | null; comunicaciones: ComunicacionDeLaHuella[] },
): Promise<Map<string, string | null>> {
  const archivos = [
    ...(pruebas.acta ? [pruebas.acta.archivo] : []),
    ...pruebas.comunicaciones.map((c) => c.constanciaDeEnvio),
  ];
  const leidos = new Map<string, string | null>();
  if (archivos.length === 0) return leidos;
  const almacen = almacenDeLasActas(deps);
  for (const archivo of archivos) leidos.set(archivo.clave, await contraElAlmacen(almacen, archivo));
  return leidos;
}
