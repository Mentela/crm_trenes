// Importación de las coordenadas de las estaciones del anexo 2 de cada línea (REQ-RED-012), con el informe de carga de
// los listados (REQ-RED-004). En una sola transacción, con el candado de importación de la línea: lee la planilla,
// convierte cada coordenada de grados, minutos y segundos a decimales con el dominio, busca la estación por ramal y
// nombre entre las de `plataforma/red` (el anexo 2 no trae km; también por el nombre anterior a una corrección),
// agrega los rechazos que salen de la base (ramal que no está en la red o es de otra línea, estación desconocida,
// estación con posición de otra fila, fila ya cargada con otros datos), guarda la importación con su
// informe y cada posición junto a su texto original, audita y publica
// `red-ferroviaria.coordenadas-del-anexo-2-importadas`.
//
// Contrato 5.2.7: nada se corrige en silencio: la fila cargada por un nombre anterior sale observada
// (`nombre-anterior`). Idempotencia: una fila del anexo es una sola por línea, página y fila; volver a importar el mismo
// archivo no carga nada nuevo y da el mismo informe.
import { createHash } from "node:crypto";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { noEncontrado } from "@crm/nucleo";
import type { TablasDeRed } from "@crm/red";
import { type DatosCoordenadasDelAnexo2Importadas, EVENTOS_DE_RED_FERROVIARIA } from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import {
  analizarAnexo2,
  cerrarInformeDelAnexo2,
  type FilaDelAnexo2,
  type InformeDelAnexo2,
  nombreComparable,
} from "../dominio/anexo2.ts";
import { filaDadaDeBaja } from "../dominio/bajaDeElementos.ts";
import type { RechazoPosterior } from "../dominio/listadoDeRamales.ts";
import { MARCA_DE_RESERVADO } from "../dominio/textosEnLaAuditoria.ts";
import { canonico } from "./anexoIII.ts";
import { noDadoDeBaja } from "./dadosDeBaja.ts";
import { type DatosDeImportacion, validarImportacion } from "./listados.ts";
import { nombresAnterioresDeEstaciones } from "./nombresAnteriores.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

type Tablas = TablasDeRedFerroviaria & Pick<TablasDeRed, "red.ramales" | "red.lineas" | "red.estaciones">;

export type ResultadoDelAnexo2 = {
  importacionId: string;
  /** SHA-256 del contenido. */
  huella: string;
  informe: InformeDelAnexo2;
  /** Estaciones con posición cargada por esta importación (0 si el archivo ya estaba cargado). */
  coordenadasNuevas: number;
};

/** Lo que identifica a una fila cargada: con esto se reconoce la misma fila en otra importación. */
const datosDeLaFila = (f: FilaDelAnexo2) => ({
  nombre: f.nombre,
  codigoDeRamal: f.codigoDeRamal,
  ramal: f.ramal,
  latitud: f.latitud.original,
  longitud: f.longitud.original,
});

/**
 * Importa las coordenadas del anexo 2 de una línea y devuelve el informe de la carga. Rechaza una entrada inválida
 * (`importacion-invalida`, 422), un archivo sin el encabezado (`planilla-invalida`, 422) y una línea que no está en la
 * red (404). Las filas con problemas no frenan la importación: quedan en el informe.
 */
