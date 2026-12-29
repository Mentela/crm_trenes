// Situación de cada tramo (REQ-RED-005). El cambio, en una sola transacción: bloquea el tramo, lee la situación que
// rige, la valida con el dominio (causa, acto y su fecha; fundamento si es retroactivo; la habilitación de la obra para
// volver a operar), registra el cambio (REQ-RED-033), le pone la baja a la situación anterior, crea la nueva, audita y
// publica `red-ferroviaria.situacion-cambiada` con el tramo y las situaciones anterior y nueva. Las lecturas reciben
// el ejecutor del llamador y la fecha explícita: a una fecha pasada devuelven la situación que regía ese día.
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { ErrorDeDominio, noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { RawBuilder } from "kysely";
import { type Conexion, EVENTOS_DE_RED_FERROVIARIA, type SituacionDelTramo } from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import {
  type DatosDeCambioDeSituacion,
  type SituacionDeTramo,
  tramoSinVigencia,
  validarCambioDeSituacion,
} from "../dominio/situacion.ts";
import { cambioSinFundamento, MARCA_DE_RESERVADO } from "../dominio/textosEnLaAuditoria.ts";
import {
  type CambioConVigencia,
  esFechaCivil,
  type FechaCivil,
  fechaCivilEnArgentina,
  versionALaFecha,
} from "../dominio/vigencia.ts";
import { leerVersiones } from "./redALaFecha.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

const RE_ID = /^\d{1,18}$/;

/** Tipo con que queda el cambio en `red_ferroviaria.cambios`. */
const TIPO_DE_CAMBIO = "situacion";

type FilaDeSituacion = {
  id: string;
  tramo_id: string;
  linea: string;
  ramal: string;
  situacion: SituacionDeTramo;
  causa: string;
  habilitacion_obra: string | null;
  habilitacion_acto: string | null;
  habilitacion_fecha: string | null;
  vigente_desde: string;
  vigente_hasta: string | null;
  cambio_vigente_desde: string;
  cambio_acto: string | null;
  cambio_acto_fecha: string | null;
  cambio_fundamento: string | null;
  cambio_autor: string;
  cambio_retroactivo: boolean;
};

const aSituacion = (f: FilaDeSituacion): SituacionDelTramo => ({
  situacionId: f.id,
  tramoId: f.tramo_id,
  linea: f.linea,
  ramal: f.ramal,
  situacion: f.situacion,
  causa: f.causa,
  habilitacion:
    f.habilitacion_obra === null
      ? null
      : {
          obra: f.habilitacion_obra,
          acto: f.habilitacion_acto as string,
          fecha: f.habilitacion_fecha as string,
        },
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
});

/** Las situaciones que cumplen `donde` (alias `s`), con su cambio, por tramo y vigencia. Las de un tramo dado de baja, no. */
async function leer(conexion: Conexion, donde: RawBuilder<boolean>): Promise<SituacionDelTramo[]> {
  const { rows } = await sql<FilaDeSituacion>`
    select s.id::text as id, s.tramo_id::text as tramo_id, s.linea, s.ramal, s.situacion, s.causa,
           s.habilitacion_obra, s.habilitacion_acto, s.habilitacion_fecha::text as habilitacion_fecha,
           s.vigente_desde::text as vigente_desde, s.vigente_hasta::text as vigente_hasta,
           c.vigente_desde::text as cambio_vigente_desde, c.acto as cambio_acto,
           c.acto_fecha::text as cambio_acto_fecha, c.fundamento as cambio_fundamento, c.autor as cambio_autor,
           c.retroactivo as cambio_retroactivo
      from red_ferroviaria.situaciones s
      join red_ferroviaria.cambios c on c.id = s.cambio_id
     where ${donde}
       and not exists (select 1 from red_ferroviaria.tramos t where t.id = s.tramo_id and t.baja_cambio_id is not null)
     order by s.tramo_id, s.vigente_desde, s.id`.execute(conexion);
  return rows.map(aSituacion);
}

const fechaInvalida = () =>
  new ErrorDeDominio({
    codigo: "ubicacion-invalida",
    titulo: "Ubicación inválida",
    estado: 400,
    detalle: "fecha: la fecha va como AAAA-MM-DD",
    errores: [{ campo: "fecha", mensaje: "La fecha va como AAAA-MM-DD" }],
  });

/** La historia de la situación de un tramo, de la primera a la última (vacía si no tiene o no existe). */
export function situacionesDelTramo(conexion: Conexion, consulta: { tramoId: string }): Promise<SituacionDelTramo[]> {
  if (typeof consulta?.tramoId !== "string" || !RE_ID.test(consulta.tramoId)) return Promise.resolve([]);
  return leer(conexion, sql<boolean>`s.tramo_id = ${consulta.tramoId}::bigint`);
}

/**
 * Las situaciones que rigen en `fecha` (de los tramos indicados o de toda la red), una por tramo (REQ-RED-005: a una
 * fecha pasada, la que regía ese día).
 */
export function situacionesALaFecha(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; tramoIds?: readonly string[] },
): Promise<SituacionDelTramo[]> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const ids = (consulta.tramoIds ?? []).filter((id) => RE_ID.test(id));
  if (consulta.tramoIds !== undefined && ids.length === 0) return Promise.resolve([]);
  const deLosTramos =
    consulta.tramoIds === undefined ? sql`true` : sql`s.tramo_id in (${sql.join(ids.map((id) => sql`${id}::bigint`))})`;
  return leer(
    conexion,
    sql<boolean>`${deLosTramos} and daterange(s.vigente_desde, s.vigente_hasta) @> ${consulta.fecha}::date`,
  );
}

