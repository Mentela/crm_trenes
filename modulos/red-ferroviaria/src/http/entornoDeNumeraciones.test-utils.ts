// Lo que comparten los tests de los km después de correr un tramo (T1-517): una línea con un ramal por caso, por la ruta y
// con `crm_app`, y la búsqueda en la base de lo que no puede quedar nunca.
import { expect } from "vitest";
import type { SegmentoPublico } from "../aplicacion/capasDelInventario.ts";
import { crearEntorno, HOY, importacion, USUARIOS } from "./entorno.test-utils.ts";

export const CARGA = "/red/carga-inicial";
export const SEGMENTOS = `${CARGA}/segmentos-de-capa`;
export const RECIBIDA = `${CARGA}/clase-de-via-recibida`;
export const PARTE = `${CARGA}/particiones-de-segmentos-de-clase`;
export const ANEXO_III = `${CARGA}/anexo-iii`;
export const ACTIVOS = `${CARGA}/activos-lineales`;
export const PROGRESIVAS = "/red/correcciones/progresivas";
export const CORRIGE = "/red/correcciones/segmentos-de-capa";
export const INICIO = "/red/correcciones/inicio-de-importaciones";
export const motivo = "La AC remidió el ramal";
export const DESDE = "2026-01-01";
export const ACTO = { acto: "Resolución AC 4/2025", actoFecha: "2025-12-01" };

export type Capa = "clase" | "velocidad" | "carga-por-eje" | "superestructura";
export const VALORES: Record<Capa, object> = {
  clase: { actual: "II", exigida: "III" },
  velocidad: { kmPorHora: 30 },
  "carga-por-eje": { toneladas: 20 },
  superestructura: { balasto: "Piedra" },
};
/** Los km de menor a mayor y lo que dicen. */
export type Dicho = [desde: number, hasta: number, valor: unknown];
const enTexto = (n: number) => n.toFixed(3).replace(".", ",");

const FECHA = "(\\d{4}-\\d\\d-\\d\\d)";
const KM = "del (\\d+(?:\\.\\d+)?) al (\\d+(?:\\.\\d+)?)";
/** Un paso del 422: el caso, el día en que vale o uno de la versión que rige, y los km; `null` es la corrección pedida. */
export type PasoDel422 = { caso: "cambio" | "mal-cargado"; dia: string; kmDesde: number; kmHasta: number } | null;
/** Los pasos que indica un 422 (REQ-RED-008), como los leería quien corrige. */
export function pasosDel422(mensaje: string): PasoDel422[] {
  const paso = (caso: "cambio" | "mal-cargado", dia?: string, a?: string, b?: string): PasoDel422 => {
    if (!dia || !a || !b) throw new Error(mensaje);
    return { caso, dia, kmDesde: Number(a), kmHasta: Number(b) };
  };
  const aparte = `(?:, y después, como «mal-cargado», ${KM})?`;
  const corto = mensaje.match(
    new RegExp(`va como «cambio», desde el ${FECHA} y con los km de ese día: ${KM}${aparte}`),
  );
  if (corto) {
    const [, dia, a, b, c, d] = corto;
    return [paso("cambio", dia, a, b), ...(c ? [paso("mal-cargado", dia, c, d)] : [])];
  }
  const [, largo] = mensaje.match(/va en \S+ pasos: (.*?)(?:\. |$)(?=Si esos|Los pasos|Antes|$)/) ?? [];
  if (!largo) throw new Error(`No indica pasos: ${mensaje}`);
  return largo.split(/; después |, y al final /).map((dicho) => {
    if (dicho.includes("esta misma corrección")) return null;
    const cambio = dicho.match(new RegExp(`un «cambio» desde el ${FECHA}, ${KM}`));
    if (cambio) return paso("cambio", cambio[1], cambio[2], cambio[3]);
    const mal = dicho.match(new RegExp(`la versión que rige el ${FECHA}, como «mal-cargado», ${KM}`)) ?? [];
    return paso("mal-cargado", mal[1], mal[2], mal[3]);
  });
}

