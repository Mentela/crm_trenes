// Dar de baja una estación, un paso a nivel, una obra de arte o un segmento de una capa de la vía que se cargó por error o
// está en km que no son de la concesión, por HTTP (T1-514; REQ-RED-004 y REQ-RED-007; circular 5, C62): el concesionario, con
// alcance sobre el ramal, con motivo y hasta el Acta de TdP de la línea (contrato 5.4.2 y 9.6.7). Con un acta pendiente
// tampoco: se confirmaría otra red que la que se registró.
//
// No borra ni pisa nada (`0028-baja-de-elementos-mal-cargados.sql`): el elemento sigue como se cargó y ninguna lectura lo
// cuenta (`dadosDeBaja.ts`). No mira los tramos: el elemento sale primero y después el tramo que lo sostenía (T1-497).
import { auditar } from "@crm/auditoria";
import { sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { noEncontrado } from "@crm/nucleo";
import type { RawBuilder } from "kysely";
import {
  type DatosElementoDadoDeBaja,
  EVENTOS_DE_RED_FERROVIARIA,
  type TipoDeElementoDadoDeBaja,
} from "../contratos.ts";
import {
  type Dependencia,
  EXIGIDA_SIN_ACTO,
  elementoConDependencias,
  elementoYaDadoDeBaja,
  recursoDelElemento,
} from "../dominio/bajaDeElementos.ts";
import { sinNombreDeArchivo } from "../dominio/textosEnLaAuditoria.ts";
import { cambioInvalido, type FechaCivil, fechaCivilEnArgentina, validarCambio } from "../dominio/vigencia.ts";
import { bloquearCapasDelRamal, insertarCambio, versionesDelSegmento } from "./capas.ts";
import { cargar } from "./cargaInicial.ts";
import { condicionesDelPaso } from "./condicionLegal.ts";
import { candadoDelElemento, estaDadoDeBaja } from "./dadosDeBaja.ts";
import { atributosALaFecha } from "./datosDeEstacion.ts";
import { type DependenciasDeEscritura, exigirMotivo, type TablasDeEscritura } from "./escrituraDelUsuario.ts";
import { obrasConSusDatos } from "./obrasDeArte.ts";
import { inicioDelPaso, pasosConSusDatos, SIN_FECHA } from "./pasosANivel.ts";
import { exigirSinActaPendiente } from "./tramosMalCargados.ts";
import { marcarReemplazadas, PARTICION_DE_SEGMENTO, segmentoSinAutor } from "./versionesDeSegmento.ts";

type Trx = Transaction<TablasDeEscritura>;

export type EntradaDeBajaDeEstacion = { estacionId: string; motivo: string };
export type EntradaDeBajaDePaso = { pasoANivelId: string; motivo: string };
export type EntradaDeBajaDeObra = { obraDeArteId: string; motivo: string };
/** Un segmento con la clase exigida sale con el acto de la AC (contrato 9.6.7). */
export type EntradaDeBajaDeSegmento = { segmentoId: string; motivo: string; acto?: string; actoFecha?: FechaCivil };

export type ElementoSacado = DatosElementoDadoDeBaja & { pagina: number | null; fila: number | null; motivo: string };

/** Lo que hay que saber de un elemento para sacarlo. `antes` es lo que valía, para la auditoría. */
type QueSale = Pick<ElementoSacado, "kmDesde" | "kmHasta" | "capa" | "vigenteDesde" | "pagina" | "fila"> & {
  antes: unknown;
  dependencias: Dependencia[];
  /** No sale sin un acto de la AC. */
  pideActo?: boolean;
  /** Las versiones del segmento que valen, que la baja marca. */
  versiones?: string[];
};

type CasoDeBaja = {
  tipo: TipoDeElementoDadoDeBaja;
  nombre: string;
  /** La línea y el ramal del elemento, esté o no dado de baja. */
  donde: (id: string) => RawBuilder<{ linea: string; ramal: string }>;
  leer: (trx: Trx, id: string) => Promise<QueSale>;
};

/** Los cambios del elemento que tienen un acto. */
async function actosDe(trx: Trx, cuales: RawBuilder<boolean>): Promise<Dependencia[]> {
  const { rows } = await sql<{ id: string; fecha: FechaCivil }>`
    select c.id::text as id, c.acto_fecha::text as fecha from red_ferroviaria.cambios c
     where c.acto is not null and ${cuales} order by c.id`.execute(trx);
  return rows.map(({ id, fecha }) => ({ que: "acto", cambioId: id, fecha }));
}

/** Los registros que nombran al elemento, de los que hay al menos uno. */
async function registrosDe(
  trx: Trx,
  consultas: Partial<Record<Exclude<Dependencia["que"], "acto">, RawBuilder<unknown>>>,
): Promise<Dependencia[]> {
  const dependencias: Dependencia[] = [];
  for (const [que, desde] of Object.entries(consultas)) {
    const { rows } = await sql<{ cantidad: number }>`select count(*)::int as cantidad from ${desde}`.execute(trx);
    const cantidad = rows[0]?.cantidad ?? 0;
    if (cantidad > 0) dependencias.push({ que: que as Exclude<Dependencia["que"], "acto">, cantidad });
  }
  return dependencias;
}

const vinculadosA = (tipo: "punto" | "paso-a-nivel" | "obra-de-arte", id: string) =>
  sql`red_ferroviaria.activos where vinculo_tipo = ${tipo} and vinculo_id = ${id}::bigint`;

async function leerEstacion(trx: Trx, id: string): Promise<QueSale> {
  const { rows } = await sql<{ km: string; desde: FechaCivil; hasta: FechaCivil | null; antes: unknown }>`
    select k.km::text as km, k.vigente_hasta::text as hasta,
           (select greatest(min(x.vigente_desde), '0001-01-01')::text from red.km_de_estaciones x
             where x.estacion = e.id) as desde,
           jsonb_build_object('nombre', e.nombre, 'tipo', p.tipo, 'fuente', p.fuente,
             'km', (select jsonb_agg(jsonb_build_object('km', x.km, 'vigenteDesde', x.vigente_desde,
                                                        'vigenteHasta', x.vigente_hasta) order by x.vigente_desde)
                      from red.km_de_estaciones x where x.estacion = e.id)) as antes
      from red.estaciones e
      join lateral (select * from red.km_de_estaciones x where x.estacion = e.id
                     order by x.vigente_desde desc limit 1) k on true
      left join ${atributosALaFecha("9999-12-31")} p on p.estacion_id = e.id
     where e.id = ${id}::bigint`.execute(trx);
  if (!rows[0]) throw noEncontrado("Estación", id);
  const { km, desde, hasta, antes } = rows[0];
  const dependencias = await actosDe(trx, sql<boolean>`c.recurso = ${`estacion/${id}`}`);
  if (hasta !== null) dependencias.push({ que: "baja-con-fecha", cantidad: 1 });
  dependencias.push(...(await registrosDe(trx, { "activo-vinculado": vinculadosA("punto", id) })));
  const enElKm = { kmDesde: Number(km), kmHasta: Number(km), capa: null, pagina: null, fila: null };
  return { ...enElKm, vigenteDesde: desde, antes, dependencias };
}

async function leerPaso(trx: Trx, id: string): Promise<QueSale> {
  const { rows } = await sql<{ km: string; pagina: number; fila: number; hasta: FechaCivil | null; antes: unknown }>`
    select p.km::text as km, p.pagina, p.fila, p.vigente_hasta::text as hasta, to_jsonb(p) as antes
      from ${pasosConSusDatos(SIN_FECHA, sql<boolean>`b.id = ${id}::bigint`)} p`.execute(trx);
  if (!rows[0]) throw noEncontrado("Paso a nivel", id);
  const { km, pagina, fila, hasta, antes } = rows[0];
  const dependencias = await actosDe(trx, sql<boolean>`c.recurso = ${`paso-a-nivel/${id}`}`);
  // La condición corregida a «sin dato» desde el principio ya no vale: era también un error de carga (T1-446).
  const condiciones = (await condicionesDelPaso(trx, id)).length;
  if (condiciones > 0) dependencias.push({ que: "condicion-legal", cantidad: condiciones });
  if (hasta !== null) dependencias.push({ que: "baja-con-fecha", cantidad: 1 });
  dependencias.push(
    ...(await registrosDe(trx, {
      "accion-legal": sql`red_ferroviaria.acciones_legales_de_pasos where paso_a_nivel_id = ${id}::bigint`,
      "autoridad-vial": sql`red_ferroviaria.autoridades_viales_de_pasos where paso_a_nivel_id = ${id}::bigint`,
      "senal-colocada": sql`red_ferroviaria.senales_colocadas_en_pasos where paso_a_nivel_id = ${id}::bigint`,
      "activo-vinculado": vinculadosA("paso-a-nivel", id),
    })),
  );
  const vigenteDesde = await inicioDelPaso(trx, id);
  return { kmDesde: Number(km), kmHasta: Number(km), capa: null, pagina, fila, vigenteDesde, antes, dependencias };
}

async function leerObra(trx: Trx, id: string): Promise<QueSale> {
  const { rows } = await sql<{ km: string; pagina: number; fila: number; desde: FechaCivil; antes: unknown }>`
    select o.km::text as km, o.pagina, o.fila, o.vigente_desde::text as desde, to_jsonb(o) as antes
      from ${obrasConSusDatos(SIN_FECHA)} o where o.id = ${id}::bigint`.execute(trx);
  if (!rows[0]) throw noEncontrado("Obra de arte", id);
  const { km, pagina, fila, desde, antes } = rows[0];
  const dependencias = [
    ...(await actosDe(trx, sql<boolean>`c.recurso = ${`obra-de-arte/${id}`}`)),
    // La del inventario inicial vino con la fila; la de una inspección es un registro de alguien que la vio.
    ...(await registrosDe(trx, {
      inspeccion: sql`red_ferroviaria.calificaciones_de_obras_de_arte
                       where obra_de_arte_id = ${id}::bigint and origen = 'inspeccion'`,
      "activo-vinculado": vinculadosA("obra-de-arte", id),
    })),
  ];
  return {
    ...{ kmDesde: Number(km), kmHasta: Number(km), capa: null, pagina, fila },
    ...{ vigenteDesde: desde, antes, dependencias },
  };
}

async function leerSegmento(trx: Trx, id: string): Promise<QueSale> {
  await sql`select id from red_ferroviaria.segmentos_de_capa where segmento_id = ${id}::bigint for update`.execute(trx);
  const versiones = await versionesDelSegmento(trx, { segmentoId: id });
  const [primera, ultima] = [versiones[0], versiones.at(-1)];
  if (!primera || !ultima) throw noEncontrado("Segmento", id);
  const { rows } = await sql<{ pagina: number | null; fila: number | null }>`
    select coalesce(a.pagina, l.pagina) as pagina, coalesce(a.fila, l.fila) as fila
      from red_ferroviaria.segmentos_de_capa s
      left join red_ferroviaria.filas_del_anexo_iii a on a.id = s.fila_del_anexo_iii_id
      left join red_ferroviaria.filas_de_activos_lineales l on l.id = s.fila_de_activos_lineales_id
     where s.segmento_id = ${id}::bigint and coalesce(a.id, l.id) is not null
     order by s.id limit 1`.execute(trx);
  // Todo cambio que lo respalda o lo respaldó, también el de una versión ya reemplazada. Una parte además arrastra los del
  // segmento del que nació, y los del que nació ese, hasta que se partió: el corte le cambia los km que respaldaba el acto,
  // y sin esto dependería del orden en que se partió. Se corta por el id de la versión y no por el del cambio, porque el
  // acto que corre un tramo se registra antes de partir (`correrCapas`): la parte que quedó en su km no cambió por él.
  const dependencias = await actosDe(
    trx,
    sql<boolean>`(c.recurso = ${`segmento/${id}`} or c.id in (
      with recursive origen (segmento_id, antes_de) as (
        select ${id}::bigint, null::bigint
        union all
        -- El id de un segmento es el de su primera versión. La última partición que lo nombra es la que lo hizo nacer: las
        -- anteriores vienen con las versiones que se copiaron enteras.
        select n.de, o.segmento_id
          from origen o
         cross join lateral (
           select split_part(p.recurso, '/', 2)::bigint as de
             from red_ferroviaria.segmentos_de_capa s
             join red_ferroviaria.cambios p on p.id = s.cambio_id and p.tipo = ${PARTICION_DE_SEGMENTO}
            where s.segmento_id = o.segmento_id and p.recurso <> 'segmento/' || o.segmento_id
            order by p.id desc limit 1
         ) n
      )
      select x.cambio_id from origen o
        join red_ferroviaria.segmentos_de_capa s
          on s.segmento_id = o.segmento_id and (o.antes_de is null or s.id < o.antes_de)
       cross join lateral (
         select s.cambio_id union all select s.reemplazada_por where o.antes_de is null
         union all select r.value::bigint from jsonb_each_text(coalesce(s.respaldos, '{}')) r
       ) x (cambio_id)))`,
  );
  return {
    ...{ kmDesde: ultima.kmDesde, kmHasta: ultima.kmHasta, capa: ultima.capa },
    ...{ pagina: rows[0]?.pagina ?? null, fila: rows[0]?.fila ?? null },
    vigenteDesde: primera.vigenteDesde,
    antes: { versiones: versiones.map(segmentoSinAutor) },
    dependencias,
    pideActo: versiones.some((v) => v.capa === "clase" && v.valor.exigida !== null),
    versiones: versiones.map((v) => v.versionId),
  };
}

const ESTACION: CasoDeBaja = {
  tipo: "estacion",
  nombre: "Estación",
  donde: (id) => sql`select r.linea, e.ramal from red.estaciones e join red.ramales r on r.id = e.ramal
                      where e.id = ${id}::bigint`,
  leer: leerEstacion,
};
const PASO: CasoDeBaja = {
  tipo: "paso-a-nivel",
  nombre: "Paso a nivel",
  donde: (id) => sql`select linea, ramal from red_ferroviaria.pasos_a_nivel where id = ${id}::bigint`,
  leer: leerPaso,
};
const OBRA: CasoDeBaja = {
  tipo: "obra-de-arte",
  nombre: "Obra de arte",
  donde: (id) => sql`select linea, ramal from red_ferroviaria.obras_de_arte where id = ${id}::bigint`,
  leer: leerObra,
};
const SEGMENTO: CasoDeBaja = {
  tipo: "segmento-de-capa",
  nombre: "Segmento",
  donde: (id) =>
    sql`select linea, ramal from red_ferroviaria.segmentos_de_capa where segmento_id = ${id}::bigint limit 1`,
  leer: leerSegmento,
};

/**
 * Da de baja un elemento mal cargado: no cuenta a ninguna fecha y repetir la importación no lo trae de vuelta. Rechaza uno que
 * no está (404) o ya dado de baja (409), uno con un acto del Concedente o del que dependen otros registros
 * (`elemento-con-dependencias`, 409, con la lista) y un segmento con clase exigida sin el acto de la AC (422).
 */
const darDeBaja =
  <E extends { motivo: string; acto?: string; actoFecha?: FechaCivil }>(
    caso: CasoDeBaja,
    idDe: (entrada: E) => string,
  ) =>
  (deps: DependenciasDeEscritura, usuario: Usuario, entrada: E): Promise<ElementoSacado> => {
    const { tipo } = caso;
    const id = idDe(entrada);
    const ubicar = async (trx: Trx) => {
      const { rows } = await caso.donde(id).execute(trx);
      if (!rows[0]) throw noEncontrado(caso.nombre, id);
      return rows[0];
    };
    return cargar(deps, usuario, entrada, ubicar, async (trx, contexto, reloj) => {
      const motivo = exigirMotivo(entrada.motivo);
      const { linea, ramal } = await ubicar(trx);
      await exigirSinActaPendiente(trx, linea);
      // Lo que cambia un elemento sin el candado de la línea (una inspección, una autoridad vial, una clase) toma el suyo.
      if (tipo === "segmento-de-capa") await bloquearCapasDelRamal(trx, ramal);
      else await candadoDelElemento(tipo, id).execute(trx);
      if (await estaDadoDeBaja(trx, tipo, id)) throw elementoYaDadoDeBaja(tipo, id);
      const { antes, dependencias, pideActo, versiones, ...sale } = await caso.leer(trx, id);
      if (dependencias.length > 0) throw elementoConDependencias(tipo, id, dependencias);
      const { acto, actoFecha } = entrada;
      if (pideActo && (acto ?? "").trim() === "") throw cambioInvalido([EXIGIDA_SIN_ACTO]);

      // Mal cargado: no vale desde su propio principio (REQ-RED-033).
      const cambio = validarCambio(
        { vigenteDesde: sale.vigenteDesde, fundamento: motivo, acto, actoFecha },
        { autor: contexto.actor, hoy: fechaCivilEnArgentina(reloj.ahora()) },
      );
      const recurso = recursoDelElemento(tipo);
      const cambioId = await insertarCambio(trx, `${recurso}/${id}`, `baja-de-${recurso}`, cambio);
      const { kmDesde, kmHasta, capa, pagina, fila } = sale;
      await trx
        .insertInto("red_ferroviaria.bajas_de_elementos")
        .values({
          ...{ tipo, elemento_id: id, linea, ramal, km_desde: kmDesde, km_hasta: kmHasta },
          ...{ capa, pagina, fila, cambio_id: cambioId },
        })
        .execute();
      await marcarReemplazadas(trx, versiones ?? [], cambioId);

      const { vigenteDesde } = sale;
      const datos: DatosElementoDadoDeBaja = {
        tipo,
        elementoId: id,
        linea,
        ramal,
        kmDesde,
        kmHasta,
        capa,
        vigenteDesde,
      };
      const despues = { ...datos, pagina, fila, motivo, acto: cambio.acto, actoFecha: cambio.actoFecha };
      await auditar<TablasDeEscritura>(trx, {
        actor: contexto.actor,
        accion: "dar-de-baja-por-mal-cargado",
        recurso: `red-ferroviaria.${tipo === "estacion" ? "punto" : tipo}/${id}`,
        antes: sinNombreDeArchivo(antes),
        despues,
      });
      await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.elementoDadoDeBaja, datos });
      return { ...datos, pagina, fila, motivo };
    });
  };

export const darDeBajaEstacion = darDeBaja<EntradaDeBajaDeEstacion>(ESTACION, (e) => e.estacionId);
export const darDeBajaPasoMalCargado = darDeBaja<EntradaDeBajaDePaso>(PASO, (e) => e.pasoANivelId);
export const darDeBajaObraDeArte = darDeBaja<EntradaDeBajaDeObra>(OBRA, (e) => e.obraDeArteId);
export const darDeBajaSegmentoDeCapa = darDeBaja<EntradaDeBajaDeSegmento>(SEGMENTO, (e) => e.segmentoId);
