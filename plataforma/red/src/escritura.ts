// Escritura de la red como punto de ubicación: líneas, ramales, versiones del eje, puntos fijos y estaciones (ADR 0009
// §1). Cada función recibe la transacción del caso de uso que la llama (`modulos/red-ferroviaria`), no abre otra ni
// audita ni publica eventos: eso lo hace el caso de uso en esa misma transacción, junto con el acto o fundamento y el
// autor del cambio (REQ-RED-033). Un cambio nunca pisa la versión anterior: le pone la baja en la fecha del cambio y
// crea otra, así una ubicación de antes se sigue leyendo con lo que regía su día. La excepción es el nombre, que no
// tiene versiones: `corregirNombre` lo pisa y por eso exige el motivo y la función con que se audita. Lo mismo exige
// `liberarNombreDeEstacion`, que no lo pisa: deja que lo use otra. `corregirKmMalCargado` tampoco pisa el km que nunca valió:
// lo marca y pone otro en sus mismos días.
import { sql } from "@crm/db";
import { conflicto, noEncontrado } from "@crm/nucleo";
import type { RawBuilder } from "kysely";
import { motivoObligatorio, ubicacionInvalida, vigenciaSuperpuesta } from "./errores.ts";
import { type FechaDeVigencia, validarFecha, vigenteEn } from "./fechas.ts";
import { type Coordenada, lineaWgs84, puntoDeCoordenada } from "./geometria.ts";
import { type Conexion, exigirRamal, validarKm } from "./ubicacion.ts";

/** La transacción del caso de uso (una `Transaction` de Kysely, con las tablas del módulo que sea). */
export type Escritura = Conexion & { readonly isTransaction: boolean };

type TablaVersionada = "ejes" | "puntos_fijos" | "km_de_estaciones";

const RE_CODIGO = /^[a-z0-9][a-z0-9-]*$/;
/** `numeric(9, 3)`: hasta 999.999,999 km. */
const KM_MAXIMO = 1_000_000;

function exigirTransaccion(trx: Escritura) {
  if (!trx.isTransaction) {
    throw new Error(
      "Las escrituras de la red corren dentro de la transacción del caso de uso: pasá su Transaction, no el Kysely",
    );
  }
}

function validarCodigo(valor: string, campo: string) {
  if (typeof valor !== "string" || !RE_CODIGO.test(valor)) {
    throw ubicacionInvalida(`"${String(valor)}" no es un ${campo} válido`, [
      { campo, mensaje: "Minúsculas, dígitos y guiones, empezando por letra o dígito" },
    ]);
  }
}

function validarNombre(nombre: string) {
  if (typeof nombre !== "string" || nombre.trim() === "") {
    throw ubicacionInvalida("Falta el nombre", [{ campo: "nombre", mensaje: "Indicá el nombre" }]);
  }
}

/** Km validado y como texto con tres decimales (resolución de 1 m), para compararlo y guardarlo sin error de float. */
function kmExacto(km: number) {
  validarKm(km);
  if (Math.abs(km) >= KM_MAXIMO) {
    throw ubicacionInvalida(`${km} no es un km válido`, [
      { campo: "km", mensaje: "El km va de -999999,999 a 999999,999" },
    ]);
  }
  return km.toFixed(3);
}

/** Traduce a errores de dominio lo que solo detecta la base cuando dos casos de uso escriben a la vez. */
async function traducirConflictos<T>(trabajo: () => Promise<T>, detalle: string): Promise<T> {
  try {
    return await trabajo();
  } catch (error) {
    const codigo = (error as { code?: unknown }).code;
    if (codigo === "23P01") throw vigenciaSuperpuesta(detalle);
    if (codigo === "23505") throw conflicto(detalle);
    throw error;
  }
}

/**
 * Antes de una versión nueva que rige desde `desde`: pone la baja a la última versión si está abierta. La versión
 * nueva tiene que empezar después del inicio de la última y no antes de su baja: la historia no se reescribe.
 */
