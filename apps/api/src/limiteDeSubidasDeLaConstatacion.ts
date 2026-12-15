// Límite de frecuencia por usuario de las rutas que suben el PDF de la constatación del reclamo (REQ-BIE-007; T1-310).
// El límite va donde se montan las rutas, sin tocar `modulos/bienes`: un `preHandler` de la raíz que corre después de la
// identidad (que autentica y comprueba el rol en `onRequest`) y antes del manejador del módulo, así un pedido rechazado
// por el tope no lee la base, no toma ningún candado y no llama al almacén. Un pedido sin credenciales (401) o sin
// permiso (403) no llega hasta acá y no cuenta.
//
// La cuenta es en memoria del proceso: con varias réplicas de la API, cada una cuenta lo suyo (el tope efectivo se
// multiplica por las réplicas), como el límite de turnos de `verificarParaTerceros` (plan/decisiones.md). Una cuenta
// compartida entre procesos es una decisión de arquitectura que se toma cuando haya despliegue con réplicas.
import { ErrorDeDominio, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { FastifyInstance } from "fastify";

/**
 * Tope por usuario y ventana, compartido por las dos rutas. Lo que se sube al almacén COMPLIANCE no se borra (ADR 0015
 * y ADR 0017), y cada pedido retiene la fila del reclamo y una conexión del pool hasta `PLAZO_DE_SUBIDA_MS` (15 s, T1-252):
 * sin tope, un usuario con permiso de escritura sobre reclamos ocupa el pool de toda la API y, si un fallo después de
 * subir se repite, apila PDF que no se pueden borrar. Una carga normal es un acta por reclamo y unas pocas
 * comunicaciones de su huella: 20 cada 10 minutos alcanza para cargar actas de varios reclamos seguidos.
 */
export const LIMITE_DE_SUBIDAS_DE_LA_CONSTATACION = { pedidos: 20, ventanaMs: 10 * 60_000 } as const;

/** Método y camino (con el prefijo `/bienes` con que registro.ts monta el plugin) de las rutas que suben el PDF. */
export const RUTAS_QUE_SUBEN_LA_CONSTATACION = [
  "POST /bienes/reclamos/:id/constatacion",
  "POST /bienes/reclamos/:id/constatacion/comunicaciones",
] as const;

export type OpcionesDelLimite = {
  pedidos: number;
  ventanaMs: number;
  /** Hora actual (`relojDelSistema` si no se pasa): fija en los tests. */
  reloj?: Reloj;
};

export type Turno = { admitido: true } | { admitido: false; reintentarEnSegundos: number };

export type CuentaPorUsuario = {
  /** Cuenta el pedido si entra en la ventana; si no, dice en cuántos segundos se libera un lugar (y no lo cuenta). */
  tomar(usuarioId: string): Turno;
  /** Usuarios con algún pedido en la ventana, ya descartados los vencidos (para comprobar la cota). */
  usuarios(): number;
};

/**
 * Ventana deslizante por usuario: guarda los instantes de sus pedidos admitidos (a lo sumo `pedidos` por usuario). Las
 * entradas vencidas se descartan al consultar al usuario y, una vez por ventana, en un barrido de todos: un usuario
 * inactivo no queda en memoria más de dos ventanas.
 */
export function crearCuentaPorUsuario({
  pedidos,
  ventanaMs,
  reloj = relojDelSistema,
}: OpcionesDelLimite): CuentaPorUsuario {
  if (!Number.isInteger(pedidos) || pedidos < 1) throw new Error("El tope de pedidos es un entero mayor que 0");
  if (!Number.isFinite(ventanaMs) || ventanaMs <= 0)
    throw new Error("La ventana es un número de milisegundos mayor que 0");
  const porUsuario = new Map<string, number[]>();
  let ultimoBarrido = Number.NEGATIVE_INFINITY;

  const vigentes = (instantes: number[], ahora: number) => instantes.filter((t) => ahora - t < ventanaMs);

  function barrer(ahora: number) {
    if (ahora - ultimoBarrido < ventanaMs) return;
    ultimoBarrido = ahora;
    for (const [usuario, instantes] of porUsuario) {
      const quedan = vigentes(instantes, ahora);
      if (quedan.length === 0) porUsuario.delete(usuario);
      else porUsuario.set(usuario, quedan);
    }
  }

  return {
    tomar(usuarioId) {
      const ahora = reloj.ahora().getTime();
      barrer(ahora);
      const instantes = vigentes(porUsuario.get(usuarioId) ?? [], ahora);
      if (instantes.length >= pedidos) {
        porUsuario.set(usuarioId, instantes);
        // El más antiguo de la ventana es el primero que se libera.
        const liberaEn = (instantes[0] as number) + ventanaMs - ahora;
        return { admitido: false, reintentarEnSegundos: Math.max(1, Math.ceil(liberaEn / 1000)) };
      }
      instantes.push(ahora);
      porUsuario.set(usuarioId, instantes);
      return { admitido: true };
    },
    usuarios() {
      const ahora = reloj.ahora().getTime();
      for (const [usuario, instantes] of porUsuario) {
        if (vigentes(instantes, ahora).length === 0) porUsuario.delete(usuario);
      }
      return porUsuario.size;
    },
  };
}

/** 429 problem+json del tope (lo responde el manejador de errores de app.ts con `aProblema`). */
export const demasiadasSubidasDeLaConstatacion = ({ pedidos, ventanaMs }: OpcionesDelLimite) =>
  new ErrorDeDominio({
    codigo: "demasiadas-subidas-de-la-constatacion",
    titulo: "Demasiadas subidas del PDF de la constatación",
    estado: 429,
    detalle:
      `Hasta ${pedidos} subidas del acta de constatación o de las constancias de su comunicación por usuario cada ` +
      `${Math.round(ventanaMs / 1000)} s: lo que se sube al almacén no se borra (ADR 0015 y ADR 0017). Reintentá ` +
      "después de los segundos del encabezado Retry-After.",
  });

const RUTAS = new Set<string>(RUTAS_QUE_SUBEN_LA_CONSTATACION);

/** ¿El método y el camino (como los registró Fastify) son de una ruta que sube el PDF de la constatación? */
export const subeLaConstatacion = (metodo: string, url: string | undefined) =>
  url !== undefined && RUTAS.has(`${metodo.toUpperCase()} ${url}`);

/**
 * Instala el `preHandler` de la raíz. Va antes de registrar los módulos (los hooks de la raíz alcanzan a sus rutas) y
 * después de la identidad, cuyo `onRequest` deja `request.usuario`. Cuenta por `request.usuario.id`, nunca por IP ni por
 * un dato del cuerpo.
 */
export function instalarLimiteDeSubidasDeLaConstatacion(app: FastifyInstance, opciones: OpcionesDelLimite): void {
  const cuenta = crearCuentaPorUsuario(opciones);
  app.addHook("preHandler", async (request, reply) => {
    if (!subeLaConstatacion(request.method, request.routeOptions.url)) return;
    const usuario = request.usuario;
    // Las dos rutas exigen permiso de escritura: sin usuario la identidad ya respondió 401 o 403. Si llegara una sin
    // usuario, no se cuenta (no hay a quién) y el módulo la rechaza con `usuarioDe`.
    if (!usuario) return;
    const turno = cuenta.tomar(usuario.id);
    if (turno.admitido) return;
    request.log.warn(
      { usuario: usuario.id, reintentarEnSegundos: turno.reintentarEnSegundos },
      "tope de subidas de la constatación",
    );
    reply.header("retry-after", String(turno.reintentarEnSegundos));
    throw demasiadasSubidasDeLaConstatacion(opciones);
  });
}
