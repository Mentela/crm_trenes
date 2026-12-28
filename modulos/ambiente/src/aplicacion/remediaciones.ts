// Casos de uso de la remediación de los pasivos a cargo del concesionario (REQ-AMB-008; contrato 19.5.2 a 19.5.4;
// circular 5, consulta 68). Cada pasivo detectado a cargo del concesionario tiene un plan con responsable, acciones,
// fecha comprometida y estado, y pasa a «remediado» solo con el cierre con evidencia (fotos con huella y captura y, si el
// plan lo pide, informe o análisis). El listado de los pasivos abiertos se emite por línea con fecha de corte, y la tarea
// `ambiente.remediacion-vencida` avisa de cada fecha comprometida vencida sin remediar.
//
// Autorización por recurso (contrato 7.2.10.2): el plan es de la empresa del usuario y de la línea y el ramal de su
// pasivo, que tienen que estar en su alcance; la lectura, la edición y el cierre cargan el plan y llaman `exigir`; los
// listados filtran el alcance en SQL. Si el pasivo se mueve de línea o de ramal (con `exigir` sobre la ubicación nueva,
// en `editarPasivoDetectado`), el plan lo sigue en la misma transacción (`seguirAlPasivo`).
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId, type Reloj, relojDelSistema } from "@crm/nucleo";
import {
  type DatosPasivoRemediado,
  type DatosRemediacion,
  type DatosRemediacionVencida,
  EVENTOS_DE_AMBIENTE,
  type EvidenciaPublicada,
  type TipoDePasivo,
} from "../contratos.ts";
import type { TablasDeAmbiente } from "../db/esquema.ts";
import type { OrigenDeCaptura } from "../dominio/captura.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import { leerExif } from "../dominio/exif.ts";
import { type Concesion, fechaArgentina } from "../dominio/lineaDeBase.ts";
import type { Clasificacion } from "../dominio/pasivosDetectados.ts";
import {
  aCargoDelConcesionario,
  CLASIFICACIONES_A_CARGO,
  type ClaseDeDocumentoDeCierre,
  type DatosDePlan,
  type EstadoAbierto,
  type EstadoDeRemediacion,
  erroresDeCierre,
  erroresDePlan,
  exigirRemediacionValida,
  fechaValida,
  LARGO_MAXIMO_DE_TEXTO,
  remediacionVencida,
} from "../dominio/remediacion.ts";
import {
  actorDe,
  alcanceDeLectura,
  camposCambiados,
  condicionDeAlcance,
  type Db,
  type DependenciasDeLineaDeBase,
  type DocumentoNuevo,
  type FotoNueva,
  fechaComoTexto,
  limiteDeListado,
  subirDocumento,
  type Trx,
  versionCambiada,
} from "./comun.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

const TIPO = "Remediación";
const TIPO_DEL_PASIVO = "Pasivo detectado";
const recurso = (id: string) => `ambiente.remediacion/${id}`;

export type NuevaRemediacion = DatosDePlan & { pasivoDetectadoId: string };

/** Lo que se puede cambiar de un plan abierto, con la versión que se editó. «Remediada» solo con el cierre. */
export type CambiosDeRemediacion = Partial<DatosDePlan> & { estado?: EstadoAbierto; version: number };

/** Un informe o análisis del cierre, tal como llega al caso de uso. */
export type DocumentoDeCierreNuevo = DocumentoNuevo & { clase: string; descripcion?: string | null | undefined };

export type PedidoDeCierre = {
  version: number;
  /** `AAAA-MM-DD`: cuándo quedó remediado. */
  remediadoEl: string;
  observaciones?: string | null | undefined;
  fotos: readonly FotoNueva[];
  documentos?: readonly DocumentoDeCierreNuevo[] | undefined;
};

/** Una evidencia del cierre: el archivo en el almacén con su huella y, de una foto, su captura. */
export type Evidencia = {
  id: string;
  clase: "foto" | ClaseDeDocumentoDeCierre;
  descripcion: string | null;
  clave: string;
  version: string;
  huella: string;
  tipo: string;
  tamano: number;
  tomadaEn: string | null;
  posicion: { lat: number; lon: number } | null;
  origenFecha: OrigenDeCaptura | null;
  origenPosicion: OrigenDeCaptura | null;
};

/** Lo que se muestra del pasivo detectado junto con su plan. */
export type PasivoDeLaRemediacion = {
  kmInicio: number;
  kmFin: number;
  tipo: TipoDePasivo;
  descripcion: string;
  detectadoEn: string;
  clasificacion: Clasificacion | null;
};

