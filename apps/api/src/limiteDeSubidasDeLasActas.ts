// Límite por usuario de las rutas que suben el PDF del Acta de Toma de Posesión (REQ-PLA-010; T1-466; contrato 5.4.2).
// Es la ventana deslizante de T1-310 (`crearCuentaPorUsuario`) puesta como una regla más del gancho `preParsing` de la
// raíz (topesAntesDeParsear.ts): corre después de la identidad y antes de leer el cuerpo, así que un pedido rechazado no
// se lee, no llega al módulo y no sube nada. El 401 y el 403 de la identidad no cuentan; lo demás sí, aunque el módulo lo
// rechace. La cuenta es en memoria del proceso, con lo que eso implica (ver limiteDeSubidasDeLaConstatacion.ts).
//
// La ventana es propia, no la de la constatación: compartida, cargar un acta le sacaría un lugar a quien constata
// reclamos. No suma un tope en curso: el común de cuerpos grandes (T1-319) ya alcanza a las dos rutas.
import { ErrorDeDominio } from "@crm/nucleo";
import { crearCuentaPorUsuario, type OpcionesDelLimite } from "./limiteDeSubidasDeLaConstatacion.ts";
import { type ReglaAntesDeParsear, topePorVentana } from "./topesAntesDeParsear.ts";

/**
 * Tope por usuario y ventana, compartido por las dos rutas. Una carga completa son 6 subidas: las tres líneas, en la red
 * y en bienes. Con 12 se puede repetir cada una sin esperar. Sin tope, registrar y descartar un acta en bucle deja en el
 * almacén, que no se borra (ADR 0015 y 0017), un PDF del tamaño máximo por vuelta.
 */
export const LIMITE_DE_SUBIDAS_DE_LAS_ACTAS = { pedidos: 12, ventanaMs: 10 * 60_000 } as const;

/** Método y camino (con el prefijo con que registro.ts monta cada módulo) de las rutas que suben el PDF del acta. */
export const RUTAS_QUE_SUBEN_UN_ACTA = [
  "POST /red/actas-de-tdp",
  "POST /bienes/inventarios-iniciales/:id/acta",
] as const;

export type OpcionesDelLimiteDeActas = Omit<OpcionesDelLimite, "enCurso">;

const RUTAS = new Set<string>(RUTAS_QUE_SUBEN_UN_ACTA);

/** ¿El método y el camino (como los registró Fastify) son de una ruta que sube el PDF del acta? */
export const subeUnActa = (metodo: string, url: string | undefined) =>
  url !== undefined && RUTAS.has(`${metodo.toUpperCase()} ${url}`);

/** 429 problem+json del tope (lo responde el manejador de errores de app.ts con `aProblema`). */
const demasiadasSubidasDeActas = ({ pedidos, ventanaMs }: OpcionesDelLimiteDeActas) =>
  new ErrorDeDominio({
    codigo: "demasiadas-subidas-de-actas-de-tdp",
    titulo: "Demasiadas subidas del PDF del Acta de Toma de Posesión",
    estado: 429,
    detalle:
      `Hasta ${pedidos} subidas del Acta de Toma de Posesión por usuario cada ${Math.round(ventanaMs / 1000)} s, ` +
      "sumando la red y los bienes: lo que se sube al almacén no se borra (ADR 0015 y ADR 0017). Reintentá después de " +
      "los segundos del encabezado Retry-After.",
  });

/** La regla del gancho `preParsing` para las dos rutas, contada por `request.usuario.id`. */
export const reglaDeSubidasDeLasActas = (opciones: OpcionesDelLimiteDeActas): ReglaAntesDeParsear => ({
  nombre: "subidas de las actas de toma de posesión",
  alcanza: ({ metodo, url }) => subeUnActa(metodo, url),
  topes: [topePorVentana(crearCuentaPorUsuario(opciones), () => demasiadasSubidasDeActas(opciones))],
});