/**
 * Cambia la situación de un tramo (o registra la primera). Devuelve la situación nueva. Rechaza un tramo que no existe
 * (404), un cambio inválido (`cambio-invalido`, 422: sin causa, acto o su fecha; retroactivo sin fundamento; que no
 * cambia nada o rige antes que la vigente; un tramo no operativo que vuelve a operar sin la habilitación de la obra),
 * una fecha en que el tramo no rige (`tramo-sin-vigencia`, 422) y otro cambio del mismo tramo confirmado en paralelo
 * (`situacion-concurrente`, 409). «Hoy» (para decidir si es retroactivo) es la fecha de Argentina según `reloj`.
 */
export async function cambiarSituacion<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeCambioDeSituacion & { tramoId: string },
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<SituacionDelTramo> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const tramoId = String(entrada?.tramoId ?? "");
  if (!RE_ID.test(tramoId)) throw noEncontrado("Tramo", tramoId);
  return enTransaccion(db as unknown as Kysely<TablasDeRedFerroviaria>, async (trx) => {
    await bloquearTramo(trx, tramoId);
    const historia = await situacionesDelTramo(trx, { tramoId });
    const vigente = historia.find((s) => s.vigenteHasta === null) ?? null;
    const validado = validarCambioDeSituacion(vigente, entrada, { autor: contexto.actor, hoy });
    return guardarSituacion(trx, tramoId, validado, vigente, contexto);
  });
}

/**
 * La primera situación de un tramo cargado desde el listado de ramales del anexo I (REQ-RED-005): la que imprime el
 * listado, desde la vigencia de la importación, con el listado (página y fila) como fundamento. La usa la importación,
 * dentro de su transacción.
 */
export async function registrarSituacionDelListado(
  trx: Transaction<TablasDeRedFerroviaria>,
  entrada: {
    tramoId: string;
    situacion: SituacionDeTramo;
    vigenteDesde: FechaCivil;
    fundamento: string;
    hoy: FechaCivil;
  },
  contexto: ContextoDeEscritura,
): Promise<SituacionDelTramo> {
  const cambio: CambioConVigencia = {
    vigenteDesde: entrada.vigenteDesde,
    acto: null,
    actoFecha: null,
    fundamento: entrada.fundamento,
    autor: contexto.actor,
    retroactivo: entrada.vigenteDesde < entrada.hoy,
  };
  return guardarSituacion(
    trx,
    entrada.tramoId,
    { situacion: entrada.situacion, causa: "Listado de ramales del anexo I", habilitacion: null, cambio },
    null,
    contexto,
  );
}

/** Ley 25.326 (T1-422): la causa y el fundamento son textos libres; el evento lleva el id y no lo que dicen. */
const sinTextos = (s: SituacionDelTramo): SituacionDelTramo => ({
  ...s,
  causa: MARCA_DE_RESERVADO,
  cambio: cambioSinFundamento(s.cambio),
});

