// Inventario de obras de arte (REQ-RED-017) con su calificación fechada (REQ-RED-018), el informe de carga de los
// listados (REQ-RED-004), lo que queda más allá de un límite de la concesión (REQ-RED-007) y el control de la provincia
// contra la jurisdicción del km (REQ-RED-020).
//
// La importación, en una sola transacción y con el candado de importación de la línea: lee la planilla con el dominio
// (con los límites que rigen desde la vigencia de la carga), agrega los rechazos que salen de la base (ramal que no está
// en la red o es de otra línea, OdA ya cargada de otra fila, fila ya cargada con otros datos) y las observaciones
// (provincia del anexo distinta de la jurisdicción del km), guarda la importación con su informe, cada OdA con su fila
// de origen y la calificación del inventario inicial (del estado general del anexo), audita y publica
// `red-ferroviaria.obras-de-arte-importadas`. Idempotente: una fila del anexo es una sola por línea, página y fila;
// volver a importar el mismo archivo no carga nada y da el mismo informe.
//
// Técnico 27.9.1: la calificación cambia con cada inspección (`calificarObraDeArte`); es un hecho con fecha que solo se
// agrega, y la del inventario inicial no se pisa. Cada lectura recibe la fecha explícita.
//
// El km y los datos del anexo se corrigen aparte (T1-482, `correccionesDeObra.ts`): la fila de `obras_de_arte` es lo que
// se cargó, y lo que regía a una fecha se lee siempre con `obrasConSusDatos`.
import { createHash } from "node:crypto";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { TablasDeRed } from "@crm/red";
import type { RawBuilder } from "kysely";
import {
  type CalificacionDeObraDeArte,
  type Conexion,
  type ConsultaDeCercania,
  type DatosObraDeArteCalificada,
  type DatosObrasDeArteImportadas,
  EVENTOS_DE_RED_FERROVIARIA,
  type ObraDeArteCercana,
  type ObraDeArteDeLaRed,
  type ObraDeArteParaRelevar,
} from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import { filaDadaDeBaja } from "../dominio/bajaDeElementos.ts";
import type { CampoSinDato } from "../dominio/capas.ts";
import {
  CAMPOS_CORREGIBLES_DE_OBRA,
  type CampoCorregibleDeObra,
  calificacionDelEstadoCorregido,
  codigosDe,
  datosDeObra,
  type ValoresDeObra,
} from "../dominio/datosDeObraDeArte.ts";
import { type TramoDeValor, valoresEnElTiempo } from "../dominio/datosDePaso.ts";
import { jurisdiccionEn } from "../dominio/jurisdiccion.ts";
import { normalizarKm } from "../dominio/km.ts";
import { limiteSuperado } from "../dominio/limites.ts";
import type { RechazoPosterior } from "../dominio/listadoDeRamales.ts";
import {
  analizarObrasDeArte,
  type Calificacion,
  COMPONENTES_DE_OBRA,
  calificacionInvalida,
  calificacionRecibidaEn,
  calificacionVigenteEn,
  camposDeObraSinDato,
  cerrarInformeDeObrasDeArte,
  claveDeObra,
  type DatosDeCalificacion,
  type EstadoDeComponente,
  type FilaDeObraDeArte,
  type InformeDeObrasDeArte,
  type OrigenDeCalificacion,
  obrasDeArteEntre,
  type TipoDeObraDeArte,
  validarCalificacion,
} from "../dominio/obrasDeArte.ts";
import { provinciaDistinta } from "../dominio/pasosANivel.ts";
import { puntosAMenosDe } from "../dominio/puntos.ts";
import { MARCA_DE_RESERVADO } from "../dominio/textosEnLaAuditoria.ts";
import { esFechaCivil, type FechaCivil, fechaCivilEnArgentina } from "../dominio/vigencia.ts";
import { canonico } from "./anexoIII.ts";
import { avisosDeLugaresConBajas, noDadoDeBaja } from "./dadosDeBaja.ts";
import type { FilaDelListado } from "./fueraDeTramo.ts";
import { jurisdiccionesALaFecha } from "./jurisdicciones.ts";
import { limitesALaFecha } from "./limites.ts";
import { type DatosDeImportacion, validarImportacion } from "./listados.ts";
import { DISTANCIA_MAXIMA_KM, distanciaInvalida, fechaInvalida } from "./puntos.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

type Tablas = TablasDeRedFerroviaria & Pick<TablasDeRed, "red.ramales" | "red.lineas">;

const RE_ID = /^\d{1,18}$/;
const recurso = (obraDeArteId: string) => `obra-de-arte/${obraDeArteId}`;

