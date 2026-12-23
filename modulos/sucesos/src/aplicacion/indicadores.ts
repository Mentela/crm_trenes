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
// El tablero pide el resumen de toda su página con la misma consulta (`resumenesDeRecurrencia`, T1-153).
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
  type Recurrencia,
  recurrencia,
  type SucesoARevisar,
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

/** Un suceso ya autorizado, con lo que necesita la regla de recurrencia. */
type SucesoConLugar = { id: string } & SucesoARevisar;

/** Lo que dice la regla de un suceso y si sus antecedentes pasaron el tope. */
type RecurrenciaCalculada = Recurrencia & { truncado: boolean };

/**
 * La recurrencia de varios sucesos que el usuario ya puede ver (REQ-SUC-035): la única consulta de antecedentes del
 * módulo, para un suceso o para una página del tablero, así los dos dicen lo mismo (T1-153). Una sola consulta a la
 * base para todos, con el alcance del usuario (contrato 7.2.10.2) y el tope adentro de cada suceso: lo que no ve no
 * cuenta, no lo vuelve recurrente ni ocupa el tope.
 *
 * Los pasos a nivel los da el puerto de red de a una ubicación (ADR 0009 §2): se le pregunta una vez por cada ramal,
 * km y fecha distintos, y solo por los sucesos en un paso a nivel.
 */
async function recurrenciasDe(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  sucesos: readonly SucesoConLugar[],
): Promise<Map<string, RecurrenciaCalculada>> {
  if (sucesos.length === 0) return new Map();
  const consultados = new Map<string, PasoCercano[]>();
  const pasosDe = new Map<string, PasoCercano[]>();
  for (const s of sucesos) {
    if (!enUnPasoANivel(s)) continue;
    const lugar = `${s.ramal}|${s.km}|${fechaCivilAR(s.horaSuceso)}`;
    // De a uno, sin acaparar conexiones de la base.
    const pasos = consultados.get(lugar) ?? (await pasosCercanos(deps, s));
    consultados.set(lugar, pasos);
    pasosDe.set(s.id, pasos);
  }

  // Candidatos de cada suceso `o`: el mismo ramal en la ventana, a la distancia del «mismo km» o, si fue en un paso,
  // cerca de ese paso. El dominio decide después el paso más cercano a cada uno y que también haya sido en un paso.
  const pasoKm = sucesos.map((s) => pasoDelSuceso(s, pasosDe.get(s.id) ?? [])?.km.toFixed(3) ?? null);
  const origen = sql<{
    id: string;
    linea: string;
    ramal: string;
    km: string;
    paso_km: string | null;
    desde: Date;
    hasta: Date;
  }>`(select * from unnest(
      ${sucesos.map((s) => s.id)}::text[], ${sucesos.map((s) => s.linea)}::text[], ${sucesos.map((s) => s.ramal)}::text[],
      ${sucesos.map((s) => s.km.toFixed(3))}::numeric[], ${pasoKm}::numeric[],
      ${sucesos.map((s) => iso(inicioDeLaVentana(s.horaSuceso)))}::timestamptz[],
      ${sucesos.map((s) => iso(s.horaSuceso))}::timestamptz[]
    ) as u (id, linea, ramal, km, paso_km, desde, hasta))`.as<"o">(sql.ref("o"));
  const cerca = (desde: "o.km" | "o.paso_km", tolerancia: number) => {
    const km = sql.ref(desde);
    const t = sql`${tolerancia.toFixed(3)}::numeric`;
    return sql<boolean>`s.km between ${km} - ${t} and ${km} + ${t}`;
  };
  const maximo = deps.limitesDeLectura?.antecedentesDeRecurrencia ?? ANTECEDENTES_MAXIMOS;
  const filas = await deps.db
    .selectFrom(origen)
    .innerJoinLateral(
      (eb) =>
        eb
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
          .whereRef("s.linea", "=", "o.linea")
          .whereRef("s.ramal", "=", "o.ramal")
          .whereRef("s.id", "<>", "o.id")
          .whereRef("s.hora_suceso", ">=", "o.desde")
          .whereRef("s.hora_suceso", "<", "o.hasta")
          .where((e) => e.or([cerca("o.km", TOLERANCIA_DEL_KM), cerca("o.paso_km", TOLERANCIA_DEL_PASO_KM)]))
          .orderBy("s.hora_suceso", "desc")
          .orderBy("s.id")
          .limit(maximo + 1)
          .as("c"),
      (j) => j.onTrue(),
    )
    .select("o.id as suceso_id")
    .selectAll("c")
    .orderBy("o.id")
    .orderBy("c.hora_suceso", "desc")
    .orderBy("c.id")
    .execute();
  const candidatosDe = new Map<string, CandidatoARecurrencia[]>();
  for (const f of filas) {
    const candidatos = candidatosDe.get(f.suceso_id) ?? [];
    candidatos.push({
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
    });
    candidatosDe.set(f.suceso_id, candidatos);
  }
  return new Map(
    sucesos.map((suceso) => {
      const todos = candidatosDe.get(suceso.id) ?? [];
      const r = recurrencia({
        suceso,
        candidatos: todos.slice(0, maximo),
        pasosCercanos: pasosDe.get(suceso.id) ?? [],
      });
      return [suceso.id, { ...r, truncado: todos.length > maximo }];
    }),
  );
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
  const { id, numero, linea, ramal, km: kmCargado } = await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  // El formulario /03 (paso a nivel regular o cruce irregular) se carga en el expediente.
  const s = await deps.db
    .selectFrom("sucesos.sucesos as s")
    .leftJoin("sucesos.expedientes_del_suceso as e", "e.suceso_id", "s.id")
    .select(["s.hora_suceso", "e.paso_a_nivel", "s.categoria", "s.subtipo"])
    .where("s.id", "=", sucesoId)
    .executeTakeFirstOrThrow();
  const km = Number(kmCargado);
  const suceso: SucesoConLugar = {
    id,
    linea,
    ramal,
    km,
    horaSuceso: new Date(s.hora_suceso),
    pasoANivel: s.paso_a_nivel ?? null,
    categoria: s.categoria,
    subtipo: s.subtipo,
  };
  const r = (await recurrenciasDe(deps, usuario, [suceso])).get(id) as RecurrenciaCalculada;
  return {
    sucesoId: id,
    numero,
    linea,
    ramal,
    km,
    toleranciaKm: r.toleranciaKm,
    pasoANivel: r.pasoANivel,
    ventana: { desde: iso(r.ventana.desde), hasta: iso(r.ventana.hasta) },
    recurrente: r.recurrente,
    antecedentes: r.antecedentes.map((a) => ({ ...a, horaSuceso: iso(a.horaSuceso) })),
    truncado: r.truncado,
  };
}

