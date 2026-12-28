// Casos de uso de la gestión social (REQ-AMB-012; contrato 19.1.1, 19.3.1 y 19.6.8; 1.1.1.151: normas de desempeño de la
// IFC): reuniones con la comunidad, convenios y permisos de paso con su documento con huella (el vencimiento de un
// convenio o permiso lo avisa `avisarVencimientos`), y reclamos de la comunidad con recepción, estado y respuesta
// fechada; el reclamo sin respuesta pasado su plazo lo alerta `avisarReclamosSinRespuesta`.
//
// Autorización por recurso (contrato 7.2.10.2): el alta toma la empresa del usuario y exige su alcance sobre la línea y
// el ramal; la lectura y las escrituras cargan el registro y llaman `exigir`, también sobre la ubicación nueva si se
// mueve; los listados filtran el alcance en SQL.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId, type Reloj, relojDelSistema } from "@crm/nucleo";
import {
  type DatosReclamo,
  type DatosReclamoSinRespuesta,
  type DatosRegistroSocial,
  EVENTOS_DE_AMBIENTE,
} from "../contratos.ts";
import type { TablasDeAmbiente } from "../db/esquema.ts";
import type { ErrorDeCampo } from "../dominio/captura.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import { AVISO_DE_VENCIMIENTO_POR_DEFECTO_DIAS, exigirSinFaltas, type Vigencia } from "../dominio/documentos.ts";
import {
  type CanalDeReclamo,
  type ClaseDeDocumentoSocial,
  type ClaseDeRegistroSocial,
  type DatosDeReclamo,
  type DatosDeRegistroSocial,
  ESTADOS_SIN_RESPUESTA,
  type EstadoDeReclamo,
  erroresDeReclamo,
  erroresDeRegistroSocial,
  erroresDeRespuesta,
  PLAZO_DE_RESPUESTA_MAXIMO_DIAS,
  PLAZO_DE_RESPUESTA_POR_DEFECTO_DIAS,
  reclamoSinRespuestaVencido,
  responderAntesDel,
  transicionDeReclamo,
  vigenciaDelRegistro,
} from "../dominio/gestionSocial.ts";
import { type Concesion, fechaArgentina } from "../dominio/lineaDeBase.ts";
import {
  actorDe,
  alcanceDeLectura,
  camposCambiados,
  columnasDeDocumento,
  condicionDeAlcance,
  type Db,
  type DependenciasDeLineaDeBase,
  type Documento,
  type DocumentoNuevo,
  documentoDe,
  fechaComoTexto,
  hoyEnArgentina,
  limiteDeListado,
  subirDocumento,
  type Trx,
  ubicarEnRed,
  versionCambiada,
} from "./comun.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

const iso = (instante: Date | string) => new Date(instante).toISOString();
const textoONulo = (texto: string | null | undefined) => texto?.trim() || null;

const ubicacionDe = (tipo: string, empresa: string, datos: { linea: string; ramal: string }, id = "") => ({
  tipo,
  id,
  empresa,
  linea: datos.linea,
  ramal: datos.ramal,
});

/** Carga una fila bloqueada para escribir: 404 si no existe o es de otro alcance, 409 con una versión vieja. */
async function bloquear(trx: Trx, tabla: "ambiente.registros_sociales" | "ambiente.reclamos_comunidad", id: string) {
  return trx.selectFrom(tabla).select("id").where("id", "=", id).forUpdate().executeTakeFirst();
}

// Reuniones, convenios y permisos de paso.

const TIPO_REGISTRO = "Registro de gestión social";
const recursoRegistro = (id: string) => `ambiente.registro-social/${id}`;

export type NuevoRegistroSocial = Omit<DatosDeRegistroSocial, "venceEl" | "avisoDiasAntes"> & {
  venceEl?: string | null | undefined;
  avisoDiasAntes?: number | undefined;
  documento: DocumentoNuevo & { clase: ClaseDeDocumentoSocial };
};

/** Lo que se puede cambiar de un registro (no su clase ni su documento), con la versión que se editó. */
export type CambiosDeRegistroSocial = Partial<Omit<DatosDeRegistroSocial, "clase">> & { version: number };

