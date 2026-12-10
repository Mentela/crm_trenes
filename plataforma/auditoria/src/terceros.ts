// Verificación de la cadena de auditoría para terceros (técnico 9.1.4 y 9.2.5: el sistema se audita y sus registros
// quedan a disposición de la CNRT, auditables en integridad y trazabilidad; técnico 10.2: la CNRT accede en solo
// lectura y con cada consulta auditada; T1-212). Es la única vía para que un tercero acredite la integridad de la
// cadena: `historialDelModulo` no entrega huellas y `comprobarRegistro` es de uso interno (devuelve el contenido y
// dice si una huella candidata coincide).
//
// Devuelve solo el estado (Ley 25.326, art. 4 y 5): si la cadena es íntegra hasta una secuencia y, si no, la
// secuencia del primer error con un motivo genérico, sin `antes`, `despues`, actor, recurso ni huellas. No recibe
// una huella candidata ni anclajes en el pedido (no es un oráculo): compara contra los anclajes publicados que le
// pasa la composición (`anclarCabeza()`) y recorre la cadena.
import { type Kysely, sql, type Transaction } from "@crm/db";
import { ErrorDeDominio, prohibido } from "@crm/nucleo";
import { auditar } from "./auditar.ts";
import {
  type Anterior,
  CONTENIDO_ALTERADO,
  type Cursor,
  contraAnclajes,
  type Fila,
  indexarAnclajes,
  leerLote,
  loteDe,
  problemaDe,
} from "./cadena.ts";
import { GENESIS } from "./huella.ts";
import type { OpcionesDeVerificacion } from "./verificar.ts";

/**
 * Rol exigido: «CNRT (solo lectura)», `consultaAuditada: true` en `plataforma/identidad/src/permisos.ts` (técnico
 * 9.1.4 y 10.2). Hoy no hay otro rol de autoridad en el realm `crm`; sumarlo es una decisión de `plataforma/identidad`.
 */
export const ROL_DE_VERIFICACION_PARA_TERCEROS = "cnrt";

/**
 * Tope de llamadas por usuario autenticado y por ventana deslizante. Cada llamada recorre la cadena entera (toda la
 * concesión + 10 años, contrato 24.3.3) y deja un registro en ella (técnico 10.2): sin tope, un actor la haría crecer
 * y cargaría la base sin límite. Cuentan las aceptadas y las rechazadas por falta de rol; el 429 se audita a lo sumo
 * una vez por ventana, así un actor deja como mucho `llamadas + 1` registros por ventana.
 */
export const TOPE_DE_VERIFICACION_PARA_TERCEROS = { llamadas: 10, ventanaSegundos: 3600 } as const;

/**
 * Verificaciones que corren a la vez en este proceso, cada una con una conexión del pool que recibe (el de la API,
 * `crearPool`, `max: 10`). Las demás esperan en memoria, sin tomar conexión: un recorrido de toda la cadena tarda
 * minutos y, si esperaran con la conexión tomada, ninguna otra ruta de la API la conseguiría. Tiene que ser menor que
 * el `max` del pool.
 */
export const VERIFICACIONES_SIMULTANEAS_PARA_TERCEROS = 2;

/** Acciones con las que se audita cada llamada; la cuenta del tope suma `aceptada` y `rechazada`. */
export const ACCIONES_DE_VERIFICACION_PARA_TERCEROS = {
  aceptada: "verificar-cadena",
  rechazada: "verificar-cadena-rechazada",
  limitada: "verificar-cadena-limitada",
} as const;

/** Recurso de los registros de la verificación: fuera de `<modulo>.<tipo>`, ningún historial de módulo lo lee. */
export const RECURSO_DE_VERIFICACION_PARA_TERCEROS = "auditoria.cadena";

/**
 * El usuario que dejó el verificador de `plataforma/identidad` (`request.usuario`). Estructural: `@crm/auditoria` no
 * depende de `@crm/identidad`. La autoridad auditada es la de este usuario (sus roles y su empresa), nunca un dato
 * del cuerpo o de la consulta del pedido.
 */
export type UsuarioQueVerifica = { id: string; empresa: string; roles: readonly string[] };

