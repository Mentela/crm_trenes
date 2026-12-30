// Las capas de la vía que un tramo lleva encima se corren con él (T1-507; REQ-RED-003 y REQ-RED-008 a REQ-RED-011;
// contrato 5.4.2 y 9.6.7), en la transacción de `cambiarProgresivas`. Las seis capas: también la intervención y el régimen,
// que el acta no congela pero van por los mismos km.
//
// Un segmento que cubre más que el tramo se parte como lo parte `partirSegmentoDeClase`: con toda su historia y sin que
// ningún km cambie de valor ningún día. Después, cada versión que rige desde el cambio va a los km nuevos y deja su lugar
// como en una corrección: con la baja si seguía vigente, o reemplazada. Cada dato conserva el acto, el fundamento y el
// autor que ya tenía, y los km quedan respaldados por el acto que corre el tramo.
import { auditar } from "@crm/auditoria";
import { sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import {
  type Conexion,
  type CorrimientoDeSegmento,
  type DatosSegmentosDeCapaCorridos,
  EVENTOS_DE_RED_FERROVIARIA,
  type SegmentoDeCapaDeLaRed,
} from "../contratos.ts";
import {
  type CorrimientoDeTramo,
  correrVersiones,
  cortesDeLosSegmentos,
  type VersionCorrida,
  type VersionDelRamal,
} from "../dominio/corrimientoDeCapas.ts";
import { enMetros, extremosEnMetros } from "../dominio/km.ts";
import type { Numeraciones } from "../dominio/numeraciones.ts";
import { sinNombreDeArchivo } from "../dominio/textosEnLaAuditoria.ts";
import { type CambioConVigencia, cambioInvalido, type FechaCivil, validarCambio } from "../dominio/vigencia.ts";
import { bloquearCapasDelRamal, insertarCambio, leerSegmentos, versionesDelSegmento } from "./capas.ts";
import type { TablasDeEscritura } from "./escrituraDelUsuario.ts";
import { copiarVersion, marcarReemplazadas, partirSegmento, segmentoSinAutor } from "./versionesDeSegmento.ts";

type Trx = Transaction<TablasDeEscritura>;

/** Las versiones que valen de todos los segmentos del ramal, bloqueadas hasta el fin de la transacción. */
export async function bloquearSegmentosDelRamal(trx: Conexion, ramal: string): Promise<SegmentoDeCapaDeLaRed[]> {
  // El candado de las altas y las correcciones, y las filas, que es lo único que bloquea `cambiarClaseDeVia`.
  await bloquearCapasDelRamal(trx, ramal);
  await sql`select id from red_ferroviaria.segmentos_de_capa where ramal = ${ramal} order by id for update`.execute(
    trx,
  );
  return versionesDelRamal(trx, ramal);
}

const versionesDelRamal = (trx: Conexion, ramal: string) => leerSegmentos(trx, sql<boolean>`s.ramal = ${ramal}`);

/** Las versiones de cada segmento, de la primera a la última. */
function porSegmento(versiones: readonly SegmentoDeCapaDeLaRed[]): Map<string, SegmentoDeCapaDeLaRed[]> {
  const grupos = new Map<string, SegmentoDeCapaDeLaRed[]>();
  for (const v of [...versiones].sort((a, b) => (a.vigenteDesde < b.vigenteDesde ? -1 : 1))) {
    grupos.set(v.segmentoId, [...(grupos.get(v.segmentoId) ?? []), v]);
  }
  return grupos;
}

const comoVersiones = (segmentos: readonly SegmentoDeCapaDeLaRed[]) => segmentos as unknown as VersionDelRamal[];

/**
 * Corre los segmentos del ramal con su tramo. Se llama después de `rechazarSiDejaAlgoColgado`, con lo que devolvió
 * `bloquearSegmentosDelRamal` y con el cambio del tramo ya registrado. Audita cada segmento, con sus km de antes y de
 * después, y publica `red-ferroviaria.segmentos-de-capa-corridos`; si no hay nada que correr, no escribe nada.
 */
export async function correrCapas(
  trx: Trx,
  corrimiento: CorrimientoDeTramo & {
    linea: string;
    tramoId: string;
    cambio: CambioConVigencia;
    cambioId: string;
    segmentos: readonly SegmentoDeCapaDeLaRed[];
    /** Las del ramal antes de este corrimiento: en ellas están los km de lo que se parte. */
    numeraciones: Numeraciones;
    hoy: FechaCivil;
  },
): Promise<void> {
  const { nueva, linea, tramoId, cambio, segmentos, hoy } = corrimiento;
  const { ramal } = nueva;
  const antes = porSegmento(segmentos);
  const partidoDe = await partir(trx, corrimiento, antes);
  const partidos = partidoDe.size > 0 ? await versionesDelRamal(trx, ramal) : segmentos;
  const corridas = correrVersiones(corrimiento, comoVersiones(partidos));
  if (corridas.length === 0) return;
  await guardarCorridas(trx, corrimiento, hoy, corridas);

  const despues = porSegmento(await versionesDelRamal(trx, ramal));
  const tocados = new Set([...corridas.map((c) => c.segmentoId), ...[...partidoDe].flat()]);
  const datos: DatosSegmentosDeCapaCorridos = {
    tramoId,
    linea,
    ramal,
    vigenteDesde: nueva.vigenteDesde,
    segmentos: [],
  };
  for (const segmentoId of [...tocados].sort((a, b) => Number(a) - Number(b))) {
    const versiones = despues.get(segmentoId) as SegmentoDeCapaDeLaRed[];
    const { capa, via } = versiones.at(-1) as SegmentoDeCapaDeLaRed;
    const original = partidoDe.get(segmentoId) ?? null;
    const corrimientos = corridas
      .filter((c) => c.segmentoId === segmentoId)
      .map(
        ({ vigenteDesde, vigenteHasta, ...c }): CorrimientoDeSegmento => ({
          vigenteDesde,
          vigenteHasta,
          antes: c.antes,
          despues: c.despues,
        }),
      )
      .sort((a, b) => (a.vigenteDesde < b.vigenteDesde ? -1 : 1));
    // REQ-RED-033: un registro por segmento; el de una parte nueva dice de cuál salió.
    await auditar<TablasDeEscritura>(trx, {
      actor: cambio.autor,
      accion: "correr-con-su-tramo",
      recurso: `red-ferroviaria.segmento-de-capa/${segmentoId}`,
      antes: sinNombreDeArchivo({
        segmentoId: original ?? segmentoId,
        versiones: (antes.get(original ?? segmentoId) ?? []).map(segmentoSinAutor),
      }),
      despues: sinNombreDeArchivo({
        segmentoId,
        tramoId,
        linea,
        ramal,
        capa,
        partidoDe: original,
        corrimientos,
        acto: cambio.acto,
        actoFecha: cambio.actoFecha,
        motivo: cambio.fundamento,
        versiones: versiones.map(segmentoSinAutor),
      }),
    });
    datos.segmentos.push({ segmentoId, capa, via, partidoDe: original, corrimientos });
  }
  await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.segmentosDeCapaCorridos, datos });
}

