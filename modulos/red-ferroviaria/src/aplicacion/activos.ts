// Otros activos de la infraestructura ubicados por ramal y km (REQ-RED-019) y el tablero de la carga por clase de la
// taxonomía del técnico 26.1.1.
//
// El alta, en una sola transacción: lee la línea del ramal, comprueba que el elemento vinculado existe y es del mismo
// ramal (la barrera a su PaN, el ADV a su patio), guarda el activo, lo audita y publica `red-ferroviaria.activo-
// registrado`. Un activo solo se agrega (contrato 24.3.3). Las lecturas reciben la fecha explícita.
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { ErrorDeDominio, noEncontrado } from "@crm/nucleo";
import type { TablasDeRed } from "@crm/red";
import type { RawBuilder } from "kysely";
import {
  type ActivoDeLaRed,
  type Conexion,
  type DatosActivoRegistrado,
  EVENTOS_DE_RED_FERROVIARIA,
} from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import {
  armarTablero,
  CLASES_DE_ACTIVO,
  type ClaseDeActivo,
  type DatosDeActivo,
  type FilaDelTablero,
  TAXONOMIA_DE_ACTIVOS,
  type TipoDeVinculo,
  type UbicacionDelActivo,
  type Vinculo,
  validarActivo,
} from "../dominio/activos.ts";
import { esFechaCivil, type FechaCivil } from "../dominio/vigencia.ts";
import { candadoDelElemento, noDadoDeBaja } from "./dadosDeBaja.ts";
import { fechaInvalida } from "./puntos.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

type Tablas = TablasDeRedFerroviaria & Pick<TablasDeRed, "red.ramales">;

/** El elemento vinculado no existe o es de otro ramal (REQ-RED-019). */
export const vinculoInvalido = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "activo-invalido",
    titulo: "El activo no se puede registrar",
    estado: 422,
    detalle,
    errores: [{ campo: "vinculo", mensaje: detalle }],
  });

const NOMBRE_DEL_VINCULO: Record<TipoDeVinculo, string> = {
  activo: "El activo",
  "paso-a-nivel": "El paso a nivel",
  "obra-de-arte": "La obra de arte",
  punto: "El punto de la red",
};

/** El ramal del elemento vinculado, o `undefined` si no existe. */
async function ramalDelVinculo(trx: Conexion, vinculo: Vinculo): Promise<string | undefined> {
  const id = sql`${vinculo.id}::bigint`;
  const consulta = {
    activo: sql<{ ramal: string }>`select ramal from red_ferroviaria.activos where id = ${id}`,
    "paso-a-nivel": sql<{
      ramal: string;
    }>`select ramal from red_ferroviaria.pasos_a_nivel where id = ${id} and ${noDadoDeBaja("paso-a-nivel", id)}`,
    "obra-de-arte": sql<{
      ramal: string;
    }>`select ramal from red_ferroviaria.obras_de_arte where id = ${id} and ${noDadoDeBaja("obra-de-arte", id)}`,
    punto: sql<{
      ramal: string;
    }>`select ramal from red_ferroviaria.puntos_de_la_red where estacion_id = ${id} and ${noDadoDeBaja("estacion", id)}`,
  }[vinculo.tipo];
  return (await consulta.execute(trx)).rows[0]?.ramal;
}

/**
 * Registra un activo de la infraestructura con su clase de la taxonomía del técnico 26.1.1, ubicado por ramal y km
 * (puntual) o km desde y hasta (lineal), y opcionalmente vinculado a otro elemento (REQ-RED-019). Rechaza un activo
 * inválido o un vínculo que no existe o es de otro ramal (`activo-invalido`, 422) y un ramal que no está en la red
 * (404).
 */
export async function registrarActivo<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeActivo,
  contexto: ContextoDeEscritura,
): Promise<ActivoDeLaRed> {
  const activo = validarActivo(entrada);
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    const ramal = await trx.selectFrom("red.ramales").select("linea").where("id", "=", activo.ramal).executeTakeFirst();
    if (!ramal) throw noEncontrado("Ramal", activo.ramal);
    if (activo.vinculo) {
      // Ordenado con la baja por mal cargado de lo que vincula (T1-514).
      const { tipo, id } = activo.vinculo;
      if (tipo !== "activo") await candadoDelElemento(tipo === "punto" ? "estacion" : tipo, id).execute(trx);
      const ramalVinculado = await ramalDelVinculo(trx, activo.vinculo);
      const nombre = NOMBRE_DEL_VINCULO[activo.vinculo.tipo];
      if (ramalVinculado === undefined) throw vinculoInvalido(`${nombre} ${activo.vinculo.id} no existe`);
      if (ramalVinculado !== activo.ramal) {
        throw vinculoInvalido(`${nombre} ${activo.vinculo.id} es del ramal ${ramalVinculado}, no de ${activo.ramal}`);
      }
    }
    const u = activo.ubicacion;
    const { rows } = await sql<{ id: string }>`
      insert into red_ferroviaria.activos (linea, ramal, clase, km, km_desde, km_hasta, descripcion, fuente,
             vinculo_tipo, vinculo_id, vigente_desde, actor)
      values (${ramal.linea}, ${activo.ramal}, ${activo.clase}, ${u.tipo === "puntual" ? u.km.toFixed(3) : null},
              ${u.tipo === "lineal" ? u.kmDesde.toFixed(3) : null}, ${u.tipo === "lineal" ? u.kmHasta.toFixed(3) : null},
              ${activo.descripcion}, ${activo.fuente}, ${activo.vinculo?.tipo ?? null},
              ${activo.vinculo === null ? null : sql`${activo.vinculo.id}::bigint`}, ${activo.vigenteDesde}::date,
              ${contexto.actor})
      returning id::text as id`.execute(trx);
    const datos: DatosActivoRegistrado = {
      activoId: (rows[0] as { id: string }).id,
      linea: ramal.linea,
      ramal: activo.ramal,
      clase: activo.clase,
      categoria: TAXONOMIA_DE_ACTIVOS[activo.clase].categoria,
      ubicacion: activo.ubicacion,
      descripcion: activo.descripcion,
      fuente: activo.fuente,
      vinculo: activo.vinculo,
      vigenteDesde: activo.vigenteDesde,
    };
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "crear",
      recurso: `red-ferroviaria.activo/${datos.activoId}`,
      despues: datos,
    });
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.activoRegistrado, datos });
    return datos;
  });
}