/** Lo único que el tercero elige: hasta qué secuencia verificar (por defecto, hasta el final de la cadena). */
export type PedidoDeVerificacionParaTerceros = { hasta?: number };

/** Motivos genéricos del primer error: no repiten contenido, huellas ni otras secuencias. */
export type MotivoParaTerceros =
  | "contenido-alterado"
  | "enlace-roto"
  | "secuencia-irregular"
  | "anclaje-distinto"
  | "cadena-recortada";

export type ResultadoParaTerceros =
  | { estado: "integra"; hasta: number }
  | { estado: "rota"; hasta: number; primerError: { secuencia: number; motivo: MotivoParaTerceros } }
  /** La cadena todavía no llega a la secuencia pedida. */
  | { estado: "no-existe"; hasta: number };

const invalido = (mensaje: string, campo = "pedido") =>
  new ErrorDeDominio({
    codigo: "verificacion-invalida",
    titulo: "Pedido de verificación inválido",
    detalle: mensaje,
    errores: [{ campo, mensaje }],
  });

const demasiadas = () =>
  new ErrorDeDominio({
    codigo: "demasiadas-verificaciones",
    titulo: "Demasiadas verificaciones",
    estado: 429,
    detalle: `Hasta ${TOPE_DE_VERIFICACION_PARA_TERCEROS.llamadas} verificaciones por usuario cada ${TOPE_DE_VERIFICACION_PARA_TERCEROS.ventanaSegundos} s`,
  });

/** Solo `hasta`, entero ≥ 1: otra propiedad (una huella, una autoridad, anclajes) se rechaza, no se ignora. */
function validar(pedido: unknown): number | null {
  if (typeof pedido !== "object" || pedido === null || Array.isArray(pedido)) throw invalido("el pedido es un objeto");
  for (const clave of Object.keys(pedido)) {
    if (clave !== "hasta") throw invalido(`propiedad no declarada: ${clave}`, clave);
  }
  const { hasta } = pedido as { hasta?: unknown };
  if (hasta === undefined) return null;
  if (typeof hasta !== "number" || !Number.isSafeInteger(hasta) || hasta < 1) {
    throw invalido("hasta es un entero ≥ 1", "hasta");
  }
  return hasta;
}

function validarUsuario(usuario: UsuarioQueVerifica) {
  if (typeof usuario?.id !== "string" || usuario.id.trim() === "" || !Array.isArray(usuario.roles)) {
    throw new Error("verificarParaTerceros necesita el usuario autenticado (id y roles)");
  }
}

/**
 * Verifica la cadena para un tercero con el rol `cnrt` y devuelve solo el estado. En una sola transacción propia,
 * serializada por usuario con `pg_advisory_xact_lock`: cuenta sus llamadas de la ventana y, pasado el tope, audita el
 * 429 (una vez por ventana) y lo lanza sin leer la cadena; sin el rol, audita el rechazo y lanza 403 sin leerla; si
 * no, lee la cadena y audita la llamada con su resultado. La transacción se confirma antes de lanzar: el rechazo
 * queda en la cadena aunque el pedido que la llamó se deshaga.
 *
 * Por eso `db` es la conexión raíz (`Kysely`), nunca una transacción: con una, el rollback del pedido se llevaría el
 * registro del rechazo; se lanza un error de uso. Quien la llama no tiene que tener tomada la cabeza de la cadena
 * (una escritura auditada sin confirmar): esta función audita en otra conexión y esperaría para siempre.
 * Los anclajes de `opciones` son los publicados por `anclarCabeza()`, que pone la composición; nunca los del pedido.
 */
