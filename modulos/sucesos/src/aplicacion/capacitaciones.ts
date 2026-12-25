// Casos de uso del padrón del personal alcanzado y de las capacitaciones en el PRE (REQ-SUC-022; técnico 8.1.7 inc. 3;
// contrato 7.6.2): cada capacitación con fecha, contenido, instructor, asistentes y constancia; la lista del personal
// operativo y jerárquico sin capacitación en un año calendario; y la exportación del registro de un año para la CNRT.
// Legajos y nombres son datos personales (Ley 25.326): no salen en los eventos, y exportarlos queda auditado.
// Autorización por recurso (contrato 7.2.10.2): son registros de toda la línea (sin ramal); el alta toma la empresa del
// usuario, la lectura y la edición cargan el registro y llaman `exigir`, y los listados filtran en SQL.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, type Usuario } from "@crm/identidad";
import { noEncontrado, nuevoId } from "@crm/nucleo";
import { type DatosCapacitacion, EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { responsableParaEventos } from "../dominio/investigacion.ts";
import {
  type CapacitacionExportada,
  type CategoriaDePersonal,
  type DatosDeCapacitacion,
  type DatosDePersonal,
  erroresDeCapacitacion,
  erroresDePersonal,
  exigirSinErrores,
  faltantesDeCapacitacion,
} from "../dominio/planDeRespuesta.ts";
import { auditado } from "../dominio/textosEnLaAuditoria.ts";
import {
  actorDe,
  camposCambiados,
  comoTexto,
  condicionDe,
  conservarDe,
  cursorPorFecha,
  type Db,
  type DependenciasDelPlan,
  definidos,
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

// ---------------------------------------------------------------------------------------------------------------
// Padrón del personal alcanzado

const TIPO_PERSONAL = "Personal del PRE";

export type Personal = DatosDePersonal & {
  id: string;
  empresaId: string;
  activo: boolean;
  version: number;
  registradoEn: string;
  actualizadoEn: string;
};

export type CambiosDePersonal = Partial<Omit<DatosDePersonal, "legajo">> & { activo?: boolean; version: number };

function consultaDePersonal(db: Db | Trx) {
  return db
    .selectFrom("sucesos.personal_del_pre as p")
    .select([
      "p.id",
      "p.empresa_id",
      "p.linea",
      "p.legajo",
      "p.nombre",
      "p.categoria",
      "p.activo",
      "p.version",
      "p.registrado_en",
      "p.actualizado_en",
    ]);
}

type FilaDePersonal = Awaited<ReturnType<ReturnType<typeof consultaDePersonal>["executeTakeFirstOrThrow"]>>;

const personalDe = (f: FilaDePersonal): Personal => ({
  id: f.id,
  empresaId: f.empresa_id,
  linea: f.linea,
  legajo: f.legajo,
  nombre: f.nombre,
  categoria: f.categoria,
  activo: f.activo,
  version: f.version,
  registradoEn: iso(f.registrado_en),
  actualizadoEn: iso(f.actualizado_en),
});

/** Lo que se publica del padrón: sin legajo ni nombre. */
async function publicarPersonal(trx: Trx, p: Personal) {
  await publicar(trx, {
    ...EVENTOS_DE_SUCESOS.personalDelPreActualizado,
    datos: {
      personalId: p.id,
      empresaId: p.empresaId,
      linea: p.linea,
      categoria: p.categoria,
      activo: p.activo,
      version: p.version,
    },
  });
}

/** Alta de una persona en el padrón del personal operativo y jerárquico. Un legajo, una vez por empresa. */
export async function registrarPersonal(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  entrada: DatosDePersonal,
): Promise<Personal> {
  const datos: DatosDePersonal = {
    linea: entrada.linea,
    legajo: entrada.legajo.trim(),
    nombre: entrada.nombre.trim(),
    categoria: entrada.categoria,
  };
  exigirSinErrores(erroresDePersonal(datos), "La persona");
  const empresa = exigirAlta(usuario, { linea: datos.linea });
  return enTransaccion(deps.db, async (trx) => {
    const id = nuevoId("ppr");
    await sinDuplicado(
      trx
        .insertInto("sucesos.personal_del_pre")
        .values({
          id,
          empresa_id: empresa,
          ...datos,
          conservar_hasta: conservarDe(deps),
          registrado_por: actorDe(usuario),
        })
        .execute(),
      `El legajo ${datos.legajo} ya está en el padrón de la empresa`,
    );
    const persona = personalDe(await consultaDePersonal(trx).where("p.id", "=", id).executeTakeFirstOrThrow());
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: `sucesos.personal-del-pre/${id}`,
      despues: auditado("personalDelPre", persona),
    });
    await publicarPersonal(trx, persona);
    return persona;
  });
}