/** El resumen de la recurrencia de un suceso en el tablero (T1-153): cuántos antecedentes, sin decir cuáles. */
export type ResumenDeRecurrencia = {
  recurrente: boolean;
  /** Cuántos antecedentes ve el usuario, hasta el tope. */
  antecedentes: number;
  /** Hubo más antecedentes que el tope. */
  truncado: boolean;
  toleranciaKm: number;
  /** El paso a nivel de la red donde fue el suceso, si es recurrente y fue en uno. */
  pasoANivel: { denominacion: string } | null;
};

/**
 * El resumen de la recurrencia de los sucesos de una página que ya se filtró por el alcance (REQ-SUC-035), con el mismo
 * resultado que `recurrenciaDelSuceso`. Son dos consultas a la base, sea cual sea el tamaño de la página, más las del
 * puerto de red por los sucesos en un paso a nivel que tienen otro suceso visible cerca.
 */
export async function resumenesDeRecurrencia(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  ids: readonly string[],
): Promise<Map<string, ResumenDeRecurrencia>> {
  if (ids.length === 0) return new Map();
  // El paso está a una tolerancia o menos del suceso, y el antecedente, a una o menos del paso.
  const alcanceKm = sql`${(TOLERANCIA_DEL_KM + TOLERANCIA_DEL_PASO_KM).toFixed(3)}::numeric`;
  const filas = await deps.db
    .selectFrom("sucesos.sucesos as o")
    .leftJoin("sucesos.expedientes_del_suceso as e", "e.suceso_id", "o.id")
    .select((eb) => [
      "o.id",
      "o.linea",
      "o.ramal",
      "o.km",
      "o.hora_suceso",
      "o.categoria",
      "o.subtipo",
      "e.paso_a_nivel",
      // Sin otro suceso visible cerca, y antes, no puede haber antecedentes: no hace falta buscar su paso a nivel. La
      // ventana de 12 meses la aplica la consulta de los candidatos.
      eb
        .exists(
          eb
            .selectFrom("sucesos.sucesos as s")
            .select("s.id")
            .where(condicionDe(usuario, "leer", "s", { ramal: true }))
            .whereRef("s.linea", "=", "o.linea")
            .whereRef("s.ramal", "=", "o.ramal")
            .whereRef("s.id", "<>", "o.id")
            .whereRef("s.hora_suceso", "<", "o.hora_suceso")
            .where(sql<boolean>`s.km between o.km - ${alcanceKm} and o.km + ${alcanceKm}`),
        )
        .as("con_vecinos"),
    ])
    .where("o.id", "in", ids)
    .where(condicionDe(usuario, "leer", "o", { ramal: true }))
    .execute();
  const calculadas = await recurrenciasDe(
    deps,
    usuario,
    filas
      .filter((f) => f.con_vecinos)
      .map((f) => ({
        id: f.id,
        linea: f.linea,
        ramal: f.ramal,
        km: Number(f.km),
        horaSuceso: new Date(f.hora_suceso),
        pasoANivel: f.paso_a_nivel ?? null,
        categoria: f.categoria,
        subtipo: f.subtipo,
      })),
  );
  return new Map(
    ids.map((id) => {
      const r = calculadas.get(id);
      return [
        id,
        {
          recurrente: r?.recurrente ?? false,
          antecedentes: r?.antecedentes.length ?? 0,
          truncado: r?.truncado ?? false,
          toleranciaKm: TOLERANCIA_DEL_KM,
          pasoANivel: r?.recurrente && r.pasoANivel ? { denominacion: r.pasoANivel.denominacion } : null,
        },
      ];
    }),
  );
}