export type RegistroSocial = DatosDeRegistroSocial & {
  id: string;
  empresaId: string;
  /** Vigencia a hoy de un convenio o permiso con vencimiento; `null` si no vence. */
  vigencia: Vigencia | null;
  documento: Documento & { clase: ClaseDeDocumentoSocial };
  registradoPor: string;
  registradoEn: string;
  actualizadoEn: string;
  conservarHasta: string;
  version: number;
};

function consultaDeRegistros(db: Db | Trx) {
  return db
    .selectFrom("ambiente.registros_sociales as g")
    .select([
      "g.id",
      "g.empresa_id",
      "g.linea",
      "g.ramal",
      "g.km",
      "g.clase",
      fechaComoTexto("g", "fecha"),
      "g.partes",
      "g.asunto",
      fechaComoTexto("g", "vence_el"),
      "g.aviso_dias_antes",
      "g.documento_clase",
      "g.documento_clave",
      "g.documento_version",
      "g.documento_huella",
      "g.documento_tipo",
      "g.documento_tamano",
      fechaComoTexto("g", "conservar_hasta"),
      "g.version",
      "g.registrado_por",
      "g.registrado_en",
      "g.actualizado_en",
    ]);
}

type FilaDeRegistro = Awaited<ReturnType<ReturnType<typeof consultaDeRegistros>["executeTakeFirstOrThrow"]>>;

const datosDelRegistro = (fila: FilaDeRegistro): DatosDeRegistroSocial => ({
  clase: fila.clase as ClaseDeRegistroSocial,
  fecha: fila.fecha,
  linea: fila.linea,
  ramal: fila.ramal,
  km: Number(fila.km),
  partes: fila.partes,
  asunto: fila.asunto,
  venceEl: fila.vence_el as string | null,
  avisoDiasAntes: fila.aviso_dias_antes,
});

const registroDe = (fila: FilaDeRegistro, hoy: string): RegistroSocial => {
  const datos = datosDelRegistro(fila);
  return {
    id: fila.id,
    empresaId: fila.empresa_id,
    ...datos,
    vigencia: vigenciaDelRegistro(datos, hoy),
    documento: { ...documentoDe(fila), clase: fila.documento_clase as ClaseDeDocumentoSocial },
    registradoPor: fila.registrado_por,
    registradoEn: iso(fila.registrado_en),
    actualizadoEn: iso(fila.actualizado_en),
    conservarHasta: fila.conservar_hasta,
    version: fila.version,
  };
};

const registroPublicado = (r: RegistroSocial): DatosRegistroSocial => ({
  registroId: r.id,
  empresaId: r.empresaId,
  linea: r.linea,
  ramal: r.ramal,
  km: r.km,
  clase: r.clase,
  fecha: r.fecha,
  venceEl: r.venceEl,
  avisoDiasAntes: r.avisoDiasAntes,
  documentoClase: r.documento.clase,
  huella: r.documento.huella,
  conservarHasta: r.conservarHasta,
});

const exigirRegistroValido = (errores: readonly ErrorDeCampo[]) =>
  exigirSinFaltas(errores, "registro-social-invalido", "El registro de gestión social no es válido");

const limpiarRegistro = (datos: DatosDeRegistroSocial): DatosDeRegistroSocial => ({
  ...datos,
  partes: datos.partes.map((p) => p.trim()),
  asunto: datos.asunto.trim(),
});

/** Los campos de un registro, planos, para saber cuáles cambiaron. */
const planos = (d: DatosDeRegistroSocial) => ({ ...d, partes: JSON.stringify(d.partes) });

/**
 * Alta de una reunión, un convenio o un permiso de paso con su documento (REQ-AMB-012). La empresa es la del usuario
 * autenticado; la línea y el ramal tienen que estar en su alcance y el km en el eje del ramal a la fecha.
 */