async function cerrarUltimaVersion(
  trx: Escritura,
  tabla: TablaVersionada,
  donde: RawBuilder<boolean>,
  desde: FechaDeVigencia,
  que: string,
) {
  const { rows } = await sql<{ id: string; posterior: boolean; abierta: boolean; solapa: boolean }>`
    select id::text as id, vigente_desde >= ${desde}::date as posterior, vigente_hasta is null as abierta,
           coalesce(vigente_hasta > ${desde}::date, true) as solapa
      from ${sql.table(`red.${tabla}`)}
     where ${donde}
     order by vigente_desde desc
     limit 1
       for update`.execute(trx);
  const ultima = rows[0];
  if (!ultima) return;
  if (ultima.posterior || (!ultima.abierta && ultima.solapa)) {
    throw vigenciaSuperpuesta(`${que} ya tiene una versión que rige el ${desde} o después`);
  }
  if (ultima.abierta) {
    await sql`update ${sql.table(`red.${tabla}`)} set vigente_hasta = ${desde}::date where id = ${ultima.id}`.execute(
      trx,
    );
  }
}

/** Pone la baja, desde `desde`, a la versión abierta. Devuelve si la había. */
async function cerrarLaAbierta(
  trx: Escritura,
  tabla: TablaVersionada,
  donde: RawBuilder<boolean>,
  desde: FechaDeVigencia,
  recurso: { nombre: string; id: string },
): Promise<boolean> {
  const { rows } = await sql<{ id: string; posterior: boolean }>`
    select id::text as id, vigente_desde >= ${desde}::date as posterior
      from ${sql.table(`red.${tabla}`)}
     where ${donde} and vigente_hasta is null
       for update`.execute(trx);
  const abierta = rows[0];
  if (!abierta) return false;
  if (abierta.posterior) {
    throw vigenciaSuperpuesta(`${recurso.nombre} ${recurso.id} rige desde el ${desde} o después: la baja va más tarde`);
  }
  await sql`update ${sql.table(`red.${tabla}`)} set vigente_hasta = ${desde}::date where id = ${abierta.id}`.execute(
    trx,
  );
  return true;
}

/** Pone la baja, desde `desde`, a la versión abierta, o falla si no la hay. */
async function darDeBaja(
  trx: Escritura,
  tabla: TablaVersionada,
  donde: RawBuilder<boolean>,
  desde: FechaDeVigencia,
  recurso: { nombre: string; id: string },
) {
  if (!(await cerrarLaAbierta(trx, tabla, donde, desde, recurso))) throw noEncontrado(recurso.nombre, recurso.id);
}

/** Alta de una línea (Belgrano, San Martín, Urquiza). */
export async function darDeAltaLinea(trx: Escritura, linea: { codigo: string; nombre: string }): Promise<void> {
  exigirTransaccion(trx);
  validarCodigo(linea.codigo, "codigo");
  validarNombre(linea.nombre);
  const detalle = `Ya hay una línea con el código ${linea.codigo} o el nombre ${linea.nombre}`;
  const repetida = await sql`
    select 1 from red.lineas where codigo = ${linea.codigo} or nombre = ${linea.nombre}`.execute(trx);
  if (repetida.rows.length > 0) throw conflicto(detalle);
  await traducirConflictos(
    () => sql`insert into red.lineas (codigo, nombre) values (${linea.codigo}, ${linea.nombre})`.execute(trx),
    `Ya hay una línea con el código ${linea.codigo} o el nombre ${linea.nombre}`,
  );
}

/** Alta de un ramal, sin eje: se ubica por km desde ya y se georreferencia después con `registrarEje`. */
export async function darDeAltaRamal(
  trx: Escritura,
  ramal: { id: string; linea: string; nombre: string },
): Promise<void> {
  exigirTransaccion(trx);
  validarCodigo(ramal.id, "id");
  validarNombre(ramal.nombre);
  const linea = await sql`select 1 from red.lineas where codigo = ${ramal.linea}`.execute(trx);
  if (linea.rows.length === 0) throw noEncontrado("Línea", ramal.linea);
  const repetido = await sql`
    select 1 from red.ramales where id = ${ramal.id} or (linea = ${ramal.linea} and nombre = ${ramal.nombre})`.execute(
    trx,
  );
  if (repetido.rows.length > 0) {
    throw conflicto(`Ya hay un ramal ${ramal.id} o un ramal llamado ${ramal.nombre} en la línea ${ramal.linea}`);
  }
  await traducirConflictos(
    () =>
      sql`insert into red.ramales (id, linea, nombre) values (${ramal.id}, ${ramal.linea}, ${ramal.nombre})`.execute(
        trx,
      ),
    `Ya hay un ramal ${ramal.id} o un ramal llamado ${ramal.nombre} en la línea ${ramal.linea}`,
  );
}

