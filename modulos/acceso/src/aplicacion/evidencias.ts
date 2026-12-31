// Evidencias de las condiciones de un operador (REQ-ACC-020) y de sus unidades de material rodante (REQ-ACC-021): las
// presenta el operador o el concesionario, y las acepta, rechaza o revoca solo el concesionario (contrato 7.2.6.1 a 7.2.6.3;
// técnico 5.4.3.1 y 5.6.1 a 5.6.4). Aceptar o revocar una condición del operador es lo que lo pasa a «apto» o a «no apto».
//
// Ley 25.326: el archivo puede ser la licencia de una persona. Su huella no se muestra, y en la auditoría va solo un
// compromiso con sal. Cada pedido del archivo queda auditado antes de responder.
import { randomBytes } from "node:crypto";
import { type Almacen, huellaSha256, TIPOS, type TipoArchivo, validarArchivo } from "@crm/archivos";
import { auditarConsulta } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, puede, type Usuario } from "@crm/identidad";
import { conflicto, ErrorDeDominio, noEncontrado, nuevoId, prohibido } from "@crm/nucleo";
import { EVENTOS_DE_ACCESO } from "../contratos.ts";
import type { TablasDeAcceso } from "../db/esquema.ts";
import { BYTES_DE_LA_SAL, compromisoDeHuellas } from "../dominio/compromisoDeHuellas.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import { puedeGestionarCriterios } from "../dominio/criterios.ts";
import { CONDICIONES_DEL_OPERADOR, type EstadoDeEvidencia } from "../dominio/fiscalizacion.ts";
import { CONDICIONES_DE_LA_UNIDAD } from "../dominio/materialRodante.ts";
import { type ErrorDeCampo, exigirSinErrores, fechaValida, LARGO_MAXIMO_DE_TEXTO } from "../dominio/operadores.ts";
import { actorDe, exigirSeparacionDeFunciones } from "../dominio/separacion.ts";
import { bloquearOperador, motivoObligatorio, reevaluarAptitud } from "./aptitud.ts";
import {
  ahora,
  alcanceDeLectura,
  comoTexto,
  comoTextoOpcional,
  condicionDeAlcance,
  type Db,
  type DependenciasDeAcceso,
  esDuplicado,
  exigirFiscalizador,
  hoy,
  iso,
  limiteDeListado,
  type Trx,
} from "./comun.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

export type Evidencia = {
  id: string;
  empresaId: string;
  operadorId: string;
  operadorEmpresaId: string;
  linea: string;
  /** `null`: acredita una condición del operador; si no, de esa unidad. */
  unidadId: string | null;
  condicion: string;
  venceEl: string | null;
  responsable: string;
  archivo: { tipo: string; tamano: number };
  estado: EstadoDeEvidencia;
  presentadaEn: string;
  resolucion: { en: string; por: string; motivo: string | null } | null;
  revocacion: { en: string; por: string; motivo: string } | null;
  conservarHasta: string;
  registradoPor: string;
};

export type NuevaEvidencia = {
  condicion: string;
  venceEl?: string | null;
  responsable: string;
  archivo: { tipo: string; contenido: Uint8Array };
};

const TIPO = "Evidencia";
const recurso = (id: string) => `acceso.evidencia/${id}`;

const consultaDeEvidencias = (db: Db | Trx) =>
  db
    .selectFrom("acceso.evidencias as e")
    .innerJoin("acceso.cargas_de_evidencias as c", "c.id", "e.id")
    .select([
      "e.id",
      "e.empresa_id",
      "e.operador_id",
      "e.operador_empresa_id",
      "e.linea",
      "e.unidad_id",
      "e.condicion",
      comoTextoOpcional("e", "vence_el"),
      "e.responsable",
      "c.tipo",
      "c.tamano",
      "e.estado",
      "e.presentada_en",
      "e.resuelta_en",
      "e.resuelta_por",
      "e.motivo_del_rechazo",
      "e.revocada_en",
      "e.revocada_por",
      "e.motivo_de_la_revocacion",
      comoTexto("e", "conservar_hasta"),
      "e.registrado_por",
      // Nunca salen en una respuesta: `evidenciaDe` no las copia.
      "e.version_archivo",
      "c.clave",
      "c.huella",
      "c.sal",
    ]);
