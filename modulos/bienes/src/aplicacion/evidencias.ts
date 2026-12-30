// Lo que comparten las actas que se cargan como evidencia con su PDF y se encadenan en la auditoría (ADR 0017, opción
// A + D): el acta del inventario inicial y su comunicación (T1-167; contrato 5.4.2 y 34.3) y el acta de constatación de
// la AC en el reclamo y su comunicación (T1-175; contrato 9.6.7 y 34.3).
//
// A: el PDF se valida antes de tocar el almacén (solo PDF, hasta el tamaño máximo de las cargas de bienes), porque lo
// que entra en COMPLIANCE no se borra; se sube con su SHA-256 y se comprueba que el almacén guardó el mismo archivo.
// D: la verificación lee el PDF con `almacen.leer` (que verifica su SHA-256) y compara lo guardado con el registro
// encadenado en la auditoría, que comprueba `comprobarRegistro` de `@crm/auditoria` (T1-182).
import { type Almacen, huellaSha256, validarArchivo, validarClaveComun } from "@crm/archivos";
import { comprobarRegistro, type RegistroDeAuditoria } from "@crm/auditoria";
import { ErrorDeDominio } from "@crm/nucleo";
import type { TablasDeBienes } from "../db/esquema.ts";
import type { ErrorDeCampo } from "../dominio/bienes.ts";
import { jsonCanonico } from "../dominio/huella.ts";
import type { DependenciasDeBienes } from "./bienes.ts";
import type { Trx } from "./comun.ts";
import { codigoDelErrorDelAlmacen, ErrorDelAlmacen } from "./errorDelAlmacen.ts";
import { tamanoMaximoDe } from "./fotos.ts";
import { esVersionImposible, type Rechazo, rechazoDe } from "./rechazoDelAlmacen.ts";

/** Las actas y las constancias de envío: solo PDF (el almacén acepta también JPEG y PNG). */
export const PDF = "application/pdf";

/** Un archivo en el almacén: clave, versión, SHA-256 y tamaño en bytes. */
export type ArchivoGuardadoDelActa = { clave: string; version: string; huella: string; tamano: number };

/** El registro de la auditoría que encadena un paso: lo que devolvió `auditar`. */
export type RegistroEncadenado = { secuencia: number; huella: string };

/** Un PDF tal como llega: tipo y bytes (nulo si no vino o no se pudo leer). */
export type PdfNuevo = { tipo?: string | null; contenido?: Uint8Array | null };

export type PdfValidado = { contenido: Uint8Array; huella: string };

/**
 * Valida el PDF sin tocar el almacén: solo `application/pdf` (415), hasta el tamaño máximo de las cargas de bienes
 * (413) y con la firma del formato (415). Si no vino, la falta va al 422 junto con las demás. Devuelve su SHA-256,
 * calculado sobre lo recibido, para comprobar duplicados antes de subirlo.
 */
