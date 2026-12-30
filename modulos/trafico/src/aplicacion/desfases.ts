// El listado diario de fuentes con desfase (REQ-TRA-036; T2-88; reglamento operativo de San Martín y Urquiza, art. 32):
// qué fuentes mandaron ese día una hora que difiere en más de 30 segundos de la de recepción. Solo lee: la marca la
// calcula la base (migración 0006).
import { sql } from "@crm/db";
import { filtroDeAlcance, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { LINEAS_DE_LA_CONCESION, type LineaDeLaConcesion } from "../dominio/catalogos.ts";
import type { CanalDeTransicion } from "../dominio/circulaciones.ts";
import { ORDEN_DEL_PRIMER_HECHO } from "../dominio/circulaciones.ts";
import { diaDe, FUENTES_EXTERNAS } from "../dominio/desfases.ts";
import { visiblesPara } from "./circulaciones.ts";
import { ahoraDe, alcanceDeLectura, type DependenciasDeTrafico } from "./comun.ts";

export type FuenteConDesfase = {
  linea: string;
  fuente: CanalDeTransicion;
  /** Cada operador es una fuente. Nulo en las demás. */
  operadorEmpresaId: string | null;
  /** Todos los datos que mandó ese día, también los que llegaron en hora. */
  informados: number;
  /** Con la hora de origen posterior a la de recepción, y la mayor diferencia. */
  adelantados: number;
  mayorAdelantoSegundos: number | null;
  /** Con la hora de origen anterior: un reloj atrasado o un aviso que llegó tarde. */
  atrasados: number;
  mayorAtrasoSegundos: number | null;
  /** Cuántos de los marcados son el primer paso de su tren, el que decide de quién es (contrato 5.5.2). */
  primerosHechos: number;
};
/** De esa línea no llegó ese día ningún dato de esa fuente, entre lo que el usuario ve: no se sabe si está en hora. */
export type FuenteSinDatos = { linea: LineaDeLaConcesion; fuente: CanalDeTransicion };
export type DesfasesDelDia = {
  dia: string;
  fuentes: FuenteConDesfase[];
  sinDatos: FuenteSinDatos[];
};

/**
 * Las líneas del alcance del usuario (contrato 7.2.10.2), o solo la pedida. Salen de su permiso y no de los datos: así
 * `sinDatos` no deja saber qué informaron otros.
 */
function lineasDe(usuario: Usuario, pedida: string | undefined): LineaDeLaConcesion[] {
  const { lineas } = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  return LINEAS_DE_LA_CONCESION.filter(
    (linea) => (lineas === SIN_RESTRICCION || lineas.includes(linea)) && (pedida === undefined || pedida === linea),
  );
}

/** Las fuentes con desfase de un día argentino, por la hora de recepción: la de origen es la que puede estar corrida. */
export async function listarDesfases(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  filtro: { dia?: string; linea?: string } = {},
): Promise<DesfasesDelDia> {
  const { dia, desde, hasta } = diaDe(filtro.dia, ahoraDe(deps));
  const operador = sql<string | null>`case when t.fuente = 'operador' then t.operador_empresa_id end`;
  let consulta = deps.db
    .selectFrom("trafico.transiciones_de_circulacion as t")
    .select((eb) => {
      const cuantos = () => eb.fn.countAll<number>();
      return [
        "t.linea",
        "t.fuente",
        operador.as("operadorEmpresaId"),
        sql<number>`${cuantos()}::int`.as("informados"),
        sql<number>`(${cuantos().filterWhere("t.desfase_segundos", ">", 0)})::int`.as("adelantados"),
        eb.fn.max("t.desfase_segundos").filterWhere("t.desfase_segundos", ">", 0).as("mayorAdelantoSegundos"),
        sql<number>`(${cuantos().filterWhere("t.desfase_segundos", "<", 0)})::int`.as("atrasados"),
        eb.fn.min("t.desfase_segundos").filterWhere("t.desfase_segundos", "<", 0).as("mayorAtrasoSegundos"),
        sql<number>`(${cuantos()
          .filterWhere("t.desfase_segundos", "is not", null)
          .filterWhere("t.orden", "=", ORDEN_DEL_PRIMER_HECHO)})::int`.as("primerosHechos"),
      ];
    })
    .where("t.fuente", "<>", "cct")
    .where("t.hora_de_recepcion", ">=", desde)
    .where("t.hora_de_recepcion", "<", hasta)
    .where(visiblesPara(usuario)("t"))
    .groupBy(["t.linea", "t.fuente", operador])
    .orderBy("t.linea")
    .orderBy("t.fuente")
    .orderBy(operador);
  if (filtro.linea) consulta = consulta.where("t.linea", "=", filtro.linea);
  const grupos = (await consulta.execute()) as FuenteConDesfase[];
  return {
    dia,
    fuentes: grupos.filter((g) => g.adelantados + g.atrasados > 0),
    sinDatos: lineasDe(usuario, filtro.linea).flatMap((linea) =>
      FUENTES_EXTERNAS.filter((fuente) => !grupos.some((g) => g.linea === linea && g.fuente === fuente)).map(
        (fuente) => ({ linea, fuente }),
      ),
    ),
  };
}
