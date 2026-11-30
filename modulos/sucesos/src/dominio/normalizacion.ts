// Inicio de los trabajos de restitución y normalización del tramo (T1-28), migrados de la demo (iniciarTrabajos y
// normalizar de servicios/sucesos.ts).
//
// - Técnico 8.3.1 y contrato 7.6.4.5: la hora de inicio de los trabajos cumple el reloj obligatorio de restitución
//   (REQ-SUC-004). Un accidente que interrumpe no se normaliza sin ella: no se restablece lo que no se empezó a restituir.
// - Contrato 7.6.4.1 y técnico 24.3.3: la normalización cumple el reloj objetivo de restablecimiento y guarda la hora
//   real y la duración de la interrupción, que se suma por ramal (REQ-SUC-005).
// - Anexo IV 5.2 y técnico 8.1.7 inc. 2: un suceso con daños en la vía no se normaliza sin el número del boletín de
//   precaución de velocidad o la constancia fundada de que no hace falta (REQ-SUC-033). Vincular la precaución al
//   suceso es lectura propia del anexo («Interpretación: validar con el asesor»).
import { ErrorDeDominio } from "@crm/nucleo";
import { LARGO_MINIMO_DEL_FUNDAMENTO } from "./hechoRelevante.ts";

type ErrorDeCampo = { campo: string; mensaje: string };

const esInstante = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());

