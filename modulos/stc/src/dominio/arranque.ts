// ¿La configuración del STC permite arrancar en producción? (REQ-STC-002). Contrato 7.7.2: cada línea opera con el
// sistema de BCyL con licencias vigentes o con un sistema alternativo con sus licencias; el simulador (REQ-STC-003)
// es para construir, probar y capacitar. Anexo IV 5.5: 1.000 UP por día de atraso si falta para la TdP. El control
// lo hace `apps/api` al arrancar (T1-84); acá solo está la regla, pura.
import { fechaCivilAR } from "@crm/plazos";
import { LINEAS_DE_LA_CONCESION } from "./catalogos.ts";
import type { DatosDeSistema } from "./sistemaConectado.ts";

export type SistemaParaArranque = Pick<DatosDeSistema, "linea" | "tipo" | "instrumento" | "rigeDesde">;

export type MotivoQueImpideArrancar = "sin-sistema" | "simulador" | "instrumento-vencido" | "instrumento-no-vigente";

export type ProblemaDeArranque = { linea: string; motivo: MotivoQueImpideArrancar; detalle: string };

export type EvaluacionDeArranque = { permite: boolean; problemas: ProblemaDeArranque[] };

function problemaDe(sistema: SistemaParaArranque, hoy: string): ProblemaDeArranque | null {
  const { linea, instrumento } = sistema;
  if (sistema.tipo === "simulador" || instrumento === null) {
    return { linea, motivo: "simulador", detalle: `La línea ${linea} tiene configurado el simulador del STC` };
  }
  if (hoy > instrumento.venceEl) {
    return {
      linea,
      motivo: "instrumento-vencido",
      detalle: `La ${instrumento.tipo} ${instrumento.referencia} de la línea ${linea} venció el ${instrumento.venceEl}`,
    };
  }
  if (hoy < instrumento.vigenteDesde) {
    return {
      linea,
      motivo: "instrumento-no-vigente",
      detalle: `La ${instrumento.tipo} ${instrumento.referencia} de la línea ${linea} rige desde el ${instrumento.vigenteDesde}`,
    };
  }
  return null;
}

/**
 * Evalúa, a la fecha civil argentina de `ahora`, el sistema que rige en cada línea exigida (el de `rigeDesde` más
 * reciente que ya empezó). Falla si una línea no tiene sistema, tiene el simulador o su instrumento no está vigente.
 */
export function evaluarArranque(
  sistemas: readonly SistemaParaArranque[],
  ahora: Date,
  lineas: readonly string[] = LINEAS_DE_LA_CONCESION,
): EvaluacionDeArranque {
  const hoy = fechaCivilAR(ahora);
  const problemas: ProblemaDeArranque[] = [];
  for (const linea of lineas) {
    const rige = sistemas
      .filter((s) => s.linea === linea && s.rigeDesde <= hoy)
      .sort((a, b) => b.rigeDesde.localeCompare(a.rigeDesde))[0];
    if (!rige) {
      problemas.push({
        linea,
        motivo: "sin-sistema",
        detalle: `La línea ${linea} no tiene un sistema conectado vigente`,
      });
      continue;
    }
    const problema = problemaDe(rige, hoy);
    if (problema) problemas.push(problema);
  }
  return { permite: problemas.length === 0, problemas };
}
