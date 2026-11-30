// Cola de escritura sin conexión de la PWA (ADR 0005, ADR 0010). Las pantallas de campo guardan en IndexedDB lo que
// capturan sin señal y la cola lo envía, en orden, al volver la conexión. Reglas (T1-57):
//   - Es opt-in: solo se encola un descriptor que declara `sinConexion: true`. Ningún formulario con datos reservados
//     (testigos, víctimas, legajos de salud; Ley 25.326) lo declara: esos datos no quedan en el teléfono.
//   - Nunca guarda el token ni encabezados: el token lo adjunta `pedir` recién al enviar.
//   - Cada entrada queda atada a quien la capturó (`sub` y empresa): en un teléfono de campo compartido solo la ve y
//     solo la envía ese usuario; para cualquier otro queda retenida.
//   - Cada pedido lleva una clave de idempotencia (`Idempotency-Key`), la misma en cada reintento, para que la API no
//     lo registre dos veces si la respuesta se perdió.
//   - Un rechazo definitivo de la API (4xx) queda visible con su motivo y no frena al resto; un error pasajero (red,
//     5xx, 429, 408, sesión vencida) detiene el envío para no alterar el orden y se reintenta después.
//   - El 403 `rol-reservado-no-habilitado` (T1-113) no es un rechazo del pedido sino de la asignación de roles de quien
//     envía: detiene el envío y retiene todo, como la sesión vencida, hasta que la corrijan.

import { esRolReservadoNoHabilitado, type Pedir, pedir as pedirDeLaSesion } from "../http.ts";
import type { UsuarioWeb } from "../sesion/usuario.ts";

export const NOMBRE_DE_LA_BASE = "crm-cola-sin-conexion";
const VERSION_DE_LA_BASE = 1;
const ALMACEN = "pedidos";
const INDICE_DE_CLAVE = "clave";
const LARGO_MAXIMO_DEL_MOTIVO = 500;

export const METODOS_DE_ESCRITURA = ["POST", "PUT", "PATCH", "DELETE"] as const;
export type MetodoDeEscritura = (typeof METODOS_DE_ESCRITURA)[number];

/**
 * Lo que una pantalla quiere escribir. Sin encabezados a propósito: el token y la clave de idempotencia los pone la
 * cola al enviar. `sinConexion: true` lo deja encolar; un formulario con datos reservados nunca lo declara.
 */
export type DescriptorDeEscritura = {
  /** Ruta de la API de este sitio: `/api/<modulo>/...`. */
  ruta: string;
  metodo: MetodoDeEscritura;
  /** Se envía como JSON. */
  cuerpo?: unknown;
  /** Lo que ve quien capturó en la lista de pendientes: «Punto relevado en C3 km 12,4». */
  descripcion: string;
  sinConexion?: boolean;
};

export type EstadoDeEntrada = "pendiente" | "rechazado";

export type EntradaDeCola = {
  /** Orden de captura (lo asigna IndexedDB): se envía de menor a mayor. */
  orden: number;
  /** Clave de idempotencia: viaja como `Idempotency-Key` en cada intento. */
  clave: string;
  ruta: string;
  metodo: MetodoDeEscritura;
  /** El cuerpo ya pasado a JSON, tal como se va a enviar. */
  cuerpo: string | null;
  descripcion: string;
  /** Quién capturó: el `sub` del token y su empresa. */
  sub: string;
  empresa: string | null;
  capturadoEn: string;
  estado: EstadoDeEntrada;
  intentos: number;
  ultimoIntentoEn: string | null;
  rechazo: { estado: number; mensaje: string } | null;
};

/** Por qué se detuvo un envío antes de terminar (todo lo que quedó sigue pendiente, en orden). */
export type MotivoDeDetencion =
  | "sin-conexion"
  | "servidor"
  | "sesion-vencida"
  | "cambio-de-sesion"
  /** La API respondió 403 `rol-reservado-no-habilitado`: la asignación de roles está mal, no el pedido. */
  | "rol-reservado-no-habilitado";

export type ResultadoDeEnvio = {
  enviados: number;
  rechazados: number;
  /** Pendientes del usuario que quedan después del envío. */
  pendientes: number;
  detenido: MotivoDeDetencion | null;
};

