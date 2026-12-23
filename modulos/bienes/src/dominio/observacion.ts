// Reglas puras de las observaciones del concesionario sobre el estado de los bienes transferidos y del cierre del
// informe conjunto (REQ-BIE-003 y REQ-BIE-005).
// Contrato 6.1.3: durante la confección del informe inicial el concesionario puede observar el estado de los bienes y
// pedir la desafectación de los que no sirvan; 6.1.5: las discrepancias no impiden firmar, pero se asientan
// expresamente en el informe y en el inventario; 6.3.5: pasada esa oportunidad, no puede pedir la desafectación por
// disconformidad con el estado. Contrato 6.1.1: el informe da la existencia de cada bien transferido.
import { ErrorDeDominio } from "@crm/nucleo";
import type { ErrorDeCampo } from "./bienes.ts";
import type { Existencia } from "./relevamiento.ts";

/**
 * Una foto de la observación: la huella SHA-256 del archivo, quién la tomó y cuándo (la captura, no la carga). Desde
 * T1-135 la huella es la que calcula el servidor con el contenido que sube al almacén, no la que manda el cliente.
 */
export type FotoDeObservacion = { huella: string; nombre: string; autor: string; capturadaEn: string };

/** El dato del anexo del PBCP que la observación contradice: el campo y lo que dice el anexo. */
export type DatoDelAnexo = { campo: string; valor: string };

export type DatosDeObservacion = {
  texto: string;
  datoDelAnexo: DatoDelAnexo;
  pideDesafectacion: boolean;
  fotos: FotoDeObservacion[];
};

type EntradaDeFoto = {
  /** La huella SHA-256 que calculó el servidor; nula si el archivo no pasó la validación (ver `erroresDelArchivo`). */
  huella?: string | null;
  nombre?: string | null;
  autor?: string | null;
  capturadaEn?: string | null;
};

export type EntradaDeObservacion = {
  texto?: string | null;
  datoDelAnexo?: { campo?: string | null; valor?: string | null } | null;
  pideDesafectacion?: boolean | null;
  fotos?: EntradaDeFoto[] | null;
};

/**
 * Tope de fotos de una observación, contando las pendientes de subir (T1-135): el almacén es COMPLIANCE y lo que se
 * sube no se borra, así que una observación no puede llenarlo.
 */
export const MAXIMO_DE_FOTOS = 50;
/**
 * Tope de fotos por pedido (T1-135): el contenido viaja en el cuerpo, acotado además por su tamaño. El tope por usuario y
 * por ventana, entre pedidos, es `LIMITE_DE_CARGAS_DE_FOTOS` (`limiteDeCargasDeFotos.ts`, T1-273).
 */
export const MAXIMO_DE_FOTOS_POR_PEDIDO = 10;
/**
 * Tope de observaciones de un bien si el módulo no recibe `maximoDeObservacionesPorBien` (T1-204). Contrato 6.3.5: la
 * oportunidad de observar el estado es una sola, durante la confección del informe inicial, así que un bien no necesita
 * más que unas pocas; y el almacén es COMPLIANCE (ADR 0002): sin tope de observaciones, las fotos de un bien
 * (`MAXIMO_DE_FOTOS` por observación) tampoco lo tendrían, y lo que se sube no se borra.
 */
export const MAXIMO_DE_OBSERVACIONES_POR_BIEN = 20;

const HUELLA = /^[0-9a-f]{64}$/;
// ISO 8601 con la zona explícita: sin zona, la hora de captura sería ambigua.
const INSTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

const texto = (valor: string | null | undefined) =>
  valor === null || valor === undefined ? null : valor.trim() || null;

const invalida = (errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo: "observacion-invalida",
    titulo: "La observación no está completa",
    estado: 422,
    detalle: "Revisá los campos marcados",
    errores,
  });

/**
 * Las fotos válidas del pedido. `erroresDelArchivo` son las faltas del contenido que encontró la aplicación (tipo,
 * firma del formato, tamaño): van con las de cada foto, y una foto con el archivo mal no suma además la de la huella.
 */