/**
 * Eje georreferenciado del ramal desde `vigenteDesde` (técnico 25.2.14.2), en WGS84 `[lon, lat]`. Cierra la versión
 * que regía y la base recalibra con los puntos fijos vigentes: ningún km guardado cambia.
 */
export async function registrarEje(
  trx: Escritura,
  eje: { ramal: string; vertices: readonly (readonly [number, number])[]; vigenteDesde: FechaDeVigencia },
): Promise<{ id: string }> {
  exigirTransaccion(trx);
  validarFecha(eje.vigenteDesde, "vigenteDesde");
  const linea = lineaWgs84(eje.vertices);
  await exigirRamal(trx, eje.ramal);
  const { rows } = await sql<{ valida: boolean }>`
    select public.st_isvalid(g) and public.st_length(g) > 0 as valida from (select ${linea} as g) as eje`.execute(trx);
  if (!rows[0]?.valida) throw ubicacionInvalida("El eje tiene que ser una línea válida de largo mayor que cero");
  const que = `El eje del ramal ${eje.ramal}`;
  await cerrarUltimaVersion(trx, "ejes", sql<boolean>`ramal = ${eje.ramal}`, eje.vigenteDesde, que);
  return traducirConflictos(async () => {
    const insertado = await sql<{ id: string }>`
      insert into red.ejes (ramal, eje, vigente_desde) values (${eje.ramal}, ${linea}, ${eje.vigenteDesde}::date)
      returning id::text as id`.execute(trx);
    return insertado.rows[0] as { id: string };
  }, `${que} ya tiene una versión que rige el ${eje.vigenteDesde} o después`);
}

/** Baja del eje del ramal desde `desde`: a partir de ese día el ramal se ubica solo por km. */
export async function darDeBajaEje(trx: Escritura, baja: { ramal: string; desde: FechaDeVigencia }): Promise<void> {
  exigirTransaccion(trx);
  validarFecha(baja.desde, "desde");
  await darDeBaja(trx, "ejes", sql<boolean>`ramal = ${baja.ramal}`, baja.desde, {
    nombre: "Eje vigente del ramal",
    id: baja.ramal,
  });
}

/**
 * Punto fijo de km conocido desde `vigenteDesde` (técnico 25.2.14.2: referido a POSGAR 07), en WGS84 o en POSGAR 07
 * con la faja que indica su x. Si ya había uno en ese km, lo reemplaza desde esa fecha.
 */
export async function registrarPuntoFijo(
  trx: Escritura,
  punto: { ramal: string; km: number; ubicacion: Coordenada; vigenteDesde: FechaDeVigencia },
): Promise<{ id: string }> {
  exigirTransaccion(trx);
  const km = kmExacto(punto.km);
  validarFecha(punto.vigenteDesde, "vigenteDesde");
  const ubicacion = puntoDeCoordenada(punto.ubicacion);
  await exigirRamal(trx, punto.ramal);
  const que = `El punto fijo del km ${km} del ramal ${punto.ramal}`;
  await cerrarUltimaVersion(
    trx,
    "puntos_fijos",
    sql<boolean>`ramal = ${punto.ramal} and km = ${km}::numeric`,
    punto.vigenteDesde,
    que,
  );
  return traducirConflictos(async () => {
    const insertado = await sql<{ id: string }>`
      insert into red.puntos_fijos (ramal, km, ubicacion, vigente_desde)
      values (${punto.ramal}, ${km}::numeric, ${ubicacion}, ${punto.vigenteDesde}::date)
      returning id::text as id`.execute(trx);
    return insertado.rows[0] as { id: string };
  }, `${que} ya tiene una versión que rige el ${punto.vigenteDesde} o después`);
}

