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
import { anclajesAlDia, type LecturaDeAnclajes, type MotivoSinContraste } from "./anclajes.ts";
import { auditar } from "./auditar.ts";
import {
  type Anclaje,
  type Anterior,
  type CodigoDeProblema,
  type Cursor,
  contraAnclajes,
  type Fila,
  indexarAnclajes,
  leerLote,
  loteDe,
  problemaConCodigoDe,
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
 * concesión + 10 años, contrato 24.3.3) y deja registros en ella (técnico 10.2): sin tope, un actor la haría crecer
 * y cargaría la base sin límite. Cada pedido cuenta una sola vez: por su intento (`iniciada`, registrado antes de
 * leer la cadena, así cuenta aunque el recorrido se corte, falle o el proceso caiga; T1-269) o por su rechazo por
 * falta de rol. También cuentan los `verificar-cadena` sin referencia a un intento (los anteriores a T1-269, para que
 * la ventana en curso al desplegar no se reinicie); los resultados (`aceptada` con intento y `cortada`) no suman. El
 * 429 se audita a lo sumo una vez por ventana, así un actor deja como mucho `2 × llamadas + 1` registros por ventana
 * (intento y resultado por pedido).
 */
export const TOPE_DE_VERIFICACION_PARA_TERCEROS = { llamadas: 10, ventanaSegundos: 3600 } as const;

/**
 * Verificaciones que corren a la vez en este proceso, cada una con una conexión del pool que recibe (el de la API,
 * `crearPool`, `max: 10`). Las demás esperan en memoria, sin tomar conexión: un recorrido de toda la cadena tarda
 * minutos y, si esperaran con la conexión tomada, ninguna otra ruta de la API la conseguiría. Tiene que ser menor que
 * el `max` del pool.
 */
export const VERIFICACIONES_SIMULTANEAS_PARA_TERCEROS = 2;

/**
 * Acciones con las que se audita cada llamada. La cuenta del tope suma `iniciada` (el intento, antes de leer la
 * cadena), `rechazada` y los `aceptada` sin referencia a un intento (anteriores a T1-269). No suman los resultados de
 * un intento, `aceptada` con `intento` y `cortada`, ni `limitada`: cada pedido cuenta una sola vez.
 */
