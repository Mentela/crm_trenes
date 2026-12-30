// Estaciones, apeaderos, puertos y patios de la red (REQ-RED-012). El alta, en una sola transacción: lee la línea del
// ramal, registra la estación como punto de `plataforma/red` (ramal, nombre y km desde su vigencia; ADR 0009 §1) con
// `registrarEstacion`, guarda sus atributos con el id de `red.estaciones`, la audita y publica
// `red-ferroviaria.punto-registrado`. Las lecturas reciben el ejecutor del llamador y la fecha explícita: el km de cada
// punto es el que regía ese día en `red.km_de_estaciones`.
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { conflicto, ErrorDeDominio, noEncontrado } from "@crm/nucleo";
import { registrarEstacion, type TablasDeRed } from "@crm/red";
import type { RawBuilder } from "kysely";
import {
  type Conexion,
  type ConsultaDeCercania,
  type DatosPuntoRegistrado,
  type EstacionCercana,
  EVENTOS_DE_RED_FERROVIARIA,
  type PuntoDeLaRed,
} from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import { estacionDadaDeBajaConOtroNombre, nombreDeEstacionDadaDeBaja } from "../dominio/bajaDeElementos.ts";
import { normalizarKm } from "../dominio/km.ts";
import { limiteSuperado } from "../dominio/limites.ts";
import {
  type DatosDePunto,
  puntosAMenosDe,
  TIPOS_DE_PUNTO,
  type TipoDePunto,
  validarPunto,
} from "../dominio/puntos.ts";
import { esFechaCivil, type FechaCivil } from "../dominio/vigencia.ts";
import { estaDadoDeBaja, noDadoDeBaja } from "./dadosDeBaja.ts";
import { atributosALaFecha, posicionALaFecha } from "./datosDeEstacion.ts";
import { limitesALaFecha } from "./limites.ts";
import { estacionConNombreAnterior } from "./nombresAnteriores.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

type Tablas = TablasDeRedFerroviaria & Pick<TablasDeRed, "red.ramales">;

export const fechaInvalida = () =>
  new ErrorDeDominio({
    codigo: "ubicacion-invalida",
    titulo: "Ubicación inválida",
    estado: 400,
    detalle: "La fecha va como AAAA-MM-DD",
    errores: [{ campo: "fecha", mensaje: "La fecha va como AAAA-MM-DD" }],
  });

/**
 * Registra una estación, apeadero, puerto o patio (REQ-RED-012). Rechaza un punto inválido (`punto-invalido`, 422), un
 * ramal que no está en la red (404), otra estación con el mismo nombre en el ramal (409, de `plataforma/red`) y la que
 * ya está cargada en ese km con el nombre corregido (409): repetir la carga con el nombre viejo no la duplica, aunque
 * también se haya corregido ese km (T1-651). Tampoco vuelve una que se dio de baja por mal cargada (409, T1-514), ni con su
 * último nombre ni, en ese km, con uno anterior.
 */
export async function registrarPunto<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDePunto,
  contexto: ContextoDeEscritura,
): Promise<PuntoDeLaRed> {
  const punto = validarPunto(entrada);
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    const ramal = await trx.selectFrom("red.ramales").select("linea").where("id", "=", punto.ramal).executeTakeFirst();
    if (!ramal) throw noEncontrado("Ramal", punto.ramal);
    const corregida = await estacionConNombreAnterior(trx, punto);
    if (corregida && !corregida.dadaDeBaja) {
      const { id, nombre, km } = corregida;
      throw conflicto(
        `${punto.nombre} ya está cargada en el km ${punto.km} del ramal ${punto.ramal}: es la estación ${id}, ` +
          `que ahora se llama ${nombre} por una corrección${km === punto.km ? "" : ` y está en el km ${km}`}`,
      );
    }
    // El nombre de una dada de baja por mal cargada sigue ocupado (`red.estaciones` es única por ramal y nombre; T1-514).
    const { rows: conEseNombre } = await sql<{ id: string }>`
      select id::text as id from red.estaciones where ramal = ${punto.ramal} and nombre = ${punto.nombre}`.execute(trx);
    const [mismoNombre] = conEseNombre;
    if (mismoNombre && (await estaDadoDeBaja(trx, "estacion", mismoNombre.id))) {
      throw nombreDeEstacionDadaDeBaja(punto.nombre, punto.ramal, mismoNombre.id);
    }
    // Tampoco vuelve con el nombre que tenía antes de corregirse: repetir la carga original la trae así.
    if (corregida) throw estacionDadaDeBajaConOtroNombre(punto, corregida);
    // ADR 0009 §1: la estación como punto es de plataforma/red; acá van solo sus atributos con su id.
    const { id: estacionId } = await registrarEstacion(trx, {
      ramal: punto.ramal,
      nombre: punto.nombre,
      km: punto.km,
      vigenteDesde: punto.vigenteDesde,
    });
    await trx
      .insertInto("red_ferroviaria.puntos_de_la_red")
      .values({
        estacion_id: estacionId,
        linea: ramal.linea,
        ramal: punto.ramal,
        tipo: punto.tipo,
        patio_km_inicio: punto.limitesDePatio?.kmInicio.toFixed(3) ?? null,
        patio_km_fin: punto.limitesDePatio?.kmFin.toFixed(3) ?? null,
        fuente: punto.fuente,
        actor: contexto.actor,
      })
      .execute();

    const datos: DatosPuntoRegistrado = {
      estacionId,
      linea: ramal.linea,
      ramal: punto.ramal,
      tipo: punto.tipo,
      nombre: punto.nombre,
      km: punto.km,
      limitesDePatio: punto.limitesDePatio,
      fuente: punto.fuente,
      vigenteDesde: punto.vigenteDesde,
    };
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "crear",
      recurso: `red-ferroviaria.punto/${estacionId}`,
      despues: datos,
    });
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.puntoRegistrado, datos });
    return { ...datos, vigenteHasta: null, coordenadas: null };
  });
}

