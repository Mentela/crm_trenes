// Escritura de la auditoría (técnico 9.1.4 y 9.2.5; contrato 7.2.9.1). Corre en la transacción del caso de
// uso que audita: si el cambio se revierte, el registro también, y viceversa.
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { ErrorDeDominio } from "@crm/nucleo";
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

/**
 * Cuánto espera `auditar()` la cabeza de la cadena, en total (T1-640; técnico 9.2.2, funcionamiento 24 h). La cabeza es una
 * sola para todo el sistema y quien la espera retiene una conexión: sin tope, diez escrituras dejaban a la API sin ninguna
 * de las diez que tiene (`apps/api/src/arranque.ts`).
 *
 * Por qué 2 s:
 * - Es menos de la mitad de los 5 s que se espera una conexión: aunque una segunda tanda de escrituras tome las que soltó
 *   la primera, lo que esperaba desde antes consigue la suya. Con 3 s ya no.
 * - Alcanza en uso normal. Lo que retienen la cabeza las transacciones más largas, medido el 2026-12-30 con la máquina
 *   cargada: cargar el acta 35 ms; congelar el inventario inicial 69 ms con 700 bienes y 162 ms la vez más lenta;
 *   los pasos de una exportación, 131 ms; la mitad de todas, 13 ms, y el 99 %, menos de 110 ms.
 * - La excepción es importar un anexo de bienes (`modulos/bienes/src/aplicacion/anexos.ts`): audita cada fila desde la
 *   primera y retiene la cabeza unos 9 ms por fila, 6 s con 700. Con más de unas 200 filas, las demás escrituras que
 *   lleguen al empezar reciben 503 hasta que termine. No se arregla con el tope: con uno más largo la API se queda sin
 *   conexiones. Se arregla en ese módulo, auditando al final.
 */
export const ESPERA_DE_LA_CABEZA_MS = 2_000;

/**
 * 503 `auditoria-ocupada`: venció la espera de la cabeza. La transacción quedó abortada, así que no se guarda ni el cambio
 * ni su evento: nada queda sin auditar (REQ-PLA-003). Se arregla reintentando; `reintentarEnSegundos` dice cuándo, y es lo
 * que va en `Retry-After`. Quien atrapa errores de dominio para darlos por definitivos tiene que dejar pasar este.
 */
export class AuditoriaOcupada extends ErrorDeDominio {
  readonly reintentarEnSegundos: number;

  constructor(esperaMs: number, causa: unknown) {
    const reintentarEnSegundos = Math.max(1, Math.ceil(esperaMs / 1000));
    super({
      codigo: "auditoria-ocupada",
      titulo: "La auditoría está ocupada",
      estado: 503,
      detalle:
        `Otras escrituras tuvieron tomada la auditoría más de ${esperaMs} ms y esta operación no se guardó. ` +
        `Volvé a intentarlo en ${reintentarEnSegundos} s.`,
    });
    this.reintentarEnSegundos = reintentarEnSegundos;
    this.cause = causa;
  }
}

const aJsonb = (valor: unknown) => (valor === null ? null : JSON.stringify(valor));

function unica<T>(filas: T[]): T {
  const [fila] = filas;
  if (fila === undefined) throw new Error("auditoria.cabeza está vacía: faltan las migraciones de @crm/auditoria");
  return fila;
}

/**
 * Si el error es el `statement_timeout` de la toma de la cabeza. 57014 (`query_canceled`) lo da también una cancelación
 * pedida por otro (`pg_cancel_backend`), y PostgreSQL solo los distingue en el mensaje, que puede venir traducido: por eso
 * se mira además si pasó el tiempo. El reloj de acá empieza antes que el de la base; el margen es por si difieren.
 */
function vencioLaEspera(error: unknown, pasaronMs: number, esperaMs: number): boolean {
  if (typeof error !== "object" || error === null || (error as { code?: unknown }).code !== "57014") return false;
  return pasaronMs >= esperaMs - 5 && !/user request/i.test(String((error as { message?: unknown }).message));
}