/** El candado de una OdA: ordena sus calificaciones y sus correcciones. */
export const candadoDeObra = (obraDeArteId: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`red_ferroviaria.${recurso(obraDeArteId)}`}, 0))`;

export type ResultadoDeObrasDeArte = {
  importacionId: string;
  /** SHA-256 del contenido. */
  huella: string;
  informe: InformeDeObrasDeArte;
  /** OdA cargadas por esta importación (0 si el archivo ya estaba cargado). */
  obrasNuevas: number;
  /** Dónde está cada fila cargada del archivo, la haya cargado esta importación u otra anterior. */
  filasCargadas: FilaDelListado[];
};

/**
 * Lo que identifica a una fila cargada: con esto se reconoce la misma fila en otra importación. El alcance no va: sale de
 * los límites, no del listado, y cambia si se da de baja uno mal cargado (T1-433).
 */
const datosDeLaFila = (f: FilaDeObraDeArte) => ({
  codigoDeRamal: f.codigoDeRamal,
  ramal: f.ramal,
  km: f.km,
  datos: f.datos,
  calificacionInicial: f.calificacionInicial,
});

const esSinDato = (valor: unknown): valor is CampoSinDato =>
  typeof valor === "object" && valor !== null && (valor as CampoSinDato).sinDato === true;

/** El valor de la columna (`null` si es «sin dato») y, aparte, el texto del campo sin dato. */
function enColumna<T>(valor: T | CampoSinDato, nombre: string, sinDato: Record<string, string>): T | null {
  if (!esSinDato(valor)) return valor;
  sinDato[nombre] = valor.texto;
  return null;
}

/**
 * Importa el listado de obras de arte del anexo 1 de una línea y devuelve el informe de la carga. Rechaza una entrada
 * inválida (`importacion-invalida`, 422), un archivo sin el encabezado (`planilla-invalida`, 422) y una línea que no
 * está en la red (404). Las filas con problemas no frenan la importación: quedan en el informe.
 */
export async function importarObrasDeArte<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeImportacion,
  contexto: ContextoDeEscritura,
): Promise<ResultadoDeObrasDeArte> {
  const { linea, archivo, contenido, vigenteDesde } = validarImportacion(entrada);
  const huella = createHash("sha256").update(contenido, "utf8").digest("hex");

  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    // Dos importaciones de la misma línea en paralelo se ordenan: la segunda ve lo que confirmó la primera.
    await sql`select pg_advisory_xact_lock(hashtextextended(${`red_ferroviaria.importacion/${linea}`}, 0))`.execute(
      trx,
    );
    const existe = await trx.selectFrom("red.lineas").select("codigo").where("codigo", "=", linea).executeTakeFirst();
    if (!existe) throw noEncontrado("Línea", linea);

    // REQ-RED-007: los límites que rigen en la vigencia de la carga.
    const analizado = analizarObrasDeArte({
      linea,
      archivo,
      contenido,
      limites: await limitesALaFecha(trx, { fecha: vigenteDesde }),
    });
    const ramales = [...new Set([...analizado.filas, ...analizado.ejesDeEstacion].map((f) => f.ramal))].sort();
    const lineaDeRamal = new Map<string, string>();
    if (ramales.length > 0) {
      for (const r of await trx
        .selectFrom("red.ramales")
        .select(["id", "linea"])
        .where("id", "in", ramales)
        .execute()) {
        lineaDeRamal.set(r.id, r.linea);
      }
    }
    const yaCargadas = await filasYaCargadas(trx, linea);
    const cargadas = await obrasCargadas(trx, ramales);
    const avisos = await avisosDeLugaresConBajas(trx, "obra-de-arte", { linea, listado: "obras-de-arte" });
    // REQ-RED-020: la jurisdicción de cada km a la vigencia de la importación.
    const jurisdicciones = await jurisdiccionesALaFecha(trx, { fecha: vigenteDesde });

    const rechazos: RechazoPosterior[] = [];
    const observaciones: RechazoPosterior[] = [];
    const nuevas = new Set<number>();
    for (const f of analizado.filas) {
      const rechazar = (motivo: RechazoPosterior["motivo"], detalle: string) =>
        rechazos.push({ lineaDelArchivo: f.lineaDelArchivo, motivo, detalle });
      const lineaDelRamal = lineaDeRamal.get(f.ramal);
      if (lineaDelRamal === undefined) {
        rechazar("ramal-desconocido", `El ramal ${f.codigoDeRamal} no está en la red`);
        continue;
      }
      if (lineaDelRamal !== linea) {
        rechazar("ramal-de-otra-linea", `El ramal ${f.codigoDeRamal} es de la línea ${lineaDelRamal}, no de ${linea}`);
        continue;
      }
      const cargada = yaCargadas.get(`${f.origen.pagina}/${f.origen.fila}`);
      if (cargada?.dado_de_baja) {
        rechazar("dado-de-baja", filaDadaDeBaja("La obra de arte", cargada.id));
        continue;
      }
      if (cargada && cargada.datos !== canonico(datosDeLaFila(f))) {
        rechazar(
          "fila-ya-cargada-con-otros-datos",
          `La fila ${f.origen.fila} de la página ${f.origen.pagina} ya está cargada (importación ` +
            `${cargada.importacion_id}) con otros datos`,
        );
        continue;
      }
      if (!cargada) {
        const otra = cargadas.get(claveDeObra({ ramal: f.ramal, km: f.km, tipo: f.datos.tipo }));
        if (otra) {
          rechazar(
            "duplicado",
            `La OdA ya está cargada, de la fila ${otra.fila} de la página ${otra.pagina} (importación ` +
              `${otra.importacion_id})`,
          );
          continue;
        }
        nuevas.add(f.lineaDelArchivo);
      }
      // También con la fila ya cargada: así importar dos veces da el mismo informe.
      const detalle = provinciaDistinta(
        { km: f.km, codigoDeRamal: f.codigoDeRamal, fijos: { provincia: f.datos.provincia } },
        jurisdiccionEn(jurisdicciones, { ramal: f.ramal, km: f.km, fecha: vigenteDesde }),
      );
      if (detalle !== null) {
        observaciones.push({ lineaDelArchivo: f.lineaDelArchivo, motivo: "provincia-distinta", detalle });
      }
      const aviso = cargada
        ? avisos.yaCargada({ importacionId: cargada.importacion_id, ...f.origen })
        : avisos.alCargar(f);
      if (aviso !== undefined) {
        observaciones.push({ lineaDelArchivo: f.lineaDelArchivo, motivo: "dado-de-baja", detalle: aviso });
      }
    }

    const { filas, informe } = cerrarInformeDeObrasDeArte(analizado, rechazos, observaciones);
    const importacion = await sql<{ id: string }>`
      insert into red_ferroviaria.importaciones (linea, listado, archivo, huella, vigente_desde, informe, actor)
      values (${linea}, 'obras-de-arte', ${archivo}, ${huella}, ${vigenteDesde}, ${JSON.stringify(informe)}::jsonb,
              ${contexto.actor})
      returning id::text as id`.execute(trx);
    const importacionId = importacion.rows[0]?.id as string;

    let obrasNuevas = 0;
    for (const f of filas) {
      if (!nuevas.has(f.lineaDelArchivo)) continue;
      const d = f.datos;
      const sinDato: Record<string, string> = {};
      const estados: Partial<Record<(typeof COMPONENTES_DE_OBRA)[number], EstadoDeComponente>> = {};
      for (const componente of COMPONENTES_DE_OBRA) {
        const estado = enColumna(d.estados[componente], `estado.${componente}`, sinDato);
        if (estado !== null) estados[componente] = estado;
      }
      const tipo = enColumna(d.tipo, "tipo", sinDato);
      const tablero = d.tablero === null ? null : enColumna(d.tablero, "tablero", sinDato);
      const longitud = enColumna(d.longitud, "longitud", sinDato);
      const luz = enColumna(d.luz, "luz", sinDato);
      const material = enColumna(d.material, "material", sinDato);
      const provincia = enColumna(d.provincia, "provincia", sinDato);
      const { rows } = await sql<{ id: string }>`
        insert into red_ferroviaria.obras_de_arte (linea, ramal, km, tipo, tablero, longitud_m, luz_m, material,
               provincia, estados, observaciones, alcance, sin_dato, vigente_desde, archivo, pagina, fila, texto,
               datos, importacion_id)
        values (${linea}, ${f.ramal}, ${f.km.toFixed(3)}, ${tipo}, ${tablero}, ${longitud?.toFixed(3) ?? null},
                ${luz?.toFixed(3) ?? null}, ${material}, ${provincia}, ${JSON.stringify(estados)}::jsonb,
                ${d.observaciones}, ${f.alcance}, ${JSON.stringify(sinDato)}::jsonb, ${vigenteDesde}::date,
                ${f.origen.archivo}, ${f.origen.pagina}, ${f.origen.fila}, ${f.texto},
                ${JSON.stringify(datosDeLaFila(f))}::jsonb, ${importacionId}::bigint)
        returning id::text as id`.execute(trx);
      const obraDeArteId = (rows[0] as { id: string }).id;
      // REQ-RED-018: la calificación del inventario inicial, del estado general del anexo, a la fecha de la carga.
      if (f.calificacionInicial) {
        await insertarCalificacion(trx, obraDeArteId, {
          calificacion: f.calificacionInicial.calificacion,
          valorOriginal: f.calificacionInicial.valorOriginal,
          fecha: vigenteDesde,
          origen: "inventario-inicial",
          inspector: null,
          observaciones: `PBCP de ${linea}, anexo 1, listado de obras de arte (importación ${importacionId})`,
          actor: contexto.actor,
        });
      }
      obrasNuevas += 1;
    }

    const datos: DatosObrasDeArteImportadas = {
      importacionId,
      linea,
      archivo,
      huella,
      vigenteDesde,
      filas: informe.filas,
      obrasNuevas,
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
      ...EVENTOS_DE_RED_FERROVIARIA.obrasDeArteImportadas,
      datos: { ...datos, archivo: MARCA_DE_RESERVADO },
    });
    return { importacionId, huella, informe, obrasNuevas, filasCargadas: filas.map((f) => f.origen) };
  });
}

type NuevaCalificacion = {
  calificacion: Calificacion;
  valorOriginal: string;
  fecha: FechaCivil;
  origen: OrigenDeCalificacion;
  inspector: string | null;
  observaciones: string | null;
  actor: string;
};

export async function insertarCalificacion(trx: Conexion, obraDeArteId: string, c: NuevaCalificacion): Promise<string> {
  const { rows } = await sql<{ id: string }>`
    insert into red_ferroviaria.calificaciones_de_obras_de_arte (obra_de_arte_id, calificacion, valor_original, fecha,
           origen, inspector, observaciones, actor)
    values (${obraDeArteId}::bigint, ${c.calificacion}, ${c.valorOriginal}, ${c.fecha}::date, ${c.origen},
            ${c.inspector}, ${c.observaciones}, ${c.actor})
    returning id::text as id`.execute(trx);
  return (rows[0] as { id: string }).id;
}

/**
 * Registra la calificación de una inspección de una OdA (REQ-RED-018; técnico 27.9.1): bueno, regular o malo (o el
 * código del anexo: «MB» se toma como bueno y conserva el valor original), con su fecha e inspector. No pisa nada: se
 * agrega, y la vigente a una fecha es la última anterior a ese día (rige desde el día siguiente al de su fecha). Rechaza una OdA que no existe (404), una calificación
 * inválida (`calificacion-invalida`, 422) y una inspección con fecha del inventario inicial o anterior
 * (`calificacion-invalida`, 422: la calificación del inventario inicial no se pisa).
 */
export async function calificarObraDeArte<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeCalificacion & { obraDeArteId: string },
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<CalificacionDeObraDeArte> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const obraDeArteId = String(entrada?.obraDeArteId ?? "");
  if (!RE_ID.test(obraDeArteId)) throw noEncontrado("Obra de arte", obraDeArteId);
  const valida = validarCalificacion(entrada, hoy);
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    // Dos calificaciones de la misma OdA se ordenan, y también con su baja por mal cargada.
    await candadoDeObra(obraDeArteId).execute(trx);
    const obra = (
      await sql<{ linea: string; ramal: string }>`
        select o.linea, o.ramal from red_ferroviaria.obras_de_arte o
         where o.id = ${obraDeArteId}::bigint and ${noDadoDeBaja("obra-de-arte", sql`o.id`)}`.execute(trx)
    ).rows[0];
    if (!obra) throw noEncontrado("Obra de arte", obraDeArteId);
    const inicial = (await calificacionesDeObraDeArte(trx, { obraDeArteId })).find(
      (c) => c.origen === "inventario-inicial",
    );
    if (inicial && valida.fecha <= inicial.fecha) {
      throw calificacionInvalida([
        {
          campo: "fecha",
          mensaje: `La inspección tiene que ser posterior al inventario inicial (${inicial.fecha}), que no se pisa`,
        },
      ]);
    }
    const calificacionId = await insertarCalificacion(trx, obraDeArteId, {
      ...valida,
      origen: "inspeccion",
      actor: contexto.actor,
    });
    const nueva: CalificacionDeObraDeArte = {
      calificacionId,
      calificacion: valida.calificacion,
      valorOriginal: valida.valorOriginal,
      fecha: valida.fecha,
      origen: "inspeccion",
      inspector: valida.inspector,
      observaciones: valida.observaciones,
    };
    const datos = { ...nueva, obraDeArteId, linea: obra.linea, ramal: obra.ramal };
    await auditarSinTextos(trx, {
      de: "calificacion",
      linea: obra.linea,
      actor: contexto.actor,
      accion: "calificar-obra-de-arte",
      recurso: `red-ferroviaria.${recurso(obraDeArteId)}`,
      despues: datos,
    });
    // Ley 25.326: quién inspeccionó queda en el módulo; el evento lleva el id de la calificación.
    const { inspector: _inspector, ...delEvento } = datos;
    await publicar(trx, {
      ...EVENTOS_DE_RED_FERROVIARIA.obraDeArteCalificada,
      datos: delEvento satisfies DatosObraDeArteCalificada,
    });
    return nueva;
  });
}

type FilaDeCalificacion = {
  id: string;
  obra_de_arte_id: string;
  calificacion: Calificacion;
  valor_original: string;
  fecha: string;
  origen: OrigenDeCalificacion;
  inspector: string | null;
  observaciones: string | null;
};

const aCalificacion = (f: FilaDeCalificacion): CalificacionDeObraDeArte => ({
  calificacionId: f.id,
  calificacion: f.calificacion,
  valorOriginal: f.valor_original,
  fecha: f.fecha,
  origen: f.origen,
  inspector: f.inspector,
  observaciones: f.observaciones,
});

/**
 * Las calificaciones de esas OdA. La del inventario inicial sale del estado general del anexo: si se corrigió el que vale
 * desde el principio, se lee la que da el corregido, o ninguna si no califica (T1-482). La fila guardada no se pisa.
 */
async function leerCalificaciones(conexion: Conexion, obraIds: readonly string[]): Promise<FilaDeCalificacion[]> {
  if (obraIds.length === 0) return [];
  const { rows } = await sql<FilaDeCalificacion & { corregido: boolean; estado_general: string | null }>`
    select c.id::text as id, c.obra_de_arte_id::text as obra_de_arte_id, c.calificacion, c.valor_original,
           c.fecha::text as fecha, c.origen, c.inspector, c.observaciones,
           g.id is not null as corregido, g.valor as estado_general
      from red_ferroviaria.calificaciones_de_obras_de_arte c
      join red_ferroviaria.obras_de_arte o on o.id = c.obra_de_arte_id
      left join lateral (
        select k.id, k.valor from red_ferroviaria.correcciones_de_obras_de_arte k
         where k.obra_de_arte_id = o.id and k.campo = 'estado.general' and k.vigente_desde = o.vigente_desde
         order by k.id desc limit 1
      ) g on c.origen = 'inventario-inicial'
     where c.obra_de_arte_id = any(${[...obraIds]}::bigint[]) and ${noDadoDeBaja("obra-de-arte", sql`o.id`)}
     order by c.fecha, c.origen = 'inspeccion', c.id`.execute(conexion);
  return rows.flatMap(({ corregido, estado_general, ...f }) => {
    if (!corregido) return [f];
    const inicial = calificacionDelEstadoCorregido(estado_general);
    return inicial ? [{ ...f, calificacion: inicial.calificacion, valor_original: inicial.valorOriginal }] : [];
  });
}

/** La historia de las calificaciones de una OdA, de la más vieja a la más nueva (vacía si no existe). */
export async function calificacionesDeObraDeArte(
  conexion: Conexion,
  consulta: { obraDeArteId: string },
): Promise<CalificacionDeObraDeArte[]> {
  if (typeof consulta?.obraDeArteId !== "string" || !RE_ID.test(consulta.obraDeArteId)) return [];
  return (await leerCalificaciones(conexion, [consulta.obraDeArteId])).map(aCalificacion);
}

/** La calificación de cada OdA en `fecha`, por id: la vigente (REQ-RED-018) o la que da `calificacionEn`. */
async function calificacionesVigentes(
  conexion: Conexion,
  obraIds: readonly string[],
  fecha: FechaCivil,
  calificacionEn: typeof calificacionRecibidaEn = calificacionVigenteEn,
): Promise<Map<string, CalificacionDeObraDeArte>> {
  const porObra = new Map<string, (FilaDeCalificacion & { orden: number })[]>();
  for (const f of await leerCalificaciones(conexion, obraIds)) {
    const lista = porObra.get(f.obra_de_arte_id) ?? [];
    // En el orden en que se leyeron: a igual fecha, una inspección va después de la del inventario inicial.
    lista.push({ ...f, orden: lista.length });
    porObra.set(f.obra_de_arte_id, lista);
  }
  const vigentes = new Map<string, CalificacionDeObraDeArte>();
  for (const [obraId, lista] of porObra) {
    const vigente = calificacionEn(lista, fecha);
    if (vigente) vigentes.set(obraId, aCalificacion(vigente));
  }
  return vigentes;
}

type FilaDeObra = {
  id: string;
  linea: string;
  ramal: string;
  km: string;
  tipo: string | null;
  tablero: string | null;
  longitud_m: string | null;
  luz_m: string | null;
  material: string | null;
  provincia: string | null;
  estados: Record<string, EstadoDeComponente>;
  observaciones: string | null;
  sin_dato: Record<string, string>;
  vigente_desde: string;
  archivo: string;
  pagina: number;
  fila: number;
};

/** Los campos de la fila como se guardan en una corrección. */
const valoresCargados = (f: Omit<FilaDeObra, "corregidos">): ValoresDeObra => ({
  km: f.km,
  tipo: f.tipo,
  tablero: f.tablero,
  longitud: f.longitud_m,
  luz: f.luz_m,
  material: f.material,
  provincia: f.provincia,
  "estado.tramo": f.estados.tramo?.texto ?? null,
  "estado.pilares": f.estados.pilares?.texto ?? null,
  "estado.alasYEstribos": f.estados.alasYEstribos?.texto ?? null,
  "estado.general": f.estados.general?.texto ?? null,
  observaciones: f.observaciones,
});

const COLUMNAS_DE_OBRA = sql`
  o.id::text as id, o.linea, o.ramal, o.km::text as km, o.tipo, o.tablero, o.longitud_m::text as longitud_m,
  o.luz_m::text as luz_m, o.material, o.provincia, o.estados, o.observaciones, o.sin_dato,
  o.vigente_desde::text as vigente_desde, o.archivo, o.pagina, o.fila`;

/**
 * Las OdA con el km que regía en `fecha` y, en `corregidos`, el valor de ese día de cada campo corregido (REQ-RED-033;
 * T1-482). Es la única forma de leerlas a una fecha: la fila cargada no tiene las correcciones. Por campo vale la del
 * inicio más cercano a la fecha y, con el mismo inicio, la última registrada (`0025-correcciones-de-obras-de-arte.sql`).
 * Nunca una que se dio de baja por mal cargada (T1-514).
 */
export const obrasConSusDatos = (fecha: FechaCivil | RawBuilder<unknown>) => sql`(
  select b.id, b.linea, b.ramal, coalesce((d.corregidos ->> 'km')::numeric(9, 3), b.km) as km, b.tipo, b.tablero,
         b.longitud_m, b.luz_m, b.material, b.provincia, b.estados, b.observaciones, b.sin_dato,
         b.vigente_desde, b.archivo, b.pagina, b.fila, coalesce(d.corregidos, '{}') as corregidos
    from red_ferroviaria.obras_de_arte b
    cross join lateral (
      select jsonb_object_agg(v.campo, v.valor) as corregidos
        from (
          select distinct on (c.campo) c.campo, c.valor
            from red_ferroviaria.correcciones_de_obras_de_arte c
           where c.obra_de_arte_id = b.id and c.vigente_desde <= ${fecha}::date
           order by c.campo, c.vigente_desde desc, c.id desc
        ) v
    ) d
   where ${noDadoDeBaja("obra-de-arte", sql`b.id`)}
)`;

/**
 * El km y los datos del anexo de una OdA en todo el tiempo, por campo, desde que rige. Quien escribe la lee con el candado
 * de la OdA tomado.
 */
export async function datosDeLaObraEnElTiempo(
  trx: Conexion,
  obraDeArteId: string,
): Promise<Record<CampoCorregibleDeObra, TramoDeValor[]>> {
  const { rows } = await sql<FilaDeObra>`
    select ${COLUMNAS_DE_OBRA} from red_ferroviaria.obras_de_arte o
     where o.id = ${obraDeArteId}::bigint and ${noDadoDeBaja("obra-de-arte", sql`o.id`)}`.execute(trx);
  const cargada = rows[0];
  if (!cargada) throw noEncontrado("Obra de arte", obraDeArteId);
  const valores = valoresCargados(cargada);
  const { rows: registradas } = await sql<{
    campo: CampoCorregibleDeObra;
    valor: string | null;
    vigenteDesde: FechaCivil;
  }>`
    select campo, valor, vigente_desde::text as "vigenteDesde"
      from red_ferroviaria.correcciones_de_obras_de_arte
     where obra_de_arte_id = ${obraDeArteId}::bigint
     order by id`.execute(trx);
  return Object.fromEntries(
    CAMPOS_CORREGIBLES_DE_OBRA.map((c) => {
      const cargado = valores[c];
      // «B-EA» y «B EA» son el mismo estado: se comparan los códigos.
      const valor = c.startsWith("estado.") && cargado !== null ? codigosDe(cargado) : cargado;
      return [
        c,
        valoresEnElTiempo(
          { valor, vigenteDesde: cargada.vigente_desde },
          registradas.filter((r) => r.campo === c),
        ),
      ];
    }),
  ) as Record<CampoCorregibleDeObra, TramoDeValor[]>;
}

/** Las OdA cargadas hasta `fecha` que cumplen `donde` (alias `o`), con la calificación de ese día, por ramal y km. */
async function leerObras(
  conexion: Conexion,
  fecha: FechaCivil,
  donde: RawBuilder<boolean>,
  calificacionEn?: typeof calificacionRecibidaEn,
): Promise<ObraDeArteDeLaRed[]> {
  const { rows } = await sql<FilaDeObra & { corregidos: Partial<ValoresDeObra> }>`
    select ${COLUMNAS_DE_OBRA}, o.corregidos
      from ${obrasConSusDatos(fecha)} o
     where o.vigente_desde <= ${fecha}::date and ${donde}
     order by o.linea, o.ramal, o.km, o.id`.execute(conexion);
  const vigentes = await calificacionesVigentes(
    conexion,
    rows.map((f) => f.id),
    fecha,
    calificacionEn,
  );
  // REQ-RED-007: como en `puntosALaFecha`, el alcance sale de los límites que rigen ese día y no del que se guardó al
  // cargar: así nunca los contradice, tampoco cuando se da de baja uno mal cargado (T1-433).
  const limites = await limitesALaFecha(conexion, { fecha });
  return rows.map((f) => ({
    obraDeArteId: f.id,
    linea: f.linea,
    ramal: f.ramal,
    km: Number(f.km),
    ...datosDeObra({ ...valoresCargados(f), ...f.corregidos }, f.sin_dato),
    alcance: limiteSuperado(limites, { ramal: f.ramal, km: Number(f.km) }) ? "fuera-de-la-concesion" : "concesion",
    vigenteDesde: f.vigente_desde,
    origen: { linea: f.linea, archivo: f.archivo, pagina: f.pagina, fila: f.fila },
    calificacion: vigentes.get(f.id) ?? null,
  }));
}

/**
 * Las OdA cargadas hasta `fecha` (de una línea, un ramal o toda la red), cada una con la calificación vigente ese día;
 * con `kmDesde` y `kmHasta`, las que caen entre los dos km (con los extremos y en cualquier orden). Rechaza una fecha
 * inválida (`ubicacion-invalida`, 400) y un km inválido (`km-invalido`, 422).
 */
export async function obrasDeArteALaFecha(
  conexion: Conexion,
  consulta: {
    fecha: FechaCivil;
    linea?: string;
    ramal?: string;
    kmDesde?: number | string;
    kmHasta?: number | string;
  },
): Promise<ObraDeArteDeLaRed[]> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const condiciones: RawBuilder<boolean>[] = [sql<boolean>`true`];
  if (consulta.linea !== undefined) condiciones.push(sql<boolean>`o.linea = ${consulta.linea}`);
  if (consulta.ramal !== undefined) condiciones.push(sql<boolean>`o.ramal = ${consulta.ramal}`);
  const conRango = consulta.kmDesde !== undefined || consulta.kmHasta !== undefined;
  if (!conRango) return leerObras(conexion, consulta.fecha, sql.join(condiciones, sql` and `));
  const kmDesde = normalizarKm(consulta.kmDesde as number | string, "kmDesde");
  const kmHasta = normalizarKm(consulta.kmHasta as number | string, "kmHasta");
  condiciones.push(
    sql<boolean>`o.km between ${Math.min(kmDesde, kmHasta).toFixed(3)}::numeric and ${Math.max(kmDesde, kmHasta).toFixed(3)}::numeric`,
  );
  const obras = await leerObras(conexion, consulta.fecha, sql.join(condiciones, sql` and `));
  return consulta.ramal === undefined ? obras : obrasDeArteEntre(obras, { ramal: consulta.ramal, kmDesde, kmHasta });
}

/** Las OdA de una línea como se reciben el día del acta: con la calificación de `calificacionRecibidaEn` (REQ-RED-022). */
export const obrasDeArteRecibidas = (
  conexion: Conexion,
  { linea, fecha }: { linea: string; fecha: FechaCivil },
): Promise<ObraDeArteDeLaRed[]> => leerObras(conexion, fecha, sql<boolean>`o.linea = ${linea}`, calificacionRecibidaEn);

/**
 * El listado para relevar (REQ-RED-017): las OdA cargadas hasta `fecha` con algún campo que el anexo no trae (o que no
 * se reconoció), con esos campos y su texto, por línea, ramal y km. Un puente sin el dato del tablero sale acá, porque
 * cambia la multa (anexo IV 5.3.1.1).
 */
export async function obrasDeArteParaRelevar(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; linea?: string },
): Promise<ObraDeArteParaRelevar[]> {
  const obras = await obrasDeArteALaFecha(conexion, { fecha: consulta?.fecha, linea: consulta?.linea });
  return obras.flatMap((o) => {
    const campos = camposDeObraSinDato(o);
    return campos.length === 0
      ? []
      : [{ obraDeArteId: o.obraDeArteId, linea: o.linea, ramal: o.ramal, km: o.km, tipo: o.tipo, campos }];
  });
}

/**
 * Las OdA del ramal a menos de `distanciaKm` del km en `fecha` (la distancia justa cuenta), de la más cercana a la más
 * lejana, con su distancia sobre las progresivas, su tablero, su alcance y la calificación de ese día (la usa el puerto
 * `ConsultasDeRed`). Rechaza una fecha o una distancia inválidas (`ubicacion-invalida`, 400) y un km inválido
 * (`km-invalido`, 422).
 */
export async function obrasDeArteCercanas(
  conexion: Conexion,
  consulta: ConsultaDeCercania,
): Promise<ObraDeArteCercana[]> {
  const ramal = String(consulta?.ramal ?? "");
  const km = normalizarKm(consulta?.km);
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const distanciaKm = consulta.distanciaKm;
  if (typeof distanciaKm !== "number" || !Number.isFinite(distanciaKm) || distanciaKm < 0) throw distanciaInvalida();
  if (distanciaKm > DISTANCIA_MAXIMA_KM) throw distanciaInvalida();
  const candidatas = await leerObras(
    conexion,
    consulta.fecha,
    sql<boolean>`o.ramal = ${ramal} and o.km between ${km - distanciaKm - 0.001} and ${km + distanciaKm + 0.001}`,
  );
  return puntosAMenosDe(candidatas, { ramal, km, distanciaKm }).map((o) => ({
    obraDeArteId: o.obraDeArteId,
    linea: o.linea,
    ramal: o.ramal,
    km: o.km,
    distanciaKm: o.distanciaKm,
    tipo: o.tipo,
    tablero: o.tablero,
    alcance: o.alcance,
    calificacion:
      o.calificacion === null
        ? null
        : {
            calificacion: o.calificacion.calificacion,
            valorOriginal: o.calificacion.valorOriginal,
            fecha: o.calificacion.fecha,
            origen: o.calificacion.origen,
          },
  }));
}

type FilaCargada = { id: string; datos: string; importacion_id: string; dado_de_baja: boolean };

async function filasYaCargadas(trx: Transaction<Tablas>, linea: string): Promise<Map<string, FilaCargada>> {
  const { rows } = await sql<Omit<FilaCargada, "datos"> & { pagina: number; fila: number; datos: unknown }>`
    select o.id::text as id, o.pagina, o.fila, o.datos - 'alcance' as datos, o.importacion_id::text as importacion_id,
           not ${noDadoDeBaja("obra-de-arte", sql`o.id`)} as dado_de_baja
      from red_ferroviaria.obras_de_arte o
     where o.linea = ${linea}`.execute(trx);
  return new Map(rows.map((f) => [`${f.pagina}/${f.fila}`, { ...f, datos: canonico(f.datos) }]));
}

/**
 * Las OdA ya cargadas de esos ramales, por su clave (ramal, km y tipo), con la fila de la que salen: como las imprimió el
 * anexo y, si se corrigieron, con cada km y cada tipo que tuvieron, en todas las combinaciones. Así ningún listado, con lo
 * viejo, lo nuevo o una mezcla, carga la misma OdA dos veces: la repetida quedaría en el inventario congelado
 * (REQ-RED-004; T1-482). La que se dio de baja por mal cargada no cuenta: otra fila puede traer la correcta (T1-514).
 */
async function obrasCargadas(
  trx: Transaction<Tablas>,
  ramales: readonly string[],
): Promise<Map<string, { pagina: number; fila: number; importacion_id: string }>> {
  if (ramales.length === 0) return new Map();
  const { rows } = await sql<{
    ramal: string;
    kms: string[];
    tipos: (TipoDeObraDeArte | null)[];
    sin_dato: Record<string, string>;
    pagina: number;
    fila: number;
    importacion_id: string;
  }>`
    select o.ramal, o.sin_dato, o.pagina, o.fila, o.importacion_id::text as importacion_id,
           o.km::text || array(select c.valor from red_ferroviaria.correcciones_de_obras_de_arte c
                                where c.obra_de_arte_id = o.id and c.campo = 'km' order by c.id) as kms,
           o.tipo || array(select c.valor from red_ferroviaria.correcciones_de_obras_de_arte c
                            where c.obra_de_arte_id = o.id and c.campo = 'tipo' order by c.id) as tipos
      from red_ferroviaria.obras_de_arte o
     where o.ramal in (${sql.join(ramales)}) and ${noDadoDeBaja("obra-de-arte", sql`o.id`)}
     order by o.id`.execute(trx);
  const porClave = new Map<string, { pagina: number; fila: number; importacion_id: string }>();
  const agregar = (f: (typeof rows)[number], km: string, tipo: TipoDeObraDeArte | null) => {
    const clave = claveDeObra({
      ramal: f.ramal,
      km: Number(km),
      tipo: tipo ?? { sinDato: true, texto: f.sin_dato.tipo ?? "" },
    });
    if (!porClave.has(clave)) porClave.set(clave, f);
  };
  // Primero lo que imprimió el anexo de todas: ante dos OdA con la misma clave, manda la que la trae de origen.
  for (const f of rows) agregar(f, f.kms[0] as string, f.tipos[0] ?? null);
  for (const f of rows) for (const km of f.kms) for (const tipo of f.tipos) agregar(f, km, tipo);
  return porClave;
}