function fotosValidas(
  fotos: EntradaDeFoto[],
  ahora: Date,
  errores: ErrorDeCampo[],
  erroresDelArchivo: readonly ErrorDeCampo[],
): FotoDeObservacion[] {
  const validas: FotoDeObservacion[] = [];
  const vistas = new Set<string>();
  if (fotos.length > MAXIMO_DE_FOTOS_POR_PEDIDO) {
    errores.push({ campo: "fotos", mensaje: `Hasta ${MAXIMO_DE_FOTOS_POR_PEDIDO} fotos por pedido` });
  }
  fotos.slice(0, MAXIMO_DE_FOTOS_POR_PEDIDO).forEach((foto, i) => {
    const delArchivo = erroresDelArchivo.filter((e) => e.campo.startsWith(`fotos/${i}/`));
    errores.push(...delArchivo);
    const huella = texto(foto.huella)?.toLowerCase() ?? null;
    const nombre = texto(foto.nombre);
    const autor = texto(foto.autor);
    const captura = texto(foto.capturadaEn);
    const instante = captura !== null && INSTANTE.test(captura) ? new Date(captura) : null;
    const antes = errores.length;
    if (delArchivo.length > 0) {
      // La falta del archivo ya está: sin archivo válido no hay huella que controlar.
    } else if (huella === null || !HUELLA.test(huella)) {
      errores.push({ campo: `fotos/${i}/huella`, mensaje: "Huella SHA-256 del archivo (64 caracteres hexadecimales)" });
    } else if (vistas.has(huella)) {
      errores.push({ campo: `fotos/${i}/huella`, mensaje: "La misma foto ya está en la observación" });
    }
    if (nombre === null || nombre.length > 300) {
      errores.push({ campo: `fotos/${i}/nombre`, mensaje: "Nombre del archivo (hasta 300 caracteres)" });
    }
    if (autor === null || autor.length > 300) {
      errores.push({ campo: `fotos/${i}/autor`, mensaje: "Quién tomó la foto (hasta 300 caracteres)" });
    }
    if (instante === null || Number.isNaN(instante.getTime())) {
      errores.push({ campo: `fotos/${i}/capturadaEn`, mensaje: "Hora de captura en ISO 8601 con zona horaria" });
    } else if (instante.getTime() > ahora.getTime()) {
      errores.push({ campo: `fotos/${i}/capturadaEn`, mensaje: "La hora de captura no puede ser futura" });
    }
    if (huella !== null && HUELLA.test(huella)) vistas.add(huella);
    if (delArchivo.length === 0 && errores.length === antes && huella && nombre && autor && instante) {
      validas.push({ huella, nombre, autor, capturadaEn: instante.toISOString() });
    }
  });
  return validas;
}

/**
 * Valida las fotos que se agregan a una observación (REQ-BIE-005): huella SHA-256, nombre, autor y hora de captura no
 * futura, sin repetir una foto. `yaCargadas` son las huellas que la observación ya tiene, también las pendientes de
 * subir (T1-135): cuentan para no repetir y para el tope. 422 con todas las faltas.
 */
export function validarFotos(
  fotos: EntradaDeFoto[],
  ahora: Date,
  yaCargadas: readonly string[] = [],
  erroresDelArchivo: readonly ErrorDeCampo[] = [],
): FotoDeObservacion[] {
  const errores: ErrorDeCampo[] = [];
  if (fotos.length === 0) errores.push({ campo: "fotos", mensaje: "Al menos una foto" });
  if (fotos.length <= MAXIMO_DE_FOTOS_POR_PEDIDO && yaCargadas.length + fotos.length > MAXIMO_DE_FOTOS) {
    errores.push({
      campo: "fotos",
      mensaje: `La observación ya tiene ${yaCargadas.length} fotos; hasta ${MAXIMO_DE_FOTOS} en total`,
    });
  }
  const validas = fotosValidas(fotos, ahora, errores, erroresDelArchivo);
  fotos.forEach((foto, i) => {
    const huella = texto(foto.huella)?.toLowerCase();
    if (huella && yaCargadas.includes(huella)) {
      errores.push({ campo: `fotos/${i}/huella`, mensaje: "La misma foto ya está en la observación" });
    }
  });
  if (errores.length > 0) throw invalida(errores);
  return validas;
}

/**
 * Valida una observación del estado de un bien (REQ-BIE-005; contrato 6.1.3 y 6.1.5): el texto, el dato del anexo que
 * contradice y, si las hay, las fotos. Devuelve los datos normalizados o un 422 `observacion-invalida` con todo junto.
 */
export function validarObservacion(
  entrada: EntradaDeObservacion,
  ahora: Date,
  erroresDelArchivo: readonly ErrorDeCampo[] = [],
): DatosDeObservacion {
  const errores: ErrorDeCampo[] = [];
  const observado = texto(entrada.texto);
  if (observado === null) errores.push({ campo: "texto", mensaje: "Qué se observa del estado del bien (6.1.3)" });
  else if (observado.length > 4000) errores.push({ campo: "texto", mensaje: "Hasta 4000 caracteres" });

  const dato = entrada.datoDelAnexo ?? null;
  const campo = texto(dato?.campo);
  const valor = texto(dato?.valor);
  if (dato === null) {
    errores.push({ campo: "datoDelAnexo", mensaje: "El dato del anexo del PBCP que la observación contradice" });
  } else {
    if (campo === null || campo.length > 200) {
      errores.push({ campo: "datoDelAnexo/campo", mensaje: "Qué dato del anexo (hasta 200 caracteres)" });
    }
    if (valor === null || valor.length > 2000) {
      errores.push({ campo: "datoDelAnexo/valor", mensaje: "Qué dice el anexo (hasta 2000 caracteres)" });
    }
  }
  const fotos = fotosValidas(entrada.fotos ?? [], ahora, errores, erroresDelArchivo);
  if (errores.length > 0 || observado === null || campo === null || valor === null) throw invalida(errores);
  return {
    texto: observado,
    datoDelAnexo: { campo, valor },
    pideDesafectacion: entrada.pideDesafectacion === true,
    fotos,
  };
}

