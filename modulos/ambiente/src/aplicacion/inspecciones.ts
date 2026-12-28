// Casos de uso de las inspecciones y el monitoreo ambiental y social (REQ-AMB-009; contrato 19.3.1 y 19.3.2; técnico
// 17.1.2, 19.2.4 y 25.4.1.4.1.1). Cada inspección registra fecha, responsable, ubicación (ramal y km, en la traza, una
// obra o un obrador), ámbito, un aspecto del catálogo versionado vigente a su fecha, resultado y evidencias con huella,
// y se puede vincular al legajo ambiental del contratista (REQ-AMB-014) para filtrar por él. Un «no conforme» abre un
// desvío en la misma transacción (REQ-AMB-013). La de una obra queda como evento para su libro de obra (módulo OBR).
//
// Autorización por recurso (contrato 7.2.10.2): el alta toma la empresa del usuario y exige su alcance sobre la línea y
// el ramal; la lectura y la edición cargan la inspección y llaman `exigir`, también sobre la ubicación nueva si se
// mueve; el listado filtra el alcance en SQL.
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { dentroDeAlcance, exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { noEncontrado, nuevoId, type Reloj, relojDelSistema } from "@crm/nucleo";
import { type DatosInspeccion, EVENTOS_DE_AMBIENTE } from "../contratos.ts";
import type { ErrorDeCampo } from "../dominio/captura.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import { exigirSinFaltas, type TipoDeTercero } from "../dominio/documentos.ts";
import {
  type AmbitoDeInspeccion,
  abreDesvio,
  type DatosDeInspeccion,
  erroresDeInspeccion,
  erroresEditables,
  type ResultadoDeInspeccion,
  type SitioDeInspeccion,
} from "../dominio/inspecciones.ts";
import { fechaArgentina } from "../dominio/lineaDeBase.ts";
import { fechaValida } from "../dominio/remediacion.ts";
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
  ubicarEnRed,
  versionCambiada,
} from "./comun.ts";
import { abrirDesvio, seguirALaInspeccion } from "./desvios.ts";
import {
  columnasDeEvidencia,
  conHuella,
  type Evidencia,
  type EvidenciaNueva,
  evidenciaDe,
  subirEvidencias,
} from "./evidencias.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

const TIPO = "Inspección";
const recurso = (id: string) => `ambiente.inspeccion/${id}`;

export type NuevaInspeccion = Omit<DatosDeInspeccion, "sitioNombre" | "observaciones" | "legajoId"> & {
  sitioNombre?: string | null | undefined;
  observaciones?: string | null | undefined;
  legajoId?: string | null | undefined;
  evidencias: readonly EvidenciaNueva[];
};

/** Lo que se puede cambiar de una inspección: no lo constatado (fecha, aspecto, resultado, observaciones). */
export type CambiosDeInspeccion = {
  version: number;
  responsable?: string;
  linea?: string;
  ramal?: string;
  km?: number;
  sitio?: SitioDeInspeccion;
  sitioNombre?: string | null;
  ambito?: AmbitoDeInspeccion;
  legajoId?: string | null;
};

export type Contratista = { razonSocial: string; cuit: string; tipo: TipoDeTercero };

export type ResumenDeInspeccion = DatosDeInspeccion & {
  id: string;
  empresaId: string;
  catalogoVersion: number;
  aspectoNombre: string;
  /** El tercero del legajo vinculado, si lo hay. */
  contratista: Contratista | null;
  /** El desvío que abrió, si fue «no conforme». */
  desvioId: string | null;
  registradoPor: string;
  registradoEn: string;
  actualizadoEn: string;
  conservarHasta: string;
  version: number;
};

export type Inspeccion = ResumenDeInspeccion & { evidencias: Evidencia[] };

export type CatalogoDeAspectos = {
  catalogoVersion: number;
  vigenteDesde: string;
  aspectos: { codigo: string; nombre: string }[];
};

