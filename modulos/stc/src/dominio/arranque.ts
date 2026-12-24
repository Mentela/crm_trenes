// ¿La configuración del STC permite operar cada línea en producción? (REQ-STC-002). Contrato 7.7.2: cada línea opera con el
// sistema de BCyL con licencias vigentes o con un sistema alternativo con sus licencias; el simulador (REQ-STC-003)
// es para construir, probar y capacitar. Anexo IV 5.5: 1.000 UP por día de atraso si falta para la TdP. El control
// lo hace `apps/api` (T1-84): arranca igual y las rutas de operación de la línea que falla responden 503
// `stc-no-habilitado` (ADR 0019); acá solo está la regla, pura.
import { fechaCivilAR } from "@crm/plazos";
import { LINEAS_DE_LA_CONCESION } from "./catalogos.ts";
import type { DatosDeSistema, Instrumento } from "./sistemaConectado.ts";

/**
 * Una configuración de la línea con su historial de instrumentos: el que se cargó con el alta (`instrumento`) y las
 * renovaciones cargadas después, que pueden empezar a regir en el futuro sin tocar el vigente (contrato 7.7.2).
 */
export type SistemaParaArranque = Pick<DatosDeSistema, "linea" | "tipo" | "instrumento" | "rigeDesde"> & {
  renovaciones?: readonly Instrumento[];
};

export type MotivoQueImpideArrancar =
  | "sin-sistema"
  | "simulador"
  | "instrumento-vencido"
  | "instrumento-no-vigente"
  | "renovacion-en-otra-configuracion";

export type ProblemaDeArranque = { linea: string; motivo: MotivoQueImpideArrancar; detalle: string };

export type EvaluacionDeArranque = { permite: boolean; problemas: ProblemaDeArranque[] };

/** Todos los instrumentos de una configuración: el del alta y sus renovaciones. */
export const instrumentosDe = (sistema: SistemaParaArranque): Instrumento[] => [
  ...(sistema.instrumento ? [sistema.instrumento] : []),
  ...(sistema.renovaciones ?? []),
];

/**
 * La configuración que rige en la línea el día `hoy` (`AAAA-MM-DD`): la de `rigeDesde` más reciente que ya empezó. Un
 * cambio de sistema cargado con `rigeDesde` futuro no reemplaza al actual hasta esa fecha.
 */
export function sistemaQueRige<S extends SistemaParaArranque>(
  sistemas: readonly S[],
  linea: string,
  hoy: string,
): S | undefined {
  return sistemas
    .filter((s) => s.linea === linea && s.rigeDesde <= hoy)
    .sort((a, b) => b.rigeDesde.localeCompare(a.rigeDesde))[0];
}

/**
 * El instrumento vigente el día `hoy` (ambas puntas inclusive). Si se superponen (la renovación empezó antes de que
 * venza el anterior), manda el que vence más tarde.
 */
export function instrumentoVigente(instrumentos: readonly Instrumento[], hoy: string): Instrumento | undefined {
  return instrumentos
    .filter((i) => i.vigenteDesde <= hoy && hoy <= i.venceEl)
    .sort((a, b) => b.venceEl.localeCompare(a.venceEl))[0];
}

/**
 * Una renovación vigente el día `hoy` que quedó cargada en otra configuración de la línea, no en la que rige.
 * T1-121: el pliego no dice si al cambiar la configuración de la línea sus renovaciones pasan a la nueva; se elige lo
 * conservador (contrato 7.7.2: cada sistema con sus licencias): no se heredan, se piden de nuevo. Decisión pendiente
 * de confirmar por una persona (ver SPEC.md).
 */
function renovacionEnOtraConfiguracion(
  rige: SistemaParaArranque,
  sistemas: readonly SistemaParaArranque[],
  hoy: string,
): { configuracion: SistemaParaArranque; renovacion: Instrumento } | undefined {
  return sistemas
    .filter((s) => s !== rige && s.linea === rige.linea && s.tipo !== "simulador")
    .flatMap((configuracion) => {
      const renovacion = instrumentoVigente(configuracion.renovaciones ?? [], hoy);
      return renovacion ? [{ configuracion, renovacion }] : [];
    })
    .sort((a, b) => b.renovacion.venceEl.localeCompare(a.renovacion.venceEl))[0];
}

function problemaDe(
  sistema: SistemaParaArranque,
  sistemas: readonly SistemaParaArranque[],
  hoy: string,
): ProblemaDeArranque | null {
  const { linea } = sistema;
  const instrumentos = instrumentosDe(sistema);
  if (sistema.tipo === "simulador" || instrumentos.length === 0) {
    return { linea, motivo: "simulador", detalle: `La línea ${linea} tiene configurado el simulador del STC` };
  }
  if (instrumentoVigente(instrumentos, hoy)) return null;
  // La renovación está cargada, pero en otra configuración: no es «instrumento vencido», hay que cargarla en esta.
  const enOtra = renovacionEnOtraConfiguracion(sistema, sistemas, hoy);
  if (enOtra) {
    const { configuracion, renovacion } = enOtra;
    return {
      linea,
      motivo: "renovacion-en-otra-configuracion",
      detalle:
        `La ${renovacion.tipo} ${renovacion.referencia} de la línea ${linea} está cargada en la configuración que ` +
        `rige desde el ${configuracion.rigeDesde}, no en la que rige desde el ${sistema.rigeDesde}: las renovaciones ` +
        "no pasan a otra configuración, cargala también en la que rige",
    };
  }
  const vencido = instrumentos.filter((i) => i.venceEl < hoy).sort((a, b) => b.venceEl.localeCompare(a.venceEl))[0];
  if (vencido) {
    return {
      linea,
      motivo: "instrumento-vencido",
      detalle: `La ${vencido.tipo} ${vencido.referencia} de la línea ${linea} venció el ${vencido.venceEl}`,
    };
  }
  const proximo = [...instrumentos].sort((a, b) => a.vigenteDesde.localeCompare(b.vigenteDesde))[0] as Instrumento;
  return {
    linea,
    motivo: "instrumento-no-vigente",
    detalle: `La ${proximo.tipo} ${proximo.referencia} de la línea ${linea} rige desde el ${proximo.vigenteDesde}`,
  };
}

/** Lo que impide operar la línea el día `hoy` (`AAAA-MM-DD`), o `null` si su configuración sirve (contrato 7.7.2). */
export function problemaDeLinea(
  sistemas: readonly SistemaParaArranque[],
  linea: string,
  hoy: string,
): ProblemaDeArranque | null {
  const rige = sistemaQueRige(sistemas, linea, hoy);
  if (!rige) {
    return { linea, motivo: "sin-sistema", detalle: `La línea ${linea} no tiene un sistema conectado vigente` };
  }
  return problemaDe(rige, sistemas, hoy);
}

/**
 * Evalúa, a la fecha civil argentina de `ahora`, el sistema que rige en cada línea exigida y su instrumento vigente a
 * esa fecha. Falla si una línea no tiene sistema, tiene el simulador o ningún instrumento la cubre ese día.
 */
export function evaluarArranque(
  sistemas: readonly SistemaParaArranque[],
  ahora: Date,
  lineas: readonly string[] = LINEAS_DE_LA_CONCESION,
): EvaluacionDeArranque {
  const hoy = fechaCivilAR(ahora);
  const problemas = lineas.flatMap((linea) => problemaDeLinea(sistemas, linea, hoy) ?? []);
  return { permite: problemas.length === 0, problemas };
}
