// Cuántas evidencias se pueden cargar (T2-119; REQ-ACC-020). El almacén es COMPLIANCE y lo que se sube no se borra (ADR 0002):
// sin un tope, un usuario con permiso de escribir podría llenarlo. El pliego no fija números: son de operación. Lógica pura;
// el conteo y el candado son de `../aplicacion/evidencias.ts`.
import { ErrorDeDominio } from "@crm/nucleo";

const HORA = 60 * 60 * 1000;
const DIA = 24 * HORA;

/** Hasta `cargas` dentro de los últimos `ventanaMs`. */
export type Limite = { cargas: number; ventanaMs: number };

export type LimitesDeCargas = {
  /** De una persona, en cualquier operador. */
  porPersona: Limite;
  /** De todas las personas que cargan sobre una empresa operadora, en todas sus líneas y unidades. */
  porOperador: Limite;
  /** Con alguno de los otros dos alcanzado: lo que todavía se admite para renovar una misma condición, o para una acreditación nueva. */
  porRenovacion: Limite;
};

/**
 * - Persona: 100 por hora son las tres evidencias de una formación de 30 unidades, de una sentada. Es el tope de las fotos de
 *   bienes (T1-273).
 * - Operador: 1000 cada 30 días son las de unas 300 unidades por mes. Lleva ventana, y no un total de por vida, porque un
 *   operador circula durante años y un total terminaría por frenarlo del todo.
 * - Renovación: 3 por día alcanzan para corregir un archivo mal elegido.
 */
export const LIMITES_DE_CARGAS: LimitesDeCargas = {
  porPersona: { cargas: 100, ventanaMs: HORA },
  porOperador: { cargas: 1000, ventanaMs: 30 * DIA },
  porRenovacion: { cargas: 3, ventanaMs: DIA },
};

/**
 * Milisegundos hasta que haya lugar para una carga más, o 0 si ya hay. `enesima` es la fecha de la carga número
 * `limite.cargas` contando desde la más nueva (`null`, no hay tantas): cuando sale de la ventana, se libera un lugar.
 */
export const esperaDe = (enesima: Date | null, { ventanaMs }: Limite, ahora: Date): number =>
  enesima === null ? 0 : Math.max(0, enesima.getTime() + ventanaMs - ahora.getTime());

/** 429 con los segundos del header `Retry-After`, que pone el manejador de errores de la API. */
export class DemasiadasCargas extends ErrorDeDominio {
  readonly reintentarEnSegundos: number;

  constructor(cual: "persona" | "operador", { cargas, ventanaMs }: Limite, esperaMs: number) {
    const lapso = ventanaMs > DIA ? `${Math.round(ventanaMs / DIA)} días` : `${Math.round(ventanaMs / HORA)} h`;
    const reintentar = Math.max(1, Math.ceil(esperaMs / 1000));
    super({
      codigo: cual === "persona" ? "demasiadas-cargas-de-evidencias" : "tope-de-cargas-del-operador",
      titulo: "Demasiadas cargas de evidencias",
      estado: 429,
      detalle:
        `Hasta ${cargas} archivos por ${cual} en ${lapso}. Reintentá en ${reintentar} s. Pasado el tope solo se admite, ` +
        "con un cupo propio, la evidencia que reemplaza una vencida, revocada o por vencer, o la primera de una acreditación " +
        "que sumó el concesionario.",
    });
    this.reintentarEnSegundos = reintentar;
  }
}
