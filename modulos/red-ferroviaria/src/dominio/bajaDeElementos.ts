// Dar de baja una estación, un paso a nivel, una obra de arte o un segmento de capa mal cargado (T1-514; REQ-RED-004 y
// REQ-RED-007; circular 5, C62). Reglas puras, sin base.
//
// Contrato 5.4.2 y 9.6.7: hasta el Acta de TdP, lo que se cargó por error se saca con su motivo. Lo que tiene un acto del
// Concedente no es un error de carga, y lo que otros registros nombran no se saca sin ver qué pasa con ellos.
import { conflicto, ErrorDeDominio } from "@crm/nucleo";
import type { TipoDeElementoDadoDeBaja } from "../contratos.ts";
import type { ErrorDeCampo, FechaCivil } from "./vigencia.ts";

const NOMBRE: Record<TipoDeElementoDadoDeBaja, string> = {
  estacion: "La estación",
  "paso-a-nivel": "El paso a nivel",
  "obra-de-arte": "La obra de arte",
  "segmento-de-capa": "El segmento de capa",
};

/** El recurso del cambio que lo respalda y lo que va en `tipo` después de `baja-de-`. */
export const recursoDelElemento = (tipo: TipoDeElementoDadoDeBaja) => (tipo === "segmento-de-capa" ? "segmento" : tipo);

/** Algo que se registró sobre el elemento e impide sacarlo, con cuántos hay. */
export type Dependencia =
  | { que: "acto"; cambioId: string; fecha: FechaCivil }
  | {
      que:
        | "condicion-legal"
        | "accion-legal"
        | "autoridad-vial"
        | "senal-colocada"
        | "baja-con-fecha"
        | "inspeccion"
        | "activo-vinculado";
      cantidad: number;
    };

const RAZON: Record<Exclude<Dependencia["que"], "acto">, { campo: string; mensaje: string }> = {
  "condicion-legal": {
    campo: "condicion-legal",
    mensaje: "tiene su condición legal: si también se cargó mal, primero se corrige a «sin dato»",
  },
  "accion-legal": { campo: "acciones-legales", mensaje: "tiene acciones legales registradas" },
  "autoridad-vial": { campo: "autoridad-vial", mensaje: "tiene su autoridad vial" },
  "senal-colocada": { campo: "senales-colocadas", mensaje: "tiene señales que colocó el concesionario" },
  "baja-con-fecha": {
    campo: "vigenteHasta",
    mensaje: "tiene su baja con fecha: existió y se cerró, y sigue contando para los días de antes",
  },
  inspeccion: { campo: "calificaciones", mensaje: "tiene calificaciones de una inspección" },
  "activo-vinculado": { campo: "activos", mensaje: "tiene otros activos vinculados" },
};

/**
 * Lo que impide la baja, con cada cosa en `errores`. Ni el texto del acto ni ningún nombre: son texto libre y pueden nombrar
 * a una persona.
 */
export const elementoConDependencias = (
  tipo: TipoDeElementoDadoDeBaja,
  id: string,
  dependencias: readonly Dependencia[],
) =>
  new ErrorDeDominio({
    codigo: "elemento-con-dependencias",
    titulo: "El elemento tiene un acto o registros que dependen de él",
    estado: 409,
    detalle:
      `${NOMBRE[tipo]} ${id} no se da de baja como un error de carga: tiene un acto del Concedente o de él dependen otros ` +
      "registros. Lo que lo impide va en `errores`",
    errores: dependencias.map((d) =>
      d.que === "acto"
        ? { campo: `cambios/${d.cambioId}`, mensaje: `tiene un acto del Concedente, del ${d.fecha}` }
        : { campo: RAZON[d.que].campo, mensaje: `${RAZON[d.que].mensaje} (${d.cantidad})` },
    ),
  });

export const elementoYaDadoDeBaja = (tipo: TipoDeElementoDadoDeBaja, id: string) =>
  conflicto(`${NOMBRE[tipo]} ${id} ya se dio de baja por mal cargado`);

/** El nombre de una estación es único en su ramal y es de `plataforma/red`: el de una dada de baja sigue ocupado. */
export const nombreDeEstacionDadaDeBaja = (nombre: string, ramal: string, id: string) =>
  conflicto(
    `La estación ${nombre} del ramal ${ramal} se dio de baja por mal cargada (es la ${id}): no se puede volver a cargar ` +
      "otra con ese mismo nombre en el ramal",
  );

/** La que se corrigió y después se dio de baja, nombrada como antes y en su km: es la misma, no otra. */
export const estacionDadaDeBajaConOtroNombre = (
  punto: { ramal: string; nombre: string; km: number },
  deBaja: { id: string; nombre: string },
) =>
  conflicto(
    `La estación ${punto.nombre} del km ${punto.km} del ramal ${punto.ramal} se dio de baja por mal cargada (es la ` +
      `${deBaja.id}, que por una corrección se llamaba ${deBaja.nombre}): no se puede volver a cargar ahí con ese nombre`,
  );

// Contrato 9.2.1.1: la clase que se mantiene es la del anexo III. Corregir la planilla para que diga lo que dice el anexo no
// la cambia, y el acto que se cita es el que aprobó el pliego. Interpretación: validar con el asesor.
export const EXIGIDA_SIN_ACTO: ErrorDeCampo = {
  campo: "acto",
  mensaje:
    "El segmento tiene la Clase de Vía exigida: no se saca sin un acto de la AC, aunque esté mal cargado. Si se cargó " +
    "distinto de lo que dice el anexo III, va el acto que aprobó el pliego, con la página y la fila del anexo, y su fecha",
};

/** El detalle de la fila de un listado de capas con segmentos dados de baja, todos o algunos. */
export const segmentosDadosDeBaja = (segmentos: readonly { segmentoId: string; capa: string }[], todos: boolean) => {
  const cuales = segmentos.map((s) => `${s.capa} (${s.segmentoId})`).join(", ");
  return (
    `${todos ? "Todos los segmentos" : "Una parte de los segmentos"} de esta fila se dieron de baja por mal cargados: ` +
    `${cuales}. Repetir la importación no los trae de vuelta`
  );
};

/**
 * El detalle de una fila que se carga donde se dio de baja uno: puede ser el correcto o el mismo error, que vuelve por otra
 * fila. No lleva el motivo ni quién lo sacó.
 */
export const lugarConDadosDeBaja = (tipo: "paso-a-nivel" | "obra-de-arte", ids: readonly string[]) => {
  const que = tipo === "paso-a-nivel" ? "un paso a nivel" : "una obra de arte";
  return (
    `En ese km del ramal se dio de baja ${que} por mal cargado (${ids.join(", ")}). Esta fila se cargó como otro ` +
    "elemento: revisá que no sea el mismo error"
  );
};

/** El detalle de la fila en el informe de la carga: siempre el mismo, sin el motivo, para que repetir dé el mismo informe. */
export const filaDadaDeBaja = (que: string, id: string) =>
  `${que} de esta fila (${id}) se dio de baja por mal cargado: repetir la importación no lo trae de vuelta`;
