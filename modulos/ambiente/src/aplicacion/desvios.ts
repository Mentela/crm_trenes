// Casos de uso de los desvíos ambientales (REQ-AMB-013; contrato 19.6.3): una inspección «no conforme» abre uno, en la
// misma transacción que la registra; su estado sale de sus acciones correctivas (cerrado cuando tiene al menos una y
// todas están cerradas). Autorización por recurso (contrato 7.2.10.2): la lectura carga el desvío y llama `exigir`; el
// listado filtra el alcance en SQL. El desvío y sus acciones siguen a su inspección si se mueve de línea o de ramal.
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { noEncontrado, nuevoId, relojDelSistema } from "@crm/nucleo";
import { type DatosDesvio, EVENTOS_DE_AMBIENTE } from "../contratos.ts";
import type { TablasDeAmbiente } from "../db/esquema.ts";
import { type EstadoDeDesvio, estadoDelDesvio } from "../dominio/accionesCorrectivas.ts";
import { fechaArgentina } from "../dominio/lineaDeBase.ts";
import { accionesDelDesvio, type ResumenDeAccionCorrectiva, seguirAlDesvio } from "./accionesCorrectivas.ts";
import {
  actorDe,
  alcanceDeLectura,
  camposCambiados,
  condicionDeAlcance,
  type Db,
  type DependenciasDeLineaDeBase,
  fechaComoTexto,
  limiteDeListado,
  type Trx,
} from "./comun.ts";

const TIPO = "Desvío";
const recurso = (id: string) => `ambiente.desvio/${id}`;

export type ResumenDeDesvio = {
  id: string;
  empresaId: string;
  linea: string;
  ramal: string;
  inspeccionId: string;
  aspecto: string;
  /** Lo que la inspección encontró no conforme. */
  descripcion: string;
  /** `AAAA-MM-DD`: la fecha de la inspección. */
  detectadoEl: string;
  estado: EstadoDeDesvio;
  registradoEn: string;
  actualizadoEn: string;
  conservarHasta: string;
  version: number;
};

export type Desvio = ResumenDeDesvio & { acciones: ResumenDeAccionCorrectiva[] };

/** Cerrado: tiene al menos una acción y todas están cerradas. La misma regla que `estadoDelDesvio`, en SQL. */
const estadoEnSql = sql<EstadoDeDesvio>`case
  when exists (select 1 from ambiente.acciones_correctivas a where a.desvio_id = d.id)
   and not exists (select 1 from ambiente.acciones_correctivas a where a.desvio_id = d.id and a.estado <> 'cerrada')
  then 'cerrado' else 'abierto' end`;

