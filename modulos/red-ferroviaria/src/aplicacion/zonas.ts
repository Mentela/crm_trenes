// Zonas de vía para el registro de inspecciones (REQ-RED-021; anexo IV 5.3.1). Las escrituras, en una sola transacción
// con un candado por línea: el alta de una zona (la división de la línea, por defecto) con sus límites por ramal y km;
// el cambio de sus límites, que le pone la baja a la versión vigente y crea otra con el cambio que la respalda
// (REQ-RED-033); y el cierre de la carga de las zonas de una línea a una fecha, que se rechaza con el listado si queda
// algún km operativo sin zona. Cada una audita y publica su evento. Las lecturas reciben el ejecutor del llamador y la
// fecha explícita.
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { ErrorDeDominio, noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { TablasDeRed } from "@crm/red";
import type { RawBuilder } from "kysely";
import {
  type CierreDeZonas,
  type Conexion,
  EVENTOS_DE_RED_FERROVIARIA,
  type LimiteDeZona,
  type ZonaDeLaRed,
} from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import { enMetros, longitudDelTramo } from "../dominio/km.ts";
import { formatearKm } from "../dominio/listadoDeRamales.ts";
import {
  cambioInvalido,
  type DatosDelCambio,
  esFechaCivil,
  type FechaCivil,
  fechaCivilEnArgentina,
  validarCambio,
} from "../dominio/vigencia.ts";
import {
  buscarLimiteSuperpuesto,
  type DatosDeLimiteDeZona,
  type DatosDeZona,
  type KmSinZonaPorLinea,
  kmOperativosSinZona,
  type LimiteValidado,
  validarLimitesDeZona,
  validarZona,
  zonaInvalida,
  zonaSuperpuesta,
  zonasIncompletas,
} from "../dominio/zonas.ts";
import { insertarCambio } from "./capas.ts";
import { tramosOperativosALaFecha } from "./redOperativa.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

type Tablas = TablasDeRedFerroviaria & Pick<TablasDeRed, "red.ramales" | "red.lineas">;

const RE_ID = /^\d{1,18}$/;

type FilaDeLimite = {
  id: string;
  zona_id: string;
  linea: string;
  codigo: string;
  nombre: string;
  fuente: string;
  ramal: string;
  km_desde: string;
  km_hasta: string;
  cambio_id: string;
  vigente_desde: string;
  vigente_hasta: string | null;
  cambio_vigente_desde: string;
  cambio_acto: string | null;
  cambio_acto_fecha: string | null;
  cambio_fundamento: string | null;
  cambio_autor: string;
  cambio_retroactivo: boolean;
};

/** Un límite leído con su zona y su vigencia, para la consulta por km y la superposición. */
export type LimiteVigente = LimiteDeZona & {
  limiteId: string;
  zonaId: string;
  linea: string;
  codigo: string;
  nombre: string;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
};

async function leerFilas(conexion: Conexion, donde: RawBuilder<boolean>): Promise<FilaDeLimite[]> {
  const { rows } = await sql<FilaDeLimite>`
    select l.id::text as id, l.zona_id::text as zona_id, z.linea, z.codigo, z.nombre, z.fuente, l.ramal,
           l.km_desde::text as km_desde, l.km_hasta::text as km_hasta, l.cambio_id::text as cambio_id,
           l.vigente_desde::text as vigente_desde, l.vigente_hasta::text as vigente_hasta,
           c.vigente_desde::text as cambio_vigente_desde, c.acto as cambio_acto,
           c.acto_fecha::text as cambio_acto_fecha, c.fundamento as cambio_fundamento, c.autor as cambio_autor,
           c.retroactivo as cambio_retroactivo
      from red_ferroviaria.limites_de_zona l
      join red_ferroviaria.zonas z on z.id = l.zona_id
      join red_ferroviaria.cambios c on c.id = l.cambio_id
     where ${donde}
     order by z.linea, z.codigo, l.vigente_desde, l.cambio_id, l.ramal, least(l.km_desde, l.km_hasta), l.id`.execute(
    conexion,
  );
  return rows;
}

const aLimite = (f: FilaDeLimite): LimiteVigente => ({
  limiteId: f.id,
  zonaId: f.zona_id,
  linea: f.linea,
  codigo: f.codigo,
  nombre: f.nombre,
  ramal: f.ramal,
  kmDesde: Number(f.km_desde),
  kmHasta: Number(f.km_hasta),
  vigenteDesde: f.vigente_desde,
  vigenteHasta: f.vigente_hasta,
});

/** Agrupa los límites en versiones de zona: los de la misma zona y el mismo cambio son una versión. */
function aVersiones(filas: readonly FilaDeLimite[]): ZonaDeLaRed[] {
  const versiones = new Map<string, ZonaDeLaRed>();
  for (const f of filas) {
    const clave = `${f.zona_id}/${f.cambio_id}`;
    let version = versiones.get(clave);
    if (!version) {
      version = {
        zonaId: f.zona_id,
        linea: f.linea,
        codigo: f.codigo,
        nombre: f.nombre,
        fuente: f.fuente,
        limites: [],
        vigenteDesde: f.vigente_desde,
        vigenteHasta: f.vigente_hasta,
        cambio: {
          vigenteDesde: f.cambio_vigente_desde,
          acto: f.cambio_acto,
          actoFecha: f.cambio_acto_fecha,
          fundamento: f.cambio_fundamento,
          autor: f.cambio_autor,
          retroactivo: f.cambio_retroactivo,
        },
      };
      versiones.set(clave, version);
    }
    version.limites.push({ ramal: f.ramal, kmDesde: Number(f.km_desde), kmHasta: Number(f.km_hasta) });
  }
  return [...versiones.values()];
}

const fechaInvalida = () =>
  new ErrorDeDominio({
    codigo: "ubicacion-invalida",
    titulo: "Ubicación inválida",
    estado: 400,
    detalle: "fecha: la fecha va como AAAA-MM-DD",
    errores: [{ campo: "fecha", mensaje: "La fecha va como AAAA-MM-DD" }],
  });

const zonaRepetida = (linea: string, codigo: string) =>
  new ErrorDeDominio({
    codigo: "zona-repetida",
    titulo: "La zona ya existe",
    estado: 409,
    detalle: `La línea ${linea} ya tiene la zona «${codigo}»: sus límites se cambian con cambiarLimitesDeZona`,
  });

const zonaConcurrente = (zonaId: string) =>
  new ErrorDeDominio({
    codigo: "zona-concurrente",
    titulo: "La zona cambió al mismo tiempo",
    estado: 409,
    detalle: `Otro cambio de la zona ${zonaId} se registró al mismo tiempo: volvé a leerla`,
  });

/** Un candado por línea hasta el fin de la transacción: las altas, los cambios y los cierres de zonas se ordenan. */
async function bloquearZonasDeLaLinea(trx: Conexion, linea: string) {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`red_ferroviaria.zonas/${linea}`}, 0))`.execute(trx);
}

/** Los ramales de los límites existen (404) y son de la línea de la zona (`zona-invalida`, 422). */
async function verificarRamales(trx: Transaction<Tablas>, linea: string, limites: readonly LimiteValidado[]) {
  const ramales = [...new Set(limites.map((l) => l.ramal))].sort();
  const encontrados = new Map(
    (await trx.selectFrom("red.ramales").select(["id", "linea"]).where("id", "in", ramales).execute()).map((r) => [
      r.id,
      r.linea,
    ]),
  );
  for (const ramal of ramales) if (!encontrados.has(ramal)) throw noEncontrado("Ramal", ramal);
  const ajenos = ramales.filter((r) => encontrados.get(r) !== linea);
  if (ajenos.length > 0) {
    throw zonaInvalida(
      ajenos.map((r) => ({
        campo: "limites",
        mensaje: `El ramal ${r} es de la línea ${encontrados.get(r)}, no de ${linea}`,
      })),
    );
  }
}

/**
 * REQ-RED-021: ningún límite nuevo comparte km con el de otra zona que rige desde `vigenteDesde` en adelante (los de
 * `sinContar`, la zona que cambia, quedan con su baja en esa fecha).
 */
async function verificarSuperposicion(
  trx: Transaction<Tablas>,
  limites: readonly LimiteValidado[],
  vigenteDesde: FechaCivil,
  sinContar: string | null,
) {
  const ramales = [...new Set(limites.map((l) => l.ramal))];
  const existentes = (
    await leerFilas(
      trx,
      sql<boolean>`l.ramal in (${sql.join(ramales)}) and (l.vigente_hasta is null or l.vigente_hasta > ${vigenteDesde}::date)
                   and (${sinContar}::bigint is null or l.zona_id <> ${sinContar}::bigint)`,
    )
  ).map(aLimite);
  for (const limite of limites) {
    const otro = buscarLimiteSuperpuesto(existentes, { ...limite, vigenteDesde, vigenteHasta: null });
    if (otro) {
      throw zonaSuperpuesta(
        `El ramal ${limite.ramal} del km ${formatearKm(otro.kmDesde)} al ${formatearKm(otro.kmHasta)} ya está en la ` +
          `zona ${otro.nombre} (${otro.codigo}), vigente desde el ${otro.vigenteDesde}`,
      );
    }
  }
}

async function insertarLimites(
  trx: Transaction<Tablas>,
  zonaId: string,
  linea: string,
  limites: readonly LimiteValidado[],
  cambioId: string,
  vigenteDesde: FechaCivil,
) {
  try {
    for (const l of limites) {
      await sql`
        insert into red_ferroviaria.limites_de_zona (zona_id, linea, ramal, km_desde, km_hasta, cambio_id, vigente_desde)
        values (${zonaId}::bigint, ${linea}, ${l.ramal}, ${l.kmDesde.toFixed(3)}, ${l.kmHasta.toFixed(3)},
                ${cambioId}::bigint, ${vigenteDesde}::date)`.execute(trx);
    }
  } catch (error) {
    if ((error as { code?: unknown }).code === "23P01") {
      throw zonaSuperpuesta(`Los límites se superponen con otra zona de la línea ${linea} cargada al mismo tiempo`);
    }
    throw error;
  }
}

/**
 * Registra una zona de vía con sus límites (REQ-RED-021). La fuente (la división del pliego) es el fundamento del
 * cambio si no se da otro (REQ-RED-033). Rechaza una zona inválida o con un ramal de otra línea (`zona-invalida`, 422),
 * un cambio inválido (`cambio-invalido`, 422), una línea o un ramal que no están en la red (404), otra zona con el
 * mismo código en la línea (`zona-repetida`, 409) y límites que comparten km con otra zona vigente
 * (`zona-superpuesta`, 409; también si otra alta lo gana en paralelo).
 */
export async function registrarZona<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeZona & Omit<DatosDelCambio, "vigenteDesde">,
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<ZonaDeLaRed> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const zona = validarZona(entrada);
  const cambio = validarCambio(
    {
      vigenteDesde: zona.vigenteDesde,
      acto: entrada.acto,
      actoFecha: entrada.actoFecha,
      fundamento: entrada.fundamento ?? zona.fuente,
    },
    { autor: contexto.actor, hoy },
  );
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    await bloquearZonasDeLaLinea(trx, zona.linea);
    const linea = await trx
      .selectFrom("red.lineas")
      .select("codigo")
      .where("codigo", "=", zona.linea)
      .executeTakeFirst();
    if (!linea) throw noEncontrado("Línea", zona.linea);
    await verificarRamales(trx, zona.linea, zona.limites);
    const repetida = await sql<{ id: string }>`
      select id::text as id from red_ferroviaria.zonas where linea = ${zona.linea} and codigo = ${zona.codigo}`.execute(
      trx,
    );
    if (repetida.rows.length > 0) throw zonaRepetida(zona.linea, zona.codigo);
    await verificarSuperposicion(trx, zona.limites, zona.vigenteDesde, null);

    const { rows } = await sql<{ id: string }>`
      insert into red_ferroviaria.zonas (linea, codigo, nombre, fuente)
      values (${zona.linea}, ${zona.codigo}, ${zona.nombre}, ${zona.fuente})
      returning id::text as id`.execute(trx);
    const zonaId = (rows[0] as { id: string }).id;
    const cambioId = await insertarCambio(trx, `zona/${zonaId}`, "zona", cambio);
    await insertarLimites(trx, zonaId, zona.linea, zona.limites, cambioId, zona.vigenteDesde);

    const registrada: ZonaDeLaRed = {
      zonaId,
      linea: zona.linea,
      codigo: zona.codigo,
      nombre: zona.nombre,
      fuente: zona.fuente,
      limites: zona.limites,
      vigenteDesde: zona.vigenteDesde,
      vigenteHasta: null,
      cambio,
    };
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "crear",
      recurso: `red-ferroviaria.zona/${zonaId}`,
      despues: registrada,
    });
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.zonaRegistrada, datos: registrada });
    return registrada;
  });
}

/**
 * Cambia los límites de una zona (REQ-RED-021) con el patrón de vigencia (REQ-RED-033): le pone la baja a la versión
 * vigente en la fecha del cambio y crea otra con los límites nuevos; la anterior queda con su fecha. Devuelve la versión
 * nueva. Rechaza una zona que no existe (404), límites inválidos o con un ramal de otra línea (`zona-invalida`, 422), un
 * cambio inválido, de una zona sin versión vigente o que rige desde el inicio de la vigente o antes (`cambio-invalido`,
 * 422), límites que comparten km con otra zona (`zona-superpuesta`, 409) y otro cambio confirmado en paralelo
 * (`zona-concurrente`, 409).
 */
export async function cambiarLimitesDeZona<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDelCambio & { zonaId: string; limites: readonly DatosDeLimiteDeZona[] },
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<ZonaDeLaRed> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const zonaId = String(entrada?.zonaId ?? "");
  if (!RE_ID.test(zonaId)) throw noEncontrado("Zona", zonaId);
  const limites = validarLimitesDeZona(entrada.limites);
  const cambio = validarCambio(entrada, { autor: contexto.actor, hoy });
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    const zona = await sql<{ linea: string }>`
      select linea from red_ferroviaria.zonas where id = ${zonaId}::bigint`.execute(trx);
    const linea = zona.rows[0]?.linea;
    if (linea === undefined) throw noEncontrado("Zona", zonaId);
    await bloquearZonasDeLaLinea(trx, linea);
    const versiones = await versionesDeZona(trx, { zonaId });
    const vigente = versiones.find((v) => v.vigenteHasta === null);
    if (!vigente) {
      throw cambioInvalido([
        { campo: "zonaId", mensaje: `La zona ${zonaId} ya no rige: no se le cambian los límites` },
      ]);
    }
    if (cambio.vigenteDesde <= vigente.vigenteDesde) {
      throw cambioInvalido([
        {
          campo: "vigenteDesde",
          mensaje: `El cambio tiene que regir después del inicio de la versión vigente (${vigente.vigenteDesde})`,
        },
      ]);
    }
    await verificarRamales(trx, linea, limites);
    await verificarSuperposicion(trx, limites, cambio.vigenteDesde, zonaId);

    const cambioId = await insertarCambio(trx, `zona/${zonaId}`, "limites-de-zona", cambio);
    const baja = await sql`
      update red_ferroviaria.limites_de_zona set vigente_hasta = ${cambio.vigenteDesde}::date
       where zona_id = ${zonaId}::bigint and vigente_hasta is null`.execute(trx);
    if (Number(baja.numAffectedRows ?? 0) !== vigente.limites.length) throw zonaConcurrente(zonaId);
    await insertarLimites(trx, zonaId, linea, limites, cambioId, cambio.vigenteDesde);

    const anterior: ZonaDeLaRed = { ...vigente, vigenteHasta: cambio.vigenteDesde };
    const nueva: ZonaDeLaRed = { ...vigente, limites, vigenteDesde: cambio.vigenteDesde, vigenteHasta: null, cambio };
    // REQ-RED-033: el cambio queda en la auditoría con la versión de antes y la de después.
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "cambiar-limites-de-zona",
      recurso: `red-ferroviaria.zona/${zonaId}`,
      antes: anterior,
      despues: nueva,
    });
    await publicar(trx, {
      ...EVENTOS_DE_RED_FERROVIARIA.limitesDeZonaCambiados,
      datos: { zonaId, linea, anterior, nueva },
    });
    return nueva;
  });
}

/** La historia de los límites de una zona, de la primera versión a la última (vacía si no existe). */
export async function versionesDeZona(conexion: Conexion, consulta: { zonaId: string }): Promise<ZonaDeLaRed[]> {
  if (typeof consulta?.zonaId !== "string" || !RE_ID.test(consulta.zonaId)) return [];
  return aVersiones(await leerFilas(conexion, sql<boolean>`l.zona_id = ${consulta.zonaId}::bigint`));
}

/** Las zonas que rigen en `fecha` (de una línea o de toda la red), cada una en la versión de ese día. */
export async function zonasALaFecha(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; linea?: string },
): Promise<ZonaDeLaRed[]> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const deLaLinea = consulta.linea === undefined ? sql`true` : sql`z.linea = ${consulta.linea}`;
  return aVersiones(
    await leerFilas(
      conexion,
      sql<boolean>`${deLaLinea} and daterange(l.vigente_desde, l.vigente_hasta) @> ${consulta.fecha}::date`,
    ),
  );
}

/** Los límites de zona que rigen en `fecha` en un ramal, con su zona (para la consulta por km). */
export async function limitesDeZonaALaFecha(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; ramal: string },
): Promise<LimiteVigente[]> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  return (
    await leerFilas(
      conexion,
      sql<boolean>`l.ramal = ${consulta.ramal} and daterange(l.vigente_desde, l.vigente_hasta) @> ${consulta.fecha}::date`,
    )
  ).map(aLimite);
}

/**
 * REQ-RED-021: por línea, los km de la red operativa que rige en `fecha` sin zona vigente, con su total. Vacío (km 0)
 * en una línea quiere decir que cada km operativo pertenece a una zona.
 */
export async function kmSinZonaALaFecha(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; linea?: string },
): Promise<KmSinZonaPorLinea[]> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const tramos = await tramosOperativosALaFecha(conexion, consulta);
  const ramales = [...new Set(tramos.map((t) => t.ramal))];
  if (ramales.length === 0) return [];
  const limites = (
    await leerFilas(
      conexion,
      sql<boolean>`l.ramal in (${sql.join(ramales)}) and daterange(l.vigente_desde, l.vigente_hasta) @> ${consulta.fecha}::date`,
    )
  ).map(aLimite);
  return kmOperativosSinZona(tramos, limites, consulta.fecha);
}

/**
 * Cierra la carga de las zonas de una línea a una fecha (REQ-RED-021): cada km de la red operativa que rige ese día
 * pertenece a una zona. Un km operativo sin zona impide cerrarla (`zonas-incompletas`, 422, con el listado de los km
 * sin zona). Rechaza una fecha inválida (`ubicacion-invalida`, 400) y una línea que no está en la red (404).
 */
export async function cerrarCargaDeZonas<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: { linea: string; fecha: FechaCivil },
  contexto: ContextoDeEscritura,
): Promise<CierreDeZonas> {
  if (!esFechaCivil(entrada?.fecha)) throw fechaInvalida();
  const lineaPedida = String(entrada.linea ?? "");
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    await bloquearZonasDeLaLinea(trx, lineaPedida);
    const existe = await trx
      .selectFrom("red.lineas")
      .select("codigo")
      .where("codigo", "=", lineaPedida)
      .executeTakeFirst();
    if (!existe) throw noEncontrado("Línea", lineaPedida);
    const { fecha } = entrada;
    const [sinZona] = await kmSinZonaALaFecha(trx, { fecha, linea: lineaPedida });
    if (sinZona && sinZona.km > 0) throw zonasIncompletas(sinZona, fecha);

    const operativos = await tramosOperativosALaFecha(trx, { fecha, linea: lineaPedida });
    const kmOperativos = operativos.reduce((suma, t) => suma + enMetros(longitudDelTramo(t)), 0) / 1000;
    const zonas = (await zonasALaFecha(trx, { fecha, linea: lineaPedida })).length;
    const { rows } = await sql<{ id: string }>`
      insert into red_ferroviaria.cierres_de_zonas (linea, fecha, zonas, km_operativos, actor)
      values (${lineaPedida}, ${fecha}::date, ${zonas}, ${kmOperativos.toFixed(3)}, ${contexto.actor})
      returning id::text as id`.execute(trx);
    const cierre: CierreDeZonas = {
      cierreId: (rows[0] as { id: string }).id,
      linea: lineaPedida,
      fecha,
      zonas,
      kmOperativos,
      actor: contexto.actor,
    };
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "cerrar-carga-de-zonas",
      recurso: `red-ferroviaria.cierre-de-zonas/${cierre.cierreId}`,
      despues: cierre,
    });
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.cargaDeZonasCerrada, datos: cierre });
    return cierre;
  });
}