export type ResumenDeRemediacion = DatosDePlan & {
  id: string;
  empresaId: string;
  linea: string;
  ramal: string;
  pasivoDetectadoId: string;
  pasivo: PasivoDeLaRemediacion;
  estado: EstadoDeRemediacion;
  /** La fecha comprometida ya pasó sin remediar (desde el día siguiente). */
  vencida: boolean;
  remediadoEl: string | null;
  observacionesDelCierre: string | null;
  cerradoPor: string | null;
  cerradoEn: string | null;
  registradoPor: string;
  registradoEn: string;
  actualizadoEn: string;
  conservarHasta: string;
  version: number;
};

export type Remediacion = ResumenDeRemediacion & { evidencias: Evidencia[] };

function consultaDeRemediaciones(db: Db | Trx) {
  return db
    .selectFrom("ambiente.remediaciones_pasivos as r")
    .innerJoin("ambiente.pasivos_detectados as d", "d.id", "r.pasivo_detectado_id")
    .select([
      "r.id",
      "r.empresa_id",
      "r.linea",
      "r.ramal",
      "r.pasivo_detectado_id",
      "r.responsable",
      "r.acciones",
      fechaComoTexto("r", "fecha_comprometida"),
      "r.requiere_informe",
      "r.estado",
      sql<string | null>`r.remediado_el::text`.as("remediado_el"),
      "r.observaciones_del_cierre",
      "r.cerrado_por",
      "r.cerrado_en",
      fechaComoTexto("r", "conservar_hasta"),
      "r.version",
      "r.registrado_por",
      "r.registrado_en",
      "r.actualizado_en",
      "d.km_inicio",
      "d.km_fin",
      "d.tipo",
      "d.descripcion",
      "d.detectado_en",
      "d.clasificacion",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeRemediaciones>["executeTakeFirstOrThrow"]>>;

const iso = (instante: Date | string) => new Date(instante).toISOString();

const planDe = (fila: Fila): DatosDePlan => ({
  responsable: fila.responsable,
  acciones: fila.acciones,
  fechaComprometida: fila.fecha_comprometida,
  requiereInforme: fila.requiere_informe,
});

function resumenDe(fila: Fila, hoy: string): ResumenDeRemediacion {
  const estado = fila.estado as EstadoDeRemediacion;
  return {
    id: fila.id,
    empresaId: fila.empresa_id,
    linea: fila.linea,
    ramal: fila.ramal,
    pasivoDetectadoId: fila.pasivo_detectado_id,
    pasivo: {
      kmInicio: Number(fila.km_inicio),
      kmFin: Number(fila.km_fin),
      tipo: fila.tipo as TipoDePasivo,
      descripcion: fila.descripcion,
      detectadoEn: iso(fila.detectado_en),
      clasificacion: fila.clasificacion as Clasificacion | null,
    },
    ...planDe(fila),
    estado,
    vencida: remediacionVencida({ estado, fechaComprometida: fila.fecha_comprometida }, hoy),
    remediadoEl: fila.remediado_el,
    observacionesDelCierre: fila.observaciones_del_cierre,
    cerradoPor: fila.cerrado_por,
    cerradoEn: fila.cerrado_en ? iso(fila.cerrado_en) : null,
    registradoPor: fila.registrado_por,
    registradoEn: iso(fila.registrado_en),
    actualizadoEn: iso(fila.actualizado_en),
    conservarHasta: fila.conservar_hasta,
    version: fila.version,
  };
}

async function evidenciasDe(db: Db | Trx, remediacionId: string): Promise<Evidencia[]> {
  const filas = await db
    .selectFrom("ambiente.evidencias_remediacion")
    .selectAll()
    .where("remediacion_id", "=", remediacionId)
    .orderBy("orden")
    .execute();
  return filas.map((e) => ({
    id: e.id,
    clase: e.clase as Evidencia["clase"],
    descripcion: e.descripcion,
    clave: e.clave,
    version: e.version_archivo,
    huella: e.huella,
    tipo: e.tipo,
    tamano: Number(e.tamano),
    tomadaEn: e.tomada_en ? iso(e.tomada_en) : null,
    posicion: e.lat !== null && e.lon !== null ? { lat: e.lat, lon: e.lon } : null,
    origenFecha: e.origen_fecha,
    origenPosicion: e.origen_posicion,
  }));
}

async function armar(db: Db | Trx, fila: Fila, hoy: string): Promise<Remediacion> {
  return { ...resumenDe(fila, hoy), evidencias: await evidenciasDe(db, fila.id) };
}

const alcanceDe = (fila: { id: string; empresa_id: string; linea: string; ramal: string }, tipo = TIPO) => ({
  tipo,
  id: fila.id,
  empresa: fila.empresa_id,
  linea: fila.linea,
  ramal: fila.ramal,
});

const publicado = (r: ResumenDeRemediacion): DatosRemediacion => ({
  remediacionId: r.id,
  pasivoDetectadoId: r.pasivoDetectadoId,
  empresaId: r.empresaId,
  linea: r.linea,
  ramal: r.ramal,
  fechaComprometida: r.fechaComprometida,
  requiereInforme: r.requiereInforme,
  estado: r.estado,
  conservarHasta: r.conservarHasta,
});

/** Lo que queda en la auditoría: el registro sin lo que se calcula a la hora de leer. */
const auditable = ({ vencida: _v, pasivo: _p, ...resto }: ResumenDeRemediacion) => resto;

const limpiar = (plan: DatosDePlan): DatosDePlan => ({
  ...plan,
  responsable: plan.responsable.trim(),
  acciones: plan.acciones.trim(),
});

const ahoraDe = (reloj: Reloj | undefined) => (reloj ?? relojDelSistema).ahora();

const remediacionCerrada = () =>
  new ErrorDeDominio({
    codigo: "remediacion-cerrada",
    titulo: "El pasivo ya está remediado",
    estado: 409,
    detalle: "El cierre con su evidencia es definitivo: el plan ya no cambia",
  });

async function leerFila(db: Db | Trx, id: string): Promise<Fila | undefined> {
  return consultaDeRemediaciones(db).where("r.id", "=", id).executeTakeFirst();
}

/** Bloquea el plan para escribirlo y lo lee; 404 si no existe. */
async function bloquear(trx: Trx, id: string): Promise<Fila> {
  const existe = await trx
    .selectFrom("ambiente.remediaciones_pasivos")
    .select("id")
    .where("id", "=", id)
    .forUpdate()
    .executeTakeFirst();
  const fila = existe ? await leerFila(trx, id) : undefined;
  if (!fila) throw noEncontrado(TIPO, id);
  return fila;
}

/**
 * Abre el plan de remediación de un pasivo detectado a cargo del concesionario (REQ-AMB-008): responsable, acciones,
 * fecha comprometida (antes de la reversión) y si el cierre pide informe o análisis. Uno por pasivo (409 si ya tiene).
 * El plan es de la empresa del usuario: un pasivo de otra empresa o fuera de su alcance no existe para él (404).
 */
export async function abrirRemediacion(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  entrada: NuevaRemediacion,
): Promise<Remediacion> {
  const ahora = ahoraDe(deps.reloj);
  return enTransaccion(deps.db, async (trx) => {
    const pasivo = await trx
      .selectFrom("ambiente.pasivos_detectados")
      .select(["id", "empresa_id", "linea", "ramal", "clasificacion", "detectado_en"])
      .where("id", "=", entrada.pasivoDetectadoId)
      .forUpdate()
      .executeTakeFirst();
    if (!pasivo) throw noEncontrado(TIPO_DEL_PASIVO, entrada.pasivoDetectadoId);
    exigir(usuario, "escribir", alcanceDe(pasivo, TIPO_DEL_PASIVO));
    // La empresa del plan es la del usuario autenticado, nunca la del cuerpo ni la de un pasivo ajeno.
    if (pasivo.empresa_id !== usuario.empresa) throw noEncontrado(TIPO_DEL_PASIVO, entrada.pasivoDetectadoId);
    if (!aCargoDelConcesionario(pasivo.clasificacion)) {
      throw new ErrorDeDominio({
        codigo: "pasivo-no-a-cargo",
        titulo: "El pasivo no está a cargo del concesionario",
        estado: 422,
        detalle: "Solo se planifica la remediación de un pasivo generado por las obras o servicios (contrato 19.5.2)",
        errores: [{ campo: "pasivoDetectadoId", mensaje: "Pasivo clasificado como generado por obras o servicios" }],
      });
    }
    const plan = limpiar({
      responsable: entrada.responsable,
      acciones: entrada.acciones,
      fechaComprometida: entrada.fechaComprometida,
      requiereInforme: entrada.requiereInforme,
    });
    exigirRemediacionValida(
      erroresDePlan(plan, {
        detectadoEl: fechaArgentina(new Date(pasivo.detectado_en)),
        finDeConcesion: deps.concesion.finDeConcesion,
      }),
    );
    const existente = await trx
      .selectFrom("ambiente.remediaciones_pasivos")
      .select("id")
      .where("pasivo_detectado_id", "=", pasivo.id)
      .executeTakeFirst();
    if (existente) {
      throw new ErrorDeDominio({
        codigo: "remediacion-existente",
        titulo: "El pasivo ya tiene plan de remediación",
        estado: 409,
        detalle: `El pasivo ${pasivo.id} ya tiene el plan ${existente.id}: editalo`,
      });
    }

    const id = nuevoId("rem");
    await trx
      .insertInto("ambiente.remediaciones_pasivos")
      .values({
        id,
        empresa_id: usuario.empresa,
        linea: pasivo.linea,
        ramal: pasivo.ramal,
        pasivo_detectado_id: pasivo.id,
        responsable: plan.responsable,
        acciones: plan.acciones,
        fecha_comprometida: plan.fechaComprometida,
        requiere_informe: plan.requiereInforme,
        conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
        registrado_por: actorDe(usuario),
      })
      .execute();
    const fila = await leerFila(trx, id);
    const remediacion = await armar(trx, fila as Fila, fechaArgentina(ahora));
    await auditarSinTextos(trx, {
      de: "remediacion",
      registro: remediacion,
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      despues: auditable(remediacion),
    });
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.remediacionPlanificada, datos: publicado(remediacion) });
    return remediacion;
  });
}

/** Un plan con su evidencia, si el usuario lo puede ver; si no existe o es de otro alcance, 404. */
export async function leerRemediacion(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
): Promise<Remediacion> {
  const fila = await leerFila(deps.db, id);
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", alcanceDe(fila));
  return armar(deps.db, fila, fechaArgentina(ahoraDe(deps.reloj)));
}

export type FiltroDeRemediaciones = {
  linea?: string;
  ramal?: string;
  estado?: EstadoDeRemediacion;
  /** Solo las vencidas (`true`) o solo las que no (`false`). */
  vencida?: boolean;
  despuesDe?: string;
  limite?: number;
};

/** Planes que el usuario puede ver, filtrados por su alcance en la consulta, por id y de a páginas. */
export async function listarRemediaciones(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDeRemediaciones = {},
): Promise<{ remediaciones: ResumenDeRemediacion[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  const hoy = fechaArgentina(ahoraDe(deps.reloj));
  let consulta = consultaDeRemediaciones(deps.db)
    .where(condicionDeAlcance(alcance, "r"))
    .orderBy("r.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("r.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("r.ramal", "=", filtro.ramal);
  if (filtro.estado) consulta = consulta.where("r.estado", "=", filtro.estado);
  // La misma regla que `remediacionVencida`, en SQL.
  const vencida = sql<boolean>`(r.estado <> 'remediada' and r.fecha_comprometida < ${hoy}::date)`;
  if (filtro.vencida === true) consulta = consulta.where(vencida);
  if (filtro.vencida === false) consulta = consulta.where(sql<boolean>`not ${vencida}`);
  if (filtro.despuesDe) consulta = consulta.where("r.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    remediaciones: pagina.map((fila) => resumenDe(fila, hoy)),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/**
 * Edición de un plan abierto: responsable, acciones, fecha comprometida, si pide informe y el estado (planificada o en
 * curso; «remediada» solo con el cierre). La empresa, la línea y el ramal no se editan acá: son los del pasivo. Con una
 * versión vieja, 409; un plan remediado ya no cambia (409).
 */
export async function editarRemediacion(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeRemediacion,
): Promise<Remediacion> {
  const hoy = fechaArgentina(ahoraDe(deps.reloj));
  return enTransaccion(deps.db, async (trx) => {
    const fila = await bloquear(trx, id);
    exigir(usuario, "escribir", alcanceDe(fila));
    if (cambios.version !== fila.version) throw versionCambiada();
    if (fila.estado === "remediada") throw remediacionCerrada();

    const antes = { ...planDe(fila), estado: fila.estado };
    const { version: _, ...pedidos } = cambios;
    const definidos = Object.fromEntries(Object.entries(pedidos).filter(([, valor]) => valor !== undefined));
    const despues = { ...antes, ...definidos };
    const plan = limpiar(despues);
    exigirRemediacionValida([
      ...erroresDePlan(plan, {
        detectadoEl: fechaArgentina(new Date(fila.detectado_en)),
        finDeConcesion: deps.concesion.finDeConcesion,
      }),
      ...(["planificada", "en_curso"].includes(despues.estado)
        ? []
        : [{ campo: "estado", mensaje: "Planificada o en curso: «remediada» solo con el cierre con evidencia" }]),
    ]);
    const cambiados = camposCambiados(antes, { ...plan, estado: despues.estado });
    if (cambiados.length === 0) return armar(trx, fila, hoy);

    const anterior = resumenDe(fila, hoy);
    await trx
      .updateTable("ambiente.remediaciones_pasivos")
      .set({
        responsable: plan.responsable,
        acciones: plan.acciones,
        fecha_comprometida: plan.fechaComprometida,
        requiere_informe: plan.requiereInforme,
        estado: despues.estado,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const remediacion = await armar(trx, (await leerFila(trx, id)) as Fila, hoy);
    await auditarSinTextos(trx, {
      de: "remediacion",
      registro: remediacion,
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      antes: auditable(anterior),
      despues: auditable(remediacion),
    });
    await publicar(trx, {
      ...EVENTOS_DE_AMBIENTE.remediacionActualizada,
      datos: { ...publicado(remediacion), cambios: cambiados, version: remediacion.version },
    });
    return remediacion;
  });
}

const EXTENSIONES_DE_FOTO: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png" };

type EvidenciaSubida = Omit<Evidencia, "tamano"> & { tamano: number };

/**
 * Cierra la remediación con su evidencia (REQ-AMB-008): pasa a «remediada» solo con al menos una foto con fecha y
 * posición de captura posterior a la detección y, si el plan lo pide, un informe o análisis. Los archivos se suben al
 * almacén (con huella y bloqueo en modo compliance) antes de abrir la transacción; el cierre es definitivo.
 */
export async function cerrarRemediacion(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  pedido: PedidoDeCierre,
): Promise<Remediacion> {
  const ahora = ahoraDe(deps.reloj);
  const hoy = fechaArgentina(ahora);
  const actual = await leerFila(deps.db, id);
  if (!actual) throw noEncontrado(TIPO, id);
  exigir(usuario, "escribir", alcanceDe(actual));
  if (pedido.version !== actual.version) throw versionCambiada();
  if (actual.estado === "remediada") throw remediacionCerrada();

  const documentos = pedido.documentos ?? [];
  const observaciones = pedido.observaciones?.trim() || null;
  const { capturas, errores } = erroresDeCierre(
    {
      remediadoEl: pedido.remediadoEl,
      fotos: pedido.fotos.map((f) => ({ tipo: f.tipo, exif: leerExif(f.contenido), dispositivo: f.dispositivo })),
      documentos: documentos.map((d) => ({ clase: d.clase, tipo: d.tipo })),
    },
    { detectadoEn: new Date(actual.detectado_en), ahora, requiereInforme: actual.requiere_informe },
  );
  if (observaciones && observaciones.length > LARGO_MAXIMO_DE_TEXTO) {
    errores.push({ campo: "observaciones", mensaje: `Hasta ${LARGO_MAXIMO_DE_TEXTO} caracteres` });
  }
  documentos.forEach((d, i) => {
    if ((d.descripcion?.trim().length ?? 0) > LARGO_MAXIMO_DE_TEXTO) {
      errores.push({ campo: `documentos[${i}].descripcion`, mensaje: `Hasta ${LARGO_MAXIMO_DE_TEXTO} caracteres` });
    }
  });
  exigirRemediacionValida(errores);

  // Fuera de la transacción: nada de llamadas a terceros adentro. Cada clave es única y queda bloqueada; si la
  // transacción falla, los archivos quedan sin registro que los nombre, pero nunca se pisan.
  const subidas: EvidenciaSubida[] = [];
  for (const [i, foto] of pedido.fotos.entries()) {
    const captura = capturas[i];
    if (!captura) continue;
    const evidenciaId = nuevoId("evr");
    const guardado = await deps.almacen.subir({
      clave: `ambiente/remediaciones/${id}/${evidenciaId}.${EXTENSIONES_DE_FOTO[foto.tipo] ?? "bin"}`,
      tipo: foto.tipo,
      contenido: foto.contenido,
    });
    subidas.push({
      id: evidenciaId,
      clase: "foto",
      descripcion: null,
      clave: guardado.clave,
      version: guardado.version,
      huella: guardado.huella,
      tipo: guardado.tipo,
      tamano: guardado.tamano,
      tomadaEn: captura.tomadaEn.toISOString(),
      posicion: captura.posicion,
      origenFecha: captura.origenFecha,
      origenPosicion: captura.origenPosicion,
    });
  }
  for (const documento of documentos) {
    const evidenciaId = nuevoId("evr");
    const guardado = await subirDocumento(deps.almacen, `remediaciones/${id}/${evidenciaId}`, documento);
    subidas.push({
      id: evidenciaId,
      clase: documento.clase as ClaseDeDocumentoDeCierre,
      descripcion: documento.descripcion?.trim() || null,
      ...guardado,
      tomadaEn: null,
      posicion: null,
      origenFecha: null,
      origenPosicion: null,
    });
  }

  return enTransaccion(deps.db, async (trx) => {
    const fila = await bloquear(trx, id);
    exigir(usuario, "escribir", alcanceDe(fila));
    if (pedido.version !== fila.version) throw versionCambiada();
    if (fila.estado === "remediada") throw remediacionCerrada();

    await trx
      .insertInto("ambiente.evidencias_remediacion")
      .values(
        subidas.map((e, orden) => ({
          id: e.id,
          orden,
          empresa_id: fila.empresa_id,
          remediacion_id: id,
          clase: e.clase,
          descripcion: e.descripcion,
          clave: e.clave,
          version_archivo: e.version,
          huella: e.huella,
          tipo: e.tipo,
          tamano: e.tamano,
          tomada_en: e.tomadaEn,
          lat: e.posicion?.lat ?? null,
          lon: e.posicion?.lon ?? null,
          origen_fecha: e.origenFecha,
          origen_posicion: e.origenPosicion,
          conservar_hasta: fila.conservar_hasta,
        })),
      )
      .execute();
    const anterior = resumenDe(fila, hoy);
    await trx
      .updateTable("ambiente.remediaciones_pasivos")
      .set({
        estado: "remediada",
        remediado_el: pedido.remediadoEl,
        observaciones_del_cierre: observaciones,
        cerrado_por: actorDe(usuario),
        cerrado_en: ahora,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const remediacion = await armar(trx, (await leerFila(trx, id)) as Fila, hoy);
    await auditarSinTextos(trx, {
      de: "remediacion",
      registro: remediacion,
      actor: actorDe(usuario),
      accion: "cerrar",
      recurso: recurso(id),
      antes: auditable(anterior),
      despues: { ...auditable(remediacion), evidencias: remediacion.evidencias },
    });
    const datos: DatosPasivoRemediado = {
      ...publicado(remediacion),
      estado: "remediada",
      remediadoEl: pedido.remediadoEl,
      evidencias: remediacion.evidencias.map(
        (e): EvidenciaPublicada => ({ evidenciaId: e.id, clase: e.clase, huella: e.huella, tomadaEn: e.tomadaEn }),
      ),
      version: remediacion.version,
    };
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.pasivoRemediado, datos });
    return remediacion;
  });
}

/** Si el pasivo detectado tiene plan de remediación (para no reclasificarlo fuera de «a cargo» con un plan abierto). */
export async function tienePlanDeRemediacion(trx: Trx, pasivoDetectadoId: string): Promise<boolean> {
  const fila = await trx
    .selectFrom("ambiente.remediaciones_pasivos")
    .select("id")
    .where("pasivo_detectado_id", "=", pasivoDetectadoId)
    .executeTakeFirst();
  return fila !== undefined;
}

/**
 * El plan sigue al pasivo detectado cuando cambia de línea o de ramal, en la transacción de su edición (que ya exigió
 * el alcance sobre la ubicación nueva): queda auditado y publicado como un cambio del plan.
 */
export async function seguirAlPasivo(
  trx: Trx,
  usuario: Usuario,
  pasivoDetectadoId: string,
  ubicacion: { linea: string; ramal: string },
  hoy: string,
): Promise<void> {
  const existe = await trx
    .selectFrom("ambiente.remediaciones_pasivos")
    .select("id")
    .where("pasivo_detectado_id", "=", pasivoDetectadoId)
    .forUpdate()
    .executeTakeFirst();
  if (!existe) return;
  const fila = (await leerFila(trx, existe.id)) as Fila;
  const cambiados = camposCambiados({ linea: fila.linea, ramal: fila.ramal }, ubicacion);
  if (cambiados.length === 0) return;
  exigir(usuario, "escribir", alcanceDe({ ...fila, ...ubicacion }));
  const anterior = resumenDe(fila, hoy);
  await trx
    .updateTable("ambiente.remediaciones_pasivos")
    .set({
      linea: ubicacion.linea,
      ramal: ubicacion.ramal,
      version: sql<number>`version + 1`,
      actualizado_en: sql<Date>`now()`,
    })
    .where("id", "=", existe.id)
    .execute();
  const remediacion = resumenDe((await leerFila(trx, existe.id)) as Fila, hoy);
  await auditarSinTextos(trx, {
    de: "remediacion",
    registro: remediacion,
    actor: actorDe(usuario),
    accion: "modificar",
    recurso: recurso(existe.id),
    antes: auditable(anterior),
    despues: auditable(remediacion),
  });
  await publicar(trx, {
    ...EVENTOS_DE_AMBIENTE.remediacionActualizada,
    datos: { ...publicado(remediacion), cambios: cambiados, version: remediacion.version },
  });
}

/** Tope de pasivos del listado de abiertos: más que eso, no es un listado sino una exportación por ramal. */
export const MAXIMO_DE_PASIVOS_ABIERTOS = 2000;

export type FiltroDePasivosAbiertos = {
  linea: string;
  /** `AAAA-MM-DD`; hoy (hora argentina) si no se pasa. No puede ser futura. */
  corte?: string;
};

/** Un pasivo abierto a cargo del concesionario a la fecha de corte, con su plan si ya lo tenía. */
export type PasivoAbierto = {
  pasivoDetectadoId: string;
  linea: string;
  ramal: string;
  kmInicio: number;
  kmFin: number;
  tipo: TipoDePasivo;
  descripcion: string;
  detectadoEn: string;
  clasificacion: Clasificacion;
  remediacion: {
    id: string;
    responsable: string;
    fechaComprometida: string;
    /** La fecha comprometida ya había pasado al corte. */
    vencidaAlCorte: boolean;
    /** El estado de hoy: «remediada» si se remedió después del corte. */
    estadoActual: EstadoDeRemediacion;
  } | null;
};

export type ListadoDePasivosAbiertos = {
  linea: string;
  corte: string;
  generadoEn: string;
  cantidad: number;
  pasivos: PasivoAbierto[];
};

const dia = (fecha: string, dias: number) => {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};

/**
 * Pasivos abiertos a cargo del concesionario en una línea a una fecha de corte (REQ-AMB-008): detectados hasta el fin del
 * día de corte (hora argentina), a su cargo según su clasificación vigente (lo generado por sus obras o servicios fue
 * suyo desde la detección, aunque se clasificara después) y no remediados a esa fecha (sin plan, con plan abierto o
 * remediados después). El plan figura si ya existía al corte. Filtra el alcance del usuario en la consulta.
 */
export async function listarPasivosAbiertos(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDePasivosAbiertos,
): Promise<ListadoDePasivosAbiertos> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const ahora = ahoraDe(deps.reloj);
  const hoy = fechaArgentina(ahora);
  const corte = filtro.corte ?? hoy;
  if (!fechaValida(corte) || corte > hoy) {
    exigirRemediacionValida([{ campo: "corte", mensaje: "Fecha de corte como AAAA-MM-DD, hoy o antes" }]);
  }
  // El día de corte termina a las 24 h argentinas.
  const finDelCorte = new Date(`${dia(corte, 1)}T00:00:00-03:00`);
  const filas = await deps.db
    .selectFrom("ambiente.pasivos_detectados as d")
    .leftJoin("ambiente.remediaciones_pasivos as r", (join) =>
      join.onRef("r.pasivo_detectado_id", "=", "d.id").on("r.registrado_en", "<", finDelCorte),
    )
    .select([
      "d.id",
      "d.linea",
      "d.ramal",
      "d.km_inicio",
      "d.km_fin",
      "d.tipo",
      "d.descripcion",
      "d.detectado_en",
      "d.clasificacion",
      "r.id as remediacion_id",
      "r.responsable",
      sql<string | null>`r.fecha_comprometida::text`.as("fecha_comprometida"),
      "r.estado",
    ])
    .where(condicionDeAlcance(alcance, "d"))
    .where("d.linea", "=", filtro.linea)
    .where("d.clasificacion", "in", [...CLASIFICACIONES_A_CARGO])
    .where("d.detectado_en", "<", finDelCorte)
    .where(sql<boolean>`(r.remediado_el is null or r.remediado_el > ${corte}::date)`)
    .orderBy("d.ramal")
    .orderBy("d.km_inicio")
    .orderBy("d.id")
    .limit(MAXIMO_DE_PASIVOS_ABIERTOS + 1)
    .execute();
  if (filas.length > MAXIMO_DE_PASIVOS_ABIERTOS) {
    throw new ErrorDeDominio({
      codigo: "listado-demasiado-grande",
      titulo: "Demasiados pasivos abiertos para un listado",
      estado: 422,
      detalle: `Más de ${MAXIMO_DE_PASIVOS_ABIERTOS} pasivos abiertos en la línea`,
    });
  }
  const pasivos = filas.map(
    (f): PasivoAbierto => ({
      pasivoDetectadoId: f.id,
      linea: f.linea,
      ramal: f.ramal,
      kmInicio: Number(f.km_inicio),
      kmFin: Number(f.km_fin),
      tipo: f.tipo as TipoDePasivo,
      descripcion: f.descripcion,
      detectadoEn: iso(f.detectado_en),
      clasificacion: f.clasificacion as Clasificacion,
      remediacion:
        f.remediacion_id && f.responsable && f.fecha_comprometida && f.estado
          ? {
              id: f.remediacion_id,
              responsable: f.responsable,
              fechaComprometida: f.fecha_comprometida,
              vencidaAlCorte: f.fecha_comprometida < corte,
              estadoActual: f.estado as EstadoDeRemediacion,
            }
          : null,
    }),
  );
  return { linea: filtro.linea, corte, generadoEn: ahora.toISOString(), cantidad: pasivos.length, pasivos };
}

export type DependenciasDeLaAlerta = { db: Db; concesion: Concesion; reloj?: Reloj };

/** Quién escribe las alertas de remediación vencida en la auditoría. */
export const ACTOR_DE_REMEDIACIONES_VENCIDAS = "sistema:ambiente.remediacion-vencida";

/**
 * La alerta de REQ-AMB-008: por cada plan sin remediar cuya fecha comprometida ya pasó, un aviso por plan y fecha
 * comprometida (una fecha nueva que también vence avisa otra vez), auditado y publicado en el outbox para quien
 * notifique. Idempotente aunque la tarea corra muchas veces. Devuelve las alertas nuevas.
 */
export async function avisarRemediacionesVencidas(deps: DependenciasDeLaAlerta): Promise<DatosRemediacionVencida[]> {
  const hoy = fechaArgentina(ahoraDe(deps.reloj));
  const candidatas = await deps.db
    .selectFrom("ambiente.remediaciones_pasivos as r")
    .select([
      "r.id",
      "r.empresa_id",
      "r.linea",
      "r.ramal",
      "r.pasivo_detectado_id",
      fechaComoTexto("r", "fecha_comprometida"),
    ])
    .where("r.estado", "<>", "remediada")
    .where("r.fecha_comprometida", "<", hoy)
    .where(({ not, exists, selectFrom }) =>
      not(
        exists(
          selectFrom("ambiente.avisos_remediacion as a")
            .select("a.id")
            .whereRef("a.remediacion_id", "=", "r.id")
            .whereRef("a.fecha_comprometida", "=", "r.fecha_comprometida"),
        ),
      ),
    )
    .orderBy("r.id")
    .execute();
  const nuevas: DatosRemediacionVencida[] = [];
  for (const c of candidatas) {
    const alerta: DatosRemediacionVencida = {
      remediacionId: c.id,
      pasivoDetectadoId: c.pasivo_detectado_id,
      empresaId: c.empresa_id,
      linea: c.linea,
      ramal: c.ramal,
      fechaComprometida: c.fecha_comprometida,
    };
    const avisada = await enTransaccion(deps.db, async (trx) => {
      const id = nuevoId("arm");
      const insertado = await trx
        .insertInto("ambiente.avisos_remediacion")
        .values({
          id,
          empresa_id: alerta.empresaId,
          linea: alerta.linea,
          ramal: alerta.ramal,
          remediacion_id: alerta.remediacionId,
          fecha_comprometida: alerta.fechaComprometida,
          conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
        })
        .onConflict((oc) => oc.constraint("un_aviso_por_remediacion_y_fecha").doNothing())
        .returning("id")
        .executeTakeFirst();
      if (!insertado) return false;
      await auditar<TablasDeAmbiente>(trx, {
        actor: ACTOR_DE_REMEDIACIONES_VENCIDAS,
        accion: "avisar",
        recurso: `ambiente.aviso-remediacion/${id}`,
        despues: alerta,
      });
      await publicar(trx, { ...EVENTOS_DE_AMBIENTE.remediacionVencida, datos: alerta });
      return true;
    });
    if (avisada) nuevas.push(alerta);
  }
  return nuevas;
}
