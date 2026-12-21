// Relojes de un suceso, migrados de la demo (calcularPlazos de domain/plazos.ts) sobre @crm/plazos: el vencimiento,
// el aviso y el estado los cuenta el reloj de la plataforma con el calendario administrativo (feriados nacionales),
// no un reloj propio. Cada reloj dice de qué artículo sale, desde qué hora corre y qué hito lo cumple.
//
// Ojo con la letra del pliego: el técnico 8.3.1 obliga a INICIAR los trabajos de restitución dentro de las 24 h; el
// contrato 7.6.4.1 pide PROCURAR restablecer la circulación en 24 h. El primero es obligatorio; el segundo, un
// objetivo, y son dos relojes distintos (REQ-SUC-004 y REQ-SUC-005).
import { ErrorDeDominio } from "@crm/nucleo";
import {
  type Calendario,
  crearReloj,
  type EvaluacionReloj,
  evaluarReloj,
  type Plazo,
  type RelojDePlazo,
  type UmbralDeAviso,
} from "@crm/plazos";
import type { Clase } from "./catalogos.ts";
import { MULTAS_DE_REFERENCIA, type ReferenciaDeMulta } from "./penalidades.ts";

/** Obligación contractual, objetivo («procurar») o procedimiento vigente del PRE sin multa propia. */
export type CaracterDelReloj = "obligatorio" | "objetivo" | "procedimiento";

export const CARACTERES_DEL_RELOJ: Record<CaracterDelReloj, string> = {
  obligatorio: "Obligación contractual",
  objetivo: "Objetivo contractual",
  procedimiento: "Procedimiento vigente",
};

export type TipoDeReloj =
  | "restitucion"
  | "restablecimiento"
  | "hecho_relevante"
  | "expediente"
  | "pedido_de_informe"
  | "demanda"
  | "aseguradora"
  | "fuerza_mayor_notificacion"
  | "fuerza_mayor_informe";

export type RelojDelSuceso = {
  /** Único dentro del suceso: el tipo, y para los relojes que se repiten, el id del pedido o la demanda. */
  id: string;
  tipo: TipoDeReloj;
  nombre: string;
  descripcion: string;
  norma: string;
  caracter: CaracterDelReloj;
  /** Qué registro lo cumple. */
  hito: string;
  /** Inicio, vencimiento, aviso y cumplimiento, contados por @crm/plazos. */
  reloj: RelojDePlazo;
  /** Multa del anexo IV a la que se asocia como referencia, o null si no tiene multa propia. */
  multa: ReferenciaDeMulta | null;
};

/**
 * Plazo de aviso de una demanda o reclamo según el convenio con el operador de pasajeros: 48 h corridas (Retiro–
 * Rufino, cl. 7) o 2 días hábiles (Salta y Chaco 2025, cl. 8; Garupá–Encarnación, cl. 10). El catálogo de convenios
 * con el plazo de cada uno está en `dominio/convenios.ts` (T1-32).
 */
export type PlazoDeConvenio = "48_horas_corridas" | "2_dias_habiles";

export type PedidoDeInforme = {
  id: string;
  notificadoEn: Date;
  /** Recepción del descargo firmado (SO-PE-001/07). */
  descargoEn: Date | null;
};

export type Demanda = {
  id: string;
  recibidaEn: Date;
  plazo: PlazoDeConvenio;
  /** Aviso fehaciente al operador con copia de lo recibido. */
  avisoEn: Date | null;
};