/** Baja del punto fijo del km dado desde `desde`. */
export async function darDeBajaPuntoFijo(
  trx: Escritura,
  baja: { ramal: string; km: number; desde: FechaDeVigencia },
): Promise<void> {
  exigirTransaccion(trx);
  const km = kmExacto(baja.km);
  validarFecha(baja.desde, "desde");
  await darDeBaja(trx, "puntos_fijos", sql<boolean>`ramal = ${baja.ramal} and km = ${km}::numeric`, baja.desde, {
    nombre: "Punto fijo vigente",
    id: `${baja.ramal} km ${km}`,
  });
}

/**
 * Estación como punto de la red: ramal, nombre y su km desde `vigenteDesde`. Devuelve el id estable que usa
 * `modulos/red-ferroviaria` para guardar sus atributos. El nombre de otra que vale en el ramal da 409.
 */
export async function registrarEstacion(
  trx: Escritura,
  estacion: { ramal: string; nombre: string; km: number; vigenteDesde: FechaDeVigencia },
): Promise<{ id: string }> {
  exigirTransaccion(trx);
  validarNombre(estacion.nombre);
  const km = kmExacto(estacion.km);
  validarFecha(estacion.vigenteDesde, "vigenteDesde");
  await exigirRamal(trx, estacion.ramal);
  const repetida = await sql`
    select 1 from red.estaciones
     where ramal = ${estacion.ramal} and nombre = ${estacion.nombre} and not nombre_liberado`.execute(trx);
  const detalle = `Ya hay una estación ${estacion.nombre} en el ramal ${estacion.ramal}`;
  if (repetida.rows.length > 0) throw conflicto(detalle);
  return traducirConflictos(async () => {
    const { rows } = await sql<{ id: string }>`
      insert into red.estaciones (ramal, nombre) values (${estacion.ramal}, ${estacion.nombre})
      returning id::text as id`.execute(trx);
    const { id } = rows[0] as { id: string };
    await sql`
      insert into red.km_de_estaciones (estacion, ramal, km, vigente_desde)
      values (${id}::bigint, ${estacion.ramal}, ${km}::numeric, ${estacion.vigenteDesde}::date)`.execute(trx);
    return { id };
  }, detalle);
}

function exigirIdDeEstacion(estacion: string) {
  if (typeof estacion !== "string" || !/^\d{1,18}$/.test(estacion)) throw noEncontrado("Estación", String(estacion));
}

/** Ramal de la estación, o «no encontrada», también si se liberó su nombre: ya no cuenta y nada la cambia. */
async function ramalDeLaEstacion(trx: Escritura, estacion: string) {
  exigirIdDeEstacion(estacion);
  const { rows } = await sql<{ ramal: string }>`
    select ramal from red.estaciones where id = ${estacion}::bigint and not nombre_liberado`.execute(trx);
  if (!rows[0]) throw noEncontrado("Estación", estacion);
  return rows[0].ramal;
}

/** Km nuevo de la estación desde `vigenteDesde` (por ejemplo, por un cambio de progresivas). */
export async function cambiarKmDeEstacion(
  trx: Escritura,
  cambio: { estacion: string; km: number; vigenteDesde: FechaDeVigencia },
): Promise<void> {
  exigirTransaccion(trx);
  const km = kmExacto(cambio.km);
  validarFecha(cambio.vigenteDesde, "vigenteDesde");
  const ramal = await ramalDeLaEstacion(trx, cambio.estacion);
  const que = `El km de la estación ${cambio.estacion}`;
  await cerrarUltimaVersion(
    trx,
    "km_de_estaciones",
    sql<boolean>`estacion = ${cambio.estacion}::bigint`,
    cambio.vigenteDesde,
    que,
  );
  await traducirConflictos(
    () =>
      sql`
      insert into red.km_de_estaciones (estacion, ramal, km, vigente_desde)
      values (${cambio.estacion}::bigint, ${ramal}, ${km}::numeric, ${cambio.vigenteDesde}::date)`.execute(trx),
    `${que} ya tiene una versión que rige el ${cambio.vigenteDesde} o después`,
  );
}

