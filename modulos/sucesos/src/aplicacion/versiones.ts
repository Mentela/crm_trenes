// Casos de uso de las versiones del PRE, su comunicación a la CNRT y su coordinación con cada operador, los cambios
// significativos y la situación del plan de una línea (REQ-SUC-019 y REQ-SUC-020; contrato 7.6.2.1 a 7.6.2.3; técnico
// 8.1.1 a 8.1.6). Toda escritura va en una transacción que también audita y publica el evento (outbox). Autorización
// por recurso (contrato 7.2.10.2): el alta toma la empresa del usuario y exige su alcance sobre la línea; la lectura y
// las escrituras sobre una versión la cargan y llaman `exigir` antes de tocarla; los listados filtran en SQL.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { dentroDeAlcance, exigir, SIN_RESTRICCION, tieneRol, type Usuario } from "@crm/identidad";
import { conflicto, noEncontrado, nuevoId } from "@crm/nucleo";
import { EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { responsableParaEventos } from "../dominio/investigacion.ts";
import {
  ANEXO_1,
  type Comunicacion,
  type Coordinacion,
  type DatosDeCambio,
  type DatosDeVersion,
  erroresDeCambioSignificativo,
  erroresDeComunicacion,
  erroresDeCoordinacion,
  erroresDeVersion,
  exigirSinErrores,
  MESES_ENTRE_REVISIONES,
  MESES_ENTRE_SIMULACROS,
  planVigente,
  relojAnual,
} from "../dominio/planDeRespuesta.ts";
import { auditado } from "../dominio/textosEnLaAuditoria.ts";
import {
  actorDe,
  ahoraDe,
  comoTexto,
  comoTextoOpcional,
  condicionDe,
  conservarDe,
  cursorPorFecha,
  type Db,
  type DependenciasDelPlan,
  deLaLinea,
  despuesDelCursor,
  exigirAlta,
  hoyDe,
  iso,
  leerCursorPorFecha,
  limiteDeListado,
  sinDuplicado,
  type Trx,
  versionCambiada,
} from "./comun.ts";
import { auditarCambio } from "./textosDeLaAuditoria.ts";

const TIPO = "Versión del PRE";
const recurso = (id: string) => `sucesos.version-del-pre/${id}`;

export type NuevaVersion = DatosDeVersion & { linea: string; cambiosAtendidos?: readonly string[] };

export type CoordinacionRegistrada = Coordinacion & { id: string; registradoPor: string; registradoEn: string };

export type VersionDelPre = DatosDeVersion & {
  id: string;
  empresaId: string;
  linea: string;
  numero: number;
  cambiosAtendidos: string[];
  comunicadaEl: string | null;
  constanciaCnrt: string | null;
  coordinaciones: CoordinacionRegistrada[];
  conservarHasta: string;
  version: number;
  registradoPor: string;
  registradoEn: string;
  actualizadoEn: string;
};

function consultaDeVersiones(db: Db | Trx) {
  return db
    .selectFrom("sucesos.versiones_del_pre as v")
    .select([
      "v.id",
      "v.empresa_id",
      "v.linea",
      "v.numero",
      "v.titulo",
      "v.referencia_documento",
      comoTexto("v", "revisada_el"),
      "v.motivo",
      "v.responsable",
      comoTexto("v", "vigente_desde"),
      "v.cambios_atendidos",
      comoTextoOpcional("v", "comunicada_el"),
      "v.constancia_cnrt",
      comoTexto("v", "conservar_hasta"),
      "v.version",
      "v.registrado_por",
      "v.registrado_en",
      "v.actualizado_en",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeVersiones>["executeTakeFirstOrThrow"]>>;

/** Las versiones con sus coordinaciones, en el orden de las filas. */
async function armar(db: Db | Trx, filas: readonly Fila[]): Promise<VersionDelPre[]> {
  if (filas.length === 0) return [];
  const coordinaciones = await db
    .selectFrom("sucesos.coordinaciones_del_pre as c")
    .select(["c.id", "c.version_id", "c.operador", comoTexto("c", "coordinada_el"), "c.constancia"])
    .select(["c.registrado_por", "c.registrado_en"])
    .where(
      "c.version_id",
      "in",
      filas.map((f) => f.id),
    )
    .orderBy("c.registrado_en")
    .orderBy("c.id")
    .execute();
  return filas.map((f) => ({
    id: f.id,
    empresaId: f.empresa_id,
    linea: f.linea,
    numero: f.numero,
    titulo: f.titulo,
    documento: f.referencia_documento,
    revisadaEl: f.revisada_el,
    motivo: f.motivo,
    responsable: f.responsable,
    vigenteDesde: f.vigente_desde,
    cambiosAtendidos: f.cambios_atendidos,
    comunicadaEl: f.comunicada_el,
    constanciaCnrt: f.constancia_cnrt,
    coordinaciones: coordinaciones
      .filter((c) => c.version_id === f.id)
      .map((c) => ({
        id: c.id,
        operador: c.operador,
        coordinadaEl: c.coordinada_el,
        constancia: c.constancia,
        registradoPor: c.registrado_por,
        registradoEn: iso(c.registrado_en),
      })),
    conservarHasta: f.conservar_hasta,
    version: f.version,
    registradoPor: f.registrado_por,
    registradoEn: iso(f.registrado_en),
    actualizadoEn: iso(f.actualizado_en),
  }));
}

async function unaVersion(db: Db | Trx, id: string): Promise<VersionDelPre> {
  const [version] = await armar(db, [await consultaDeVersiones(db).where("v.id", "=", id).executeTakeFirstOrThrow()]);
  return version as VersionDelPre;
}

/** Numerar por empresa y línea sin carreras entre dos altas (contrato 7.6.2.3: cada revisión es una versión). */
const bloquearLinea = (trx: Trx, empresa: string, linea: string) =>
  sql`select pg_advisory_xact_lock(hashtext(${`sucesos.pre:${empresa}:${linea}`}))`.execute(trx);

/** Alta de una versión del PRE: cada revisión, con su fecha, motivo y responsable (REQ-SUC-020). */
export async function registrarVersion(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  entrada: NuevaVersion,
): Promise<VersionDelPre> {
  const datos: DatosDeVersion = {
    titulo: entrada.titulo.trim(),
    documento: entrada.documento.trim(),
    revisadaEl: entrada.revisadaEl,
    motivo: entrada.motivo.trim(),
    responsable: entrada.responsable.trim(),
    vigenteDesde: entrada.vigenteDesde,
  };
  const cambiosAtendidos = [...new Set(entrada.cambiosAtendidos ?? [])];
  exigirSinErrores(erroresDeVersion(datos, hoyDe(deps)), "La versión del PRE");
  const empresa = exigirAlta(usuario, { linea: entrada.linea });

  return enTransaccion(deps.db, async (trx) => {
    await bloquearLinea(trx, empresa, entrada.linea);
    if (cambiosAtendidos.length) {
      const encontrados = await trx
        .selectFrom("sucesos.cambios_significativos_del_pre")
        .select("id")
        .where("id", "in", cambiosAtendidos)
        .where("empresa_id", "=", empresa)
        .where("linea", "=", entrada.linea)
        .execute();
      const faltan = cambiosAtendidos.filter((id) => !encontrados.some((c) => c.id === id));
      if (faltan.length) {
        exigirSinErrores(
          [{ campo: "cambiosAtendidos", mensaje: `Cambios que no son de esta línea: ${faltan.join(", ")}` }],
          "La versión del PRE",
        );
      }
    }
    const { numero } = await trx
      .selectFrom("sucesos.versiones_del_pre")
      .select(sql<number>`coalesce(max(numero), 0)::int + 1`.as("numero"))
      .where("empresa_id", "=", empresa)
      .where("linea", "=", entrada.linea)
      .executeTakeFirstOrThrow();
    const id = nuevoId("pre");
    await trx
      .insertInto("sucesos.versiones_del_pre")
      .values({
        id,
        empresa_id: empresa,
        linea: entrada.linea,
        numero,
        titulo: datos.titulo,
        referencia_documento: datos.documento,
        revisada_el: datos.revisadaEl,
        motivo: datos.motivo,
        responsable: datos.responsable,
        vigente_desde: datos.vigenteDesde,
        cambios_atendidos: cambiosAtendidos,
        conservar_hasta: conservarDe(deps),
        registrado_por: actorDe(usuario),
      })
      .execute();
    const version = await unaVersion(trx, id);
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      despues: auditado("versionDelPre", version),
    });
    // Ley 25.326: el motivo es texto libre y no sale; el responsable, solo si es un cargo del catálogo (T1-456).
    const responsable = responsableParaEventos(version.responsable);
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.versionDelPreRegistrada,
      datos: {
        versionId: id,
        empresaId: empresa,
        linea: version.linea,
        numero,
        revisadaEl: version.revisadaEl,
        vigenteDesde: version.vigenteDesde,
        ...(responsable === undefined ? {} : { responsable }),
        cambiosAtendidos,
      },
    });
    return version;
  });
}