export async function registrarRegistroSocial(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  entrada: NuevoRegistroSocial,
): Promise<RegistroSocial> {
  const hoy = hoyEnArgentina(deps.reloj);
  const datos = limpiarRegistro({
    clase: entrada.clase,
    fecha: entrada.fecha,
    linea: entrada.linea,
    ramal: entrada.ramal,
    km: entrada.km,
    partes: entrada.partes,
    asunto: entrada.asunto,
    venceEl: entrada.venceEl ?? null,
    avisoDiasAntes: entrada.avisoDiasAntes ?? AVISO_DE_VENCIMIENTO_POR_DEFECTO_DIAS,
  });
  exigirRegistroValido(erroresDeRegistroSocial(datos, { hoy, documento: entrada.documento.clase }));
  const empresa = usuario.empresa;
  exigir(usuario, "escribir", ubicacionDe(TIPO_REGISTRO, empresa, datos));
  await ubicarEnRed(deps.db, { linea: datos.linea, ramal: datos.ramal, km: datos.km, fecha: datos.fecha });

  const id = nuevoId("rgs");
  const documento = await subirDocumento(deps.almacen, `gestion-social/${id}`, entrada.documento);
  return enTransaccion(deps.db, async (trx) => {
    await trx
      .insertInto("ambiente.registros_sociales")
      .values({
        id,
        empresa_id: empresa,
        linea: datos.linea,
        ramal: datos.ramal,
        km: datos.km,
        clase: datos.clase,
        fecha: datos.fecha,
        partes: datos.partes,
        asunto: datos.asunto,
        vence_el: datos.venceEl,
        aviso_dias_antes: datos.avisoDiasAntes,
        documento_clase: entrada.documento.clase,
        ...columnasDeDocumento(documento),
        conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
        registrado_por: actorDe(usuario),
      })
      .execute();
    const fila = await consultaDeRegistros(trx).where("g.id", "=", id).executeTakeFirstOrThrow();
    const registro = registroDe(fila, hoy);
    await auditarSinTextos(trx, {
      de: "registroSocial",
      registro,
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoRegistro(id),
      despues: registro,
    });
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.registroSocialRegistrado, datos: registroPublicado(registro) });
    return registro;
  });
}

