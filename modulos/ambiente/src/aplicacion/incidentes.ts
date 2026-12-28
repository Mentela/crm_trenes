// Casos de uso de los incidentes ambientales que nacen de los sucesos (REQ-AMB-010; técnico 2.1.1.1 inc. 5; SO-001
// III.1.3; Disposiciones de Seguridad Operativa X.3.5; contrato 8.9.3 inc. 7). El suscriptor del worker
// (`ambiente.incidentes-desde-sucesos`) abre el incidente cuando sucesos registra o actualiza un incendio, un derrame o
// un daño ambiental, vinculado al suceso y con su empresa, línea, ramal y km (uno por suceso: idempotente). Después,
// quien tiene el incidente en su alcance evalúa el impacto, registra las medidas de contención con su evidencia, deja
// el aviso del derrame a Seguridad del Trabajo con hora y constancia, y lo cierra con la evidencia de las medidas o el
// fundamento de que no hacían falta.
//
// Autorización por recurso (contrato 7.2.10.2): la lectura y cada escritura cargan el incidente y llaman `exigir`; el
// listado filtra el alcance en SQL (`filtroDeAlcance`). El incidente no se da de alta por la API: nace del suceso.
import { enTransaccion, sql } from "@crm/db";
import { type Evento, publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId, type Reloj, relojDelSistema } from "@crm/nucleo";
import {
  type DatosDerrameAvisado,
  type DatosImpactoEvaluado,
  type DatosIncidenteAmbiental,
  type DatosIncidenteCerrado,
  type DatosMedidaDeContencion,
  EVENTOS_DE_AMBIENTE,
} from "../contratos.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import { exigirSinFaltas } from "../dominio/documentos.ts";
import {
  type ComponenteAfectado,
  type DatosDeAviso,
  type DatosDeEvaluacion,
  diaDelSuceso,
  type EstadoDeIncidente,
  EVENTOS_DE_SUCESOS_QUE_ABREN,
  erroresDeAviso,
  erroresDeCierre,
  erroresDeEvaluacion,
  erroresDeMedida,
  leerSucesoAmbiental,
  type MagnitudDeImpacto,
  type MedioDeAviso,
  type OrigenDeIncidente,
  requiereAvisoASeguridad,
  unirOrigenes,
  VERSION_DEL_EVENTO_DE_SUCESOS,
} from "../dominio/incidentes.ts";
import { type Concesion, fechaArgentina } from "../dominio/lineaDeBase.ts";
import {
  actorDe,
  alcanceDeLectura,
  columnasDeDocumento,
  condicionDeAlcance,
  type Db,
  type DependenciasDeLineaDeBase,
  type Documento,
  type DocumentoNuevo,
  documentoDe,
  fechaComoTexto,
  limiteDeListado,
  subirDocumento,
  type Trx,
  versionCambiada,
} from "./comun.ts";
import {
  columnasDeEvidencia,
  conHuella,
  type Evidencia,
  type EvidenciaNueva,
  evidenciaDe,
  subirEvidencias,
} from "./evidencias.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

const TIPO = "Incidente ambiental";
const recurso = (id: string) => `ambiente.incidente/${id}`;

/** Quién abre y actualiza los incidentes desde los eventos de sucesos, en la auditoría. */
export const ACTOR_DE_INCIDENTES = "sistema:ambiente.incidentes-desde-sucesos";

export type EvaluacionDelImpacto = {
  magnitud: MagnitudDeImpacto;
  componentes: ComponenteAfectado[];
  descripcion: string;
  evaluadoPor: string;
  evaluadoEn: string;
};

export type CierreDelIncidente = {
  cerradoPor: string;
  cerradoEn: string;
  /** Sin medidas: por qué no hacían falta. */
  fundamento: string | null;
};

export type MedidaDeContencion = {
  id: string;
  descripcion: string;
  responsable: string;
  aplicadaEl: string;
  registradaPor: string;
  registradaEn: string;
  evidencias: Evidencia[];
};

export type AvisoASeguridad = {
  id: string;
  avisadoEn: string;
  destinatario: string;
  medio: MedioDeAviso;
  constancia: string;
  /** El documento que respalda la constancia, con su huella, si se adjuntó. */
  documento: Documento | null;
  registradoPor: string;
  registradoEn: string;
};

