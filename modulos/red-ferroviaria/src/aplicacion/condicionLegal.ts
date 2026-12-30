// Condición legal de los cruces, acciones legales y exposición por pasos no autorizados (REQ-RED-014).
//
// Anexo IV 5.3.3: «Paso vehicular no autorizado: existencia sin haber iniciado acciones legales», 10.000 UP por paso;
// SO-PE-001 V.3.3.4 (cruce irregular, tratado como no autorizado: «Interpretación: validar con el asesor»); técnico
// 25.3.10.4 (antecedentes de habilitación y vigencia del cruce). La condición legal se versiona con el patrón de
// vigencia (REQ-RED-033): la exposición de un día es la de la condición que regía ese día y las acciones iniciadas hasta
// ese día. Las acciones legales solo se agregan. Toda escritura audita y publica su evento en la misma transacción.
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import {
  type AccionLegalDePaso,
  type Conexion,
  type DatosAccionLegalDePasoRegistrada,
  type DatosCondicionLegalDePasoCambiada,
  type DatosCondicionLegalDePasoCorregida,
  EVENTOS_DE_RED_FERROVIARIA,
  type HistoriaLegalDelPaso,
  type PasoANivelConCondicionLegal,
  type PasoANivelDeLaRed,
  type PasoANivelResumido,
  type PasoNoAutorizadoExpuesto,
  type VersionDeCondicionLegal,
} from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import {
  type CondicionLegal,
  type CondicionPedida,
  decidirCondicionLegal,
  expuestoSinAccionLegal,
  MULTA_PASO_NO_AUTORIZADO_UP,
  validarAccionLegal,
  validarCondicionLegal,
  valorDeCondicion,
} from "../dominio/condicionLegal.ts";
import {
  type CasoDeCorreccion,
  iniciosQueReemplaza,
  type TramoDeValor,
  valoresEnElTiempo,
} from "../dominio/datosDePaso.ts";
import {
  type CambioConVigencia,
  cambioInvalido,
  type DatosDelCambio,
  esFechaCivil,
  type FechaCivil,
  fechaCivilEnArgentina,
  rigeEn,
  validarCambio,
} from "../dominio/vigencia.ts";
import { insertarCambio } from "./capas.ts";
import { noDadoDeBaja } from "./dadosDeBaja.ts";
import { inicioDelPaso, pasosANivelALaFecha, pasosConSusDatos, SIN_FECHA } from "./pasosANivel.ts";
import { fechaInvalida } from "./puntos.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

const RE_ID = /^\d{1,18}$/;
export const recursoDePaso = (pasoANivelId: string) => `paso-a-nivel/${pasoANivelId}`;

/** Lo que una escritura necesita saber del PaN, leído después de tomar su candado. */
export type PasoParaCambiar = {
  pasoANivelId: string;
  linea: string;
  ramal: string;
  km: number;
  tipo: string | null;
  vigenteHasta: FechaCivil | null;
};

/** Valida el id (404 si no puede existir) antes de abrir la transacción. */
export function idDePaso(entrada: { pasoANivelId?: unknown } | undefined): string {
  const pasoANivelId = String(entrada?.pasoANivelId ?? "");
  if (!RE_ID.test(pasoANivelId)) throw noEncontrado("Paso a nivel", pasoANivelId);
  return pasoANivelId;
}

/**
 * Toma el candado del PaN (el mismo que `cambiarAtributosDePasoANivel`: dos escrituras del mismo PaN se ordenan) y lo
 * lee, con el km y el tipo que regían en `fecha` (sin ella, los que rigen después de todas las correcciones). Rechaza
 * un PaN que no existe (404) y, con `vivo`, uno que ya tiene su baja (`cambio-invalido`, 422).
 */