export type OpcionesDeEnvio = {
  /** El usuario de la sesión, leído antes de cada pedido: si cambia en medio del envío, se detiene. */
  usuario: () => UsuarioWeb | null;
  /** Por omisión, `pedir` de la sesión conectada (que adjunta el token vigente). */
  pedir?: Pedir;
};

export type ColaSinConexion = {
  /** Guarda el pedido para enviarlo después. Falla si el descriptor no declara `sinConexion: true`. */
  encolar(
    descriptor: DescriptorDeEscritura,
    usuario: UsuarioWeb | null,
    opciones?: { clave?: string },
  ): Promise<EntradaDeCola>;
  /** Lo que capturó este usuario (pendiente o rechazado), en orden. Nada para otro usuario ni sin sesión. */
  entradasDe(usuario: UsuarioWeb | null): Promise<EntradaDeCola[]>;
  /** Envía en orden lo pendiente del usuario de la sesión. Dos envíos a la vez se hacen uno detrás del otro. */
  enviarPendientes(opciones: OpcionesDeEnvio): Promise<ResultadoDeEnvio>;
  /** Descarta una entrada propia (por ejemplo, un rechazo ya visto). `false` si no es de este usuario. */
  descartar(clave: string, usuario: UsuarioWeb | null): Promise<boolean>;
  /** Descarta todo lo del usuario (al cerrar la sesión a propósito, después de confirmar). Devuelve cuántas. */
  descartarDe(usuario: UsuarioWeb | null): Promise<number>;
  /** Avisa cada vez que cambia lo guardado. Devuelve la función para dejar de escuchar. */
  suscribir(oyente: () => void): () => void;
  cerrar(): void;
};

export type OpcionesDeCola = {
  /** Por omisión, el `indexedDB` del navegador; los tests pasan uno de `fake-indexeddb`. */
  indexedDB?: IDBFactory;
  ahora?: () => Date;
  generarClave?: () => string;
};

/** Un descriptor que la cola no acepta (sin la marca, fuera de la API, sin sesión): es un error de programación. */
export class ErrorDeCola extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorDeCola";
  }
}

/** Origen ficticio para resolver la ruta sin depender de la página: solo importa que no cambie. */
const ORIGEN_DE_PRUEBA = "http://cola.invalid";

/** Ruta relativa de la API de este sitio: no sale a otro origen ni la normalización de `..` la saca de `/api/`. */
function esRutaDeLaApi(ruta: string): boolean {
  if (!ruta.startsWith("/api/")) return false;
  // Con base y una ruta que empieza con «/api/», URL no falla: a lo sumo normaliza `..` y barras invertidas.
  const url = new URL(ruta, ORIGEN_DE_PRUEBA);
  return url.origin === ORIGEN_DE_PRUEBA && url.pathname.startsWith("/api/");
}

/**
 * Valida lo que se va a escribir y lo deja como se guarda y se envía. La cola solo escribe en la API de este sitio:
 * una ruta relativa bajo `/api/`, sin segmentos `..` que la saquen de ahí.
 */
export function prepararEscritura(descriptor: DescriptorDeEscritura): {
  ruta: string;
  metodo: MetodoDeEscritura;
  cuerpo: string | null;
  descripcion: string;
} {
  if (!esRutaDeLaApi(descriptor.ruta)) {
    throw new ErrorDeCola(`la ruta "${descriptor.ruta}" no es de la API de este sitio (/api/...)`);
  }
  if (!METODOS_DE_ESCRITURA.includes(descriptor.metodo)) {
    throw new ErrorDeCola(`el método "${descriptor.metodo}" no es de escritura (${METODOS_DE_ESCRITURA.join(", ")})`);
  }
  const descripcion = descriptor.descripcion?.trim() ?? "";
  if (!descripcion) throw new ErrorDeCola("el pedido no tiene descripción para la lista de pendientes");
  const cuerpo = descriptor.cuerpo === undefined ? null : JSON.stringify(descriptor.cuerpo);
  return { ruta: descriptor.ruta, metodo: descriptor.metodo, cuerpo, descripcion };
}