export async function importarCoordenadasDelAnexo2<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeImportacion,
  contexto: ContextoDeEscritura,
): Promise<ResultadoDelAnexo2> {
  const { linea, archivo, contenido, vigenteDesde } = validarImportacion(entrada);
  const huella = createHash("sha256").update(contenido, "utf8").digest("hex");

  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    // Dos importaciones de la misma línea en paralelo se ordenan: la segunda ve lo que confirmó la primera.
    await sql`select pg_advisory_xact_lock(hashtextextended(${`red_ferroviaria.importacion/${linea}`}, 0))`.execute(
      trx,
    );
    const existe = await trx.selectFrom("red.lineas").select("codigo").where("codigo", "=", linea).executeTakeFirst();
    if (!existe) throw noEncontrado("Línea", linea);

    const analizado = analizarAnexo2({ linea, archivo, contenido });
    const ramales = [...new Set(analizado.filas.map((f) => f.ramal))].sort();
    const lineaDeRamal = new Map<string, string>();
    const estacionesDelRamal = new Map<string, { id: string; nombre: string }[]>();
    // Las que se dieron de baja por mal cargadas no reciben posición; están para decirlo en el informe (T1-514).
    const dadasDeBaja = new Map<string, { id: string; nombre: string }[]>();
    if (ramales.length > 0) {
      for (const r of await trx
        .selectFrom("red.ramales")
        .select(["id", "linea"])
        .where("id", "in", ramales)
        .execute()) {
        lineaDeRamal.set(r.id, r.linea);
      }
      for (const e of await trx
        .selectFrom("red.estaciones")
        .select([
          sql<string>`id::text`.as("id"),
          "ramal",
          "nombre",
          noDadoDeBaja("estacion", sql`red.estaciones.id`).as("vale"),
        ])
        .where("ramal", "in", ramales)
        .execute()) {
        const deLas = e.vale ? estacionesDelRamal : dadasDeBaja;
        deLas.set(e.ramal, [...(deLas.get(e.ramal) ?? []), e]);
      }
    }
    const anteriores = await nombresAnterioresDeEstaciones(trx, ramales);
    const yaCargadas = await filasYaCargadas(trx, linea);
    const conPosicion = await estacionesConPosicion(trx, ramales);

    const posteriores: RechazoPosterior[] = [];
    const rechazar = (f: FilaDelAnexo2, motivo: RechazoPosterior["motivo"], detalle: string) =>
      posteriores.push({ lineaDelArchivo: f.lineaDelArchivo, motivo, detalle });
    const nuevas = new Map<number, string>();
    // Las estaciones que ya trajo otra fila de este archivo, en esta importación o en una anterior.
    const traidas = new Set<string>();
    const porNombreAnterior = new Map<number, string>();
    const nombradas = new Set(analizado.filas.map((f) => `${f.ramal}/${nombreComparable(f.nombre)}`));
    for (const f of analizado.filas) {
      const lineaDelRamal = lineaDeRamal.get(f.ramal);
      if (lineaDelRamal === undefined) {
        rechazar(f, "ramal-desconocido", `El ramal ${f.codigoDeRamal} no está en la red`);
        continue;
      }
      if (lineaDelRamal !== linea) {
        rechazar(
          f,
          "ramal-de-otra-linea",
          `El ramal ${f.codigoDeRamal} es de la línea ${lineaDelRamal}, no de ${linea}`,
        );
        continue;
      }
      const cargada = yaCargadas.get(`${f.origen.pagina}/${f.origen.fila}`);
      if (cargada?.dado_de_baja) {
        rechazar(f, "dado-de-baja", filaDadaDeBaja("La estación", cargada.estacion_id));
        continue;
      }
      if (cargada) {
        traidas.add(cargada.estacion_id);
        if (cargada.datos !== canonico(datosDeLaFila(f))) {
          rechazar(
            f,
            "fila-ya-cargada-con-otros-datos",
            `La fila ${f.origen.fila} de la página ${f.origen.pagina} ya está cargada (importación ` +
              `${cargada.importacion_id}) con otros datos`,
          );
        } else if (cargada.nombre_anterior !== null) {
          // Repetir el archivo da el mismo informe (REQ-RED-004), también si la estación se volvió a corregir.
          porNombreAnterior.set(f.lineaDelArchivo, cargada.nombre_anterior);
        }
        continue;
      }
      // El anexo 2 no trae km: la estación se busca por su nombre entre las del ramal, sin adivinar entre dos.
      const buscado = nombreComparable(f.nombre);
      const delRamal = estacionesDelRamal.get(f.ramal) ?? [];
      const conEseNombre = delRamal.filter((e) => nombreComparable(e.nombre) === buscado);
      // El anexo sigue imprimiendo el nombre que tenía antes de una corrección (T1-379): si ninguna se llama así hoy, se
      // busca entre los nombres anteriores.
      const seLlamabaAsi = (e: { id: string }) => anteriores.get(e.id)?.some((n) => nombreComparable(n) === buscado);
      const candidatas = conEseNombre.length > 0 ? conEseNombre : delRamal.filter(seLlamabaAsi);
      // El nombre de hoy de una dada de baja va antes que el anterior de una que vale: si no, la posición iría a otra
      // estación, que puede estar a muchos km (T1-514).
      const deBajaDelRamal = dadasDeBaja.get(f.ramal) ?? [];
      const deBaja =
        deBajaDelRamal.find((e) => nombreComparable(e.nombre) === buscado) ??
        (candidatas.length === 0 ? deBajaDelRamal.find(seLlamabaAsi) : undefined);
      if (conEseNombre.length === 0 && deBaja) {
        rechazar(f, "dado-de-baja", filaDadaDeBaja("La estación", deBaja.id));
        continue;
      }
      if (candidatas.length !== 1) {
        rechazar(
          f,
          "punto-desconocido",
          candidatas.length === 0
            ? `La estación ${f.nombre} no está cargada en el ramal ${f.codigoDeRamal}, ni con ese nombre ni con uno ` +
                "anterior a una corrección: se carga primero con su km"
            : `Hay ${candidatas.length} estaciones del ramal ${f.codigoDeRamal} que se llaman o se llamaban como ` +
                f.nombre,
        );
        continue;
      }
      const estacion = candidatas[0] as { id: string; nombre: string };
      // Por el nombre anterior no se adivina: si otra fila trae la estación con su nombre de hoy, o ya la trajo con otro
      // nombre anterior, esta puede ser de una estación que todavía no se cargó.
      if (
        conEseNombre.length === 0 &&
        (nombradas.has(`${f.ramal}/${nombreComparable(estacion.nombre)}`) || traidas.has(estacion.id))
      ) {
        rechazar(
          f,
          "duplicado",
          `${f.nombre} es un nombre anterior de la estación ${estacion.nombre}, que el archivo trae en otra fila: si es ` +
            "otra estación, se carga primero con su km",
        );
        continue;
      }
      const anterior = conPosicion.get(estacion.id);
      if (anterior) {
        rechazar(f, "duplicado", `La estación ${f.nombre} ${anterior}`);
        continue;
      }
      nuevas.set(f.lineaDelArchivo, estacion.id);
      traidas.add(estacion.id);
      if (conEseNombre.length === 0) {
        porNombreAnterior.set(
          f.lineaDelArchivo,
          `«${f.nombre}» es un nombre anterior de la estación ${estacion.id}, que ahora se llama «${estacion.nombre}»: ` +
            "la posición se cargó en ella. Revisá que la fila no sea de otra estación todavía sin cargar",
        );
      }
    }

    const { filas, informe } = cerrarInformeDelAnexo2(analizado, posteriores, porNombreAnterior);
    const importacion = await sql<{ id: string }>`
      insert into red_ferroviaria.importaciones (linea, listado, archivo, huella, vigente_desde, informe, actor)
      values (${linea}, 'anexo-2', ${archivo}, ${huella}, ${vigenteDesde}, ${JSON.stringify(informe)}::jsonb,
              ${contexto.actor})
      returning id::text as id`.execute(trx);
    const importacionId = importacion.rows[0]?.id as string;

    let coordenadasNuevas = 0;
    for (const f of filas) {
      const estacionId = nuevas.get(f.lineaDelArchivo);
      if (estacionId === undefined) continue;
      await trx
        .insertInto("red_ferroviaria.coordenadas_de_puntos")
        .values({
          estacion_id: estacionId,
          linea,
          archivo: f.origen.archivo,
          pagina: f.origen.pagina,
          fila: f.origen.fila,
          texto: f.texto,
          datos: JSON.stringify(datosDeLaFila(f)),
          latitud_original: f.latitud.original,
          longitud_original: f.longitud.original,
          latitud: f.latitud.decimal.toFixed(6),
          longitud: f.longitud.decimal.toFixed(6),
          importacion_id: importacionId,
        })
        .execute();
      coordenadasNuevas += 1;
    }

    const datos: DatosCoordenadasDelAnexo2Importadas = {
      importacionId,
      linea,
      archivo,
      huella,
      vigenteDesde,
      filas: informe.filas,
      coordenadasNuevas,
    };
    await auditarSinTextos(trx, {
      de: "importacion",
      linea,
      actor: contexto.actor,
      accion: "crear",
      recurso: `red-ferroviaria.importacion/${importacionId}`,
      despues: datos,
    });
    await publicar(trx, {
      ...EVENTOS_DE_RED_FERROVIARIA.coordenadasDelAnexo2Importadas,
      datos: { ...datos, archivo: MARCA_DE_RESERVADO },
    });
    return { importacionId, huella, informe, coordenadasNuevas };
  });
}