function consultaDeInspecciones(db: Db | Trx) {
  return db
    .selectFrom("ambiente.inspecciones_ambientales as i")
    .innerJoin("ambiente.aspectos_inspeccion as c", (join) =>
      join.onRef("c.catalogo_version", "=", "i.catalogo_version").onRef("c.codigo", "=", "i.aspecto"),
    )
    .leftJoin("ambiente.desvios_ambientales as d", "d.inspeccion_id", "i.id")
    .leftJoin("ambiente.legajos_ambientales as l", "l.id", "i.legajo_id")
    .select([
      "i.id",
      "i.empresa_id",
      "i.linea",
      "i.ramal",
      "i.km",
      "i.sitio",
      "i.sitio_nombre",
      fechaComoTexto("i", "realizada_el"),
      "i.responsable",
      "i.ambito",
      "i.catalogo_version",
      "i.aspecto",
      "c.nombre as aspecto_nombre",
      "i.resultado",
      "i.observaciones",
      "i.legajo_id",
      "l.razon_social",
      "l.cuit",
      "l.tipo as tipo_de_tercero",
      "d.id as desvio_id",
      fechaComoTexto("i", "conservar_hasta"),
      "i.version",
      "i.registrado_por",
      "i.registrado_en",
      "i.actualizado_en",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeInspecciones>["executeTakeFirstOrThrow"]>>;

const iso = (instante: Date | string) => new Date(instante).toISOString();

const datosDe = (fila: Fila): DatosDeInspeccion => ({
  linea: fila.linea,
  ramal: fila.ramal,
  km: Number(fila.km),
  sitio: fila.sitio as SitioDeInspeccion,
  sitioNombre: fila.sitio_nombre,
  realizadaEl: fila.realizada_el,
  responsable: fila.responsable,
  ambito: fila.ambito as AmbitoDeInspeccion,
  aspecto: fila.aspecto,
  resultado: fila.resultado as ResultadoDeInspeccion,
  observaciones: fila.observaciones,
  legajoId: fila.legajo_id,
});

const resumenDe = (fila: Fila): ResumenDeInspeccion => ({
  id: fila.id,
  empresaId: fila.empresa_id,
  ...datosDe(fila),
  catalogoVersion: fila.catalogo_version,
  aspectoNombre: fila.aspecto_nombre,
  contratista:
    fila.razon_social && fila.cuit && fila.tipo_de_tercero
      ? { razonSocial: fila.razon_social, cuit: fila.cuit, tipo: fila.tipo_de_tercero as TipoDeTercero }
      : null,
  desvioId: fila.desvio_id,
  registradoPor: fila.registrado_por,
  registradoEn: iso(fila.registrado_en),
  actualizadoEn: iso(fila.actualizado_en),
  conservarHasta: fila.conservar_hasta,
  version: fila.version,
});

async function armar(db: Db | Trx, fila: Fila): Promise<Inspeccion> {
  const evidencias = await db
    .selectFrom("ambiente.evidencias_inspeccion")
    .selectAll()
    .where("inspeccion_id", "=", fila.id)
    .orderBy("orden")
    .execute();
  return { ...resumenDe(fila), evidencias: evidencias.map(evidenciaDe) };
}

/** El libro de obra (OBR) necesita el nombre de la obra: va en el evento, declarado reservado (Ley 25.326; T1-498). */
const RESERVADOS_DEL_EVENTO = ["sitioNombre"] as const;

const publicado = (i: Inspeccion): DatosInspeccion => ({
  inspeccionId: i.id,
  empresaId: i.empresaId,
  linea: i.linea,
  ramal: i.ramal,
  km: i.km,
  sitio: i.sitio,
  sitioNombre: i.sitioNombre,
  realizadaEl: i.realizadaEl,
  ambito: i.ambito,
  catalogoVersion: i.catalogoVersion,
  aspecto: i.aspecto,
  resultado: i.resultado,
  observaciones: i.observaciones,
  legajoId: i.legajoId,
  desvioId: i.desvioId,
  evidencias: i.evidencias.map(conHuella),
  conservarHasta: i.conservarHasta,
});

/** Lo que queda en la auditoría: el registro sin los datos que se leen de otras tablas. */
const auditable = ({ aspectoNombre: _a, contratista: _c, evidencias: _e, ...resto }: Inspeccion) => resto;

const ubicacionDe = (empresa: string, datos: { linea: string; ramal: string }, id = "") => ({
  tipo: TIPO,
  id,
  empresa,
  linea: datos.linea,
  ramal: datos.ramal,
});

const ahoraDe = (reloj: Reloj | undefined) => (reloj ?? relojDelSistema).ahora();

const exigirInspeccionValida = (errores: readonly ErrorDeCampo[]) =>
  exigirSinFaltas(errores, "inspeccion-invalida", "La inspección no es válida");

const textoONulo = (texto: string | null | undefined) => texto?.trim() || null;

async function leerFila(db: Db | Trx, id: string): Promise<Fila | undefined> {
  return consultaDeInspecciones(db).where("i.id", "=", id).executeTakeFirst();
}

/** La versión del catálogo de aspectos vigente a una fecha: la más nueva que ya regía. */
async function versionVigente(db: Db | Trx, fecha: string): Promise<{ version: number; desde: string } | null> {
  const fila = await db
    .selectFrom("ambiente.aspectos_inspeccion as c")
    .select(["c.catalogo_version", fechaComoTexto("c", "vigente_desde")])
    .where("c.vigente_desde", "<=", fecha)
    .orderBy("c.catalogo_version", "desc")
    .limit(1)
    .executeTakeFirst();
  return fila ? { version: fila.catalogo_version, desde: fila.vigente_desde } : null;
}

/** El catálogo de aspectos vigente a una fecha (hoy si no se pasa), en su orden. */
export async function catalogoDeAspectos(deps: DependenciasDeLineaDeBase, fecha?: string): Promise<CatalogoDeAspectos> {
  const dia = fecha ?? fechaArgentina(ahoraDe(deps.reloj));
  if (!fechaValida(dia)) exigirInspeccionValida([{ campo: "fecha", mensaje: "Fecha como AAAA-MM-DD" }]);
  const vigente = await versionVigente(deps.db, dia);
  if (!vigente) throw noEncontrado("Catálogo de aspectos", dia);
  const aspectos = await deps.db
    .selectFrom("ambiente.aspectos_inspeccion")
    .select(["codigo", "nombre"])
    .where("catalogo_version", "=", vigente.version)
    .orderBy("orden")
    .execute();
  return { catalogoVersion: vigente.version, vigenteDesde: vigente.desde, aspectos };
}

/** El aspecto tiene que estar en el catálogo vigente a la fecha de la inspección; devuelve esa versión. */
async function versionDelAspecto(db: Db | Trx, aspecto: string, fecha: string, errores: ErrorDeCampo[]) {
  const vigente = await versionVigente(db, fecha);
  const existe = vigente
    ? await db
        .selectFrom("ambiente.aspectos_inspeccion")
        .select("codigo")
        .where("catalogo_version", "=", vigente.version)
        .where("codigo", "=", aspecto)
        .executeTakeFirst()
    : undefined;
  if (!vigente || !existe) {
    errores.push({ campo: "aspecto", mensaje: "Un aspecto del catálogo vigente a la fecha de la inspección" });
    return null;
  }
  return vigente.version;
}

/**
 * El legajo del contratista tiene que existir, ser de la empresa del registro y estar en el alcance del usuario: el
 * ajeno, o el que no puede ver, no existe para él.
 */
async function comprobarLegajo(
  db: Db | Trx,
  usuario: Usuario,
  legajo: { id: string | null; empresa: string },
  errores: ErrorDeCampo[],
) {
  if (legajo.id === null) return;
  const fila = await db
    .selectFrom("ambiente.legajos_ambientales")
    .select(["id", "empresa_id", "linea", "ramal"])
    .where("id", "=", legajo.id)
    .executeTakeFirst();
  const visible =
    fila?.empresa_id === legajo.empresa &&
    dentroDeAlcance(usuario, {
      tipo: "Legajo",
      id: fila.id,
      empresa: fila.empresa_id,
      ...(fila.linea === null ? {} : { linea: fila.linea }),
      ...(fila.ramal === null ? {} : { ramal: fila.ramal }),
    });
  if (!visible) errores.push({ campo: "legajoId", mensaje: "Un legajo ambiental de tu empresa y tu alcance" });
}

/**
 * Alta de una inspección o monitoreo (REQ-AMB-009) con sus evidencias; si el resultado es «no conforme», abre su desvío
 * (REQ-AMB-013). La empresa es la del usuario autenticado, nunca la del cuerpo; la línea y el ramal tienen que estar
 * en su alcance y el km en el eje del ramal a la fecha.
 */
export async function registrarInspeccion(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  entrada: NuevaInspeccion,
): Promise<Inspeccion> {
  const hoy = fechaArgentina(ahoraDe(deps.reloj));
  const datos: DatosDeInspeccion = {
    linea: entrada.linea,
    ramal: entrada.ramal,
    km: entrada.km,
    sitio: entrada.sitio,
    sitioNombre: entrada.sitio === "traza" ? null : textoONulo(entrada.sitioNombre),
    realizadaEl: entrada.realizadaEl,
    responsable: entrada.responsable.trim(),
    ambito: entrada.ambito,
    aspecto: entrada.aspecto,
    resultado: entrada.resultado,
    observaciones: textoONulo(entrada.observaciones),
    legajoId: entrada.legajoId ?? null,
  };
  const errores = erroresDeInspeccion(datos, { hoy, evidencias: entrada.evidencias });
  const catalogoVersion = fechaValida(datos.realizadaEl)
    ? await versionDelAspecto(deps.db, datos.aspecto, datos.realizadaEl, errores)
    : null;
  await comprobarLegajo(deps.db, usuario, { id: datos.legajoId, empresa: usuario.empresa }, errores);
  exigirInspeccionValida(errores);
  const empresa = usuario.empresa;
  exigir(usuario, "escribir", ubicacionDe(empresa, datos));
  await ubicarEnRed(deps.db, { linea: datos.linea, ramal: datos.ramal, km: datos.km, fecha: datos.realizadaEl });

  const id = nuevoId("ins");
  const evidencias = await subirEvidencias(deps.almacen, `inspecciones/${id}`, "evi", entrada.evidencias);
  const conservar = conservarHasta(deps.concesion.finDeConcesion);

  return enTransaccion(deps.db, async (trx) => {
    await trx
      .insertInto("ambiente.inspecciones_ambientales")
      .values({
        id,
        empresa_id: empresa,
        linea: datos.linea,
        ramal: datos.ramal,
        km: datos.km,
        sitio: datos.sitio,
        sitio_nombre: datos.sitioNombre,
        realizada_el: datos.realizadaEl,
        responsable: datos.responsable,
        ambito: datos.ambito,
        catalogo_version: catalogoVersion as number,
        aspecto: datos.aspecto,
        resultado: datos.resultado,
        observaciones: datos.observaciones,
        legajo_id: datos.legajoId,
        conservar_hasta: conservar,
        registrado_por: actorDe(usuario),
      })
      .execute();
    await trx
      .insertInto("ambiente.evidencias_inspeccion")
      .values(
        evidencias.map((e, orden) => ({
          ...columnasDeEvidencia(e, orden),
          empresa_id: empresa,
          inspeccion_id: id,
          conservar_hasta: conservar,
        })),
      )
      .execute();
    // Contrato 19.6.3: el «no conforme» abre su desvío en la misma transacción.
    if (abreDesvio(datos.resultado)) {
      await abrirDesvio(trx, usuario, {
        id,
        empresaId: empresa,
        linea: datos.linea,
        ramal: datos.ramal,
        observaciones: datos.observaciones as string,
        realizadaEl: datos.realizadaEl,
        conservarHasta: conservar,
      });
    }
    const inspeccion = await armar(trx, (await leerFila(trx, id)) as Fila);
    await auditarSinTextos(trx, {
      de: "inspeccion",
      registro: inspeccion,
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      despues: { ...auditable(inspeccion), evidencias: inspeccion.evidencias },
    });
    await publicar(trx, {
      ...EVENTOS_DE_AMBIENTE.inspeccionRegistrada,
      datos: publicado(inspeccion),
      reservados: RESERVADOS_DEL_EVENTO,
    });
    return inspeccion;
  });
}

/** Una inspección con sus evidencias, si el usuario la puede ver; si no existe o es de otro alcance, 404. */
export async function leerInspeccion(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
): Promise<Inspeccion> {
  const fila = await leerFila(deps.db, id);
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", ubicacionDe(fila.empresa_id, fila, id));
  return armar(deps.db, fila);
}

export type FiltroDeInspecciones = {
  linea?: string;
  ramal?: string;
  /** El contratista: su legajo ambiental (REQ-AMB-014). */
  legajoId?: string;
  ambito?: AmbitoDeInspeccion;
  aspecto?: string;
  resultado?: ResultadoDeInspeccion;
  sitio?: SitioDeInspeccion;
  /** `AAAA-MM-DD`, inclusive. */
  desde?: string;
  hasta?: string;
  despuesDe?: string;
  limite?: number;
};

/** Inspecciones que el usuario puede ver, filtradas por su alcance en la consulta, por id y de a páginas. */
export async function listarInspecciones(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDeInspecciones = {},
): Promise<{ inspecciones: ResumenDeInspeccion[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeInspecciones(deps.db)
    .where(condicionDeAlcance(alcance, "i"))
    .orderBy("i.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("i.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("i.ramal", "=", filtro.ramal);
  if (filtro.legajoId) consulta = consulta.where("i.legajo_id", "=", filtro.legajoId);
  if (filtro.ambito) consulta = consulta.where("i.ambito", "=", filtro.ambito);
  if (filtro.aspecto) consulta = consulta.where("i.aspecto", "=", filtro.aspecto);
  if (filtro.resultado) consulta = consulta.where("i.resultado", "=", filtro.resultado);
  if (filtro.sitio) consulta = consulta.where("i.sitio", "=", filtro.sitio);
  if (filtro.desde) consulta = consulta.where("i.realizada_el", ">=", filtro.desde);
  if (filtro.hasta) consulta = consulta.where("i.realizada_el", "<=", filtro.hasta);
  if (filtro.despuesDe) consulta = consulta.where("i.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    inspecciones: pagina.map(resumenDe),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/**
 * Edición de una inspección: responsable, ubicación, ámbito y contratista. Lo constatado (fecha, aspecto, resultado y
 * observaciones) y las evidencias no cambian. La empresa no cambia nunca; si cambian la línea o el ramal, la ubicación
 * nueva también tiene que estar en el alcance, y el desvío y sus acciones la siguen. Con una versión vieja, 409.
 */
export async function editarInspeccion(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeInspeccion,
): Promise<Inspeccion> {
  const hoy = fechaArgentina(ahoraDe(deps.reloj));
  return enTransaccion(deps.db, async (trx) => {
    const existe = await trx
      .selectFrom("ambiente.inspecciones_ambientales")
      .select("id")
      .where("id", "=", id)
      .forUpdate()
      .executeTakeFirst();
    const fila = existe ? await leerFila(trx, id) : undefined;
    if (!fila) throw noEncontrado(TIPO, id);
    exigir(usuario, "escribir", ubicacionDe(fila.empresa_id, fila, id));
    if (cambios.version !== fila.version) throw versionCambiada();

    const actuales = datosDe(fila);
    const antes = {
      responsable: actuales.responsable,
      linea: actuales.linea,
      ramal: actuales.ramal,
      km: actuales.km,
      sitio: actuales.sitio,
      sitioNombre: actuales.sitioNombre,
      ambito: actuales.ambito,
      legajoId: actuales.legajoId,
    };
    const pedidos = Object.fromEntries(
      Object.entries(cambios).filter(([campo, valor]) => campo !== "version" && valor !== undefined),
    );
    const despues = { ...antes, ...pedidos } as typeof antes;
    despues.responsable = despues.responsable.trim();
    despues.sitioNombre = despues.sitio === "traza" ? null : textoONulo(despues.sitioNombre);
    const errores = erroresEditables(despues);
    if (despues.legajoId !== antes.legajoId) {
      await comprobarLegajo(trx, usuario, { id: despues.legajoId, empresa: fila.empresa_id }, errores);
    }
    exigirInspeccionValida(errores);
    const cambiados = camposCambiados(antes, despues);
    if (cambiados.length === 0) return armar(trx, fila);

    const mueve = despues.linea !== antes.linea || despues.ramal !== antes.ramal;
    // La ubicación nueva también tiene que estar en el alcance (contrato 7.2.10.2).
    if (mueve) exigir(usuario, "escribir", ubicacionDe(fila.empresa_id, despues, id));
    if (["linea", "ramal", "km"].some((campo) => cambiados.includes(campo))) {
      await ubicarEnRed(trx, { linea: despues.linea, ramal: despues.ramal, km: despues.km, fecha: fila.realizada_el });
    }

    const anterior = await armar(trx, fila);
    await trx
      .updateTable("ambiente.inspecciones_ambientales")
      .set({
        responsable: despues.responsable,
        linea: despues.linea,
        ramal: despues.ramal,
        km: despues.km,
        sitio: despues.sitio,
        sitio_nombre: despues.sitioNombre,
        ambito: despues.ambito,
        legajo_id: despues.legajoId,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    if (mueve) await seguirALaInspeccion(trx, usuario, id, { linea: despues.linea, ramal: despues.ramal }, hoy);
    const inspeccion = await armar(trx, (await leerFila(trx, id)) as Fila);
    await auditarSinTextos(trx, {
      de: "inspeccion",
      registro: inspeccion,
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      antes: auditable(anterior),
      despues: auditable(inspeccion),
    });
    await publicar(trx, {
      ...EVENTOS_DE_AMBIENTE.inspeccionActualizada,
      datos: { ...publicado(inspeccion), cambios: cambiados, version: inspeccion.version },
      reservados: RESERVADOS_DEL_EVENTO,
    });
    return inspeccion;
  });
}
