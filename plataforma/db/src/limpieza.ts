// Limpieza de las bases de prueba que dejó una corrida cortada (T1-336, REQ-PLA-002). `cerrar()` borra cada base de
// prueba y `plantilla.test.ts` borra sus plantillas propias en `afterAll`; si la corrida se corta (Ctrl+C, un worker
// que muere, un agente que se interrumpe), nada las borra. En el PostgreSQL de desarrollo compartido llegaron a ser
// 827: ocupan disco, alargan `pg_database` y hacen más lenta la creación desde la plantilla.
//
// Formato: `<prefijo><segundos-unix>_<hex>`, por ejemplo `crm_prueba_1797508800_0123456789abcdef`. La hora nace con
// la base (está en el nombre), así no hay ventana entre `create database` y la marca.
//
// Regla: se borra una base `crm_prueba_…` o `crm_plantilla_test_…` solo si su nombre tiene hora, esa hora es de hace
// más de ANTIGUEDAD_PARA_LIMPIAR y no tiene ninguna conexión en `pg_stat_activity`. Nunca `with (force)` (T0-02:
// mataba conexiones de un pool que todavía cerraba): con alguien conectado, el DROP falla y se avisa. Una base sin
// hora en el nombre no se borra: puede ser de una rama de antes de T1-336 corriendo en el mismo servidor, y una
// plantilla propia o un pool ocioso no tienen conexiones entre usos.
//
// Borrado a mano de las que quedaron sin hora, solo cuando ninguna corrida de una rama vieja esté usando el servidor
// (misma condición de conexiones; `\gexec` ejecuta cada sentencia generada):
//
//   select format('alter database %I is_template false', datname), format('drop database %I', datname)
//     from pg_database d
//    where datname ~ '^crm_(prueba|plantilla_test)_[0-9a-f_]+$'
//      and not exists (select 1 from pg_stat_activity a where a.datid = d.oid) \gexec
import { randomBytes } from "node:crypto";
import pg from "pg";

export const PREFIJOS_DE_PRUEBA = ["crm_prueba_", "crm_plantilla_test_"] as const;

/**
 * Antigüedad mínima para borrar una base de prueba huérfana: 2 h. Una corrida completa de `pnpm verificar` tarda
 * minutos y cada base vive lo que dura su archivo de test; 2 h deja margen de sobra para una corrida lenta o pausada
 * en un depurador, y las huérfanas igual se van en la corrida siguiente.
 */
export const ANTIGUEDAD_PARA_LIMPIAR = 2 * 60 * 60 * 1000;

/** El prefijo, la hora en segundos unix (10 dígitos) y algo de azar en hex (y, en una provisoria, su sufijo). */
const CON_HORA = /^(?:crm_prueba_|crm_plantilla_test_)(\d{10})_[0-9a-f_]+$/;

/** `<prefijo><segundos-unix>_<hex>`: solo minúsculas, dígitos y guiones bajos, se interpola como identificador. */
export function nombreDePrueba(prefijo: string, bytes: number, ahora: number = Date.now()): string {
  return `${prefijo}${Math.floor(ahora / 1000)}_${randomBytes(bytes).toString("hex")}`;
}

export type OpcionesDeLimpieza = {
  /** Hora de referencia en milisegundos; por defecto, la actual. */
  ahora?: number;
  /** Dónde se avisa un error al borrar una base; por defecto, `console.warn`. */
  avisar?: (mensaje: string) => void;
  /** Solo para tests: corre entre el listado y el borrado de cada base, para simular a otra corrida que la borra. */
  antesDeBorrar?: (datname: string) => Promise<void>;
};

/** SQLSTATE de PostgreSQL para una base que no existe (`invalid_catalog_name`). */
const BASE_INEXISTENTE = "3D000";

/** Descarta un error que ya se trata por otro lado (la consulta en curso se rechaza igual) o que no cambia nada. */
function ignorar(): void {}