type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeEvidencias>["executeTakeFirstOrThrow"]>>;

const evidenciaDe = (fila: Fila): Evidencia => ({
  id: fila.id,
  empresaId: fila.empresa_id,
  operadorId: fila.operador_id,
  operadorEmpresaId: fila.operador_empresa_id,
  linea: fila.linea,
  unidadId: fila.unidad_id,
  condicion: fila.condicion,
  venceEl: fila.vence_el,
  responsable: fila.responsable,
  archivo: { tipo: fila.tipo, tamano: Number(fila.tamano) },
  estado: fila.estado,
  presentadaEn: iso(fila.presentada_en),
  resolucion:
    fila.resuelta_en && fila.resuelta_por
      ? { en: iso(fila.resuelta_en), por: fila.resuelta_por, motivo: fila.motivo_del_rechazo }
      : null,
  revocacion:
    fila.revocada_en && fila.revocada_por
      ? { en: iso(fila.revocada_en), por: fila.revocada_por, motivo: fila.motivo_de_la_revocacion ?? "" }
      : null,
  conservarHasta: fila.conservar_hasta,
  registradoPor: fila.registrado_por,
});

/** Lo que va a la auditoría: la evidencia y el compromiso de su archivo, sin la huella (Ley 25.326). */
const auditable = (fila: Fila) => ({
  ...evidenciaDe(fila),
  compromisoDelArchivo: compromisoDeHuellas({ sal: fila.sal, huellas: { archivo: fila.huella } }),
});

const alcanceDe = (fila: { id: string; operador_empresa_id: string; linea: string }) => ({
  tipo: TIPO,
  id: fila.id,
  empresa: fila.operador_empresa_id,
  linea: fila.linea,
});

const publicada = (fila: Fila) => ({
  evidenciaId: fila.id,
  empresaId: fila.empresa_id,
  operadorEmpresaId: fila.operador_empresa_id,
  linea: fila.linea,
  operadorId: fila.operador_id,
  unidadId: fila.unidad_id,
  condicion: fila.condicion,
  venceEl: fila.vence_el,
});

const almacenDe = ({ almacen }: DependenciasDeAcceso): Almacen => {
  if (almacen) return almacen;
  throw new ErrorDeDominio({
    codigo: "almacen-no-configurado",
    titulo: "No hay dónde guardar el archivo",
    estado: 503,
    detalle: "La API no tiene configurado el almacén de las evidencias",
  });
};

/** De quién es la evidencia: el operador o una de sus unidades. */
type Dueno = { tipo: string; id: string; operadorId: string; empresa: string; linea: string; unidadId: string | null };

async function duenoDe(db: Db, de: { operadorId: string } | { unidadId: string }): Promise<Dueno> {
  if ("operadorId" in de) {
    const o = await db
      .selectFrom("acceso.operadores")
      .select(["id", "operador_empresa_id", "linea"])
      .where("id", "=", de.operadorId)
      .executeTakeFirst();
    if (!o) throw noEncontrado("Operador", de.operadorId);
    return {
      tipo: "Operador",
      id: o.id,
      operadorId: o.id,
      empresa: o.operador_empresa_id,
      linea: o.linea,
      unidadId: null,
    };
  }
  const u = await db
    .selectFrom("acceso.unidades")
    .select(["id", "operador_id", "operador_empresa_id", "linea"])
    .where("id", "=", de.unidadId)
    .executeTakeFirst();
  if (!u) throw noEncontrado("Unidad", de.unidadId);
  return {
    tipo: "Unidad",
    id: u.id,
    operadorId: u.operador_id,
    empresa: u.operador_empresa_id,
    linea: u.linea,
    unidadId: u.id,
  };
}