type FilaDePunto = {
  estacion_id: string;
  nombre: string;
  ramal: string;
  km: string;
  vigente_desde: string;
  vigente_hasta: string | null;
  linea: string | null;
  tipo: TipoDePunto | null;
  patio_km_inicio: string | null;
  patio_km_fin: string | null;
  fuente: string | null;
  latitud: string | null;
  longitud: string | null;
  latitud_original: string | null;
  longitud_original: string | null;
  coordenadas_linea: string | null;
  archivo: string | null;
  pagina: number | null;
  fila: number | null;
};

/**
 * Las estaciones de `red.estaciones` con el km, los atributos y la posición que regían en `fecha` (corregidos, T1-420), que
 * cumplen `donde` (alias `k` del km, `p` de los atributos), por ramal y km. Con `soloConAtributos`, solo las que tienen
 * tipo en el módulo. Nunca una que se dio de baja por mal cargada (T1-514).
 */
export async function leerPuntos(
  conexion: Conexion,
  fecha: FechaCivil,
  donde: RawBuilder<boolean>,
  soloConAtributos: boolean,
): Promise<FilaDePunto[]> {
  const union = soloConAtributos ? sql`join` : sql`left join`;
  const { rows } = await sql<FilaDePunto>`
    select e.id::text as estacion_id, e.nombre, k.ramal, k.km::text as km, k.vigente_desde::text as vigente_desde,
           k.vigente_hasta::text as vigente_hasta, p.linea, p.tipo, p.patio_km_inicio::text as patio_km_inicio,
           p.patio_km_fin::text as patio_km_fin, p.fuente, c.latitud::text as latitud, c.longitud::text as longitud,
           c.latitud_original, c.longitud_original, c.linea as coordenadas_linea, c.archivo, c.pagina, c.fila
      from red.km_de_estaciones k
      join red.estaciones e on e.id = k.estacion
      ${union} ${atributosALaFecha(fecha)} p on p.estacion_id = e.id
      left join lateral ${posicionALaFecha(sql`e.id`, fecha)} c on true
     where daterange(k.vigente_desde, k.vigente_hasta) @> ${fecha}::date and ${noDadoDeBaja("estacion", sql`e.id`)}
       and ${donde}
     order by k.ramal, k.km, e.id`.execute(conexion);
  return rows;
}

const coordenadasDe = (f: FilaDePunto): PuntoDeLaRed["coordenadas"] =>
  f.latitud === null || f.longitud === null
    ? null
    : {
        latitud: Number(f.latitud),
        longitud: Number(f.longitud),
        latitudOriginal: f.latitud_original as string,
        longitudOriginal: f.longitud_original as string,
        origen:
          f.coordenadas_linea === null
            ? null
            : {
                linea: f.coordenadas_linea,
                archivo: f.archivo as string,
                pagina: f.pagina as number,
                fila: f.fila as number,
              },
      };

/** La distancia más grande que se puede pedir: más que el ramal más largo de las tres líneas. */
export const DISTANCIA_MAXIMA_KM = 1000;

export const distanciaInvalida = () =>
  new ErrorDeDominio({
    codigo: "ubicacion-invalida",
    titulo: "Ubicación inválida",
    estado: 400,
    detalle: `La distancia va en km, de 0 a ${DISTANCIA_MAXIMA_KM}`,
    errores: [{ campo: "distanciaKm", mensaje: `La distancia va en km, de 0 a ${DISTANCIA_MAXIMA_KM}` }],
  });