/** `ramales`: los km de los tramos de cada uno, en el sentido en que van en el listado. */
export async function crearEntornoDeNumeraciones(
  ramales: Readonly<Record<string, readonly (readonly [number, number])[]>>,
) {
  const e = await crearEntorno();
  await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
  const filas = Object.entries(ramales).flatMap(([ramal, tramos]) => tramos.map((t) => [ramal, t] as const));
  await e.escribir(
    `${CARGA}/listados-de-ramales`,
    importacion(
      "urquiza",
      "urquiza-ramales.csv",
      [
        "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion",
        ...filas.map(
          ([ramal, [a, b]], i) =>
            `21;${i + 1};${ramal};A – B;${enTexto(a)};${enTexto(b)};${enTexto(Math.abs(b - a))};;;en operación`,
        ),
        "",
      ].join("\n"),
    ),
  );
  const tramos = new Map<string, string>();
  const { rows } = await e.base.pool.query<{ ramal: string; km: string; hasta: string; id: string }>(
    "select ramal, km_desde::text as km, km_hasta::text as hasta, tramo_id::text as id from red_ferroviaria.tramos",
  );
  for (const t of rows) {
    tramos.set(`${t.ramal}/${Number(t.km)}`, t.id);
    tramos.set(`${t.ramal}/${Number(t.km)} a ${Number(t.hasta)}`, t.id);
  }

  const leer = async (ramal: string, fecha: string, capa?: string): Promise<SegmentoPublico[]> =>
    (await e.leer(`/red/segmentos-de-capa?ramal=${ramal}&fecha=${fecha}${capa ? `&capa=${capa}` : ""}`)).segmentos;

  /** Una versión que rige ese día. */
  const versionDel = async (ramal: string, capa: string, dia: string): Promise<string> => {
    const [s, otra] = await leer(ramal, dia, capa);
    if (!s || otra) throw new Error(`En ${ramal} no hay una sola versión de ${capa} el ${dia}`);
    return s.versionId;
  };

  return {
    ...e,
    versionDel,
    /** Con qué estado responde, cuando no se sabe de antemano. */
    responde: async (url: string, cuerpo: object) =>
      (await e.pedir("POST", USUARIOS.concesionario, url, cuerpo)).statusCode,
    /**
     * Pide una corrección de la versión que rige ese día, que se rechaza (422) sin guardar nada, y sigue los pasos que dice
     * el mensaje hasta el último. Devuelve el mensaje y la última respuesta.
     */
    async rechazarYSeguir(ramal: string, capa: Capa, dia: string, pedido: object) {
      const pedida = async () => ({ motivo, ...ACTO, ...pedido, versionId: await versionDel(ramal, capa, dia) });
      const antes = await e.asentados();
      const { errores } = await e.rechazar(422, CORRIGE, await pedida());
      expect(await e.asentados(), ramal).toEqual(antes);
      const mensaje: string = errores[0].mensaje;
      let ultima = null;
      for (const paso of pasosDel422(mensaje)) {
        const { dia: elDia, ...suyos } = paso ?? { dia };
        ultima = await e.escribir(CORRIGE, {
          ...(paso === null
            ? await pedida()
            : {
                ...{ versionId: await versionDel(ramal, capa, elDia), motivo, ...ACTO, ...suyos },
                ...(paso.caso === "cambio" ? { vigenteDesde: elDia } : {}),
              }),
        });
      }
      return { mensaje, ultima };
    },
    leer: e.leer,
    segmentos: leer,
    /** El cuerpo de cargar un segmento; el acto va siempre que haya clase exigida. */
    alta: (ramal: string, capa: Capa, [kmDesde, kmHasta]: readonly [number, number], mas: object = {}) => ({
      ramal,
      capa,
      kmDesde,
      kmHasta,
      valor: VALORES[capa],
      vigenteDesde: DESDE,
      fundamento: `Listado de ${capa}`,
      ...(capa === "clase" ? ACTO : {}),
      ...mas,
    }),
    /** Corre el tramo que en el listado empezaba en `desde`, o iba de un km a otro si dos empiezan en el mismo. */
    correr: (
      ramal: string,
      desde: number | `${number} a ${number}`,
      [kmDesde, kmHasta]: readonly [number, number],
      actoFecha: string,
    ) =>
      e.escribir(PROGRESIVAS, {
        tramoId: tramos.get(`${ramal}/${desde}`),
        kmDesde,
        kmHasta,
        acto: "Nota AC 8/2026",
        actoFecha,
        motivo,
      }),
    /** El segmento de la capa que cubre ese km ese día. */
    async en(ramal: string, capa: string, km: number, fecha: string = HOY): Promise<SegmentoPublico> {
      const s = (await leer(ramal, fecha, capa)).find(
        (x) => Math.min(x.kmDesde, x.kmHasta) <= km && km < Math.max(x.kmDesde, x.kmHasta),
      );
      if (!s) throw new Error(`No hay ${capa} en el km ${km} de ${ramal} el ${fecha}`);
      return s;
    },
    /** Lo que se lee de la capa ese día. Con `dato`, solo ese dato del valor. */
    async dice(ramal: string, capa: string, fecha: string, dato?: string): Promise<Dicho[]> {
      return (await leer(ramal, fecha, capa)).map((s) => [
        Math.min(s.kmDesde, s.kmHasta),
        Math.max(s.kmDesde, s.kmHasta),
        dato === undefined ? s.valor : (s.valor as Record<string, unknown>)[dato],
      ]);
    },
    /** En la base, ningún día: ni un segmento sobre km sin tramo, ni dos encimados en la misma capa y vía. */
    async sinNadaSuelto(ramal: string) {
      const { rows: sueltos } = await e.base.pool.query(
        `with s as (
           select id, capa, rango_de_via, numrange(least(km_desde, km_hasta), greatest(km_desde, km_hasta)) as kms,
                  daterange(vigente_desde, vigente_hasta) as dias
             from red_ferroviaria.segmentos_de_capa where ramal = $1 and reemplazada_por is null
         ), t as (
           select numrange(least(km_desde, km_hasta), greatest(km_desde, km_hasta)) as kms,
                  daterange(vigente_desde, vigente_hasta) as dias
             from red_ferroviaria.tramos where ramal = $1 and baja_cambio_id is null
         ), d as (
           select lower(dias) as dia from s union select lower(dias) from t union select upper(dias) from t
         )
         select 'sin tramo' as que, s.id::text as id, d.dia::text as dia from s join d on s.dias @> d.dia
          where not nummultirange(s.kms) <@ coalesce((select range_agg(t.kms) from t where t.dias @> d.dia), '{}')
         union all
         select 'encimado', a.id::text, b.id::text from s a join s b on a.id < b.id and a.capa = b.capa
          where a.rango_de_via && b.rango_de_via and a.kms && b.kms and a.dias && b.dias`,
        [ramal],
      );
      expect(sueltos, ramal).toEqual([]);
    },
  };
}
export type EntornoDeNumeraciones = Awaited<ReturnType<typeof crearEntornoDeNumeraciones>>;