/** Una versión por id, si el usuario la puede ver; si no existe o es de otro alcance, 404. */
export async function leerVersion(deps: DependenciasDelPlan, usuario: Usuario, id: string): Promise<VersionDelPre> {
  const fila = await consultaDeVersiones(deps.db).where("v.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", deLaLinea(TIPO, fila));
  const [version] = await armar(deps.db, [fila]);
  return version as VersionDelPre;
}

export type FiltroDeVersiones = { linea?: string; empresa?: string; despuesDe?: string; limite?: number };

/**
 * Versiones que el usuario puede ver, filtradas por su alcance en la consulta, de a páginas y por la fecha desde la que
 * rigen, de la más reciente a la más vieja (T1-155; la tabla no tiene una columna `fecha`).
 */
export async function listarVersiones(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  filtro: FiltroDeVersiones = {},
): Promise<{ versiones: VersionDelPre[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeVersiones(deps.db)
    .where(condicionDe(usuario, "leer", "v"))
    .orderBy("v.vigente_desde", "desc")
    .orderBy("v.id", "desc")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("v.linea", "=", filtro.linea);
  if (filtro.empresa) consulta = consulta.where("v.empresa_id", "=", filtro.empresa);
  if (filtro.despuesDe !== undefined) {
    consulta = consulta.where(despuesDelCursor("v", "vigente_desde", leerCursorPorFecha(filtro.despuesDe, "pre")));
  }
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  const ultima = pagina.at(-1);
  return {
    versiones: await armar(deps.db, pagina),
    siguiente: filas.length > limite && ultima ? cursorPorFecha(ultima.vigente_desde, ultima.id) : null,
  };
}

/** Carga la versión bloqueada para escribir y exige el alcance antes de tocarla. */
async function versionParaEscribir(trx: Trx, usuario: Usuario, id: string, bloqueo: "update" | "share") {
  const consulta = consultaDeVersiones(trx).where("v.id", "=", id);
  const fila = await (bloqueo === "update" ? consulta.forUpdate() : consulta.forShare()).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "escribir", deLaLinea(TIPO, fila));
  return fila;
}