export type EntradaDeRelojes = {
  clase: Clase;
  interrumpe: boolean;
  /** Motivos de hecho relevante (motivosDeHechoRelevante): sin motivo no corre el reloj de la cláusula 24.3.1. */
  motivosDeHechoRelevante: readonly string[];
  /** Quien descarta el hecho relevante lo funda; el fundamento queda en la auditoría (capa de aplicación). */
  descarteDeHechoRelevante?: { fundamento: string } | null;
  horaSuceso: Date;
  horaConocimiento: Date;
  inicioTrabajos?: Date | null;
  normalizacion?: Date | null;
  /** Salida de la comunicación del hecho relevante al Concedente y a la CNRT. */
  hechoRelevanteComunicado?: Date | null;
  expedientePresentado?: Date | null;
  pedidosDeInforme?: readonly PedidoDeInforme[];
  demandas?: readonly Demanda[];
  /** Envío del primer parte diario que incluye el suceso. */
  primerParteDiarioEn?: Date | null;
  aseguradoraNotificada?: Date | null;
  /** Presente si el suceso se marcó como posible fuerza mayor. */
  fuerzaMayor?: { notificacionEn: Date | null; informeEn: Date | null } | null;
};

type ErrorDeCampo = { campo: string; mensaje: string };

const horas = (cantidad: number): Plazo => ({ unidad: "horas", cantidad });
const diasHabiles = (cantidad: number, calendario: Calendario): Plazo => ({
  unidad: "dias_habiles",
  cantidad,
  calendario,
});

const esInstante = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());

/** Valida los datos de los relojes y lanza un 422 con todos los problemas juntos. */
function validar(e: EntradaDeRelojes, calendario: Calendario): void {
  const errores: ErrorDeCampo[] = [];
  const instante = (campo: string, valor: Date | null | undefined, opcional: boolean): Date | null => {
    if (valor === null || valor === undefined) {
      if (!opcional) errores.push({ campo, mensaje: "Falta la hora" });
      return null;
    }
    if (!esInstante(valor)) {
      errores.push({ campo, mensaje: "No es un instante válido" });
      return null;
    }
    return valor;
  };
  /** Un cumplimiento nunca es anterior a la base de su reloj. */
  const cumplimiento = (campo: string, valor: Date | null | undefined, base: Date | null, deQue: string) => {
    const en = instante(campo, valor, true);
    if (en && base && en.getTime() < base.getTime())
      errores.push({ campo, mensaje: `No puede ser anterior a ${deQue}` });
  };

  const suceso = instante("horaSuceso", e.horaSuceso, false);
  const conocimiento = instante("horaConocimiento", e.horaConocimiento, false);
  // REQ-SUC-004: la hora de conocimiento nunca es anterior a la del suceso (técnico 8.3.1: «de ocurrido el suceso o
  // de que haya entrado en conocimiento»; se toma la más tardía).
  if (suceso && conocimiento && conocimiento.getTime() < suceso.getTime()) {
    errores.push({
      campo: "horaConocimiento",
      mensaje: "La hora de conocimiento no puede ser anterior a la del suceso",
    });
  }
  // Contrato 1.2.1.15: los «Días Hábiles» del contrato son hábiles administrativos.
  if (calendario?.tipo !== "administrativo") {
    errores.push({ campo: "calendario", mensaje: "Los días hábiles del contrato son administrativos" });
  }
  if (e.descarteDeHechoRelevante && !e.descarteDeHechoRelevante.fundamento?.trim()) {
    errores.push({
      campo: "descarteDeHechoRelevante.fundamento",
      mensaje: "Descartar el hecho relevante exige un fundamento (contrato 24.3.1)",
    });
  }
  cumplimiento("inicioTrabajos", e.inicioTrabajos, conocimiento, "la hora de conocimiento");
  cumplimiento("normalizacion", e.normalizacion, conocimiento, "la hora de conocimiento");
  cumplimiento("hechoRelevanteComunicado", e.hechoRelevanteComunicado, conocimiento, "la hora de conocimiento");
  cumplimiento("expedientePresentado", e.expedientePresentado, suceso, "la hora del suceso");
  /** Los relojes que se repiten se identifican por el id de su pedido o demanda: tiene que existir y no repetirse. */
  const idUnico = (vistos: Set<string>, campo: string, id: unknown) => {
    if (typeof id !== "string" || !id.trim()) errores.push({ campo, mensaje: "Falta el id" });
    else if (vistos.has(id)) errores.push({ campo, mensaje: `El id "${id}" está repetido` });
    else vistos.add(id);
  };
  const pedidos = new Set<string>();
  const demandas = new Set<string>();

  (e.pedidosDeInforme ?? []).forEach((p, i) => {
    idUnico(pedidos, `pedidosDeInforme.${i}.id`, p.id);
    const notificado = instante(`pedidosDeInforme.${i}.notificadoEn`, p.notificadoEn, false);
    cumplimiento(`pedidosDeInforme.${i}.descargoEn`, p.descargoEn, notificado, "la notificación del pedido");
  });
  (e.demandas ?? []).forEach((d, i) => {
    idUnico(demandas, `demandas.${i}.id`, d.id);
    const recibida = instante(`demandas.${i}.recibidaEn`, d.recibidaEn, false);
    if (d.plazo !== "48_horas_corridas" && d.plazo !== "2_dias_habiles") {
      errores.push({ campo: `demandas.${i}.plazo`, mensaje: "El convenio fija 48 h corridas o 2 días hábiles" });
    }
    cumplimiento(`demandas.${i}.avisoEn`, d.avisoEn, recibida, "la recepción de la demanda");
  });
  instante("primerParteDiarioEn", e.primerParteDiarioEn, true);
  instante("aseguradoraNotificada", e.aseguradoraNotificada, true);
  if (e.fuerzaMayor) {
    const notificacion = e.fuerzaMayor.notificacionEn;
    cumplimiento("fuerzaMayor.notificacionEn", notificacion, conocimiento, "la hora de conocimiento");
    if (e.fuerzaMayor.informeEn && !notificacion) {
      errores.push({
        campo: "fuerzaMayor.informeEn",
        mensaje: "El informe de fuerza mayor va después de notificarla (contrato 26.3)",
      });
    } else if (esInstante(notificacion)) {
      cumplimiento("fuerzaMayor.informeEn", e.fuerzaMayor.informeEn, notificacion, "la notificación de fuerza mayor");
    }
  }
  if (errores.length) {
    throw new ErrorDeDominio({
      codigo: "relojes-invalidos",
      titulo: "Los datos de los relojes del suceso no son válidos",
      detalle: "Revisá las horas del suceso y de sus cumplimientos",
      errores,
    });
  }
}

