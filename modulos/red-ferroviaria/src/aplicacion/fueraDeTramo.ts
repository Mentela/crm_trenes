// El aviso de lo que está en km que no son de ningún tramo (T1-508; REQ-RED-003 y REQ-RED-006). Solo lee: no entra en el
// informe de la importación ni en lo que congela el Acta de TdP, porque cambiaría la huella de un acta pendiente. Se calcula
// al leer, así cuenta también lo que quedó afuera después de cargarlo: al sacar un tramo, al dar de baja un límite o al
// desafectar.
import { sql } from "@crm/db";
import type { Conexion } from "../contratos.ts";
import {
  type AvisoDeCarga,
  type ElementoEnLaVia,
  type FueraDeTramo,
  fueraDeLosTramos,
  type TipoFueraDeTramo,
} from "../dominio/fueraDeTramo.ts";
import type { FechaCivil } from "../dominio/vigencia.ts";
import { noDadoDeBaja } from "./dadosDeBaja.ts";
import { diasQueCambian, enLaVia } from "./elementosEncima.ts";
import { limitesALaFecha } from "./limites.ts";
import { tramosALaFecha } from "./redALaFecha.ts";

/** Lo que el día `fecha` está fuera de los tramos de la línea (o de uno de sus ramales), por tipo, ramal y km. */
export async function fueraDeTramoALaFecha(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; linea: string; ramal?: string; tipos?: readonly TipoFueraDeTramo[] },
): Promise<FueraDeTramo[]> {
  const { fecha, ramal } = consulta;
  const elementos = await enLaVia(conexion, consulta);
  const tramos = await tramosALaFecha(conexion, { fecha, ramal });
  return fueraDeLosTramos(elementos, consulta, tramos, await limitesALaFecha(conexion, { fecha, ramal }));
}

/**
 * De los elementos de un tipo recién cargados, los que algún día desde `desde` quedan fuera de los tramos, con el primero de
 * esos días. Mira los mismos días que correr un tramo: también los de un cambio ya registrado que rige más adelante.
 */
export async function avisoDeCarga(
  conexion: Conexion,
  tipo: TipoFueraDeTramo,
  cargados: { linea: string; desde: FechaCivil; elementos: readonly Pick<ElementoEnLaVia, "id" | "ramal">[] },
): Promise<AvisoDeCarga[]> {
  const avisos = new Map<string, AvisoDeCarga>();
  for (const ramal of new Set(cargados.elementos.map((e) => e.ramal))) {
    for (const fecha of await diasQueCambian(conexion, { ramal, vigenteDesde: cargados.desde })) {
      for (const f of await fueraDeTramoALaFecha(conexion, { fecha, linea: cargados.linea, ramal, tipos: [tipo] })) {
        const clave = `${ramal}/${f.id}`;
        if (!avisos.has(clave)) avisos.set(clave, { ...f, desde: fecha });
      }
    }
  }
  return cargados.elementos.flatMap((e) => avisos.get(`${e.ramal}/${e.id}`) ?? []);
}

const TABLA = { "paso-a-nivel": "pasos_a_nivel", "obra-de-arte": "obras_de_arte" } as const;

/** Una fila de un listado de los anexos: en su línea, identifica lo que se cargó de ella. */
export type FilaDelListado = { pagina: number; fila: number };

/**
 * El aviso de todas las filas cargadas de un archivo, las haya cargado esta importación u otra: quien corrige una planilla y
 * la vuelve a subir ve también lo que ya estaba.
 */
export async function avisoDeImportacion(
  conexion: Conexion,
  tipo: keyof typeof TABLA,
  { linea, filas }: { linea: string; filas: readonly FilaDelListado[] },
): Promise<AvisoDeCarga[]> {
  const { rows } = await sql<{ id: string; ramal: string; desde: FechaCivil }>`
    select e.id::text as id, e.ramal, i.vigente_desde::text as desde
      from ${sql.table(`red_ferroviaria.${TABLA[tipo]}`)} e
      join red_ferroviaria.importaciones i on i.id = e.importacion_id
      join unnest(${filas.map((f) => f.pagina)}::int[], ${filas.map((f) => f.fila)}::int[]) as a (pagina, fila)
        on a.pagina = e.pagina and a.fila = e.fila
     where e.linea = ${linea} and ${noDadoDeBaja(tipo, sql`e.id`)}
     order by e.pagina, e.fila`.execute(conexion);
  const desde = rows.map((f) => f.desde).sort()[0];
  return desde === undefined ? [] : avisoDeCarga(conexion, tipo, { linea, desde, elementos: rows });
}