export async function verificarParaTerceros<E>(
  db: Kysely<E>,
  usuario: UsuarioQueVerifica,
  pedido: PedidoDeVerificacionParaTerceros,
  opciones: OpcionesDeVerificacion = {},
): Promise<ResultadoParaTerceros> {
  const hasta = validar(pedido);
  validarUsuario(usuario);
  if (db.isTransaction) {
    throw new Error("verificarParaTerceros necesita la conexión raíz, no una transacción: el rechazo se desharía");
  }
  const lote = loteDe(opciones.lote);
  const anclajes = indexarAnclajes(opciones.anclajes ?? []);
  const actor = `usuario:${usuario.id}`;
  const autoridad = { roles: [...usuario.roles], empresa: usuario.empresa };
  const registrar = (trx: Transaction<E>, accion: string, despues: Record<string, unknown>) =>
    auditar(trx, { actor, accion, recurso: RECURSO_DE_VERIFICACION_PARA_TERCEROS, antes: null, despues });

  // Primero en la cola del usuario y en un turno del proceso, sin conexión; recién después se abre la transacción. El
  // candado de la base sigue haciendo falta para pedidos del mismo usuario que llegan a otro proceso de la API.
  // READ COMMITTED: la cuenta, tomada después del candado, ve las llamadas que el anterior ya confirmó.
  const salida = await enColaDelUsuario(usuario.id, () =>
    conTurno(() =>
      db
        .transaction()
        .setIsolationLevel("read committed")
        .execute(async (trx) => {
          await sql`select pg_advisory_xact_lock(hashtextextended(${`auditoria.verificacion-para-terceros/${usuario.id}`}, 0))`.execute(
            trx,
          );
          const { llamadas, limitadas } = await contar(trx, actor);
          if (llamadas >= TOPE_DE_VERIFICACION_PARA_TERCEROS.llamadas) {
            if (limitadas === 0) {
              await registrar(trx, ACCIONES_DE_VERIFICACION_PARA_TERCEROS.limitada, {
                autoridad,
                motivo: "tope de verificaciones superado",
              });
            }
            return { tipo: "limitada" } as const;
          }
          if (!usuario.roles.includes(ROL_DE_VERIFICACION_PARA_TERCEROS)) {
            await registrar(trx, ACCIONES_DE_VERIFICACION_PARA_TERCEROS.rechazada, {
              autoridad,
              motivo: `falta el rol ${ROL_DE_VERIFICACION_PARA_TERCEROS}`,
            });
            return { tipo: "rechazada" } as const;
          }
          const resultado = await recorrer(trx, hasta, lote, anclajes);
          await registrar(trx, ACCIONES_DE_VERIFICACION_PARA_TERCEROS.aceptada, {
            autoridad,
            hasta: resultado.hasta,
            resultado,
          });
          return { tipo: "aceptada", resultado } as const;
        }),
    ),
  );

  if (salida.tipo === "limitada") throw demasiadas();
  if (salida.tipo === "rechazada") throw prohibido("La verificación de la cadena es solo para la CNRT");
  return salida.resultado;
}

/** Pedidos del mismo usuario en este proceso: cada uno espera al anterior en memoria, sin tomar una conexión. */
const colasPorUsuario = new Map<string, Promise<unknown>>();

async function enColaDelUsuario<T>(id: string, tarea: () => Promise<T>): Promise<T> {
  const anterior = colasPorUsuario.get(id) ?? Promise.resolve();
  const esta = anterior.then(tarea, tarea);
  const fin = esta.then(
    () => undefined,
    () => undefined,
  );
  colasPorUsuario.set(id, fin);
  try {
    return await esta;
  } finally {
    if (colasPorUsuario.get(id) === fin) colasPorUsuario.delete(id);
  }
}

/** Turnos del proceso: a lo sumo `VERIFICACIONES_SIMULTANEAS_PARA_TERCEROS` verificaciones con conexión a la vez. */
let enCurso = 0;
const esperando: (() => void)[] = [];

async function conTurno<T>(tarea: () => Promise<T>): Promise<T> {
  if (enCurso >= VERIFICACIONES_SIMULTANEAS_PARA_TERCEROS) {
    await new Promise<void>((listo) => esperando.push(listo));
  } else {
    enCurso++;
  }
  try {
    return await tarea();
  } finally {
    // El turno pasa directo al siguiente que espera; si no hay ninguno, se libera.
    const siguiente = esperando.shift();
    if (siguiente) siguiente();
    else enCurso--;
  }
}