/** Lo que va en el pedido: el cuerpo y la clave de idempotencia. El token lo agrega `pedir` al enviar. */
export function pedidoDeEscritura(escritura: { metodo: MetodoDeEscritura; cuerpo: string | null }, clave: string) {
  const headers: Record<string, string> = { "idempotency-key": clave };
  if (escritura.cuerpo !== null) headers["content-type"] = "application/json";
  return { method: escritura.metodo, headers, body: escritura.cuerpo ?? undefined } satisfies RequestInit;
}

/** La entrada es de este usuario: mismo `sub` y misma empresa. */
const esDe = (entrada: EntradaDeCola, usuario: UsuarioWeb | null): usuario is UsuarioWeb =>
  usuario !== null && entrada.sub === usuario.id && entrada.empresa === usuario.empresa;

/** Pasajero: se reintenta más tarde sin marcarlo rechazado (el servidor no pudo, no dijo que no). */
const esPasajero = (estado: number) => estado === 408 || estado === 425 || estado === 429 || estado >= 500;

/** El motivo para mostrar: `detail` o `title` del problem+json (RFC 9457); si no hay, uno con el código. */
async function motivoDeRechazo(respuesta: Response): Promise<string> {
  let motivo: unknown;
  try {
    const cuerpo = JSON.parse(await respuesta.text()) as { detail?: unknown; title?: unknown };
    motivo = cuerpo.detail ?? cuerpo.title;
  } catch {
    motivo = undefined;
  }
  return typeof motivo === "string" && motivo.trim()
    ? motivo.trim().slice(0, LARGO_MAXIMO_DEL_MOTIVO)
    : `La API rechazó el pedido (${respuesta.status})`;
}

const esperar = <T>(pedido: IDBRequest<T>) =>
  new Promise<T>((resolver, rechazar) => {
    pedido.onsuccess = () => resolver(pedido.result);
    pedido.onerror = () => rechazar(pedido.error);
  });

const terminar = (transaccion: IDBTransaction) =>
  new Promise<void>((resolver, rechazar) => {
    transaccion.oncomplete = () => resolver();
    transaccion.onerror = () => rechazar(transaccion.error);
    transaccion.onabort = () => rechazar(transaccion.error ?? new Error("la transacción de la cola se abortó"));
  });

