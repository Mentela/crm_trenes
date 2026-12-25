// Contactos de emergencia y recursos de auxilio del ramal (T1-27; REQ-SUC-023). Técnico 8.1.7 inc. 4 y 5: coordinar
// con las autoridades y tener disponibles los equipos de auxilio, comunicaciones, brigadas y material de señalamiento;
// SO-001 IV.3.3: la Guardia Pasiva Legal 24 h. Son datos maestros de la empresa por línea y ramal; los de emergencias
// llevan además su jurisdicción, que se cruza con la que responde red ferroviaria para el km (`ConsultasDeRed`, ADR
// 0009 §2). Cada escritura, en una transacción que audita y publica su evento (outbox).
//
// Autorización por recurso (contrato 7.2.10.2): el alta toma la empresa del usuario y exige la línea y el ramal; la
// edición carga el registro y llama `exigir`; los listados y la consulta por ubicación filtran el alcance (empresa,
// línea y ramal) en la consulta. Lo que no se ve responde 404.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { fechaCivilAR } from "@crm/plazos";
import { type DatosContactoDeEmergencia, type DatosRecursoDeAuxilio, EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import {
  contactosParaLaUbicacion,
  ESTADOS_DE_RECURSO,
  type EstadoDeRecurso,
  recursosParaElKm,
  TIPOS_DE_CONTACTO,
  TIPOS_DE_RECURSO,
  type TipoDeContacto,
  type TipoDeRecurso,
  validarJurisdiccionDelContacto,
} from "../dominio/emergencias.ts";
import { auditado } from "../dominio/textosEnLaAuditoria.ts";
import {
  actorDe,
  ahoraDe,
  camposCambiados,
  condicionDe,
  conservarDe,
  type Db,
  definidos,
  exigirAlta,
  iso,
  limiteDeListado,
  type Trx,
  versionCambiada,
} from "./comun.ts";
import type { DependenciasDeSucesos } from "./sucesos.ts";
import { auditarCambio } from "./textosDeLaAuditoria.ts";

const CONTACTO = "Contacto de emergencia";
const RECURSO = "Recurso de auxilio";
const recursoDelContacto = (id: string) => `sucesos.contacto-de-emergencia/${id}`;
const recursoDelRecurso = (id: string) => `sucesos.recurso-de-auxilio/${id}`;

export type NuevoContacto = {
  linea: string;
  ramal: string;
  tipo: TipoDeContacto;
  nombre: string;
  telefono: string;
  canalAlternativo?: string | null;
  /** Código ISO 3166-2 (`AR-B`), como lo da red ferroviaria. */
  provincia?: string | null;
  departamento?: string | null;
  municipio?: string | null;
};

export type CambiosDeContacto = {
  version: number;
  nombre?: string;
  telefono?: string;
  canalAlternativo?: string | null;
  activo?: boolean;
};

export type ContactoVisible = {
  id: string;
  empresaId: string;
  linea: string;
  ramal: string;
  tipo: TipoDeContacto;
  nombre: string;
  telefono: string;
  canalAlternativo: string | null;
  provincia: string | null;
  departamento: string | null;
  municipio: string | null;
  activo: boolean;
  version: number;
  actualizadoEn: string;
};

export type NuevoRecurso = {
  linea: string;
  ramal: string;
  tipo: TipoDeRecurso;
  descripcion: string;
  base: string;
  baseKm: number;
  estado: EstadoDeRecurso;
};

export type CambiosDeRecurso = {
  version: number;
  descripcion?: string;
  base?: string;
  baseKm?: number;
  estado?: EstadoDeRecurso;
};

export type RecursoVisible = {
  id: string;
  empresaId: string;
  linea: string;
  ramal: string;
  tipo: TipoDeRecurso;
  descripcion: string;
  base: string;
  baseKm: number;
  estado: EstadoDeRecurso;
  version: number;
  actualizadoEn: string;
};

export type FiltroDeMaestros = { linea?: string; ramal?: string; despuesDe?: string; limite?: number };

export type ConsultaDeEmergencias = { linea: string; ramal: string; km: number; fecha?: string };

export type EmergenciasDeLaUbicacion = {
  linea: string;
  ramal: string;
  km: number;
  fecha: string;
  jurisdiccion: { provincia: string; departamento: string | null; municipio: string | null } | null;
  contactos: { emergencias: ContactoVisible[]; centroDeControl: ContactoVisible[]; guardiaLegal: ContactoVisible[] };
  recursos: {
    disponibles: (RecursoVisible & { distanciaKm: number })[];
    noDisponibles: (RecursoVisible & { distanciaKm: number })[];
  };
};

// --- Lectura --------------------------------------------------------------------------------------------------------

const consultaDeContactos = (db: Db | Trx) =>
  db
    .selectFrom("sucesos.contactos_de_emergencia as c")
    .select([
      "c.id",
      "c.empresa_id",
      "c.linea",
      "c.ramal",
      "c.tipo",
      "c.denominacion",
      "c.telefono",
      "c.canal_alternativo",
      "c.provincia",
      "c.departamento",
      "c.municipio",
      "c.activo",
      "c.version",
      "c.actualizado_en",
    ]);

type FilaDeContacto = Awaited<ReturnType<ReturnType<typeof consultaDeContactos>["executeTakeFirstOrThrow"]>>;

const contactoDe = (f: FilaDeContacto): ContactoVisible => ({
  id: f.id,
  empresaId: f.empresa_id,
  linea: f.linea,
  ramal: f.ramal,
  tipo: f.tipo,
  nombre: f.denominacion,
  telefono: f.telefono,
  canalAlternativo: f.canal_alternativo,
  provincia: f.provincia,
  departamento: f.departamento,
  municipio: f.municipio,
  activo: f.activo,
  version: f.version,
  actualizadoEn: iso(f.actualizado_en),
});

const consultaDeRecursos = (db: Db | Trx) =>
  db
    .selectFrom("sucesos.recursos_de_auxilio as r")
    .select([
      "r.id",
      "r.empresa_id",
      "r.linea",
      "r.ramal",
      "r.tipo",
      "r.descripcion",
      "r.base",
      "r.base_km",
      "r.estado",
      "r.version",
      "r.actualizado_en",
    ]);

type FilaDeRecurso = Awaited<ReturnType<ReturnType<typeof consultaDeRecursos>["executeTakeFirstOrThrow"]>>;

const recursoVisibleDe = (f: FilaDeRecurso): RecursoVisible => ({
  id: f.id,
  empresaId: f.empresa_id,
  linea: f.linea,
  ramal: f.ramal,
  tipo: f.tipo,
  descripcion: f.descripcion,
  base: f.base,
  baseKm: Number(f.base_km),
  estado: f.estado,
  version: f.version,
  actualizadoEn: iso(f.actualizado_en),
});

const alcanceDe = (tipo: string, f: { id: string; empresa_id: string; linea: string; ramal: string }) => ({
  tipo,
  id: f.id,
  empresa: f.empresa_id,
  linea: f.linea,
  ramal: f.ramal,
});

/** Los contactos de la empresa en el ramal (para la derivación de un suceso ya autorizado). */
export async function contactosDelRamal(
  db: Db | Trx,
  donde: { empresa: string; linea: string; ramal: string },
): Promise<ContactoVisible[]> {
  const filas = await consultaDeContactos(db)
    .where("c.empresa_id", "=", donde.empresa)
    .where("c.linea", "=", donde.linea)
    .where("c.ramal", "=", donde.ramal)
    .orderBy("c.id")
    .execute();
  return filas.map(contactoDe);
}

/**
 * REQ-SUC-023: dado un ramal y un km, los contactos de emergencias de su jurisdicción (la de red ferroviaria a la
 * fecha), los del centro de control y la guardia legal, y los recursos de auxilio del ramal con su base y estado. Solo
 * lo que el usuario ve: empresa, línea y ramal de su alcance, filtrados en la consulta.
 */
export async function emergenciasDeLaUbicacion(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  consulta: ConsultaDeEmergencias,
): Promise<EmergenciasDeLaUbicacion> {
  // Una línea o un ramal fuera del alcance responde 404, como cualquier recurso que no se ve.
  exigir(usuario, "leer", {
    tipo: "Ramal",
    id: consulta.ramal,
    empresa: usuario.empresa,
    linea: consulta.linea,
    ramal: consulta.ramal,
  });
  const fecha = consulta.fecha ?? fechaCivilAR(ahoraDe(deps));
  const jurisdiccion = await deps.consultasDeRed.jurisdiccion(deps.db, {
    ramal: consulta.ramal,
    km: consulta.km,
    fecha,
  });
  const contactos = await consultaDeContactos(deps.db)
    .where(condicionDe(usuario, "leer", "c", { ramal: true }))
    .where("c.linea", "=", consulta.linea)
    .where("c.ramal", "=", consulta.ramal)
    .orderBy("c.id")
    .execute();
  const recursos = await consultaDeRecursos(deps.db)
    .where(condicionDe(usuario, "leer", "r", { ramal: true }))
    .where("r.linea", "=", consulta.linea)
    .where("r.ramal", "=", consulta.ramal)
    .orderBy("r.id")
    .execute();
  const plana = jurisdiccion
    ? {
        provincia: jurisdiccion.provincia.codigo,
        departamento: jurisdiccion.departamento,
        municipio: jurisdiccion.municipio,
      }
    : null;
  return {
    linea: consulta.linea,
    ramal: consulta.ramal,
    km: jurisdiccion?.km ?? consulta.km,
    fecha,
    jurisdiccion: plana,
    contactos: contactosParaLaUbicacion(contactos.map(contactoDe), plana),
    recursos: recursosParaElKm(recursos.map(recursoVisibleDe), consulta.km),
  };
}

export async function listarContactos(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  filtro: FiltroDeMaestros = {},
): Promise<{ contactos: ContactoVisible[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeContactos(deps.db)
    .where(condicionDe(usuario, "leer", "c", { ramal: true }))
    .orderBy("c.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("c.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("c.ramal", "=", filtro.ramal);
  if (filtro.despuesDe) consulta = consulta.where("c.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    contactos: pagina.map(contactoDe),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

export async function listarRecursos(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  filtro: FiltroDeMaestros & { estado?: EstadoDeRecurso } = {},
): Promise<{ recursos: RecursoVisible[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeRecursos(deps.db)
    .where(condicionDe(usuario, "leer", "r", { ramal: true }))
    .orderBy("r.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("r.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("r.ramal", "=", filtro.ramal);
  if (filtro.estado) consulta = consulta.where("r.estado", "=", filtro.estado);
  if (filtro.despuesDe) consulta = consulta.where("r.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    recursos: pagina.map(recursoVisibleDe),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

// --- Escritura ------------------------------------------------------------------------------------------------------

const textoONulo = (v: string | null | undefined) => {
  const t = typeof v === "string" ? v.trim() : "";
  return t === "" ? null : t;
};

function exigirTexto(campos: Record<string, string | undefined>, titulo: string) {
  const errores = Object.entries(campos)
    .filter(([, v]) => !v?.trim())
    .map(([campo]) => ({ campo, mensaje: "Falta el dato" }));
  if (errores.length) throw new ErrorDeDominio({ codigo: "datos-faltantes", titulo, errores });
}

const publicadoDelContacto = (c: ContactoVisible): DatosContactoDeEmergencia => ({
  contactoId: c.id,
  empresaId: c.empresaId,
  linea: c.linea,
  ramal: c.ramal,
  tipo: c.tipo,
  provincia: c.provincia,
  departamento: c.departamento,
  municipio: c.municipio,
  activo: c.activo,
  version: c.version,
});

/** Sin la descripción ni la base: se escriben a mano y pueden nombrar a una persona (Ley 25.326; T1-456). */
const publicadoDelRecurso = (r: RecursoVisible): DatosRecursoDeAuxilio => ({
  recursoId: r.id,
  empresaId: r.empresaId,
  linea: r.linea,
  ramal: r.ramal,
  tipo: r.tipo,
  baseKm: r.baseKm,
  estado: r.estado,
  version: r.version,
});

/** Alta de un contacto de emergencia del ramal (técnico 8.1.7 inc. 4; SO-001 IV.3.3). La empresa es la del usuario. */
export async function registrarContacto(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  entrada: NuevoContacto,
): Promise<ContactoVisible> {
  const empresa = exigirAlta(usuario, { linea: entrada.linea, ramal: entrada.ramal });
  if (!Object.hasOwn(TIPOS_DE_CONTACTO, entrada.tipo)) {
    throw new ErrorDeDominio({
      codigo: "tipo-desconocido",
      titulo: "Tipo de contacto desconocido",
      errores: [{ campo: "tipo", mensaje: "Tipo de contacto desconocido" }],
    });
  }
  exigirTexto({ nombre: entrada.nombre, telefono: entrada.telefono }, "Al contacto le faltan datos");
  const jurisdiccion = {
    provincia: textoONulo(entrada.provincia),
    departamento: textoONulo(entrada.departamento),
    municipio: textoONulo(entrada.municipio),
  };
  validarJurisdiccionDelContacto(entrada.tipo, jurisdiccion);
  return enTransaccion(deps.db, async (trx) => {
    const id = nuevoId("cem");
    await trx
      .insertInto("sucesos.contactos_de_emergencia")
      .values({
        id,
        empresa_id: empresa,
        linea: entrada.linea,
        ramal: entrada.ramal,
        tipo: entrada.tipo,
        denominacion: entrada.nombre.trim(),
        telefono: entrada.telefono.trim(),
        canal_alternativo: textoONulo(entrada.canalAlternativo),
        ...jurisdiccion,
        conservar_hasta: conservarDe(deps),
        registrado_por: actorDe(usuario),
      })
      .execute();
    const contacto = contactoDe(await consultaDeContactos(trx).where("c.id", "=", id).executeTakeFirstOrThrow());
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoDelContacto(id),
      despues: auditado("contactoDeEmergencia", contacto),
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.contactoDeEmergenciaRegistrado,
      datos: publicadoDelContacto(contacto),
    });
    return contacto;
  });
}

/** Edición de un contacto: nombre, teléfono, canal alternativo y si está activo. La ubicación y el tipo no cambian. */
export async function editarContacto(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeContacto,
): Promise<ContactoVisible> {
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDeContactos(trx).where("c.id", "=", id).forUpdate().executeTakeFirst();
    if (!fila) throw noEncontrado(CONTACTO, id);
    exigir(usuario, "escribir", alcanceDe(CONTACTO, fila));
    if (cambios.version !== fila.version) throw versionCambiada();
    const anterior = contactoDe(fila);
    const { version: _, ...pedidos } = cambios;
    const despues = { ...anterior, ...definidos(pedidos) };
    exigirTexto({ nombre: despues.nombre, telefono: despues.telefono }, "Al contacto le faltan datos");
    const cambiados = camposCambiados(
      {
        nombre: anterior.nombre,
        telefono: anterior.telefono,
        canalAlternativo: anterior.canalAlternativo,
        activo: anterior.activo,
      },
      {
        nombre: despues.nombre.trim(),
        telefono: despues.telefono.trim(),
        canalAlternativo: textoONulo(despues.canalAlternativo),
        activo: despues.activo,
      },
    );
    if (cambiados.length === 0) return anterior;
    await trx
      .updateTable("sucesos.contactos_de_emergencia")
      .set({
        denominacion: despues.nombre.trim(),
        telefono: despues.telefono.trim(),
        canal_alternativo: textoONulo(despues.canalAlternativo),
        activo: despues.activo,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const contacto = contactoDe(await consultaDeContactos(trx).where("c.id", "=", id).executeTakeFirstOrThrow());
    await auditarCambio(trx, {
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recursoDelContacto(id),
      de: "contactoDeEmergencia",
      origen: { tabla: "contactos_de_emergencia", id },
      dueno: { empresaId: contacto.empresaId, linea: contacto.linea, ramal: contacto.ramal },
      antes: anterior,
      despues: contacto,
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.contactoDeEmergenciaActualizado,
      datos: { ...publicadoDelContacto(contacto), cambios: cambiados },
    });
    return contacto;
  });
}

function validarRecurso(r: { tipo: string; descripcion: string; base: string; baseKm: number; estado: string }) {
  const errores: { campo: string; mensaje: string }[] = [];
  if (!Object.hasOwn(TIPOS_DE_RECURSO, r.tipo)) errores.push({ campo: "tipo", mensaje: "Tipo de recurso desconocido" });
  if (!r.descripcion?.trim()) errores.push({ campo: "descripcion", mensaje: "Falta qué es el recurso" });
  if (!r.base?.trim()) errores.push({ campo: "base", mensaje: "Falta la base del recurso" });
  if (!Number.isFinite(r.baseKm) || r.baseKm < 0) {
    errores.push({ campo: "baseKm", mensaje: "El km de la base es un número mayor o igual que 0" });
  }
  if (!Object.hasOwn(ESTADOS_DE_RECURSO, r.estado)) errores.push({ campo: "estado", mensaje: "Estado desconocido" });
  if (errores.length)
    throw new ErrorDeDominio({ codigo: "recurso-invalido", titulo: "El recurso no es válido", errores });
}

/** Alta de un recurso de auxilio del ramal con su base y estado (técnico 8.1.7 inc. 5). */
export async function registrarRecurso(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  entrada: NuevoRecurso,
): Promise<RecursoVisible> {
  const empresa = exigirAlta(usuario, { linea: entrada.linea, ramal: entrada.ramal });
  validarRecurso(entrada);
  return enTransaccion(deps.db, async (trx) => {
    const id = nuevoId("rau");
    await trx
      .insertInto("sucesos.recursos_de_auxilio")
      .values({
        id,
        empresa_id: empresa,
        linea: entrada.linea,
        ramal: entrada.ramal,
        tipo: entrada.tipo,
        descripcion: entrada.descripcion.trim(),
        base: entrada.base.trim(),
        base_km: entrada.baseKm.toFixed(3),
        estado: entrada.estado,
        conservar_hasta: conservarDe(deps),
        registrado_por: actorDe(usuario),
      })
      .execute();
    const recurso = recursoVisibleDe(await consultaDeRecursos(trx).where("r.id", "=", id).executeTakeFirstOrThrow());
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoDelRecurso(id),
      despues: auditado("recursoDeAuxilio", recurso),
    });
    await publicar(trx, { ...EVENTOS_DE_SUCESOS.recursoDeAuxilioRegistrado, datos: publicadoDelRecurso(recurso) });
    return recurso;
  });
}

/** Edición de un recurso: su descripción, base y estado (un recurso fuera de servicio deja de ofrecerse). */
export async function editarRecurso(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeRecurso,
): Promise<RecursoVisible> {
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDeRecursos(trx).where("r.id", "=", id).forUpdate().executeTakeFirst();
    if (!fila) throw noEncontrado(RECURSO, id);
    exigir(usuario, "escribir", alcanceDe(RECURSO, fila));
    if (cambios.version !== fila.version) throw versionCambiada();
    const anterior = recursoVisibleDe(fila);
    const { version: _, ...pedidos } = cambios;
    const despues = { ...anterior, ...definidos(pedidos) };
    validarRecurso(despues);
    const editable = (r: RecursoVisible) => ({
      descripcion: r.descripcion.trim(),
      base: r.base.trim(),
      baseKm: Math.round(r.baseKm * 1000) / 1000,
      estado: r.estado,
    });
    const cambiados = camposCambiados(editable(anterior), editable(despues));
    if (cambiados.length === 0) return anterior;
    const nuevo = editable(despues);
    await trx
      .updateTable("sucesos.recursos_de_auxilio")
      .set({
        descripcion: nuevo.descripcion,
        base: nuevo.base,
        base_km: nuevo.baseKm.toFixed(3),
        estado: nuevo.estado,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const recurso = recursoVisibleDe(await consultaDeRecursos(trx).where("r.id", "=", id).executeTakeFirstOrThrow());
    await auditarCambio(trx, {
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recursoDelRecurso(id),
      de: "recursoDeAuxilio",
      origen: { tabla: "recursos_de_auxilio", id },
      dueno: { empresaId: recurso.empresaId, linea: recurso.linea, ramal: recurso.ramal },
      antes: anterior,
      despues: recurso,
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.recursoDeAuxilioActualizado,
      datos: { ...publicadoDelRecurso(recurso), cambios: cambiados },
    });
    return recurso;
  });
}
