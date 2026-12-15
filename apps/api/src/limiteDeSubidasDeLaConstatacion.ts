// Límite por usuario de las rutas que suben el PDF de la constatación del reclamo (REQ-BIE-007; T1-310 y T1-317).
// El límite va donde se montan las rutas, sin tocar `modulos/bienes`: es una regla del gancho `preParsing` de la raíz
// (topesAntesDeParsear.ts), que corre después de la identidad (que autentica y comprueba el rol en `onRequest`) y antes
// de leer el cuerpo, así un pedido rechazado por un tope no se lee, no lee la base, no toma ningún candado y no llama al
// almacén. Solo un pedido sin credenciales (401) o sin el rol (403) de la identidad no llega hasta acá y no cuenta;
// todo lo demás cuenta, aunque su cuerpo sea demasiado grande (413) o inválido (400) o el reclamo dé 404.
//
// Dos topes, en este orden: los pedidos en curso del usuario y la ventana deslizante de T1-310. Si la ventana rechaza,
// el lugar en curso se devuelve; si el tope en curso rechaza, la ventana no se toca.
//
// La cuenta es en memoria del proceso: con varias réplicas de la API, cada una cuenta lo suyo (el tope efectivo se
// multiplica por las réplicas), como el límite de turnos de `verificarParaTerceros` (plan/decisiones.md). Una cuenta
// compartida entre procesos es una decisión de arquitectura que se toma cuando haya despliegue con réplicas.
import { ErrorDeDominio, type Reloj, relojDelSistema } from "@crm/nucleo";
import {
  type ContadorEnCurso,
  type CuentaPorVentana,
  crearContadorEnCurso,
  type ReglaAntesDeParsear,
  topeEnCurso,
  topePorVentana,
} from "./topesAntesDeParsear.ts";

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

/**
 * Pedidos en curso por usuario, compartido por las dos rutas (T1-317): una subida a la vez. Cada una retiene la fila del
 * reclamo y una conexión del pool hasta `PLAZO_DE_SUBIDA_MS` (15 s, `modulos/bienes`) y el pool de la API es de 10
 * (`crearPool` en arranque.ts): con 1, un usuario ocupa a lo sumo una conexión de las diez aunque el almacén esté lento.
 * Una carga normal es secuencial (el acta y después cada comunicación de su huella), así que 2 no le sirve a nadie y
 * duplica lo que un solo usuario retiene.
 */
export const MAXIMO_DE_SUBIDAS_EN_CURSO_POR_USUARIO = 1;

/** `Retry-After` del tope en curso: lo que puede durar la subida en curso, `PLAZO_DE_SUBIDA_MS` (15 s). */
export const REINTENTAR_SUBIDA_EN_CURSO_EN_SEGUNDOS = 15;

export type OpcionesDelLimite = {
  pedidos: number;
  ventanaMs: number;
  /** Hora actual (`relojDelSistema` si no se pasa): fija en los tests. */
  reloj?: Reloj;
  /**
   * Contador de las subidas en curso (T1-317). Sin esto, uno con `MAXIMO_DE_SUBIDAS_EN_CURSO_POR_USUARIO`; los tests
   * lo inyectan para mirar cuántos lugares quedan tomados.
   */
  enCurso?: ContadorEnCurso;
};

export type Turno = { admitido: true } | { admitido: false; reintentarEnSegundos: number };

export type CuentaPorUsuario = CuentaPorVentana & {
  /** Cuenta el pedido si entra en la ventana; si no, dice en cuántos segundos se libera un lugar (y no lo cuenta). */
  tomar(usuarioId: string): Turno;
  /** Usuarios con algún pedido en la ventana, ya descartados los vencidos (para comprobar la cota). */
  usuarios(): number;
};

/**
 * Ventana deslizante por usuario: guarda los instantes de sus pedidos admitidos (a lo sumo `pedidos` por usuario). Las
 * entradas vencidas se descartan al consultar al usuario y, como mucho una vez por ventana, en un barrido de todos que
 * corre dentro de `tomar`: si nadie sube, nada barre. La memoria queda acotada por usuarios × `pedidos` instantes, no por
 * tiempo (ítem c de la revisión de la #323).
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
    devolver(usuarioId) {
      const instantes = porUsuario.get(usuarioId);
      if (!instantes) return;
      instantes.pop();
      if (instantes.length === 0) porUsuario.delete(usuarioId);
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

/** 429 problem+json del tope en curso (T1-317). */
export const demasiadasSubidasEnCurso = (maximo: number) =>
  new ErrorDeDominio({
    codigo: "demasiadas-subidas-en-curso",
    titulo: "Demasiadas subidas del PDF de la constatación en curso",
    estado: 429,
    detalle:
      `Hasta ${maximo} ${maximo === 1 ? "subida" : "subidas"} del acta de constatación o de las constancias de su ` +
      "comunicación en curso por usuario: cada una retiene el reclamo hasta que el almacén responde. Reintentá cuando " +
      "termine la anterior, después de los segundos del encabezado Retry-After.",
  });

/**
 * La regla del gancho `preParsing` para las dos rutas que suben el PDF de la constatación: el tope en curso y la
 * ventana, compartidos por las dos rutas, contados por `request.usuario.id`.
 */
export function reglaDeSubidasDeLaConstatacion(opciones: OpcionesDelLimite): ReglaAntesDeParsear {
  const enCurso = opciones.enCurso ?? crearContadorEnCurso({ maximo: MAXIMO_DE_SUBIDAS_EN_CURSO_POR_USUARIO });
  const cuenta = crearCuentaPorUsuario(opciones);
  return {
    nombre: "subidas de la constatación",
    alcanza: ({ metodo, url }) => subeLaConstatacion(metodo, url),
    topes: [
      topeEnCurso(enCurso, {
        error: () => demasiadasSubidasEnCurso(enCurso.maximo),
        reintentarEnSegundos: REINTENTAR_SUBIDA_EN_CURSO_EN_SEGUNDOS,
      }),
      topePorVentana(cuenta, () => demasiadasSubidasDeLaConstatacion(opciones)),
    ],
  };
}