async function condicionConocida(db: Db, condicion: string, dueno: Dueno): Promise<boolean> {
  if (dueno.unidadId) return Object.hasOwn(CONDICIONES_DE_LA_UNIDAD, condicion);
  if (Object.hasOwn(CONDICIONES_DEL_OPERADOR, condicion)) return true;
  const acreditacion = await db
    .selectFrom("acceso.acreditaciones")
    .select("id")
    .where("codigo", "=", condicion)
    .where("retirada_en", "is", null)
    .executeTakeFirst();
  return acreditacion !== undefined;
}

type Carga = { id: string; clave: string; tipo: string; tamano: number; huella: string; repetida: boolean };
const EXTENSIONES: Record<TipoArchivo, string> = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg" };

/**
 * Anota el archivo y lo confirma, sin auditar, para que quede aunque la auditoría esté ocupada: el almacén no deja borrar. Si
 * la misma persona ya había anotado el mismo archivo para lo mismo y no se llegó a presentar, la retoma y no sube otra copia.
 */
async function anotarCarga(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  dueno: Dueno,
  condicion: string,
  { tipo, contenido }: NuevaEvidencia["archivo"],
): Promise<Carga> {
  const huella = huellaSha256(contenido);
  const actor = actorDe(usuario);
  const pendiente = await deps.db
    .selectFrom("acceso.cargas_de_evidencias as c")
    .select(["c.id", "c.clave"])
    .where("c.registrado_por", "=", actor)
    .where("c.huella", "=", huella)
    .where("c.tipo", "=", tipo)
    .where("c.operador_id", "=", dueno.operadorId)
    .where(sql<boolean>`c.unidad_id is not distinct from ${dueno.unidadId}`)
    .where("c.condicion", "=", condicion)
    .where(sql<boolean>`not exists (select 1 from acceso.evidencias e where e.id = c.id)`)
    .orderBy("c.id")
    .limit(1)
    .executeTakeFirst();
  const archivo = { tipo, tamano: contenido.length, huella };
  if (pendiente) return { ...pendiente, ...archivo, repetida: true };
  const id = nuevoId("evi");
  const clave = `acceso/evidencias/${dueno.operadorId}/${id}.${EXTENSIONES[tipo as TipoArchivo]}`;
  await deps.db
    .insertInto("acceso.cargas_de_evidencias")
    .values({
      id,
      empresa_id: usuario.empresa,
      operador_empresa_id: dueno.empresa,
      linea: dueno.linea,
      operador_id: dueno.operadorId,
      unidad_id: dueno.unidadId,
      condicion,
      clave,
      ...archivo,
      sal: randomBytes(BYTES_DE_LA_SAL).toString("hex"),
      conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
      registrado_por: actor,
      registrado_en: ahora(deps),
    })
    .execute();
  return { id, clave, ...archivo, repetida: false };
}

/** Sube el archivo a la clave anotada y devuelve su versión. Si ya estaba, tiene que ser exactamente ese y estar bloqueado. */
async function subir(almacen: Almacen, carga: Carga, contenido: Uint8Array): Promise<string> {
  const subido = async () => {
    if (!almacen.consultar) throw new Error("El almacén de acceso tiene que poder consultar una clave");
    const hallado = await almacen.consultar(carga.clave);
    if (!hallado) return null;
    if (hallado.huella === carga.huella && hallado.tamano === carga.tamano && hallado.modoBloqueo === "COMPLIANCE") {
      return hallado.version;
    }
    throw conflicto("En el almacén hay otro archivo en el lugar de este: no se guardó");
  };
  const anterior = carga.repetida ? await subido() : null;
  if (anterior) return anterior;
  try {
    return (await almacen.subir({ clave: carga.clave, tipo: carga.tipo, contenido })).version;
  } catch (error) {
    // Una clave se escribe una sola vez: la subió el mismo pedido, que llegó dos veces a la vez.
    if (!(error instanceof ErrorDeDominio && error.codigo === "conflicto")) throw error;
    const version = await subido();
    if (!version) throw error;
    return version;
  }
}

/**
 * Presenta la evidencia de una condición de un operador o de una de sus unidades. La adjunta un usuario operador de esa
 * empresa, o el concesionario (así carga a mano la compatibilidad de un equipo). No vale hasta que el concesionario la acepta.
 */
