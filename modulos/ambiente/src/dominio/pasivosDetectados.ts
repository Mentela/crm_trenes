// Pasivos ambientales detectados después de la TdP y su clasificación contra la línea de base aprobada (REQ-AMB-006 y
// REQ-AMB-007; contrato 19.5.1 a 19.5.3, 23.7 y 30.2.1; circular 5, consulta 68). La clasificación decide quién carga
// con la remediación: lo que está en la línea de base aprobada no es del concesionario; lo preexistente que no estaba
// es suyo si no lo informa a la AC en 20 días hábiles; lo que generan sus obras o servicios, siempre. El sistema
// propone las coincidencias con la línea de base aprobada por ramal y km, con una tolerancia configurable
// («Interpretación: validar con el asesor» qué distancia vale como «el mismo pasivo»), y una persona confirma.
import { ErrorDeDominio } from "@crm/nucleo";
import { type Calendario, calendarioAdministrativo, crearReloj, type EstadoReloj, evaluarReloj } from "@crm/plazos";
import type { ErrorDeCampo } from "./captura.ts";
import { esTipoDePasivo, TIPOS_DE_PASIVO } from "./catalogos.ts";
import type { Concesion } from "./lineaDeBase.ts";
import type { PasivoCongelado } from "./versiones.ts";

/** Contrato 19.5.1 a 19.5.3: las tres clases de pasivo detectado. */
export const CLASIFICACIONES = [
  "incluido_en_linea_de_base",
  "preexistente_no_conocido",
  "generado_por_obras_o_servicios",
] as const;
export type Clasificacion = (typeof CLASIFICACIONES)[number];

export const esClasificacion = (valor: string): valor is Clasificacion =>
  (CLASIFICACIONES as readonly string[]).includes(valor);

/** Tolerancia por omisión para proponer «el mismo pasivo»: 100 m. Interpretación: validar con el asesor. */
export const TOLERANCIA_POR_DEFECTO_KM = 0.1;
const TOLERANCIA_MAXIMA_KM = 10;

/** Contrato 19.5.1: informar a la AC el pasivo preexistente no conocido dentro de los 20 días hábiles de detectado. */
export const PLAZO_DEL_AVISO_DIAS_HABILES = 20;

export const LARGO_MAXIMO_DE_TEXTO = 4000;

export type DatosDePasivoDetectado = {
  linea: string;
  ramal: string;
  kmInicio: number;
  kmFin: number;
  tipo: string;
  descripcion: string;
  /** ISO 8601 con zona horaria: cuándo se detectó. */
  detectadoEn: string;
};

export type Tramo = { kmInicio: number; kmFin: number };

export type Coincidencia = {
  pasivoId: string;
  ramal: string;
  kmInicio: number;
  kmFin: number;
  tipo: string;
  descripcion: string | null;
  relevadoEl: string;
  /** Distancia entre los tramos en km: 0 si se superponen. */
  distanciaKm: number;
  cantidadDeFotos: number;
};

const CODIGO = /^[a-z0-9][a-z0-9-]*$/;
const INSTANTE = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/** Km con resolución de 1 m (tres decimales), como lo guarda `plataforma/red`. */
const kmValido = (km: number) =>
  Number.isFinite(km) && km >= 0 && km < 1e6 && Math.abs(km * 1000 - Math.round(km * 1000)) < 1e-6;

/** Un instante ISO 8601 con zona horaria y fecha real; `null` si no lo es. */
export function instanteValido(texto: string): Date | null {
  const partes = INSTANTE.exec(texto);
  if (!partes) return null;
  const fecha = partes[1] as string;
  if (new Date(`${fecha}T00:00:00Z`).toISOString().slice(0, 10) !== fecha) return null;
  const instante = new Date(texto);
  return Number.isNaN(instante.getTime()) ? null : instante;
}