export function validarPdf(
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

export function almacenDeLasActas(deps: DependenciasDeBienes): Almacen {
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

/** 422 con todas las faltas en `errores`. */
export const incompleto = (codigo: string, titulo: string, errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo,
    titulo,
    estado: 422,
    detalle: errores.map((e) => `${e.campo}: ${e.mensaje}`).join("; "),
    errores,
  });

/**
 * Lo que `subirPdf` anota en `subidos` (T1-252): lo que el almacén confirmó que guardó, con el tamaño de lo que se mandó.
 * Si lo que devolvió no es lo mandado (`huella-del-almacen-no-coincide`, T1-363), `huella` es la que devolvió el almacén,
 * la del objeto que quedó en COMPLIANCE, y `huellaEnviada`, la calculada sobre lo recibido. Si coinciden, va solo
 * `huella`, que es las dos. Si la subida falló o venció sin respuesta, la clave y la huella intentadas (la calculada sobre lo recibido) con
 * `version: null` y `sinConfirmar: true`: el objeto puede haber quedado en COMPLIANCE igual (la respuesta se perdió
 * después de escribirlo, o el reintento del cliente recibió el 412 de `IfNoneMatch`), y quien concilia lo busca por la
 * clave (`almacen.consultar`).
 */
export type ArchivoAnotado =
  | ArchivoGuardadoDelActa
  | (ArchivoGuardadoDelActa & { huellaEnviada: string })
  | { clave: string; version: null; huella: string; tamano: number; sinConfirmar: true };

/** T1-252: cuánto se espera la respuesta del almacén dentro de los candados, si la composición no dice otra cosa. */
export const PLAZO_DE_SUBIDA_MS = 15_000;

const SIN_RESPUESTA = Symbol("subida-sin-respuesta");

/**
 * Sube el PDF a su clave y comprueba que el almacén guardó el mismo archivo; si no, 502 y nada en la base. Con
 * `subidos`, anota la subida (T1-252): lo que el almacén guardó apenas lo guarda, antes de comprobarlo, y si la subida
 * lanza o vence, la clave y la huella intentadas como subida sin confirmar. Así, si el pedido falla, lo que pudo quedar
 * en COMPLIANCE se audita como intento. Con `plazoMs`, deja de esperar la respuesta del almacén a ese plazo (504
 * `subida-sin-respuesta`): el pedido corre con la fila del reclamo y una conexión del pool tomadas.
 */
export async function subirPdf(
  almacen: Almacen,
  clave: string,
  pdf: PdfValidado,
  subidos?: ArchivoAnotado[],
  plazoMs?: number,
): Promise<ArchivoGuardadoDelActa> {
  const tamano = pdf.contenido.length;
  const sinConfirmar = () => subidos?.push({ clave, version: null, huella: pdf.huella, tamano, sinConfirmar: true });
  let respuesta: Awaited<ReturnType<Almacen["subir"]>> | typeof SIN_RESPUESTA;
  let plazo: ReturnType<typeof setTimeout> | undefined;
  try {
    const subida = almacen.subir({ clave, tipo: PDF, contenido: pdf.contenido });
    // Si vence el plazo, la subida sigue sola: su resultado (o su error) ya no importa, lo cubre la auditoría del intento.
    subida.catch(() => {});
    const vencimiento = new Promise<typeof SIN_RESPUESTA>((vencio) => {
      if (plazoMs !== undefined) plazo = setTimeout(() => vencio(SIN_RESPUESTA), plazoMs);
    });
    respuesta = await Promise.race([subida, vencimiento]);
  } catch (causa) {
    // La subida lanzó, pero el objeto pudo quedar escrito (la respuesta se perdió o venció después del PutObject).
    sinConfirmar();
    const error = new ErrorDeDominio({
      codigo: "archivo-no-subido",
      titulo: "El almacén no guardó el PDF",
      estado: 502,
      detalle: "El almacén no confirmó la subida: no se guardó el registro; volvé a intentarlo",
    });
    error.cause = new ErrorDelAlmacen(causa, clave);
    throw error;
  } finally {
    clearTimeout(plazo);
  }
  if (respuesta === SIN_RESPUESTA) {
    sinConfirmar();
    throw new ErrorDeDominio({
      codigo: "subida-sin-respuesta",
      titulo: "El almacén no respondió a tiempo",
      estado: 504,
      detalle: `El almacén no confirmó la subida en ${plazoMs} ms: no se guardó el registro; volvé a intentarlo`,
    });
  }
  const guardado = respuesta;
  const coincide = guardado.clave === clave && guardado.huella === pdf.huella;
  subidos?.push({
    clave: guardado.clave,
    version: guardado.version,
    huella: guardado.huella,
    ...(coincide ? {} : { huellaEnviada: pdf.huella }),
    tamano,
  });
  if (!coincide) {
    throw new ErrorDeDominio({
      codigo: "huella-del-almacen-no-coincide",
      titulo: "El almacén guardó otro archivo",
      estado: 502,
      detalle: "La huella que devolvió el almacén no es la calculada: no se registró nada",
    });
  }
  return { clave, version: guardado.version, huella: pdf.huella, tamano };
}

/**
 * Si los dos dan el mismo JSON canónico. Uno que no lo puede dar (un número que no entra en un `double`, en un `jsonb`
 * reescrito) no es lo que se registró, que sí lo dio: no coincide, y no es un error (T1-372).
 */
function esLoMismo(registrado: unknown, guardado: unknown): boolean {
  try {
    return jsonCanonico(registrado ?? null) === jsonCanonico(guardado ?? null);
  } catch {
    return false;
  }
}

const leidoDe = (registro: RegistroDeAuditoria) => (registro.despues ?? {}) as Record<string, unknown>;

/**
 * Comprueba un registro encadenado: que siga en la cadena con su huella y la cadena íntegra hasta él
 * (`comprobarRegistro`), que sea de `recurso` y de esta acción, y que diga lo que se esperaba. Devuelve qué no
 * coincidió, o `null`. `deQue` nombra el recurso en el mensaje («este inventario», «este reclamo»); `nombres`, si
 * viene, nombra cada clave distinta como la columna de la fila que se comparó (`fechaDelActa` → `fecha_del_acta`).
 */
export async function contraElRegistro(
  trx: Trx,
  registro: RegistroEncadenado | null,
  recurso: string,
  deQue: string,
  accion: string,
  esperado: Record<string, unknown>,
  nombres: Readonly<Record<string, string>> = {},
): Promise<string | null> {
  if (!registro) return "no tiene registro encadenado en la auditoría";
  // La base admite un `bigint` y `comprobarRegistro` lanza si no es un entero seguro: solo lo pone quien reescribe la fila.
  if (!Number.isSafeInteger(registro.secuencia)) {
    return `el registro ${registro.secuencia} no existe en la auditoría`;
  }
  const resultado = await comprobarRegistro<TablasDeBienes>(trx, registro);
  if (resultado.estado === "no-existe") return `el registro ${registro.secuencia} no existe en la auditoría`;
  if (resultado.estado === "huella-distinta") return `registro ${registro.secuencia}: ${resultado.motivo}`;
  if (resultado.estado === "cadena-rota") {
    return `la cadena de la auditoría está rota en el registro ${resultado.primerError.secuencia}`;
  }
  const leido = resultado.registro;
  if (leido.recurso !== recurso || leido.accion !== accion) {
    return `el registro ${registro.secuencia} no es «${accion}» de ${deQue}`;
  }
  const despues = leidoDe(leido);
  const distintos = Object.entries(esperado)
    .filter(([clave, valor]) => !esLoMismo(despues[clave], valor))
    .map(([clave]) => nombres[clave] ?? clave);
  if (distintos.length > 0) {
    return `no coincide con el registro ${registro.secuencia} de la auditoría: ${distintos.join(", ")}`;
  }
  return null;
}

/**
 * Lo que el almacén dice del archivo pedido: que no tiene su SHA-256 (o que nadie se lo puso), o que la clave no es válida o es de otro almacén
 * (`validarClaveComun`), o que la versión está en blanco. La clave se valida al cargar y la versión la da el almacén, así
 * que una inválida solo puede venir de una fila reescrita: es una alteración que la verificación informa
 * (`integro: false`), no un error del servidor. Uno sin la huella que pone `subir` se escribió por fuera del almacén
 * (T1-372; `plan/decisiones.md`, 2026-12-22).
 */
const ERRORES_DEL_ARCHIVO = [
  "huella-no-coincide",
  "archivo-sin-huella",
  "clave-invalida",
  "clave-de-otro-almacen",
  "version-invalida",
] as const;

/** Por qué el contenido de un archivo no es el registrado. */
export type MotivoDelContenido =
  | (typeof ERRORES_DEL_ARCHIVO)[number]
  /** El almacén no acepta la clave o la versión de la fila (`rechazoDelAlmacen.ts`; T1-372). */
  | Exclude<Rechazo, ContenidoSinVer["motivo"]>
  /** El almacén tiene un archivo sano, con otra huella que la de la fila. */
  | "otro-archivo"
  /** `leer` da el mismo 404 si falta la versión y si falta el bucket: por sí solo no prueba una alteración. */
  | "no-encontrado";

/**
 * Lo que no coincidió del contenido: el motivo, para la alerta y la auditoría, y en palabras, para el detalle de la
 * respuesta. El detalle lo lee cualquier rol con lectura, así que nunca nombra la clave ni la versión del almacén (T1-356):
 * van completas en la auditoría y en el log, que las arma quien verifica.
 */
export type ProblemaDelContenido = {
  motivo: MotivoDelContenido;
  problema: string;
  /**
   * Lo dijo el almacén con un error que también puede dar su configuración (el bucket que falta, por ejemplo): vale
   * recién cuando respondió el historial de la misma clave.
   */
  segunElAlmacen?: true;
};

/** El almacén no deja leer el PDF: no se sabe si es el registrado, y así se informa. No es una alteración (T1-372). */
export type ContenidoSinVer = {
  motivo: "sin-permiso-de-lectura" | "archivo-en-frio" | "pedido-rechazado";
  problema: string;
  segunElAlmacen?: true;
  /** El código que dio el almacén, para el log. */
  codigo?: string | null;
};

const SIN_VER: Readonly<Record<ContenidoSinVer["motivo"], string>> = {
  "sin-permiso-de-lectura": "no se pudo verificar, el almacén no da permiso para leerlo",
  "archivo-en-frio":
    "no se pudo verificar, el archivo está en almacenamiento en frío y hay que restaurarlo para poder leerlo",
  "pedido-rechazado": "no se pudo verificar, el almacén rechaza el pedido de este archivo",
};

export const esContenidoSinVer = (visto: ProblemaDelContenido | ContenidoSinVer): visto is ContenidoSinVer =>
  Object.hasOwn(SIN_VER, visto.motivo);

/** Cada motivo en palabras propias: los mensajes de `@crm/archivos` nombran la clave y no se copian. */
const EN_PALABRAS: Readonly<Record<MotivoDelContenido, string>> = {
  "huella-no-coincide": "el contenido del PDF no coincide con su huella SHA-256 registrada",
  "archivo-sin-huella":
    "no tiene la huella SHA-256 que el almacén pone al subir: puede haberse escrito por fuera del almacén",
  "clave-invalida": "la clave que guarda la fila no es válida",
  "clave-de-otro-almacen": "la clave que guarda la fila es de otro almacén",
  "version-invalida": "la versión que guarda la fila está en blanco",
  "clave-rechazada": "el almacén no acepta la clave que guarda la fila",
  "version-imposible": "la versión que guarda la fila no puede ser la de un archivo del almacén",
  "version-de-una-marca-de-borrado": "la versión que guarda la fila es la de una marca de borrado, no la de un archivo",
  "otro-archivo": "el almacén tiene otro archivo, con otra huella que la registrada",
  "no-encontrado": "el almacén no encuentra el PDF registrado",
};

const problemaDe = (motivo: MotivoDelContenido): ProblemaDelContenido => ({ motivo, problema: EN_PALABRAS[motivo] });

/**
 * Un error de `@crm/archivos` que no se reconoce y sale como respuesta, con su código y su estado pero sin su mensaje,
 * que puede nombrar la clave; el original queda en `cause`.
 */
function sinSuMensaje(error: ErrorDeDominio): ErrorDeDominio {
  const { codigo, titulo, estado } = error;
  const publico = new ErrorDeDominio({ codigo, titulo, estado });
  publico.cause = error;
  return publico;
}

function motivoDelError(error: ErrorDeDominio): MotivoDelContenido | undefined {
  if (error.estado === 404) return "no-encontrado";
  return ERRORES_DEL_ARCHIVO.find((codigo) => codigo === error.codigo);
}

const estadoYNombre = (error: unknown) =>
  error instanceof Error
    ? {
        nombre: error.name,
        estado: (error as { $metadata?: { httpStatusCode?: unknown } }).$metadata?.httpStatusCode,
      }
    : null;

/**
 * Si S3 rechazó el pedido por falta de permiso: 403 `AccessDenied`, el mismo criterio con que `versionesDe` reconoce la
 * retención `sin-permiso` (`@crm/archivos`). Una firma o una credencial inválidas también dan 403 y no entran: ahí no
 * falta un permiso, no anda el almacén.
 */
export function esFaltaDePermiso(error: unknown): boolean {
  const visto = estadoYNombre(error);
  return visto?.nombre === "AccessDenied" && visto.estado === 403;
}

/** Si S3 no encontró ese objeto o esa versión. Que falte el bucket también es un 404 y no entra: es todo el almacén. */
export function esObjetoAusente(error: unknown): boolean {
  const visto = estadoYNombre(error);
  return visto?.estado === 404 && visto.nombre !== "NoSuchBucket";
}

/**
 * Si S3 dice que falta esa versión: 404 `NoSuchVersion`. De los dos pedidos de `versionesDe`, solo el de la retención
 * nombra una versión: con este código el listado respondió. Cualquier otro 404 puede ser del listado (T1-372).
 */
export function esVersionAusente(error: unknown): boolean {
  const visto = estadoYNombre(error);
  return visto?.estado === 404 && visto.nombre === "NoSuchVersion";
}

/**
 * `leer` da `huella-no-coincide` también si el archivo no tiene ninguna huella; `consultar` los distingue. Mira el que
 * está encima de la clave: si no es el registrado, lo dice el historial. Si no se puede consultar, queda lo ya visto.
 */
async function noTieneHuella(almacen: Almacen, clave: string): Promise<boolean> {
  try {
    await almacen.consultar?.(clave);
    return false;
  } catch (error) {
    return error instanceof ErrorDeDominio && error.codigo === "archivo-sin-huella";
  }
}

/**
 * Lee un archivo del almacén (que verifica su SHA-256 contra el registrado al subirlo) y lo compara con la guardada;
 * `null` si coincide. Un error que no dice nada del archivo (el almacén caído) sale como `ErrorDelAlmacen`, sin lo que
 * contestó (T1-557); si es de dominio, sin su mensaje. Si el almacén no deja leer ese objeto, o no acepta la clave o la
 * versión que guarda la fila, no es un error: es un problema de ese PDF y quien llama sigue con los demás (T1-372).
 */
export async function contenidoContraElAlmacen(
  almacen: Almacen,
  archivo: ArchivoGuardadoDelActa,
): Promise<ProblemaDelContenido | ContenidoSinVer | null> {
  try {
    if (esVersionImposible(archivo.version)) {
      validarClaveComun(archivo.clave);
      return problemaDe("version-imposible");
    }
    const leido = await almacen.leer({ clave: archivo.clave, version: archivo.version });
    if (leido.huella === archivo.huella) return null;
    return problemaDe("otro-archivo");
  } catch (error) {
    if (esFaltaDePermiso(error)) {
      return { motivo: "sin-permiso-de-lectura", problema: SIN_VER["sin-permiso-de-lectura"] };
    }
    if (esObjetoAusente(error)) return { ...problemaDe("no-encontrado"), segunElAlmacen: true };
    const rechazo = rechazoDe(error);
    if (rechazo === "archivo-en-frio" || rechazo === "pedido-rechazado") {
      const codigo = codigoDelErrorDelAlmacen(error);
      return { motivo: rechazo, problema: SIN_VER[rechazo], segunElAlmacen: true, codigo };
    }
    if (rechazo) return { ...problemaDe(rechazo), segunElAlmacen: true };
    if (!(error instanceof ErrorDeDominio)) throw new ErrorDelAlmacen(error, archivo.clave);
    const motivo = motivoDelError(error);
    if (!motivo) throw sinSuMensaje(error);
    if (motivo === "huella-no-coincide" && (await noTieneHuella(almacen, archivo.clave))) {
      return problemaDe("archivo-sin-huella");
    }
    return { ...problemaDe(motivo), ...(motivo === "no-encontrado" ? { segunElAlmacen: true } : {}) };
  }
}

/** `contenidoContraElAlmacen`, solo en palabras (sin la clave ni la versión). */
export async function contraElAlmacen(almacen: Almacen, archivo: ArchivoGuardadoDelActa): Promise<string | null> {
  return (await contenidoContraElAlmacen(almacen, archivo))?.problema ?? null;
}