function consultaDeDesvios(db: Db | Trx) {
  return db
    .selectFrom("ambiente.desvios_ambientales as d")
    .innerJoin("ambiente.inspecciones_ambientales as i", "i.id", "d.inspeccion_id")
    .select([
      "d.id",
      "d.empresa_id",
      "d.linea",
      "d.ramal",
      "d.inspeccion_id",
      "i.aspecto",
      "d.descripcion",
      fechaComoTexto("d", "detectado_el"),
      estadoEnSql.as("estado"),
      "d.registrado_en",
      "d.actualizado_en",
      fechaComoTexto("d", "conservar_hasta"),
      "d.version",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeDesvios>["executeTakeFirstOrThrow"]>>;

const iso = (instante: Date | string) => new Date(instante).toISOString();

const resumenDe = (fila: Fila): ResumenDeDesvio => ({
  id: fila.id,
  empresaId: fila.empresa_id,
  linea: fila.linea,
  ramal: fila.ramal,
  inspeccionId: fila.inspeccion_id,
  aspecto: fila.aspecto,
  descripcion: fila.descripcion,
  detectadoEl: fila.detectado_el,
  estado: fila.estado,
  registradoEn: iso(fila.registrado_en),
  actualizadoEn: iso(fila.actualizado_en),
  conservarHasta: fila.conservar_hasta,
  version: fila.version,
});

const publicado = (d: ResumenDeDesvio): DatosDesvio => ({
  desvioId: d.id,
  inspeccionId: d.inspeccionId,
  empresaId: d.empresaId,
  linea: d.linea,
  ramal: d.ramal,
  aspecto: d.aspecto,
  detectadoEl: d.detectadoEl,
  conservarHasta: d.conservarHasta,
});

/** Lo que queda en la auditoría: el registro sin lo que se calcula a la hora de leer. */
const auditable = ({ estado: _e, ...resto }: ResumenDeDesvio) => resto;

async function leerFila(db: Db | Trx, id: string): Promise<Fila | undefined> {
  return consultaDeDesvios(db).where("d.id", "=", id).executeTakeFirst();
}

/**
 * Contrato 19.6.3: abre el desvío de una inspección «no conforme», en la transacción que la registra; queda auditado y
 * publicado. Devuelve su id.
 */
export async function abrirDesvio(
  trx: Trx,
  usuario: Usuario,
  inspeccion: {
    id: string;
    empresaId: string;
    linea: string;
    ramal: string;
    observaciones: string;
    realizadaEl: string;
    conservarHasta: string;
  },
): Promise<string> {
  const id = nuevoId("dsv");
  await trx
    .insertInto("ambiente.desvios_ambientales")
    .values({
      id,
      empresa_id: inspeccion.empresaId,
      linea: inspeccion.linea,
      ramal: inspeccion.ramal,
      inspeccion_id: inspeccion.id,
      descripcion: inspeccion.observaciones,
      detectado_el: inspeccion.realizadaEl,
      conservar_hasta: inspeccion.conservarHasta,
    })
    .execute();
  const desvio = resumenDe((await leerFila(trx, id)) as Fila);
  await auditar<TablasDeAmbiente>(trx, {
    actor: actorDe(usuario),
    accion: "crear",
    recurso: recurso(id),
    despues: auditable(desvio),
  });
  await publicar(trx, { ...EVENTOS_DE_AMBIENTE.desvioAbierto, datos: publicado(desvio) });
  return id;
}

/**
 * El desvío y sus acciones siguen a la inspección cuando cambia de línea o de ramal, en la transacción de su edición
 * (que ya exigió el alcance sobre la ubicación nueva).
 */
export async function seguirALaInspeccion(
  trx: Trx,
  usuario: Usuario,
  inspeccionId: string,
  ubicacion: { linea: string; ramal: string },
  hoy: string,
): Promise<void> {
  const existe = await trx
    .selectFrom("ambiente.desvios_ambientales")
    .select("id")
    .where("inspeccion_id", "=", inspeccionId)
    .forUpdate()
    .executeTakeFirst();
  if (!existe) return;
  const fila = (await leerFila(trx, existe.id)) as Fila;
  const cambiados = camposCambiados({ linea: fila.linea, ramal: fila.ramal }, ubicacion);
  if (cambiados.length === 0) return;
  exigir(usuario, "escribir", { tipo: TIPO, id: fila.id, empresa: fila.empresa_id, ...ubicacion });
  await trx
    .updateTable("ambiente.desvios_ambientales")
    .set({
      linea: ubicacion.linea,
      ramal: ubicacion.ramal,
      version: sql<number>`version + 1`,
      actualizado_en: sql<Date>`now()`,
    })
    .where("id", "=", existe.id)
    .execute();
  const desvio = resumenDe((await leerFila(trx, existe.id)) as Fila);
  await auditar<TablasDeAmbiente>(trx, {
    actor: actorDe(usuario),
    accion: "modificar",
    recurso: recurso(existe.id),
    antes: auditable(resumenDe(fila)),
    despues: auditable(desvio),
  });
  await publicar(trx, {
    ...EVENTOS_DE_AMBIENTE.desvioActualizado,
    datos: { ...publicado(desvio), cambios: cambiados, version: desvio.version },
  });
  await seguirAlDesvio(trx, usuario, existe.id, ubicacion, hoy);
}

/** Un desvío con sus acciones correctivas, si el usuario lo puede ver; si no existe o es de otro alcance, 404. */
export async function leerDesvio(deps: DependenciasDeLineaDeBase, usuario: Usuario, id: string): Promise<Desvio> {
  const fila = await leerFila(deps.db, id);
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", { tipo: TIPO, id, empresa: fila.empresa_id, linea: fila.linea, ramal: fila.ramal });
  const acciones = await accionesDelDesvio(deps.db, id, fechaArgentina((deps.reloj ?? relojDelSistema).ahora()));
  return { ...resumenDe(fila), estado: estadoDelDesvio(acciones), acciones };
}

export type FiltroDeDesvios = {
  linea?: string;
  ramal?: string;
  estado?: EstadoDeDesvio;
  despuesDe?: string;
  limite?: number;
};

/** Desvíos que el usuario puede ver, filtrados por su alcance en la consulta, por id y de a páginas. */
export async function listarDesvios(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDeDesvios = {},
): Promise<{ desvios: ResumenDeDesvio[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeDesvios(deps.db)
    .where(condicionDeAlcance(alcance, "d"))
    .orderBy("d.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("d.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("d.ramal", "=", filtro.ramal);
  if (filtro.estado) consulta = consulta.where(estadoEnSql, "=", filtro.estado);
  if (filtro.despuesDe) consulta = consulta.where("d.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    desvios: pagina.map(resumenDe),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}
