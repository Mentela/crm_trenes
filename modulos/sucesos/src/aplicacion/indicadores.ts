// Indicadores de gestión y recurrencia de los sucesos (T1-35; REQ-SUC-035; SO-PE-001 V.1.12, V.2.1, V.2.6 y V.3.3.7).
//
// Los indicadores cuentan los sucesos del período (por la fecha del suceso en Argentina) que el usuario puede ver: el
// alcance (empresa, línea y ramal; contrato 7.2.10.2) va en la consulta con `filtroDeAlcance`, así un subcontratista
// de un ramal no cuenta los de otro. La consulta agrupa y la suma por dimensión la hace `dominio/indicadores.ts`.
//
// La recurrencia de un suceso busca, entre los sucesos que el usuario puede ver, los del mismo ramal en los 12 meses
// anteriores a 100 m o menos o, si fue en un paso a nivel, en el mismo paso; los pasos los da red ferroviaria por
// `ConsultasDeRed.pasosANivelCercanos` a la fecha del suceso (ADR 0009 §2). La regla está en `dominio/recurrencia.ts`;
// la consulta ya filtra por distancia y alcance antes del tope, así lo que no cuenta no desplaza a lo que sí (T1-142).
// Son lecturas: no auditan ni publican eventos.

import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio } from "@crm/nucleo";
import { fechaCivilAR, finDelDiaAR, inicioDelDiaAR, validarFecha } from "@crm/plazos";
import type { EstadoDelSuceso } from "../contratos.ts";
import type { Clase } from "../dominio/catalogos.ts";
import {
  type FilaDeIndicadores,
  type IndicadoresDeSucesos,
  indicadoresDeSucesos,
  mesesDelPeriodo,
} from "../dominio/indicadores.ts";
import {
  type CandidatoARecurrencia,
  DISTANCIA_DE_BUSQUEDA_KM,
  enUnPasoANivel,
  inicioDeLaVentana,
  type MotivoDeRecurrencia,
  type PasoCercano,
  pasoDelSuceso,
  recurrencia,
  TOLERANCIA_DEL_KM,
  TOLERANCIA_DEL_PASO_KM,
} from "../dominio/recurrencia.ts";
import { ahoraDe, condicionDe, iso } from "./comun.ts";
import { sucesoAutorizado } from "./delSuceso.ts";
import type { DependenciasDeSucesos } from "./sucesos.ts";

// --- Indicadores ---------------------------------------------------------------------------------------------------

export type PedidoDeIndicadores = {
  /** `AAAA-MM-DD`: primer y último día del período, por la fecha del suceso en Argentina. */
  desde: string;
  hasta: string;
  linea?: string;
  ramal?: string;
};

export type IndicadoresDelPeriodo = IndicadoresDeSucesos & {
  periodo: { desde: string; hasta: string };
  calculadoEn: string;
};

/** El mes `AAAA-MM` de la hora del suceso en Argentina (UTC−3 todo el año, como `@crm/plazos`). */
const mesAR = sql<string>`to_char((s.hora_suceso at time zone 'UTC') - interval '3 hours', 'YYYY-MM')`;

export async function indicadoresDelPeriodo(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  pedido: PedidoDeIndicadores,
): Promise<IndicadoresDelPeriodo> {
  const errores: { campo: string; mensaje: string }[] = [];
  const fecha = (campo: "desde" | "hasta") => {
    try {
      return validarFecha(pedido[campo], campo);
    } catch {
      errores.push({ campo, mensaje: "No es una fecha AAAA-MM-DD válida" });
      return null;
    }
  };
  const desde = fecha("desde");
  const hasta = fecha("hasta");
  if (errores.length || !desde || !hasta) {
    throw new ErrorDeDominio({ codigo: "periodo-invalido", titulo: "Período inválido", errores });
  }
  const periodo = { desde, hasta };
  // Antes de ir a la base: un período al revés o de más de diez años se rechaza (422).
  mesesDelPeriodo(periodo);

  let consulta = deps.db
    .selectFrom("sucesos.sucesos as s")
    .select([
      "s.clase",
      "s.categoria",
      "s.subtipo",
      "s.gravedad",
      "s.linea",
      "s.ramal",
      mesAR.as("mes"),
      sql<number>`count(*)::int`.as("cantidad"),
    ])
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .where("s.hora_suceso", ">=", inicioDelDiaAR(desde))
    .where("s.hora_suceso", "<=", finDelDiaAR(hasta))
    .groupBy(["s.clase", "s.categoria", "s.subtipo", "s.gravedad", "s.linea", "s.ramal", mesAR]);
  if (pedido.linea) consulta = consulta.where("s.linea", "=", pedido.linea);
  if (pedido.ramal) consulta = consulta.where("s.ramal", "=", pedido.ramal);
  const filas: FilaDeIndicadores[] = await consulta.execute();
  return {
    periodo,
    calculadoEn: iso(ahoraDe(deps)),
    ...indicadoresDeSucesos(filas, periodo),
  };
}

// --- Recurrencia ---------------------------------------------------------------------------------------------------

export type AntecedenteDelSuceso = {
  id: string;
  numero: string;
  horaSuceso: string;
  km: number;
  clase: Clase;
  categoria: string;
  subtipo: string | null;
  gravedad: string;
  estado: EstadoDelSuceso;
  motivos: MotivoDeRecurrencia[];
};

export type RecurrenciaDelSuceso = {
  sucesoId: string;
  numero: string;
  linea: string;
  ramal: string;
  km: number;
  /** La distancia máxima, en el mismo ramal, desde `km` para el «mismo km» de la recurrencia (0,100). */
  toleranciaKm: number;
  /** El paso a nivel de la red del suceso, si fue en uno y hay uno a 100 m o menos. */
  pasoANivel: PasoCercano | null;
  ventana: { desde: string; hasta: string };
  recurrente: boolean;
  antecedentes: AntecedenteDelSuceso[];
  /** Hubo más antecedentes que el tope: van los más recientes. */
  truncado: boolean;
};