export const ACCIONES_DE_VERIFICACION_PARA_TERCEROS = {
  iniciada: "verificar-cadena-iniciada",
  aceptada: "verificar-cadena",
  cortada: "verificar-cadena-cortada",
  /**
   * Resultado de un intento cuya cadena verificó pero sin anclajes al día con que afirmar «íntegra» (ADR 0021, puntos
   * 3 y 5): `{ autoridad, motivo, intento }`, sin el resultado del recorrido. Es un resultado: no suma para el tope.
   */
  sinContraste: "verificar-cadena-sin-contraste",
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

/**
 * Las opciones que pone la composición, nunca el pedido: las de `verificarCadena` (anclajes publicados y lote) más el
 * plazo del recorrido (T1-269). `plazo` es un `AbortSignal`: abortado, el recorrido deja de leer antes del próximo
 * lote y la llamada da 503 (`verificacion-cortada`). No corta una sentencia en curso: un lote lo acota el
 * `statement_timeout` de la composición. Sin plazo, el recorrido sigue hasta el final.
 */
export type OpcionesDeVerificacionParaTerceros = Omit<OpcionesDeVerificacion, "anclajes"> & {
  plazo?: AbortSignal;
  /**
   * El **proveedor perezoso** de los anclajes publicados (ADR 0021, punto 6; `proveedorDeAnclajes` sobre
   * `leerAnclajes`). **Obligatorio** (ADR 0021, punto 3; T1-308): sin él no hay con qué mirar si los anclajes están al
   * día, y una composición equivocada (una lista fija, una vacía o ninguna) le diría «íntegra» a la CNRT sin
   * contrastar. No hay otra forma pública: si no es una función, `verificarParaTerceros` lanza un error de programación
   * antes de tocar la base. Se llama solo con el rol y el cuerpo válido, antes de la cola, del turno y de la
   * transacción del tope, y con su lectura la cadena solo sale «íntegra» si los anclajes están al día
   * (`anclajesAlDia`, después del recorrido).
   */
  anclajes: () => Promise<LecturaDeAnclajes>;
  /** La hora con la que se mira la antigüedad de los anclajes, después del recorrido (por omisión, la del sistema). */
  ahora?: () => Date;
};

/**
 * Las opciones de `verificarParaTercerosConListaFija`, la entrada interna de los tests del paquete: una lista fija
 * (o nada) contrasta contra ella sin mirar la antigüedad ni si está vacía. No sale de `index.ts`.
 */
export type OpcionesConListaFija = Omit<OpcionesDeVerificacionParaTerceros, "anclajes"> & {
  anclajes?: readonly Anclaje[];
};

/** De dónde salen los anclajes: el proveedor (la ruta para terceros) o una lista fija (solo los tests). */
type ControlDeAnclajes =
  | { tipo: "proveedor"; leer: () => Promise<LecturaDeAnclajes> }
  | { tipo: "lista"; anclajes: readonly Anclaje[] };

/** Lo único que el tercero elige: hasta qué secuencia verificar (por defecto, hasta el final de la cadena). */
export type PedidoDeVerificacionParaTerceros = { hasta?: number };

/** Motivos genéricos del primer error: no repiten contenido, huellas ni otras secuencias. */
export type MotivoParaTerceros =
  | "contenido-alterado"
  | "enlace-roto"
  | "secuencia-irregular"
  | "anclaje-distinto"
  | "cadena-recortada";

/**
 * La secuencia del último anclaje publicado contra el que se contrastó la cadena dentro de `hasta` (T1-291), para que
 * la CNRT la coteje con su copia de los anclajes (ADR 0021, «Límites»): ve que la verificación usó un anclaje que ella
 * conoce. Cuenta solo un anclaje efectivamente comparado con `contraAnclajes` durante el recorrido, también el que dio
 * `anclaje-distinto`; uno posterior a `hasta`, o a un error anterior, no. `null` si no se contrastó ninguno. Solo la
 * secuencia, nunca la huella del anclaje ni la de un registro (técnico 10.2: solo el estado).
 */
export type UltimoAnclajeContrastado = number | null;

export type ResultadoParaTerceros =
  | { estado: "integra"; hasta: number; ultimoAnclajeContrastado: UltimoAnclajeContrastado }
  | {
      estado: "rota";
      hasta: number;
      primerError: { secuencia: number; motivo: MotivoParaTerceros };
      ultimoAnclajeContrastado: UltimoAnclajeContrastado;
    }
  /** La cadena todavía no llega a la secuencia pedida. */
  | { estado: "no-existe"; hasta: number };

const invalido = (mensaje: string, campo = "pedido") =>
  new ErrorDeDominio({
    codigo: "verificacion-invalida",
    titulo: "Pedido de verificación inválido",
    detalle: mensaje,
    errores: [{ campo, mensaje }],
  });

const cortadaPorTiempo = () =>
  new ErrorDeDominio({
    codigo: "verificacion-cortada",
    titulo: "Verificación cortada",
    estado: 503,
    detalle: "La verificación de la cadena superó su plazo; se puede volver a pedir",
  });

/**
 * El plazo venció entre dos lotes. Interno del paquete, no se exporta: `verificarParaTerceros` lo reconoce por su
 * clase, nunca por un mensaje ni por un SQLSTATE (T1-269).
 */
class PlazoVencido extends Error {
  constructor() {
    super("plazo de la verificación vencido");
    this.name = "PlazoVencido";
  }
}

/**
 * 503 de anclajes no disponibles (ADR 0021, puntos 3 y 5): mismo código y cuerpo antes del recorrido (el almacén
 * falla o hay una manipulación) y después (lista vacía o vieja con la cadena que verifica). La causa va al log, no
 * al cliente: queda en `cause`.
 */
const anclajesNoDisponibles = (causa: unknown) => {
  const error = new ErrorDeDominio({
    codigo: "anclajes-no-disponibles",
    titulo: "Anclajes no disponibles",
    estado: 503,
    detalle: "No se pueden contrastar los anclajes publicados de la cadena; se puede volver a pedir más tarde",
  });
  Object.defineProperty(error, "cause", { value: causa, enumerable: false });
  return error;
};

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
 * Verifica la cadena para un tercero con el rol `cnrt` y devuelve solo el estado. Con el rol, primero valida el
 * cuerpo, sin ir a la base: inválido, 422 sin auditar ni contar para el tope. Sin el rol, el cuerpo no se valida (ni
 * da 422): sigue como uno válido.
 *
 * Después, en la cola del usuario y en un turno del proceso, corren de a una hasta tres transacciones (T1-269):
 *
 * 1. **El intento**, corta, serializada por usuario con `pg_advisory_xact_lock` (el candado del tope): cuenta sus
 *    llamadas de la ventana y, pasado el tope, audita el 429 (una vez por ventana) y lo lanza sin leer la cadena; sin
 *    el rol, audita el rechazo y lanza 403 sin leerla; si no, registra el intento (`iniciada`, `{ autoridad }`) y
 *    confirma antes de leer la cadena: desde ahí el pedido cuenta para el tope pase lo que pase.
 * 2. **El recorrido**, que no toma el candado del tope sino otro por usuario (el del recorrido: un recorrido por
 *    usuario a la vez entre procesos), lee la cadena y registra el resultado (`aceptada`, con la referencia al
 *    intento) en la misma transacción.
 * 3. **El corte**: si el `plazo` de `opciones` (un `AbortSignal` que pone la composición) venció antes de un lote, el
 *    recorrido se revierte y se registra `cortada` (`{ autoridad, motivo, intento }`, sin datos de la cadena) en una
 *    transacción corta, sin candado y sin volver a contar; después se lanza 503 (`verificacion-cortada`). Si
 *    registrar el corte o el resultado falla, se lanza ese fallo; otros errores de la base durante el recorrido
 *    (también un `statement_timeout`, 57014) se propagan sin registrar el corte. En todos los casos el intento cuenta.
 *
 * Las transacciones son propias y se confirman antes de lanzar: el rechazo queda en la cadena aunque el pedido que la
 * llamó se deshaga. Por eso `db` es la conexión raíz (`Kysely`), nunca una transacción: con una, el rollback del
 * pedido se llevaría el registro del rechazo; se lanza un error de uso. Quien la llama no tiene que tener tomada la
 * cabeza de la cadena (una escritura auditada sin confirmar): esta función audita en otra conexión, se esperaría a sí
 * misma y terminaría en 503 `auditoria-ocupada` al vencer el tope de `auditar()`. Los anclajes y el plazo de `opciones` los pone la composición (`anclarCabeza()`); nunca el pedido.
 *
 * Anclajes (ADR 0021, puntos 3, 5 y 6): el proveedor perezoso de `opciones.anclajes` es obligatorio (T1-308); se llama con el rol y el
 * cuerpo válido, antes de la cola y del turno; si falla, 503 `anclajes-no-disponibles` sin registro ni cuenta. Después
 * del recorrido, si no dio `rota` y los anclajes no están al día (`anclajesAlDia`), se registra
 * `verificar-cadena-sin-contraste` en la transacción del recorrido y se lanza el mismo 503.
 */
export async function verificarParaTerceros<E>(
  db: Kysely<E>,
  usuario: UsuarioQueVerifica,
  pedido: PedidoDeVerificacionParaTerceros,
  opciones: OpcionesDeVerificacionParaTerceros,
): Promise<ResultadoParaTerceros> {
  // ADR 0021, punto 3 (T1-308): sin el proveedor no se verifica para terceros. Es un error de la composición (un 500),
  // no una respuesta al pedido: se lanza antes de cualquier sentencia, sin registro y sin contar para el tope.
  const leer = (opciones as Partial<OpcionesDeVerificacionParaTerceros> | undefined)?.anclajes;
  if (typeof leer !== "function") {
    throw new Error(
      "verificarParaTerceros necesita el proveedor de anclajes (proveedorDeAnclajes) en opciones.anclajes: ADR 0021, punto 3",
    );
  }
  return verificar(db, usuario, pedido, opciones, { tipo: "proveedor", leer });
}

/**
 * Entrada **interna** de los tests del paquete (T1-308): la misma verificación, contrastando contra una lista fija (o
 * ninguna) sin mirar la antigüedad ni si la lista está vacía. No sale de `index.ts`: la ruta para terceros solo tiene
 * `verificarParaTerceros`, con el proveedor obligatorio (ADR 0021, punto 3).
 */
export function verificarParaTercerosConListaFija<E>(
  db: Kysely<E>,
  usuario: UsuarioQueVerifica,
  pedido: PedidoDeVerificacionParaTerceros,
  opciones: OpcionesConListaFija = {},
): Promise<ResultadoParaTerceros> {
  return verificar(db, usuario, pedido, opciones, { tipo: "lista", anclajes: opciones.anclajes ?? [] });
}

async function verificar<E>(
  db: Kysely<E>,
  usuario: UsuarioQueVerifica,
  pedido: PedidoDeVerificacionParaTerceros,
  opciones: Omit<OpcionesDeVerificacionParaTerceros, "anclajes">,
  control: ControlDeAnclajes,
): Promise<ResultadoParaTerceros> {
  validarUsuario(usuario);
  // El cuerpo se valida solo con el rol, y antes de tocar la base (T1-256): con el rol, un cuerpo inválido da 422 sin
  // ninguna sentencia, sin auditar y sin contar para el tope. Sin el rol no se mira el cuerpo: el pedido sigue a la
  // cola, al turno y a la transacción con el candado, y da 429 o el 403 auditado que cuenta para el tope.
  const conRol = usuario.roles.includes(ROL_DE_VERIFICACION_PARA_TERCEROS);
  const hasta = conRol ? validar(pedido) : null;
  if (db.isTransaction) {
    throw new Error("verificarParaTerceros necesita la conexión raíz, no una transacción: el rechazo se desharía");
  }
  const lote = loteDe(opciones.lote);
  const plazo = opciones.plazo;
  const ahora = opciones.ahora ?? (() => new Date());
  // ADR 0021, punto 6: el proveedor se llama solo con el rol y el cuerpo válido, antes de la cola, del turno y de la
  // transacción del tope (nunca con una conexión ni el candado tomados). Si falla, 503 sin registro y sin contar.
  let lectura: LecturaDeAnclajes | null = null;
  let anclajes: Map<number, string[]>;
  if (control.tipo === "proveedor") {
    if (conRol) {
      try {
        lectura = await control.leer();
        anclajes = indexarAnclajes(lectura.anclajes);
      } catch (error) {
        throw anclajesNoDisponibles(error);
      }
    } else {
      anclajes = new Map();
    }
  } else {
    anclajes = indexarAnclajes(control.anclajes);
  }
  const actor = `usuario:${usuario.id}`;
  const autoridad = { roles: [...usuario.roles], empresa: usuario.empresa };
  const registrar = (trx: Transaction<E>, accion: string, despues: Record<string, unknown>) =>
    auditar(trx, { actor, accion, recurso: RECURSO_DE_VERIFICACION_PARA_TERCEROS, antes: null, despues });
  // READ COMMITTED en todas: la cuenta, tomada después del candado, ve las llamadas que el anterior ya confirmó.
  const transaccion = () => db.transaction().setIsolationLevel("read committed");

  // Primero en la cola del usuario y en un turno del proceso, sin conexión; recién después se abren las
  // transacciones, todas en este mismo turno y de a una, así `VERIFICACIONES_SIMULTANEAS_PARA_TERCEROS` sigue
  // acotando las conexiones. Los candados de la base hacen falta para pedidos del mismo usuario en otro proceso.
  const salida = await enColaDelUsuario(usuario.id, () =>
    conTurno(async () => {
      // 1. El intento, con el candado del tope. Se confirma antes de leer la cadena, y eso suelta el candado.
      const inicio = await transaccion().execute(async (trx) => {
        await candado(trx, `auditoria.verificacion-para-terceros/${usuario.id}`);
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
        if (!conRol) {
          await registrar(trx, ACCIONES_DE_VERIFICACION_PARA_TERCEROS.rechazada, {
            autoridad,
            motivo: `falta el rol ${ROL_DE_VERIFICACION_PARA_TERCEROS}`,
          });
          return { tipo: "rechazada" } as const;
        }
        // La última secuencia confirmada al empezar, antes del intento: se verifica la cadena tal como estaba al
        // llegar el pedido, sin el registro que deja él mismo.
        const ultima = await ultimaSecuencia(trx);
        // Sin datos de la cadena ni el `hasta` pedido: el intento solo dice quién pidió.
        const { secuencia } = await registrar(trx, ACCIONES_DE_VERIFICACION_PARA_TERCEROS.iniciada, { autoridad });
        return { tipo: "iniciada", intento: secuencia, ultima } as const;
      });
      if (inicio.tipo !== "iniciada") return inicio;

      // 2. El recorrido y su resultado, con el candado del recorrido (no el del tope: el pedido ya contó).
      try {
        return await transaccion().execute(async (trx) => {
          await candado(trx, `auditoria.recorrido-para-terceros/${usuario.id}`);
          const resultado = await recorrer(trx, hasta, inicio.ultima, lote, anclajes, plazo);
          // ADR 0021, punto 3: después del recorrido, y solo si no dio `rota` (una cadena rota nunca se esconde detrás
          // de un 503 de anclajes), sin anclajes al día no se afirma `integra` ni `no-existe`: 503, con el resultado
          // sin contraste registrado en esta misma transacción (punto 5).
          const motivo = lectura && resultado.estado !== "rota" ? anclajesAlDia(lectura, ahora()) : null;
          if (motivo) {
            await registrar(trx, ACCIONES_DE_VERIFICACION_PARA_TERCEROS.sinContraste, {
              autoridad,
              motivo,
              intento: inicio.intento,
            });
            return { tipo: "sin-contraste", motivo } as const;
          }
          await registrar(trx, ACCIONES_DE_VERIFICACION_PARA_TERCEROS.aceptada, {
            autoridad,
            hasta: resultado.hasta,
            resultado: comoSeAudita(resultado),
            intento: inicio.intento,
          });
          return { tipo: "aceptada", resultado } as const;
        });
      } catch (error) {
        if (!(error instanceof PlazoVencido)) throw error;
      }

      // 3. El corte: la transacción del recorrido ya se revirtió. Sin candado y sin contar: el intento ya contó.
      await transaccion().execute((trx) =>
        registrar(trx, ACCIONES_DE_VERIFICACION_PARA_TERCEROS.cortada, {
          autoridad,
          motivo: "tiempo agotado",
          intento: inicio.intento,
        }),
      );
      return { tipo: "cortada" } as const;
    }),
  );

  if (salida.tipo === "limitada") throw demasiadas();
  if (salida.tipo === "rechazada") throw prohibido("La verificación de la cadena es solo para la CNRT");
  if (salida.tipo === "cortada") throw cortadaPorTiempo();
  if (salida.tipo === "sin-contraste") throw anclajesNoDisponibles(motivoSinContraste(salida.motivo));
  return salida.resultado;
}

const motivoSinContraste = (motivo: MotivoSinContraste) =>
  new Error(`la cadena verifica pero sin anclajes al día con que afirmar íntegra: ${motivo}`);

/**
 * El resultado tal como se audita. Se arma campo por campo, así un campo nuevo de la respuesta no entra al registro
 * sin decidirlo acá. `integra` y `rota` llevan `ultimoAnclajeContrastado`, el mismo valor que la respuesta (`null`
 * incluido): decisión del 2026-12-15 por delegación de Lorenzo (T1-314), para que la cadena permita reconstruir contra
 * qué anclaje se contrastó lo que recibió la CNRT aunque el bucket cambie después. Basta la secuencia: la clave del
 * anclaje se deriva de ella y cada clave tiene una sola versión con COMPLIANCE (ADR 0021, puntos 1 a 3). Nunca la
 * huella del anclaje ni la de un registro (técnico 10.2: solo el estado; ADR 0021, «Límites»).
 */
function comoSeAudita(resultado: ResultadoParaTerceros) {
  switch (resultado.estado) {
    case "integra":
      return {
        estado: resultado.estado,
        hasta: resultado.hasta,
        ultimoAnclajeContrastado: resultado.ultimoAnclajeContrastado,
      };
    case "no-existe":
      return { estado: resultado.estado, hasta: resultado.hasta };
    case "rota":
      return {
        estado: resultado.estado,
        hasta: resultado.hasta,
        primerError: { secuencia: resultado.primerError.secuencia, motivo: resultado.primerError.motivo },
        ultimoAnclajeContrastado: resultado.ultimoAnclajeContrastado,
      };
  }
}

/** La última secuencia confirmada de la cadena (0 si está vacía). */
async function ultimaSecuencia<E>(trx: Transaction<E>) {
  const { rows } = await sql<{ ultima: string | null }>`
    select max(secuencia) as ultima from auditoria.registro`.execute(trx);
  return Number(rows[0]?.ultima ?? 0);
}

/** `pg_advisory_xact_lock` sobre una clave interna del módulo: dura hasta el fin de la transacción. */
async function candado<E>(trx: Transaction<E>, clave: string) {
  await sql`select pg_advisory_xact_lock(hashtextextended(${clave}, 0))`.execute(trx);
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

/**
 * Llamadas del actor en la ventana y si ya se auditó un 429 en ella. Usa `registro_actor`. Cuentan los intentos, los
 * rechazos y los `aceptada` sin referencia a un intento (anteriores a T1-269); los resultados de un intento no.
 */
async function contar<E>(trx: Transaction<E>, actor: string) {
  const { iniciada, aceptada, rechazada, limitada } = ACCIONES_DE_VERIFICACION_PARA_TERCEROS;
  const { rows } = await sql<{ llamadas: string; limitadas: string }>`
    select count(*) filter (
             where accion in (${iniciada}, ${rechazada})
                or (accion = ${aceptada} and despues -> 'intento' is null)
           ) as llamadas,
           count(*) filter (where accion = ${limitada}) as limitadas
      from auditoria.registro
     where actor = ${actor}
       and registrado_en >= clock_timestamp() - make_interval(secs => ${TOPE_DE_VERIFICACION_PARA_TERCEROS.ventanaSegundos})
       and recurso = ${RECURSO_DE_VERIFICACION_PARA_TERCEROS}`.execute(trx);
  return { llamadas: Number(rows[0]?.llamadas ?? 0), limitadas: Number(rows[0]?.limitadas ?? 0) };
}

/**
 * El motivo genérico de cada código de `problemaConCodigoDe()`. Función pura, sin acceso a la base: se exporta para
 * probarla código por código. El `switch` es exhaustivo: un código nuevo no compila sin su motivo. Un `registrado_en` que retrocede es un registro fuera del orden de la cadena (contrato 7.2.9.1 y técnico
 * 9.2.5: el orden de la cadena es el del tiempo), así que va como `secuencia-irregular`, igual que un repetido o uno
 * que falta.
 */
export function motivoParaTercerosDe(codigo: CodigoDeProblema): MotivoParaTerceros {
  switch (codigo) {
    case "contenido-alterado":
      return "contenido-alterado";
    case "enlace":
      return "enlace-roto";
    case "repetido":
    case "faltante":
    case "tiempo-retrocede":
      return "secuencia-irregular";
    default: {
      const sinMapear: never = codigo;
      throw new Error(`código de problema sin motivo genérico: ${String(sinMapear)}`);
    }
  }
}

/**
 * Recorre la cadena desde el génesis hasta `hasta` o, sin `hasta`, hasta `ultima`: la última secuencia confirmada al
 * empezar, que toma la transacción del intento antes de registrarlo (T1-269). En READ COMMITTED: lo confirmado hasta esa secuencia ya no cambia (la base solo admite INSERT al final), y lo que
 * otros agregan mientras tanto queda después y no se mira. No lee `auditoria.cabeza` (`crm_app` no tiene SELECT
 * sobre ella): un final recortado lo delata un anclaje publicado posterior.
 */
async function recorrer<E>(
  trx: Transaction<E>,
  pedido: number | null,
  ultima: number,
  lote: number,
  anclajes: Map<number, string[]>,
  plazo?: AbortSignal,
): Promise<ResultadoParaTerceros> {
  const hasta = pedido ?? ultima;
  // Se recorre hasta lo que hay; si el pedido va más allá, el resultado lo dice al final.
  const limite = Math.min(hasta, ultima);
  // T1-291: la secuencia del último anclaje efectivamente comparado. Solo se compara dentro de `hasta` (el recorrido
  // corta al pasar el límite) y hasta el primer error, así que un anclaje posterior nunca cuenta.
  let ultimoAnclajeContrastado: UltimoAnclajeContrastado = null;
  // El contrastado antes del último (T1-314): lo necesita un registro repetido, ver `rotaEnElRegistro`.
  let anteriorAlUltimo: UltimoAnclajeContrastado = null;
  const contrastar = (secuencia: number, huella: string) => {
    if (anclajes.has(secuencia)) {
      anteriorAlUltimo = ultimoAnclajeContrastado;
      ultimoAnclajeContrastado = secuencia;
    }
    return contraAnclajes(anclajes, secuencia, huella);
  };
  const rota = (
    secuencia: number,
    motivo: MotivoParaTerceros,
    ultimo: UltimoAnclajeContrastado = ultimoAnclajeContrastado,
  ): ResultadoParaTerceros => ({
    estado: "rota",
    hasta,
    primerError: { secuencia, motivo },
    ultimoAnclajeContrastado: ultimo,
  });
  // Un error en un registro informa el último anclaje ANTERIOR al registro fallido (SPEC, «El último anclaje
  // contrastado»; T1-314). Con `faltante`, `enlace`, `contenido-alterado` y `tiempo-retrocede` el registro fallido
  // todavía no se contrastó. Con `repetido`, su secuencia es la última ya contrastada (la cadena se lee ordenada por
  // secuencia, así que la copia sigue a la primera): si había un anclaje en ella, se informa el anterior. Como se
  // contrasta en orden creciente, a lo sumo un anclaje contrastado alcanza la secuencia fallida.
  const rotaEnElRegistro = (secuencia: number, motivo: MotivoParaTerceros) =>
    rota(
      secuencia,
      motivo,
      ultimoAnclajeContrastado !== null && ultimoAnclajeContrastado >= secuencia
        ? anteriorAlUltimo
        : ultimoAnclajeContrastado,
    );

  if (contrastar(0, GENESIS)) return rota(0, "anclaje-distinto");
  let anterior: Anterior = { huella: GENESIS, registradoEn: null };
  let esperada = 1;
  let cursor: Cursor | null = null;
  recorrido: for (;;) {
    // Entre lotes (también antes del primero) se mira el plazo (T1-269). El lote en curso no se corta: lo acota el
    // `statement_timeout` de la composición. Un recorrido que termina antes de esta revisión devuelve su resultado.
    if (plazo?.aborted) throw new PlazoVencido();
    const filas: Fila[] = await leerLote(trx, cursor, lote);
    for (const fila of filas) {
      const secuencia = Number(fila.secuencia);
      // Tramo completo y la fila ya está fuera. Un repetido del último del tramo sí se mira (problemaConCodigoDe).
      if (secuencia > limite && esperada > limite) break recorrido;
      const problema = problemaConCodigoDe(fila, esperada, anterior);
      if (problema) return rotaEnElRegistro(Math.min(secuencia, esperada), motivoParaTercerosDe(problema.codigo));
      if (contrastar(esperada, fila.huella)) return rota(esperada, "anclaje-distinto");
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
  return { estado: "integra", hasta, ultimoAnclajeContrastado };
}
