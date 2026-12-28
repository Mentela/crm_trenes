// Casos de uso de las acciones correctivas de los desvíos con verificación de eficacia (REQ-AMB-013; contrato 19.6.3 y
// 19.6.4). Una acción nace de un desvío con análisis de causa, responsable y fecha de implementación; pasa a
// «implementada» solo con evidencia adjunta y a «cerrada» solo con una verificación eficaz con fecha, autor y resultado;
// una verificación «no eficaz» la reabre en la ronda siguiente. La tarea `ambiente.accion-correctiva-vencida` avisa de
// cada fecha de implementación vencida sin implementar.
//
// Autorización por recurso (contrato 7.2.10.2): la acción es de la empresa del usuario y de la línea y el ramal de su
// desvío, que tienen que estar en su alcance; la lectura y cada escritura cargan la acción y llaman `exigir`; los
// listados filtran el alcance en SQL. Si la inspección del desvío se mueve, la acción la sigue (`seguirAlDesvio`).
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId, type Reloj, relojDelSistema } from "@crm/nucleo";
import {
  type DatosAccionCorrectiva,
  type DatosAccionCorrectivaImplementada,
  type DatosAccionCorrectivaVencida,
  type DatosEficaciaVerificada,
  EVENTOS_DE_AMBIENTE,
} from "../contratos.ts";
import type { TablasDeAmbiente } from "../db/esquema.ts";
import {
  accionVencida,
  type DatosDeAccion,
  type EstadoDeAccion,
  erroresDeAccion,
  erroresDeImplementacion,
  erroresDeVerificacion,
  estadoTrasVerificacion,
  type ResultadoDeVerificacion,
} from "../dominio/accionesCorrectivas.ts";
import type { ErrorDeCampo } from "../dominio/captura.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import { exigirSinFaltas } from "../dominio/documentos.ts";
import { erroresDeEvidencias } from "../dominio/inspecciones.ts";
import { type Concesion, fechaArgentina } from "../dominio/lineaDeBase.ts";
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

const TIPO = "Acción correctiva";
const TIPO_DEL_DESVIO = "Desvío";
const recurso = (id: string) => `ambiente.accion-correctiva/${id}`;

export type NuevaAccionCorrectiva = DatosDeAccion & { desvioId: string };

/** Lo que se puede cambiar de una acción abierta, con la versión que se editó. */
export type CambiosDeAccionCorrectiva = Partial<DatosDeAccion> & { version: number };

export type PedidoDeImplementacion = {
  version: number;
  /** `AAAA-MM-DD`: cuándo se implementó. */
  implementadaEl: string;
  evidencias: readonly EvidenciaNueva[];
};

export type PedidoDeVerificacion = {
  version: number;
  /** `AAAA-MM-DD`. */
  verificadaEl: string;
  resultado: ResultadoDeVerificacion;
  observaciones?: string | null | undefined;
};

export type EvidenciaDeAccion = Evidencia & { ronda: number };

export type VerificacionDeEficacia = {
  id: string;
  ronda: number;
  verificadaEl: string;
  /** El autor: el usuario que la registró. */
  verificadaPor: string;
  resultado: ResultadoDeVerificacion;
  observaciones: string | null;
  registradaEn: string;
};

export type ResumenDeAccionCorrectiva = DatosDeAccion & {
  id: string;
  empresaId: string;
  linea: string;
  ramal: string;
  desvioId: string;
  estado: EstadoDeAccion;
  ronda: number;
  /** La fecha de implementación pasó sin implementar (desde el día siguiente). */
  vencida: boolean;
  implementadaEl: string | null;
  implementadaPor: string | null;
  implementadaEn: string | null;
  cerradaEn: string | null;
  registradoPor: string;
  registradoEn: string;
  actualizadoEn: string;
  conservarHasta: string;
  version: number;
};

export type AccionCorrectiva = ResumenDeAccionCorrectiva & {
  evidencias: EvidenciaDeAccion[];
  verificaciones: VerificacionDeEficacia[];
};

