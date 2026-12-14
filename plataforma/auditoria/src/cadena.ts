// Lectura y comprobación de la cadena de auditoría, compartida por `verificarCadena()` y `comprobarRegistro()`
// (técnico 9.2.5: auditable por la CNRT en integridad y trazabilidad). Interno del paquete: no se exporta.
import { sql, type Transaction } from "@crm/db";
import { huellaDeRegistro } from "./huella.ts";

/** La cabeza de la cadena en un momento: registro `secuencia` con huella `huella` (0 y GENESIS si estaba vacía). */
export type Anclaje = { secuencia: number; huella: string };

export const HUELLA = /^[0-9a-f]{64}$/;

/** Motivo con el que `problemaDe()` informa un registro cuyo contenido ya no da su huella. */
export const CONTENIDO_ALTERADO = "el contenido del registro no coincide con su huella";

/** Agrupa los anclajes por secuencia. Uno mal formado es un error de uso, no una cadena rota: se lanza. */
export function indexarAnclajes(anclajes: readonly Anclaje[]): Map<number, string[]> {
  const porSecuencia = new Map<number, string[]>();
  for (const anclaje of anclajes) {
    if (!Number.isSafeInteger(anclaje.secuencia) || anclaje.secuencia < 0 || !HUELLA.test(anclaje.huella)) {
      throw new Error(`anclaje inválido: ${JSON.stringify(anclaje)}`);
    }
    porSecuencia.set(anclaje.secuencia, [...(porSecuencia.get(anclaje.secuencia) ?? []), anclaje.huella]);
  }
  return porSecuencia;
}

/**
 * Registros por lote al recorrer la cadena (1000 si no se pasa). Un lote que no es un entero seguro ≥ 1 es un
 * error de uso y se lanza: con 0 el recorrido no leería nada y la cadena saldría rota sin estarlo; con un negativo
 * o un decimal la consulta fallaría o haría algo imprevisto (técnico 9.2.5: la verificación tiene que ser confiable).
 */
export function loteDe(lote: number | undefined): number {
  if (lote === undefined) return 1000;
  if (!Number.isSafeInteger(lote) || lote < 1) throw new Error(`lote inválido: ${String(lote)}`);
  return lote;
}

/** Motivo del error si la huella del registro `secuencia` no es la de todos sus anclajes, o `null`. */
export function contraAnclajes(anclajes: Map<number, string[]>, secuencia: number, huella: string): string | null {
  const publicadas = anclajes.get(secuencia) ?? [];
  if (publicadas.every((h) => h === huella)) return null;
  return `la huella del registro ${secuencia} no coincide con el anclaje publicado fuera de la base: la cadena se reescribió`;
}

export type Fila = {
  secuencia: string;
  registrado_en: Date;
  actor: string;
  accion: string;
  recurso: string;
  antes: unknown;
  despues: unknown;
  huella_anterior: string;
  huella: string;
  /** `registrado_en` como texto, con toda su precisión: la clave del cursor. */
  marca: string;
};

/** El registro anterior ya verificado: su huella y su `registrado_en` (null antes del primero). */
export type Anterior = { huella: string; registradoEn: Date | null };

/**
 * Vocabulario cerrado de los problemas de una fila. Lo usa quien tiene que clasificar el problema sin leer el texto
 * del motivo (`verificarParaTerceros`, T1-256): agregar un código obliga a mapearlo donde se lo clasifica.
 */
export type CodigoDeProblema = "repetido" | "faltante" | "enlace" | "tiempo-retrocede" | "contenido-alterado";

/** Compara una fila con lo esperado: devuelve el código y el motivo detallado del error, o `null` si está bien. */
export function problemaConCodigoDe(
  fila: Fila,
  esperada: number,
  anterior: Anterior,
): { codigo: CodigoDeProblema; motivo: string } | null {
  const secuencia = Number(fila.secuencia);
  if (secuencia < esperada) return { codigo: "repetido", motivo: `el registro ${secuencia} está repetido` };
  if (secuencia > esperada) {
    return { codigo: "faltante", motivo: `falta el registro ${esperada}: la cadena salta al ${secuencia}` };
  }
  if (fila.huella_anterior !== anterior.huella) {
    return { codigo: "enlace", motivo: "el enlace con el registro anterior no coincide con su huella" };
  }
  // Contrato 7.2.9.1 y técnico 9.2.5: el orden de la cadena es el del tiempo (el trigger lo exige desde T0-36).
  if (anterior.registradoEn && fila.registrado_en.getTime() < anterior.registradoEn.getTime()) {
    return {
      codigo: "tiempo-retrocede",
      motivo: `el registrado_en del registro ${secuencia} retrocede respecto del registro ${secuencia - 1}`,
    };
  }
  if (huellaDeRegistro(contenidoDe(fila)) !== fila.huella) {
    return { codigo: "contenido-alterado", motivo: CONTENIDO_ALTERADO };
  }
  return null;
}

/** Compara una fila con lo esperado: devuelve el motivo del error o `null` si está bien. */
export function problemaDe(fila: Fila, esperada: number, anterior: Anterior): string | null {
  return problemaConCodigoDe(fila, esperada, anterior)?.motivo ?? null;
}

/** Lo que entra en la huella de una fila, con los nombres de `ContenidoDeRegistro`. */
export function contenidoDe(fila: Fila) {
  return {
    secuencia: Number(fila.secuencia),
    registradoEn: fila.registrado_en,
    actor: fila.actor,
    accion: fila.accion,
    recurso: fila.recurso,
    antes: fila.antes,
    despues: fila.despues,
    huellaAnterior: fila.huella_anterior,
  };
}

export type Cursor = { secuencia: string; marca: string };

/**
 * Un lote de la cadena, paginado por (secuencia, registrado_en): la clave primaria, así un repetido no se saltea.
 * Sin cursor, empieza por la secuencia `desde`, o por la primera fila que haya (también una con secuencia 0 o
 * negativa que alguien insertó saltando los triggers: así se informa como repetida).
 */
export async function leerLote<E>(
  trx: Transaction<E>,
  cursor: Cursor | null,
  lote: number,
  desde: number | null = null,
): Promise<Fila[]> {
  const donde = cursor
    ? sql`where (secuencia, registrado_en) > (${cursor.secuencia}::bigint, ${cursor.marca}::timestamptz)`
    : desde === null
      ? sql``
      : sql`where secuencia >= ${desde}::bigint`;
  const { rows } = await sql<Fila>`
    select secuencia, registrado_en, actor, accion, recurso, antes, despues, huella_anterior, huella,
           registrado_en::text as marca
      from auditoria.registro ${donde}
     order by secuencia, registrado_en
     limit ${lote}`.execute(trx);
  return rows;
}
