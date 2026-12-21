// Tope de frecuencia de la verificación del inventario inicial por usuario e inventario (T1-294; REQ-BIE-006 y
// REQ-BIE-007; contrato 5.4.2, 9.6.7 y 34.3; ADR 0017, A + D).
//
// Cada verificación lee del almacén el PDF del acta y las constancias de envío, recorre la cadena de la auditoría y
// deja un registro `verificar`, que toma la cabeza global de la cadena y frena mientras tanto a toda escritura
// auditada (también la carga del acta y la comunicación de la huella). La ruta pide solo el permiso de leer: sin tope,
// cualquiera que pueda leer el inventario la repetiría sin cota y la cadena crecería con cada pedido.
//
// La cuenta va en una tabla propia (`bienes.verificacion_del_inventario_intento`, migración 0016) con la hora del
// reloj inyectado, no en la auditoría: el historial no filtra por actor ni por fecha, y `registrado_en` sale del reloj
// de la base. Se cuenta en una transacción corta con un candado propio por usuario e inventario (distinto del del
// acta), así una ráfaga del mismo usuario no lee la misma cuenta y pasa junta, y la verificación no espera a la carga
// del acta para contar. Como el intento de `plataforma/auditoria/src/terceros.ts`, se anota antes de leer el almacén y
// la cadena: cuenta aunque después falle.
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio } from "@crm/nucleo";
import type { TablasDeBienes } from "../db/esquema.ts";
import { recursoDeInventario } from "./actaDelInventario.ts";
import { actorDe, ahoraDe, type DependenciasDeBienes } from "./bienes.ts";
import type { Trx } from "./comun.ts";

/**
 * Verificaciones por usuario e inventario en una ventana deslizante. Quien sigue la carga del acta y las
 * comunicaciones de la huella verifica unas pocas veces por hora (antes y después de cada paso); 20 deja margen de
 * sobra y acota lo que un solo usuario agrega a la cadena por inventario: a lo sumo 20 registros `verificar` y un
 * rechazo por hora. El tope acota cuántas veces por hora un usuario toma la cabeza de la cadena; lo que tarda cada
 * verificación no frena la carga del acta porque lee sin el candado del acta (`verificarInventarioInicial`).
 */
export const TOPE_DE_VERIFICACION_DEL_INVENTARIO = { llamadas: 20, ventanaSegundos: 3600 } as const;

/** La acción con que se audita el 429, a lo sumo una vez por ventana, usuario e inventario. */
export const ACCION_DE_VERIFICACION_LIMITADA = "verificar-limitada";

const demasiadas = () =>
  new ErrorDeDominio({
    codigo: "demasiadas-verificaciones",
    titulo: "Demasiadas verificaciones del inventario",
    estado: 429,
    detalle:
      `Hasta ${TOPE_DE_VERIFICACION_DEL_INVENTARIO.llamadas} verificaciones del mismo inventario por usuario cada ` +
      `${TOPE_DE_VERIFICACION_DEL_INVENTARIO.ventanaSegundos} s`,
  });

/** El candado del tope: por usuario e inventario, con una clave distinta de la de `candadoDelActa`. */
const candadoDelTope = (trx: Trx, actor: string, inventarioId: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`bienes.tope-de-verificacion/${actor}/${inventarioId}`}, 0))`.execute(
    trx,
  );

/**
 * Cuenta la verificación de `inventarioId` por `usuario`, que ya pasó `exigir` sobre ese inventario (así un id ajeno o
 * inexistente da 404 sin contar). En una transacción propia y corta, con el candado del tope:
 * 1. purga las filas de ese usuario e inventario que salieron de la ventana (por cada par quedan a lo sumo `llamadas`
 *    intentos y una marca de rechazo: la tabla no crece sin cota);
 * 2. si ya hay `llamadas` intentos en la ventana, no anota nada más que, si en la ventana no la hay, la marca de
 *    rechazo y su registro en la auditoría (una vez por ventana), y lanza 429 después de confirmar;
 * 3. si no, anota el intento.
 * Necesita la conexión raíz: el rechazo auditado se confirma antes de lanzar.
 */
export async function contarVerificacion(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  inventarioId: string,
): Promise<void> {
  if (deps.db.isTransaction) {
    throw new Error("contarVerificacion necesita la conexión raíz, no una transacción: el rechazo se desharía");
  }
  const actor = actorDe(usuario);
  const ahora = ahoraDe(deps);
  const { llamadas, ventanaSegundos } = TOPE_DE_VERIFICACION_DEL_INVENTARIO;
  const desde = new Date(ahora.getTime() - ventanaSegundos * 1000);
  const limitada = await deps.db.transaction().execute(async (trx) => {
    await candadoDelTope(trx, actor, inventarioId);
    await sql`
      delete from bienes.verificacion_del_inventario_intento
       where usuario = ${actor} and inventario_id = ${inventarioId} and en <= ${desde}`.execute(trx);
    const { rows } = await sql<{ intentos: number; rechazos: number }>`
      select count(*) filter (where tipo = 'intento')::int as intentos,
             count(*) filter (where tipo = 'rechazo')::int as rechazos
        from bienes.verificacion_del_inventario_intento
       where usuario = ${actor} and inventario_id = ${inventarioId} and en > ${desde}`.execute(trx);
    const { intentos = 0, rechazos = 0 } = rows[0] ?? {};
    if (intentos >= llamadas) {
      if (rechazos === 0) {
        await anotar(trx, actor, inventarioId, "rechazo", ahora);
        await auditar<TablasDeBienes>(trx, {
          actor,
          accion: ACCION_DE_VERIFICACION_LIMITADA,
          recurso: recursoDeInventario(inventarioId),
          despues: { llamadas, ventanaSegundos },
        });
      }
      return true;
    }
    await anotar(trx, actor, inventarioId, "intento", ahora);
    return false;
  });
  if (limitada) throw demasiadas();
}

const anotar = (trx: Trx, actor: string, inventarioId: string, tipo: "intento" | "rechazo", en: Date) =>
  sql`
    insert into bienes.verificacion_del_inventario_intento (usuario, inventario_id, tipo, en)
    values (${actor}, ${inventarioId}, ${tipo}, ${en})`.execute(trx);
