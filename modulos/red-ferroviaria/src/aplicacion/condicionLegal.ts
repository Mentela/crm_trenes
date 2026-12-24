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
  expuestoSinAccionLegal,
  MULTA_PASO_NO_AUTORIZADO_UP,
  validarAccionLegal,
  validarCondicionLegal,
} from "../dominio/condicionLegal.ts";
import {
  type CambioConVigencia,
  cambioInvalido,
  type DatosDelCambio,
  esFechaCivil,
  type FechaCivil,
  fechaCivilEnArgentina,
  validarCambio,
} from "../dominio/vigencia.ts";
import { insertarCambio } from "./capas.ts";
import { pasosANivelALaFecha, pasosConSusDatos, SIN_FECHA } from "./pasosANivel.ts";
import { fechaInvalida } from "./puntos.ts";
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

type FilaDeCondicion = {
  paso_a_nivel_id: string;
  version_id: string;
  condicion: CondicionLegal;
  antecedente: string | null;
  vigente_desde: string;
  vigente_hasta: string | null;
  cambio_vigente_desde: string;
  acto: string | null;
  acto_fecha: string | null;
  fundamento: string | null;
  autor: string;
  retroactivo: boolean;
};

const COLUMNAS_DE_CONDICION = sql`
  v.paso_a_nivel_id::text as paso_a_nivel_id, v.id::text as version_id, v.condicion, v.antecedente,
  v.vigente_desde::text as vigente_desde, v.vigente_hasta::text as vigente_hasta,
  c.vigente_desde::text as cambio_vigente_desde, c.acto, c.acto_fecha::text as acto_fecha, c.fundamento, c.autor,
  c.retroactivo`;

/** El cambio de una fila con las columnas de `cambios` (alias `c`). */
export const cambioDeFila = (f: Omit<FilaDeCondicion, "condicion" | "antecedente">): CambioConVigencia => ({
  vigenteDesde: f.cambio_vigente_desde,
  acto: f.acto,
  actoFecha: f.acto_fecha,
  fundamento: f.fundamento,
  autor: f.autor,
  retroactivo: f.retroactivo,
});

const aCondicion = (f: FilaDeCondicion): VersionDeCondicionLegal => ({
  versionId: f.version_id,
  condicion: f.condicion,
  antecedente: f.antecedente,
  vigenteDesde: f.vigente_desde,
  vigenteHasta: f.vigente_hasta,
  cambio: cambioDeFila(f),
});

async function condicionesDelPaso(conexion: Conexion, pasoANivelId: string): Promise<VersionDeCondicionLegal[]> {
  const { rows } = await sql<FilaDeCondicion>`
    select ${COLUMNAS_DE_CONDICION}
      from red_ferroviaria.condiciones_legales_de_pasos v
      join red_ferroviaria.cambios c on c.id = v.cambio_id
     where v.paso_a_nivel_id = ${pasoANivelId}::bigint
     order by v.vigente_desde, v.id`.execute(conexion);
  return rows.map(aCondicion);
}