async function guardarSituacion(
  trx: Transaction<TablasDeRedFerroviaria>,
  tramoId: string,
  validado: ReturnType<typeof validarCambioDeSituacion>,
  vigente: SituacionDelTramo | null,
  contexto: ContextoDeEscritura,
): Promise<SituacionDelTramo> {
  const { situacion, causa, habilitacion, cambio } = validado;
  const versiones = await leerVersiones(trx, sql<boolean>`t.tramo_id = ${tramoId}::bigint`);
  if (versiones.length === 0) throw noEncontrado("Tramo", tramoId);
  await bloquearTramo(trx, tramoId);
  const version = versionALaFecha(versiones, cambio.vigenteDesde);
  if (!version) {
    throw tramoSinVigencia(
      `El tramo ${tramoId} no rige el ${cambio.vigenteDesde}: no se le puede cambiar la situación`,
    );
  }

  const { id: cambioId } = await trx
    .insertInto("red_ferroviaria.cambios")
    .values({
      recurso: `tramo/${tramoId}`,
      tipo: TIPO_DE_CAMBIO,
      vigente_desde: cambio.vigenteDesde,
      acto: cambio.acto,
      acto_fecha: cambio.actoFecha,
      fundamento: cambio.fundamento,
      autor: cambio.autor,
      retroactivo: cambio.retroactivo,
    })
    .returning(sql<string>`id::text`.as("id"))
    .executeTakeFirstOrThrow();

  let id: string;
  try {
    if (vigente) {
      const baja = await sql`
        update red_ferroviaria.situaciones set vigente_hasta = ${cambio.vigenteDesde}::date
         where id = ${vigente.situacionId}::bigint and vigente_hasta is null`.execute(trx);
      if (Number(baja.numAffectedRows ?? 0) !== 1) throw situacionConcurrente(tramoId);
    }
    const { rows } = await sql<{ id: string }>`
      insert into red_ferroviaria.situaciones (tramo_id, linea, ramal, situacion, causa, habilitacion_obra,
             habilitacion_acto, habilitacion_fecha, cambio_id, vigente_desde)
      values (${tramoId}::bigint, ${version.linea}, ${version.ramal}, ${situacion}, ${causa},
              ${habilitacion?.obra ?? null}, ${habilitacion?.acto ?? null}, ${habilitacion?.fecha ?? null}::date,
              ${cambioId}::bigint, ${cambio.vigenteDesde}::date)
      returning id::text as id`.execute(trx);
    id = (rows[0] as { id: string }).id;
  } catch (error) {
    // Otro cambio del mismo tramo confirmó primero: lo detecta la exclusión de la base o la baja que ya estaba puesta.
    const codigo = (error as { code?: unknown }).code;
    if (codigo === "23P01" || codigo === "23001") throw situacionConcurrente(tramoId);
    throw error;
  }

  const nueva: SituacionDelTramo = {
    situacionId: id,
    tramoId,
    linea: version.linea,
    ramal: version.ramal,
    situacion,
    causa,
    habilitacion,
    vigenteDesde: cambio.vigenteDesde,
    vigenteHasta: null,
    cambio,
  };
  const anterior = vigente ? { ...vigente, vigenteHasta: cambio.vigenteDesde } : null;
  // REQ-RED-033: el cambio queda en la auditoría de la plataforma con la situación de antes y la de después.
  await auditar<TablasDeRedFerroviaria>(trx, {
    actor: contexto.actor,
    accion: "cambiar-situacion",
    recurso: `red-ferroviaria.tramo/${tramoId}`,
    antes: anterior,
    despues: nueva,
  });
  // REQ-RED-005: cada cambio publica un evento con el tramo y las situaciones anterior y nueva.
  await publicar(trx, {
    ...EVENTOS_DE_RED_FERROVIARIA.situacionCambiada,
    datos: {
      ...{ tramoId, linea: version.linea, ramal: version.ramal },
      ...{ anterior: anterior && sinTextos(anterior), nueva: sinTextos(nueva) },
    },
  });
  return nueva;
}

/** Bloquea la primera versión del tramo hasta el fin de la transacción: dos cambios de su situación se ordenan. */
async function bloquearTramo(trx: Transaction<TablasDeRedFerroviaria>, tramoId: string) {
  await sql`select id from red_ferroviaria.tramos where id = ${tramoId}::bigint for update`.execute(trx);
}

const situacionConcurrente = (tramoId: string) =>
  new ErrorDeDominio({
    codigo: "situacion-concurrente",
    titulo: "La situación del tramo cambió al mismo tiempo",
    estado: 409,
    detalle: `Otro cambio de situación del tramo ${tramoId} se registró al mismo tiempo: volvé a leerla`,
  });