type Definicion = Omit<RelojDelSuceso, "reloj"> & {
  inicio: Date;
  plazo: Plazo;
  umbral?: UmbralDeAviso;
  cumplidoEn: Date | null | undefined;
};

const armar = ({ inicio, plazo, umbral, cumplidoEn, ...resto }: Definicion): RelojDelSuceso => ({
  ...resto,
  reloj: crearReloj({ inicio, plazo, ...(umbral ? { umbral } : {}), cumplidoEn: cumplidoEn ?? null }),
});

/**
 * SO-PE-001 V.1.11 y V.3.4 a V.3.7: el agente responde por escrito dentro de las 48 h de notificado el pedido
 * (formularios /06 y /07), y lo cumple la recepción del descargo firmado. Un reloj por pedido, es decir, por agente.
 * Sin el nombre del agente: es un dato reservado (REQ-SUC-007).
 */
export const relojDePedidoDeInforme = (p: PedidoDeInforme): RelojDelSuceso =>
  armar({
    id: `pedido_de_informe:${p.id}`,
    tipo: "pedido_de_informe",
    nombre: "Descargo del agente",
    descripcion:
      "El agente informa por escrito las circunstancias y causas dentro de las 48 h de notificado el pedido.",
    norma: "SO-PE-001 V.1.11 y V.3.4 a V.3.7; formularios SO-PE-001/06 y /07",
    caracter: "obligatorio",
    hito: "Recibir el descargo firmado (SO-PE-001/07)",
    multa: MULTAS_DE_REFERENCIA.planDeRespuesta,
    inicio: p.notificadoEn,
    plazo: horas(48),
    cumplidoEn: p.descargoEn,
  });

