// El registro de designaciones de boletines (ADR 0012, punto 2): solo la concesionaria designa, y nunca lo propio.
//
// Primero la separación de funciones (403, exista o no lo que se pide), después el alcance (404) y por último que no sea
// propia (403).
import { auditar } from "@crm/auditoria";
import { condicionDeAlcance, enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { type Accion, exigir, type Usuario } from "@crm/identidad";
import { conflicto, noEncontrado, nuevoId, prohibido } from "@crm/nucleo";
import { fechaCivilAR } from "@crm/plazos";
import { type DatosDesignacion, EVENTOS_DE_BOLETINES } from "../contratos.ts";
import type { TablasDeBoletines } from "../db/esquema.ts";
import type { FuncionDesignada } from "../dominio/catalogos.ts";
import {
  type CambioDeVigencia,
  cambiarVigencia,
  estaVigente,
  exigirQueNoSeaPropia,
  exigirSinRevocar,
  type Vigencia,
  validarVigencia,
} from "../dominio/designaciones.ts";
import {
  actorDe,
  ahoraDe,
  alcanceDeLectura,
  type Db,
  type DependenciasDeBoletines,
  exigirConcesionaria,
  limiteDeListado,
  paginar,
  type Trx,
} from "./comun.ts";

const TIPO = "Designación";
const DETALLE = "Las designaciones de boletines las registra y las ve solo la concesionaria";

type DesignacionGuardada = Vigencia & {
  id: string;
  empresaId: string;
  linea: string;
  funcion: FuncionDesignada;
  usuarioId: string;
  revocadaEn: string | null;
  designadoPor: string;
  designadoEn: string;
  actualizadaPor: string;
  actualizadaEn: string;
  version: number;
};
/** `vigente` se calcula con el reloj al responder: no se guarda ni se audita. */
export type Designacion = DesignacionGuardada & { vigente: boolean };

const consulta = (db: Db | Trx) =>
  db
    .selectFrom("boletines.designaciones as d")
    .selectAll("d")
    .select([
      sql<string>`d.vigente_desde::text`.as("vigente_desde"),
      sql<string | null>`d.vigente_hasta::text`.as("vigente_hasta"),
    ]);
type Fila = Awaited<ReturnType<ReturnType<typeof consulta>["executeTakeFirstOrThrow"]>>;

const designacionDe = (f: Fila): DesignacionGuardada => ({
  id: f.id,
  empresaId: f.empresa_id,
  linea: f.linea,
  funcion: f.funcion,
  usuarioId: f.usuario_id,
  vigenteDesde: f.vigente_desde as string,
  vigenteHasta: f.vigente_hasta as string | null,
  revocadaEn: f.revocada_en?.toISOString() ?? null,
  designadoPor: f.designado_por,
  designadoEn: f.designado_en.toISOString(),
  actualizadaPor: f.actualizada_por,
  actualizadaEn: f.actualizada_en.toISOString(),
  version: f.version,
});

const hoyDe = (deps: DependenciasDeBoletines) => fechaCivilAR(ahoraDe(deps));
const respuesta = (deps: DependenciasDeBoletines, d: DesignacionGuardada): Designacion => ({
  ...d,
  vigente: estaVigente(d, hoyDe(deps)),
});

/** Es de la línea entera: el recurso no tiene ramal. */
const exigirSobre = (usuario: Usuario, accion: Accion, d: { id?: string; empresaId: string; linea: string }) =>
  exigir(usuario, accion, { tipo: TIPO, ...(d.id ? { id: d.id } : {}), empresa: d.empresaId, linea: d.linea });

/** Quién puede designar, antes de mirar el resto del cuerpo. */
export function exigirPermisoDeDesignar(deps: DependenciasDeBoletines, usuario: Usuario, cuerpo?: unknown): void {
  exigirConcesionaria(deps, usuario, DETALLE);
  const linea = (cuerpo as { linea?: unknown } | null | undefined)?.linea;
  if (typeof linea === "string") exigirSobre(usuario, "escribir", { empresaId: usuario.empresa, linea });
}

/** La base no deja que dos designaciones de una persona y función se superpongan, tampoco a la vez. */
async function conflictoSiSeSuperpone<T>(promesa: Promise<T>): Promise<T> {
  try {
    return await promesa;
  } catch (error) {
    if ((error as { code?: unknown }).code !== "23P01") throw error;
    throw Object.assign(conflicto("La persona ya tiene esa función en esa línea en alguno de esos días"), {
      codigo: "designacion-superpuesta",
    });
  }
}

/** El id de una persona es el mismo con otras mayúsculas, como en `esLaMismaPersona`. */
const esDe = (usuarioId: string) =>
  sql<boolean>`boletines.clave_de_persona(d.usuario_id) = boletines.clave_de_persona(${usuarioId})`;

/**
 * Ley 25.326, art. 4: la cadena no se corrige y sale entera en la exportación (técnico 9.2.6), así que no copia a la persona
 * designada. Está en la fila, que no cambia de persona, y el recurso lleva su id.
 */
const auditada = (d: DesignacionGuardada) => ({ ...d, usuarioId: "[reservado]" });

type Cambio = { accion: string; evento: { tipo: string; version: number }; antes?: DesignacionGuardada };

/** Relee, audita y publica lo que la transacción acaba de guardar. */
async function registrar(trx: Trx, usuario: Usuario, id: string, cambio: Cambio): Promise<DesignacionGuardada> {
  const { accion, evento, antes } = cambio;
  const despues = designacionDe(await consulta(trx).where("d.id", "=", id).executeTakeFirstOrThrow());
  await auditar<TablasDeBoletines>(trx, {
    actor: actorDe(usuario),
    accion,
    recurso: `boletines.designacion/${id}`,
    ...(antes ? { antes: auditada(antes) } : {}),
    despues: auditada(despues),
  });
  const datos: DatosDesignacion = {
    designacionId: id,
    empresaId: despues.empresaId,
    linea: despues.linea,
    funcion: despues.funcion,
    usuarioId: despues.usuarioId,
    vigenteDesde: despues.vigenteDesde,
    vigenteHasta: despues.vigenteHasta,
    revocadaEn: despues.revocadaEn,
    version: despues.version,
  };
  await publicar(trx, { ...evento, datos, reservados: ["usuarioId"] });
  return despues;
}

export type NuevaDesignacion = {
  usuarioId: string;
  linea: string;
  funcion: FuncionDesignada;
  vigenteDesde: string;
  vigenteHasta?: string | null;
};

export async function crearDesignacion(
  deps: DependenciasDeBoletines,
  usuario: Usuario,
  entrada: NuevaDesignacion,
): Promise<Designacion> {
  exigirPermisoDeDesignar(deps, usuario, entrada);
  exigirQueNoSeaPropia(usuario.id, entrada.usuarioId);
  const { linea, funcion, usuarioId, vigenteDesde, vigenteHasta = null } = entrada;
  validarVigencia({ vigenteDesde, vigenteHasta }, hoyDe(deps));
  const id = nuevoId("dsg");
  const creada = await enTransaccion(deps.db, async (trx) => {
    const ahora = ahoraDe(deps);
    const alta = trx.insertInto("boletines.designaciones").values({
      id,
      empresa_id: usuario.empresa,
      linea,
      funcion,
      usuario_id: usuarioId,
      vigente_desde: vigenteDesde,
      vigente_hasta: vigenteHasta,
      designado_por: actorDe(usuario),
      designado_en: ahora,
      actualizada_por: actorDe(usuario),
      actualizada_en: ahora,
    });
    await conflictoSiSeSuperpone(alta.execute());
    return registrar(trx, usuario, id, { accion: "crear", evento: EVENTOS_DE_BOLETINES.designacionCreada });
  });
  return respuesta(deps, creada);
}

type Valores = Partial<Vigencia> & { revocadaEn?: Date };

/** Carga la designación con la fila tomada, autoriza, comprueba la versión (409) y guarda lo que diga `cambiar`. */
async function modificar(
  deps: DependenciasDeBoletines,
  usuario: Usuario,
  { id, version }: { id: string; version: number },
  cambio: Omit<Cambio, "antes">,
  cambiar: (antes: DesignacionGuardada, ahora: Date) => Valores,
): Promise<Designacion> {
  exigirConcesionaria(deps, usuario, DETALLE);
  const despues = await enTransaccion(deps.db, async (trx) => {
    const fila = await consulta(trx).where("d.id", "=", id).forUpdate().executeTakeFirst();
    if (!fila) throw noEncontrado(TIPO, id);
    const antes = designacionDe(fila);
    exigirSobre(usuario, "escribir", antes);
    exigirQueNoSeaPropia(usuario.id, antes.usuarioId);
    if (version !== antes.version) {
      throw conflicto("Otra persona la cambió mientras la editabas: volvé a cargarla");
    }
    const ahora = ahoraDe(deps);
    const { vigenteDesde, vigenteHasta, revocadaEn } = cambiar(antes, ahora);
    const guardar = trx
      .updateTable("boletines.designaciones")
      .set({
        ...(vigenteDesde === undefined ? {} : { vigente_desde: vigenteDesde }),
        ...(vigenteHasta === undefined ? {} : { vigente_hasta: vigenteHasta }),
        ...(revocadaEn === undefined ? {} : { revocada_en: revocadaEn }),
        actualizada_por: actorDe(usuario),
        actualizada_en: ahora,
        version: antes.version + 1,
      })
      .where("id", "=", id);
    await conflictoSiSeSuperpone(guardar.execute());
    return registrar(trx, usuario, id, { ...cambio, antes });
  });
  return respuesta(deps, despues);
}

export const cambiarVigenciaDeDesignacion = (
  deps: DependenciasDeBoletines,
  usuario: Usuario,
  id: string,
  { version, ...cambio }: CambioDeVigencia & { version: number },
): Promise<Designacion> =>
  modificar(
    deps,
    usuario,
    { id, version },
    { accion: "cambiar-vigencia", evento: EVENTOS_DE_BOLETINES.vigenciaCambiada },
    (antes, ahora) => cambiarVigencia(antes, cambio, fechaCivilAR(ahora)),
  );

/** Desde que se revoca no vale más, tampoco ese mismo día. */
export const revocarDesignacion = (
  deps: DependenciasDeBoletines,
  usuario: Usuario,
  id: string,
  { version }: { version: number },
): Promise<Designacion> =>
  modificar(
    deps,
    usuario,
    { id, version },
    { accion: "revocar", evento: EVENTOS_DE_BOLETINES.designacionRevocada },
    (antes, ahora) => {
      exigirSinRevocar(antes);
      return { revocadaEn: ahora };
    },
  );

/**
 * ADR 0012: además de `exigir`, el acto pide la designación vigente en la línea a la fecha del acto (403). Toma la fila en
 * modo compartido: una revocación en curso y el acto se ordenan entre sí.
 */
export async function exigirDesignacionVigente(
  trx: Trx,
  usuario: Usuario,
  acto: { funcion: FuncionDesignada; linea: string; instante: Date },
): Promise<void> {
  const hoy = fechaCivilAR(acto.instante);
  const filas = await consulta(trx)
    .where("d.empresa_id", "=", usuario.empresa)
    .where("d.linea", "=", acto.linea)
    .where("d.funcion", "=", acto.funcion)
    .where(esDe(usuario.id))
    .forShare()
    .execute();
  if (!filas.some((f) => estaVigente(designacionDe(f), hoy))) {
    throw prohibido("Hace falta una designación vigente para esa función en la línea (la registra otra persona)");
  }
}

export async function leerDesignacion(
  deps: DependenciasDeBoletines,
  usuario: Usuario,
  id: string,
): Promise<Designacion> {
  exigirConcesionaria(deps, usuario, DETALLE);
  const fila = await consulta(deps.db).where("d.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  const designacion = designacionDe(fila);
  exigirSobre(usuario, "leer", designacion);
  return respuesta(deps, designacion);
}

export type FiltroDeDesignaciones = {
  linea?: string;
  funcion?: FuncionDesignada;
  usuarioId?: string;
  despuesDe?: string;
  limite?: number;
};

/** Las designaciones de las líneas del usuario, la última cargada primero; también las vencidas y las revocadas. */
export async function listarDesignaciones(
  deps: DependenciasDeBoletines,
  usuario: Usuario,
  filtro: FiltroDeDesignaciones = {},
): Promise<{ designaciones: Designacion[]; siguiente: string | null }> {
  exigirConcesionaria(deps, usuario, DETALLE);
  const limite = limiteDeListado(filtro.limite);
  const alcance = condicionDeAlcance(alcanceDeLectura(usuario), { empresa: "empresa_id", linea: "linea" });
  let filas = consulta(deps.db)
    .where(alcance.enAlias("d"))
    .orderBy("d.orden", "desc")
    .limit(limite + 1);
  if (filtro.linea) filas = filas.where("d.linea", "=", filtro.linea);
  if (filtro.funcion) filas = filas.where("d.funcion", "=", filtro.funcion);
  if (filtro.usuarioId) filas = filas.where(esDe(filtro.usuarioId));
  if (filtro.despuesDe) {
    const { despuesDe } = filtro;
    filas = filas.where("d.orden", "<", (eb) =>
      eb
        .selectFrom("boletines.designaciones as a")
        .select("a.orden")
        .where("a.id", "=", despuesDe)
        .where(alcance.enAlias("a")),
    );
  }
  const { pagina, siguiente } = paginar(await filas.execute(), limite);
  return { designaciones: pagina.map((f) => respuesta(deps, designacionDe(f))), siguiente };
}