export type FiltroDePersonal = { linea?: string; empresa?: string; despuesDe?: string; limite?: number };

export async function listarPersonal(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  filtro: FiltroDePersonal = {},
): Promise<{ personal: Personal[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDePersonal(deps.db)
    .where(condicionDe(usuario, "leer", "p"))
    .orderBy("p.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("p.linea", "=", filtro.linea);
  if (filtro.empresa) consulta = consulta.where("p.empresa_id", "=", filtro.empresa);
  if (filtro.despuesDe) consulta = consulta.where("p.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return { personal: pagina.map(personalDe), siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null };
}

/** Edición de una persona del padrón (nombre, categoría, línea, baja). El legajo y la empresa no cambian. */
export async function editarPersonal(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  id: string,
  cambios: CambiosDePersonal,
): Promise<Personal> {
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDePersonal(trx).where("p.id", "=", id).forUpdate().executeTakeFirst();
    if (!fila) throw noEncontrado(TIPO_PERSONAL, id);
    exigir(usuario, "escribir", deLaLinea(TIPO_PERSONAL, fila));
    if (cambios.version !== fila.version) throw versionCambiada();
    const antes = { linea: fila.linea, nombre: fila.nombre, categoria: fila.categoria, activo: fila.activo };
    const { version: _, ...pedidos } = cambios;
    const despues = { ...antes, ...definidos(pedidos) };
    despues.nombre = despues.nombre.trim();
    exigirSinErrores(erroresDePersonal({ ...despues, legajo: fila.legajo }), "La persona");
    const cambiados = camposCambiados(antes, despues);
    if (cambiados.length === 0) return personalDe(fila);
    if (despues.linea !== antes.linea) {
      exigir(usuario, "escribir", deLaLinea(TIPO_PERSONAL, { id, empresa_id: fila.empresa_id, linea: despues.linea }));
    }
    await trx
      .updateTable("sucesos.personal_del_pre")
      .set({ ...despues, version: sql<number>`version + 1`, actualizado_en: sql<Date>`now()` })
      .where("id", "=", id)
      .execute();
    const persona = personalDe(await consultaDePersonal(trx).where("p.id", "=", id).executeTakeFirstOrThrow());
    await auditarCambio(trx, {
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: `sucesos.personal-del-pre/${id}`,
      de: "personalDelPre",
      origen: { tabla: "personal_del_pre", id },
      dueno: { empresaId: persona.empresaId, linea: persona.linea },
      antes: personalDe(fila),
      despues: persona,
    });
    await publicarPersonal(trx, persona);
    return persona;
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Capacitaciones

const TIPO = "Capacitación";
const recurso = (id: string) => `sucesos.capacitacion/${id}`;

export type Capacitacion = DatosDeCapacitacion & {
  id: string;
  empresaId: string;
  asistentes: string[];
  conservarHasta: string;
  version: number;
  registradoPor: string;
  registradoEn: string;
  actualizadoEn: string;
};

export type CambiosDeCapacitacion = Partial<DatosDeCapacitacion> & { version: number };

function consultaDeCapacitaciones(db: Db | Trx) {
  return db
    .selectFrom("sucesos.capacitaciones_del_pre as c")
    .select([
      "c.id",
      "c.empresa_id",
      "c.linea",
      comoTexto("c", "fecha"),
      "c.contenido",
      "c.instructor",
      "c.asistentes",
      "c.constancia",
      comoTexto("c", "conservar_hasta"),
      "c.version",
      "c.registrado_por",
      "c.registrado_en",
      "c.actualizado_en",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeCapacitaciones>["executeTakeFirstOrThrow"]>>;

const datosDe = (f: Fila): DatosDeCapacitacion => ({
  linea: f.linea,
  fecha: f.fecha,
  contenido: f.contenido,
  instructor: f.instructor,
  asistentes: f.asistentes,
  constancia: f.constancia,
});

const capacitacionDe = (f: Fila): Capacitacion => ({
  id: f.id,
  empresaId: f.empresa_id,
  ...datosDe(f),
  asistentes: f.asistentes,
  conservarHasta: f.conservar_hasta,
  version: f.version,
  registradoPor: f.registrado_por,
  registradoEn: iso(f.registrado_en),
  actualizadoEn: iso(f.actualizado_en),
});

/**
 * Lo que se publica (Ley 25.326): los asistentes como cantidad, nunca sus legajos; el instructor, solo si es un cargo del
 * catálogo; el contenido y la constancia, que se escriben a mano, no (T1-456).
 */
const publicado = (c: Capacitacion): DatosCapacitacion => {
  const instructor = responsableParaEventos(c.instructor);
  return {
    capacitacionId: c.id,
    empresaId: c.empresaId,
    linea: c.linea,
    fecha: c.fecha,
    ...(instructor === undefined ? {} : { instructor }),
    cantidadDeAsistentes: c.asistentes.length,
    version: c.version,
  };
};

const normalizar = (d: DatosDeCapacitacion): DatosDeCapacitacion => ({
  linea: d.linea,
  fecha: d.fecha,
  contenido: d.contenido.trim(),
  instructor: d.instructor.trim(),
  asistentes: d.asistentes.map((l) => l.trim()),
  constancia: d.constancia.trim(),
});

/** Cada asistente tiene que estar en el padrón de la empresa (de cualquiera de sus líneas). */
async function exigirAsistentesEnPadron(trx: Trx, empresa: string, asistentes: readonly string[]) {
  const encontrados = await trx
    .selectFrom("sucesos.personal_del_pre")
    .select("legajo")
    .where("empresa_id", "=", empresa)
    .where("legajo", "in", [...asistentes])
    .execute();
  const faltan = asistentes.filter((l) => !encontrados.some((e) => e.legajo === l));
  if (faltan.length) {
    exigirSinErrores(
      [{ campo: "asistentes", mensaje: `Legajos que no están en el padrón de la empresa: ${faltan.join(", ")}` }],
      "La capacitación",
    );
  }
}

/** Alta de una capacitación en el PRE (REQ-SUC-022). */
export async function registrarCapacitacion(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  entrada: DatosDeCapacitacion,
): Promise<Capacitacion> {
  const datos = normalizar(entrada);
  exigirSinErrores(erroresDeCapacitacion(datos, hoyDe(deps)), "La capacitación");
  const empresa = exigirAlta(usuario, { linea: datos.linea });
  return enTransaccion(deps.db, async (trx) => {
    await exigirAsistentesEnPadron(trx, empresa, datos.asistentes);
    const id = nuevoId("cap");
    await trx
      .insertInto("sucesos.capacitaciones_del_pre")
      .values({
        id,
        empresa_id: empresa,
        ...datos,
        asistentes: [...datos.asistentes],
        conservar_hasta: conservarDe(deps),
        registrado_por: actorDe(usuario),
      })
      .execute();
    const capacitacion = capacitacionDe(
      await consultaDeCapacitaciones(trx).where("c.id", "=", id).executeTakeFirstOrThrow(),
    );
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      despues: auditado("capacitacion", capacitacion),
    });
    await publicar(trx, { ...EVENTOS_DE_SUCESOS.capacitacionRegistrada, datos: publicado(capacitacion) });
    return capacitacion;
  });
}

/** Una capacitación por id, si el usuario la puede ver; si no existe o es de otro alcance, 404. */
export async function leerCapacitacion(deps: DependenciasDelPlan, usuario: Usuario, id: string): Promise<Capacitacion> {
  const fila = await consultaDeCapacitaciones(deps.db).where("c.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", deLaLinea(TIPO, fila));
  return capacitacionDe(fila);
}

export type FiltroDeCapacitaciones = {
  linea?: string;
  empresa?: string;
  anio?: number;
  despuesDe?: string;
  limite?: number;
};

const delAnio = (alias: string, anio: number) =>
  sql<boolean>`${sql.ref(`${alias}.fecha`)} between ${`${anio}-01-01`}::date and ${`${anio}-12-31`}::date`;

/** Las capacitaciones que el usuario puede ver, de la más reciente a la más vieja por su fecha, de a páginas (T1-155). */
export async function listarCapacitaciones(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  filtro: FiltroDeCapacitaciones = {},
): Promise<{ capacitaciones: Capacitacion[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeCapacitaciones(deps.db)
    .where(condicionDe(usuario, "leer", "c"))
    .orderBy("c.fecha", "desc")
    .orderBy("c.id", "desc")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("c.linea", "=", filtro.linea);
  if (filtro.empresa) consulta = consulta.where("c.empresa_id", "=", filtro.empresa);
  if (filtro.anio) consulta = consulta.where(delAnio("c", filtro.anio));
  if (filtro.despuesDe !== undefined) {
    consulta = consulta.where(despuesDelCursor("c", "fecha", leerCursorPorFecha(filtro.despuesDe, "cap")));
  }
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  const ultima = pagina.at(-1);
  return {
    capacitaciones: pagina.map(capacitacionDe),
    siguiente: filas.length > limite && ultima ? cursorPorFecha(ultima.fecha, ultima.id) : null,
  };
}

/**
 * Edición de una capacitación (corregir un dato, sumar un asistente o la constancia). La empresa no cambia nunca; si
 * cambia la línea, el usuario también tiene que poder escribir en la nueva. Con una versión vieja, 409.
 */
export async function editarCapacitacion(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeCapacitacion,
): Promise<Capacitacion> {
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDeCapacitaciones(trx).where("c.id", "=", id).forUpdate().executeTakeFirst();
    if (!fila) throw noEncontrado(TIPO, id);
    exigir(usuario, "escribir", deLaLinea(TIPO, fila));
    if (cambios.version !== fila.version) throw versionCambiada();
    const antes = datosDe(fila);
    const { version: _, ...pedidos } = cambios;
    const despues = normalizar({ ...antes, ...definidos(pedidos) });
    exigirSinErrores(erroresDeCapacitacion(despues, hoyDe(deps)), "La capacitación");
    const cambiados = camposCambiados(antes, despues);
    if (cambiados.length === 0) return capacitacionDe(fila);
    if (despues.linea !== antes.linea) {
      exigir(usuario, "escribir", deLaLinea(TIPO, { id, empresa_id: fila.empresa_id, linea: despues.linea }));
    }
    if (cambiados.includes("asistentes")) await exigirAsistentesEnPadron(trx, fila.empresa_id, despues.asistentes);
    const anterior = capacitacionDe(fila);
    await trx
      .updateTable("sucesos.capacitaciones_del_pre")
      .set({
        ...despues,
        asistentes: [...despues.asistentes],
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const capacitacion = capacitacionDe(
      await consultaDeCapacitaciones(trx).where("c.id", "=", id).executeTakeFirstOrThrow(),
    );
    await auditarCambio(trx, {
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      de: "capacitacion",
      origen: { tabla: "capacitaciones_del_pre", id },
      dueno: { empresaId: capacitacion.empresaId, linea: capacitacion.linea },
      antes: anterior,
      despues: capacitacion,
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.capacitacionActualizada,
      datos: { ...publicado(capacitacion), cambios: cambiados },
    });
    return capacitacion;
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Personal sin capacitación y exportación del registro anual

export type PersonalSinCapacitacion = {
  id: string;
  empresaId: string;
  linea: string;
  legajo: string;
  nombre: string;
  categoria: CategoriaDePersonal;
};

/** Capacitaciones de un año de esas empresas (todas sus líneas: una persona puede capacitarse en otra). */
async function capacitacionesDelAnio(db: Db | Trx, empresas: readonly string[], anio: number) {
  if (empresas.length === 0) return [];
  return db
    .selectFrom("sucesos.capacitaciones_del_pre as c")
    .select(["c.empresa_id", comoTexto("c", "fecha"), "c.asistentes"])
    .where("c.empresa_id", "in", [...empresas])
    .where(delAnio("c", anio))
    .execute();
}

/**
 * El personal operativo y jerárquico activo, dentro del alcance de quien consulta (o de toda la base si no se pasa
 * usuario, para la tarea programada), que no tuvo ninguna capacitación en el PRE en el año calendario (técnico 8.1.7
 * inc. 3). La regla es la de `faltantesDeCapacitacion`, por empresa.
 */
export async function personalSinCapacitacion(
  db: Db | Trx,
  consulta: { anio: number; usuario?: Usuario; linea?: string; empresa?: string },
): Promise<PersonalSinCapacitacion[]> {
  let personas = consultaDePersonal(db).where("p.activo", "=", true);
  if (consulta.usuario) personas = personas.where(condicionDe(consulta.usuario, "leer", "p"));
  if (consulta.linea) personas = personas.where("p.linea", "=", consulta.linea);
  if (consulta.empresa) personas = personas.where("p.empresa_id", "=", consulta.empresa);
  const padron = await personas.orderBy("p.empresa_id").orderBy("p.legajo").execute();
  const empresas = [...new Set(padron.map((p) => p.empresa_id))];
  const capacitaciones = await capacitacionesDelAnio(db, empresas, consulta.anio);
  return empresas.flatMap((empresa) =>
    faltantesDeCapacitacion(
      padron.filter((p) => p.empresa_id === empresa),
      capacitaciones.filter((c) => c.empresa_id === empresa),
      consulta.anio,
    ).map((p) => ({
      id: p.id,
      empresaId: p.empresa_id,
      linea: p.linea,
      legajo: p.legajo,
      nombre: p.nombre,
      categoria: p.categoria,
    })),
  );
}

export async function listarSinCapacitacion(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  consulta: { anio: number; linea?: string; empresa?: string },
): Promise<{ anio: number; personal: PersonalSinCapacitacion[] }> {
  return { anio: consulta.anio, personal: await personalSinCapacitacion(deps.db, { ...consulta, usuario }) };
}

/**
 * El registro de capacitaciones de un año (técnico 8.1.7 inc. 3: la AC puede exigir los registros de toda la
 * concesión), con nombre y categoría de cada asistente según el padrón. Lleva datos reservados (Ley 25.326): cada
 * exportación queda en la auditoría.
 */
export async function exportarCapacitaciones(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  consulta: { anio: number; linea?: string; empresa?: string },
): Promise<{ anio: number; capacitaciones: CapacitacionExportada[] }> {
  return enTransaccion(deps.db, async (trx) => {
    let filas = consultaDeCapacitaciones(trx)
      .where(condicionDe(usuario, "leer", "c"))
      .where(delAnio("c", consulta.anio))
      .orderBy("c.fecha")
      .orderBy("c.id");
    if (consulta.linea) filas = filas.where("c.linea", "=", consulta.linea);
    if (consulta.empresa) filas = filas.where("c.empresa_id", "=", consulta.empresa);
    const capacitaciones = await filas.execute();
    const legajos = [...new Set(capacitaciones.flatMap((c) => c.asistentes))];
    const empresas = [...new Set(capacitaciones.map((c) => c.empresa_id))];
    const padron =
      legajos.length === 0
        ? []
        : await trx
            .selectFrom("sucesos.personal_del_pre")
            .select(["empresa_id", "legajo", "nombre", "categoria"])
            .where("empresa_id", "in", empresas)
            .where("legajo", "in", legajos)
            .execute();
    const exportadas = capacitaciones.map((c) => ({
      id: c.id,
      empresaId: c.empresa_id,
      linea: c.linea,
      fecha: c.fecha,
      contenido: c.contenido,
      instructor: c.instructor,
      constancia: c.constancia,
      asistentes: c.asistentes.map((legajo) => {
        const persona = padron.find((p) => p.empresa_id === c.empresa_id && p.legajo === legajo);
        return { legajo, nombre: persona?.nombre ?? null, categoria: persona?.categoria ?? null };
      }),
    }));
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "exportar",
      recurso: `sucesos.capacitaciones-del-pre/${consulta.anio}`,
      despues: {
        anio: consulta.anio,
        linea: consulta.linea ?? null,
        empresa: consulta.empresa ?? null,
        capacitaciones: exportadas.map((c) => c.id),
      },
    });
    return { anio: consulta.anio, capacitaciones: exportadas };
  });
}
