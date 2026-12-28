// El archivo de las fotos de las observaciones (T1-135; REQ-BIE-005; contrato 6.1.3, 6.1.5 y 6.3.5; ADR 0002). La foto
// llega con su contenido, se valida (solo JPEG o PNG, con la firma del formato y hasta el tamaño máximo) y se calcula
// su huella SHA-256 antes de tocar la base o el almacén: la huella que vale es la del servidor, no la del cliente.
//
// El almacén es COMPLIANCE: lo que se sube no se borra. Por eso la carga va en tres pasos (`observaciones.ts`): una
// transacción autoriza y registra la intención (`pendiente`), después se sube a la clave registrada y otra transacción
// la completa (`guardada`). Si la subida falla, la intención queda `pendiente` para conciliar.
import { type Almacen, huellaSha256, type TipoArchivo, validarArchivo, validarClaveComun } from "@crm/archivos";
import { ErrorDeDominio, nuevoId } from "@crm/nucleo";
import type { ErrorDeCampo } from "../dominio/bienes.ts";
import type { DependenciasDeBienes } from "./bienes.ts";
import { ErrorDelAlmacen } from "./errorDelAlmacen.ts";

/**
 * Tamaño máximo de una foto, en bytes, si el módulo no recibe `tamanoMaximoDeArchivo`: 50 MiB, el valor por omisión de
 * `ARCHIVOS_TAMANO_MAXIMO_MB` (`plataforma/archivos/src/configuracion.ts`).
 */
export const TAMANO_MAXIMO_PREDETERMINADO = 50 * 1024 * 1024;

/** Las fotos de una observación: solo imágenes (REQ-BIE-005). */
export const TIPOS_DE_FOTO = ["image/jpeg", "image/png"] as const satisfies readonly TipoArchivo[];

const EXTENSIONES: Record<(typeof TIPOS_DE_FOTO)[number], string> = { "image/jpeg": "jpg", "image/png": "png" };

/** Una foto tal como llega: su archivo (tipo y bytes), la huella que dice el cliente (opcional) y sus datos. */
export type FotoNueva = {
  tipo?: string | null;
  /** Los bytes de la foto; nulo si no vino o no se pudo leer (base64 inválido). */
  contenido?: Uint8Array | null;
  /** La SHA-256 que calculó el cliente: si viene, tiene que coincidir con la del servidor. */
  huella?: string | null;
  nombre?: string | null;
  autor?: string | null;
  capturadaEn?: string | null;
};

/** El archivo de una foto, ya validado y con su huella calculada. */
export type ArchivoDeFoto = { tipo: (typeof TIPOS_DE_FOTO)[number]; contenido: Uint8Array; huella: string };

/** La intención de carga registrada en la base: la fila `pendiente` y lo que hay que subir a su clave. */
export type CargaDeFoto = ArchivoDeFoto & { id: string; clave: string };

export type FotosPreparadas = {
  /** Las fotos para el dominio, con la huella del servidor (nula si el archivo no sirve). */
  entradas: { huella: string | null; nombre?: string | null; autor?: string | null; capturadaEn?: string | null }[];
  /** El archivo de cada foto, en el mismo orden (nulo si no sirve). */
  archivos: (ArchivoDeFoto | null)[];
  /** Las faltas del archivo (tipo, firma, tamaño, contenido ausente), con el campo de cada foto. */
  errores: ErrorDeCampo[];
  /** Las fotos cuya huella del cliente no coincide con la calculada. */
  noCoinciden: ErrorDeCampo[];
};

export const tamanoMaximoDe = (deps: DependenciasDeBienes) =>
  deps.tamanoMaximoDeArchivo ?? TAMANO_MAXIMO_PREDETERMINADO;

/** El almacén de las fotos; 503 si la API no lo tiene configurado (como `almacenDeEvidencias` de sucesos). */
export function almacenDeFotos(deps: DependenciasDeBienes): Almacen {
  if (!deps.almacen) {
    throw new ErrorDeDominio({
      codigo: "almacen-no-configurado",
      titulo: "El almacén de las fotos no está disponible",
      estado: 503,
      detalle: "La API no tiene configurado el almacén de archivos con bloqueo de objetos",
    });
  }
  return deps.almacen;
}