export function crearColaSinConexion(opciones: OpcionesDeCola = {}): ColaSinConexion {
  const ahora = opciones.ahora ?? (() => new Date());
  const generarClave = opciones.generarClave ?? (() => crypto.randomUUID());
  const oyentes = new Set<() => void>();
  let base: Promise<IDBDatabase> | null = null;
  let envioEnCurso: Promise<unknown> = Promise.resolve();

  const notificar = () => {
    for (const oyente of oyentes) oyente();
  };

  function abrir(): Promise<IDBDatabase> {
    if (base) return base;
    const fabrica = opciones.indexedDB ?? globalThis.indexedDB;
    if (!fabrica) return Promise.reject(new Error("este navegador no tiene IndexedDB: la cola sin conexión no anda"));
    const pedido = fabrica.open(NOMBRE_DE_LA_BASE, VERSION_DE_LA_BASE);
    pedido.onupgradeneeded = () => {
      const almacen = pedido.result.createObjectStore(ALMACEN, { keyPath: "orden", autoIncrement: true });
      almacen.createIndex(INDICE_DE_CLAVE, "clave", { unique: true });
    };
    base = esperar(pedido);
    // Si no abre, el próximo intento vuelve a probar en vez de quedar con la promesa rechazada.
    base.catch(() => {
      base = null;
    });
    return base;
  }

  async function enAlmacen<T>(
    modo: IDBTransactionMode,
    operar: (almacen: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const transaccion = (await abrir()).transaction(ALMACEN, modo);
    const terminada = terminar(transaccion);
    let resultado: T;
    try {
      resultado = await esperar(operar(transaccion.objectStore(ALMACEN)));
    } catch (error) {
      // El pedido falló (una clave repetida) y la transacción se aborta: el error que importa es el del pedido.
      terminada.catch(() => {});
      throw error;
    }
    await terminada;
    return resultado;
  }

  const todas = () => enAlmacen("readonly", (a) => a.getAll() as IDBRequest<EntradaDeCola[]>);
  const guardar = (entrada: EntradaDeCola) => enAlmacen("readwrite", (a) => a.put(entrada));
  const borrar = (orden: number) => enAlmacen("readwrite", (a) => a.delete(orden));

  async function entradasDe(usuario: UsuarioWeb | null) {
    if (!usuario) return [];
    return (await todas()).filter((e) => esDe(e, usuario));
  }

  async function enviar({ usuario, pedir = pedirDeLaSesion }: OpcionesDeEnvio): Promise<ResultadoDeEnvio> {
    const resultado: ResultadoDeEnvio = { enviados: 0, rechazados: 0, pendientes: 0, detenido: null };
    const inicial = usuario();
    if (!inicial) return resultado;
    const propias = (await entradasDe(inicial)).filter((e) => e.estado === "pendiente");
    try {
      for (const entrada of propias) {
        // Teléfono compartido: si la sesión cambió, lo que sigue es de otro usuario y queda retenido.
        if (!esDe(entrada, usuario())) {
          resultado.detenido = "cambio-de-sesion";
          break;
        }
        const intentada = { ...entrada, intentos: entrada.intentos + 1, ultimoIntentoEn: ahora().toISOString() };
        let respuesta: Response;
        try {
          respuesta = await pedir(entrada.ruta, pedidoDeEscritura(entrada, entrada.clave));
        } catch {
          await guardar(intentada);
          resultado.detenido = "sin-conexion";
          break;
        }
        if (respuesta.ok) {
          await borrar(entrada.orden);
          resultado.enviados += 1;
          continue;
        }
        // `pedir` ya intentó renovar el token: la sesión venció y el pedido espera a la próxima.
        if (respuesta.status === 401 || esPasajero(respuesta.status)) {
          await guardar(intentada);
          resultado.detenido = respuesta.status === 401 ? "sesion-vencida" : "servidor";
          break;
        }
        // Con un rol reservado mal asignado la API rechaza todas las rutas: marcarlo rechazado perdería lo capturado.
        if (await esRolReservadoNoHabilitado(respuesta)) {
          await guardar(intentada);
          resultado.detenido = "rol-reservado-no-habilitado";
          break;
        }
        const rechazo = { estado: respuesta.status, mensaje: await motivoDeRechazo(respuesta) };
        await guardar({ ...intentada, estado: "rechazado", rechazo });
        resultado.rechazados += 1;
      }
    } finally {
      notificar();
    }
    resultado.pendientes = (await entradasDe(inicial)).filter((e) => e.estado === "pendiente").length;
    return resultado;
  }

  return {
    async encolar(descriptor, usuario, { clave } = {}) {
      if (descriptor.sinConexion !== true) {
        throw new ErrorDeCola(
          `"${descriptor.descripcion}" no declara sinConexion: true; solo se encola lo que lo declara (y nunca datos reservados)`,
        );
      }
      if (!usuario) throw new ErrorDeCola("sin sesión no se captura: la cola guarda quién capturó cada pedido");
      const escritura = prepararEscritura(descriptor);
      const nueva: Omit<EntradaDeCola, "orden"> = {
        clave: clave ?? generarClave(),
        ...escritura,
        sub: usuario.id,
        empresa: usuario.empresa,
        capturadoEn: ahora().toISOString(),
        estado: "pendiente",
        intentos: 0,
        ultimoIntentoEn: null,
        rechazo: null,
      };
      const orden = await enAlmacen("readwrite", (a) => a.add(nueva) as IDBRequest<number>);
      notificar();
      return { ...nueva, orden };
    },

    entradasDe,

    enviarPendientes(opcionesDeEnvio) {
      const envio = envioEnCurso.then(() => enviar(opcionesDeEnvio));
      envioEnCurso = envio.catch(() => {});
      return envio;
    },

    async descartar(clave, usuario) {
      const entrada = (await entradasDe(usuario)).find((e) => e.clave === clave);
      if (!entrada) return false;
      await borrar(entrada.orden);
      notificar();
      return true;
    },

    async descartarDe(usuario) {
      const propias = await entradasDe(usuario);
      for (const entrada of propias) await borrar(entrada.orden);
      if (propias.length) notificar();
      return propias.length;
    },

    suscribir(oyente) {
      oyentes.add(oyente);
      return () => {
        oyentes.delete(oyente);
      };
    },

    cerrar() {
      const abierta = base;
      base = null;
      void abierta?.then((b) => b.close()).catch(() => {});
    },
  };
}
