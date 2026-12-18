// Topes por usuario que la API pone antes de leer el cuerpo del pedido (T1-317, REQ-BIE-007): un solo gancho
// `preParsing` de la raíz que decide por ruta qué topes aplica, con una lista de reglas. Corre después del `onRequest` de
// la identidad (que autentica, comprueba el rol y deja `request.usuario`) y antes de que Fastify lea y parsee el cuerpo,
// así que un pedido rechazado acá no se lee, no llega a la validación del esquema, no lee la base, no toma candados y no
// llama al almacén. Solo no cuentan el 401 y el 403 de la identidad, que se responden en `onRequest`; todo lo que pasa
// la identidad cuenta, aunque después su cuerpo sea demasiado grande (413), inválido (400) o el recurso no exista o esté
// fuera del alcance (404 de la aplicación).
//
// Las piezas son reusables (T1-319 suma una regla para toda ruta con cuerpo grande): el contador de pedidos en curso,
// parametrizable por clave y por máximo y con liberación única de cada lugar; los adaptadores `topeEnCurso` y
// `topePorVentana`; y el tope de tamaño antes de parsear (`limitarElTamano`).
//
// Estado en memoria del proceso: excepción acotada al «sin estado en memoria» del ADR 0008, como la cuenta por ventana
// de T1-310. Con varias réplicas, cada una cuenta lo suyo; un tope global o compartido entre réplicas es un ADR.
import { Transform } from "node:stream";
import { ErrorDeDominio } from "@crm/nucleo";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

// ---------------------------------------------------------------------------------------------------------------------
// Contador de pedidos en curso

/** Un lugar tomado en un contador en curso. `liberar` es idempotente: la segunda llamada no hace nada. */
export type Lugar = { liberar(): void };

export type ContadorEnCurso = {
  readonly maximo: number;
  /** Toma un lugar para la clave si tiene menos de `maximo` en curso; si no, `null` (y no cuenta nada). */
  tomar(clave: string): Lugar | null;
  /** Lugares en curso de la clave (0 si no tiene ninguno). */
  enCurso(clave: string): number;
  /** Claves con algún lugar en curso (para comprobar la cota: una clave sin lugares no queda en memoria). */
  claves(): number;
};

