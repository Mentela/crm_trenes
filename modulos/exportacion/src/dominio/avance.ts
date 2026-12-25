// Avance del pedido de exportación completa por el trabajo de `apps/worker` y descarga del archivo (T1-149;
// REQ-PLA-011; técnico 9.2.6: entregar datos, configuraciones y bases al finalizar la concesión; ADR 0016).
//
// La tabla de transiciones de `pedido.ts` no cambia: la única transición que no está ahí, `listo` → `fallido` cuando
// el almacén ya no tiene el archivo antes de vencer, se modela aparte (`puedeFallarPorArchivo`), igual que la acota
// el trigger de db/migraciones/0004-archivo-no-disponible.sql.
import { ErrorDeDominio } from "@crm/nucleo";
import { type EstadoDelPedido, mismoUsuario } from "./pedido.ts";

/** Motivo de la falla cuando el archivo falta antes de vencer: el único con el que `listo` pasa a `fallido`. */
export const MOTIVO_ARCHIVO_NO_DISPONIBLE = "archivo-no-disponible";

/**
 * Motivo de la falla cuando el pedido quedó `en-curso` más del tiempo máximo (T1-222): el proceso del worker murió en
 * el último intento y ningún manejador lo pasó a `fallido`. Distinto de «venció el trabajo» y de «reintentos agotados»,
 * que sí escribe el worker.
 */
export const MOTIVO_EN_CURSO_SIN_TERMINAR = "el trabajo no terminó en el tiempo máximo";

/** Motivo de la falla cuando un pedido `aprobado` ya no tiene ningún trabajo que lo exporte (T1-462). */
export const MOTIVO_APROBADO_SIN_TRABAJO =
  "el trabajo que hacía la exportación ya no existe: hay que pedir la exportación de nuevo";

const MINUTO_MS = 60 * 1000;
const HORA_MS = 60 * MINUTO_MS;

const DIA_MS = 24 * HORA_MS;

/**
 * Lo que puede pasar como mucho entre un intento del trabajo `exportacion.completa` y el siguiente (ADR 0016; el módulo
 * no importa `apps/worker`, así que los números van escritos con su cita):
 * - el vencimiento del trabajo, 6 h (`VENCIMIENTO_DEL_TRABAJO_SEGUNDOS = 21_600` de
 *   `apps/worker/src/exportacion/exportacionCompleta.ts`);
 * - la espera hasta el reintento, con jitter: pg-boss 12.38.1 (`failJobs` en `dist/plans.js` y `dist/manager.js`)
 *   espera `retryDelay * (2^n / 2 + 2^n / 2 * random())` segundos, con `n = retry_count + 1`. Con
 *   `ESPERA_ENTRE_REINTENTOS_SEGUNDOS = 300` y dos reintentos, de 5 a 10 min antes del segundo intento y de 10 a 20 min
 *   antes del tercero;
 * - la detección del vencimiento: pg-boss revisa los trabajos activos vencidos cada `superviseIntervalSeconds`, 60 s por
 *   omisión (`applyOpsConfig` en `dist/attorney.js`);
 * - la cola: el worker toma de a un trabajo (`batchSize: 1` en `apps/worker/src/trabajos.ts`) y la política `exclusive`
 *   es única por `singletonKey` (el pedido), así que un reintento ya cumplida su espera puede seguir en cola detrás de
 *   los trabajos de otros pedidos, cada uno de hasta 6 h más su detección.
 * 6 h 21 min es el piso sin cola. 13 h cubre un trabajo de otro pedido adelante en la cola (6 h + 1 min + 20 min + 6 h +
 * 1 min = 12 h 22 min; plan/decisiones.md, aceptada por delegación, T1-222). La espera en cola no tiene cota, y ningún
 * tiempo la acota: la solución es el puerto `TrabajosDeExportacion` (T1-263), con el que el barrido no falla un pedido
 * cuyo trabajo sigue vivo en la cola (`algunTrabajoVivo`); lo implementa `apps/worker` con pg-boss (T1-267). El tiempo
 * máximo queda como respaldo para el proceso muerto sin trabajo vivo. Uno menor que 13 h se rechaza.
 */
