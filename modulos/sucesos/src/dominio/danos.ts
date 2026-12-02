// Daños de terceros y arrollamientos (T1-31; REQ-SUC-026 y REQ-SUC-027). Reglas puras: los casos de uso de
// `aplicacion/danos.ts` y `aplicacion/arrollamientos.ts` las aplican dentro de la transacción.
//
// - Contrato 9.3.3 a 9.3.5: el concesionario asume la pérdida o destrucción de los bienes desde la toma de posesión,
//   incluso por hechos de terceros (vandalismo, robo, protesta social, accidentes de tránsito), y los reconstruye; la
//   producción del daño es incumplimiento sancionable (cláusula 25). Se registran los bienes afectados por ramal y km,
//   los recursos y costos por área de la planilla SO-PE-001/04 (base del reclamo al tercero o a la aseguradora; SO-PE-001
//   V.1.3.9) y el estado de la reconstrucción hasta su cierre.
// - CCT LF art. 34 y CCT UF (anexo 4 de los PBCP; Res. SRT 558/2009 y 65/2011): un arrollamiento con el conductor
//   identificado abre su seguimiento (evaluación psicofísica y entrevistas mensuales), que lleva el módulo de personal.
//   «Interpretación: validar con el asesor»: el conductor está identificado cuando se conoce su legajo, que es lo que
//   necesita personal para seguirlo.
import { ErrorDeDominio } from "@crm/nucleo";
import { esArrollamiento } from "./derivacion.ts";

/** SO-PE-001/04 (planilla de utilización de recursos): las áreas por las que se cargan los costos. */
export const AREAS_DE_LA_PLANILLA = [
  "infraestructura",
  "transporte_y_up",
  "material_rodante",
  "personal",
  "costos_indirectos",
] as const;
export type AreaDeLaPlanilla = (typeof AREAS_DE_LA_PLANILLA)[number];

/** Contrato 9.3.3: los bienes que el concesionario reconstruye. */
export const TIPOS_DE_BIEN = [
  "via",
  "obra_de_arte",
  "senalamiento",
  "paso_a_nivel",
  "comunicaciones",
  "edificio",
  "cerco",
  "material_rodante",
  "otro",
] as const;
export type TipoDeBien = (typeof TIPOS_DE_BIEN)[number];

/** Estado de la reconstrucción del bien dañado (contrato 9.3.3): solo avanza. */
export const ESTADOS_DE_RECONSTRUCCION = ["pendiente", "en_curso", "cerrada"] as const;
export type EstadoDeReconstruccion = (typeof ESTADOS_DE_RECONSTRUCCION)[number];

type Error = { campo: string; mensaje: string };

const lleno = (valor: string | null | undefined): valor is string => typeof valor === "string" && valor.trim() !== "";

function siHayErrores(errores: Error[], codigo: string, titulo: string): void {
  if (errores.length) throw new ErrorDeDominio({ codigo, titulo, errores });
}

/** Contrato 9.3.3: el daño por terceros es de un suceso con terceros (vandalismo, robo, accidente de tránsito…). */
export function validarDanoDeTerceros(dano: { conTerceros: boolean; descripcion: string }): void {
  if (!dano.conTerceros) {
    throw new ErrorDeDominio({
      codigo: "dano-sin-terceros",
      titulo: "El suceso no involucra a terceros",
      detalle: "Un daño por terceros se registra en un suceso con terceros (contrato 9.3.3): reclasificalo primero",
    });
  }
  siHayErrores(
    lleno(dano.descripcion) ? [] : [{ campo: "descripcion", mensaje: "Describí el daño" }],
    "validacion",
    "El daño no es válido",
  );
}

export type BienAfectado = { tipo: TipoDeBien; descripcion: string; ramal: string; km: number };

/** REQ-SUC-027: cada bien afectado, con su ubicación por ramal y km (la ubicación es siempre ramal y km). */
export function validarBienAfectado(bien: BienAfectado): void {
  const errores: Error[] = [];
  if (!lleno(bien.descripcion)) errores.push({ campo: "descripcion", mensaje: "Describí el bien afectado" });
  if (!lleno(bien.ramal)) errores.push({ campo: "ramal", mensaje: "Falta el ramal" });
  if (!Number.isFinite(bien.km) || bien.km < 0) errores.push({ campo: "km", mensaje: "El km no es válido" });
  siHayErrores(errores, "validacion", "El bien afectado no es válido");
}

export type CostoDeLaPlanilla = {
  area: AreaDeLaPlanilla;
  rubro: string;
  /** Hasta tres decimales (m, HH, HM, litros…). */
  cantidad: number;
  unidad: string;
  /** Pesos con hasta dos decimales, como texto (nunca coma flotante). */
  precioUnitario: string;
};

const PRECIO = /^\d{1,12}(\.\d{1,2})?$/;

/** Centavos que ya no caben en `numeric(16, 2)`. */
const TOPE_DEL_TOTAL = 10n ** 16n;