/** Faltas de los datos de un pasivo detectado: para el alta y para cada edición. */
export function erroresDePasivoDetectado(
  datos: DatosDePasivoDetectado,
  concesion: Concesion,
  ahora: Date,
): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!CODIGO.test(datos.linea)) errores.push({ campo: "linea", mensaje: "Código de línea de la red" });
  if (!CODIGO.test(datos.ramal)) errores.push({ campo: "ramal", mensaje: "Código de ramal de la red" });
  const kmBien = { inicio: kmValido(datos.kmInicio), fin: kmValido(datos.kmFin) };
  if (!kmBien.inicio) errores.push({ campo: "kmInicio", mensaje: "Km mayor o igual a cero, con hasta tres decimales" });
  if (!kmBien.fin) errores.push({ campo: "kmFin", mensaje: "Km mayor o igual a cero, con hasta tres decimales" });
  if (kmBien.inicio && kmBien.fin && datos.kmFin < datos.kmInicio) {
    errores.push({ campo: "kmFin", mensaje: "El km de fin no puede ser menor que el de inicio" });
  }
  if (!esTipoDePasivo(datos.tipo)) errores.push({ campo: "tipo", mensaje: `Uno de: ${TIPOS_DE_PASIVO.join(", ")}` });
  const descripcion = datos.descripcion.trim();
  if (descripcion === "") errores.push({ campo: "descripcion", mensaje: "Describí lo que se detectó" });
  if (descripcion.length > LARGO_MAXIMO_DE_TEXTO) {
    errores.push({ campo: "descripcion", mensaje: `Hasta ${LARGO_MAXIMO_DE_TEXTO} caracteres` });
  }
  const detectado = instanteValido(datos.detectadoEn);
  if (!detectado) {
    errores.push({ campo: "detectadoEn", mensaje: "Fecha y hora de la detección, ISO 8601 con zona horaria" });
  } else if (detectado.getTime() < concesion.tomaDePosesion.getTime()) {
    // Contrato 19.5.1: lo anterior a la TdP es la línea de base (REQ-AMB-002), no un pasivo detectado.
    errores.push({ campo: "detectadoEn", mensaje: "Un pasivo detectado se detecta después de la TdP" });
  } else if (detectado.getTime() > ahora.getTime()) {
    errores.push({ campo: "detectadoEn", mensaje: "La detección no puede ser futura" });
  }
  return errores;
}

/** Tolerancia de la coincidencia en km: la configurada, entre 0 y 10 km, o la de omisión. */
export function toleranciaValida(toleranciaKm: number | undefined): number {
  if (toleranciaKm === undefined) return TOLERANCIA_POR_DEFECTO_KM;
  if (!(Number.isFinite(toleranciaKm) && toleranciaKm >= 0 && toleranciaKm <= TOLERANCIA_MAXIMA_KM)) {
    throw new RangeError(`La tolerancia de coincidencia tiene que estar entre 0 y ${TOLERANCIA_MAXIMA_KM} km`);
  }
  return toleranciaKm;
}

/** Distancia entre dos tramos del mismo ramal: 0 si se superponen; si no, el hueco entre ellos. */
export const distanciaEntreTramosKm = (a: Tramo, b: Tramo) =>
  Math.max(0, Math.max(a.kmInicio, b.kmInicio) - Math.min(a.kmFin, b.kmFin));

/** Margen para que un borde exacto de la tolerancia no quede afuera por el redondeo de coma flotante. */
const EPSILON_KM = 1e-9;

/**
 * Pasivos de la línea de base aprobada del mismo ramal cuyo tramo queda a la tolerancia o menos del detectado, del más
 * cercano al más lejano (REQ-AMB-006). Es una propuesta: la clasificación la confirma una persona.
 */
export function coincidenciasConLaLineaDeBase(
  detectado: Tramo & { ramal: string },
  pasivosDeLaBase: readonly PasivoCongelado[],
  toleranciaKm: number,
): Coincidencia[] {
  return pasivosDeLaBase
    .filter((p) => p.ramal === detectado.ramal)
    .map((p) => ({
      pasivoId: p.id,
      ramal: p.ramal,
      kmInicio: p.kmInicio,
      kmFin: p.kmFin,
      tipo: p.tipo,
      descripcion: p.descripcion,
      relevadoEl: p.relevadoEl,
      distanciaKm: Number(distanciaEntreTramosKm(detectado, p).toFixed(3)),
      cantidadDeFotos: p.fotos.length,
    }))
    .filter((c) => c.distanciaKm <= toleranciaKm + EPSILON_KM)
    .sort((a, b) => a.distanciaKm - b.distanciaKm || a.kmInicio - b.kmInicio || a.pasivoId.localeCompare(b.pasivoId));
}

export type PedidoDeClasificacion = {
  clasificacion: string;
  fundamento: string;
  pasivoLineaBaseId?: string | null | undefined;
};

