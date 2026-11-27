// Reglas puras del relevamiento de los bienes transferidos para el informe conjunto de la transición (REQ-BIE-003).
// Contrato 6.1.1: durante la transición, el concesionario, la CNRT y BCyL relevan juntos la existencia y el estado de
// los bienes transferidos; contrato 6.1.4 a 6.1.6: con los contratos y gravámenes que pesan sobre ellos; contrato
// 5.2.1 inc. 1 y PBCG 3.2.2.2: el informe se hace dentro de la transición, hasta 120 días desde la firma del contrato.
import { ErrorDeDominio } from "@crm/nucleo";
import { crearReloj, type EstadoReloj, evaluarReloj, finDelDiaAR, type RelojDePlazo } from "@crm/plazos";
import { type ErrorDeCampo, fechaValida } from "./bienes.ts";

/** Contrato 6.1.1: la existencia de cada bien transferido. Sin relevamiento cargado, el bien está «no relevado». */
export const EXISTENCIAS = ["verificada", "faltante", "no_relevada"] as const;

export type Existencia = (typeof EXISTENCIAS)[number];

/** Contrato 6.1.6: los contratos (alquileres, permisos, servidumbres) y los gravámenes que pesan sobre el bien. */
export const TIPOS_DE_CARGA = ["contrato", "gravamen"] as const;

export type TipoDeCarga = (typeof TIPOS_DE_CARGA)[number];

export type ContratoOGravamen = { tipo: TipoDeCarga; descripcion: string; referencia: string | null };

/** El relevamiento de un bien tal como queda guardado. */
export type DatosDeRelevamiento = {
  existencia: Existencia;
  estadoFisico: string | null;
  estadoJuridico: string | null;
  contratosYGravamenes: ContratoOGravamen[];
  /** AAAA-MM-DD del relevamiento. */
  fecha: string | null;
  /** Quién relevó (persona y organismo: concesionario, CNRT o BCyL). */
  responsable: string | null;
};

/** Lo que llega de una carga: cualquier campo puede faltar; la validación los informa todos juntos. */
export type EntradaDeRelevamiento = {
  existencia?: string | null;
  estadoFisico?: string | null;
  estadoJuridico?: string | null;
  contratosYGravamenes?: { tipo?: string | null; descripcion?: string | null; referencia?: string | null }[] | null;
  fecha?: string | null;
  responsable?: string | null;
};

const MAXIMO_DE_CARGAS = 200;

const esExistencia = (valor: string): valor is Existencia => (EXISTENCIAS as readonly string[]).includes(valor);
const esTipoDeCarga = (valor: string): valor is TipoDeCarga => (TIPOS_DE_CARGA as readonly string[]).includes(valor);
const texto = (valor: string | null | undefined) =>
  valor === null || valor === undefined ? null : valor.trim() || null;

/**
 * Valida un relevamiento y devuelve sus datos normalizados, o un 422 `relevamiento-invalido` con todas las faltas
 * juntas. Un bien verificado lleva su estado físico y jurídico (contrato 6.1.1 y 6.1.4); uno verificado o faltante, la
 * fecha y el responsable del relevamiento. La fecha no puede ser posterior a `hoy` (AAAA-MM-DD, hora argentina).
 */