export const TIEMPO_MINIMO_EN_CURSO_MS = 13 * HORA_MS;

/**
 * Estados de un trabajo de pg-boss 12.38.1 (`JOB_STATES` en `dist/plans.js`, líneas 35 a 41). Los del trabajo
 * `exportacion.completa` de un pedido los da el puerto `TrabajosDeExportacion` (T1-263; ADR 0009 §2).
 */
export const ESTADOS_DEL_TRABAJO = ["created", "retry", "active", "completed", "failed", "cancelled"] as const;
export type EstadoDelTrabajo = (typeof ESTADOS_DEL_TRABAJO)[number];

const TRABAJO_TERMINADO: ReadonlySet<string> = new Set<EstadoDelTrabajo>(["completed", "failed", "cancelled"]);

/**
 * Técnico 9.2.6 (T1-263): si alguno de los trabajos del pedido sigue en la cola o corriendo (`created`, `retry` o
 * `active`), el barrido no lo pasa a `fallido`: le queda un intento. Mira la lista entera (la política `exclusive`
 * deja convivir un trabajo terminado con uno nuevo del mismo pedido). Sin trabajos, o con todos terminados, no hay
 * ninguno vivo. Un estado que no conoce (otra versión de pg-boss) cuenta como vivo: ante la duda, no se falla.
 */
export function algunTrabajoVivo(estados: readonly EstadoDelTrabajo[]): boolean {
  return estados.some((estado) => !TRABAJO_TERMINADO.has(estado));
}

/**
 * Tope del tiempo máximo: 30 días. Uno mayor dejaría un pedido trabado en `en-curso` más de un mes sin que nadie lo vea
 * (casi seguro un error de unidades al configurarlo): se rechaza al armar la tarea.
 */
export const TIEMPO_TOPE_EN_CURSO_MS = 30 * DIA_MS;

/**
 * Tiempo máximo por omisión desde el último intento (`en_curso_en`) hasta que el barrido diario pasa el pedido a
 * `fallido`: 24 h, sobre el mínimo de 13 h (`TIEMPO_MINIMO_EN_CURSO_MS`) para no marcar un pedido que todavía
 * reintenta con hasta tres trabajos de otros pedidos adelante en la cola (6 h 21 min por trabajo).
 */
export const TIEMPO_MAXIMO_EN_CURSO_MS = 24 * HORA_MS;

/**
 * Técnico 9.2.6 (T1-462): cuánto puede estar un pedido `aprobado` sin ningún trabajo vivo antes de que el barrido lo pase
 * a `fallido`, desde la aprobación (`resuelto_en`): 24 h.
 *
 * Cubre lo que tarda en encolarse. La aprobación publica el evento, el despachador lo pasa a la cola interna y el
 * suscriptor de `apps/worker` encola `exportacion.completa`. Si el suscriptor falla, pg-boss lo reintenta 8 veces
 * (`crearDespachador` de `@crm/eventos`: 30 s que se duplican, con tope de 1 h): las esperas suman hasta 3 h 3 min y los
 * nueve intentos, de hasta 15 min cada uno, 2 h 15 min. Son menos de 6 h; agotadas, ya nadie lo encola. Las 24 h dejan
 * margen y son las mismas del pedido `en-curso`.
 *
 * No cubre un worker parado más de 24 h desde la aprobación: si el barrido corre antes de que se encole lo atrasado, el
 * pedido pasa a `fallido`. No se pierden datos: hay que pedir la exportación de nuevo.
 */
export const TIEMPO_MAXIMO_APROBADO_SIN_TRABAJO_MS = 24 * HORA_MS;

/**
 * El tiempo máximo configurado: un número finito de milisegundos entre el mínimo (13 h) y el tope (30 días), ambos
 * incluidos (si no, error al armarlo).
 */