/** Llamadas del actor en la ventana (aceptadas y rechazadas) y si ya se auditó un 429 en ella. Usa `registro_actor`. */
async function contar<E>(trx: Transaction<E>, actor: string) {
  const { aceptada, rechazada, limitada } = ACCIONES_DE_VERIFICACION_PARA_TERCEROS;
  const { rows } = await sql<{ llamadas: string; limitadas: string }>`
    select count(*) filter (where accion in (${aceptada}, ${rechazada})) as llamadas,
           count(*) filter (where accion = ${limitada}) as limitadas
      from auditoria.registro
     where actor = ${actor}
       and registrado_en >= clock_timestamp() - make_interval(secs => ${TOPE_DE_VERIFICACION_PARA_TERCEROS.ventanaSegundos})
       and recurso = ${RECURSO_DE_VERIFICACION_PARA_TERCEROS}`.execute(trx);
  return { llamadas: Number(rows[0]?.llamadas ?? 0), limitadas: Number(rows[0]?.limitadas ?? 0) };
}

/** Clasifica el motivo detallado de `problemaDe()` en uno genérico. */
function motivoGenerico(motivo: string): MotivoParaTerceros {
  if (motivo === CONTENIDO_ALTERADO) return "contenido-alterado";
  if (/repetido|falta el registro/.test(motivo)) return "secuencia-irregular";
  return "enlace-roto";
}

/**
 * Recorre la cadena desde el génesis hasta `hasta` o, sin `hasta`, hasta la última secuencia confirmada al empezar.
 * En READ COMMITTED: lo confirmado hasta esa secuencia ya no cambia (la base solo admite INSERT al final), y lo que
 * otros agregan mientras tanto queda después y no se mira. No lee `auditoria.cabeza` (`crm_app` no tiene SELECT
 * sobre ella): un final recortado lo delata un anclaje publicado posterior.
 */
async function recorrer<E>(
  trx: Transaction<E>,
  pedido: number | null,
  lote: number,
  anclajes: Map<number, string[]>,
): Promise<ResultadoParaTerceros> {
  const { rows } = await sql<{ ultima: string | null }>`
    select max(secuencia) as ultima from auditoria.registro`.execute(trx);
  const ultima = Number(rows[0]?.ultima ?? 0);
  const hasta = pedido ?? ultima;
  // Se recorre hasta lo que hay; si el pedido va más allá, el resultado lo dice al final.
  const limite = Math.min(hasta, ultima);
  const rota = (secuencia: number, motivo: MotivoParaTerceros): ResultadoParaTerceros => ({
    estado: "rota",
    hasta,
    primerError: { secuencia, motivo },
  });

  if (contraAnclajes(anclajes, 0, GENESIS)) return rota(0, "anclaje-distinto");
  let anterior: Anterior = { huella: GENESIS, registradoEn: null };
  let esperada = 1;
  let cursor: Cursor | null = null;
  recorrido: for (;;) {
    const filas: Fila[] = await leerLote(trx, cursor, lote);
    for (const fila of filas) {
      const secuencia = Number(fila.secuencia);
      // Tramo completo y la fila ya está fuera. Un repetido del último del tramo sí se mira (problemaDe).
      if (secuencia > limite && esperada > limite) break recorrido;
      const motivo = problemaDe(fila, esperada, anterior);
      if (motivo) return rota(Math.min(secuencia, esperada), motivoGenerico(motivo));
      if (contraAnclajes(anclajes, esperada, fila.huella)) return rota(esperada, "anclaje-distinto");
      anterior = { huella: fila.huella, registradoEn: fila.registrado_en };
      esperada++;
    }
    const ultimaFila: Fila | undefined = filas.at(-1);
    if (!ultimaFila || filas.length < lote) break;
    cursor = { secuencia: ultimaFila.secuencia, marca: ultimaFila.marca };
  }
  if (esperada <= limite) return rota(esperada, "secuencia-irregular");
  // Hasta el final de la cadena (o más allá): un anclaje publicado posterior al final dice que se recortó. Con un
  // `hasta` anterior al final, solo se responde por el tramo pedido. Sin spread: años de anclajes diarios no tienen
  // que pasar como argumentos de una llamada.
  const ultimaAnclada = [...anclajes.keys()].reduce((maxima, s) => Math.max(maxima, s), 0);
  if (hasta >= ultima && ultimaAnclada > ultima) return rota(ultima + 1, "cadena-recortada");
  if (hasta > ultima) return { estado: "no-existe", hasta };
  return { estado: "integra", hasta };
}