type FilaCargada = {
  importacion_id: string;
  estacion_id: string;
  nombre_anterior: string | null;
  dado_de_baja: boolean;
};

/** Las filas ya cargadas de la línea, con lo que observó su importación si las reconoció por un nombre anterior. */
async function filasYaCargadas(
  trx: Transaction<Tablas>,
  linea: string,
): Promise<Map<string, FilaCargada & { datos: string }>> {
  const { rows } = await sql<FilaCargada & { pagina: number; fila: number; datos: unknown }>`
    select c.pagina, c.fila, c.datos, c.estacion_id::text as estacion_id, c.importacion_id::text as importacion_id,
           (select e->>'detalle' from jsonb_array_elements(i.informe->'entradas') e
             where e->>'motivo' = 'nombre-anterior'
               and e->'pagina' = to_jsonb(c.pagina) and e->'fila' = to_jsonb(c.fila)
             limit 1) as nombre_anterior,
           not ${noDadoDeBaja("estacion", sql`c.estacion_id`)} as dado_de_baja
      from red_ferroviaria.coordenadas_de_puntos c
      join red_ferroviaria.importaciones i on i.id = c.importacion_id
     where c.linea = ${linea}`.execute(trx);
  return new Map(rows.map((f) => [`${f.pagina}/${f.fila}`, { ...f, datos: canonico(f.datos) }]));
}