/** Comunicación de una versión a la CNRT con su constancia (REQ-SUC-019; contrato 7.6.2.1). Una sola vez. */
export async function comunicarVersion(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  id: string,
  entrada: Comunicacion & { version: number },
): Promise<VersionDelPre> {
  return enTransaccion(deps.db, async (trx) => {
    const fila = await versionParaEscribir(trx, usuario, id, "update");
    if (entrada.version !== fila.version) throw versionCambiada();
    if (fila.comunicada_el !== null) throw conflicto("La versión ya se comunicó a la CNRT");
    const datos = { comunicadaEl: entrada.comunicadaEl, constancia: entrada.constancia.trim() };
    exigirSinErrores(
      erroresDeComunicacion(datos, { revisadaEl: fila.revisada_el }, hoyDe(deps)),
      "La comunicación a la CNRT",
    );
    const [antes] = (await armar(trx, [fila])) as [VersionDelPre];
    await trx
      .updateTable("sucesos.versiones_del_pre")
      .set({
        comunicada_el: datos.comunicadaEl,
        constancia_cnrt: datos.constancia,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const version = await unaVersion(trx, id);
    await auditarCambio(trx, {
      actor: actorDe(usuario),
      accion: "comunicar",
      recurso: recurso(id),
      de: "versionDelPre",
      origen: { tabla: "versiones_del_pre", id },
      dueno: { empresaId: version.empresaId, linea: version.linea },
      antes,
      despues: version,
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.versionDelPreComunicada,
      datos: {
        versionId: id,
        empresaId: version.empresaId,
        linea: version.linea,
        numero: version.numero,
        comunicadaEl: datos.comunicadaEl,
        vigenteDesde: version.vigenteDesde,
      },
    });
    return version;
  });
}

/** Coordinación de una versión con un operador, con su constancia (REQ-SUC-019; contrato 7.6.2.2). Una por operador. */
export async function registrarCoordinacion(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  versionId: string,
  entrada: Coordinacion,
): Promise<VersionDelPre> {
  return enTransaccion(deps.db, async (trx) => {
    const fila = await versionParaEscribir(trx, usuario, versionId, "share");
    const datos: Coordinacion = {
      operador: entrada.operador.trim(),
      coordinadaEl: entrada.coordinadaEl,
      constancia: entrada.constancia.trim(),
    };
    exigirSinErrores(
      erroresDeCoordinacion(datos, { revisadaEl: fila.revisada_el }, hoyDe(deps)),
      "La coordinación del PRE",
    );
    const id = nuevoId("cop");
    await sinDuplicado(
      trx
        .insertInto("sucesos.coordinaciones_del_pre")
        .values({
          id,
          version_id: versionId,
          empresa_id: fila.empresa_id,
          linea: fila.linea,
          operador: datos.operador,
          coordinada_el: datos.coordinadaEl,
          constancia: datos.constancia,
          conservar_hasta: conservarDe(deps),
          registrado_por: actorDe(usuario),
        })
        .execute(),
      `La versión ya tiene la coordinación con ${datos.operador}`,
    );
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "coordinar",
      recurso: recurso(versionId),
      despues: auditado("coordinacionDelPre", { coordinacionId: id, ...datos }),
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.coordinacionDelPreRegistrada,
      datos: {
        versionId,
        coordinacionId: id,
        empresaId: fila.empresa_id,
        linea: fila.linea,
        operador: datos.operador,
        coordinadaEl: datos.coordinadaEl,
      },
    });
    return unaVersion(trx, versionId);
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Cambios significativos (REQ-SUC-020)

export type CambioSignificativo = DatosDeCambio & {
  id: string;
  empresaId: string;
  linea: string;
  /** Sin ninguna versión que lo atienda: la revisión está pendiente (técnico 8.1.4). */
  pendiente: boolean;
  /** La versión que lo atendió, si hay. */
  atendidoPor: string | null;
  conservarHasta: string;
  registradoPor: string;
  registradoEn: string;
};

function consultaDeCambios(db: Db | Trx) {
  return db
    .selectFrom("sucesos.cambios_significativos_del_pre as c")
    .select([
      "c.id",
      "c.empresa_id",
      "c.linea",
      "c.tipo",
      "c.descripcion",
      comoTexto("c", "ocurrido_el"),
      comoTexto("c", "conservar_hasta"),
      "c.registrado_por",
      "c.registrado_en",
    ])
    .select(
      sql<string | null>`(select v.id from sucesos.versiones_del_pre v
        where v.empresa_id = c.empresa_id and v.linea = c.linea and c.id = any(v.cambios_atendidos)
        order by v.numero limit 1)`.as("atendido_por"),
    );
}

type FilaDeCambio = Awaited<ReturnType<ReturnType<typeof consultaDeCambios>["executeTakeFirstOrThrow"]>>;

const cambioDe = (f: FilaDeCambio): CambioSignificativo => ({
  id: f.id,
  empresaId: f.empresa_id,
  linea: f.linea,
  tipo: f.tipo,
  descripcion: f.descripcion,
  ocurridoEl: f.ocurrido_el,
  pendiente: f.atendido_por === null,
  atendidoPor: f.atendido_por,
  conservarHasta: f.conservar_hasta,
  registradoPor: f.registrado_por,
  registradoEn: iso(f.registrado_en),
});

/** Registro de un cambio significativo: abre una revisión pendiente del PRE de la línea (técnico 8.1.4). */
export async function registrarCambioSignificativo(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  entrada: DatosDeCambio & { linea: string },
): Promise<CambioSignificativo> {
  const datos: DatosDeCambio = {
    tipo: entrada.tipo,
    descripcion: entrada.descripcion.trim(),
    ocurridoEl: entrada.ocurridoEl,
  };
  exigirSinErrores(erroresDeCambioSignificativo(datos, hoyDe(deps)), "El cambio significativo");
  const empresa = exigirAlta(usuario, { linea: entrada.linea });
  return enTransaccion(deps.db, async (trx) => {
    const id = nuevoId("cpr");
    await trx
      .insertInto("sucesos.cambios_significativos_del_pre")
      .values({
        id,
        empresa_id: empresa,
        linea: entrada.linea,
        tipo: datos.tipo,
        descripcion: datos.descripcion,
        ocurrido_el: datos.ocurridoEl,
        conservar_hasta: conservarDe(deps),
        registrado_por: actorDe(usuario),
      })
      .execute();
    const cambio = cambioDe(await consultaDeCambios(trx).where("c.id", "=", id).executeTakeFirstOrThrow());
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: `sucesos.cambio-significativo-del-pre/${id}`,
      despues: auditado("cambioSignificativoDelPre", cambio),
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.cambioSignificativoRegistrado,
      datos: { cambioId: id, empresaId: empresa, linea: entrada.linea, tipo: datos.tipo, ocurridoEl: datos.ocurridoEl },
    });
    return cambio;
  });
}

export type FiltroDeCambios = { linea?: string; pendientes?: boolean; despuesDe?: string; limite?: number };

export async function listarCambiosSignificativos(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  filtro: FiltroDeCambios = {},
): Promise<{ cambios: CambioSignificativo[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeCambios(deps.db)
    .where(condicionDe(usuario, "leer", "c"))
    .orderBy("c.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("c.linea", "=", filtro.linea);
  if (filtro.despuesDe) consulta = consulta.where("c.id", ">", filtro.despuesDe);
  if (filtro.pendientes) {
    consulta = consulta.where(
      sql<boolean>`not exists (select 1 from sucesos.versiones_del_pre v
        where v.empresa_id = c.empresa_id and v.linea = c.linea and c.id = any(v.cambios_atendidos))`,
    );
  }
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return { cambios: pagina.map(cambioDe), siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null };
}

// ---------------------------------------------------------------------------------------------------------------
// Situación del plan de una línea (REQ-SUC-019 a REQ-SUC-021)

type EstadoDelReloj = {
  base: string;
  vence: string;
  avisoDesde: string;
  estado: "en_curso" | "por_vencer" | "vencido";
};

export type SituacionDelPlan = {
  empresaId: string;
  /** Empresas cuyo plan en la línea puede consultar el usuario (incluida la de `empresaId`), ordenadas. */
  empresas: string[];
  linea: string;
  /** Fecha a la que se evalúa, `AAAA-MM-DD`. */
  fecha: string;
  vigente:
    | { origen: "propio"; version: VersionDelPre; documentos: null }
    | { origen: "anexo_1"; version: null; documentos: typeof ANEXO_1 };
  /** Reloj de 12 meses desde la última revisión (contrato 7.6.2.3). */
  revision: EstadoDelReloj & { ultimaVersion: number | null };
  revisionPendiente: boolean;
  cambiosPendientes: CambioSignificativo[];
  /** Reloj de 12 meses desde el último simulacro (contrato 7.6.2.4). */
  simulacro: EstadoDelReloj & { ultimo: string | null };
};

const relojPublico = (reloj: ReturnType<typeof relojAnual>): EstadoDelReloj => ({
  base: reloj.base,
  vence: reloj.vence.toISOString(),
  avisoDesde: reloj.avisoDesde.toISOString(),
  estado: reloj.estado,
});

/** Lo que hace falta para los relojes de una empresa y línea: última revisión y último simulacro. */
export async function ultimosRegistros(db: Db | Trx, empresa: string, linea: string) {
  const revision = await db
    .selectFrom("sucesos.versiones_del_pre as v")
    .select(["v.numero", comoTexto("v", "revisada_el")])
    .where("v.empresa_id", "=", empresa)
    .where("v.linea", "=", linea)
    .orderBy("v.revisada_el", "desc")
    .orderBy("v.numero", "desc")
    .limit(1)
    .executeTakeFirst();
  const simulacro = await db
    .selectFrom("sucesos.simulacros_del_pre as s")
    .select(["s.id", comoTexto("s", "fecha")])
    .where("s.empresa_id", "=", empresa)
    .where("s.linea", "=", linea)
    .orderBy("s.fecha", "desc")
    .orderBy("s.registrado_en", "desc")
    .limit(1)
    .executeTakeFirst();
  return { revision: revision ?? null, simulacro: simulacro ?? null };
}

const TIPO_DE_SITUACION = "Plan de respuesta";

/**
 * Las empresas cuyo plan en la línea puede consultar el usuario: las que tienen algún registro del plan dentro de su
 * alcance y la concesionaria, obligada a tener PRE aunque no haya cargado nada (contrato 7.6.2). Ordenadas.
 */
async function empresasConPlan(deps: DependenciasDelPlan, usuario: Usuario, linea: string): Promise<string[]> {
  const db = deps.db;
  const filas = await db
    .selectFrom("sucesos.versiones_del_pre as v")
    .select("v.empresa_id")
    .where("v.linea", "=", linea)
    .where(condicionDe(usuario, "leer", "v"))
    .union(
      db
        .selectFrom("sucesos.cambios_significativos_del_pre as c")
        .select("c.empresa_id")
        .where("c.linea", "=", linea)
        .where(condicionDe(usuario, "leer", "c")),
    )
    .union(
      db
        .selectFrom("sucesos.simulacros_del_pre as s")
        .select("s.empresa_id")
        .where("s.linea", "=", linea)
        .where(condicionDe(usuario, "leer", "s", { ramal: true })),
    )
    .union(
      db
        .selectFrom("sucesos.personal_del_pre as p")
        .select("p.empresa_id")
        .where("p.linea", "=", linea)
        .where(condicionDe(usuario, "leer", "p")),
    )
    .union(
      db
        .selectFrom("sucesos.capacitaciones_del_pre as k")
        .select("k.empresa_id")
        .where("k.linea", "=", linea)
        .where(condicionDe(usuario, "leer", "k")),
    )
    .execute();
  const empresas = new Set(filas.map((f) => f.empresa_id));
  const concesionaria = deps.concesion.empresa;
  if (concesionaria && dentroDeAlcance(usuario, { tipo: TIPO_DE_SITUACION, empresa: concesionaria, linea })) {
    empresas.add(concesionaria);
  }
  return [...empresas].sort();
}

/**
 * La empresa cuyo plan se muestra si no se pide una: la del usuario. La CNRT controla el PRE pero no tiene uno propio
 * (contrato 7.6.2), así que ve el de la concesionaria; si su alcance no la cubre, el de una empresa que sí cubre.
 */
function empresaPorOmision(deps: DependenciasDelPlan, usuario: Usuario, linea: string, conPlan: readonly string[]) {
  if (!tieneRol(usuario, "cnrt")) return usuario.empresa;
  const concesionaria = deps.concesion.empresa;
  if (concesionaria && dentroDeAlcance(usuario, { tipo: TIPO_DE_SITUACION, empresa: concesionaria, linea })) {
    return concesionaria;
  }
  const { empresas } = usuario.alcance;
  return conPlan[0] ?? (empresas === SIN_RESTRICCION ? undefined : empresas[0]) ?? usuario.empresa;
}

/**
 * Qué PRE rige hoy en una línea, con sus relojes de revisión y de simulacro y las revisiones pendientes. La empresa es
 * la pedida o, si no se pide, la de `empresaPorOmision`; igual pasa por `exigir`. Trae también las empresas cuyo plan
 * puede elegir el usuario en esa línea.
 */
export async function situacionDelPlan(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  consulta: { linea: string; empresa?: string },
): Promise<SituacionDelPlan> {
  const conPlan = await empresasConPlan(deps, usuario, consulta.linea);
  const empresa = consulta.empresa ?? empresaPorOmision(deps, usuario, consulta.linea, conPlan);
  exigir(usuario, "leer", { tipo: TIPO_DE_SITUACION, id: consulta.linea, empresa, linea: consulta.linea });
  const empresas = conPlan.includes(empresa) ? conPlan : [...conPlan, empresa].sort();
  const hoy = hoyDe(deps);
  const ahora = ahoraDe(deps);
  const filas = await consultaDeVersiones(deps.db)
    .where("v.empresa_id", "=", empresa)
    .where("v.linea", "=", consulta.linea)
    .orderBy("v.numero")
    .execute();
  const vigente = planVigente(
    filas.map((f) => ({ numero: f.numero, vigenteDesde: f.vigente_desde, comunicadaEl: f.comunicada_el, fila: f })),
    hoy,
  );
  const { revision, simulacro } = await ultimosRegistros(deps.db, empresa, consulta.linea);
  const opciones = {
    tomaDePosesion: deps.concesion.tomaDePosesion,
    ...(deps.avisoDiasAntes === undefined ? {} : { avisoDiasAntes: deps.avisoDiasAntes }),
  };
  const cambiosPendientes = (
    await consultaDeCambios(deps.db)
      .where("c.empresa_id", "=", empresa)
      .where("c.linea", "=", consulta.linea)
      .orderBy("c.ocurrido_el")
      .orderBy("c.id")
      .execute()
  )
    .map(cambioDe)
    .filter((c) => c.pendiente);
  return {
    empresaId: empresa,
    empresas,
    linea: consulta.linea,
    fecha: hoy,
    vigente:
      vigente.origen === "propio"
        ? {
            origen: "propio",
            version: (await armar(deps.db, [vigente.version.fila]))[0] as VersionDelPre,
            documentos: null,
          }
        : { origen: "anexo_1", version: null, documentos: ANEXO_1 },
    revision: {
      ...relojPublico(
        relojAnual({ ...opciones, ultima: revision?.revisada_el ?? null, meses: MESES_ENTRE_REVISIONES }, ahora),
      ),
      ultimaVersion: revision?.numero ?? null,
    },
    revisionPendiente: cambiosPendientes.length > 0,
    cambiosPendientes,
    simulacro: {
      ...relojPublico(
        relojAnual({ ...opciones, ultima: simulacro?.fecha ?? null, meses: MESES_ENTRE_SIMULACROS }, ahora),
      ),
      ultimo: simulacro?.id ?? null,
    },
  };
}