/** Los candidatos son de un año y un lugar: a lo sumo se devuelven los 500 más recientes. */
export const ANTECEDENTES_MAXIMOS = 500;

const denominacionDe = (d: unknown): string =>
  typeof d === "string"
    ? d
    : typeof (d as { texto?: unknown })?.texto === "string"
      ? (d as { texto: string }).texto
      : "";

async function pasosCercanos(
  deps: DependenciasDeSucesos,
  ubicacion: { ramal: string; km: number; horaSuceso: Date },
): Promise<PasoCercano[]> {
  const consultar = deps.consultasDeRed.pasosANivelCercanos?.bind(deps.consultasDeRed);
  if (!consultar) return [];
  const pasos = await consultar(deps.db, {
    ramal: ubicacion.ramal,
    km: ubicacion.km,
    fecha: fechaCivilAR(ubicacion.horaSuceso),
    distanciaKm: DISTANCIA_DE_BUSQUEDA_KM,
  });
  return pasos.map((p) => ({
    pasoANivelId: p.pasoANivelId,
    km: p.km,
    distanciaKm: p.distanciaKm,
    denominacion: denominacionDe(p.denominacion),
  }));
}

/**
 * Si el suceso es recurrente y sus antecedentes (REQ-SUC-035): solo los que el usuario puede ver. Un suceso que el
 * usuario no ve responde 404.
 */
export async function recurrenciaDelSuceso(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  sucesoId: string,
): Promise<RecurrenciaDelSuceso> {
  const autorizado = await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  // El formulario /03 (paso a nivel regular o cruce irregular) se carga en el expediente.
  const s = await deps.db
    .selectFrom("sucesos.sucesos as s")
    .leftJoin("sucesos.expedientes_del_suceso as e", "e.suceso_id", "s.id")
    .select(["s.hora_suceso", "e.paso_a_nivel", "s.categoria", "s.subtipo"])
    .where("s.id", "=", sucesoId)
    .executeTakeFirstOrThrow();
  const km = Number(autorizado.km);
  const horaSuceso = new Date(s.hora_suceso);
  const suceso = {
    linea: autorizado.linea,
    ramal: autorizado.ramal,
    km,
    horaSuceso,
    pasoANivel: s.paso_a_nivel ?? null,
    categoria: s.categoria,
    subtipo: s.subtipo,
  };
  const pasos = enUnPasoANivel(suceso) ? await pasosCercanos(deps, { ramal: autorizado.ramal, km, horaSuceso }) : [];

  // Candidatos: el mismo ramal en la ventana, a la distancia del «mismo km» o, si fue en un paso, cerca de ese paso. El
  // dominio decide después el paso más cercano a cada uno y que también haya sido en un paso a nivel.
  const paso = pasoDelSuceso(suceso, pasos);
  const cerca = (desde: number, tolerancia: number) =>
    sql<boolean>`abs(s.km - ${desde.toFixed(3)}::numeric) <= ${tolerancia.toFixed(3)}::numeric`;
  const maximo = deps.limitesDeLectura?.antecedentesDeRecurrencia ?? ANTECEDENTES_MAXIMOS;
  const filas = await deps.db
    .selectFrom("sucesos.sucesos as s")
    .leftJoin("sucesos.expedientes_del_suceso as e", "e.suceso_id", "s.id")
    .select([
      "s.id",
      "s.numero",
      "s.hora_suceso",
      "s.linea",
      "s.ramal",
      "s.km",
      "e.paso_a_nivel",
      "s.clase",
      "s.categoria",
      "s.subtipo",
      "s.gravedad",
      "s.estado",
    ])
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .where("s.linea", "=", autorizado.linea)
    .where("s.ramal", "=", autorizado.ramal)
    .where("s.id", "<>", autorizado.id)
    .where("s.hora_suceso", ">=", inicioDeLaVentana(horaSuceso))
    .where("s.hora_suceso", "<", horaSuceso)
    .where((eb) => eb.or([cerca(km, TOLERANCIA_DEL_KM), ...(paso ? [cerca(paso.km, TOLERANCIA_DEL_PASO_KM)] : [])]))
    .orderBy("s.hora_suceso", "desc")
    .orderBy("s.id")
    .limit(maximo + 1)
    .execute();
  const truncado = filas.length > maximo;
  const candidatos: CandidatoARecurrencia[] = filas.slice(0, maximo).map((f) => ({
    id: f.id,
    numero: f.numero,
    horaSuceso: new Date(f.hora_suceso),
    linea: f.linea,
    ramal: f.ramal,
    km: Number(f.km),
    pasoANivel: f.paso_a_nivel ?? null,
    clase: f.clase,
    categoria: f.categoria,
    subtipo: f.subtipo,
    gravedad: f.gravedad,
    estado: f.estado,
  }));
  const r = recurrencia({ suceso, candidatos, pasosCercanos: pasos });
  return {
    sucesoId: autorizado.id,
    numero: autorizado.numero,
    linea: autorizado.linea,
    ramal: autorizado.ramal,
    km,
    toleranciaKm: r.toleranciaKm,
    pasoANivel: r.pasoANivel,
    ventana: { desde: iso(r.ventana.desde), hasta: iso(r.ventana.hasta) },
    recurrente: r.recurrente,
    antecedentes: r.antecedentes.map((a) => ({ ...a, horaSuceso: iso(a.horaSuceso) })),
    truncado,
  };
}