export type ResumenDeIncidente = {
  id: string;
  empresaId: string;
  linea: string;
  ramal: string;
  km: number;
  sucesoId: string;
  sucesoNumero: string;
  horaSuceso: string;
  origenes: OrigenDeIncidente[];
  requiereAvisoASeguridad: boolean;
  /** Hubo derrame y todavía no se registró el aviso a Seguridad del Trabajo. */
  avisoPendiente: boolean;
  estado: EstadoDeIncidente;
  evaluacion: EvaluacionDelImpacto | null;
  cierre: CierreDelIncidente | null;
  abiertoEn: string;
  actualizadoEn: string;
  conservarHasta: string;
  version: number;
};

export type IncidenteAmbiental = ResumenDeIncidente & {
  medidas: MedidaDeContencion[];
  avisoASeguridad: AvisoASeguridad | null;
};

export type PedidoDeEvaluacion = DatosDeEvaluacion & { version: number };

export type PedidoDeMedida = {
  version: number;
  descripcion: string;
  responsable: string;
  /** `AAAA-MM-DD`. */
  aplicadaEl: string;
  evidencias: readonly EvidenciaNueva[];
};

export type PedidoDeAviso = DatosDeAviso & { version: number; documento?: DocumentoNuevo | null | undefined };

export type PedidoDeCierreDeIncidente = { version: number; fundamento?: string | null | undefined };

const iso = (instante: Date | string) => new Date(instante).toISOString();
const ahoraDe = (reloj: Reloj | undefined) => (reloj ?? relojDelSistema).ahora();