/** Parte los que cubren más que el tramo. Devuelve de qué segmento salió cada parte nueva. */
async function partir(
  trx: Trx,
  { cambio, hoy, segmentos, numeraciones: n, ...c }: Parameters<typeof correrCapas>[1],
  porId: Map<string, SegmentoDeCapaDeLaRed[]>,
): Promise<Map<string, string>> {
  const partidoDe = new Map<string, string>();
  for (const [segmentoId, cortes] of cortesDeLosSegmentos(c, comoVersiones(segmentos))) {
    const motivo = exigirFundamento(cambio);
    let actual = segmentoId;
    let versiones = porId.get(segmentoId) as SegmentoDeCapaDeLaRed[];
    for (const km of cortes) {
      const corte = { km, dia: diaDelCorte(versiones, km, c.nueva.vigenteDesde) };
      const respaldo = { motivo, hoy };
      ({ segmentoNuevoId: actual } = await partirSegmento(
        trx,
        cambio.autor,
        actual,
        { versiones, corte, n },
        respaldo,
      ));
      partidoDe.set(actual, segmentoId);
      // El segundo corte cae en la parte nueva, que tiene los km mayores.
      versiones = await versionesDelSegmento(trx, { segmentoId: actual });
    }
  }
  if (partidoDe.size > 0) {
    // La base controla al confirmar que las partes digan lo mismo que el entero (migración 0023). Se controla acá, antes de
    // correrlas: después una ya tiene otros km.
    await sql`set constraints red_ferroviaria.reemplazo_cubierto immediate`.execute(trx);
    await sql`set constraints red_ferroviaria.reemplazo_cubierto deferred`.execute(trx);
  }
  return partidoDe;
}