export function validarTiempoMaximoEnCurso(valor: unknown): number {
  if (
    typeof valor !== "number" ||
    !Number.isFinite(valor) ||
    valor < TIEMPO_MINIMO_EN_CURSO_MS ||
    valor > TIEMPO_TOPE_EN_CURSO_MS
  ) {
    throw new ErrorDeDominio({
      codigo: "tiempo-maximo-invalido",
      titulo: "El tiempo máximo de un pedido en curso es inválido",
      estado: 500,
      detalle: `El tiempo máximo en curso es un número de milisegundos entre ${TIEMPO_MINIMO_EN_CURSO_MS} (13 h: un intento dura hasta 6 h más la espera al siguiente, con jitter, y un trabajo de otro pedido en la cola) y ${TIEMPO_TOPE_EN_CURSO_MS} (30 días)`,
    });
  }
  return valor;
}

/** Como los `check` de la tabla (0002-pedidos.sql): clave y versión hasta 1024, motivo de falla hasta 4000. */
export const LARGO_MAXIMO_DE_CLAVE = 1024;
export const LARGO_MAXIMO_DEL_MOTIVO_DE_FALLA = 4000;

/** Lo del pedido que importa para decidir si se exporta. */
export type PedidoAExportar = { estado: EstadoDelPedido; pedidoPor: string; resueltoPor: string | null };

/**
 * Técnico 9.2.6 y cuatro ojos (plan/decisiones.md, 2026-11-30): el trabajo exporta solo un pedido `aprobado` (o
 * `en-curso`, si es un reintento) que resolvió otra persona. Devuelve `null` si se exporta, o el motivo si no.
 */
export function motivoParaNoExportar(pedido: PedidoAExportar): string | null {
  switch (pedido.estado) {
    case "pedido":
      return "sin-aprobar";
    case "rechazado":
      return "rechazado";
    case "listo":
    case "fallido":
    case "vencido":
      return `ya-terminado:${pedido.estado}`;
    default:
      break;
  }
  if (pedido.resueltoPor === null || mismoUsuario(pedido.resueltoPor, pedido.pedidoPor)) return "sin-cuatro-ojos";
  return null;
}

/**
 * El trabajo no exporta el pedido (409 `pedido-no-exportable`), con el motivo de `motivoParaNoExportar` para el log y
 * la auditoría.
 */
export class PedidoNoExportable extends ErrorDeDominio {
  readonly motivo: string;

  constructor(id: string, motivo: string) {
    super({
      codigo: "pedido-no-exportable",
      titulo: "El pedido de exportación no se puede exportar",
      estado: 409,
      detalle: `El pedido ${id} no se exporta: ${motivo}`,
    });
    this.motivo = motivo;
  }
}

/** El archivo entregado: dónde quedó en el almacén de exportaciones (T1-125), su manifiesto y hasta cuándo vale. */
export type ArchivoListo = {
  clave: string;
  version: string;
  manifiesto: Record<string, unknown>;
  venceEl: Date;
};

export type EntradaDeArchivoListo = { clave?: unknown; version?: unknown; manifiesto?: unknown; venceEl?: unknown };

type Falta = { campo: string; mensaje: string };

function faltaDeTexto(campo: string, valor: unknown): Falta | null {
  if (typeof valor !== "string" || valor.trim() === "") return { campo, mensaje: "Obligatorio" };
  if (valor.trim().length > LARGO_MAXIMO_DE_CLAVE) {
    return { campo, mensaje: `A lo sumo ${LARGO_MAXIMO_DE_CLAVE} caracteres` };
  }
  return null;
}

const esObjeto = (valor: unknown): valor is Record<string, unknown> =>
  typeof valor === "object" && valor !== null && !Array.isArray(valor);

/**
 * ADR 0016: `listo` guarda la clave y la versión del archivo, el manifiesto único de huellas y `venceEl`, que el
 * trabajo calcula con el vencimiento del almacén (T1-125). Un archivo que ya vence al quedar listo no se entrega.
 */