function consultaDeIncidentes(db: Db | Trx) {
  return db
    .selectFrom("ambiente.incidentes_ambientales as i")
    .leftJoin("ambiente.avisos_seguridad_trabajo as a", "a.incidente_id", "i.id")
    .select([
      "i.id",
      "i.empresa_id",
      "i.linea",
      "i.ramal",
      "i.km",
      "i.suceso_id",
      "i.suceso_numero",
      "i.hora_suceso",
      "i.origenes",
      "i.estado",
      "i.impacto_magnitud",
      "i.impacto_componentes",
      "i.impacto_descripcion",
      "i.evaluado_por",
      "i.evaluado_en",
      "i.fundamento_cierre",
      "i.cerrado_por",
      "i.cerrado_en",
      "i.suceso_actualizado_en",
      "i.abierto_en",
      "i.actualizado_en",
      fechaComoTexto("i", "conservar_hasta"),
      "i.version",
      "a.id as aviso_id",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeIncidentes>["executeTakeFirstOrThrow"]>>;

function resumenDe(fila: Fila): ResumenDeIncidente {
  const requiere = requiereAvisoASeguridad(fila.origenes);
  return {
    id: fila.id,
    empresaId: fila.empresa_id,
    linea: fila.linea,
    ramal: fila.ramal,
    km: Number(fila.km),
    sucesoId: fila.suceso_id,
    sucesoNumero: fila.suceso_numero,
    horaSuceso: iso(fila.hora_suceso),
    origenes: fila.origenes as OrigenDeIncidente[],
    requiereAvisoASeguridad: requiere,
    avisoPendiente: requiere && fila.aviso_id === null,
    estado: fila.estado as EstadoDeIncidente,
    evaluacion:
      fila.impacto_magnitud === null
        ? null
        : {
            magnitud: fila.impacto_magnitud as MagnitudDeImpacto,
            componentes: (fila.impacto_componentes ?? []) as ComponenteAfectado[],
            descripcion: fila.impacto_descripcion ?? "",
            evaluadoPor: fila.evaluado_por ?? "",
            evaluadoEn: iso(fila.evaluado_en ?? new Date(0)),
          },
    cierre:
      fila.cerrado_en === null
        ? null
        : { cerradoPor: fila.cerrado_por ?? "", cerradoEn: iso(fila.cerrado_en), fundamento: fila.fundamento_cierre },
    abiertoEn: iso(fila.abierto_en),
    actualizadoEn: iso(fila.actualizado_en),
    conservarHasta: fila.conservar_hasta,
    version: fila.version,
  };
}

async function armar(db: Db | Trx, fila: Fila): Promise<IncidenteAmbiental> {
  const medidas = await db
    .selectFrom("ambiente.medidas_contencion")
    .select([
      "id",
      "descripcion",
      "responsable",
      fechaComoTexto("ambiente.medidas_contencion", "aplicada_el"),
      "registrada_por",
      "registrada_en",
    ])
    .where("incidente_id", "=", fila.id)
    .orderBy("registrada_en")
    .orderBy("id")
    .execute();
  const evidencias = medidas.length
    ? await db
        .selectFrom("ambiente.evidencias_medida_contencion")
        .selectAll()
        .where(
          "medida_id",
          "in",
          medidas.map((m) => m.id),
        )
        .orderBy("orden")
        .execute()
    : [];
  const aviso = await db
    .selectFrom("ambiente.avisos_seguridad_trabajo")
    .selectAll()
    .where("incidente_id", "=", fila.id)
    .executeTakeFirst();
  return {
    ...resumenDe(fila),
    medidas: medidas.map((m) => ({
      id: m.id,
      descripcion: m.descripcion,
      responsable: m.responsable,
      aplicadaEl: m.aplicada_el,
      registradaPor: m.registrada_por,
      registradaEn: iso(m.registrada_en),
      evidencias: evidencias.filter((e) => e.medida_id === m.id).map(evidenciaDe),
    })),
    avisoASeguridad: aviso
      ? {
          id: aviso.id,
          avisadoEn: iso(aviso.avisado_en),
          destinatario: aviso.destinatario,
          medio: aviso.medio as MedioDeAviso,
          constancia: aviso.constancia,
          documento:
            aviso.documento_clave === null
              ? null
              : documentoDe({
                  documento_clave: aviso.documento_clave,
                  documento_version: aviso.documento_version ?? "",
                  documento_huella: aviso.documento_huella ?? "",
                  documento_tipo: aviso.documento_tipo ?? "",
                  documento_tamano: aviso.documento_tamano ?? 0,
                }),
          registradoPor: aviso.registrado_por,
          registradoEn: iso(aviso.registrado_en),
        }
      : null,
  };
}

const publicado = (i: ResumenDeIncidente): DatosIncidenteAmbiental => ({
  incidenteId: i.id,
  sucesoId: i.sucesoId,
  sucesoNumero: i.sucesoNumero,
  empresaId: i.empresaId,
  linea: i.linea,
  ramal: i.ramal,
  km: i.km,
  horaSuceso: i.horaSuceso,
  origenes: i.origenes,
  requiereAvisoASeguridad: i.requiereAvisoASeguridad,
  estado: i.estado,
  conservarHasta: i.conservarHasta,
});

/** Lo que queda en la auditoría: el registro sin lo que se calcula a la hora de leer. */
const auditable = ({ avisoPendiente: _a, requiereAvisoASeguridad: _r, ...resto }: ResumenDeIncidente) => resto;

const alcanceDe = (fila: { id: string; empresa_id: string; linea: string; ramal: string }) => ({
  tipo: TIPO,
  id: fila.id,
  empresa: fila.empresa_id,
  linea: fila.linea,
  ramal: fila.ramal,
});

async function leerFila(db: Db | Trx, id: string): Promise<Fila | undefined> {
  return consultaDeIncidentes(db).where("i.id", "=", id).executeTakeFirst();
}

/** Bloquea el incidente para escribirlo y lo lee; 404 si no existe. */
async function bloquear(trx: Trx, id: string): Promise<Fila> {
  const existe = await trx
    .selectFrom("ambiente.incidentes_ambientales")
    .select("id")
    .where("id", "=", id)
    .forUpdate()
    .executeTakeFirst();
  const fila = existe ? await leerFila(trx, id) : undefined;
  if (!fila) throw noEncontrado(TIPO, id);
  return fila;
}

const incidenteCerrado = () =>
  new ErrorDeDominio({
    codigo: "incidente-cerrado",
    titulo: "El incidente ambiental está cerrado",
    estado: 409,
    detalle: "Un incidente cerrado con su evidencia o su fundamento no cambia (REQ-AMB-010)",
  });

const avisoYaRegistrado = () =>
  new ErrorDeDominio({
    codigo: "aviso-ya-registrado",
    titulo: "El aviso a Seguridad del Trabajo ya está registrado",
    estado: 409,
    detalle: "Cada incidente tiene un aviso, que no se modifica",
  });

const exigirValido = (errores: Parameters<typeof exigirSinFaltas>[0]) =>
  exigirSinFaltas(errores, "incidente-invalido", "El pedido sobre el incidente ambiental no es válido");

/**
 * Comprobaciones comunes de una escritura sobre un incidente: existe, está en el alcance del usuario (404 si no),
 * la versión es la vigente (409) y sigue abierto (409).
 */
function exigirEscritura(usuario: Usuario, fila: Fila, version: number) {
  exigir(usuario, "escribir", alcanceDe(fila));
  if (version !== fila.version) throw versionCambiada();
  if (fila.estado !== "abierto") throw incidenteCerrado();
}

/** Sube la versión del incidente en la transacción de una escritura sobre él (medida, aviso). */
const subirVersion = (trx: Trx, id: string) =>
  trx
    .updateTable("ambiente.incidentes_ambientales")
    .set({ version: sql<number>`version + 1`, actualizado_en: sql<Date>`now()` })
    .where("id", "=", id)
    .execute();

// --- El suscriptor -----------------------------------------------------------------------------------------------

export type ResultadoDelSuceso = "abierto" | "actualizado" | "sin_cambios" | "no_aplica";

/**
 * REQ-AMB-010: lo que hace el suscriptor con `sucesos.suceso-registrado` o `sucesos.suceso-actualizado` (versión 1),
 * en la transacción donde el worker marca la recepción. Un suceso de tipo incendio o derrame, o marcado con incendio,
 * derrame o daño ambiental, abre el incidente vinculado, con la empresa, la línea, el ramal y el km del evento; si el
 * incidente del suceso ya existe (el mismo evento otra vez, o un cambio del suceso), suma los orígenes nuevos y, si el
 * evento es más nuevo que el último aplicado y el incidente sigue abierto, sigue la ubicación del suceso. Nunca abre
 * dos incidentes para un suceso. Audita y publica en la misma transacción.
 */
export async function incidenteDesdeSuceso(
  trx: Trx,
  evento: Evento,
  contexto: { concesion: Concesion },
): Promise<ResultadoDelSuceso> {
  if (!(EVENTOS_DE_SUCESOS_QUE_ABREN as readonly string[]).includes(evento.tipo)) return "no_aplica";
  // Un cambio incompatible de sucesos sube la versión y convive con la anterior (ADR 0009 §3): esta solo lee la 1.
  if (evento.version !== VERSION_DEL_EVENTO_DE_SUCESOS) return "no_aplica";
  const suceso = leerSucesoAmbiental(evento.datos);
  if (!suceso) return "no_aplica";
  const ocurrido = new Date(evento.ocurrido);

  const id = nuevoId("iam");
  const insertado = await trx
    .insertInto("ambiente.incidentes_ambientales")
    .values({
      id,
      empresa_id: suceso.empresaId,
      linea: suceso.linea,
      ramal: suceso.ramal,
      km: suceso.km,
      suceso_id: suceso.sucesoId,
      suceso_numero: suceso.numero,
      hora_suceso: suceso.horaSuceso,
      origenes: suceso.origenes,
      suceso_actualizado_en: ocurrido,
      conservar_hasta: conservarHasta(contexto.concesion.finDeConcesion),
    })
    .onConflict((oc) => oc.column("suceso_id").doNothing())
    .returning("id")
    .executeTakeFirst();
  if (insertado) {
    const incidente = resumenDe((await leerFila(trx, id)) as Fila);
    await auditarSinTextos(trx, {
      de: "incidente",
      registro: incidente,
      actor: ACTOR_DE_INCIDENTES,
      accion: "crear",
      recurso: recurso(id),
      despues: { ...auditable(incidente), eventoId: evento.id },
    });
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.incidenteAbierto, datos: publicado(incidente) });
    return "abierto";
  }

  const existente = await trx
    .selectFrom("ambiente.incidentes_ambientales")
    .select(["id"])
    .where("suceso_id", "=", suceso.sucesoId)
    .forUpdate()
    .executeTakeFirstOrThrow();
  const fila = (await leerFila(trx, existente.id)) as Fila;
  // Cerrado con su evidencia o su fundamento, no cambia (lo rechaza también la base).
  if (fila.estado !== "abierto") return "sin_cambios";

  const masNuevo = ocurrido.getTime() > new Date(fila.suceso_actualizado_en).getTime();
  const antes = { linea: fila.linea, ramal: fila.ramal, km: Number(fila.km), origenes: fila.origenes.join(",") };
  const origenes = unirOrigenes(fila.origenes, suceso.origenes);
  const despues = {
    ...(masNuevo ? { linea: suceso.linea, ramal: suceso.ramal, km: suceso.km } : antes),
    origenes: origenes.join(","),
  };
  const cambiados = (Object.keys(despues) as (keyof typeof despues)[]).filter((c) => antes[c] !== despues[c]);
  if (cambiados.length === 0) {
    if (masNuevo) {
      await trx
        .updateTable("ambiente.incidentes_ambientales")
        .set({ suceso_actualizado_en: ocurrido })
        .where("id", "=", fila.id)
        .execute();
    }
    return "sin_cambios";
  }

  const anterior = resumenDe(fila);
  await trx
    .updateTable("ambiente.incidentes_ambientales")
    .set({
      linea: despues.linea,
      ramal: despues.ramal,
      km: despues.km,
      origenes,
      ...(masNuevo ? { suceso_actualizado_en: ocurrido } : {}),
      version: sql<number>`version + 1`,
      actualizado_en: sql<Date>`now()`,
    })
    .where("id", "=", fila.id)
    .execute();
  const incidente = resumenDe((await leerFila(trx, fila.id)) as Fila);
  await auditarSinTextos(trx, {
    de: "incidente",
    registro: incidente,
    actor: ACTOR_DE_INCIDENTES,
    accion: "modificar",
    recurso: recurso(fila.id),
    antes: auditable(anterior),
    despues: { ...auditable(incidente), eventoId: evento.id },
  });
  await publicar(trx, {
    ...EVENTOS_DE_AMBIENTE.incidenteActualizado,
    datos: { ...publicado(incidente), cambios: cambiados, version: incidente.version },
  });
  return "actualizado";
}

// --- Lectura -----------------------------------------------------------------------------------------------------

/** Un incidente con sus medidas y el aviso, si el usuario lo puede ver; si no existe o es de otro alcance, 404. */
export async function leerIncidente(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
): Promise<IncidenteAmbiental> {
  const fila = await leerFila(deps.db, id);
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", alcanceDe(fila));
  return armar(deps.db, fila);
}

export type FiltroDeIncidentes = {
  linea?: string;
  ramal?: string;
  estado?: EstadoDeIncidente;
  origen?: OrigenDeIncidente;
  /** Solo los derrames sin el aviso a Seguridad del Trabajo (`true`) o solo los demás (`false`). */
  avisoPendiente?: boolean;
  sucesoId?: string;
  despuesDe?: string;
  limite?: number;
};

/** Incidentes que el usuario puede ver, filtrados por su alcance en la consulta, por id y de a páginas. */
export async function listarIncidentes(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDeIncidentes = {},
): Promise<{ incidentes: ResumenDeIncidente[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeIncidentes(deps.db)
    .where(condicionDeAlcance(alcance, "i"))
    .orderBy("i.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("i.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("i.ramal", "=", filtro.ramal);
  if (filtro.estado) consulta = consulta.where("i.estado", "=", filtro.estado);
  if (filtro.origen) consulta = consulta.where(sql<boolean>`${filtro.origen} = any(i.origenes)`);
  if (filtro.sucesoId) consulta = consulta.where("i.suceso_id", "=", filtro.sucesoId);
  // La misma regla que `avisoPendiente` de `resumenDe`, en SQL.
  const pendiente = sql<boolean>`('derrame' = any(i.origenes) and a.id is null)`;
  if (filtro.avisoPendiente === true) consulta = consulta.where(pendiente);
  if (filtro.avisoPendiente === false) consulta = consulta.where(sql<boolean>`not ${pendiente}`);
  if (filtro.despuesDe) consulta = consulta.where("i.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    incidentes: pagina.map(resumenDe),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

// --- Escrituras --------------------------------------------------------------------------------------------------

/** REQ-AMB-010: evalúa (o vuelve a evaluar, mientras está abierto) el impacto del incidente. */
export async function evaluarImpacto(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  pedido: PedidoDeEvaluacion,
): Promise<IncidenteAmbiental> {
  const datos: DatosDeEvaluacion = {
    magnitud: pedido.magnitud,
    componentes: [...pedido.componentes],
    descripcion: pedido.descripcion.trim(),
  };
  return enTransaccion(deps.db, async (trx) => {
    const fila = await bloquear(trx, id);
    exigirEscritura(usuario, fila, pedido.version);
    exigirValido(erroresDeEvaluacion(datos));
    const anterior = resumenDe(fila);
    await trx
      .updateTable("ambiente.incidentes_ambientales")
      .set({
        impacto_magnitud: datos.magnitud,
        impacto_componentes: [...datos.componentes],
        impacto_descripcion: datos.descripcion,
        evaluado_por: actorDe(usuario),
        evaluado_en: ahoraDe(deps.reloj),
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const incidente = await armar(trx, (await leerFila(trx, id)) as Fila);
    await auditarSinTextos(trx, {
      de: "incidente",
      registro: incidente,
      actor: actorDe(usuario),
      accion: "evaluar",
      recurso: recurso(id),
      antes: auditable(anterior),
      despues: auditable(incidente),
    });
    const evaluado: DatosImpactoEvaluado = {
      ...publicado(incidente),
      magnitud: datos.magnitud,
      componentes: [...datos.componentes],
      version: incidente.version,
    };
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.impactoEvaluado, datos: evaluado });
    return incidente;
  });
}

/**
 * REQ-AMB-010: registra una medida de contención con su evidencia, que se sube al almacén (con huella y bloqueo) antes
 * de abrir la transacción. La medida y su evidencia no se modifican después.
 */
export async function registrarMedidaDeContencion(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  pedido: PedidoDeMedida,
): Promise<IncidenteAmbiental> {
  const hoy = fechaArgentina(ahoraDe(deps.reloj));
  const datos = {
    descripcion: pedido.descripcion.trim(),
    responsable: pedido.responsable.trim(),
    aplicadaEl: pedido.aplicadaEl,
    evidencias: pedido.evidencias,
  };
  const actual = await leerFila(deps.db, id);
  if (!actual) throw noEncontrado(TIPO, id);
  exigirEscritura(usuario, actual, pedido.version);
  exigirValido(erroresDeMedida(datos, { hoy, diaDelSuceso: diaDelSuceso(actual.hora_suceso) }));

  const medidaId = nuevoId("mco");
  const subidas = await subirEvidencias(deps.almacen, `incidentes/${id}/medidas/${medidaId}`, "emc", pedido.evidencias);

  return enTransaccion(deps.db, async (trx) => {
    const fila = await bloquear(trx, id);
    exigirEscritura(usuario, fila, pedido.version);
    await trx
      .insertInto("ambiente.medidas_contencion")
      .values({
        id: medidaId,
        empresa_id: fila.empresa_id,
        incidente_id: id,
        descripcion: datos.descripcion,
        responsable: datos.responsable,
        aplicada_el: datos.aplicadaEl,
        registrada_por: actorDe(usuario),
        conservar_hasta: fila.conservar_hasta,
      })
      .execute();
    await trx
      .insertInto("ambiente.evidencias_medida_contencion")
      .values(
        subidas.map((e, orden) => ({
          ...columnasDeEvidencia(e, orden),
          empresa_id: fila.empresa_id,
          medida_id: medidaId,
          conservar_hasta: fila.conservar_hasta,
        })),
      )
      .execute();
    await subirVersion(trx, id);
    const incidente = await armar(trx, (await leerFila(trx, id)) as Fila);
    await auditarSinTextos(trx, {
      de: "medidaDeContencion",
      registro: incidente,
      actor: actorDe(usuario),
      accion: "registrar-medida",
      recurso: recurso(id),
      despues: {
        medidaId,
        descripcion: datos.descripcion,
        responsable: datos.responsable,
        aplicadaEl: datos.aplicadaEl,
        evidencias: subidas,
        version: incidente.version,
      },
    });
    const registrada: DatosMedidaDeContencion = {
      ...publicado(incidente),
      medidaId,
      aplicadaEl: datos.aplicadaEl,
      evidencias: subidas.map(conHuella),
      version: incidente.version,
    };
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.medidaDeContencionRegistrada, datos: registrada });
    return incidente;
  });
}

/**
 * REQ-AMB-010 (Disposiciones de Seguridad Operativa X.3.5): deja el aviso del derrame a Seguridad del Trabajo con su
 * hora, el destinatario, el medio y la constancia (y el documento que la respalda, con huella, si lo hay). Uno por
 * incidente: no se modifica.
 */
export async function registrarAvisoASeguridad(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  pedido: PedidoDeAviso,
): Promise<IncidenteAmbiental> {
  const ahora = ahoraDe(deps.reloj);
  const datos: DatosDeAviso = {
    avisadoEn: pedido.avisadoEn,
    destinatario: pedido.destinatario.trim(),
    medio: pedido.medio,
    constancia: pedido.constancia.trim(),
  };
  const actual = await leerFila(deps.db, id);
  if (!actual) throw noEncontrado(TIPO, id);
  exigirEscritura(usuario, actual, pedido.version);
  if (actual.aviso_id !== null) throw avisoYaRegistrado();
  exigirValido(erroresDeAviso(datos, { ahora, horaSuceso: iso(actual.hora_suceso) }));

  const avisoId = nuevoId("ast");
  const documento = pedido.documento
    ? await subirDocumento(deps.almacen, `incidentes/${id}/aviso-${avisoId}`, pedido.documento)
    : null;

  return enTransaccion(deps.db, async (trx) => {
    const fila = await bloquear(trx, id);
    exigirEscritura(usuario, fila, pedido.version);
    if (fila.aviso_id !== null) throw avisoYaRegistrado();
    await trx
      .insertInto("ambiente.avisos_seguridad_trabajo")
      .values({
        id: avisoId,
        empresa_id: fila.empresa_id,
        incidente_id: id,
        avisado_en: new Date(datos.avisadoEn),
        destinatario: datos.destinatario,
        medio: datos.medio,
        constancia: datos.constancia,
        ...(documento ? columnasDeDocumento(documento) : {}),
        registrado_por: actorDe(usuario),
        conservar_hasta: fila.conservar_hasta,
      })
      .execute();
    await subirVersion(trx, id);
    const incidente = await armar(trx, (await leerFila(trx, id)) as Fila);
    await auditarSinTextos(trx, {
      de: "avisoASeguridad",
      registro: incidente,
      actor: actorDe(usuario),
      accion: "registrar-aviso",
      recurso: recurso(id),
      despues: { ...incidente.avisoASeguridad, version: incidente.version },
    });
    const avisado: DatosDerrameAvisado = {
      ...publicado(incidente),
      avisoId,
      avisadoEn: new Date(datos.avisadoEn).toISOString(),
      medio: datos.medio,
      documentoHuella: documento?.huella ?? null,
      version: incidente.version,
    };
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.derrameAvisado, datos: avisado });
    return incidente;
  });
}

/**
 * REQ-AMB-010: cierra el incidente. No se cierra sin la evaluación del impacto, sin la evidencia de las medidas o el
 * fundamento de que no hacían falta, ni, con derrame, sin el aviso a Seguridad del Trabajo (lo rechaza también la base).
 */
export async function cerrarIncidente(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  pedido: PedidoDeCierreDeIncidente,
): Promise<IncidenteAmbiental> {
  const fundamento = pedido.fundamento?.trim() || null;
  return enTransaccion(deps.db, async (trx) => {
    const fila = await bloquear(trx, id);
    exigirEscritura(usuario, fila, pedido.version);
    const { cantidad } = await trx
      .selectFrom("ambiente.medidas_contencion")
      .select((eb) => eb.fn.countAll<string>().as("cantidad"))
      .where("incidente_id", "=", id)
      .executeTakeFirstOrThrow();
    const medidas = Number(cantidad);
    exigirValido(
      erroresDeCierre({
        evaluado: fila.impacto_magnitud !== null,
        medidas,
        fundamento,
        origenes: fila.origenes,
        avisado: fila.aviso_id !== null,
      }),
    );
    const anterior = resumenDe(fila);
    await trx
      .updateTable("ambiente.incidentes_ambientales")
      .set({
        estado: "cerrado",
        fundamento_cierre: fundamento,
        cerrado_por: actorDe(usuario),
        cerrado_en: ahoraDe(deps.reloj),
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const incidente = await armar(trx, (await leerFila(trx, id)) as Fila);
    await auditarSinTextos(trx, {
      de: "incidente",
      registro: incidente,
      actor: actorDe(usuario),
      accion: "cerrar",
      recurso: recurso(id),
      antes: auditable(anterior),
      despues: auditable(incidente),
    });
    const cerrado: DatosIncidenteCerrado = {
      ...publicado(incidente),
      cerradoEn: incidente.cierre?.cerradoEn ?? iso(ahoraDe(deps.reloj)),
      conFundamento: fundamento !== null,
      medidas,
      version: incidente.version,
    };
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.incidenteCerrado, datos: cerrado });
    return incidente;
  });
}