/** Cuántas veces busca la baja la versión que vale, si cada vez que espera se la cambian. */
const INTENTOS_DE_BAJA = 5;

/**
 * Baja de la estación desde `desde`: a partir de ese día no está en la red (REQ-RED-012).
 *
 * Si espera a otra transacción que reemplaza la versión abierta (`corregirKmMalCargado` o `cambiarKmDeEstacion`), la que
 * esperaba ya no vale y PostgreSQL no devuelve la nueva: se busca de nuevo antes de decir que la estación no está (T1-652).
 * Si no queda ninguna abierta porque lo que esperaba era otra baja, 404. Si se la cambian una y otra vez, 409.
 */
export async function darDeBajaEstacion(
  trx: Escritura,
  baja: { estacion: string; desde: FechaDeVigencia },
): Promise<void> {
  exigirTransaccion(trx);
  validarFecha(baja.desde, "desde");
  const recurso = { nombre: "Estación vigente", id: baja.estacion };
  const deLaEstacion = sql<boolean>`estacion = ${baja.estacion}::bigint`;
  for (let intento = 1; intento <= INTENTOS_DE_BAJA; intento++) {
    // En cada intento: lo que se esperó pudo además liberar el nombre, y esa estación ya no se da de baja.
    await ramalDeLaEstacion(trx, baja.estacion);
    if (await cerrarLaAbierta(trx, "km_de_estaciones", deLaEstacion, baja.desde, recurso)) return;
    // Sin tomar candados: solo dice si hay otra versión abierta que buscar.
    const { rows } = await sql`
      select 1 from red.km_de_estaciones where ${deLaEstacion} and vigente_hasta is null`.execute(trx);
    if (!rows[0]) throw noEncontrado(recurso.nombre, recurso.id);
  }
  throw conflicto(
    `El km de la estación ${baja.estacion} se cambió varias veces mientras se daba de baja: repetí la baja`,
  );
}

export type CorreccionDeKmMalCargado = {
  /** Id de la estación. */
  estacion: string;
  /** El km bien cargado. */
  km: number;
  /** Un día en que regía la versión equivocada: puede ser el primero de la estación. */
  dia: FechaDeVigencia;
  /** Por qué estaba mal: queda en la versión marcada y en la auditoría. */
  motivo: string;
  /** Quién corrige, como lo guarda la auditoría: `usuario:<id>`. */
  actor: string;
};

export type UbicacionDeLaEstacion = { linea: string; ramal: string; estacion: string };

type KmConVigencia = { km: number; vigenteDesde: FechaDeVigencia; vigenteHasta: FechaDeVigencia | null };

/** Lo que se audita al corregir un km mal cargado, con la forma de la entrada de `auditar` de `@crm/auditoria`. */
export type RegistroDeKmMalCargado = {
  actor: string;
  accion: "corregir-km-mal-cargado";
  /** `red.estacion/<id>`. */
  recurso: string;
  antes: KmConVigencia;
  despues: KmConVigencia & { motivo: string };
};

/** Lo que pone el caso de uso porque este paquete no lo conoce (ADR 0009 §1). */
export type ControlesDeKmMalCargado<T> = {
  /**
   * Toma el candado del Acta de Toma de Posesión de la línea y falla si tiene una confirmada o pendiente: el
   * inventario de la red acompaña el acta (contrato 5.4.2 y 9.6.7). Las estaciones todavía no están en lo que se congela
   * (T1-611): un cambio posterior no saltaría al comparar. El candado va antes que la lectura del acta y dura hasta el fin de la transacción.
   */
  exigirSinActa: (trx: T, donde: UbicacionDeLaEstacion) => Promise<void>;
  auditar: (trx: T, registro: RegistroDeKmMalCargado) => Promise<unknown>;
};