/**
 * Convenios con SOFSE (anexo 4 de los PBCP): avisar en forma fehaciente toda demanda o reclamo en 48 h corridas o 2
 * días hábiles según el convenio (`dominio/convenios.ts`); sin multa del anexo IV, pero sin citación se pierde el
 * reembolso (REQ-SUC-029). Un reloj por demanda; lo cumple el aviso enviado con copia adjunta y constancia.
 */
export const relojDeDemanda = (d: Demanda, calendario: Calendario): RelojDelSuceso =>
  armar({
    id: `demanda:${d.id}`,
    tipo: "demanda",
    nombre: "Avisar la demanda al operador de pasajeros",
    descripcion:
      "Avisar en forma fehaciente al operador toda demanda o reclamo que lo involucre, con copia de lo recibido, y citarlo como tercero. Sin el aviso se pierde el derecho a reembolso.",
    norma: "Convenios con el operador de pasajeros (anexo 4 de los PBCP)",
    caracter: "obligatorio",
    hito: "Enviar el aviso con copia adjunta y constancia",
    multa: null,
    inicio: d.recibidaEn,
    plazo: d.plazo === "48_horas_corridas" ? horas(48) : diasHabiles(2, calendario),
    cumplidoEn: d.avisoEn,
  });

/**
 * Los relojes que corren para un suceso, en un orden estable. Sin umbral explícito avisan al consumir las tres
 * cuartas partes del plazo (umbral por defecto de @crm/plazos, como la demo). Lanza un 422 si los datos no cierran.
 */