function consultaDeAcciones(db: Db | Trx) {
  return db
    .selectFrom("ambiente.acciones_correctivas as a")
    .innerJoin("ambiente.desvios_ambientales as d", "d.id", "a.desvio_id")
    .select([
      "a.id",
      "a.empresa_id",
      "a.linea",
      "a.ramal",
      "a.desvio_id",
      "a.analisis_de_causa",
      "a.descripcion",
      "a.responsable",
      fechaComoTexto("a", "fecha_implementacion"),
      "a.estado",
      "a.ronda",
      sql<string | null>`a.implementada_el::text`.as("implementada_el"),
      "a.implementada_por",
      "a.implementada_en",
      "a.cerrada_en",
      fechaComoTexto("a", "conservar_hasta"),
      "a.version",
      "a.registrado_por",
      "a.registrado_en",
      "a.actualizado_en",
      fechaComoTexto("d", "detectado_el"),
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeAcciones>["executeTakeFirstOrThrow"]>>;

const iso = (instante: Date | string) => new Date(instante).toISOString();

const datosDe = (fila: Fila): DatosDeAccion => ({
  analisisDeCausa: fila.analisis_de_causa,
  descripcion: fila.descripcion,
  responsable: fila.responsable,
  fechaImplementacion: fila.fecha_implementacion,
});

function resumenDe(fila: Fila, hoy: string): ResumenDeAccionCorrectiva {
  const estado = fila.estado as EstadoDeAccion;
  return {
    id: fila.id,
    empresaId: fila.empresa_id,
    linea: fila.linea,
    ramal: fila.ramal,
    desvioId: fila.desvio_id,
    ...datosDe(fila),
    estado,
    ronda: fila.ronda,
    vencida: accionVencida({ estado, fechaImplementacion: fila.fecha_implementacion }, hoy),
    implementadaEl: fila.implementada_el,
    implementadaPor: fila.implementada_por,
    implementadaEn: fila.implementada_en ? iso(fila.implementada_en) : null,
    cerradaEn: fila.cerrada_en ? iso(fila.cerrada_en) : null,
    registradoPor: fila.registrado_por,
    registradoEn: iso(fila.registrado_en),
    actualizadoEn: iso(fila.actualizado_en),
    conservarHasta: fila.conservar_hasta,
    version: fila.version,
  };
}

async function armar(db: Db | Trx, fila: Fila, hoy: string): Promise<AccionCorrectiva> {
  const evidencias = await db
    .selectFrom("ambiente.evidencias_accion_correctiva")
    .selectAll()
    .where("accion_id", "=", fila.id)
    .orderBy("ronda")
    .orderBy("orden")
    .execute();
  const verificaciones = await db
    .selectFrom("ambiente.verificaciones_eficacia")
    .select([
      "id",
      "ronda",
      fechaComoTexto("ambiente.verificaciones_eficacia", "verificada_el"),
      "verificada_por",
      "resultado",
      "observaciones",
      "registrada_en",
    ])
    .where("accion_id", "=", fila.id)
    .orderBy("ronda")
    .execute();
  return {
    ...resumenDe(fila, hoy),
    evidencias: evidencias.map((e) => ({ ...evidenciaDe(e), ronda: e.ronda })),
    verificaciones: verificaciones.map((v) => ({
      id: v.id,
      ronda: v.ronda,
      verificadaEl: v.verificada_el,
      verificadaPor: v.verificada_por,
      resultado: v.resultado as ResultadoDeVerificacion,
      observaciones: v.observaciones,
      registradaEn: iso(v.registrada_en),
    })),
  };
}

const alcanceDe = (fila: { id: string; empresa_id: string; linea: string; ramal: string }, tipo = TIPO) => ({
  tipo,
  id: fila.id,
  empresa: fila.empresa_id,
  linea: fila.linea,
  ramal: fila.ramal,
});

const publicado = (a: ResumenDeAccionCorrectiva): DatosAccionCorrectiva => ({
  accionId: a.id,
  desvioId: a.desvioId,
  empresaId: a.empresaId,
  linea: a.linea,
  ramal: a.ramal,
  fechaImplementacion: a.fechaImplementacion,
  estado: a.estado,
  ronda: a.ronda,
  conservarHasta: a.conservarHasta,
});

/** Lo que queda en la auditoría: el registro sin lo que se calcula a la hora de leer. */
const auditable = ({ vencida: _v, ...resto }: ResumenDeAccionCorrectiva) => resto;

const limpiar = (datos: DatosDeAccion): DatosDeAccion => ({
  analisisDeCausa: datos.analisisDeCausa.trim(),
  descripcion: datos.descripcion.trim(),
  responsable: datos.responsable.trim(),
  fechaImplementacion: datos.fechaImplementacion,
});

const ahoraDe = (reloj: Reloj | undefined) => (reloj ?? relojDelSistema).ahora();

const exigirAccionValida = (errores: readonly ErrorDeCampo[]) =>
  exigirSinFaltas(errores, "accion-correctiva-invalida", "La acción correctiva no es válida");

const noAbierta = () =>
  new ErrorDeDominio({
    codigo: "accion-no-abierta",
    titulo: "La acción correctiva no está abierta",
    estado: 409,
    detalle: "Solo una acción abierta se edita o se implementa: una implementada espera su verificación de eficacia",
  });

const noImplementada = () =>
  new ErrorDeDominio({
    codigo: "accion-no-implementada",
    titulo: "La acción correctiva no está implementada",
    estado: 409,
    detalle: "La eficacia se verifica sobre una acción implementada con su evidencia (contrato 19.6.4)",
  });

async function leerFila(db: Db | Trx, id: string): Promise<Fila | undefined> {
  return consultaDeAcciones(db).where("a.id", "=", id).executeTakeFirst();
}

/** Bloquea la acción para escribirla y la lee; 404 si no existe. */
async function bloquear(trx: Trx, id: string): Promise<Fila> {
  const existe = await trx
    .selectFrom("ambiente.acciones_correctivas")
    .select("id")
    .where("id", "=", id)
    .forUpdate()
    .executeTakeFirst();
  const fila = existe ? await leerFila(trx, id) : undefined;
  if (!fila) throw noEncontrado(TIPO, id);
  return fila;
}

/**
 * Crea una acción correctiva sobre un desvío (REQ-AMB-013): sin desvío de origen, análisis de causa, responsable y
 * fecha de implementación no hay acción. Es de la empresa del usuario: un desvío de otra empresa o fuera de su alcance
 * no existe para él (404).
 */
export async function crearAccionCorrectiva(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  entrada: NuevaAccionCorrectiva,
): Promise<AccionCorrectiva> {
  const hoy = fechaArgentina(ahoraDe(deps.reloj));
  return enTransaccion(deps.db, async (trx) => {
    const desvio = await trx
      .selectFrom("ambiente.desvios_ambientales as d")
      .select(["d.id", "d.empresa_id", "d.linea", "d.ramal", fechaComoTexto("d", "detectado_el")])
      .where("d.id", "=", entrada.desvioId)
      .forUpdate()
      .executeTakeFirst();
    if (!desvio) throw noEncontrado(TIPO_DEL_DESVIO, entrada.desvioId);
    exigir(usuario, "escribir", alcanceDe(desvio, TIPO_DEL_DESVIO));
    // La empresa de la acción es la del usuario autenticado, nunca la del cuerpo ni la de un desvío ajeno.
    if (desvio.empresa_id !== usuario.empresa) throw noEncontrado(TIPO_DEL_DESVIO, entrada.desvioId);
    const datos = limpiar(entrada);
    exigirAccionValida(
      erroresDeAccion(datos, { detectadoEl: desvio.detectado_el, finDeConcesion: deps.concesion.finDeConcesion }),
    );

    const id = nuevoId("acc");
    await trx
      .insertInto("ambiente.acciones_correctivas")
      .values({
        id,
        empresa_id: usuario.empresa,
        linea: desvio.linea,
        ramal: desvio.ramal,
        desvio_id: desvio.id,
        analisis_de_causa: datos.analisisDeCausa,
        descripcion: datos.descripcion,
        responsable: datos.responsable,
        fecha_implementacion: datos.fechaImplementacion,
        conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
        registrado_por: actorDe(usuario),
      })
      .execute();
    const accion = await armar(trx, (await leerFila(trx, id)) as Fila, hoy);
    await auditarSinTextos(trx, {
      de: "accionCorrectiva",
      registro: accion,
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      despues: auditable(accion),
    });
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.accionCorrectivaCreada, datos: publicado(accion) });
    return accion;
  });
}

/** Una acción con su evidencia y sus verificaciones, si el usuario la puede ver; si no, 404. */
export async function leerAccionCorrectiva(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
): Promise<AccionCorrectiva> {
  const fila = await leerFila(deps.db, id);
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", alcanceDe(fila));
  return armar(deps.db, fila, fechaArgentina(ahoraDe(deps.reloj)));
}

export type FiltroDeAccionesCorrectivas = {
  desvioId?: string;
  linea?: string;
  ramal?: string;
  estado?: EstadoDeAccion;
  /** Solo las vencidas sin implementar (`true`) o solo las que no (`false`). */
  vencida?: boolean;
  despuesDe?: string;
  limite?: number;
};

/** Acciones que el usuario puede ver, filtradas por su alcance en la consulta, por id y de a páginas. */
export async function listarAccionesCorrectivas(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDeAccionesCorrectivas = {},
): Promise<{ acciones: ResumenDeAccionCorrectiva[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  const hoy = fechaArgentina(ahoraDe(deps.reloj));
  let consulta = consultaDeAcciones(deps.db)
    .where(condicionDeAlcance(alcance, "a"))
    .orderBy("a.id")
    .limit(limite + 1);
  if (filtro.desvioId) consulta = consulta.where("a.desvio_id", "=", filtro.desvioId);
  if (filtro.linea) consulta = consulta.where("a.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("a.ramal", "=", filtro.ramal);
  if (filtro.estado) consulta = consulta.where("a.estado", "=", filtro.estado);
  // La misma regla que `accionVencida`, en SQL.
  const vencida = sql<boolean>`(a.estado = 'abierta' and a.fecha_implementacion < ${hoy}::date)`;
  if (filtro.vencida === true) consulta = consulta.where(vencida);
  if (filtro.vencida === false) consulta = consulta.where(sql<boolean>`not ${vencida}`);
  if (filtro.despuesDe) consulta = consulta.where("a.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    acciones: pagina.map((fila) => resumenDe(fila, hoy)),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/** Las acciones de un desvío, para mostrarlas con él (el desvío ya pasó por `exigir`). */
export async function accionesDelDesvio(db: Db | Trx, desvioId: string, hoy: string) {
  const filas = await consultaDeAcciones(db).where("a.desvio_id", "=", desvioId).orderBy("a.registrado_en").execute();
  return filas.map((fila) => resumenDe(fila, hoy));
}

/**
 * Edición de una acción abierta: análisis de causa, descripción, responsable y fecha de implementación. La empresa,
 * la línea y el ramal no se editan acá: son los del desvío. Con una versión vieja, 409; una acción implementada o
 * cerrada, también.
 */
export async function editarAccionCorrectiva(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeAccionCorrectiva,
): Promise<AccionCorrectiva> {
  const hoy = fechaArgentina(ahoraDe(deps.reloj));
  return enTransaccion(deps.db, async (trx) => {
    const fila = await bloquear(trx, id);
    exigir(usuario, "escribir", alcanceDe(fila));
    if (cambios.version !== fila.version) throw versionCambiada();
    if (fila.estado !== "abierta") throw noAbierta();

    const antes = datosDe(fila);
    const { version: _, ...pedidos } = cambios;
    const definidos = Object.fromEntries(Object.entries(pedidos).filter(([, valor]) => valor !== undefined));
    const despues = limpiar({ ...antes, ...definidos });
    exigirAccionValida(
      erroresDeAccion(despues, { detectadoEl: fila.detectado_el, finDeConcesion: deps.concesion.finDeConcesion }),
    );
    const cambiados = camposCambiados(antes, despues);
    if (cambiados.length === 0) return armar(trx, fila, hoy);

    const anterior = resumenDe(fila, hoy);
    await trx
      .updateTable("ambiente.acciones_correctivas")
      .set({
        analisis_de_causa: despues.analisisDeCausa,
        descripcion: despues.descripcion,
        responsable: despues.responsable,
        fecha_implementacion: despues.fechaImplementacion,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const accion = await armar(trx, (await leerFila(trx, id)) as Fila, hoy);
    await auditarSinTextos(trx, {
      de: "accionCorrectiva",
      registro: accion,
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      antes: auditable(anterior),
      despues: auditable(accion),
    });
    await publicar(trx, {
      ...EVENTOS_DE_AMBIENTE.accionCorrectivaActualizada,
      datos: { ...publicado(accion), cambios: cambiados, version: accion.version },
    });
    return accion;
  });
}

/**
 * Implementa la acción (REQ-AMB-013): pasa a «implementada» solo con evidencia adjunta de esta ronda. Los archivos se
 * suben al almacén (con huella y bloqueo) antes de abrir la transacción.
 */
export async function implementarAccionCorrectiva(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  pedido: PedidoDeImplementacion,
): Promise<AccionCorrectiva> {
  const ahora = ahoraDe(deps.reloj);
  const hoy = fechaArgentina(ahora);
  const actual = await leerFila(deps.db, id);
  if (!actual) throw noEncontrado(TIPO, id);
  exigir(usuario, "escribir", alcanceDe(actual));
  if (pedido.version !== actual.version) throw versionCambiada();
  if (actual.estado !== "abierta") throw noAbierta();
  exigirAccionValida([
    ...erroresDeImplementacion(pedido.implementadaEl, { detectadoEl: actual.detectado_el, hoy }),
    ...erroresDeEvidencias(pedido.evidencias, "Al menos una evidencia: sin evidencia no pasa a «implementada»"),
  ]);

  const subidas = await subirEvidencias(deps.almacen, `acciones-correctivas/${id}`, "eac", pedido.evidencias);

  return enTransaccion(deps.db, async (trx) => {
    const fila = await bloquear(trx, id);
    exigir(usuario, "escribir", alcanceDe(fila));
    if (pedido.version !== fila.version) throw versionCambiada();
    if (fila.estado !== "abierta") throw noAbierta();

    await trx
      .insertInto("ambiente.evidencias_accion_correctiva")
      .values(
        subidas.map((e, orden) => ({
          ...columnasDeEvidencia(e, orden),
          empresa_id: fila.empresa_id,
          accion_id: id,
          ronda: fila.ronda,
          conservar_hasta: fila.conservar_hasta,
        })),
      )
      .execute();
    const anterior = resumenDe(fila, hoy);
    await trx
      .updateTable("ambiente.acciones_correctivas")
      .set({
        estado: "implementada",
        implementada_el: pedido.implementadaEl,
        implementada_por: actorDe(usuario),
        implementada_en: ahora,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const accion = await armar(trx, (await leerFila(trx, id)) as Fila, hoy);
    await auditarSinTextos(trx, {
      de: "accionCorrectiva",
      registro: accion,
      actor: actorDe(usuario),
      accion: "implementar",
      recurso: recurso(id),
      antes: auditable(anterior),
      despues: { ...auditable(accion), evidencias: subidas },
    });
    const datos: DatosAccionCorrectivaImplementada = {
      ...publicado(accion),
      estado: "implementada",
      implementadaEl: pedido.implementadaEl,
      evidencias: subidas.map(conHuella),
      version: accion.version,
    };
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.accionCorrectivaImplementada, datos });
    return accion;
  });
}

/**
 * Verifica la eficacia de una acción implementada (REQ-AMB-013; contrato 19.6.4), con fecha, autor (el usuario) y
 * resultado: «eficaz» la cierra; «no eficaz» la reabre para una nueva implementación (la ronda siguiente).
 */
export async function verificarEficacia(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  pedido: PedidoDeVerificacion,
): Promise<AccionCorrectiva> {
  const ahora = ahoraDe(deps.reloj);
  const hoy = fechaArgentina(ahora);
  return enTransaccion(deps.db, async (trx) => {
    const fila = await bloquear(trx, id);
    exigir(usuario, "escribir", alcanceDe(fila));
    if (pedido.version !== fila.version) throw versionCambiada();
    if (fila.estado !== "implementada" || fila.implementada_el === null) throw noImplementada();
    const observaciones = pedido.observaciones?.trim() || null;
    exigirAccionValida(
      erroresDeVerificacion(
        { verificadaEl: pedido.verificadaEl, resultado: pedido.resultado, observaciones },
        { implementadaEl: fila.implementada_el, hoy },
      ),
    );

    const verificacionId = nuevoId("vef");
    await trx
      .insertInto("ambiente.verificaciones_eficacia")
      .values({
        id: verificacionId,
        empresa_id: fila.empresa_id,
        accion_id: id,
        ronda: fila.ronda,
        verificada_el: pedido.verificadaEl,
        verificada_por: actorDe(usuario),
        resultado: pedido.resultado,
        observaciones,
        conservar_hasta: fila.conservar_hasta,
      })
      .execute();
    const estado = estadoTrasVerificacion(pedido.resultado);
    const anterior = resumenDe(fila, hoy);
    await trx
      .updateTable("ambiente.acciones_correctivas")
      .set(
        estado === "cerrada"
          ? { estado, cerrada_en: ahora, version: sql<number>`version + 1`, actualizado_en: sql<Date>`now()` }
          : {
              // No eficaz: se reabre y la próxima implementación es la ronda siguiente, con su propia evidencia.
              estado,
              ronda: fila.ronda + 1,
              implementada_el: null,
              implementada_por: null,
              implementada_en: null,
              version: sql<number>`version + 1`,
              actualizado_en: sql<Date>`now()`,
            },
      )
      .where("id", "=", id)
      .execute();
    const accion = await armar(trx, (await leerFila(trx, id)) as Fila, hoy);
    await auditarSinTextos(trx, {
      de: "accionCorrectiva",
      registro: accion,
      actor: actorDe(usuario),
      accion: "verificar",
      recurso: recurso(id),
      antes: auditable(anterior),
      despues: { ...auditable(accion), verificacion: accion.verificaciones.at(-1) },
    });
    const datos: DatosEficaciaVerificada = {
      ...publicado(accion),
      verificacionId,
      rondaVerificada: fila.ronda,
      verificadaEl: pedido.verificadaEl,
      resultado: pedido.resultado,
      version: accion.version,
    };
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.eficaciaVerificada, datos });
    return accion;
  });
}

/**
 * Las acciones siguen a su desvío cuando su inspección cambia de línea o de ramal, en la transacción de esa edición
 * (que ya exigió el alcance sobre la ubicación nueva): cada una queda auditada y publicada como un cambio.
 */
export async function seguirAlDesvio(
  trx: Trx,
  usuario: Usuario,
  desvioId: string,
  ubicacion: { linea: string; ramal: string },
  hoy: string,
): Promise<void> {
  const acciones = await trx
    .selectFrom("ambiente.acciones_correctivas")
    .select("id")
    .where("desvio_id", "=", desvioId)
    .orderBy("id")
    .forUpdate()
    .execute();
  for (const { id } of acciones) {
    const fila = (await leerFila(trx, id)) as Fila;
    const cambiados = camposCambiados({ linea: fila.linea, ramal: fila.ramal }, ubicacion);
    if (cambiados.length === 0) continue;
    exigir(usuario, "escribir", alcanceDe({ ...fila, ...ubicacion }));
    const anterior = resumenDe(fila, hoy);
    await trx
      .updateTable("ambiente.acciones_correctivas")
      .set({
        linea: ubicacion.linea,
        ramal: ubicacion.ramal,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const accion = resumenDe((await leerFila(trx, id)) as Fila, hoy);
    await auditarSinTextos(trx, {
      de: "accionCorrectiva",
      registro: accion,
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      antes: auditable(anterior),
      despues: auditable(accion),
    });
    await publicar(trx, {
      ...EVENTOS_DE_AMBIENTE.accionCorrectivaActualizada,
      datos: { ...publicado(accion), cambios: cambiados, version: accion.version },
    });
  }
}

export type DependenciasDeLaAlertaDeAcciones = { db: Db; concesion: Concesion; reloj?: Reloj };

/** Quién escribe las alertas de acción correctiva vencida en la auditoría. */
export const ACTOR_DE_ACCIONES_VENCIDAS = "sistema:ambiente.accion-correctiva-vencida";

/**
 * La alerta de REQ-AMB-013: por cada acción abierta cuya fecha de implementación ya pasó, un aviso por acción y fecha
 * (una fecha nueva que también vence avisa otra vez), auditado y publicado en el outbox para quien notifique.
 * Idempotente aunque la tarea corra muchas veces. Devuelve las alertas nuevas.
 */
export async function avisarAccionesVencidas(
  deps: DependenciasDeLaAlertaDeAcciones,
): Promise<DatosAccionCorrectivaVencida[]> {
  const hoy = fechaArgentina(ahoraDe(deps.reloj));
  const candidatas = await deps.db
    .selectFrom("ambiente.acciones_correctivas as a")
    .select(["a.id", "a.empresa_id", "a.linea", "a.ramal", "a.desvio_id", fechaComoTexto("a", "fecha_implementacion")])
    .where("a.estado", "=", "abierta")
    .where("a.fecha_implementacion", "<", hoy)
    .where(({ not, exists, selectFrom }) =>
      not(
        exists(
          selectFrom("ambiente.avisos_accion_correctiva as v")
            .select("v.id")
            .whereRef("v.accion_id", "=", "a.id")
            .whereRef("v.fecha_implementacion", "=", "a.fecha_implementacion"),
        ),
      ),
    )
    .orderBy("a.id")
    .execute();
  const nuevas: DatosAccionCorrectivaVencida[] = [];
  for (const c of candidatas) {
    const alerta: DatosAccionCorrectivaVencida = {
      accionId: c.id,
      desvioId: c.desvio_id,
      empresaId: c.empresa_id,
      linea: c.linea,
      ramal: c.ramal,
      fechaImplementacion: c.fecha_implementacion,
    };
    const avisada = await enTransaccion(deps.db, async (trx) => {
      const id = nuevoId("aac");
      const insertado = await trx
        .insertInto("ambiente.avisos_accion_correctiva")
        .values({
          id,
          empresa_id: alerta.empresaId,
          linea: alerta.linea,
          ramal: alerta.ramal,
          accion_id: alerta.accionId,
          fecha_implementacion: alerta.fechaImplementacion,
          conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
        })
        .onConflict((oc) => oc.constraint("un_aviso_por_accion_y_fecha").doNothing())
        .returning("id")
        .executeTakeFirst();
      if (!insertado) return false;
      await auditar<TablasDeAmbiente>(trx, {
        actor: ACTOR_DE_ACCIONES_VENCIDAS,
        accion: "avisar",
        recurso: `ambiente.aviso-accion-correctiva/${id}`,
        despues: alerta,
      });
      await publicar(trx, { ...EVENTOS_DE_AMBIENTE.accionCorrectivaVencida, datos: alerta });
      return true;
    });
    if (avisada) nuevas.push(alerta);
  }
  return nuevas;
}
