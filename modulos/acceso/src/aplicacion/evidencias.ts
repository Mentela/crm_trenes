// Evidencias de las condiciones de un operador (REQ-ACC-020) y de sus unidades de material rodante (REQ-ACC-021): las
// presenta el operador o el concesionario, y las acepta, rechaza o revoca solo el concesionario (contrato 7.2.6.1 a 7.2.6.3;
// técnico 5.4.3.1 y 5.6.1 a 5.6.4). Aceptar o revocar una condición del operador es lo que lo pasa a «apto» o a «no apto».
//
// Ley 25.326: el archivo puede ser la licencia de una persona. Su huella no se muestra, y en la auditoría va solo un
// compromiso con sal. El operador baja lo que cargó su empresa; el concesionario, solo con el rol `datos_reservados` y un motivo.
// Cada pedido queda auditado antes de responder.
import { randomBytes } from "node:crypto";
import { type Almacen, huellaSha256, TIPOS, type TipoArchivo, validarArchivo } from "@crm/archivos";
import { auditarConsulta } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, puede, tieneRol, type Usuario } from "@crm/identidad";
import { conflicto, ErrorDeDominio, noEncontrado, nuevoId, prohibido } from "@crm/nucleo";
import { EVENTOS_DE_ACCESO } from "../contratos.ts";
import type { TablasDeAcceso } from "../db/esquema.ts";
import { BYTES_DE_LA_SAL, compromisoDeHuellas } from "../dominio/compromisoDeHuellas.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import { puedeGestionarCriterios } from "../dominio/criterios.ts";
import {
  CONDICIONES_DEL_OPERADOR,
  type EstadoDeEvidencia,
  estaPorVencer,
  situacionDe,
} from "../dominio/fiscalizacion.ts";
import { DemasiadasCargas, esperaDe, LIMITES_DE_CARGAS, type Limite } from "../dominio/limiteDeCargas.ts";
import { CONDICIONES_DE_LA_UNIDAD } from "../dominio/materialRodante.ts";
import { type ErrorDeCampo, exigirSinErrores, fechaValida, LARGO_MAXIMO_DE_TEXTO } from "../dominio/operadores.ts";
import { actorDe, exigirSeparacionDeFunciones } from "../dominio/separacion.ts";
import {
  bloquearOperador,
  evidenciasEvaluables,
  motivoObligatorio,
  reevaluarAptitud,
  registrarLoVencido,
} from "./aptitud.ts";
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
 * La condición de esa evidencia, de ese operador o de esa unidad, venció, se revocó o está por vencer: presentar es renovar.
 * También lo es la primera de una acreditación que sumó el concesionario (técnico 5.6.4): el operador ya trabajaba y dejaría de
 * ser apto sin poder presentarla. Las seis del técnico 5.6.3 se conocen desde el alta y entran por el tope común.
 */
async function esRenovacion(deps: DependenciasDeAcceso, trx: Trx, dueno: Dueno, condicion: string): Promise<boolean> {
  const evidencias = await evidenciasEvaluables(
    trx,
    dueno.unidadId ? { unidades: [dueno.unidadId] } : { operadores: [dueno.operadorId] },
  );
  const { causa, evidencia } = situacionDe(
    evidencias.filter((e) => e.condicion === condicion),
    hoy(deps),
  );
  if (causa === "sin-evidencia") return dueno.unidadId === null && !Object.hasOwn(CONDICIONES_DEL_OPERADOR, condicion);
  return causa === "vencida" || causa === "revocada" || estaPorVencer(evidencia?.venceEl ?? null, hoy(deps));
}

/**
 * Los topes de cargas (`../dominio/limiteDeCargas.ts`), con el candado de la empresa operadora y el de la persona ya tomados.
 * Devuelve si la carga entra por el cupo de renovación, o lanza 429 con la espera más corta que la destraba.
 */