export function relojesDelSuceso(e: EntradaDeRelojes, calendario: Calendario): RelojDelSuceso[] {
  validar(e, calendario);
  const conocimiento = e.horaConocimiento;
  const relojes: RelojDelSuceso[] = [];

  if (e.clase === "accidente" && e.interrumpe) {
    // Técnico 8.3.1 y contrato 7.6.4.5: iniciar los trabajos de restitución dentro de las 24 h del suceso o de su
    // conocimiento; la base es el conocimiento y avisa a las 18 h (REQ-SUC-004).
    relojes.push(
      armar({
        id: "restitucion",
        tipo: "restitucion",
        nombre: "Iniciar la restitución",
        descripcion:
          "Iniciar los trabajos para restituir la circulación dentro de las 24 h del suceso o de su conocimiento.",
        norma: "Técnico 8.3.1; contrato 7.6.4.5",
        caracter: "obligatorio",
        hito: "Registrar la hora de inicio de los trabajos",
        multa: MULTAS_DE_REFERENCIA.planDeRespuesta,
        inicio: conocimiento,
        plazo: horas(24),
        umbral: { horasAntes: 6 },
        cumplidoEn: e.inicioTrabajos,
      }),
    );
  }

  if (e.interrumpe) {
    // Contrato 7.6.4.1 y técnico 24.3.3: procurar restablecer la circulación en 24 h. Obligación de medios, sin multa
    // propia (REQ-SUC-005).
    relojes.push(
      armar({
        id: "restablecimiento",
        tipo: "restablecimiento",
        nombre: "Restablecer la circulación",
        descripcion: "Procurar restablecer la circulación dentro de las 24 h del suceso o de su conocimiento.",
        norma: "Contrato 7.6.4.1; técnico 24.3.3",
        caracter: "objetivo",
        hito: "Normalizar el tramo",
        multa: null,
        inicio: conocimiento,
        plazo: horas(24),
        cumplidoEn: e.normalizacion,
      }),
    );
  }

  if (e.motivosDeHechoRelevante.length > 0 && !e.descarteDeHechoRelevante) {
    // Contrato 24.3.1: informar al Concedente y a la CNRT dentro de las 24 h de conocido el hecho; anexo IV 5.5: 100 UP
    // por día de demora (REQ-SUC-006).
    relojes.push(
      armar({
        id: "hecho_relevante",
        tipo: "hecho_relevante",
        nombre: "Informar el hecho relevante",
        descripcion: "Informar al Concedente y a la CNRT dentro de las 24 h de conocido el hecho.",
        norma: "Contrato 24.3.1 y 4.1.1 inc. 20",
        caracter: "obligatorio",
        hito: "Enviar la comunicación de hecho relevante con su constancia",
        multa: MULTAS_DE_REFERENCIA.demoraDeInforme,
        inicio: conocimiento,
        plazo: horas(24),
        cumplidoEn: e.hechoRelevanteComunicado,
      }),
    );
  }

  // Técnico 8.3.2 y 8.3.3; contrato 7.6.4.2; SO-PE-001 V.1.6 a V.1.11: el expediente completo llega a Seguridad
  // Operacional dentro de los 5 DH de ocurrido. Rige también para el incidente, cuyo expediente lleva el informe /05
  // (REQ-SUC-008).
  relojes.push(
    armar({
      id: "expediente",
      tipo: "expediente",
      nombre: "Presentar el expediente",
      descripcion: "Expediente completo, en digital y en papel, a Seguridad Operacional dentro de los 5 días hábiles.",
      norma: "Técnico 8.3.2 y 8.3.3; contrato 7.6.4.2; SO-PE-001 V.1.6 a V.1.11",
      caracter: "obligatorio",
      hito: "Presentar el expediente completo",
      multa: MULTAS_DE_REFERENCIA.planDeRespuesta,
      inicio: e.horaSuceso,
      plazo: diasHabiles(5, calendario),
      cumplidoEn: e.expedientePresentado,
    }),
  );

  for (const p of e.pedidosDeInforme ?? []) relojes.push(relojDePedidoDeInforme(p));

  for (const d of e.demandas ?? []) relojes.push(relojDeDemanda(d, calendario));

  if (e.clase === "accidente" && e.primerParteDiarioEn) {
    // SO-PE-001 V.6 y SO-001 IV.4.6: la Jefatura de Seguros notifica el siniestro dentro de las 24 h de recibido el
    // parte diario; no corre hasta que sale el primer parte que incluye el suceso (REQ-SUC-030).
    const parte = e.primerParteDiarioEn;
    const notificada = e.aseguradoraNotificada;
    relojes.push(
      armar({
        id: "aseguradora",
        tipo: "aseguradora",
        nombre: "Denunciar el siniestro a la aseguradora",
        descripcion:
          "La Jefatura de Seguros notifica el siniestro a la aseguradora dentro de las 24 h del parte diario.",
        norma: "SO-PE-001 V.6; SO-001 IV.4.6",
        caracter: "procedimiento",
        hito: "Enviar la denuncia del siniestro con su constancia",
        multa: null,
        inicio: parte,
        plazo: horas(24),
        // Una denuncia hecha antes del parte ya cumple: se cuenta como hecha al salir el parte.
        cumplidoEn: notificada && notificada.getTime() < parte.getTime() ? parte : notificada,
      }),
    );
  }

  if (e.fuerzaMayor) {
    // Contrato 26.2 y 26.3; anexo IV 6: notificar la fuerza mayor dentro de los 10 DH de ocurrida o conocida y, dentro
    // de los 10 DH siguientes, presentar el informe con las pruebas; sin ellos se pierde la eximición (REQ-SUC-031).
    const { notificacionEn, informeEn } = e.fuerzaMayor;
    relojes.push(
      armar({
        id: "fuerza_mayor_notificacion",
        tipo: "fuerza_mayor_notificacion",
        nombre: "Notificar la fuerza mayor",
        descripcion:
          "Notificar al Concedente la fuerza mayor dentro de los 10 días hábiles de conocida; sin la notificación se pierde la eximición.",
        norma: "Contrato 26.2; anexo IV 6",
        caracter: "obligatorio",
        hito: "Enviar la notificación de fuerza mayor con su constancia",
        multa: null,
        inicio: conocimiento,
        plazo: diasHabiles(10, calendario),
        cumplidoEn: notificacionEn,
      }),
    );
    if (notificacionEn) {
      relojes.push(
        armar({
          id: "fuerza_mayor_informe",
          tipo: "fuerza_mayor_informe",
          nombre: "Presentar el informe de fuerza mayor",
          descripcion:
            "Presentar el informe de circunstancias, consecuencias y medidas, con las pruebas, dentro de los 10 días hábiles de la notificación; sin él se pierde la eximición.",
          norma: "Contrato 26.3; anexo IV 6",
          caracter: "obligatorio",
          hito: "Enviar el informe con los documentos y evidencias del expediente",
          multa: null,
          inicio: notificacionEn,
          plazo: diasHabiles(10, calendario),
          cumplidoEn: informeEn,
        }),
      );
    }
  }

  return relojes;
}