/**
 * Tope de observaciones por bien (T1-204; contrato 6.3.5 y ADR 0002): con `existentes` ya registradas, una más pasa el
 * tope → 422 `tope-de-observaciones`.
 */
export function exigirDebajoDelTopeDeObservaciones(existentes: number, maximo: number): void {
  if (existentes < maximo) return;
  throw new ErrorDeDominio({
    codigo: "tope-de-observaciones",
    titulo: "El bien ya tiene todas las observaciones que admite",
    estado: 422,
    detalle:
      `El bien ya tiene ${existentes} observaciones; hasta ${maximo}. La oportunidad de observar su estado es una ` +
      "sola (contrato 6.3.5): sumá las fotos a una observación que ya tiene",
  });
}

/**
 * El reenvío de una foto pendiente (T1-204; contrato 6.3.5): con la misma huella, tiene que ser la misma foto
 * declarada (nombre, autor y hora de captura). Si no, 409 `foto-pendiente-distinta`: una intención de carga no se
 * reusa para otra foto (revisión de la PR #220). `campo` es el de la foto en el pedido.
 */
export function exigirMismaFotoPendiente(
  reenviada: FotoDeObservacion,
  pendiente: FotoDeObservacion,
  campo: string,
): void {
  const distintos = (["nombre", "autor", "capturadaEn"] as const).filter((c) =>
    c === "capturadaEn"
      ? new Date(reenviada.capturadaEn).getTime() !== new Date(pendiente.capturadaEn).getTime()
      : reenviada[c] !== pendiente[c],
  );
  if (distintos.length === 0) return;
  throw new ErrorDeDominio({
    codigo: "foto-pendiente-distinta",
    titulo: "La foto no es la que quedó pendiente",
    estado: 409,
    detalle:
      "La observación tiene pendiente de carga un archivo con la misma huella, pero declarado con otro nombre, autor " +
      "u hora de captura: reenviala con los mismos datos",
    errores: distintos.map((c) => ({ campo: `${campo}/${c}`, mensaje: "No es el de la foto pendiente" })),
  });
}

/**
 * Contrato 6.3.5: el concesionario observa el estado de los bienes solo hasta el cierre del informe inicial de la línea;
 * después, una observación nueva (o una foto más) se rechaza.
 */
export function exigirInformeAbierto(cerrado: boolean, linea: string): void {
  if (!cerrado) return;
  throw new ErrorDeDominio({
    codigo: "informe-inicial-cerrado",
    titulo: "El informe inicial ya está cerrado",
    estado: 422,
    detalle:
      `El informe conjunto de la línea ${linea} ya se cerró: pasada esa oportunidad no se puede observar el estado ` +
      "de los bienes transferidos ni pedir su desafectación por disconformidad con el estado (contrato 6.3.5)",
  });
}

/**
 * Contrato 6.1.1: el informe da la existencia de cada bien transferido, así que no se cierra con bienes «no relevados»
 * (422 con cada uno en `errores`) ni sin bienes transferidos.
 */
export function validarCierreDelInforme(bienes: readonly { bienId: string; existencia: Existencia }[]): void {
  if (bienes.length === 0) {
    throw new ErrorDeDominio({
      codigo: "informe-sin-bienes",
      titulo: "El informe no tiene bienes",
      estado: 422,
      detalle: "La línea no tiene bienes transferidos que informar",
    });
  }
  const sinRelevar = bienes.filter((b) => b.existencia === "no_relevada");
  if (sinRelevar.length === 0) return;
  throw new ErrorDeDominio({
    codigo: "informe-con-bienes-sin-relevar",
    titulo: "Hay bienes sin relevar",
    estado: 422,
    detalle: `El informe no se puede cerrar: ${sinRelevar.length} bienes transferidos siguen «no relevados» (6.1.1)`,
    errores: sinRelevar.map((b) => ({ campo: `bienes/${b.bienId}`, mensaje: "No relevado" })),
  });
}
