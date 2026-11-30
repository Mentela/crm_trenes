// Escritura de la auditoría (técnico 9.1.4 y 9.2.5; contrato 7.2.9.1). Corre en la transacción del caso de
// uso que audita: si el cambio se revierte, el registro también, y viceversa.
import { enTransaccion, type Kysely, sql } from "@crm/db";
import { type ContenidoDeRegistro, huellaDeRegistro } from "./huella.ts";
import { acotar } from "./limites.ts";

export type EntradaDeAuditoria = {
  /** Quién hizo el cambio: `usuario:<id>`, `cnrt:<id>`, `sistema:<proceso>`. */
  actor: string;
  /** Qué hizo: `crear`, `modificar`, `cerrar`, `consulta`… */
  accion: string;
  /** Sobre qué: `<modulo>.<entidad>/<id>`, o `<modulo>.<entidad>` para una consulta de listado. */
  recurso: string;
  antes?: unknown;
  despues?: unknown;
};

export type RegistroDeAuditoria = ContenidoDeRegistro & { huella: string };

/** Acción con la que se audita cada consulta de la CNRT (técnico 10.2: acceso de solo lectura auditado). */
export const ACCION_CONSULTA = "consulta";

const aJsonb = (valor: unknown) => (valor === null ? null : JSON.stringify(valor));

function unica<T>(filas: T[]): T {
  const [fila] = filas;
  if (fila === undefined) throw new Error("auditoria.cabeza está vacía: faltan las migraciones de @crm/auditoria");
  return fila;
}

/**
 * Agrega un registro al final de la cadena. Bloquea la cabeza hasta el fin de la transacción: otra que
 * audite a la vez espera y encadena después (en READ COMMITTED) o falla con error de serialización (en
 * REPEATABLE READ o SERIALIZABLE, y entonces se reintenta el caso de uso); nunca bifurca la cadena.
 */
export async function auditar<E>(db: Kysely<E>, entrada: EntradaDeAuditoria): Promise<RegistroDeAuditoria> {
  // Antes de tomar la cabeza, que frena a todas las escrituras auditadas mientras dura la transacción: un antes o
  // despues fuera de LIMITES_DE_AUDITORIA se rechaza sin tocar la base (T0-44).
  const antes = acotar("antes", entrada.antes);
  const despues = acotar("despues", entrada.despues);
  return enTransaccion(db, async (trx) => {
    // tomar_cabeza() (SECURITY DEFINER de crm_auditoria) bloquea la cabeza: la aplicación no tiene UPDATE sobre
    // auditoria.cabeza, que un `select … for update` exigiría (ADR 0011).
    const cabeza = unica(
      (
        await sql<{ secuencia: string; huella: string }>`
          select secuencia, huella from auditoria.tomar_cabeza()`.execute(trx)
      ).rows,
    );
    // La hora la pone la base, después de tomar la cabeza: la secuencia y la hora avanzan juntas (el trigger
    // rechaza un registrado_en que retrocede o que se adelanta a la base, y recalcula la huella).
    // Milisegundos: lo que conserva un Date de JS, así la huella se recalcula igual al releer.
    const { ahora } = unica(
      (await sql<{ ahora: Date }>`select date_trunc('milliseconds', clock_timestamp()) as ahora`.execute(trx)).rows,
    );

    const contenido: ContenidoDeRegistro = {
      secuencia: Number(cabeza.secuencia) + 1,
      registradoEn: ahora,
      actor: entrada.actor,
      accion: entrada.accion,
      recurso: entrada.recurso,
      antes,
      despues,
      huellaAnterior: cabeza.huella,
    };
    const registro = { ...contenido, huella: huellaDeRegistro(contenido) };

    await sql`
      insert into auditoria.registro
        (secuencia, registrado_en, actor, accion, recurso, antes, despues, huella_anterior, huella)
      values (${registro.secuencia}, ${registro.registradoEn}, ${registro.actor}, ${registro.accion},
        ${registro.recurso}, ${aJsonb(registro.antes)}::jsonb, ${aJsonb(registro.despues)}::jsonb,
        ${registro.huellaAnterior}, ${registro.huella})`.execute(trx);
    return registro;
  });
}

/** Audita una consulta de la CNRT con sus parámetros (filtros, rango de fechas). */
export function auditarConsulta<E>(
  db: Kysely<E>,
  consulta: { actor: string; recurso: string; parametros?: Record<string, unknown> },
): Promise<RegistroDeAuditoria> {
  return auditar(db, {
    actor: consulta.actor,
    accion: ACCION_CONSULTA,
    recurso: consulta.recurso,
    antes: null,
    despues: consulta.parametros ?? {},
  });
}

/**
 * Crea por adelantado, si faltan, las particiones mensuales (meses UTC) del mes actual de la base y de los 12
 * siguientes (`auditoria.asegurar_particiones_siguientes()`, T1-94). La aplicación no elige desde cuándo ni
 * cuántas: así no puede acumular particiones vacías que no puede borrar. Idempotente; la llama un trabajo
 * programado del worker para no depender de la partición por defecto. Un mes que no se puede crear (porque ya
 * tiene filas en la partición por defecto) no frena a los siguientes: se devuelve su nombre (`registro_AAAA_MM`)
 * y la base deja un WARNING en su log.
 */
export async function asegurarParticiones<E>(db: Kysely<E>): Promise<string[]> {
  const { rows } = await sql<{ fallidas: string[] }>`
    select auditoria.asegurar_particiones_siguientes() as fallidas`.execute(db);
  return unica(rows).fallidas;
}