export function validarRelevamiento(entrada: EntradaDeRelevamiento, hoy: string): DatosDeRelevamiento {
  const errores: ErrorDeCampo[] = [];
  const existencia = entrada.existencia ?? null;
  if (existencia === null || !esExistencia(existencia)) {
    errores.push({ campo: "existencia", mensaje: "Verificada, faltante o no relevada (contrato 6.1.1)" });
  }
  const estadoFisico = texto(entrada.estadoFisico);
  const estadoJuridico = texto(entrada.estadoJuridico);
  const responsable = texto(entrada.responsable);
  const fecha = entrada.fecha ?? null;
  const relevado = existencia === "verificada" || existencia === "faltante";

  if (existencia === "verificada") {
    if (estadoFisico === null) errores.push({ campo: "estadoFisico", mensaje: "Estado físico del bien (6.1.1)" });
    if (estadoJuridico === null) errores.push({ campo: "estadoJuridico", mensaje: "Estado jurídico del bien (6.1.4)" });
  }
  if (estadoFisico !== null && estadoFisico.length > 4000)
    errores.push({ campo: "estadoFisico", mensaje: "Hasta 4000 caracteres" });
  if (estadoJuridico !== null && estadoJuridico.length > 4000)
    errores.push({ campo: "estadoJuridico", mensaje: "Hasta 4000 caracteres" });

  if (fecha !== null && !fechaValida(fecha)) {
    errores.push({ campo: "fecha", mensaje: "Fecha AAAA-MM-DD" });
  } else if (fecha !== null && fecha > hoy) {
    errores.push({ campo: "fecha", mensaje: "El relevamiento no puede tener fecha futura" });
  } else if (fecha === null && relevado) {
    errores.push({ campo: "fecha", mensaje: "Fecha del relevamiento" });
  }
  if (responsable === null && relevado) {
    errores.push({ campo: "responsable", mensaje: "Responsable del relevamiento" });
  } else if (responsable !== null && responsable.length > 300) {
    errores.push({ campo: "responsable", mensaje: "Hasta 300 caracteres" });
  }

  const cargas: ContratoOGravamen[] = [];
  const pedidas = entrada.contratosYGravamenes ?? [];
  if (pedidas.length > MAXIMO_DE_CARGAS) {
    errores.push({ campo: "contratosYGravamenes", mensaje: `Hasta ${MAXIMO_DE_CARGAS} contratos y gravámenes` });
  }
  pedidas.slice(0, MAXIMO_DE_CARGAS).forEach((carga, i) => {
    const tipo = carga.tipo ?? null;
    const descripcion = texto(carga.descripcion);
    const referencia = texto(carga.referencia);
    if (tipo === null || !esTipoDeCarga(tipo)) {
      errores.push({ campo: `contratosYGravamenes/${i}/tipo`, mensaje: "Contrato o gravamen (contrato 6.1.6)" });
    }
    if (descripcion === null || descripcion.length > 2000) {
      errores.push({ campo: `contratosYGravamenes/${i}/descripcion`, mensaje: "Qué contrato o gravamen es" });
    }
    if (referencia !== null && referencia.length > 500) {
      errores.push({ campo: `contratosYGravamenes/${i}/referencia`, mensaje: "Hasta 500 caracteres" });
    }
    if (tipo !== null && esTipoDeCarga(tipo) && descripcion !== null) cargas.push({ tipo, descripcion, referencia });
  });

  if (errores.length > 0 || existencia === null || !esExistencia(existencia)) {
    throw new ErrorDeDominio({
      codigo: "relevamiento-invalido",
      titulo: "El relevamiento no está completo",
      estado: 422,
      detalle: "Revisá los campos marcados",
      errores,
    });
  }
  return { existencia, estadoFisico, estadoJuridico, contratosYGravamenes: cargas, fecha, responsable };
}

/** Contrato 1.1.1.21 y 6.1.1: el informe conjunto releva los bienes transferidos, no los de las otras clases. */
export function exigirBienTransferido(clase: string, bienId: string): void {
  if (clase !== "transferido") {
    throw new ErrorDeDominio({
      codigo: "bien-no-transferido",
      titulo: "El bien no es transferido",
      estado: 422,
      detalle: `El bien ${bienId} no es un bien transferido: el informe conjunto releva solo los transferidos (6.1.1)`,
      errores: [{ campo: "bienId", mensaje: "Bien de la clase transferido" }],
    });
  }
}

/** PBCG 3.2.2.2 y contrato 5.2.1 inc. 1: el informe conjunto se hace dentro de los 120 días desde la firma. */
export const DIAS_DEL_INFORME_CONJUNTO = 120;

/** Cuántos días antes del vencimiento empieza a avisar el reloj (criterio de T1-44). */
export const AVISO_DEL_INFORME_CONJUNTO_DIAS = 30;

/**
 * Reloj del informe conjunto: corre desde la firma del contrato (AAAA-MM-DD) y vence al final del día 120, en días
 * corridos y hora argentina (`@crm/plazos`); avisa desde 30 días antes del vencimiento. Lo cumple el cierre del informe
 * (T1-76): hasta entonces nunca está cumplido.
 */
export function relojDelInformeConjunto(firmaDelContrato: string): RelojDePlazo {
  return crearReloj({
    inicio: finDelDiaAR(firmaDelContrato),
    plazo: { unidad: "dias_corridos", cantidad: DIAS_DEL_INFORME_CONJUNTO },
    umbral: { horasAntes: AVISO_DEL_INFORME_CONJUNTO_DIAS * 24 },
  });
}

export type EstadoDelInformeConjunto = { estado: EstadoReloj; vence: Date; avisoDesde: Date };

export function estadoDelInformeConjunto(firmaDelContrato: string, ahora: Date): EstadoDelInformeConjunto {
  const reloj = relojDelInformeConjunto(firmaDelContrato);
  return { estado: evaluarReloj(reloj, ahora).estado, vence: reloj.vencimiento, avisoDesde: reloj.avisoDesde };
}