async function admitirCarga(deps: DependenciasDeAcceso, trx: Trx, actor: string, dueno: Dueno, condicion: string) {
  const { porPersona, porOperador, porRenovacion } = deps.limitesDeCargas ?? LIMITES_DE_CARGAS;
  const cargas = trx.selectFrom("acceso.cargas_de_evidencias").select("registrado_en");
  const espera = async (consulta: typeof cargas, limite: Limite) => {
    const enesima = await consulta
      .orderBy("registrado_en", "desc")
      .offset(limite.cargas - 1)
      .limit(1)
      .executeTakeFirst();
    return esperaDe(enesima?.registrado_en ?? null, limite, ahora(deps));
  };
  const persona = await espera(cargas.where("registrado_por", "=", actor), porPersona);
  const operador = await espera(cargas.where("operador_empresa_id", "=", dueno.empresa), porOperador);
  if (persona === 0 && operador === 0) return false;
  let esperaMs = Math.max(persona, operador);
  // REQ-ACC-020: volver a «apto» exige la evidencia nueva. El tope no puede impedirlo, y este cupo es por condición.
  if (await esRenovacion(deps, trx, dueno, condicion)) {
    const renovacion = await espera(
      cargas
        .where("por_renovacion", "=", true)
        .where("operador_id", "=", dueno.operadorId)
        .where(sql<boolean>`unidad_id is not distinct from ${dueno.unidadId}`)
        .where("condicion", "=", condicion),
      porRenovacion,
    );
    if (renovacion === 0) return true;
    esperaMs = Math.min(esperaMs, renovacion);
  }
  throw operador >= persona
    ? new DemasiadasCargas("operador", porOperador, esperaMs)
    : new DemasiadasCargas("persona", porPersona, esperaMs);
}