type FilaDeActivo = {
  id: string;
  linea: string;
  ramal: string;
  clase: ClaseDeActivo;
  km: string | null;
  km_desde: string | null;
  km_hasta: string | null;
  descripcion: string;
  fuente: string;
  vinculo_tipo: TipoDeVinculo | null;
  vinculo_id: string | null;
  vigente_desde: string;
};

/**
 * Los activos registrados hasta `fecha` (de una línea, un ramal o una clase), por ramal y km (REQ-RED-019). Rechaza una
 * fecha inválida (`ubicacion-invalida`, 400).
 */
export async function activosALaFecha(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; linea?: string; ramal?: string; clase?: ClaseDeActivo },
): Promise<ActivoDeLaRed[]> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const condiciones: RawBuilder<boolean>[] = [sql<boolean>`vigente_desde <= ${consulta.fecha}::date`];
  if (consulta.linea !== undefined) condiciones.push(sql<boolean>`linea = ${consulta.linea}`);
  if (consulta.ramal !== undefined) condiciones.push(sql<boolean>`ramal = ${consulta.ramal}`);
  if (consulta.clase !== undefined) {
    if (!CLASES_DE_ACTIVO.includes(consulta.clase)) return [];
    condiciones.push(sql<boolean>`clase = ${consulta.clase}`);
  }
  const { rows } = await sql<FilaDeActivo>`
    select id::text as id, linea, ramal, clase, km::text as km, km_desde::text as km_desde, km_hasta::text as km_hasta,
           descripcion, fuente, vinculo_tipo, vinculo_id::text as vinculo_id, vigente_desde::text as vigente_desde
      from red_ferroviaria.activos
     where ${sql.join(condiciones, sql` and `)}
     order by linea, ramal, coalesce(km, km_desde), id`.execute(conexion);
  return rows.map((f) => {
    const ubicacion: UbicacionDelActivo =
      f.km !== null
        ? { tipo: "puntual", km: Number(f.km) }
        : { tipo: "lineal", kmDesde: Number(f.km_desde), kmHasta: Number(f.km_hasta) };
    return {
      activoId: f.id,
      linea: f.linea,
      ramal: f.ramal,
      clase: f.clase,
      categoria: TAXONOMIA_DE_ACTIVOS[f.clase].categoria,
      ubicacion,
      descripcion: f.descripcion,
      fuente: f.fuente,
      vinculo: f.vinculo_tipo === null ? null : { tipo: f.vinculo_tipo, id: f.vinculo_id as string },
      vigenteDesde: f.vigente_desde,
    };
  });
}

/**
 * El tablero de la carga (REQ-RED-019): una fila por clase de la taxonomía del técnico 26.1.1 con lo cargado hasta
 * `fecha` (de una línea o de toda la red). Las OdA y los PaN cuentan desde su inventario (los PaN que rigen ese día);
 * el resto, desde los activos. Una clase sin listado en el pliego y con cero elementos sale «pendiente de
 * relevamiento». Rechaza una fecha inválida (`ubicacion-invalida`, 400).
 */
export async function tableroDeLaCarga(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; linea?: string },
): Promise<FilaDelTablero[]> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const fecha = consulta.fecha;
  const deLaLinea = consulta.linea === undefined ? sql<boolean>`true` : sql<boolean>`linea = ${consulta.linea}`;
  const { rows } = await sql<{ clase: ClaseDeActivo; cantidad: number }>`
    select clase, count(*)::int as cantidad
      from red_ferroviaria.activos
     where vigente_desde <= ${fecha}::date and ${deLaLinea}
     group by clase
    union all
    select 'obra-de-arte', count(*)::int
      from red_ferroviaria.obras_de_arte o
     where vigente_desde <= ${fecha}::date and ${deLaLinea} and ${noDadoDeBaja("obra-de-arte", sql`o.id`)}
    union all
    select 'paso-a-nivel', count(*)::int
      from red_ferroviaria.pasos_a_nivel p
     where ${deLaLinea} and (p.vigente_hasta is null or p.vigente_hasta > ${fecha}::date)
       and ${noDadoDeBaja("paso-a-nivel", sql`p.id`)}
       and exists (select 1 from red_ferroviaria.atributos_de_pasos_a_nivel a
                    where a.paso_a_nivel_id = p.id and daterange(a.vigente_desde, a.vigente_hasta) @> ${fecha}::date)`.execute(
    conexion,
  );
  return armarTablero(Object.fromEntries(rows.map((f) => [f.clase, f.cantidad])));
}