/** SO-PE-001/04: cada renglón con área, rubro, cantidad, unidad y precio unitario. */
export function validarCosto(costo: CostoDeLaPlanilla): void {
  const errores: Error[] = [];
  if (!lleno(costo.rubro)) errores.push({ campo: "rubro", mensaje: "Falta el rubro" });
  const milesimos = costo.cantidad * 1000;
  if (!(costo.cantidad > 0) || Math.abs(milesimos - Math.round(milesimos)) > 1e-6) {
    errores.push({ campo: "cantidad", mensaje: "La cantidad es positiva, con hasta tres decimales" });
  }
  if (!lleno(costo.unidad)) errores.push({ campo: "unidad", mensaje: "Falta la unidad" });
  if (!PRECIO.test(costo.precioUnitario)) {
    errores.push({ campo: "precioUnitario", mensaje: "El precio unitario es un importe con hasta dos decimales" });
  }
  // El total entra en la columna de la base (numeric(16, 2)): un importe que no cabe es un error de carga, no un 500.
  if (!errores.length && centavos(totalDelCosto(costo.cantidad, costo.precioUnitario)) >= TOPE_DEL_TOTAL) {
    errores.push({ campo: "cantidad", mensaje: "El total del renglón supera el máximo admitido" });
  }
  siHayErrores(errores, "validacion", "El costo no es válido");
}

/** Importe en centavos de un texto con hasta dos decimales. */
const centavos = (importe: string): bigint => {
  const [entero = "0", decimales = ""] = importe.split(".");
  return BigInt(entero) * 100n + BigInt(decimales.padEnd(2, "0"));
};

/** Centavos como importe con dos decimales. */
export const importe = (cents: bigint): string => {
  const signo = cents < 0n ? "-" : "";
  const abs = cents < 0n ? -cents : cents;
  return `${signo}${abs / 100n}.${(abs % 100n).toString().padStart(2, "0")}`;
};

/**
 * Total del renglón: cantidad por precio unitario, redondeado al centavo (mitad hacia arriba, como `round` de
 * PostgreSQL con importes positivos). En enteros, sin coma flotante.
 */
export function totalDelCosto(cantidad: number, precioUnitario: string): string {
  const milesimos = BigInt(Math.round(cantidad * 1000));
  const producto = milesimos * centavos(precioUnitario);
  return importe((producto + 500n) / 1000n);
}

/** Suma de importes con dos decimales. */
export const sumar = (importes: readonly string[]): string => importe(importes.reduce((t, i) => t + centavos(i), 0n));

/**
 * REQ-SUC-027 (SO-PE-001/04): la planilla se firma con al menos un costo y con el inicio y el fin de los trabajos, que
 * no son anteriores al suceso ni posteriores a la firma, y el fin no es anterior al inicio.
 */
export function validarFirmaDeLaPlanilla(
  planilla: { costos: number; inicio: Date; fin: Date },
  contexto: { horaSuceso: Date; ahora: Date },
): void {
  const errores: Error[] = [];
  if (planilla.costos === 0) {
    errores.push({ campo: "costos", mensaje: "Cargá al menos un costo de la planilla /04 antes de firmarla" });
  }
  if (planilla.inicio < contexto.horaSuceso || planilla.inicio > contexto.ahora) {
    errores.push({ campo: "inicio", mensaje: "El inicio de los trabajos va entre el suceso y ahora" });
  }
  if (planilla.fin > contexto.ahora) {
    errores.push({ campo: "fin", mensaje: "El fin de los trabajos no puede ser a futuro" });
  } else if (planilla.fin < planilla.inicio) {
    errores.push({ campo: "fin", mensaje: "El fin de los trabajos no puede ser anterior al inicio" });
  }
  siHayErrores(errores, "planilla-incompleta", "La planilla /04 no se puede firmar");
}

const ORDEN: Record<EstadoDeReconstruccion, number> = { pendiente: 0, en_curso: 1, cerrada: 2 };

/**
 * Contrato 9.3.3: la reconstrucción solo avanza (pendiente → en curso → cerrada). Se cierra con los bienes afectados
 * cargados y la planilla /04 firmada: los costos quedan cuantificados para el reclamo.
 */
export function validarAvanceDeReconstruccion(
  actual: EstadoDeReconstruccion,
  nuevo: EstadoDeReconstruccion,
  dano: { bienes: number; planillaFirmada: boolean },
): void {
  if (ORDEN[nuevo] <= ORDEN[actual]) {
    throw new ErrorDeDominio({
      codigo: "conflicto",
      titulo: "La reconstrucción no vuelve atrás",
      estado: 409,
      detalle: `Está ${actual.replace("_", " ")}`,
    });
  }
  if (nuevo !== "cerrada") return;
  const errores: Error[] = [];
  if (dano.bienes === 0) errores.push({ campo: "bienes", mensaje: "Cargá los bienes afectados por ramal y km" });
  if (!dano.planillaFirmada) errores.push({ campo: "planilla", mensaje: "Firmá la planilla /04 con los costos" });
  siHayErrores(errores, "reconstruccion-incompleta", "La reconstrucción no se puede cerrar");
}

/**
 * REQ-SUC-026 (CCT LF art. 34): una colisión con una persona del lado del conductor, con su legajo conocido, abre el
 * seguimiento del conductor en el módulo de personal.
 */
export function abreArrollamiento(s: {
  categoria: string;
  subtipo: string | null;
  legajoDelConductor: string | null;
}): boolean {
  return lleno(s.legajoDelConductor) && esArrollamiento(s.categoria, s.subtipo);
}