const bloquear = (trx: Trx, que: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`acceso.cargas-de-evidencias:${que}`}, 0))`.execute(trx);

/**
 * Anota el archivo y lo confirma, sin auditar, para que quede aunque la auditoría esté ocupada: el almacén no deja borrar.
 *
 * El mismo pedido, repetido o a la vez, no deja otra copia: un candado por persona, dueño, condición y huella los pone uno
 * detrás del otro. Si el archivo ya se presentó y espera resolución, 409; si quedó anotado sin presentarse, se retoma esa carga.
 * Solo una carga nueva cuenta para los topes. Los candados se toman siempre en este orden: pedido, operador y persona.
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
  const archivo = { tipo, tamano: contenido.length, huella };
  return enTransaccion(deps.db, async (trx) => {
    await bloquear(trx, `pedido:${JSON.stringify([actor, dueno.id, condicion, huella])}`);
    const anterior = await trx
      .selectFrom("acceso.cargas_de_evidencias as c")
      .leftJoin("acceso.evidencias as e", "e.id", "c.id")
      .select(["c.id", "c.clave", "e.estado"])
      .where("c.registrado_por", "=", actor)
      .where("c.huella", "=", huella)
      .where("c.operador_id", "=", dueno.operadorId)
      .where(sql<boolean>`c.unidad_id is not distinct from ${dueno.unidadId}`)
      .where("c.condicion", "=", condicion)
      .where(sql<boolean>`(e.id is null or e.estado = 'presentada')`)
      .orderBy("c.id")
      .limit(1)
      .executeTakeFirst();
    if (anterior?.estado) {
      throw conflicto(
        `Ya presentaste ese archivo para esa condición y espera resolución: es la evidencia ${anterior.id}`,
      );
    }
    if (anterior) return { id: anterior.id, clave: anterior.clave, ...archivo, repetida: true };

    await bloquear(trx, `operador:${dueno.empresa}`);
    await bloquear(trx, `persona:${actor}`);
    const por_renovacion = await admitirCarga(deps, trx, actor, dueno, condicion);
    const id = nuevoId("evi");
    const clave = `acceso/evidencias/${dueno.operadorId}/${id}.${EXTENSIONES[tipo as TipoArchivo]}`;
    await trx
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
        por_renovacion,
        conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
        registrado_por: actor,
        registrado_en: ahora(deps),
      })
      .execute();
    return { id, clave, ...archivo, repetida: false };
  });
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
 * Lo común de aceptar, rechazar y revocar: bloquea al operador, registra lo que ya había vencido, controla quién y en qué
 * estado está, cambia la evidencia, la audita y la publica y, si es una condición del operador, vuelve a evaluar si es apto. Si el operador es la propia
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
    await registrarLoVencido(deps, trx, pedida.operador_id);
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
const TIPO_DE_DATO = "archivo-de-evidencia";

export type UrlDelArchivo = { url: string; expiraEnSegundos: number };

/** Audita antes de mostrar. Si no se pudo, no se muestra y queda en el log quién y cuál, solo con los ids (REQ-PLA-003). */
async function auditarOAnotar(
  accion: () => Promise<unknown>,
  { usuario, id, permitida, log }: { usuario: Usuario; id: string; permitida: boolean; log: LogDeEvidencias },
) {
  try {
    await accion();
  } catch (error) {
    const intento = permitida
      ? "el pedido de una evidencia: no se mostró"
      : "un intento rechazado de ver una evidencia";
    log.error({ usuario: usuario.id, evidencia: id }, `No se pudo auditar ${intento}`);
    throw error;
  }
}

/** Un pedido sin motivo: el del operador, o uno que se rechaza. */
const auditarPedido = (deps: DependenciasDeAcceso, usuario: Usuario, fila: Fila, permitida: boolean) =>
  auditarConsulta<TablasDeAcceso>(deps.db, {
    actor: usuario.roles.includes("cnrt") ? `cnrt:${usuario.id}` : actorDe(usuario),
    recurso: recurso(fila.id),
    parametros: {
      empresa: fila.operador_empresa_id,
      linea: fila.linea,
      tipoDeDato: TIPO_DE_DATO,
      resultado: permitida ? "permitida" : "rechazada",
    },
  });

async function firmar(deps: DependenciasDeAcceso, fila: Fila): Promise<UrlDelArchivo> {
  const { clave, version_archivo: version } = fila;
  const url = await almacenDe(deps).urlFirmada({ clave, version, expiraEnSegundos: EXPIRA_EN_SEGUNDOS });
  return { url, expiraEnSegundos: EXPIRA_EN_SEGUNDOS };
}

/**
 * Una URL temporal del archivo para el operador, solo de lo que cargó su empresa: lo demás, 404. El concesionario lo pide con un
 * motivo (`leerArchivoDeLaEvidencia`); la CNRT no lo ve, como los datos reservados de bienes y sucesos (403).
 */
export async function urlDeLaEvidencia(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  id: string,
  log: LogDeEvidencias,
): Promise<UrlDelArchivo> {
  const fila = await consultaDeEvidencias(deps.db).where("e.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  const { roles, empresa } = usuario;
  const esOperador = roles.includes("operador");
  const visible = puede(usuario, "leer", alcanceDe(fila));
  const permitida =
    visible &&
    esOperador &&
    !roles.includes("subcontratista") &&
    empresa === fila.operador_empresa_id &&
    empresa === fila.empresa_id;
  await auditarOAnotar(() => auditarPedido(deps, usuario, fila, permitida), { usuario, id, permitida, log });
  if (permitida) return firmar(deps, fila);
  if (!visible || esOperador) throw noEncontrado(TIPO, id);
  throw prohibido("El archivo puede tener datos de personas: lo baja el concesionario con el rol de datos reservados");
}

/** Largo máximo del motivo de una lectura, como en bienes y sucesos. */
export const MOTIVO_DE_LECTURA_MAXIMO = 500;

/**
 * Una URL temporal del archivo para el concesionario (Ley 25.326, arts. 9 y 10): exige el rol `datos_reservados` por nombre, además
 * del suyo, y decir para qué. El sistema no sabe qué trae un archivo, así que vale para toda evidencia. El motivo se guarda
 * reservado y la auditoría lleva su id.
 */
export async function leerArchivoDeLaEvidencia(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  id: string,
  entrada: { motivo: string },
  log: LogDeEvidencias,
): Promise<UrlDelArchivo> {
  const sinPermiso = () => prohibido("Bajar el archivo de una evidencia exige el rol de datos reservados (Ley 25.326)");
  if (!tieneRol(usuario, "datos_reservados")) throw sinPermiso();
  const motivo = entrada.motivo.trim();
  if (motivo === "" || motivo.length > MOTIVO_DE_LECTURA_MAXIMO) {
    const mensaje = `Para qué se baja el archivo, hasta ${MOTIVO_DE_LECTURA_MAXIMO} caracteres`;
    exigirSinErrores([{ campo: "motivo", mensaje }], "El motivo", "motivo-obligatorio");
  }
  const fila = await consultaDeEvidencias(deps.db).where("e.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  const visible = puede(usuario, "leer", alcanceDe(fila));
  const permitida = visible && puedeGestionarCriterios(usuario, deps.concesion.empresa);
  const lectura = {
    evidenciaId: id,
    // La empresa del texto guardado: el motivo es de quien lee, no del operador.
    empresaId: usuario.empresa,
    operadorEmpresaId: fila.operador_empresa_id,
    linea: fila.linea,
    tipoDeDato: TIPO_DE_DATO,
    motivo,
    conservarHasta: fila.conservar_hasta,
  };
  const registro = { actor: actorDe(usuario), accion: "leer-archivo", recurso: recurso(id), despues: lectura };
  const auditarLectura = () =>
    enTransaccion(deps.db, (trx) => auditarSinTextos(trx, { de: "lecturaDeEvidencia", ...registro }));
  await auditarOAnotar(permitida ? auditarLectura : () => auditarPedido(deps, usuario, fila, false), {
    usuario,
    id,
    permitida,
    log,
  });
  if (permitida) return firmar(deps, fila);
  throw visible ? sinPermiso() : noEncontrado(TIPO, id);
}