/**
 * El estado de @crm/plazos, con el cumplimiento fuera de plazo separado («cumplido tarde») y el cumplimiento «a
 * validar»: un envío retroactivo del hecho relevante con la evidencia de cada destino, que no está cumplido ni vencido
 * hasta que lo valide otro usuario (T1-172, revisión de la PR #384; contrato 24.3.1). Solo lo da el tablero.
 */
export type EstadoDelReloj = "en_curso" | "por_vencer" | "vencido" | "cumplido" | "cumplido_tarde" | "a_validar";

export const ESTADOS_DEL_RELOJ: Record<EstadoDelReloj, string> = {
  en_curso: "En curso",
  por_vencer: "Por vencer",
  vencido: "Vencido",
  cumplido: "Cumplido",
  cumplido_tarde: "Cumplido tarde",
  a_validar: "A validar",
};

export type EvaluacionDelReloj = Omit<EvaluacionReloj, "estado"> & {
  estado: EstadoDelReloj;
  /** Cuánto pasó del vencimiento: hasta ahora si está vencido, hasta el cumplimiento si se cumplió tarde. */
  retrasoMs: number | null;
};

export function evaluarRelojDelSuceso(r: RelojDelSuceso, ahora: Date): EvaluacionDelReloj {
  const evaluacion = evaluarReloj(r.reloj, ahora);
  const vence = r.reloj.vencimiento.getTime();
  if (evaluacion.estado === "cumplido" && evaluacion.aTiempo === false) {
    const cumplido = r.reloj.cumplidoEn?.getTime() ?? vence;
    return { ...evaluacion, estado: "cumplido_tarde", retrasoMs: cumplido - vence };
  }
  if (evaluacion.estado === "vencido") return { ...evaluacion, retrasoMs: -(evaluacion.restanteMs ?? 0) };
  return { ...evaluacion, retrasoMs: null };
}

/** Los relojes de 24 h del suceso: iniciar la restitución, procurar restablecer e informar el hecho relevante. */
export const RELOJES_DE_24_HORAS = [
  "restitucion",
  "restablecimiento",
  "hecho_relevante",
] as const satisfies readonly TipoDeReloj[];

export type AlertaDeReloj = "por_vencer" | "vencido";

/** Horas antes del vencimiento en que avisa un reloj de 24 h: a la hora 18 (REQ-SUC-004 y REQ-SUC-006). */
export const HORAS_DE_AVISO_DE_24_HORAS = 6;

/**
 * Qué alerta corresponde a un reloj de 24 h abierto: «por vencer» desde 6 h antes del vencimiento (la hora 18, como la
 * restitución, técnico 8.3.1, y el hecho relevante, contrato 24.3.1) y «vencido» pasado el vencimiento; null si
 * todavía no avisa. Igual que `evaluarReloj` de @crm/plazos con `{ horasAntes: 6 }`.
 */
export function alertaDeRelojDe24Horas(r: { vence: Date }, ahora: Date): AlertaDeReloj | null {
  const restante = r.vence.getTime() - ahora.getTime();
  if (restante < 0) return "vencido";
  return restante <= HORAS_DE_AVISO_DE_24_HORAS * 3_600_000 ? "por_vencer" : null;
}