/** Las estaciones de esos ramales con una posición cargada o corregida, y por qué no toman la del anexo. */
async function estacionesConPosicion(
  trx: Transaction<Tablas>,
  ramales: readonly string[],
): Promise<Map<string, string>> {
  if (ramales.length === 0) return new Map();
  const { rows } = await sql<{
    estacion_id: string;
    pagina: number | null;
    fila: number | null;
    sacada: boolean | null;
  }>`
    select e.id::text as estacion_id, c.pagina, c.fila,
           (select x.latitud is null from red_ferroviaria.correcciones_de_posiciones x where x.estacion_id = e.id
             order by x.vigente_desde desc, x.id desc limit 1) as sacada
      from red.estaciones e
      left join red_ferroviaria.coordenadas_de_puntos c on c.estacion_id = e.id
     where e.ramal in (${sql.join(ramales)})
       and (c.id is not null
            or exists (select 1 from red_ferroviaria.correcciones_de_posiciones x where x.estacion_id = e.id))`.execute(
    trx,
  );
  return new Map(
    rows.map((f) => [
      f.estacion_id,
      f.sacada
        ? "no toma la del anexo 2: su posición se sacó con una corrección y se carga en " +
          "`/red/correcciones/datos-de-estaciones`"
        : `ya tiene posición, ${f.pagina === null ? "de una corrección" : `de la fila ${f.fila} de la página ${f.pagina}`}`,
    ]),
  );
}
