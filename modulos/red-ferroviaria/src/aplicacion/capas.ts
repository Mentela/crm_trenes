// Capas de atributos de la vía (REQ-RED-008) y clase de vía de cada segmento (REQ-RED-009). Las escrituras, en una sola
// transacción: el alta de un segmento toma un candado por ramal, rechaza el que se superpone con otro vigente de la
// misma capa, registra el cambio que lo respalda (REQ-RED-033), lo guarda, lo audita y publica
// `red-ferroviaria.segmento-de-capa-registrado`; el cambio de la clase bloquea la versión vigente, le pone la baja, crea
// la nueva, audita y publica `red-ferroviaria.clase-de-via-cambiada`. Las lecturas reciben el ejecutor del llamador y la
// fecha explícita: la consulta por ramal y km, los huecos por capa y línea, y la meta y la brecha de clase.
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { ErrorDeDominio, noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { TablasDeRed } from "@crm/red";
import type { RawBuilder } from "kysely";
import {
  type Conexion,
  type CorrimientoDeSegmento,
  EVENTOS_DE_RED_FERROVIARIA,
  type SegmentoDeCapaDeLaRed,
  type SegmentoDeClaseDeLaRed,
} from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import {
  type AtributosEnElKm,
  atributosEn,
  buscarSegmentoSuperpuesto,
  CAPAS,
  type Capa,
  type DatosDeSegmentoDeCapa,
  type HuecosDeCapaPorLinea,
  huecosDeCapas,
  type SegmentoDeCapa,
  segmentoSuperpuesto,
  type ValorDeClase,
  VIAS,
  type Via,
  validarSegmentoDeCapa,
} from "../dominio/capas.ts";
import {
  type BrechaDeClase,
  brechaDeClasePorLinea,
  type DatosDeCambioDeClase,
  type ObraComprometida,
  validarCambioDeClase,
} from "../dominio/claseDeVia.ts";
import type { LoQueRegia } from "../dominio/correccionDeCapas.ts";
import { normalizarKm } from "../dominio/km.ts";
import {
  enLaVia,
  type KmDeUnosDias,
  llevarSeguido,
  type Numeraciones,
  numeracionesDe,
} from "../dominio/numeraciones.ts";
import { cambioSinFundamento, sinNombreDeArchivo } from "../dominio/textosEnLaAuditoria.ts";
import {
  type CambioConVigencia,
  cambioInvalido,
  type DatosDelCambio,
  esFechaCivil,
  type FechaCivil,
  fechaCivilEnArgentina,
  type RespaldoDeDatos,
  validarCambio,
} from "../dominio/vigencia.ts";
import { type DecisionACargar, guardarDecisionDelRtv, taparFundamentos } from "./decisionesDelRtv.ts";
import { tramosALaFecha } from "./redALaFecha.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";
import { type ContextoDeEscritura, tramosDelRamal } from "./tramos.ts";

type Tablas = TablasDeRedFerroviaria & Pick<TablasDeRed, "red.ramales">;

/** El tipo de cambio que mira la base: solo con él se deja sin versión lo que iba antes del inicio (migración 0022). */
export const CORRECCION_DEL_INICIO = "correccion-del-inicio";

const RE_ID = /^\d{1,18}$/;

type FilaDeSegmento = {
  id: string;
  segmento_id: string;
  linea: string;
  ramal: string;
  capa: Capa;
  via: Via;
  km_desde: string;
  km_hasta: string;
  valor: Record<string, unknown>;
  vigente_desde: string;
  vigente_hasta: string | null;
  origen_tipo: "anexo-iii" | "activos-lineales" | null;
  origen_linea: string | null;
  origen_archivo: string | null;
  origen_pagina: number | null;
  origen_fila: number | null;
  cambio_vigente_desde: string;
  cambio_acto: string | null;
  cambio_acto_fecha: string | null;
  cambio_fundamento: string | null;
  cambio_autor: string;
  cambio_retroactivo: boolean;
  respaldos: RespaldoDeDatos[] | null;
};

/** Qué cambio respalda cada dato de una versión; sin nada guardado, todos los que tiene son del suyo. */
function respaldosDe(
  s: Pick<FilaDeSegmento, "valor" | "respaldos">,
  { autor: _autor, ...cambio }: CambioConVigencia,
): RespaldoDeDatos[] {
  const tieneDato = (campo: string) =>
    !campo.startsWith("valor/") || (s.valor[campo.slice("valor/".length)] ?? null) !== null;
  const todos = [{ campos: camposDe(s.valor), ...cambio }];
  return (s.respaldos ?? todos)
    .map((r) => ({ ...r, campos: r.campos.filter(tieneDato).sort() }))
    .filter((r) => r.campos.length > 0);
}

const camposDe = (valor: object) => [
  "via",
  "kmDesde",
  "kmHasta",
  "inicio",
  ...Object.keys(valor).map((dato) => `valor/${dato}`),
];

const aSegmento = (f: FilaDeSegmento): SegmentoDeCapaDeLaRed => {
  const cambio: CambioConVigencia = {
    vigenteDesde: f.cambio_vigente_desde,
    acto: f.cambio_acto,
    actoFecha: f.cambio_acto_fecha,
    fundamento: f.cambio_fundamento,
    autor: f.cambio_autor,
    retroactivo: f.cambio_retroactivo,
  };
  return {
    segmentoId: f.segmento_id,
    versionId: f.id,
    linea: f.linea,
    ramal: f.ramal,
    capa: f.capa,
    via: f.via,
    kmDesde: Number(f.km_desde),
    kmHasta: Number(f.km_hasta),
    valor: f.valor,
    origen:
      f.origen_tipo === null
        ? null
        : {
            tipo: f.origen_tipo,
            linea: f.origen_linea as string,
            archivo: f.origen_archivo as string,
            pagina: f.origen_pagina as number,
            fila: f.origen_fila as number,
          },
    vigenteDesde: f.vigente_desde,
    vigenteHasta: f.vigente_hasta,
    cambio,
    respaldos: respaldosDe(f, cambio),
  } as SegmentoDeCapaDeLaRed;
};

/**
 * Los segmentos que cumplen `donde` (alias `s`), con su cambio y la fila de la que salen (anexo III o activos lineales),
 * por ramal, capa y km. Nunca una versión reemplazada porque estaba mal cargada (T1-444): toda lectura pasa por acá.
 */
export async function leerSegmentos(conexion: Conexion, donde: RawBuilder<boolean>): Promise<SegmentoDeCapaDeLaRed[]> {
  const { rows } = await sql<FilaDeSegmento>`
    select s.id::text as id, s.segmento_id::text as segmento_id, s.linea, s.ramal, s.capa, s.via,
           s.km_desde::text as km_desde, s.km_hasta::text as km_hasta, s.valor,
           s.vigente_desde::text as vigente_desde, s.vigente_hasta::text as vigente_hasta,
           case when f.id is not null then 'anexo-iii' when a.id is not null then 'activos-lineales' end as origen_tipo,
           coalesce(f.linea, a.linea) as origen_linea, coalesce(f.archivo, a.archivo) as origen_archivo,
           coalesce(f.pagina, a.pagina) as origen_pagina, coalesce(f.fila, a.fila) as origen_fila,
           c.vigente_desde::text as cambio_vigente_desde, c.acto as cambio_acto,
           c.acto_fecha::text as cambio_acto_fecha, c.fundamento as cambio_fundamento, c.autor as cambio_autor,
           c.retroactivo as cambio_retroactivo,
           (select jsonb_agg(jsonb_build_object('campos', r.campos, 'vigenteDesde', b.vigente_desde::text, 'acto', b.acto,
                     'actoFecha', b.acto_fecha::text, 'fundamento', b.fundamento, 'retroactivo', b.retroactivo)
                     order by b.id)
              from (select value::bigint as cambio_id, array_agg(key) as campos from jsonb_each_text(s.respaldos)
                     group by value) r
              join red_ferroviaria.cambios b on b.id = r.cambio_id) as respaldos
      from red_ferroviaria.segmentos_de_capa s
      join red_ferroviaria.cambios c on c.id = s.cambio_id
      left join red_ferroviaria.filas_del_anexo_iii f on f.id = s.fila_del_anexo_iii_id
      left join red_ferroviaria.filas_de_activos_lineales a on a.id = s.fila_de_activos_lineales_id
     where s.reemplazada_por is null and (${donde})
     order by s.ramal, s.capa, least(s.km_desde, s.km_hasta), s.via, s.vigente_desde, s.id`.execute(conexion);
  return rows.map(aSegmento);
}

/** Las progresivas que tuvo cada tramo del ramal, para llevar unos km de un día a otro (`src/dominio/numeraciones.ts`). */
export const numeracionesDelRamal = async (conexion: Conexion, ramal: string): Promise<Numeraciones> =>
  numeracionesDe(await tramosDelRamal(conexion, ramal));

/** Las de varios ramales, leídas una vez cada uno. */
export function numeracionesPorRamal(conexion: Conexion): (ramal: string) => Promise<Numeraciones> {
  const leidas = new Map<string, Numeraciones>();
  return async (ramal) => {
    const n = leidas.get(ramal) ?? (await numeracionesDelRamal(conexion, ramal));
    leidas.set(ramal, n);
    return n;
  };
}

/**
 * Lo que se cargó alguna vez de clase, velocidad y carga por eje en esos ramales, también en versiones reemplazadas. Cada
 * una va en el orden en que se cargó y cuenta desde el día en que dijo empezar, aunque después se haya corrido el inicio de su segmento: si no, correrlo
 * borraría lo que regía. Es solo para decidir si hace falta un acto; la red se lee con `leerSegmentos`. `descartada` es la
 * que dejó de valer porque el inicio se corrió para adelante y otra ya regía ese día. `enLaVia` dice qué vía es: el mismo
 * número puede ser otra desde que un tramo se corrió (T1-517), y ahí lo que se cargó sigue contando para la que era.
 */
export async function loQueRegiaEn(
  conexion: Conexion,
  ramales: readonly string[],
): Promise<(LoQueRegia & { segmentoId: string; descartada: boolean })[]> {
  const { rows } = await sql<
    Pick<FilaDeSegmento, "segmento_id" | "ramal" | "capa" | "via" | "km_desde" | "km_hasta" | "valor"> & {
      desde: string;
      hasta: string | null;
      vale: boolean;
      descartada: boolean;
      no_vio: string[];
    }
  >`
    select s.segmento_id::text as segmento_id, s.ramal, s.capa, s.via, s.km_desde::text as km_desde,
           s.km_hasta::text as km_hasta, s.valor, s.vigente_desde::text as desde,
           s.vigente_hasta::text as hasta, s.reemplazada_por is null as vale,
           exists (select 1 from red_ferroviaria.segmentos_de_capa d
                     join red_ferroviaria.cambios c on c.id = d.reemplazada_por and c.tipo = ${CORRECCION_DEL_INICIO}
                    where d.segmento_id = s.segmento_id and d.reemplazada_por = s.reemplazada_por
                      and d.vigente_desde > s.vigente_desde) as descartada,
           -- Los corrimientos que esa versión no llegó a ver: dejó de valer antes, o al registrarlos (al correr un tramo se
           -- parte y se reemplaza en la misma transacción). Sus km siguen en la numeración de antes, empiece cuando empiece.
           array(select t.id::text from red_ferroviaria.tramos t
                   join red_ferroviaria.cambios k on k.id = t.cambio_id
                   join red_ferroviaria.cambios r on r.id = s.reemplazada_por
                  where t.ramal = s.ramal and (r.id <= k.id or r.registrado_en = k.registrado_en)
                    and exists (select 1 from red_ferroviaria.tramos a
                                 where a.tramo_id = t.tramo_id and a.vigente_desde < t.vigente_desde)) as no_vio
      from red_ferroviaria.segmentos_de_capa s
     where s.ramal in (${sql.join(ramales)}) and s.capa in ('clase', 'velocidad', 'carga-por-eje')
     order by s.id`.execute(conexion);
  const tramos = new Map<string, Awaited<ReturnType<typeof tramosDelRamal>>>();
  for (const ramal of ramales) tramos.set(ramal, await tramosDelRamal(conexion, ramal));
  const numeraciones = new Map<string, Numeraciones>();
  const queVio = ({ ramal, no_vio }: { ramal: string; no_vio: string[] }) => {
    const clave = `${ramal}/${no_vio.join()}`;
    const n =
      numeraciones.get(clave) ?? numeracionesDe((tramos.get(ramal) ?? []).filter((t) => !no_vio.includes(t.id)));
    numeraciones.set(clave, n);
    return n;
  };
  return rows.map((f) => ({
    enLaVia: enLaVia(queVio(f), { kmDesde: Number(f.km_desde), kmHasta: Number(f.km_hasta) }, f.desde),
    segmentoId: f.segmento_id,
    ramal: f.ramal,
    capa: f.capa,
    via: f.via,
    kmDesde: Number(f.km_desde),
    kmHasta: Number(f.km_hasta),
    valor: f.valor,
    desde: f.desde,
    hasta: f.hasta,
    vale: f.vale,
    descartada: f.descartada,
  }));
}

const fechaInvalida = (campo = "fecha") =>
  new ErrorDeDominio({
    codigo: "ubicacion-invalida",
    titulo: "Ubicación inválida",
    estado: 400,
    detalle: `${campo}: la fecha va como AAAA-MM-DD`,
    errores: [{ campo, mensaje: "La fecha va como AAAA-MM-DD" }],
  });

/** Un candado por ramal hasta el fin de la transacción: dos altas de segmentos del mismo ramal se ordenan. */
export async function bloquearCapasDelRamal(trx: Conexion, ramal: string) {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`red_ferroviaria.capas/${ramal}`}, 0))`.execute(trx);
}

export const describirSegmento = (s: SegmentoDeCapaDeLaRed) =>
  `el segmento ${s.segmentoId} de ${s.capa} del ramal ${s.ramal} (km ${s.kmDesde} a ${s.kmHasta}, vía ${s.via}, ` +
  `vigente desde el ${s.vigenteDesde}${s.vigenteHasta ? ` hasta el ${s.vigenteHasta}` : ""})`;

/** Lo que se inserta de un segmento, sin los km ni los días. */
type SegmentoAInsertar = Pick<SegmentoDeCapa, "capa" | "ramal" | "via" | "valor"> & {
  linea: string;
  cambioId: string;
  filaDelAnexoIIIId?: string | null;
  filaDeActivosLinealesId?: string | null;
};

/**
 * Guarda un segmento nuevo con los km de cada numeración (T1-517), como si se lo hubiera cargado antes de correr el tramo:
 * la primera versión la respalda lo que se carga, y los km de las que siguen, el acto que corrió el tramo (técnico 24.1.3).
 * Devuelve su id.
 */
export async function insertarEnCadaNumeracion(
  trx: Conexion,
  s: SegmentoAInsertar,
  dias: readonly KmDeUnosDias[],
): Promise<string> {
  const origen = {
    filaDelAnexoIIIId: s.filaDelAnexoIIIId ?? null,
    filaDeActivosLinealesId: s.filaDeActivosLinealesId ?? null,
  };
  let segmentoId: string | null = null;
  for (const suyos of dias) {
    if (segmentoId === null) {
      segmentoId = await insertarSegmento(trx, { ...s, ...origen, ...suyos, segmentoId });
      continue;
    }
    const cambioId = await cambioQueCorrio(trx, s.ramal, suyos);
    const { vigenteDesde } = suyos;
    const respaldadoPor = respaldosDeLaCopia(segmentoId, { campos: ["kmDesde", "kmHasta"], cambioId, vigenteDesde });
    await insertarSegmento(trx, { ...s, ...origen, ...suyos, cambioId, segmentoId, respaldadoPor });
  }
  return segmentoId as string;
}

/** El cambio de progresivas que rige desde ese día en esos km. */
async function cambioQueCorrio(trx: Conexion, ramal: string, suyos: KmDeUnosDias): Promise<string> {
  const { rows } = await sql<{ id: string }>`
    select t.cambio_id::text as id from red_ferroviaria.tramos t
     where t.ramal = ${ramal} and t.baja_cambio_id is null and t.vigente_desde = ${suyos.vigenteDesde}::date
       and t.cambio_id is not null
       and least(t.km_desde, t.km_hasta) < ${Math.max(suyos.kmDesde, suyos.kmHasta).toFixed(3)}::numeric
       and ${Math.min(suyos.kmDesde, suyos.kmHasta).toFixed(3)}::numeric < greatest(t.km_desde, t.km_hasta)
     order by t.id limit 1`.execute(trx);
  if (!rows[0]) throw new Error(`Ningún tramo del ramal ${ramal} se corrió el ${suyos.vigenteDesde}`);
  return rows[0].id;
}

/** Lo que cambió de km un segmento que se cargó con vigencia desde antes de uno o más corrimientos. */
export const corrimientosDe = (dias: readonly KmDeUnosDias[]): CorrimientoDeSegmento[] =>
  dias.slice(1).map(({ vigenteDesde, vigenteHasta, kmDesde, kmHasta }, i) => {
    const antes = dias[i] as KmDeUnosDias;
    return {
      vigenteDesde,
      vigenteHasta,
      antes: { kmDesde: antes.kmDesde, kmHasta: antes.kmHasta },
      despues: { kmDesde, kmHasta },
    };
  });

/**
 * Registra un segmento de una capa (REQ-RED-008) con el acto o el fundamento que lo respalda (REQ-RED-033). Un segmento
 * de clase con exigida pide el acto de la AC (REQ-RED-009). Rechaza uno inválido (`segmento-invalido` o
 * `cambio-invalido`, 422), un ramal que no está en la red (404) y uno que comparte km de la misma vía con otro vigente
 * de la misma capa (`segmento-superpuesto`, 409; también si otra alta lo gana en paralelo). Los km van en la numeración del
 * día en que empieza: si después el tramo se corrió, el segmento sigue en los km nuevos (T1-517), y si ahí quedaría en
 * pedazos separados, 422. Devuelve la primera versión. `rtv` es quien decide la velocidad o la carga por eje: lo exige
 * `cargarSegmentoDeCapa` (REQ-RED-010), y no vuelve en lo que devuelve ni va en el evento (Ley 25.326).
 */
export async function registrarSegmentoDeCapa<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeSegmentoDeCapa & Omit<DatosDelCambio, "vigenteDesde">,
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
  rtv?: DecisionACargar,
): Promise<SegmentoDeCapaDeLaRed> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const segmento = validarSegmentoDeCapa(entrada);
  const exigirActo = segmento.capa === "clase" && segmento.valor.exigida !== null;
  const cambio = validarCambio(
    {
      vigenteDesde: segmento.vigenteDesde,
      acto: entrada.acto,
      actoFecha: entrada.actoFecha,
      fundamento: entrada.fundamento,
    },
    { autor: contexto.actor, hoy, exigirActo },
  );
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    const ramal = await trx
      .selectFrom("red.ramales")
      .select("linea")
      .where("id", "=", segmento.ramal)
      .executeTakeFirst();
    if (!ramal) throw noEncontrado("Ramal", segmento.ramal);
    await bloquearCapasDelRamal(trx, segmento.ramal);
    const dias = llevarSeguido(
      await numeracionesDelRamal(trx, segmento.ramal),
      segmento,
      segmento.vigenteDesde,
      segmento,
      { campo: "kmHasta", comoSeguir: "Cargalo por partes, cortado ahí" },
    );
    const cargados = await leerSegmentos(trx, sql<boolean>`s.ramal = ${segmento.ramal} and s.capa = ${segmento.capa}`);
    const superpuesto = dias
      .map((suyos) => buscarSegmentoSuperpuesto(cargados, { ...segmento, ...suyos }))
      .find((s) => s !== undefined);
    if (superpuesto) throw segmentoSuperpuesto(`Esos km ya tienen ${describirSegmento(superpuesto)}`);

    const cambioId = await insertarCambio(trx, `ramal/${segmento.ramal}`, "segmento-de-capa", cambio);
    await guardarDecisionDelRtv(trx, [cambioId], { linea: ramal.linea, ramal: segmento.ramal, rtv });
    let id: string;
    try {
      id = await insertarEnCadaNumeracion(trx, { ...segmento, linea: ramal.linea, cambioId }, dias);
    } catch (error) {
      if ((error as { code?: unknown }).code === "23P01") {
        throw segmentoSuperpuesto(
          `Se superpone con otro segmento de ${segmento.capa} del ramal ${segmento.ramal} cargado al mismo tiempo`,
        );
      }
      throw error;
    }
    const registrado = {
      segmentoId: id,
      versionId: id,
      linea: ramal.linea,
      ...segmento,
      ...dias[0],
      origen: null,
      cambio,
      respaldos: respaldosDe({ valor: segmento.valor as Record<string, unknown>, respaldos: null }, cambio),
    } as SegmentoDeCapaDeLaRed;
    // Quien guarda una copia tiene que saber que después está en otros km.
    const corridos = dias.length > 1 ? { corrimientos: corrimientosDe(dias) } : {};
    await auditarSinTextos<Tablas>(trx, {
      ...{ de: "cambioDelRtv", actor: contexto.actor, linea: ramal.linea },
      accion: "crear",
      recurso: `red-ferroviaria.segmento-de-capa/${id}`,
      despues: { ...registrado, ...corridos, ...(rtv && { rtv }) },
    });
    // Ley 25.326, art. 4: un evento va a otros módulos y pierde la regla de quién ve el fundamento del RTV (`quienVeAlRtv.ts`).
    const publicado = rtv === undefined ? registrado : sinFundamento(registrado);
    await publicar(trx, {
      ...EVENTOS_DE_RED_FERROVIARIA.segmentoDeCapaRegistrado,
      datos: { ...publicado, ...corridos },
    });
    return registrado;
  });
}

const sinFundamento = (s: SegmentoDeCapaDeLaRed): SegmentoDeCapaDeLaRed => ({
  ...s,
  cambio: cambioSinFundamento(s.cambio),
  respaldos: s.respaldos.map((r) => cambioSinFundamento(r)),
});

/** Registra un cambio de la red (REQ-RED-033) y devuelve su id. */
export async function insertarCambio(
  trx: Transaction<Tablas> | Transaction<TablasDeRedFerroviaria>,
  recurso: string,
  tipo: string,
  cambio: CambioConVigencia,
): Promise<string> {
  const { id } = await (trx as Transaction<TablasDeRedFerroviaria>)
    .insertInto("red_ferroviaria.cambios")
    .values({
      recurso,
      tipo,
      vigente_desde: cambio.vigenteDesde,
      acto: cambio.acto,
      acto_fecha: cambio.actoFecha,
      fundamento: cambio.fundamento,
      autor: cambio.autor,
      retroactivo: cambio.retroactivo,
    })
    .returning(sql<string>`id::text`.as("id"))
    .executeTakeFirstOrThrow();
  return id;
}

/**
 * El `respaldos` de una versión copiada de `versionId` en la que `cambioId` tocó solo `campos`: los demás datos siguen
 * respaldados por el cambio que ya tenían. El inicio es de la primera versión: una que empieza por un cambio no lo lleva.
 */
export function respaldosDeLaCopia(
  versionId: string,
  { campos, cambioId, vigenteDesde }: { campos: readonly string[]; cambioId: string; vigenteDesde: FechaCivil },
): RawBuilder<string> {
  const nuevos = JSON.stringify(Object.fromEntries(campos.map((campo) => [campo, cambioId])));
  return sql<string>`(
    select (coalesce(o.respaldos, (
             select jsonb_object_agg(campo, o.cambio_id::text)
               from (select unnest(array['via', 'kmDesde', 'kmHasta', 'inicio']) as campo
                     union all select 'valor/' || jsonb_object_keys(o.valor)) c))
             - case when o.vigente_desde = ${vigenteDesde}::date then '' else 'inicio' end) || ${nuevos}::jsonb
      from red_ferroviaria.segmentos_de_capa o where o.id = ${versionId}::bigint)`;
}

/** Guarda una versión de un segmento y devuelve su id (la base completa `segmento_id` en la primera). */
export async function insertarSegmento(
  trx: Conexion,
  s: Pick<
    SegmentoDeCapa,
    "capa" | "ramal" | "via" | "kmDesde" | "kmHasta" | "valor" | "vigenteDesde" | "vigenteHasta"
  > & {
    linea: string;
    cambioId: string;
    filaDelAnexoIIIId: string | null;
    /** La fila del listado de activos lineales de la que sale (REQ-RED-011). */
    filaDeActivosLinealesId?: string | null;
    segmentoId: string | null;
    /** Solo en una versión copiada de otra (`respaldosDeLaCopia`). */
    respaldadoPor?: RawBuilder<string>;
  },
): Promise<string> {
  const { rows } = await sql<{ id: string }>`
    insert into red_ferroviaria.segmentos_de_capa (segmento_id, linea, ramal, capa, via, km_desde, km_hasta, valor,
           fila_del_anexo_iii_id, fila_de_activos_lineales_id, cambio_id, vigente_desde, vigente_hasta,
           respaldos)
    values (${s.segmentoId}::bigint, ${s.linea}, ${s.ramal}, ${s.capa}, ${s.via}, ${s.kmDesde.toFixed(3)},
            ${s.kmHasta.toFixed(3)}, ${JSON.stringify(s.valor)}::jsonb, ${s.filaDelAnexoIIIId}::bigint,
            ${s.filaDeActivosLinealesId ?? null}::bigint, ${s.cambioId}::bigint, ${s.vigenteDesde}::date,
            ${s.vigenteHasta}::date, ${s.respaldadoPor ?? null})
    returning id::text as id`.execute(trx);
  return (rows[0] as { id: string }).id;
}

/** La historia de un segmento, de la primera versión a la última, también si le cambió el km (vacía si no existe). */
export async function versionesDelSegmento(
  conexion: Conexion,
  consulta: { segmentoId: string },
): Promise<SegmentoDeCapaDeLaRed[]> {
  if (typeof consulta?.segmentoId !== "string" || !RE_ID.test(consulta.segmentoId)) return [];
  const versiones = await leerSegmentos(conexion, sql<boolean>`s.segmento_id = ${consulta.segmentoId}::bigint`);
  return versiones.sort((a, b) => (a.vigenteDesde < b.vigenteDesde ? -1 : 1));
}

/**
 * Cambia la clase de un segmento (REQ-RED-009): la recibida (inventario inicial), la actual o la exigida, con el patrón
 * de vigencia (REQ-RED-033). La exigida no se cambia sin un acto de la AC. Devuelve la versión nueva. Rechaza un
 * segmento que no existe (404), un cambio inválido o de un segmento que no es de clase, sin versión vigente o que rige
 * desde antes que la vigente (`cambio-invalido`, 422) y otro cambio del mismo segmento confirmado en paralelo
 * (`segmento-concurrente`, 409).
 */
export async function cambiarClaseDeVia<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeCambioDeClase & { segmentoId: string },
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<SegmentoDeClaseDeLaRed> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const segmentoId = String(entrada?.segmentoId ?? "");
  if (!RE_ID.test(segmentoId)) throw noEncontrado("Segmento", segmentoId);
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    await sql`select id from red_ferroviaria.segmentos_de_capa where segmento_id = ${segmentoId}::bigint for update`.execute(
      trx,
    );
    const versiones = await versionesDelSegmento(trx, { segmentoId });
    if (versiones.length === 0) throw noEncontrado("Segmento", segmentoId);
    const vigente = versiones.find((v) => v.vigenteHasta === null);
    if (vigente?.capa !== "clase") {
      throw cambioInvalido([
        {
          campo: "segmentoId",
          mensaje: vigente
            ? `El segmento ${segmentoId} es de ${vigente.capa}, no de clase de vía`
            : `El segmento ${segmentoId} ya tiene su baja: no se le cambia la clase`,
        },
      ]);
    }
    const { valor, cambio } = validarCambioDeClase(vigente.valor, entrada, { autor: contexto.actor, hoy });
    if (cambio.vigenteDesde <= vigente.vigenteDesde) {
      throw cambioInvalido([
        {
          campo: "vigenteDesde",
          mensaje: `El cambio tiene que regir después del inicio de la versión vigente (${vigente.vigenteDesde})`,
        },
      ]);
    }

    const cambioId = await insertarCambio(trx, `segmento/${segmentoId}`, "clase", cambio);
    let id: string;
    try {
      const baja = await sql`
        update red_ferroviaria.segmentos_de_capa set vigente_hasta = ${cambio.vigenteDesde}::date
         where id = ${vigente.versionId}::bigint and vigente_hasta is null`.execute(trx);
      if (Number(baja.numAffectedRows ?? 0) !== 1) throw segmentoConcurrente(segmentoId);
      id = await insertarSegmento(trx, {
        ...vigente,
        valor,
        vigenteDesde: cambio.vigenteDesde,
        vigenteHasta: null,
        cambioId,
        filaDelAnexoIIIId: null,
        segmentoId,
        respaldadoPor: respaldosDeLaCopia(vigente.versionId, {
          campos: (["recibida", "actual", "exigida"] as const)
            .filter((c) => valor[c] !== vigente.valor[c])
            .map((c) => `valor/${c}`),
          cambioId,
          vigenteDesde: cambio.vigenteDesde,
        }),
      });
    } catch (error) {
      const { code, constraint } = error as { code?: unknown; constraint?: unknown };
      if (code === "23P01" || code === "23001") throw segmentoConcurrente(segmentoId);
      if (code === "23514" && constraint === "clase_exigida_sin_acto") {
        throw cambioInvalido([{ campo: "acto", mensaje: "La clase exigida no cambia sin un acto de la AC" }]);
      }
      throw error;
    }

    const anterior: SegmentoDeClaseDeLaRed = { ...vigente, vigenteHasta: cambio.vigenteDesde };
    const [nueva] = (await leerSegmentos(trx, sql<boolean>`s.id = ${id}::bigint`)) as [SegmentoDeClaseDeLaRed];
    // REQ-RED-033: el cambio queda en la auditoría con la versión de antes y la de después.
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "cambiar-clase-de-via",
      recurso: `red-ferroviaria.segmento-de-capa/${segmentoId}`,
      antes: sinNombreDeArchivo(anterior),
      despues: sinNombreDeArchivo(nueva),
    });
    // El inicio de la clase lo pudo respaldar el motivo de un RTV, si se corrigió el de toda la importación.
    const [antes, despues] = (await taparFundamentos(trx, [anterior, nueva], () => false)) as [
      SegmentoDeClaseDeLaRed,
      SegmentoDeClaseDeLaRed,
    ];
    const { linea, ramal } = vigente;
    await publicar(trx, {
      ...EVENTOS_DE_RED_FERROVIARIA.claseDeViaCambiada,
      datos: sinNombreDeArchivo({ segmentoId, linea, ramal, anterior: antes, nueva: despues }),
    });
    return nueva;
  });
}

export const segmentoConcurrente = (segmentoId: string) =>
  new ErrorDeDominio({
    codigo: "segmento-concurrente",
    titulo: "El segmento cambió al mismo tiempo",
    estado: 409,
    detalle: `Otro cambio del segmento ${segmentoId} se registró al mismo tiempo: volvé a leerlo`,
  });

const esCapa = (valor: unknown): valor is Capa =>
  typeof valor === "string" && (CAPAS as readonly string[]).includes(valor);

/** Los segmentos que rigen en `fecha` (de una línea, un ramal o una capa, o de toda la red), por ramal, capa y km. */
export function segmentosDeCapaALaFecha(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; linea?: string; ramal?: string; capa?: Capa | readonly Capa[] },
): Promise<SegmentoDeCapaDeLaRed[]> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const capas = consulta.capa === undefined ? undefined : ([] as Capa[]).concat(consulta.capa).filter(esCapa);
  if (capas !== undefined && capas.length === 0) return Promise.resolve([]);
  const filtros = [
    sql`daterange(s.vigente_desde, s.vigente_hasta) @> ${consulta.fecha}::date`,
    consulta.linea === undefined ? sql`true` : sql`s.linea = ${consulta.linea}`,
    consulta.ramal === undefined ? sql`true` : sql`s.ramal = ${consulta.ramal}`,
    capas === undefined ? sql`true` : sql`s.capa in (${sql.join(capas)})`,
  ];
  return leerSegmentos(conexion, sql<boolean>`${sql.join(filtros, sql` and `)}`);
}

/** La respuesta de la consulta por ramal y km: el km normalizado y el valor de cada capa o «sin dato». */
export type AtributosDeLaUbicacion = {
  ramal: string;
  km: number;
  fecha: FechaCivil;
  via: Via | null;
  atributos: AtributosEnElKm<SegmentoDeCapaDeLaRed>;
};

/**
 * El valor de cada capa en el km del ramal a la fecha (REQ-RED-008), o «sin dato» donde la capa tiene un hueco. En el km
 * que comparten dos segmentos, el menor de los dos en cada vía (`segmentosDelKm`); con `via`, solo el de esa. Rechaza una
 * fecha inválida (`ubicacion-invalida`, 400) y un km inválido (`km-invalido`, 422).
 */
export async function atributosALaFecha(
  conexion: Conexion,
  consulta: { ramal: string; km: number | string; fecha: FechaCivil; via?: Via; capas?: readonly Capa[] },
): Promise<AtributosDeLaUbicacion> {
  const km = normalizarKm(consulta?.km);
  const ramal = String(consulta?.ramal ?? "");
  const via =
    consulta.via !== undefined && (VIAS as readonly string[]).includes(consulta.via) ? consulta.via : undefined;
  const segmentos = await segmentosDeCapaALaFecha(conexion, { fecha: consulta.fecha, ramal, capa: consulta.capas });
  const tramos = await tramosALaFecha(conexion, { fecha: consulta.fecha, ramal });
  return {
    ramal,
    km,
    fecha: consulta.fecha,
    via: via ?? null,
    atributos: atributosEn(segmentos, { ramal, km, fecha: consulta.fecha, via, tramos }),
  };
}

/**
 * Los km de la red concesionada que rige en `fecha` sin segmento de cada capa (REQ-RED-008), por capa y por línea, con
 * sus km. Vacío (km 0) en una capa y línea quiere decir que cada km concesionado tiene su valor.
 */
export async function huecosDeCapasALaFecha(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; linea?: string; capas?: readonly Capa[] },
): Promise<HuecosDeCapaPorLinea[]> {
  const capas = (consulta.capas ?? CAPAS).filter(esCapa);
  const tramos = (await tramosALaFecha(conexion, { fecha: consulta.fecha })).filter(
    (t) => consulta.linea === undefined || t.linea === consulta.linea,
  );
  const segmentos = await segmentosDeCapaALaFecha(conexion, {
    fecha: consulta.fecha,
    linea: consulta.linea,
    capa: capas,
  });
  return huecosDeCapas(tramos, segmentos, consulta.fecha, capas);
}

/**
 * La clase meta de cada segmento de clase y la brecha en km por línea a la fecha (REQ-RED-009): la recibida antes de la
 * TdP + 2 años o mientras haya una OO u OP comprometida sin habilitar en sus km; la exigida después. Un segmento sin
 * clase actual o sin meta queda «sin dato» y no cuenta como cumplido. Las obras las informa quien consulta (el módulo de
 * obras, cuando exista, con su propio puerto).
 */
export async function brechaDeClaseDeVia(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; tomaDePosesion: FechaCivil; linea?: string; obras?: readonly ObraComprometida[] },
): Promise<BrechaDeClase[]> {
  if (!esFechaCivil(consulta?.tomaDePosesion)) throw fechaInvalida("tomaDePosesion");
  const segmentos = (await segmentosDeCapaALaFecha(conexion, {
    fecha: consulta.fecha,
    linea: consulta.linea,
    capa: "clase",
  })) as SegmentoDeClaseDeLaRed[];
  return brechaDeClasePorLinea(
    segmentos.map((s) => ({ ...s, valor: s.valor as ValorDeClase })),
    { fecha: consulta.fecha, tomaDePosesion: consulta.tomaDePosesion, obras: consulta.obras ?? [] },
  );
}