const invalido = (titulo: string, errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({ codigo: "validacion", titulo, errores });

/** Problemas de una hora de cumplimiento: inválida, a futuro o anterior a las bases que se le pasan. */
function problemasDeLaHora(
  campo: string,
  hora: Date,
  ahora: Date,
  bases: readonly { desde: Date | null; deQue: string }[],
): ErrorDeCampo[] {
  if (!esInstante(hora)) return [{ campo, mensaje: "No es un instante válido" }];
  if (hora.getTime() > ahora.getTime()) return [{ campo, mensaje: "No puede ser a futuro" }];
  return bases
    .filter((b) => b.desde && hora.getTime() < b.desde.getTime())
    .slice(0, 1)
    .map((b) => ({ campo, mensaje: `No puede ser anterior a ${b.deQue}` }));
}

export type EntradaDeInicioDeTrabajos = { inicioTrabajos: Date; horaConocimiento: Date; ahora: Date };

/**
 * Técnico 8.3.1: la hora en que empezaron los trabajos de restitución. Nunca anterior a la hora de conocimiento (la
 * base del reloj; nadie restituye lo que no sabe) ni a futuro.
 */
export function validarInicioDeTrabajos(e: EntradaDeInicioDeTrabajos): Date {
  const errores = problemasDeLaHora("inicioTrabajos", e.inicioTrabajos, e.ahora, [
    { desde: e.horaConocimiento, deQue: "la hora de conocimiento" },
  ]);
  if (errores.length) throw invalido("La hora de inicio de los trabajos no es válida", errores);
  return e.inicioTrabajos;
}

/** Dato 8 del aviso (técnico anexo 1): metros de vía dañada. Hay daños si registra alguno. */
export const hayDanosEnLaVia = (danosViaM: number | null): boolean => danosViaM !== null && danosViaM > 0;

export type PedidoDePrecaucion = {
  /** Número del boletín de precaución de velocidad emitido (los boletines son de BOL, etapa 2: acá es un dato). */
  boletinDePrecaucion?: string | null;
  /** Constancia fundada de que la vía no exige limitar velocidad o carga. */
  sinPrecaucion?: { fundamento: string } | null;
};

export type Precaucion = { boletin: string | null; fundamento: string | null };

/** Anexo IV 5.2: con daños en la vía, el boletín de precaución o la constancia fundada de que no hace falta. */
export function resolverPrecaucion(danosEnLaVia: boolean, p: PedidoDePrecaucion): Precaucion {
  const boletin = p.boletinDePrecaucion?.trim() || null;
  const conConstancia = p.sinPrecaucion !== null && p.sinPrecaucion !== undefined;
  const fundamento = conConstancia ? (p.sinPrecaucion?.fundamento?.trim() ?? "") : null;
  if (boletin && conConstancia) {
    throw invalido("La precaución de velocidad es una sola", [
      {
        campo: "sinPrecaucion",
        mensaje: "Con un boletín de precaución emitido no va la constancia de que no hace falta",
      },
    ]);
  }
  if (fundamento !== null && fundamento.length < LARGO_MINIMO_DEL_FUNDAMENTO) {
    throw invalido("La constancia de que no hace falta precaución exige un fundamento", [
      {
        campo: "sinPrecaucion.fundamento",
        mensaje: `Explicá por qué la vía no exige limitar velocidad o carga (al menos ${LARGO_MINIMO_DEL_FUNDAMENTO} caracteres)`,
      },
    ]);
  }
  if (danosEnLaVia && !boletin && !fundamento) {
    throw new ErrorDeDominio({
      codigo: "precaucion-faltante",
      titulo: "Un suceso con daños en la vía no se normaliza sin resolver la precaución de velocidad",
      detalle:
        "Anexo IV 5.2: cargá el número del boletín de precaución emitido o la constancia fundada de que no hace falta",
      errores: [
        { campo: "boletinDePrecaucion", mensaje: "Falta el número del boletín de precaución de velocidad" },
        { campo: "sinPrecaucion", mensaje: "O la constancia fundada de que no hace falta" },
      ],
    });
  }
  return { boletin, fundamento };
}

/** Minutos enteros entre dos instantes (la duración de la interrupción, como la calcula la base). */
export const duracionEnMinutos = (desde: Date, hasta: Date): number =>
  Math.floor((hasta.getTime() - desde.getTime()) / 60_000);

export type EntradaDeNormalizacion = PedidoDePrecaucion & {
  normalizadoEn: Date;
  horaSuceso: Date;
  horaConocimiento: Date;
  inicioTrabajos: Date | null;
  /** Corre el reloj de restitución (accidente que interrumpe): el inicio de los trabajos va antes. */
  exigeInicioDeTrabajos: boolean;
  interrumpe: boolean;
  danosEnLaVia: boolean;
  ahora: Date;
};

export type Normalizacion = {
  normalizadoEn: Date;
  /** Del suceso a la normalización, si interrumpió la circulación. */
  interrupcion: { desde: Date; hasta: Date; minutos: number } | null;
  precaucion: Precaucion;
};

export function validarNormalizacion(e: EntradaDeNormalizacion): Normalizacion {
  if (e.exigeInicioDeTrabajos && !e.inicioTrabajos) {
    // Técnico 8.3.1: el reloj obligatorio se cumple con el inicio de los trabajos; sin él, la normalización lo dejaría
    // sin registro.
    throw new ErrorDeDominio({
      codigo: "inicio-de-trabajos-pendiente",
      titulo: "Registrá antes el inicio de los trabajos de restitución",
      estado: 409,
      detalle: "Técnico 8.3.1: el accidente que interrumpe la circulación registra la hora de inicio de los trabajos",
    });
  }
  const errores = problemasDeLaHora("normalizadoEn", e.normalizadoEn, e.ahora, [
    { desde: e.inicioTrabajos, deQue: "el inicio de los trabajos" },
    { desde: e.horaConocimiento, deQue: "la hora de conocimiento" },
  ]);
  if (errores.length) throw invalido("La hora de normalización no es válida", errores);
  const precaucion = resolverPrecaucion(e.danosEnLaVia, e);
  return {
    normalizadoEn: e.normalizadoEn,
    interrupcion: e.interrumpe
      ? { desde: e.horaSuceso, hasta: e.normalizadoEn, minutos: duracionEnMinutos(e.horaSuceso, e.normalizadoEn) }
      : null,
    precaucion,
  };
}