export async function presentarEvidencia(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  de: { operadorId: string } | { unidadId: string },
  entrada: NuevaEvidencia,
): Promise<Evidencia> {
  const detalle = "Las evidencias las adjunta el operador o el concesionario";
  if (usuario.roles.includes("subcontratista")) throw prohibido(detalle);
  const dueno = await duenoDe(deps.db, de);
  exigir(usuario, "escribir", dueno);
  const esDelOperador = usuario.roles.includes("operador") && usuario.empresa === dueno.empresa;
  if (!esDelOperador && !puedeGestionarCriterios(usuario, deps.concesion.empresa)) throw prohibido(detalle);

  const { condicion } = entrada;
  const venceEl = entrada.venceEl ?? null;
  const responsable = entrada.responsable.trim();
  const errores: ErrorDeCampo[] = [];
  if (!(await condicionConocida(deps.db, condicion, dueno))) {
    errores.push({ campo: "condicion", mensaje: "Una de las condiciones que se le exigen" });
  }
  // REQ-ACC-020: toda condición del operador vence. De una unidad, la habilitación (REQ-ACC-021).
  const vence = dueno.unidadId === null || condicion === "habilitacion";
  if (venceEl === null ? vence : !fechaValida(venceEl) || venceEl < hoy(deps)) {
    errores.push({ campo: "venceEl", mensaje: "El último día que vale, como AAAA-MM-DD, no anterior a hoy" });
  }
  if (responsable === "" || responsable.length > LARGO_MAXIMO_DE_TEXTO) {
    errores.push({ campo: "responsable", mensaje: "El cargo o el área que la sigue" });
  }
  exigirSinErrores(errores, "La evidencia", "evidencia-invalida");
  // Antes de anotar y de subir: lo que el almacén va a rechazar no deja nada.
  validarArchivo(entrada.archivo, {
    tamanoMaximo: deps.tamanoMaximoDeArchivo ?? Number.POSITIVE_INFINITY,
    tiposPermitidos: Object.keys(TIPOS) as TipoArchivo[],
  });
  const almacen = almacenDe(deps);
  const carga = await anotarCarga(deps, usuario, dueno, condicion, entrada.archivo);
  const version = await subir(almacen, carga, entrada.archivo.contenido);

  const actor = actorDe(usuario);
  try {
    return await enTransaccion(deps.db, async (trx) => {
      await trx
        .insertInto("acceso.evidencias")
        .values({
          id: carga.id,
          empresa_id: usuario.empresa,
          operador_empresa_id: dueno.empresa,
          linea: dueno.linea,
          operador_id: dueno.operadorId,
          unidad_id: dueno.unidadId,
          condicion,
          vence_el: venceEl,
          responsable,
          version_archivo: version,
          presentada_en: ahora(deps),
          conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
          registrado_por: actor,
        })
        .execute();
      const fila = await consultaDeEvidencias(trx).where("e.id", "=", carga.id).executeTakeFirstOrThrow();
      await auditarSinTextos(trx, {
        de: "evidencia",
        actor,
        accion: "presentar",
        recurso: recurso(carga.id),
        despues: auditable(fila),
      });
      await publicar(trx, {
        ...EVENTOS_DE_ACCESO.evidenciaPresentada,
        datos: { ...publicada(fila), presentadaEn: iso(fila.presentada_en) },
      });
      return evidenciaDe(fila);
    });
  } catch (error) {
    if (esDuplicado(error)) throw conflicto("La misma evidencia se presentó al mismo tiempo: ya está");
    throw error;
  }
}

type Resolucion = Partial<
  Record<"resuelta_por" | "motivo_del_rechazo" | "revocada_por" | "motivo_de_la_revocacion", string> &
    Record<"resuelta_en" | "revocada_en", Date>
>;

/**
 * Lo común de aceptar, rechazar y revocar: bloquea al operador, controla quién y en qué estado está, cambia la evidencia, la
 * audita y la publica y, si es una condición del operador, vuelve a evaluar si es apto. Si el operador es la propia
 * concesionaria, no resuelve quien la presentó.
 */