/** La condición que rige en `fecha` de cada uno de esos PaN. */
async function condicionesALaFecha(
  conexion: Conexion,
  ids: readonly string[],
  fecha: FechaCivil,
): Promise<Map<string, VersionDeCondicionLegal>> {
  if (ids.length === 0) return new Map();
  const { rows } = await sql<FilaDeCondicion>`
    select ${COLUMNAS_DE_CONDICION}
      from red_ferroviaria.condiciones_legales_de_pasos v
      join red_ferroviaria.cambios c on c.id = v.cambio_id
     where v.paso_a_nivel_id = any(${ids}::bigint[])
       and daterange(v.vigente_desde, v.vigente_hasta) @> ${fecha}::date`.execute(conexion);
  return new Map(rows.map((f) => [f.paso_a_nivel_id, aCondicion(f)]));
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

/**
 * Registra la condición legal de un cruce desde `vigenteDesde` (o la fecha del acto): autorizado con su antecedente o
 * no autorizado (REQ-RED-014). Con el patrón de vigencia (REQ-RED-033): si había una condición vigente le pone la baja,
 * así queda su historia. Rechaza un PaN que no existe (404), una condición inválida (`paso-a-nivel-invalido`, 422), un
 * cambio sin acto ni fundamento, que no cambia nada, que rige desde el inicio de la vigente o antes o de un PaN dado de
 * baja (`cambio-invalido`, 422).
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
  const cambio = validarCambio(entrada, { autor: contexto.actor, hoy });
  return enTransaccion(db as unknown as Kysely<TablasDeRedFerroviaria>, async (trx) => {
    const paso = await pasoParaCambiar(trx, pasoANivelId, { vivo: true });
    const vigente = (await condicionesDelPaso(trx, pasoANivelId)).find((v) => v.vigenteHasta === null);
    rechazarSiNoEsPosterior(cambio, vigente);
    if (vigente && vigente.condicion === condicion.condicion && vigente.antecedente === condicion.antecedente) {
      throw cambioInvalido([{ campo: "condicion", mensaje: "El cambio no cambia nada de la condición vigente" }]);
    }
    const cambioId = await insertarCambio(trx, recursoDePaso(pasoANivelId), "condicion-legal", cambio);
    if (vigente) {
      await sql`
        update red_ferroviaria.condiciones_legales_de_pasos set vigente_hasta = ${cambio.vigenteDesde}::date
         where id = ${vigente.versionId}::bigint`.execute(trx);
    }
    const { rows } = await sql<{ id: string }>`
      insert into red_ferroviaria.condiciones_legales_de_pasos (paso_a_nivel_id, condicion, antecedente, cambio_id,
             vigente_desde)
      values (${pasoANivelId}::bigint, ${condicion.condicion}, ${condicion.antecedente}, ${cambioId}::bigint,
              ${cambio.vigenteDesde}::date)
      returning id::text as id`.execute(trx);
    const nueva: VersionDeCondicionLegal = {
      ...condicion,
      versionId: (rows[0] as { id: string }).id,
      vigenteDesde: cambio.vigenteDesde,
      vigenteHasta: null,
      cambio,
    };
    const anterior = vigente ? { ...vigente, vigenteHasta: cambio.vigenteDesde } : null;
    await auditar<TablasDeRedFerroviaria>(trx, {
      actor: contexto.actor,
      accion: "cambiar-condicion-legal-de-paso-a-nivel",
      recurso: `red-ferroviaria.${recursoDePaso(pasoANivelId)}`,
      antes: anterior,
      despues: nueva,
    });
    const datos: DatosCondicionLegalDePasoCambiada = {
      pasoANivelId,
      linea: paso.linea,
      ramal: paso.ramal,
      anterior,
      nueva,
    };
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.condicionLegalDePasoCambiada, datos });
    return nueva;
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
    await auditar<TablasDeRedFerroviaria>(trx, {
      actor: contexto.actor,
      accion: "registrar-accion-legal-de-paso-a-nivel",
      recurso: `red-ferroviaria.${recursoDePaso(pasoANivelId)}`,
      despues: registrada,
    });
    const datos: DatosAccionLegalDePasoRegistrada = { ...registrada, linea: paso.linea, ramal: paso.ramal };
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
 * Toda la historia legal de un PaN (REQ-RED-014): las versiones de su condición, sus acciones legales y su baja, si la
 * tiene; la baja no borra nada. Rechaza un PaN que no existe (404).
 */
export async function historiaLegalDelPasoANivel(
  conexion: Conexion,
  consulta: { pasoANivelId: string },
): Promise<HistoriaLegalDelPaso> {
  const pasoANivelId = idDePaso(consulta);
  const fila = (
    await sql<{ vigente_hasta: string | null }>`
      select vigente_hasta::text as vigente_hasta from red_ferroviaria.pasos_a_nivel
       where id = ${pasoANivelId}::bigint`.execute(conexion)
  ).rows[0];
  if (!fila) throw noEncontrado("Paso a nivel", pasoANivelId);
  const baja = (
    await sql<Omit<FilaDeCondicion, "condicion" | "antecedente">>`
      select c.vigente_desde::text as cambio_vigente_desde, c.acto, c.acto_fecha::text as acto_fecha, c.fundamento,
             c.autor, c.retroactivo
        from red_ferroviaria.cambios c
       where c.recurso = ${recursoDePaso(pasoANivelId)} and c.tipo = 'baja'`.execute(conexion)
  ).rows[0];
  return {
    pasoANivelId,
    vigenteHasta: fila.vigente_hasta,
    condiciones: await condicionesDelPaso(conexion, pasoANivelId),
    acciones: await leerAcciones(conexion, [pasoANivelId]),
    baja: baja ? cambioDeFila(baja) : null,
  };
}