/** Una reunión, un convenio o un permiso de paso, si el usuario lo puede ver; si no, 404. */
export async function leerRegistroSocial(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
): Promise<RegistroSocial> {
  const fila = await consultaDeRegistros(deps.db).where("g.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO_REGISTRO, id);
  exigir(usuario, "leer", ubicacionDe(TIPO_REGISTRO, fila.empresa_id, fila, id));
  return registroDe(fila, hoyEnArgentina(deps.reloj));
}

export type FiltroDeRegistrosSociales = {
  linea?: string;
  ramal?: string;
  clase?: ClaseDeRegistroSocial;
  /** `AAAA-MM-DD`, inclusive: por fecha de la reunión o la firma. */
  desde?: string;
  hasta?: string;
  /** Solo los que vencen hasta esa fecha (inclusive). */
  vencenHasta?: string;
  despuesDe?: string;
  limite?: number;
};

/** Registros que el usuario puede ver, filtrados por su alcance en la consulta, por id y de a páginas. */
export async function listarRegistrosSociales(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDeRegistrosSociales = {},
): Promise<{ registros: RegistroSocial[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeRegistros(deps.db)
    .where(condicionDeAlcance(alcance, "g"))
    .orderBy("g.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("g.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("g.ramal", "=", filtro.ramal);
  if (filtro.clase) consulta = consulta.where("g.clase", "=", filtro.clase);
  if (filtro.desde) consulta = consulta.where("g.fecha", ">=", filtro.desde);
  if (filtro.hasta) consulta = consulta.where("g.fecha", "<=", filtro.hasta);
  if (filtro.vencenHasta) consulta = consulta.where("g.vence_el", "<=", filtro.vencenHasta);
  if (filtro.despuesDe) consulta = consulta.where("g.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  const hoy = hoyEnArgentina(deps.reloj);
  return {
    registros: pagina.map((f) => registroDe(f, hoy)),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/**
 * Edición de un registro (no de su clase ni de su documento: uno nuevo es otro registro). La empresa no cambia nunca;
 * si cambian la línea o el ramal, el usuario también tiene que poder escribir en la ubicación nueva. Con una versión
 * vieja, 409.
 */
export async function editarRegistroSocial(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeRegistroSocial,
): Promise<RegistroSocial> {
  const hoy = hoyEnArgentina(deps.reloj);
  return enTransaccion(deps.db, async (trx) => {
    const existe = await bloquear(trx, "ambiente.registros_sociales", id);
    const fila = existe ? await consultaDeRegistros(trx).where("g.id", "=", id).executeTakeFirst() : undefined;
    if (!fila) throw noEncontrado(TIPO_REGISTRO, id);
    exigir(usuario, "escribir", ubicacionDe(TIPO_REGISTRO, fila.empresa_id, fila, id));
    if (cambios.version !== fila.version) throw versionCambiada();

    const antes = datosDelRegistro(fila);
    const pedidos = Object.fromEntries(
      Object.entries(cambios).filter(([campo, valor]) => campo !== "version" && valor !== undefined),
    );
    const despues = limpiarRegistro({ ...antes, ...pedidos, clase: antes.clase } as DatosDeRegistroSocial);
    exigirRegistroValido(erroresDeRegistroSocial(despues, { hoy }));
    const cambiados = camposCambiados(planos(antes), planos(despues));
    if (cambiados.length === 0) return registroDe(fila, hoy);

    // La ubicación nueva también tiene que estar en el alcance (contrato 7.2.10.2).
    if (despues.linea !== antes.linea || despues.ramal !== antes.ramal) {
      exigir(usuario, "escribir", ubicacionDe(TIPO_REGISTRO, fila.empresa_id, despues, id));
    }
    if (["linea", "ramal", "km", "fecha"].some((campo) => cambiados.includes(campo))) {
      await ubicarEnRed(trx, { linea: despues.linea, ramal: despues.ramal, km: despues.km, fecha: despues.fecha });
    }

    const anterior = registroDe(fila, hoy);
    await trx
      .updateTable("ambiente.registros_sociales")
      .set({
        linea: despues.linea,
        ramal: despues.ramal,
        km: despues.km,
        fecha: despues.fecha,
        partes: despues.partes,
        asunto: despues.asunto,
        vence_el: despues.venceEl,
        aviso_dias_antes: despues.avisoDiasAntes,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const registro = registroDe(await consultaDeRegistros(trx).where("g.id", "=", id).executeTakeFirstOrThrow(), hoy);
    await auditarSinTextos(trx, {
      de: "registroSocial",
      registro,
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recursoRegistro(id),
      antes: anterior,
      despues: registro,
    });
    await publicar(trx, {
      ...EVENTOS_DE_AMBIENTE.registroSocialActualizado,
      datos: { ...registroPublicado(registro), cambios: cambiados, version: registro.version },
    });
    return registro;
  });
}

// Reclamos de la comunidad.

const TIPO_RECLAMO = "Reclamo de la comunidad";
const recursoReclamo = (id: string) => `ambiente.reclamo/${id}`;

export type NuevoReclamo = Omit<DatosDeReclamo, "contacto"> & { contacto?: string | null | undefined };

/** Lo que se puede cambiar de un reclamo: ubicación, datos de quien reclama, descripción y el estado a mano. */
export type CambiosDeReclamo = Partial<Omit<DatosDeReclamo, "recibidoEl">> & {
  estado?: EstadoDeReclamo;
  version: number;
};

export type RespuestaAReclamo = { version: number; respuesta: string; respondidoEl: string };

export type Reclamo = DatosDeReclamo & {
  id: string;
  empresaId: string;
  estado: EstadoDeReclamo;
  plazoDias: number;
  /** Último día para responder (`AAAA-MM-DD`). */
  responderAntesDel: string;
  /** Sin respuesta pasado el plazo: lo que alerta la tarea `ambiente.vencimiento-de-documentos`. */
  vencido: boolean;
  respuesta: string | null;
  respondidoEl: string | null;
  respondidoPor: string | null;
  respondidoEn: string | null;
  registradoPor: string;
  registradoEn: string;
  actualizadoEn: string;
  conservarHasta: string;
  version: number;
};

function consultaDeReclamos(db: Db | Trx) {
  return db
    .selectFrom("ambiente.reclamos_comunidad as c")
    .select([
      "c.id",
      "c.empresa_id",
      "c.linea",
      "c.ramal",
      "c.km",
      fechaComoTexto("c", "recibido_el"),
      "c.reclamante",
      "c.contacto",
      "c.canal",
      "c.descripcion",
      "c.plazo_dias",
      fechaComoTexto("c", "responder_antes_del"),
      "c.estado",
      "c.respuesta",
      fechaComoTexto("c", "respondido_el"),
      "c.respondido_por",
      "c.respondido_en",
      fechaComoTexto("c", "conservar_hasta"),
      "c.version",
      "c.registrado_por",
      "c.registrado_en",
      "c.actualizado_en",
    ]);
}

type FilaDeReclamo = Awaited<ReturnType<ReturnType<typeof consultaDeReclamos>["executeTakeFirstOrThrow"]>>;

const datosDelReclamo = (fila: FilaDeReclamo): DatosDeReclamo => ({
  recibidoEl: fila.recibido_el,
  linea: fila.linea,
  ramal: fila.ramal,
  km: Number(fila.km),
  reclamante: fila.reclamante,
  contacto: fila.contacto,
  canal: fila.canal as CanalDeReclamo,
  descripcion: fila.descripcion,
});

const reclamoDe = (fila: FilaDeReclamo, hoy: string): Reclamo => {
  const estado = fila.estado as EstadoDeReclamo;
  return {
    id: fila.id,
    empresaId: fila.empresa_id,
    ...datosDelReclamo(fila),
    estado,
    plazoDias: fila.plazo_dias,
    responderAntesDel: fila.responder_antes_del,
    vencido: reclamoSinRespuestaVencido({ estado, responderAntesDel: fila.responder_antes_del }, hoy),
    respuesta: fila.respuesta,
    respondidoEl: fila.respondido_el as string | null,
    respondidoPor: fila.respondido_por,
    respondidoEn: fila.respondido_en ? iso(fila.respondido_en) : null,
    registradoPor: fila.registrado_por,
    registradoEn: iso(fila.registrado_en),
    actualizadoEn: iso(fila.actualizado_en),
    conservarHasta: fila.conservar_hasta,
    version: fila.version,
  };
};

const reclamoPublicado = (r: Reclamo): DatosReclamo => ({
  reclamoId: r.id,
  empresaId: r.empresaId,
  linea: r.linea,
  ramal: r.ramal,
  km: r.km,
  recibidoEl: r.recibidoEl,
  canal: r.canal,
  estado: r.estado,
  responderAntesDel: r.responderAntesDel,
  respondidoEl: r.respondidoEl,
  conservarHasta: r.conservarHasta,
});

const exigirReclamoValido = (errores: readonly ErrorDeCampo[]) =>
  exigirSinFaltas(errores, "reclamo-invalido", "El reclamo no es válido");

const limpiarReclamo = (datos: DatosDeReclamo): DatosDeReclamo => ({
  ...datos,
  reclamante: datos.reclamante.trim(),
  contacto: textoONulo(datos.contacto),
  descripcion: datos.descripcion.trim(),
});

const estadoNoPermitido = (actual: EstadoDeReclamo, pedido: EstadoDeReclamo) =>
  new ErrorDeDominio({
    codigo: "estado-de-reclamo-no-permitido",
    titulo: "El reclamo no puede pasar a ese estado",
    estado: 409,
    detalle: `De «${actual}» no se pasa a «${pedido}»: a «respondido» solo con la respuesta, y lo cerrado no vuelve`,
  });

/** El plazo configurado, validado: un valor fuera de rango es un error de configuración de la app. */
function plazoConfigurado(deps: DependenciasDeLineaDeBase): number {
  const plazo = deps.plazoDeRespuestaDeReclamosDias ?? PLAZO_DE_RESPUESTA_POR_DEFECTO_DIAS;
  if (!Number.isInteger(plazo) || plazo < 1 || plazo > PLAZO_DE_RESPUESTA_MAXIMO_DIAS) {
    throw new Error(`plazoDeRespuestaDeReclamosDias fuera de rango (1 a ${PLAZO_DE_RESPUESTA_MAXIMO_DIAS}): ${plazo}`);
  }
  return plazo;
}

async function leerReclamoFila(db: Db | Trx, id: string) {
  return consultaDeReclamos(db).where("c.id", "=", id).executeTakeFirst();
}

/**
 * Recepción de un reclamo de la comunidad (REQ-AMB-012). La empresa es la del usuario autenticado; la línea y el ramal
 * tienen que estar en su alcance y el km en el eje del ramal. El plazo de respuesta es el configurado al recibirlo.
 */
export async function recibirReclamo(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  entrada: NuevoReclamo,
): Promise<Reclamo> {
  const hoy = hoyEnArgentina(deps.reloj);
  const plazo = plazoConfigurado(deps);
  const datos = limpiarReclamo({ ...entrada, contacto: entrada.contacto ?? null });
  exigirReclamoValido(erroresDeReclamo(datos, { hoy }));
  const empresa = usuario.empresa;
  exigir(usuario, "escribir", ubicacionDe(TIPO_RECLAMO, empresa, datos));
  await ubicarEnRed(deps.db, { linea: datos.linea, ramal: datos.ramal, km: datos.km, fecha: datos.recibidoEl });

  const id = nuevoId("rcl");
  return enTransaccion(deps.db, async (trx) => {
    await trx
      .insertInto("ambiente.reclamos_comunidad")
      .values({
        id,
        empresa_id: empresa,
        linea: datos.linea,
        ramal: datos.ramal,
        km: datos.km,
        recibido_el: datos.recibidoEl,
        reclamante: datos.reclamante,
        contacto: datos.contacto,
        canal: datos.canal,
        descripcion: datos.descripcion,
        plazo_dias: plazo,
        responder_antes_del: responderAntesDel(datos.recibidoEl, plazo),
        conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
        registrado_por: actorDe(usuario),
      })
      .execute();
    const reclamo = reclamoDe((await leerReclamoFila(trx, id)) as FilaDeReclamo, hoy);
    await auditarSinTextos(trx, {
      de: "reclamo",
      registro: reclamo,
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoReclamo(id),
      despues: reclamo,
    });
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.reclamoRecibido, datos: reclamoPublicado(reclamo) });
    return reclamo;
  });
}

/** Un reclamo, si el usuario lo puede ver; si no existe o es de otro alcance, 404. */
export async function leerReclamo(deps: DependenciasDeLineaDeBase, usuario: Usuario, id: string): Promise<Reclamo> {
  const fila = await leerReclamoFila(deps.db, id);
  if (!fila) throw noEncontrado(TIPO_RECLAMO, id);
  exigir(usuario, "leer", ubicacionDe(TIPO_RECLAMO, fila.empresa_id, fila, id));
  return reclamoDe(fila, hoyEnArgentina(deps.reloj));
}

export type FiltroDeReclamos = {
  linea?: string;
  ramal?: string;
  estado?: EstadoDeReclamo;
  /** Solo los que siguen sin respuesta pasado el plazo (o los demás). */
  vencido?: boolean;
  desde?: string;
  hasta?: string;
  despuesDe?: string;
  limite?: number;
};

/** Reclamos que el usuario puede ver, filtrados por su alcance en la consulta, por id y de a páginas. */
export async function listarReclamos(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDeReclamos = {},
): Promise<{ reclamos: Reclamo[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  const hoy = hoyEnArgentina(deps.reloj);
  let consulta = consultaDeReclamos(deps.db)
    .where(condicionDeAlcance(alcance, "c"))
    .orderBy("c.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("c.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("c.ramal", "=", filtro.ramal);
  if (filtro.estado) consulta = consulta.where("c.estado", "=", filtro.estado);
  if (filtro.desde) consulta = consulta.where("c.recibido_el", ">=", filtro.desde);
  if (filtro.hasta) consulta = consulta.where("c.recibido_el", "<=", filtro.hasta);
  if (filtro.vencido !== undefined) {
    // La misma regla que `reclamoSinRespuestaVencido`, en SQL.
    const vencido = sql<boolean>`(c.estado = any(${[...ESTADOS_SIN_RESPUESTA]}::text[]) and c.responder_antes_del < ${hoy}::date)`;
    consulta = consulta.where(filtro.vencido ? vencido : sql<boolean>`not ${vencido}`);
  }
  if (filtro.despuesDe) consulta = consulta.where("c.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    reclamos: pagina.map((f) => reclamoDe(f, hoy)),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/** Carga el reclamo para escribir: lo bloquea y exige el alcance y la versión. */
async function reclamoParaEscribir(trx: Trx, usuario: Usuario, id: string, version: number): Promise<FilaDeReclamo> {
  const existe = await bloquear(trx, "ambiente.reclamos_comunidad", id);
  const fila = existe ? await leerReclamoFila(trx, id) : undefined;
  if (!fila) throw noEncontrado(TIPO_RECLAMO, id);
  exigir(usuario, "escribir", ubicacionDe(TIPO_RECLAMO, fila.empresa_id, fila, id));
  if (version !== fila.version) throw versionCambiada();
  return fila;
}

/**
 * Edición de un reclamo: ubicación, datos de quien reclama, descripción y el estado a mano («en tratamiento», o
 * «cerrado» después de responder). La recepción y el plazo no cambian; lo cerrado tampoco (409). La empresa no cambia
 * nunca; si cambian la línea o el ramal, la ubicación nueva también tiene que estar en el alcance.
 */
export async function editarReclamo(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeReclamo,
): Promise<Reclamo> {
  const hoy = hoyEnArgentina(deps.reloj);
  return enTransaccion(deps.db, async (trx) => {
    const fila = await reclamoParaEscribir(trx, usuario, id, cambios.version);
    const estadoActual = fila.estado as EstadoDeReclamo;
    const { version: _, estado: estadoPedido, ...pedidos } = cambios;
    const definidos = Object.fromEntries(Object.entries(pedidos).filter(([, valor]) => valor !== undefined));
    const antes = datosDelReclamo(fila);
    const despues = limpiarReclamo({ ...antes, ...definidos, recibidoEl: antes.recibidoEl } as DatosDeReclamo);
    const cambiaEstado = estadoPedido !== undefined && estadoPedido !== estadoActual;
    const cambiados = [...camposCambiados(antes, despues), ...(cambiaEstado ? ["estado"] : [])];
    if (cambiados.length === 0) return reclamoDe(fila, hoy);
    if (estadoActual === "cerrado") throw estadoNoPermitido(estadoActual, estadoPedido ?? estadoActual);
    if (cambiaEstado && !transicionDeReclamo(estadoActual, estadoPedido)) {
      throw estadoNoPermitido(estadoActual, estadoPedido);
    }
    exigirReclamoValido(erroresDeReclamo(despues, { hoy }));

    // La ubicación nueva también tiene que estar en el alcance (contrato 7.2.10.2).
    if (despues.linea !== antes.linea || despues.ramal !== antes.ramal) {
      exigir(usuario, "escribir", ubicacionDe(TIPO_RECLAMO, fila.empresa_id, despues, id));
    }
    if (["linea", "ramal", "km"].some((campo) => cambiados.includes(campo))) {
      await ubicarEnRed(trx, { linea: despues.linea, ramal: despues.ramal, km: despues.km, fecha: despues.recibidoEl });
    }

    const anterior = reclamoDe(fila, hoy);
    await trx
      .updateTable("ambiente.reclamos_comunidad")
      .set({
        linea: despues.linea,
        ramal: despues.ramal,
        km: despues.km,
        reclamante: despues.reclamante,
        contacto: despues.contacto,
        canal: despues.canal,
        descripcion: despues.descripcion,
        estado: cambiaEstado ? estadoPedido : estadoActual,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const reclamo = reclamoDe((await leerReclamoFila(trx, id)) as FilaDeReclamo, hoy);
    await auditarSinTextos(trx, {
      de: "reclamo",
      registro: reclamo,
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recursoReclamo(id),
      antes: anterior,
      despues: reclamo,
    });
    await publicar(trx, {
      ...EVENTOS_DE_AMBIENTE.reclamoActualizado,
      datos: { ...reclamoPublicado(reclamo), cambios: cambiados, version: reclamo.version },
    });
    return reclamo;
  });
}

/**
 * La respuesta fechada a un reclamo (REQ-AMB-012): lo pasa a «respondido». Una sola vez: la respuesta no se corrige
 * (409 si ya la tiene).
 */
export async function responderReclamo(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  entrada: RespuestaAReclamo,
): Promise<Reclamo> {
  const hoy = hoyEnArgentina(deps.reloj);
  return enTransaccion(deps.db, async (trx) => {
    const fila = await reclamoParaEscribir(trx, usuario, id, entrada.version);
    const estadoActual = fila.estado as EstadoDeReclamo;
    if (!ESTADOS_SIN_RESPUESTA.includes(estadoActual)) throw estadoNoPermitido(estadoActual, "respondido");
    const respuesta = { respuesta: entrada.respuesta.trim(), respondidoEl: entrada.respondidoEl };
    exigirReclamoValido(erroresDeRespuesta(respuesta, { recibidoEl: fila.recibido_el, hoy }));
    const anterior = reclamoDe(fila, hoy);
    await trx
      .updateTable("ambiente.reclamos_comunidad")
      .set({
        estado: "respondido",
        respuesta: respuesta.respuesta,
        respondido_el: respuesta.respondidoEl,
        respondido_por: actorDe(usuario),
        respondido_en: sql<Date>`now()`,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const reclamo = reclamoDe((await leerReclamoFila(trx, id)) as FilaDeReclamo, hoy);
    await auditarSinTextos(trx, {
      de: "reclamo",
      registro: reclamo,
      actor: actorDe(usuario),
      accion: "responder",
      recurso: recursoReclamo(id),
      antes: anterior,
      despues: reclamo,
    });
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.reclamoRespondido, datos: reclamoPublicado(reclamo) });
    return reclamo;
  });
}

export type DependenciasDeLaAlertaDeReclamos = { db: Db; concesion: Concesion; reloj?: Reloj };

/** Quién escribe las alertas de los reclamos sin respuesta en la auditoría. */
export const ACTOR_DE_RECLAMOS_SIN_RESPUESTA = "sistema:ambiente.reclamo-sin-respuesta";

/**
 * Deja la alerta de cada reclamo sin respuesta pasado su plazo (REQ-AMB-012), una sola vez por reclamo y plazo,
 * auditada y publicada en el outbox. Devuelve las alertas nuevas.
 */
export async function avisarReclamosSinRespuesta(
  deps: DependenciasDeLaAlertaDeReclamos,
): Promise<DatosReclamoSinRespuesta[]> {
  const hoy = fechaArgentina((deps.reloj ?? relojDelSistema).ahora());
  const candidatos = await deps.db
    .selectFrom("ambiente.reclamos_comunidad as c")
    .select([
      "c.id",
      "c.empresa_id",
      "c.linea",
      "c.ramal",
      fechaComoTexto("c", "recibido_el"),
      fechaComoTexto("c", "responder_antes_del"),
    ])
    .where("c.estado", "in", [...ESTADOS_SIN_RESPUESTA])
    .where("c.responder_antes_del", "<", hoy)
    .where(({ not, exists, selectFrom }) =>
      not(
        exists(
          selectFrom("ambiente.avisos_reclamo as a")
            .select("a.id")
            .whereRef("a.reclamo_id", "=", "c.id")
            .whereRef("a.responder_antes_del", "=", "c.responder_antes_del"),
        ),
      ),
    )
    .orderBy("c.id")
    .execute();
  const nuevas: DatosReclamoSinRespuesta[] = [];
  for (const c of candidatos) {
    const alerta: DatosReclamoSinRespuesta = {
      reclamoId: c.id,
      empresaId: c.empresa_id,
      linea: c.linea,
      ramal: c.ramal,
      recibidoEl: c.recibido_el,
      responderAntesDel: c.responder_antes_del,
    };
    const avisada = await enTransaccion(deps.db, async (trx) => {
      const id = nuevoId("arc");
      const insertado = await trx
        .insertInto("ambiente.avisos_reclamo")
        .values({
          id,
          empresa_id: alerta.empresaId,
          linea: alerta.linea,
          ramal: alerta.ramal,
          reclamo_id: alerta.reclamoId,
          responder_antes_del: alerta.responderAntesDel,
          conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
        })
        .onConflict((oc) => oc.constraint("un_aviso_por_reclamo_y_plazo").doNothing())
        .returning("id")
        .executeTakeFirst();
      if (!insertado) return false;
      await auditar<TablasDeAmbiente>(trx, {
        actor: ACTOR_DE_RECLAMOS_SIN_RESPUESTA,
        accion: "avisar",
        recurso: `ambiente.aviso-reclamo/${id}`,
        despues: alerta,
      });
      await publicar(trx, { ...EVENTOS_DE_AMBIENTE.reclamoSinRespuesta, datos: alerta });
      return true;
    });
    if (avisada) nuevas.push(alerta);
  }
  return nuevas;
}