async function resolver(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  id: string,
  hacer: (
    fila: Fila,
    trx: Trx,
  ) => Promise<{ estado: "aceptada" | "rechazada" | "revocada"; accion: string; cambios: Resolucion }>,
): Promise<Evidencia> {
  return enTransaccion(deps.db, async (trx) => {
    const consulta = () => consultaDeEvidencias(trx).where("e.id", "=", id);
    const pedida = await consulta().executeTakeFirst();
    if (!pedida) {
      exigirFiscalizador(deps, usuario);
      throw noEncontrado(TIPO, id);
    }
    exigirFiscalizador(deps, usuario, alcanceDe(pedida));
    exigirSeparacionDeFunciones({
      usuario,
      operadorEmpresaId: pedida.operador_empresa_id,
      empresaConcesionaria: deps.concesion.empresa,
      cargadoPor: pedida.registrado_por,
    });
    await bloquearOperador(trx, pedida.operador_id);
    const antes = await consulta().executeTakeFirstOrThrow();
    const { estado, accion, cambios } = await hacer(antes, trx);
    await trx
      .updateTable("acceso.evidencias")
      .set({ estado, ...cambios })
      .where("id", "=", id)
      .execute();
    const fila = await consulta().executeTakeFirstOrThrow();
    const actor = actorDe(usuario);
    await auditarSinTextos(trx, {
      de: "evidencia",
      actor,
      accion,
      recurso: recurso(id),
      antes: auditable(antes),
      despues: auditable(fila),
    });
    const resueltaEn = iso((fila.revocada_en ?? fila.resuelta_en) as Date);
    await publicar(trx, {
      ...EVENTOS_DE_ACCESO.evidenciaResuelta,
      datos: { ...publicada(fila), estado, resueltaEn },
    });
    if (fila.unidad_id === null) await reevaluarAptitud(deps, trx, fila.operador_id, actor);
    return evidenciaDe(fila);
  });
}

export type ResolucionDeEvidencia = { resultado: "aceptada" | "rechazada"; motivo?: string };

/** Técnico 5.6.3: el concesionario verifica la evidencia. La acepta, y cuenta desde ahora, o la rechaza con su motivo. */
export function resolverEvidencia(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  id: string,
  { resultado, motivo }: ResolucionDeEvidencia,
): Promise<Evidencia> {
  return resolver(deps, usuario, id, async (fila, trx) => {
    if (fila.estado !== "presentada") throw conflicto(`La evidencia ya está ${fila.estado}`);
    const quien = { resuelta_en: ahora(deps), resuelta_por: actorDe(usuario) };
    if (resultado === "rechazada") {
      const motivo_del_rechazo = motivoObligatorio(motivo);
      return { estado: resultado, accion: "rechazar", cambios: { ...quien, motivo_del_rechazo } };
    }
    if (fila.vence_el !== null && fila.vence_el < hoy(deps)) {
      throw conflicto("La evidencia venció antes de aceptarla: hace falta una nueva");
    }
    // REQ-ACC-020: volver a «apto» exige evidencia nueva, no una que ya estaba cuando se revocó la anterior.
    const revocada = await trx
      .selectFrom("acceso.evidencias")
      .select("id")
      .where("operador_id", "=", fila.operador_id)
      .where(sql<boolean>`unidad_id is not distinct from ${fila.unidad_id}`)
      .where("condicion", "=", fila.condicion)
      .where("revocada_en", ">=", fila.presentada_en)
      .limit(1)
      .executeTakeFirst();
    if (revocada) throw conflicto("Es anterior a la última revocación de esta condición: hace falta una nueva");
    return { estado: resultado, accion: "aceptar", cambios: quien };
  });
}

/**
 * Deja sin efecto una evidencia aceptada porque la condición no se cumple (técnico 5.6.1). El operador, o la unidad, deja de
 * cumplirla en el acto, aunque tuviera otra evidencia vigente, hasta que se acepte una presentada después.
 */