/**
 * Corrige un km que estaba mal cargado desde que rige, también desde el primer día de la estación (T1-613; REQ-RED-012). La
 * versión equivocada no se pisa: queda marcada, con su motivo y su autor, y otra rige sus mismos días. Las demás versiones no
 * cambian. No es para una estación que cambió de km un día: eso es `cambiarKmDeEstacion`.
 *
 * Solo antes del acta de la línea y nunca con una pendiente: lo controla `exigirSinActa`, que corre antes de leer lo que se
 * corrige. Rechaza sin motivo (`motivo-obligatorio`, 422), una estación que no está o que no regía ese día (404) y el mismo km
 * (409).
 */
export async function corregirKmMalCargado<T extends Escritura>(
  trx: T,
  correccion: CorreccionDeKmMalCargado,
  { exigirSinActa, auditar }: ControlesDeKmMalCargado<T>,
): Promise<{
  linea: string;
  ramal: string;
  kmAnterior: number;
  km: number;
  vigenteDesde: FechaDeVigencia;
  vigenteHasta: FechaDeVigencia | null;
}> {
  exigirTransaccion(trx);
  if (typeof exigirSinActa !== "function") throw new Error("corregirKmMalCargado necesita la función exigirSinActa");
  if (typeof auditar !== "function")
    throw new Error("corregirKmMalCargado necesita la función auditar de @crm/auditoria");
  const { actor, dia } = correccion;
  const km = kmExacto(correccion.km);
  validarFecha(dia, "dia");
  const motivo = typeof correccion.motivo === "string" ? correccion.motivo.trim() : "";
  if (motivo === "") throw motivoObligatorio();
  exigirIdDeEstacion(correccion.estacion);
  const { rows: estaciones } = await sql<UbicacionDeLaEstacion>`
    select r.linea, e.ramal, e.id::text as estacion from red.estaciones e join red.ramales r on r.id = e.ramal
     where e.id = ${correccion.estacion}::bigint and not e.nombre_liberado`.execute(trx);
  const donde = estaciones[0];
  if (!donde) throw noEncontrado("Estación", correccion.estacion);
  const { linea, ramal, estacion } = donde;
  await exigirSinActa(trx, donde);

  // Con el candado tomado: lo que se marca es lo que rige, y no lo que regía antes de esperar.
  type Version = Omit<KmConVigencia, "km"> & { id: string; km: string; igual: boolean };
  const { rows } = await sql<Version>`
    select k.id::text as id, k.km::text as km, k.km = ${km}::numeric as igual,
           greatest(k.vigente_desde, '0001-01-01')::text as "vigenteDesde", k.vigente_hasta::text as "vigenteHasta"
      from red.km_de_estaciones k join red.estaciones e on e.id = k.estacion
     where k.estacion = ${estacion}::bigint and ${vigenteEn("k", dia)} and not e.nombre_liberado
       for update`.execute(trx);
  const mala = rows[0];
  if (!mala) throw noEncontrado(`Km de la estación al ${dia}`, estacion);
  if (mala.igual) throw conflicto(`La estación ${estacion} ya está en el km ${km} al ${dia}`);

  await sql`
    update red.versiones_de_km_de_estaciones set mal_cargado_motivo = ${motivo}, mal_cargado_por = ${actor}
     where id = ${mala.id}::bigint`.execute(trx);
  // Los días los copia la base de la versión que reemplaza (0007).
  await sql`
    insert into red.versiones_de_km_de_estaciones (estacion, ramal, km, reemplaza_a)
    values (${estacion}::bigint, ${ramal}, ${km}::numeric, ${mala.id}::bigint)`.execute(trx);
  const { vigenteDesde, vigenteHasta } = mala;
  const kmAnterior = Number(mala.km);
  await auditar(trx, {
    actor,
    accion: "corregir-km-mal-cargado",
    recurso: `red.estacion/${estacion}`,
    antes: { km: kmAnterior, vigenteDesde, vigenteHasta },
    despues: { km: Number(km), vigenteDesde, vigenteHasta, motivo },
  });
  return { linea, ramal, kmAnterior, km: Number(km), vigenteDesde, vigenteHasta };
}