type Cabeza = { secuencia: string; huella: string; ahora: Date };

/**
 * Toma la cabeza y la hora, esperando a lo sumo `ESPERA_DE_LA_CABEZA_MS` o el `statement_timeout` de quien llama, si es más
 * corto. Con `lock_timeout` no alcanza: PostgreSQL lo cuenta por candado, y en una fila de transacciones la espera se
 * alarga con cada una (ADR 0025). El valor de quien llama vuelve en la misma sentencia que toma la cabeza, para no sumar
 * una ida y vuelta mientras las demás esperan; si falla, lo repone la base al revertir.
 */
async function tomarCabeza<E>(trx: Transaction<E>): Promise<Cabeza> {
  const { previo, espera } = unica(
    (
      await sql<{ previo: string; espera: number }>`
        with de_quien_llama as materialized (
          select current_setting('statement_timeout') as previo,
                 (extract(epoch from current_setting('statement_timeout')::interval) * 1000)::int8 as ms
        ), tope as materialized (
          select previo, case when ms between 1 and ${ESPERA_DE_LA_CABEZA_MS}::int8 then ms
                              else ${ESPERA_DE_LA_CABEZA_MS}::int8 end as espera
            from de_quien_llama
        )
        select previo, espera::float8 as espera, set_config('statement_timeout', espera::text, true) from tope`.execute(
        trx,
      )
    ).rows,
  );
  const desde = performance.now();
  try {
    // tomar_cabeza() (SECURITY DEFINER de crm_auditoria) bloquea la cabeza: la aplicación no tiene UPDATE sobre
    // auditoria.cabeza, que un `select … for update` exigiría (ADR 0011).
    // La hora la pone la base, con la cabeza ya tomada (la función corre entera antes de armar la fila): la secuencia y la
    // hora avanzan juntas (el trigger rechaza un registrado_en que retrocede o que se adelanta a la base, y recalcula la
    // huella). Milisegundos: lo que conserva un Date de JS, así la huella se recalcula igual al releer.
    const { rows } = await sql<Cabeza>`
      select c.secuencia, c.huella, date_trunc('milliseconds', clock_timestamp()) as ahora,
             set_config('statement_timeout', ${previo}, true)
        from auditoria.tomar_cabeza() c`.execute(trx);
    return unica(rows);
  } catch (error) {
    if (!vencioLaEspera(error, performance.now() - desde, espera)) throw error;
    throw new AuditoriaOcupada(espera, error);
  }
}

/**
 * Agrega un registro al final de la cadena. Bloquea la cabeza hasta el fin de la transacción: otra que
 * audite a la vez espera y encadena después (en READ COMMITTED) o falla con error de serialización (en
 * REPEATABLE READ o SERIALIZABLE, y entonces se reintenta el caso de uso); nunca bifurca la cadena.
 *
 * La espera tiene un tope (`ESPERA_DE_LA_CABEZA_MS`): vencido, `AuditoriaOcupada` y se revierte la transacción entera. Lo
 * más tarde posible en el caso de uso: todo lo que se haga después lo esperan las demás escrituras del sistema.
 */
export async function auditar<E>(db: Kysely<E>, entrada: EntradaDeAuditoria): Promise<RegistroDeAuditoria> {
  // Antes de tomar la cabeza, que frena a todas las escrituras auditadas mientras dura la transacción: un antes o
  // despues fuera de LIMITES_DE_AUDITORIA se rechaza sin tocar la base (T0-44).
  const antes = acotar("antes", entrada.antes);
  const despues = acotar("despues", entrada.despues);
  return enTransaccion(db, async (trx) => {
    const cabeza = await tomarCabeza(trx);
    const contenido: ContenidoDeRegistro = {
      secuencia: Number(cabeza.secuencia) + 1,
      registradoEn: cabeza.ahora,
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