/**
 * Desmarca una plantilla propia en una conexión aparte. Si entre el listado y este paso otra corrida empezó a borrarla,
 * la base quedó inválida y PostgreSQL contesta `cannot alter invalid database` con un FATAL (55000) que cierra la
 * conexión: en la conexión del listado cortaría la limpieza de todas las demás. Ese caso no es un error: la base ya
 * no es plantilla (la otra corrida la desmarcó antes de su DROP) y el DROP de esta llamada espera al de ella. Tampoco
 * lo es `tuple concurrently updated`: dos limpiezas la desmarcaron a la vez.
 */
async function desmarcarPlantilla(urlBase: string, datname: string): Promise<void> {
  const cliente = new pg.Client({ connectionString: urlBase });
  // El FATAL llega también como evento `error` del cliente; sin este manejador sería una excepción no capturada.
  cliente.on("error", ignorar);
  await cliente.connect();
  try {
    await cliente.query(`alter database "${datname}" is_template false`);
  } catch (error) {
    const { code, severity, message } = error as { code?: unknown; severity?: unknown; message?: unknown };
    if (code === "55000" && severity === "FATAL") return;
    // Otra limpieza la desmarcó a la vez: este `alter` esperó al suyo y falla con XX000. Ya no es plantilla.
    if (code === "XX000" && message === "tuple concurrently updated") return;
    throw error;
  } finally {
    await cliente.end().catch(ignorar);
  }
}

/**
 * Borra las bases de prueba con hora de hace más de ANTIGUEDAD_PARA_LIMPIAR y sin conexiones. Una plantilla propia se
 * desmarca antes (`is_template false`). Un error con una base se avisa y sigue con las demás: otra corrida puede
 * estar borrándola a la vez. Una base que desapareció entre el listado y el borrado (3D000: la borró su dueño u otra
 * corrida) no se cuenta ni se avisa. Devuelve solo las que borró esta llamada: por eso el DROP va sin `if exists`,
 * que haría pasar por borrada una base que ya no estaba.
 */
export async function limpiarBasesHuerfanas(urlBase: string, opciones: OpcionesDeLimpieza = {}): Promise<string[]> {
  const ahora = opciones.ahora ?? Date.now();
  const avisar = opciones.avisar ?? console.warn;
  const admin = new pg.Client({ connectionString: urlBase });
  // Un corte de la conexión ya rechaza la consulta en curso; sin este manejador, además, sería una excepción no
  // capturada que corta la corrida.
  admin.on("error", ignorar);
  await admin.connect();
  try {
    // `datconnlimit = -2`: la base quedó inválida porque otra corrida la está borrando (o un DROP se cortó). No se
    // puede desmarcar (`cannot alter invalid database`), pero sí borrar: va directo al DROP.
    const { rows } = await admin.query<{ datname: string; datistemplate: boolean; invalida: boolean }>(
      `select datname, datistemplate, datconnlimit = -2 as invalida from pg_database d
        where (${PREFIJOS_DE_PRUEBA.map((_, i) => `starts_with(datname, $${i + 1})`).join(" or ")})
          and not exists (select 1 from pg_stat_activity a where a.datid = d.oid)`,
      [...PREFIJOS_DE_PRUEBA],
    );
    const borradas: string[] = [];
    for (const { datname, datistemplate, invalida } of rows) {
      const hora = CON_HORA.exec(datname)?.[1];
      if (hora === undefined || ahora - Number(hora) * 1000 <= ANTIGUEDAD_PARA_LIMPIAR) continue;
      try {
        await opciones.antesDeBorrar?.(datname);
        if (datistemplate && !invalida) await desmarcarPlantilla(urlBase, datname);
        await admin.query(`drop database "${datname}"`);
        borradas.push(datname);
      } catch (error) {
        if ((error as { code?: unknown }).code === BASE_INEXISTENTE) continue;
        avisar(`No se pudo borrar la base de prueba huérfana ${datname}: ${(error as Error).message}`);
      }
    }
    return borradas;
  } finally {
    await admin.end();
  }
}