/** Dónde está cada cosa que tiene nombre: su tabla, su clave (y el tipo) y cómo se la nombra en un error. */
const CON_NOMBRE = {
  linea: { tabla: "red.lineas", clave: "codigo", tipo: "text", recurso: "Línea" },
  ramal: { tabla: "red.ramales", clave: "id", tipo: "text", recurso: "Ramal" },
  estacion: { tabla: "red.estaciones", clave: "id", tipo: "bigint", recurso: "Estación" },
} as const;

export type CorreccionDeNombre = {
  de: keyof typeof CON_NOMBRE;
  /** Código de la línea, o id del ramal o de la estación: es la identidad y no cambia. */
  id: string;
  /** El nombre bien escrito. */
  nombre: string;
  /** Por qué se corrige: queda en la auditoría. */
  motivo: string;
  /** Quién corrige, como lo guarda la auditoría: `usuario:<id>`. */
  actor: string;
};

/** Lo que se audita de una corrección, con la forma de la entrada de `auditar` de `@crm/auditoria`. */
export type RegistroDeCorreccion = {
  actor: string;
  accion: "corregir-nombre";
  /** `red.linea/<código>`, `red.ramal/<id>` o `red.estacion/<id>`. */
  recurso: string;
  antes: { nombre: string };
  despues: { nombre: string; motivo: string };
};

/**
 * Corrige el nombre mal escrito de una línea, un ramal o una estación, con motivo (plan/decisiones.md, 2026-12-22; el
 * inventario de la red acompaña el Acta de Toma de Posesión, contrato 5.4.2), y devuelve el anterior y el nuevo. El
 * nombre no guarda versiones: el anterior queda en la auditoría, que se escribe en la misma transacción con `auditar`,
 * la función de `@crm/auditoria`. La pasa el caso de uso porque este paquete no depende de la auditoría (ADR 0009 §1);
 * si falla, el error revierte la corrección.
 *
 * Rechaza sin motivo (`motivo-obligatorio`, 422), un nombre vacío (`ubicacion-invalida`, 400), lo que no está en la red
 * (404) y el nombre que ya tiene o que ya usa otra línea, otro ramal de la línea u otra estación que vale del ramal (409).
 */
export async function corregirNombre<T extends Escritura>(
  trx: T,
  correccion: CorreccionDeNombre,
  auditar: (trx: T, registro: RegistroDeCorreccion) => Promise<unknown>,
): Promise<{ anterior: string; nombre: string }> {
  exigirTransaccion(trx);
  if (typeof auditar !== "function") throw new Error("corregirNombre necesita la función auditar de @crm/auditoria");
  const { de, id, actor } = correccion;
  if (!Object.hasOwn(CON_NOMBRE, de)) {
    throw ubicacionInvalida(`"${String(de)}" no tiene un nombre que corregir`, [
      { campo: "de", mensaje: "Indicá linea, ramal o estacion" },
    ]);
  }
  validarNombre(correccion.nombre);
  const nombre = correccion.nombre.trim();
  const motivo = typeof correccion.motivo === "string" ? correccion.motivo.trim() : "";
  if (motivo === "") throw motivoObligatorio();
  if (de === "estacion") await ramalDeLaEstacion(trx, id);

  const { tabla, clave, tipo, recurso } = CON_NOMBRE[de];
  // Una estación pudo quedar con el nombre liberado mientras esto esperaba su bloqueo: se vuelve a mirar con él tomado.
  const quePuedeCambiar = de === "estacion" ? sql` and not nombre_liberado` : sql``;
  const donde = sql`${sql.ref(clave)} = ${id}::${sql.raw(tipo)}${quePuedeCambiar}`;
  // Bloqueada hasta el fin de la transacción: el nombre anterior que se audita es el que se reemplaza.
  const { rows } = await sql<{ id: string; nombre: string }>`
    select ${sql.ref(clave)}::text as id, nombre from ${sql.table(tabla)} where ${donde} for update`.execute(trx);
  if (!rows[0]) throw noEncontrado(recurso, id);
  const anterior = rows[0].nombre;
  if (anterior === nombre) throw conflicto(`${recurso} ${id} ya se llama ${nombre}`);
  await traducirConflictos(
    () => sql`update ${sql.table(tabla)} set nombre = ${nombre} where ${donde}`.execute(trx),
    `${recurso} ${id} no se puede llamar ${nombre}: ese nombre ya está en uso`,
  );
  await auditar(trx, {
    actor,
    accion: "corregir-nombre",
    // El id como está guardado: «007» encuentra la estación 7, y su historial se busca por «red.estacion/7».
    recurso: `red.${de}/${rows[0].id}`,
    antes: { nombre: anterior },
    despues: { nombre, motivo },
  });
  return { anterior, nombre };
}