export function validarArchivoListo(entrada: EntradaDeArchivoListo, ahora: Date): ArchivoListo {
  const faltas: Falta[] = [];
  for (const [campo, valor] of [
    ["clave", entrada.clave],
    ["version", entrada.version],
  ] as const) {
    const falta = faltaDeTexto(campo, valor);
    if (falta) faltas.push(falta);
  }
  if (!esObjeto(entrada.manifiesto)) faltas.push({ campo: "manifiesto", mensaje: "El manifiesto de huellas" });
  const venceEl = entrada.venceEl;
  if (!(venceEl instanceof Date) || Number.isNaN(venceEl.getTime())) {
    faltas.push({ campo: "venceEl", mensaje: "Hasta cuándo se puede descargar" });
  } else if (venceEl.getTime() <= ahora.getTime()) {
    faltas.push({ campo: "venceEl", mensaje: "Posterior a ahora" });
  }
  if (faltas.length > 0) {
    throw new ErrorDeDominio({
      codigo: "archivo-incompleto",
      titulo: "El archivo entregado está incompleto",
      estado: 422,
      errores: faltas,
    });
  }
  return {
    clave: (entrada.clave as string).trim(),
    version: (entrada.version as string).trim(),
    manifiesto: entrada.manifiesto as Record<string, unknown>,
    venceEl: venceEl as Date,
  };
}

/** ADR 0016: la falla lleva su motivo (lo exigen también el `check` y el trigger). */
export function validarMotivoDeFalla(motivo: unknown): string {
  const falta: Falta | null =
    typeof motivo !== "string" || motivo.trim() === ""
      ? { campo: "motivo", mensaje: "Decí por qué falló" }
      : motivo.trim().length > LARGO_MAXIMO_DEL_MOTIVO_DE_FALLA
        ? { campo: "motivo", mensaje: `A lo sumo ${LARGO_MAXIMO_DEL_MOTIVO_DE_FALLA} caracteres` }
        : null;
  if (falta) {
    throw new ErrorDeDominio({
      codigo: "motivo-obligatorio",
      titulo: "La falla lleva su motivo",
      estado: 422,
      errores: [falta],
    });
  }
  return (motivo as string).trim();
}

/**
 * La única transición fuera de la tabla: un pedido `listo` cuyo archivo falta antes de vencer pasa a `fallido`, y
 * solo con el motivo exacto `archivo-no-disponible` (como el trigger de la migración 0004).
 */
export const puedeFallarPorArchivo = (desde: EstadoDelPedido, motivo: string | null): boolean =>
  desde === "listo" && motivo === MOTIVO_ARCHIVO_NO_DISPONIBLE;

/** El archivo vence en el instante `venceEl` (no por día): igual o anterior a ahora ya venció. */
export const vencio = (venceEl: Date, ahora: Date): boolean => venceEl.getTime() <= ahora.getTime();

/** 409 `pedido-vencido`: el archivo venció y ya no se descarga (se pide de nuevo). */
export const pedidoVencido = (id: string) =>
  new ErrorDeDominio({
    codigo: "pedido-vencido",
    titulo: "El archivo de la exportación venció",
    estado: 409,
    detalle: `El pedido ${id} venció: hay que pedir la exportación de nuevo`,
  });

/** 410 `archivo-no-disponible`: el almacén ya no tiene el archivo y el pedido quedó `fallido`. */
export const archivoNoDisponible = (id: string) =>
  new ErrorDeDominio({
    codigo: MOTIVO_ARCHIVO_NO_DISPONIBLE,
    titulo: "El archivo de la exportación ya no está disponible",
    estado: 410,
    detalle: `El almacén no tiene el archivo del pedido ${id}: el pedido quedó fallido y hay que pedirlo de nuevo`,
  });

/** 409 `pedido-no-listo`: todavía no hay archivo para descargar, o el pedido terminó sin él. */
export const pedidoNoListo = (id: string, estado: EstadoDelPedido) =>
  new ErrorDeDominio({
    codigo: "pedido-no-listo",
    titulo: "El pedido de exportación no tiene un archivo para descargar",
    estado: 409,
    detalle: `El pedido ${id} está ${estado}`,
  });