/**
 * Las estaciones del ramal (con o sin atributos en el módulo) a menos de `distanciaKm` del km en `fecha`, del más
 * cercano al más lejano, con su distancia sobre las progresivas (REQ-RED-012; la usa el puerto `ConsultasDeRed`).
 * Rechaza una fecha o una distancia inválidas (`ubicacion-invalida`, 400) y un km inválido (`km-invalido`, 422).
 */
export async function estacionesCercanas(conexion: Conexion, consulta: ConsultaDeCercania): Promise<EstacionCercana[]> {
  const ramal = String(consulta?.ramal ?? "");
  const km = normalizarKm(consulta?.km);
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const distanciaKm = consulta.distanciaKm;
  if (typeof distanciaKm !== "number" || !Number.isFinite(distanciaKm) || distanciaKm < 0) throw distanciaInvalida();
  if (distanciaKm > DISTANCIA_MAXIMA_KM) throw distanciaInvalida();
  // La base trae las del ramal en el rango (con su índice por ramal y km); el dominio mide y ordena a la milésima.
  const filas = await leerPuntos(
    conexion,
    consulta.fecha,
    sql<boolean>`k.ramal = ${ramal} and k.km between ${km - distanciaKm - 0.001} and ${km + distanciaKm + 0.001}`,
    false,
  );
  const candidatas = filas.map((f) => ({
    estacionId: f.estacion_id,
    nombre: f.nombre,
    ramal: f.ramal,
    km: Number(f.km),
    tipo: f.tipo,
    coordenadas:
      f.latitud === null || f.longitud === null ? null : { latitud: Number(f.latitud), longitud: Number(f.longitud) },
    vigenteDesde: f.vigente_desde,
    vigenteHasta: f.vigente_hasta,
  }));
  return puntosAMenosDe(candidatas, { ramal, km, distanciaKm }).map(({ distanciaKm: d, ...e }) => ({
    estacionId: e.estacionId,
    nombre: e.nombre,
    ramal: e.ramal,
    km: e.km,
    distanciaKm: d,
    tipo: e.tipo,
    coordenadas: e.coordenadas,
    vigenteDesde: e.vigenteDesde,
    vigenteHasta: e.vigenteHasta,
  }));
}

/**
 * Los puntos de la red (estaciones, apeaderos, puertos y patios con sus atributos) que rigen en `fecha`, de un ramal,
 * una línea o un tipo, con el km de ese día, su posición del anexo 2 si está y si queda más allá de un límite de la
 * concesión que rige ese día (`alcance`, REQ-RED-007). Rechaza una fecha inválida (`ubicacion-invalida`, 400).
 */
export async function puntosALaFecha(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; ramal?: string; linea?: string; tipo?: TipoDePunto },
): Promise<PuntoDeLaRed[]> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const condiciones: RawBuilder<boolean>[] = [sql<boolean>`true`];
  if (consulta.ramal !== undefined) condiciones.push(sql<boolean>`k.ramal = ${consulta.ramal}`);
  if (consulta.linea !== undefined) condiciones.push(sql<boolean>`p.linea = ${consulta.linea}`);
  if (consulta.tipo !== undefined) {
    if (!TIPOS_DE_PUNTO.includes(consulta.tipo)) return [];
    condiciones.push(sql<boolean>`p.tipo = ${consulta.tipo}`);
  }
  const filas = await leerPuntos(conexion, consulta.fecha, sql.join(condiciones, sql` and `), true);
  // REQ-RED-007: el punto más allá de un límite que rige ese día sale marcado «fuera de la concesión».
  const limites = await limitesALaFecha(conexion, { fecha: consulta.fecha });
  return filas.map((f) => ({
    estacionId: f.estacion_id,
    linea: f.linea as string,
    ramal: f.ramal,
    tipo: f.tipo as TipoDePunto,
    nombre: f.nombre,
    km: Number(f.km),
    limitesDePatio:
      f.patio_km_inicio === null || f.patio_km_fin === null
        ? null
        : { kmInicio: Number(f.patio_km_inicio), kmFin: Number(f.patio_km_fin) },
    fuente: f.fuente as string,
    vigenteDesde: f.vigente_desde,
    vigenteHasta: f.vigente_hasta,
    coordenadas: coordenadasDe(f),
    alcance: limiteSuperado(limites, { ramal: f.ramal, km: Number(f.km) }) ? "fuera-de-la-concesion" : "concesion",
  }));
}