export type LiberacionDeNombre = {
  /** Id de la estación mal cargada cuyo nombre se libera. */
  estacion: string;
  /** Por qué se libera: queda en la auditoría. */
  motivo: string;
  /** Quién lo pide, como lo guarda la auditoría: `usuario:<id>`. */
  actor: string;
};

/** Lo que se audita al liberar un nombre, con la forma de la entrada de `auditar` de `@crm/auditoria`. */
export type RegistroDeLiberacion = {
  actor: string;
  accion: "liberar-nombre";
  /** `red.estacion/<id>`. */
  recurso: string;
  antes: { nombre: string; nombreLiberado: false };
  despues: { nombre: string; nombreLiberado: true; motivo: string };
};

/**
 * Deja que otra estación del ramal use el nombre de una que se cargó mal (T1-528; REQ-RED-012), y devuelve su ramal y su
 * nombre para volver a cargarla en la misma transacción. La estación sigue guardada con su nombre y su km, pero ya no
 * cuenta: no sale en `tramoEntre` y nada la cambia. No tiene vuelta atrás.
 *
 * Este paquete no sabe qué está dado de baja (ADR 0009 §1): **quien llama comprueba antes, en la misma transacción, que
 * la estación está dada de baja por mal cargada**. Si no, quedarían dos que valen para él.
 *
 * Rechaza sin motivo (`motivo-obligatorio`, 422), una estación que no está (404), una con el nombre ya liberado y una que
 * existió y se cerró con fecha, que sigue contando para los días de antes (409).
 */
export async function liberarNombreDeEstacion<T extends Escritura>(
  trx: T,
  liberacion: LiberacionDeNombre,
  auditar: (trx: T, registro: RegistroDeLiberacion) => Promise<unknown>,
): Promise<{ ramal: string; nombre: string }> {
  exigirTransaccion(trx);
  if (typeof auditar !== "function") {
    throw new Error("liberarNombreDeEstacion necesita la función auditar de @crm/auditoria");
  }
  const { estacion, actor } = liberacion;
  const motivo = typeof liberacion.motivo === "string" ? liberacion.motivo.trim() : "";
  if (motivo === "") throw motivoObligatorio();
  exigirIdDeEstacion(estacion);
  // Bloqueada hasta el fin de la transacción: de dos que liberan la misma, la segunda la ve ya liberada.
  const { rows } = await sql<{ id: string; ramal: string; nombre: string; liberado: boolean; cerrada: boolean }>`
    select e.id::text as id, e.ramal, e.nombre, e.nombre_liberado as liberado,
           not exists (select 1 from red.km_de_estaciones k
                        where k.estacion = e.id and k.vigente_hasta is null) as cerrada
      from red.estaciones e where e.id = ${estacion}::bigint for update`.execute(trx);
  const fila = rows[0];
  if (!fila) throw noEncontrado("Estación", estacion);
  const { id, ramal, nombre } = fila;
  if (fila.liberado) throw conflicto(`El nombre ${nombre} de la estación ${id} ya se liberó`);
  if (fila.cerrada) {
    throw conflicto(`La estación ${id} existió y se cerró: sigue contando para los días de antes y conserva su nombre`);
  }
  await sql`update red.estaciones set nombre_liberado = true where id = ${id}::bigint`.execute(trx);
  await auditar(trx, {
    actor,
    accion: "liberar-nombre",
    recurso: `red.estacion/${id}`,
    antes: { nombre, nombreLiberado: false },
    despues: { nombre, nombreLiberado: true, motivo },
  });
  return { ramal, nombre };
}