export async function pasoParaCambiar(
  trx: Conexion,
  pasoANivelId: string,
  opciones: { vivo: boolean; fecha?: FechaCivil },
): Promise<PasoParaCambiar> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`red_ferroviaria.${recursoDePaso(pasoANivelId)}`}, 0))`.execute(
    trx,
  );
  const fila = (
    await sql<{ linea: string; ramal: string; km: string; tipo: string | null; vigente_hasta: string | null }>`
      select linea, ramal, km::text as km, tipo, vigente_hasta::text as vigente_hasta
        from ${pasosConSusDatos(
          opciones.fecha === undefined ? SIN_FECHA : sql`${opciones.fecha}`,
          sql<boolean>`b.id = ${pasoANivelId}::bigint`,
        )} p`.execute(trx)
  ).rows[0];
  if (!fila) throw noEncontrado("Paso a nivel", pasoANivelId);
  if (opciones.vivo && fila.vigente_hasta !== null) {
    throw cambioInvalido([
      { campo: "pasoANivelId", mensaje: `El paso a nivel ${pasoANivelId} tiene su baja (${fila.vigente_hasta})` },
    ]);
  }
  return {
    pasoANivelId,
    linea: fila.linea,
    ramal: fila.ramal,
    km: Number(fila.km),
    tipo: fila.tipo,
    vigenteHasta: fila.vigente_hasta,
  };
}

/** Un cambio de una versión tiene que regir después del inicio de la vigente (REQ-RED-033). */
export function rechazarSiNoEsPosterior(cambio: CambioConVigencia, vigente: { vigenteDesde: FechaCivil } | undefined) {
  if (vigente && cambio.vigenteDesde <= vigente.vigenteDesde) {
    throw cambioInvalido([
      {
        campo: "vigenteDesde",
        mensaje: `El cambio tiene que regir después del inicio de la versión vigente (${vigente.vigenteDesde})`,
      },
    ]);
  }
}

/** Lo que identifica a un PaN en los listados. */
export const resumir = (p: PasoANivelDeLaRed): PasoANivelResumido => ({
  pasoANivelId: p.pasoANivelId,
  linea: p.linea,
  ramal: p.ramal,
  km: p.km,
  denominacion: p.denominacion,
  tipo: p.tipo,
});

type FilaDeCambio = {
  cambio_vigente_desde: string;
  acto: string | null;
  acto_fecha: string | null;
  fundamento: string | null;
  autor: string;
  retroactivo: boolean;
};

const COLUMNAS_DE_CAMBIO = sql`
  c.vigente_desde::text as cambio_vigente_desde, c.acto, c.acto_fecha::text as acto_fecha, c.fundamento, c.autor,
  c.retroactivo`;

/** El cambio de una fila con las columnas de `cambios` (alias `c`). */
export const cambioDeFila = (f: FilaDeCambio): CambioConVigencia => ({
  vigenteDesde: f.cambio_vigente_desde,
  acto: f.acto,
  actoFecha: f.acto_fecha,
  fundamento: f.fundamento,
  autor: f.autor,
  retroactivo: f.retroactivo,
});

/**
 * Todo lo registrado de la condición legal: las versiones (0011) y las correcciones (0024). Por inicio vale la última
 * registrada, que es la del cambio más alto: las dos escriben con el candado del PaN.
 */
export const CONDICIONES_REGISTRADAS = sql`(
  select paso_a_nivel_id, condicion, antecedente, vigente_desde, cambio_id
    from red_ferroviaria.condiciones_legales_de_pasos
  union all
  select paso_a_nivel_id, condicion, antecedente, vigente_desde, cambio_id
    from red_ferroviaria.correcciones_de_condiciones_legales
)`;

type CondicionRegistrada = FilaDeCambio & {
  paso_a_nivel_id: string;
  cambio_id: string;
  condicion: CondicionLegal | null;
  antecedente: string | null;
  vigente_desde: FechaCivil;
  baja: FechaCivil | null;
};

/** Lo registrado de cada uno de esos PaN, en el orden en que se registró. */
async function condicionesRegistradas(conexion: Conexion, ids: readonly string[]) {
  const porPaso = new Map<string, CondicionRegistrada[]>();
  if (ids.length === 0) return porPaso;
  const { rows } = await sql<CondicionRegistrada>`
    select v.paso_a_nivel_id::text as paso_a_nivel_id, v.cambio_id::text as cambio_id, v.condicion, v.antecedente,
           v.vigente_desde::text as vigente_desde, p.vigente_hasta::text as baja, ${COLUMNAS_DE_CAMBIO}
      from ${CONDICIONES_REGISTRADAS} v
      join red_ferroviaria.cambios c on c.id = v.cambio_id
      join red_ferroviaria.pasos_a_nivel p on p.id = v.paso_a_nivel_id
     where v.paso_a_nivel_id = any(${ids}::bigint[]) and ${noDadoDeBaja("paso-a-nivel", sql`p.id`)}
     order by v.cambio_id`.execute(conexion);
  for (const f of rows) {
    const delPaso = porPaso.get(f.paso_a_nivel_id);
    if (delPaso) delPaso.push(f);
    else porPaso.set(f.paso_a_nivel_id, [f]);
  }
  return porPaso;
}

/** La condición en el tiempo, con la misma regla que los datos del paso; antes de lo primero registrado, «sin dato». */
function tramosDeCondicion(registradas: readonly CondicionRegistrada[], inicioDelPaso?: FechaCivil): TramoDeValor[] {
  const inicios = registradas.map((f) => f.vigente_desde).concat(inicioDelPaso ?? []);
  const [vigenteDesde] = inicios.sort();
  if (vigenteDesde === undefined) return [];
  return valoresEnElTiempo(
    { valor: null, vigenteDesde },
    registradas.map((f) => ({ valor: valorDeCondicion(f), vigenteDesde: f.vigente_desde })),
  );
}

/** Los tramos que rigen de verdad: ninguno pasa de la baja del paso, si la tiene. */
function tramosHastaLaBaja(registradas: readonly CondicionRegistrada[]): TramoDeValor[] {
  const baja = registradas[0]?.baja ?? null;
  const tramos = tramosDeCondicion(registradas);
  if (baja === null) return tramos;
  return tramos
    .filter((t) => t.vigenteDesde < baja)
    .map((t) => (t.vigenteHasta === null || t.vigenteHasta > baja ? { ...t, vigenteHasta: baja } : t));
}

/** La versión de un tramo, con el cambio que lo empezó; `null` si está «sin dato». */
function versionDelTramo(
  registradas: readonly CondicionRegistrada[],
  tramo: TramoDeValor,
): VersionDeCondicionLegal | null {
  const f = registradas.findLast((r) => r.vigente_desde === tramo.vigenteDesde);
  if (tramo.valor === null || !f?.condicion) return null;
  return {
    versionId: f.cambio_id,
    condicion: f.condicion,
    antecedente: f.antecedente,
    vigenteDesde: tramo.vigenteDesde,
    vigenteHasta: tramo.vigenteHasta,
    cambio: cambioDeFila(f),
  };
}

/** Las condiciones que rigen a un PaN en el tiempo, hasta su baja si la tiene; los días «sin dato» no están. */
export async function condicionesDelPaso(conexion: Conexion, pasoANivelId: string): Promise<VersionDeCondicionLegal[]> {
  const registradas = (await condicionesRegistradas(conexion, [pasoANivelId])).get(pasoANivelId) ?? [];
  return tramosHastaLaBaja(registradas).flatMap((t) => versionDelTramo(registradas, t) ?? []);
}

/**
 * La condición legal que rige en `fecha` de cada uno de esos PaN, que tienen que regir ese día; el que no está en el
 * mapa está «sin dato». Es la única forma de leerla: una tabla sola no tiene las correcciones (REQ-RED-033; T1-446).
 */
export async function condicionesALaFecha(
  conexion: Conexion,
  ids: readonly string[],
  fecha: FechaCivil,
): Promise<Map<string, VersionDeCondicionLegal>> {
  const rigen = new Map<string, VersionDeCondicionLegal>();
  for (const [pasoANivelId, registradas] of await condicionesRegistradas(conexion, ids)) {
    const tramo = tramosHastaLaBaja(registradas).find((t) => rigeEn(t, fecha));
    const version = tramo && versionDelTramo(registradas, tramo);
    if (version) rigen.set(pasoANivelId, version);
  }
  return rigen;
}

/** Las correcciones de la condición legal de un PaN, en el orden en que se registraron. */
async function correccionesDelPaso(
  conexion: Conexion,
  pasoANivelId: string,
): Promise<HistoriaLegalDelPaso["correcciones"]> {
  const { rows } = await sql<
    FilaDeCambio & {
      caso: CasoDeCorreccion;
      condicion_anterior: CondicionLegal | null;
      antecedente_anterior: string | null;
      condicion: CondicionLegal | null;
      antecedente: string | null;
      vigente_desde: FechaCivil;
      registrado_en: Date;
    }
  >`
    select v.caso, v.condicion_anterior, v.antecedente_anterior, v.condicion, v.antecedente,
           v.vigente_desde::text as vigente_desde, v.registrado_en, ${COLUMNAS_DE_CAMBIO}
      from red_ferroviaria.correcciones_de_condiciones_legales v
      join red_ferroviaria.cambios c on c.id = v.cambio_id
     where v.paso_a_nivel_id = ${pasoANivelId}::bigint
     order by v.id`.execute(conexion);
  return rows.map((f) => ({
    caso: f.caso,
    anterior: f.condicion_anterior && { condicion: f.condicion_anterior, antecedente: f.antecedente_anterior },
    nueva: f.condicion && { condicion: f.condicion, antecedente: f.antecedente },
    vigenteDesde: f.vigente_desde,
    registradaEn: f.registrado_en.toISOString(),
    cambio: cambioDeFila(f),
  }));
}

type FilaDeAccion = {
  id: string;
  paso_a_nivel_id: string;
  fecha: string;
  tipo: string;
  constancia: string;
  actor: string;
};

const aAccion = (f: FilaDeAccion): AccionLegalDePaso => ({
  accionId: f.id,
  pasoANivelId: f.paso_a_nivel_id,
  fecha: f.fecha,
  tipo: f.tipo,
  constancia: f.constancia,
  autor: f.actor,
});

async function leerAcciones(conexion: Conexion, ids: readonly string[]): Promise<AccionLegalDePaso[]> {
  if (ids.length === 0) return [];
  const { rows } = await sql<FilaDeAccion>`
    select id::text as id, paso_a_nivel_id::text as paso_a_nivel_id, fecha::text as fecha, tipo, constancia, actor
      from red_ferroviaria.acciones_legales_de_pasos
     where paso_a_nivel_id = any(${ids}::bigint[])
     order by fecha, id`.execute(conexion);
  return rows.map(aAccion);
}

type Trx = Transaction<TablasDeRedFerroviaria>;
type Respaldo = Pick<DatosDelCambio, "acto" | "actoFecha" | "fundamento">;

/** Qué quedó registrado: lo que decía, lo que dice (`null` es «sin dato») y los días en que vale. */
export type CondicionLegalAplicada = Omit<DatosCondicionLegalDePasoCorregida, "motivo"> & { versionId: string };

/**
 * Registra una condición legal con el candado del PaN, la audita y publica su evento; `null` si ese día ya decía eso. Un
 * cambio posterior a todo lo registrado es otra versión, como siempre (0011). Lo mal cargado, y un cambio anterior a algo
 * ya registrado, se agrega como corrección (0024), con una fila más por cada inicio que dejó un cambio deshecho
 * (`iniciosQueReemplaza`).
 */
export async function aplicarCondicionLegal(
  trx: Trx,
  pasoANivelId: string,
  pedida: CondicionPedida,
  respaldo: Respaldo,
  { actor }: ContextoDeEscritura,
  hoy: FechaCivil,
): Promise<CondicionLegalAplicada | null> {
  const { linea, ramal } = await pasoParaCambiar(trx, pasoANivelId, { vivo: true });
  const registradas = (await condicionesRegistradas(trx, [pasoANivelId])).get(pasoANivelId) ?? [];
  const tramos = tramosDeCondicion(registradas, await inicioDelPaso(trx, pasoANivelId));
  const decidida = decidirCondicionLegal(pedida, tramos);
  if (!decidida) return null;
  const { tramo, vigenteDesde } = decidida;
  const { caso, condicion } = pedida;
  const decia = versionDelTramo(registradas, tramo);
  const registrarCambio = async (desde: FechaCivil) => {
    const cambio = validarCambio({ ...respaldo, vigenteDesde: desde }, { autor: actor, hoy });
    return { cambio, cambioId: await insertarCambio(trx, recursoDePaso(pasoANivelId), "condicion-legal", cambio) };
  };

  const { cambio, cambioId } = await registrarCambio(vigenteDesde);
  if (caso === "cambio" && condicion && registradas.every((f) => f.vigente_desde < vigenteDesde)) {
    await sql`
      update red_ferroviaria.condiciones_legales_de_pasos set vigente_hasta = ${vigenteDesde}::date
       where paso_a_nivel_id = ${pasoANivelId}::bigint and vigente_hasta is null`.execute(trx);
    await sql`
      insert into red_ferroviaria.condiciones_legales_de_pasos (paso_a_nivel_id, condicion, antecedente, cambio_id,
             vigente_desde)
      values (${pasoANivelId}::bigint, ${condicion.condicion}, ${condicion.antecedente}, ${cambioId}::bigint,
              ${vigenteDesde}::date)`.execute(trx);
  } else {
    const corregir = (desde: FechaCivil, id: string) =>
      sql`
      insert into red_ferroviaria.correcciones_de_condiciones_legales (paso_a_nivel_id, caso, condicion_anterior,
             antecedente_anterior, condicion, antecedente, vigente_desde, cambio_id)
      values (${pasoANivelId}::bigint, ${caso}, ${decia?.condicion ?? null}, ${decia?.antecedente ?? null},
              ${condicion?.condicion ?? null}, ${condicion?.antecedente ?? null}, ${desde}::date,
              ${id}::bigint)`.execute(trx);
    await corregir(vigenteDesde, cambioId);
    for (const desde of iniciosQueReemplaza(vigenteDesde, tramos).slice(1)) {
      await corregir(desde, (await registrarCambio(desde)).cambioId);
    }
  }

  const { vigenteHasta } = tramo;
  const nueva: VersionDeCondicionLegal | null = condicion && {
    ...condicion,
    versionId: cambioId,
    vigenteDesde,
    vigenteHasta,
    cambio,
  };
  // Con «cambio» lo anterior era cierto y rige hasta ese día; lo mal cargado se informa con los días en que se leía.
  const anterior = decia && caso === "cambio" ? { ...decia, vigenteHasta: vigenteDesde } : decia;
  const datos = { pasoANivelId, linea, ramal, anterior, nueva, vigenteDesde, vigenteHasta };
  const recurso = `red-ferroviaria.${recursoDePaso(pasoANivelId)}`;
  if (nueva && caso === "cambio") {
    const accion = "cambiar-condicion-legal-de-paso-a-nivel";
    await auditar<TablasDeRedFerroviaria>(trx, { actor, accion, recurso, antes: anterior, despues: nueva });
    const cambiada: DatosCondicionLegalDePasoCambiada = { pasoANivelId, linea, ramal, anterior, nueva };
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.condicionLegalDePasoCambiada, datos: cambiada });
  } else {
    const corregida: DatosCondicionLegalDePasoCorregida = { ...datos, motivo: cambio.fundamento ?? "" };
    const accion = "corregir-condicion-legal-de-paso-a-nivel";
    await auditar<TablasDeRedFerroviaria>(trx, { actor, accion, recurso, antes: anterior, despues: corregida });
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.condicionLegalDePasoCorregida, datos: corregida });
  }
  return { ...datos, versionId: cambioId };
}

/**
 * Registra la condición legal de un cruce desde `vigenteDesde` (o la fecha del acto): autorizado con su antecedente o
 * no autorizado (REQ-RED-014). Con el patrón de vigencia (REQ-RED-033): la de antes rige hasta ese día y queda su
 * historia. Rechaza un PaN que no existe (404), una condición inválida (`paso-a-nivel-invalido`, 422), un cambio sin acto
 * ni fundamento, que no cambia nada, desde el mismo día en que empieza una condición, de antes de que rija el paso o de
 * un PaN dado de baja (`cambio-invalido`, 422).
 */
export async function cambiarCondicionLegalDePasoANivel<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDelCambio & { pasoANivelId: string; condicion: CondicionLegal; antecedente?: string | null },
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<VersionDeCondicionLegal> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const pasoANivelId = idDePaso(entrada);
  const condicion = validarCondicionLegal(entrada);
  const { vigenteDesde: fecha } = validarCambio(entrada, { autor: contexto.actor, hoy });
  const pedida: CondicionPedida = { caso: "cambio", fecha, condicion };
  return enTransaccion(db as unknown as Kysely<TablasDeRedFerroviaria>, async (trx) => {
    const aplicada = await aplicarCondicionLegal(trx as Trx, pasoANivelId, pedida, entrada, contexto, hoy);
    if (!aplicada?.nueva) {
      throw cambioInvalido([{ campo: "condicion", mensaje: "El cambio no cambia nada de la condición vigente" }]);
    }
    return aplicada.nueva;
  });
}

/**
 * Registra una acción legal iniciada por un cruce, con fecha, tipo y constancia (REQ-RED-014; anexo IV 5.3.3): desde
 * esa fecha el paso deja de estar expuesto. Rechaza un PaN que no existe (404), una acción inválida o futura
 * (`paso-a-nivel-invalido`, 422) y una acción de un PaN dado de baja con fecha de la baja o posterior
 * (`cambio-invalido`, 422).
 */
export async function registrarAccionLegalDePaso<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: { pasoANivelId: string; fecha: FechaCivil; tipo: string; constancia: string },
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<AccionLegalDePaso> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const pasoANivelId = idDePaso(entrada);
  const accion = validarAccionLegal(entrada, hoy);
  return enTransaccion(db as unknown as Kysely<TablasDeRedFerroviaria>, async (trx) => {
    const paso = await pasoParaCambiar(trx, pasoANivelId, { vivo: false });
    if (paso.vigenteHasta !== null && accion.fecha >= paso.vigenteHasta) {
      throw cambioInvalido([
        { campo: "fecha", mensaje: `El paso a nivel ${pasoANivelId} tiene su baja desde ${paso.vigenteHasta}` },
      ]);
    }
    const { rows } = await sql<FilaDeAccion>`
      insert into red_ferroviaria.acciones_legales_de_pasos (paso_a_nivel_id, fecha, tipo, constancia, actor)
      values (${pasoANivelId}::bigint, ${accion.fecha}::date, ${accion.tipo}, ${accion.constancia}, ${contexto.actor})
      returning id::text as id, paso_a_nivel_id::text as paso_a_nivel_id, fecha::text as fecha, tipo, constancia,
                actor`.execute(trx);
    const registrada = aAccion(rows[0] as FilaDeAccion);
    await auditarSinTextos(trx, {
      de: "accionLegal",
      linea: paso.linea,
      actor: contexto.actor,
      accion: "registrar-accion-legal-de-paso-a-nivel",
      recurso: `red-ferroviaria.${recursoDePaso(pasoANivelId)}`,
      despues: registrada,
    });
    // Ley 25.326: qué acción es y contra quién queda en el módulo; el evento lleva su id y su fecha (anexo IV 5.3.3).
    const { tipo: _tipo, constancia: _constancia, ...sinTextos } = registrada;
    const datos: DatosAccionLegalDePasoRegistrada = { ...sinTextos, linea: paso.linea, ramal: paso.ramal };
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.accionLegalDePasoRegistrada, datos });
    return registrada;
  });
}

/**
 * Los PaN que rigen en `fecha` (de una línea o toda la red) con su condición legal de ese día o «sin dato» si no tiene
 * (REQ-RED-014), por línea, ramal y km. Rechaza una fecha inválida (`ubicacion-invalida`, 400).
 */
export async function condicionesLegalesALaFecha(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; linea?: string },
): Promise<PasoANivelConCondicionLegal[]> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const pasos = await pasosANivelALaFecha(conexion, { fecha: consulta.fecha, linea: consulta.linea });
  const condiciones = await condicionesALaFecha(
    conexion,
    pasos.map((p) => p.pasoANivelId),
    consulta.fecha,
  );
  return pasos.map((p) => ({
    ...resumir(p),
    condicionLegal: condiciones.get(p.pasoANivelId) ?? { sinDato: true, texto: "" },
  }));
}

/**
 * El listado de exposición del anexo IV 5.3.3 (REQ-RED-014): los pasos vehiculares que rigen en `fecha`, no autorizados
 * ese día y sin ninguna acción legal iniciada hasta ese día, cada uno con 10.000 UP. Rechaza una fecha inválida
 * (`ubicacion-invalida`, 400).
 */
export async function pasosNoAutorizadosExpuestos(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; linea?: string },
): Promise<PasoNoAutorizadoExpuesto[]> {
  const conCondicion = await condicionesLegalesALaFecha(conexion, consulta);
  const candidatos = conCondicion.filter(
    (p): p is PasoANivelConCondicionLegal & { condicionLegal: VersionDeCondicionLegal } =>
      p.tipo === "vehicular" && "condicion" in p.condicionLegal && p.condicionLegal.condicion === "no-autorizado",
  );
  const acciones = await leerAcciones(
    conexion,
    candidatos.map((p) => p.pasoANivelId),
  );
  const accionesDe = new Map<string, AccionLegalDePaso[]>();
  for (const a of acciones) accionesDe.set(a.pasoANivelId, [...(accionesDe.get(a.pasoANivelId) ?? []), a]);
  return candidatos
    .filter((p) =>
      expuestoSinAccionLegal(
        {
          tipo: p.tipo,
          condicion: p.condicionLegal.condicion,
          acciones: accionesDe.get(p.pasoANivelId) ?? [],
        },
        consulta.fecha,
      ),
    )
    .map((p) => ({ ...p, multaUP: MULTA_PASO_NO_AUTORIZADO_UP, articulo: "Anexo IV 5.3.3" }));
}

/**
 * Toda la historia legal de un PaN (REQ-RED-014): su condición en el tiempo como vale hoy, las correcciones con lo que
 * decía antes cada una, sus acciones legales y su baja, si la tiene; la baja no borra nada. Rechaza un PaN que no existe (404).
 */
export async function historiaLegalDelPasoANivel(
  conexion: Conexion,
  consulta: { pasoANivelId: string },
): Promise<HistoriaLegalDelPaso> {
  const pasoANivelId = idDePaso(consulta);
  const fila = (
    await sql<{ vigente_hasta: string | null }>`
      select p.vigente_hasta::text as vigente_hasta from red_ferroviaria.pasos_a_nivel p
       where p.id = ${pasoANivelId}::bigint and ${noDadoDeBaja("paso-a-nivel", sql`p.id`)}`.execute(conexion)
  ).rows[0];
  if (!fila) throw noEncontrado("Paso a nivel", pasoANivelId);
  const baja = (
    await sql<FilaDeCambio>`
      select ${COLUMNAS_DE_CAMBIO}
        from red_ferroviaria.cambios c
       where c.recurso = ${recursoDePaso(pasoANivelId)} and c.tipo = 'baja'`.execute(conexion)
  ).rows[0];
  return {
    pasoANivelId,
    vigenteHasta: fila.vigente_hasta,
    condiciones: await condicionesDelPaso(conexion, pasoANivelId),
    correcciones: await correccionesDelPaso(conexion, pasoANivelId),
    acciones: await leerAcciones(conexion, [pasoANivelId]),
    baja: baja ? cambioDeFila(baja) : null,
  };
}