export function revocarEvidencia(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  id: string,
  entrada: { motivo: string },
): Promise<Evidencia> {
  return resolver(deps, usuario, id, async (fila) => {
    if (fila.estado !== "aceptada") throw conflicto(`Solo se revoca una evidencia aceptada: está ${fila.estado}`);
    return {
      estado: "revocada",
      accion: "revocar",
      cambios: {
        revocada_en: ahora(deps),
        revocada_por: actorDe(usuario),
        motivo_de_la_revocacion: motivoObligatorio(entrada.motivo),
      },
    };
  });
}

export async function leerEvidencia(deps: DependenciasDeAcceso, usuario: Usuario, id: string): Promise<Evidencia> {
  const fila = await consultaDeEvidencias(deps.db).where("e.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", alcanceDe(fila));
  return evidenciaDe(fila);
}

export type FiltroDeEvidencias = {
  operadorId?: string;
  unidadId?: string;
  estado?: EstadoDeEvidencia;
  despuesDe?: string;
  limite?: number;
};

/** Las evidencias que el usuario puede ver, filtradas por su alcance en la consulta, por id y de a páginas. */
export async function listarEvidencias(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  filtro: FiltroDeEvidencias,
): Promise<{ evidencias: Evidencia[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeEvidencias(deps.db)
    .where(condicionDeAlcance(alcanceDeLectura(filtroDeAlcance(usuario, "leer")), "e"))
    .orderBy("e.id")
    .limit(limite + 1);
  if (filtro.operadorId) consulta = consulta.where("e.operador_id", "=", filtro.operadorId);
  if (filtro.unidadId) consulta = consulta.where("e.unidad_id", "=", filtro.unidadId);
  if (filtro.estado) consulta = consulta.where("e.estado", "=", filtro.estado);
  if (filtro.despuesDe) consulta = consulta.where("e.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    evidencias: pagina.map(evidenciaDe),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/** Donde queda un pedido que la auditoría no pudo anotar: el logger del pedido. */
export type LogDeEvidencias = { error(objeto: object, mensaje: string): void };

const EXPIRA_EN_SEGUNDOS = 300;

/**
 * Una URL temporal del archivo, para el operador dueño, el concesionario y la CNRT. Puede tener datos de una persona: el
 * pedido, permitido o rechazado, se audita antes de responder, y si no se pudo auditar no se muestra y queda en el log quién
 * y cuál, solo con los ids (REQ-PLA-003; Ley 25.326, art. 9).
 */
export async function urlDeLaEvidencia(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  id: string,
  log: LogDeEvidencias,
): Promise<{ url: string; expiraEnSegundos: number }> {
  const fila = await consultaDeEvidencias(deps.db).where("e.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  const { roles, empresa } = usuario;
  const permitida =
    puede(usuario, "leer", alcanceDe(fila)) &&
    !roles.includes("subcontratista") &&
    (roles.includes("cnrt") ||
      puedeGestionarCriterios(usuario, deps.concesion.empresa) ||
      (roles.includes("operador") && empresa === fila.operador_empresa_id));
  try {
    await auditarConsulta<TablasDeAcceso>(deps.db, {
      actor: roles.includes("cnrt") ? `cnrt:${usuario.id}` : actorDe(usuario),
      recurso: recurso(id),
      parametros: {
        empresa: fila.operador_empresa_id,
        linea: fila.linea,
        tipoDeDato: "archivo-de-evidencia",
        resultado: permitida ? "permitida" : "rechazada",
      },
    });
  } catch (error) {
    const intento = permitida
      ? "el pedido de una evidencia: no se mostró"
      : "un intento rechazado de ver una evidencia";
    log.error({ usuario: usuario.id, evidencia: id }, `No se pudo auditar ${intento}`);
    throw error;
  }
  if (!permitida) throw noEncontrado(TIPO, id);
  const url = await almacenDe(deps).urlFirmada({
    clave: fila.clave,
    version: fila.version_archivo,
    expiraEnSegundos: EXPIRA_EN_SEGUNDOS,
  });
  return { url, expiraEnSegundos: EXPIRA_EN_SEGUNDOS };
}