/** Contador de pedidos en curso por clave (el usuario, en las reglas de la API), con `maximo` lugares por clave. */
export function crearContadorEnCurso({ maximo }: { maximo: number }): ContadorEnCurso {
  if (!Number.isInteger(maximo) || maximo < 1) throw new Error("El máximo en curso es un entero mayor que 0");
  const porClave = new Map<string, number>();
  return {
    maximo,
    tomar(clave) {
      const actuales = porClave.get(clave) ?? 0;
      if (actuales >= maximo) return null;
      porClave.set(clave, actuales + 1);
      let liberado = false;
      return {
        liberar() {
          if (liberado) return;
          liberado = true;
          const quedan = (porClave.get(clave) ?? 0) - 1;
          if (quedan > 0) porClave.set(clave, quedan);
          else porClave.delete(clave);
        },
      };
    },
    enCurso: (clave) => porClave.get(clave) ?? 0,
    claves: () => porClave.size,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Topes y reglas

/**
 * Lo que dice un tope de un pedido. Admitido: `deshacer` devuelve lo tomado si un tope posterior lo rechaza (el pedido
 * no queda con lugar en ningún tope), y `alTerminar`, si está, se llama una sola vez al responder o al cortarse el
 * pedido. Rechazado: el error 429 y los segundos del `Retry-After`.
 */
export type Admision =
  | { admitido: true; deshacer(): void; alTerminar?: () => void }
  | { admitido: false; error: ErrorDeDominio; reintentarEnSegundos: number };

export type Tope = { admitir(clave: string): Admision };

/** Tope de pedidos en curso: el lugar se toma antes de parsear y se libera al responder o al cortarse el pedido. */
export const topeEnCurso = (
  contador: ContadorEnCurso,
  rechazo: { error: () => ErrorDeDominio; reintentarEnSegundos: number },
): Tope => ({
  admitir(clave) {
    const lugar = contador.tomar(clave);
    if (!lugar) return { admitido: false, error: rechazo.error(), reintentarEnSegundos: rechazo.reintentarEnSegundos };
    return { admitido: true, deshacer: lugar.liberar, alTerminar: lugar.liberar };
  },
});

/** Una cuenta por ventana como la de T1-310: lo que admite queda contado hasta que vence (no se libera al responder). */
export type CuentaPorVentana = {
  tomar(clave: string): { admitido: true } | { admitido: false; reintentarEnSegundos: number };
  /** Devuelve el último pedido admitido de la clave (cuando un tope posterior rechaza el pedido). */
  devolver(clave: string): void;
};

export const topePorVentana = (cuenta: CuentaPorVentana, error: () => ErrorDeDominio): Tope => ({
  admitir(clave) {
    const turno = cuenta.tomar(clave);
    if (!turno.admitido) return { admitido: false, error: error(), reintentarEnSegundos: turno.reintentarEnSegundos };
    return { admitido: true, deshacer: () => cuenta.devolver(clave) };
  },
});

/** Lo que el gancho sabe de la ruta antes de leer el cuerpo (de `request.routeOptions`). */
export type RutaDelPedido = { metodo: string; url: string | undefined; bodyLimit: number };

/**
 * Una regla: a qué rutas alcanza y qué topes les aplica, en orden. Un mismo tope (el mismo objeto) en dos reglas que
 * alcanzan a la misma ruta se aplica una sola vez: así se comparte un contador entre reglas.
 */
export type ReglaAntesDeParsear = {
  nombre: string;
  alcanza(ruta: RutaDelPedido): boolean;
  topes: readonly Tope[];
};

// ---------------------------------------------------------------------------------------------------------------------
// Tope de tamaño

/** 413 problem+json de un cuerpo que pasa el `bodyLimit` de la ruta (el mismo código que el 413 propio de Fastify). */
export const cuerpoDemasiadoGrande = (limite: number) =>
  Object.assign(
    new ErrorDeDominio({
      codigo: "http-413",
      titulo: "La solicitud es demasiado grande",
      estado: 413,
      detalle: `El cuerpo pasa el máximo de esta ruta (${limite} bytes): no se leyó.`,
    }),
    // Fastify toma `statusCode` del error de un flujo de cuerpo; sin esto le pondría 400.
    { statusCode: 413 },
  );

/**
 * Una respuesta que deja el cuerpo sin leer cierra la conexión: si no, lo que falta del cuerpo se tomaría como el
 * pedido siguiente de una conexión persistente. Se cierra en vez de drenar porque drenar con tope igual obliga a recibir
 * hasta el `bodyLimit` (unos 67 MiB en la constatación) de quien ya se rechazó, y un cuerpo por partes no tiene fin
 * conocido; un cliente legítimo rechazado vuelve a conectarse.
 */
const cerrarLaConexion = (reply: FastifyReply) => reply.header("connection", "close");

/**
 * Tope de tamaño antes de parsear: un `Content-Length` mayor que el límite da 413 sin leer nada; sin `Content-Length`
 * (cuerpo por partes) el flujo se corta con 413 apenas pasa el límite, sin juntarlo entero (Fastify cierra la conexión
 * al responder el error de un flujo de cuerpo).
 */
export function limitarElTamano(
  request: FastifyRequest,
  reply: FastifyReply,
  cuerpo: NodeJS.ReadableStream,
  limite: number,
): NodeJS.ReadableStream {
  const declarado = request.headers["content-length"];
  if (declarado !== undefined) {
    if (Number(declarado) > limite) {
      cerrarLaConexion(reply);
      throw cuerpoDemasiadoGrande(limite);
    }
    // Fastify comprueba que lo recibido coincida con lo declarado.
    return cuerpo;
  }
  let recibidos = 0;
  const limitado = new Transform({
    transform(parte: Buffer, _codificacion, listo) {
      recibidos += parte.length;
      if (recibidos > limite) listo(cuerpoDemasiadoGrande(limite));
      else listo(null, parte);
    },
  });
  // `pipe` y no `pipeline`: `pipeline` destruiría el pedido (y el socket) al cortar, antes de poder responder el 413.
  cuerpo.on("error", (error) => limitado.destroy(error));
  cuerpo.pipe(limitado);
  return limitado;
}

// ---------------------------------------------------------------------------------------------------------------------
// Plazos para recibir el cuerpo

/**
 * Plazos para recibir el cuerpo de un pedido que tomó lugar en un tope en curso (REQ-PLA-010, técnico 9.2.2 y 9.2.3:
 * funcionamiento 24 h). El lugar se libera en `onResponse`, en `onRequestAbort` o al cerrarse la conexión, pero la app no
 * fija `requestTimeout` ni `connectionTimeout` (Fastify 5 trae 0, sin límite) y el socket no tiene keep-alive de TCP:
 * una subida que se cuelga a mitad del cuerpo (el celular pierde la señal sin que llegue FIN ni RST, o el cuerpo gotea)
 * retendría su lugar sin límite y, con el tope común lleno, dejaría al usuario con 429 hasta reiniciar el proceso.
 * `sinDatosMs`: cuánto puede pasar sin recibir nada del cuerpo; `totalMs`: cuánto puede tardar el cuerpo entero desde
 * que el pedido pasa los topes. Al vencer cualquiera con el cuerpo sin terminar, el lugar se libera y se cierra la
 * conexión.
 *
 * Los relojes miden la recepción, no la lectura (T1-340): una respuesta que no lee el cuerpo (un 415, por ejemplo) deja
 * el flujo vigilado sin consumir, así que su fin no llega aunque el cuerpo ya haya llegado entero. Por eso, al responder
 * (`onResponse` u `onRequestAbort`) con el cuerpo ya completo, los relojes se desarman; y al vencer con el cuerpo ya
 * completo no se cierra nada, porque la conexión keep-alive ya puede estar atendiendo el pedido siguiente. Con el cuerpo
 * a medio mandar al responder, los relojes quedan armados y la cierran al vencer: no se cierra al responder ni se drena,
 * como en `cerrarLaConexion`, y la conexión no queda abierta sin plazo.
 */
export type PlazosDelCuerpo = { sinDatosMs: number; totalMs: number };

/**
 * Un minuto sin datos alcanza para un corte de señal breve en una recorrida; media hora en total, para el `bodyLimit`
 * mayor (128 MiB) con una conexión móvil lenta (unos 0,6 Mbit/s).
 */
export const PLAZOS_DEL_CUERPO: PlazosDelCuerpo = { sinDatosMs: 60_000, totalMs: 30 * 60_000 };

/**
 * El cuerpo del pedido ya llegó entero: el parser HTTP de Node vio su final, aunque nadie lo haya leído todavía (queda
 * en los búferes del flujo).
 */
const cuerpoCompleto = (request: FastifyRequest) => request.raw.complete;

/**
 * Pasa el cuerpo tal cual y llama a `alVencer` (una vez) si deja de llegar por más de `sinDatosMs` o si no termina antes
 * de `totalMs`. Los relojes se apagan cuando el cuerpo termina, falla o la conexión se cierra, o con `apagar` (lo llama
 * el gancho al responder con el cuerpo ya completo).
 */
function vigilarLaRecepcion(
  request: FastifyRequest,
  cuerpo: NodeJS.ReadableStream,
  plazos: PlazosDelCuerpo,
  alVencer: (plazo: "sin-datos" | "total") => void,
): { vigilado: NodeJS.ReadableStream; apagar: () => void } {
  let sinDatos: NodeJS.Timeout | undefined;
  let total: NodeJS.Timeout | undefined;
  const apagar = () => {
    clearTimeout(sinDatos);
    clearTimeout(total);
  };
  const vencer = (plazo: "sin-datos" | "total") => {
    apagar();
    alVencer(plazo);
  };
  const rearmarSinDatos = () => {
    clearTimeout(sinDatos);
    sinDatos = setTimeout(() => vencer("sin-datos"), plazos.sinDatosMs);
    sinDatos.unref();
  };
  total = setTimeout(() => vencer("total"), plazos.totalMs);
  total.unref();
  rearmarSinDatos();
  const vigilado = new Transform({
    transform(parte: Buffer, _codificacion, listo) {
      rearmarSinDatos();
      listo(null, parte);
    },
    flush(listo) {
      apagar();
      listo();
    },
  });
  vigilado.once("close", apagar);
  request.raw.once("close", apagar);
  // `pipe` y no `pipeline`, como en `limitarElTamano`: el error del cuerpo pasa al flujo vigilado sin destruir el pedido.
  cuerpo.on("error", (error) => vigilado.destroy(error));
  cuerpo.pipe(vigilado);
  return { vigilado, apagar };
}

// ---------------------------------------------------------------------------------------------------------------------
// El gancho

/** La conexión del pedido ya se cerró (el cliente cortó): no va a llegar el cuerpo ni se va a poder responder. */
const conexionCerrada = (request: FastifyRequest, reply: FastifyReply) =>
  request.raw.destroyed || reply.raw.destroyed || reply.raw.writableEnded || request.raw.socket?.destroyed === true;

/** Error con que se corta un pedido cuya conexión ya se cerró: no llega a nadie, solo deja de procesar el pedido. */
const conexionCerradaPorElCliente = () =>
  new ErrorDeDominio({
    codigo: "conexion-cerrada",
    titulo: "El cliente cerró la conexión",
    estado: 400,
    detalle: "La conexión se cerró antes de leer el cuerpo: el pedido no se procesó.",
  });

/**
 * Instala el gancho `preParsing` de la raíz con las reglas, y la liberación única de los lugares en `onResponse` u
 * `onRequestAbort` (lo que pase primero), o al vencer un plazo para recibir el cuerpo (`PlazosDelCuerpo`; al responder
 * con el cuerpo ya completo, sus relojes se desarman). Va antes de registrar los módulos (los hooks de la raíz alcanzan
 * a sus rutas) y después de la identidad. Cuenta por `request.usuario.id`, nunca por IP ni por un dato del cuerpo.
 *
 * Un caso que ninguno de los dos cubre: si el cliente corta cuando el cuerpo ya llegó entero y el manejador sigue
 * corriendo, Fastify no llama a `onRequestAbort` (el pedido está completo) ni a `onResponse` (la respuesta nunca termina
 * de escribirse). Para eso, el lugar se libera también al responder (`onSend`, cuando el manejador ya terminó) si la
 * conexión ya se cerró, o al cerrarse la conexión si el manejador ya respondió. No se libera al cortarse mientras el
 * manejador corre: el pedido sigue reteniendo la fila y la conexión del pool, y cortar no puede servir para saltear el
 * tope.
 *
 * Otro: si el cliente corta mientras corre un `onRequest` asíncrono, el `close` y `onRequestAbort` pasan antes de que
 * haya algo tomado, y el gancho corre igual después. Por eso, si al tomar la conexión ya está cerrada, devuelve lo
 * tomado y corta el pedido.
 */
export function instalarTopesAntesDeParsear(
  app: FastifyInstance,
  reglas: readonly ReglaAntesDeParsear[],
  opciones: { plazosDelCuerpo?: PlazosDelCuerpo } = {},
): void {
  const plazos = opciones.plazosDelCuerpo ?? PLAZOS_DEL_CUERPO;
  /**
   * Lo que hay que liberar de cada pedido admitido; sacarlo del mapa es la marca de que ya se liberó. `respondido`: el
   * manejador (o el de errores) ya respondió; `cerrada`: la conexión ya se cerró.
   */
  const pendientes = new WeakMap<
    FastifyRequest,
    { alTerminar: (() => void)[]; respondido: boolean; cerrada: boolean }
  >();
  const liberar = (request: FastifyRequest) => {
    const pendiente = pendientes.get(request);
    if (!pendiente) return;
    pendientes.delete(request);
    for (const liberarLugar of pendiente.alTerminar) liberarLugar();
  };
  /** Cómo apagar los relojes de recepción de cada pedido vigilado (`PlazosDelCuerpo`). */
  const relojes = new WeakMap<FastifyRequest, () => void>();
  /**
   * Al responder: con el cuerpo ya completo, los relojes se desarman y la conexión keep-alive queda para el pedido
   * siguiente; con el cuerpo a medio mandar, quedan armados para cerrarla al vencer (si no, un 415 con el cuerpo a medio
   * mandar retendría el socket sin plazo).
   */
  const desarmarSiLlegoEntero = (request: FastifyRequest) => {
    const apagar = relojes.get(request);
    if (!apagar || !cuerpoCompleto(request)) return;
    relojes.delete(request);
    apagar();
  };
  const alTerminarElPedido = async (request: FastifyRequest) => {
    liberar(request);
    desarmarSiLlegoEntero(request);
  };

  app.addHook("preParsing", async (request, reply, cuerpo) => {
    const ruta: RutaDelPedido = {
      metodo: request.method,
      url: request.routeOptions.url,
      bodyLimit: request.routeOptions.bodyLimit,
    };
    const aplicables = reglas.filter((regla) => regla.alcanza(ruta));
    if (aplicables.length === 0) return cuerpo;

    const usuario = request.usuario;
    let tomoLugar = false;
    // Sin usuario la identidad ya respondió (401 o 403) o la ruta es pública: no hay a quién contar, pero el tamaño sí.
    if (usuario) {
      const topes = [...new Set(aplicables.flatMap((regla) => regla.topes))];
      const tomados: Extract<Admision, { admitido: true }>[] = [];
      for (const tope of topes) {
        const admision = tope.admitir(usuario.id);
        if (admision.admitido) {
          tomados.push(admision);
          continue;
        }
        for (const tomado of tomados.reverse()) tomado.deshacer();
        request.log.warn(
          {
            usuario: usuario.id,
            codigo: admision.error.codigo,
            reintentarEnSegundos: admision.reintentarEnSegundos,
          },
          "tope antes de parsear",
        );
        reply.header("retry-after", String(admision.reintentarEnSegundos));
        cerrarLaConexion(reply);
        throw admision.error;
      }
      const alTerminar = tomados.flatMap((tomado) => (tomado.alTerminar ? [tomado.alTerminar] : []));
      if (alTerminar.length > 0) {
        const pendiente = { alTerminar, respondido: false, cerrada: false };
        pendientes.set(request, pendiente);
        tomoLugar = true;
        reply.raw.once("close", () => {
          pendiente.cerrada = true;
          if (pendiente.respondido) liberar(request);
        });
      }
      // Si el cliente cortó mientras corría un `onRequest` asíncrono (la verificación del token, la consulta del alcance
      // de red), Fastify igual corre este gancho: solo mira si ya se respondió. El `close` de la conexión y
      // `onRequestAbort` ya pasaron, y el cuerpo de una conexión cerrada nunca termina, así que no habría manejador, ni
      // `onSend`, ni `onResponse`: el lugar quedaría tomado para siempre. Se devuelve todo lo tomado y se corta.
      if (conexionCerrada(request, reply)) {
        pendientes.delete(request);
        for (const tomado of tomados.reverse()) tomado.deshacer();
        throw conexionCerradaPorElCliente();
      }
    }
    const limitado = limitarElTamano(request, reply, cuerpo, ruta.bodyLimit);
    if (!tomoLugar) return limitado;
    // Con un lugar tomado, el cuerpo tiene plazo: si se cuelga, se libera el lugar y se cierra la conexión (el cuerpo
    // no terminó, así que no hay manejador corriendo, o ya se respondió sin leerlo). Si al vencer el cuerpo ya llegó
    // entero (una respuesta que no lo leyó), no se cierra nada: la conexión puede estar atendiendo otro pedido.
    const { vigilado, apagar } = vigilarLaRecepcion(request, limitado, plazos, (plazo) => {
      relojes.delete(request);
      if (cuerpoCompleto(request)) return;
      request.log.warn({ usuario: usuario?.id, plazo }, "venció el plazo para recibir el cuerpo");
      liberar(request);
      request.raw.socket?.destroy();
      request.raw.destroy();
    });
    relojes.set(request, apagar);
    return vigilado;
  });

  app.addHook("onSend", async (request, _reply, respuesta) => {
    const pendiente = pendientes.get(request);
    if (pendiente) {
      pendiente.respondido = true;
      if (pendiente.cerrada) liberar(request);
    }
    return respuesta;
  });
  app.addHook("onResponse", alTerminarElPedido);
  app.addHook("onRequestAbort", alTerminarElPedido);
}