export type ContextoDeClasificacion = {
  /** Ramal del pasivo detectado. */
  ramal: string;
  /** Si la empresa tiene una versión aprobada de la línea de base en la línea del pasivo. */
  lineaDeBaseAprobada: boolean;
  /** Los pasivos de esa versión aprobada (todos sus ramales). */
  pasivosDeLaBase: readonly PasivoCongelado[];
};

/** Faltas de una clasificación (REQ-AMB-006). */
export function erroresDeClasificacion(
  pedido: PedidoDeClasificacion,
  contexto: ContextoDeClasificacion,
): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  const fundamento = pedido.fundamento.trim();
  if (fundamento === "") errores.push({ campo: "fundamento", mensaje: "La clasificación exige fundamento" });
  if (fundamento.length > LARGO_MAXIMO_DE_TEXTO) {
    errores.push({ campo: "fundamento", mensaje: `Hasta ${LARGO_MAXIMO_DE_TEXTO} caracteres` });
  }
  const vinculado = pedido.pasivoLineaBaseId ?? null;
  if (!esClasificacion(pedido.clasificacion)) {
    errores.push({ campo: "clasificacion", mensaje: `Una de: ${CLASIFICACIONES.join(", ")}` });
    return errores;
  }
  if (pedido.clasificacion !== "incluido_en_linea_de_base") {
    if (vinculado !== null) {
      errores.push({ campo: "pasivoLineaBaseId", mensaje: "Solo un pasivo incluido en la línea de base se vincula" });
    }
    return errores;
  }
  // Contrato 19.5.1; consulta 68: sin línea de base aprobada no hay contra qué eximirse.
  if (!contexto.lineaDeBaseAprobada) {
    errores.push({
      campo: "clasificacion",
      mensaje: "Sin línea de base aprobada en la línea, nada se clasifica como incluido en ella",
    });
    return errores;
  }
  if (vinculado === null) {
    errores.push({ campo: "pasivoLineaBaseId", mensaje: "Indicá el pasivo de la línea de base aprobada" });
    return errores;
  }
  const delaBase = contexto.pasivosDeLaBase.find((p) => p.id === vinculado);
  if (!delaBase) {
    errores.push({ campo: "pasivoLineaBaseId", mensaje: "Pasivo de la línea de base aprobada de la línea" });
  } else if (delaBase.ramal !== contexto.ramal) {
    errores.push({ campo: "pasivoLineaBaseId", mensaje: "Pasivo de la línea de base del mismo ramal" });
  }
  return errores;
}

/** Lanza el 422 con todas las faltas juntas. */
export function exigirSinFaltas(errores: readonly ErrorDeCampo[]): void {
  if (errores.length === 0) return;
  throw new ErrorDeDominio({
    codigo: "pasivo-detectado-invalido",
    titulo: "El pasivo detectado no es válido",
    estado: 422,
    detalle: errores.map((e) => `${e.campo}: ${e.mensaje}`).join("; "),
    errores: [...errores],
  });
}

/**
 * Hábiles administrativos: por omisión, lunes a viernes salvo los feriados nacionales, sin asuetos cargados. La
 * aplicación pasa el calendario con lo que se haya cargado por año (feriados puente, asuetos).
 */
export const CALENDARIO_ADMINISTRATIVO_POR_DEFECTO: Calendario = calendarioAdministrativo();

const relojDelAviso = (detectadoEn: Date, calendario: Calendario) =>
  crearReloj({
    inicio: detectadoEn,
    plazo: { unidad: "dias_habiles", cantidad: PLAZO_DEL_AVISO_DIAS_HABILES, calendario },
  });

/**
 * Contrato 19.5.1 (REQ-AMB-007): el aviso a la AC del pasivo preexistente no conocido vence al final del vigésimo día
 * hábil posterior a la detección, sin contar los feriados nacionales ni los inhábiles del calendario que recibe.
 */
export const vencimientoDelAviso = (
  detectadoEn: Date,
  calendario: Calendario = CALENDARIO_ADMINISTRATIVO_POR_DEFECTO,
): Date => relojDelAviso(detectadoEn, calendario).vencimiento;

/** Estado del reloj del aviso a una hora: en curso, por vencer (último cuarto del plazo) o vencido. */
export const estadoDelAviso = (
  detectadoEn: Date,
  ahora: Date,
  calendario: Calendario = CALENDARIO_ADMINISTRATIVO_POR_DEFECTO,
): EstadoReloj => evaluarReloj(relojDelAviso(detectadoEn, calendario), ahora).estado;