const huellaDelCliente = (huella: string | null | undefined) => huella?.trim().toLowerCase() || null;

/**
 * Valida el archivo de cada foto y calcula su huella, sin tocar la base ni el almacén. Las faltas no se lanzan: van al
 * 422 del dominio, junto con las de los demás campos. Solo mira hasta `maximo` fotos: las demás ya pasan el tope.
 */
export function prepararFotos(
  deps: DependenciasDeBienes,
  fotos: readonly FotoNueva[],
  maximo: number,
): FotosPreparadas {
  const limites = { tamanoMaximo: tamanoMaximoDe(deps), tiposPermitidos: TIPOS_DE_FOTO };
  const preparadas: FotosPreparadas = { entradas: [], archivos: [], errores: [], noCoinciden: [] };
  fotos.forEach((foto, i) => {
    const { tipo, contenido, huella: _, ...datos } = foto;
    let archivo: ArchivoDeFoto | null = null;
    if (i >= maximo) {
      // Pasa el tope por pedido: lo informa el dominio y no se procesa.
    } else if (!contenido || contenido.length === 0) {
      preparadas.errores.push({
        campo: `fotos/${i}/contenido`,
        mensaje: "El archivo de la foto (JPEG o PNG en base64)",
      });
    } else {
      try {
        validarArchivo({ tipo: tipo ?? "", contenido }, limites);
        archivo = { tipo: tipo as ArchivoDeFoto["tipo"], contenido, huella: huellaSha256(contenido) };
      } catch (error) {
        if (!(error instanceof ErrorDeDominio)) throw error;
        preparadas.errores.push({
          campo: `fotos/${i}/${error.codigo === "tipo-no-permitido" ? "tipo" : "contenido"}`,
          mensaje: error.codigo === "tipo-no-permitido" ? "Solo JPEG o PNG" : error.message,
        });
      }
    }
    const delCliente = huellaDelCliente(foto.huella);
    if (archivo && delCliente !== null && delCliente !== archivo.huella) {
      preparadas.noCoinciden.push({ campo: `fotos/${i}/huella`, mensaje: "No coincide con la SHA-256 del archivo" });
    }
    preparadas.entradas.push({ ...datos, huella: archivo?.huella ?? null });
    preparadas.archivos.push(archivo);
  });
  return preparadas;
}

/** 422 si alguna huella que mandó el cliente no es la del archivo: no se registra ni se sube nada. */
export function exigirHuellasDelCliente(noCoinciden: readonly ErrorDeCampo[]): void {
  if (noCoinciden.length === 0) return;
  throw new ErrorDeDominio({
    codigo: "huella-no-coincide",
    titulo: "La huella no coincide con el archivo",
    estado: 422,
    detalle: "La SHA-256 que calcula el servidor con el contenido de la foto no es la que vino en el pedido",
    errores: [...noCoinciden],
  });
}

/** La clave de la foto en el almacén: por empresa, observación y foto. */
export function claveDeFoto(empresa: string, observacionId: string, fotoId: string, tipo: ArchivoDeFoto["tipo"]) {
  const clave = `bienes/${empresa}/observaciones/${observacionId}/fotos/${fotoId}.${EXTENSIONES[tipo]}`;
  validarClaveComun(clave);
  return clave;
}

/** Arma la intención de carga de cada archivo: el id de la foto y su clave. */
export function cargasDe(empresa: string, observacionId: string, archivos: readonly ArchivoDeFoto[]): CargaDeFoto[] {
  return archivos.map((archivo) => {
    const id = nuevoId("fob");
    return { ...archivo, id, clave: claveDeFoto(empresa, observacionId, id, archivo.tipo) };
  });
}

/**
 * En el alta, la observación ya quedó registrada (y auditada y publicada) cuando la carga de sus fotos falla: el error
 * nombra la observación para que el cliente le sume las fotos en vez de repetir el alta (que crearía otra observación
 * del bien y subiría otra copia al almacén, que no se borra).
 */
export class CargaDeFotosIncompleta extends ErrorDeDominio {
  readonly observacionId: string;

