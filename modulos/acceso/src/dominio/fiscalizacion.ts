// Fiscalización continua de los operadores (REQ-ACC-020; contrato 7.2.6.1 a 7.2.6.3; técnico 5.6.1 a 5.6.4): qué se le
// exige a cada uno, si una condición se cumple a una fecha y cuándo se avisa. Funciones puras, con la fecha inyectada.
import { sumarDias } from "@crm/plazos";

/** Técnico 5.6.3, inc. 1 a 6: las seis condiciones de todo operador. */
export const CONDICIONES_DEL_OPERADOR = {
  "inscripcion-rnof": "Inscripción en el RNOF",
  "reglamento-operativo": "Cumplimiento del reglamento operativo",
  "seguro-de-responsabilidad-civil": "Seguro de responsabilidad civil vigente y suficiente",
  "material-rodante": "Material rodante habilitado y en condiciones",
  "personal-habilitado": "Licencias, habilitaciones y certificaciones de conductores y personal",
  "control-de-trafico-compatible": "Material rodante con sistemas de control de tráfico compatibles",
} as const;

export const ESTADOS_DE_EVIDENCIA = ["presentada", "aceptada", "rechazada", "revocada"] as const;
export type EstadoDeEvidencia = (typeof ESTADOS_DE_EVIDENCIA)[number];

export const CAUSAS_DE_FALTA = ["sin-evidencia", "vencida", "revocada", "sin-confirmar"] as const;
export type CausaDeFalta = (typeof CAUSAS_DE_FALTA)[number];

/** Códigos, sin textos escritos a mano: van al evento y a la auditoría (Ley 25.326). */
export type Falta = { condicion: string; causa: CausaDeFalta };

/** Una evidencia que ya se aceptó alguna vez. */
export type EvidenciaEvaluada = {
  id: string;
  condicion: string;
  estado: "aceptada" | "revocada";
  /** `AAAA-MM-DD`, el último día que vale; `null`, no vence. */
  venceEl: string | null;
  presentadaEn: Date;
  revocadaEn: Date | null;
};

export type Situacion<E> = { causa: Exclude<CausaDeFalta, "sin-confirmar"> | null; evidencia: E | null };

/**
 * Si una condición se cumple con las evidencias de esa condición. Vale la que vence más tarde, hasta su último día
 * inclusive. Después de una revocación solo cuenta lo presentado después: volver a «apto» exige evidencia nueva.
 */
export function situacionDe<E extends EvidenciaEvaluada>(evidencias: readonly E[], hoy: string): Situacion<E> {
  const revocada = Math.max(...evidencias.map((e) => e.revocadaEn?.getTime() ?? Number.NEGATIVE_INFINITY));
  const [mejor] = evidencias
    .filter((e) => e.estado === "aceptada" && e.presentadaEn.getTime() > revocada)
    .sort((a, b) => (b.venceEl ?? "9999-99-99").localeCompare(a.venceEl ?? "9999-99-99"));
  if (!mejor) return { causa: revocada === Number.NEGATIVE_INFINITY ? "sin-evidencia" : "revocada", evidencia: null };
  return { causa: mejor.venceEl !== null && mejor.venceEl < hoy ? "vencida" : null, evidencia: mejor };
}

/** Interpretación: validar con el asesor. El pliego no fija con cuánta anticipación se avisa (REQ-ACC-020). */
export const DIAS_DE_AVISO = 30;

/** Vigente y a 30 días o menos de vencer. */
export const estaPorVencer = (venceEl: string | null, hoy: string) =>
  venceEl !== null && venceEl >= hoy && venceEl <= sumarDias(hoy, DIAS_DE_AVISO);

export type CondicionEvaluada<E> = Situacion<E> & { condicion: string; nombre: string; porVencer: boolean };

export type AptitudEvaluada<E> = { apto: boolean; faltas: Falta[]; condiciones: CondicionEvaluada<E>[] };

/** Una acreditación que suma el concesionario (técnico 5.6.4: la lista es enunciativa). */
export type AcreditacionExigida = { codigo: string; descripcion: string; exigibleDesde: string };

/**
 * Técnico 5.6.3 y 5.6.4: apto solo con las seis condiciones y cada acreditación ya exigible, todas con evidencia aceptada y
 * vigente. El alta de la concesionaria como operador, además, tiene que estar confirmada (REQ-ACC-001).
 */
export function evaluarOperador<E extends EvidenciaEvaluada>(
  operador: { altaConfirmada: boolean; evidencias: readonly E[] },
  acreditaciones: readonly AcreditacionExigida[],
  hoy: string,
): AptitudEvaluada<E> {
  const exigidas = [
    ...Object.entries(CONDICIONES_DEL_OPERADOR),
    ...acreditaciones.filter((a) => a.exigibleDesde <= hoy).map((a) => [a.codigo, a.descripcion] as const),
  ];
  const condiciones = exigidas.map(([condicion, nombre]) => {
    const situacion = situacionDe(
      operador.evidencias.filter((e) => e.condicion === condicion),
      hoy,
    );
    return { condicion, nombre, ...situacion, porVencer: estaPorVencer(situacion.evidencia?.venceEl ?? null, hoy) };
  });
  const faltas: Falta[] = condiciones.flatMap(({ condicion, causa }) => (causa ? [{ condicion, causa }] : []));
  if (!operador.altaConfirmada) faltas.unshift({ condicion: "alta-del-operador", causa: "sin-confirmar" });
  return { apto: faltas.length === 0, faltas, condiciones };
}

/** El motivo del evento, armado con códigos: `personal-habilitado: vencida; …`. */
export const motivoDe = (faltas: readonly Falta[]) =>
  faltas.length === 0 ? null : faltas.map(({ condicion, causa }) => `${condicion}: ${causa}`).join("; ");