/** El primer día desde el cambio en que un segmento tiene ese km adentro: en la numeración de ese día se lo dice. */
function diaDelCorte(versiones: readonly SegmentoDeCapaDeLaRed[], km: number, desde: FechaCivil): FechaCivil {
  const v = versiones.find((x) => {
    const [a, b] = extremosEnMetros(x);
    return (x.vigenteHasta === null || desde < x.vigenteHasta) && a < enMetros(km) && enMetros(km) < b;
  });
  return v && v.vigenteDesde > desde ? v.vigenteDesde : desde;
}

/** La base pide el motivo de toda versión que se reemplaza (migración 0022). Por la ruta siempre viene. */
function exigirFundamento({ fundamento }: CambioConVigencia): string {
  if (fundamento !== null) return fundamento;
  const mensaje = "El tramo tiene capas de la vía que hay que partir o reemplazar: indicá el fundamento";
  throw cambioInvalido([{ campo: "fundamento", mensaje }]);
}

/** Cierra todas las versiones que se corren y después agrega las nuevas: los km de una pueden ser los que deja otra. */
async function guardarCorridas(
  trx: Trx,
  { tramoId, nueva, cambio, cambioId }: Parameters<typeof correrCapas>[1],
  hoy: FechaCivil,
  corridas: readonly VersionCorrida[],
): Promise<void> {
  const cerrar = (cierre: VersionCorrida["cierre"]) =>
    corridas.filter((c) => c.cierre === cierre).map((c) => (c.nuevas[0] as { versionId: string }).versionId);
  const conBaja = cerrar("baja");
  if (conBaja.length > 0) {
    await sql`
      update red_ferroviaria.segmentos_de_capa set vigente_hasta = ${nueva.vigenteDesde}::date
       where id in (${sql.join(conBaja.map((id) => sql`${id}::bigint`))})`.execute(trx);
  }
  const reemplazadas = cerrar("reemplazo");
  if (reemplazadas.length > 0) exigirFundamento(cambio);
  await marcarReemplazadas(trx, reemplazadas, cambioId);

  // La que empieza después lleva el mismo acto, con su vigencia desde ese día (REQ-RED-033).
  const cambios = new Map([[nueva.vigenteDesde, cambioId]]);
  for (const v of corridas.flatMap((c) => c.nuevas)) {
    if (v.corregida && !cambios.has(v.vigenteDesde)) {
      const { acto, actoFecha, fundamento, autor } = cambio;
      const deEseDia = validarCambio(
        { vigenteDesde: v.vigenteDesde, acto, actoFecha, fundamento },
        { autor, hoy, exigirActo: true },
      );
      cambios.set(v.vigenteDesde, await insertarCambio(trx, `tramo/${tramoId}`, "progresivas", deEseDia));
    }
    await copiarVersion(trx, v, cambios.get(v.vigenteDesde));
  }
}