  /**
   * `como`: el código, el título y el estado con que responde, si no son los de `error` (T1-204: `fotos-sin-completar`
   * cuando la subida llegó pero la carga no se pudo completar).
   */
  constructor(
    observacionId: string,
    error: ErrorDeDominio,
    como: { codigo: string; titulo: string; estado: number } = error,
  ) {
    super({
      codigo: como.codigo,
      titulo: como.titulo,
      estado: como.estado,
      detalle: `La observación ${observacionId} quedó registrada sin estas fotos. ${error.message}`,
      ...(error.errores ? { errores: error.errores } : {}),
    });
    this.observacionId = observacionId;
    this.cause = error;
  }
}

/**
 * T1-204: en el alta, la subida llegó al almacén pero la carga no se pudo completar (la foto ya no estaba pendiente, o
 * el informe inicial se cerró mientras subía, contrato 6.3.5). La observación quedó registrada; las fotos, sin
 * completar.
 */
export const FOTOS_SIN_COMPLETAR = {
  codigo: "fotos-sin-completar",
  titulo: "La observación quedó registrada y sus fotos sin completar",
  estado: 409,
} as const;

/**
 * T1-204: el almacén ya tiene un archivo en la clave de la intención (lo subió un intento anterior; `subir` escribe con
 * `IfNoneMatch: "*"` y responde `conflicto`). No se sube a otra clave: la intención sigue `pendiente` y la completa la
 * conciliación (T1-206).
 */
const pendienteDeConciliar = (cargas: readonly CargaDeFoto[], carga: CargaDeFoto, causa: ErrorDeDominio) => {
  const error = new ErrorDeDominio({
    codigo: "foto-pendiente-de-conciliar",
    titulo: "La foto ya llegó al almacén en un intento anterior",
    estado: 502,
    detalle:
      "El archivo ya está en el almacén: la carga queda pendiente y se va a conciliar; volvé a consultar la " +
      "observación más tarde",
    // Las demás fotos del pedido también quedan pendientes.
    errores: cargas.map((c) => ({
      campo: `fotos/${c.id}`,
      mensaje: c.id === carga.id ? "Pendiente de conciliar" : "Pendiente",
    })),
  });
  error.cause = causa;
  return error;
};

const noSubida = (cargas: readonly CargaDeFoto[], causa: unknown) => {
  const error = new ErrorDeDominio({
    codigo: "foto-no-subida",
    titulo: "El almacén no guardó la foto",
    estado: 502,
    detalle: "La carga quedó registrada como pendiente y se va a conciliar; volvé a consultar la observación más tarde",
    errores: cargas.map((c) => ({ campo: `fotos/${c.id}`, mensaje: "Pendiente" })),
  });
  error.cause = causa;
  return error;
};

/**
 * Sube cada foto a la clave de su intención y devuelve la versión de cada una. Si el almacén falla o devuelve otra
 * huella, 502 y las intenciones quedan `pendiente` (la conciliación encuentra por la clave lo que haya llegado). Si la
 * clave ya existe (un reintento cuyo archivo llegó antes, T1-204), 502 `foto-pendiente-de-conciliar`.
 */
export async function subirFotos(
  almacen: Almacen,
  cargas: readonly CargaDeFoto[],
): Promise<{ id: string; version: string }[]> {
  const subidas: { id: string; version: string }[] = [];
  for (const carga of cargas) {
    let guardado: Awaited<ReturnType<Almacen["subir"]>>;
    try {
      guardado = await almacen.subir({ clave: carga.clave, tipo: carga.tipo, contenido: carga.contenido });
    } catch (error) {
      // `conflicto` es el de `@crm/nucleo` que lanza el almacén cuando la clave ya existe (412 del S3).
      if (error instanceof ErrorDeDominio && error.codigo === "conflicto")
        throw pendienteDeConciliar(cargas, carga, error);
      throw noSubida(cargas, new ErrorDelAlmacen(error, carga.clave));
    }
    if (guardado.clave !== carga.clave || guardado.huella !== carga.huella) {
      throw new ErrorDeDominio({
        codigo: "huella-del-almacen-no-coincide",
        titulo: "El almacén guardó otro archivo",
        estado: 502,
        detalle: "La huella que devolvió el almacén no es la calculada: la foto queda pendiente para conciliar",
        errores: [{ campo: `fotos/${carga.id}`, mensaje: "Pendiente" }],
      });
    }
    subidas.push({ id: carga.id, version: guardado.version });
  }
  return subidas;
}
