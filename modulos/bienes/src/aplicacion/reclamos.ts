// Reclamos de la AC sobre un bien, calificados contra la línea de base de los dos primeros años (REQ-BIE-007; contrato
// 9.6.7, técnico 26.2.6, anexo IV 5 regla general; circular 5, consultas 121 a 125): dentro de los 2 años desde la TdP,
// un reclamo sobre un bien sin deterioro respecto del inventario inicial congelado queda señalado como no sancionable,
// con la cita del 9.6.7, si la AC constató el estado del bien (si no, queda pendiente de constatación). La calificación se calcula al leer, con el estado del bien a la fecha del reclamo (la versión
// del maestro que regía al terminar ese día): así toma el inventario inicial aunque se congele después del reclamo.
// Si la AC constató un estado, se compara el peor de los dos: el maestro lo carga el concesionario, que es quien se
// beneficia del escudo. Sin constatación de la AC el escudo no se da: el reclamo queda «pendiente de constatación». La fecha, la referencia y el estado constatado son datos de la AC: no se editan (422
// `reclamo-inmutable`), porque moverlos cambiaría la calificación.
//
// Autorización por recurso (contrato 7.2.10.2): el reclamo lleva la empresa, la línea y el ramal de su bien (al
// cargarlo o al cambiarle el bien). El alta toma la empresa del usuario, que tiene que ser la del bien, y exige escribir
// sobre el bien; leer o editar por id carga el reclamo y llama `exigir` sobre su ubicación (404 si es de otro alcance);
// en una edición la empresa no cambia nunca y, si cambian la línea o el ramal, se exige escribir también en la nueva.
// El listado filtra el alcance en SQL.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, type Recurso, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { type DatosReclamo, EVENTOS_DE_BIENES } from "../contratos.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import { aFechaArgentina, type EstadoDeBien, fechaArgentina } from "../dominio/bienes.ts";
import {
  calificarReclamo,
  type DatosDeReclamo,
  type EntradaDeReclamo,
  type EstadoInicial,
  type EvaluacionDeReclamo,
  validarReclamo,
} from "../dominio/lineaDeBase.ts";
import { actorDe, ahoraDe, type DependenciasDeBienes } from "./bienes.ts";
import {
  alcanceDeLectura,
  bienAutorizado,
  type Db,
  exigirEmpresaDelUsuario,
  fechaDe,
  instante,
  limiteDeListado,
  registroCambiado,
  type Trx,
} from "./comun.ts";
import {
  type EstadoLeido,
  estadoAlEnSql,
  estadoInicialDe,
  type LineaDeBaseLeida,
  lineaDeBaseEnSql,
} from "./inventarioInicial.ts";

/** La calificación del reclamo en la línea de base, con lo que se comparó. */
export type EvaluacionDelReclamo = EvaluacionDeReclamo & {
  /** El inventario inicial congelado que tiene el bien, si lo hay. */
  inventarioInicialId: string | null;
  fechaDelActa: string | null;
  /** Cómo estaba el bien en el inventario inicial. */
  inicial: EstadoInicial | null;
  /** Su estado al terminar el día del reclamo (hora argentina); `null` sin estado o si todavía no existía. */
  estadoAlReclamo: EstadoDeBien | null;
};

/** Un reclamo de la AC tal como lo devuelven las rutas. */
export type Reclamo = Omit<DatosDeReclamo, "estadoConstatado"> & {
  /** El estado en que la AC constató el bien, si lo dijo. */
  estadoConstatado: EstadoDeBien | null;
  id: string;
  bienId: string;
  empresaId: string;
  linea: string;
  ramal: string | null;
  version: number;
  registradoPor: string;
  registradoEn: string;
  actualizadoPor: string;
  actualizadoEn: string;
  evaluacion: EvaluacionDelReclamo;
};

export type NuevoReclamo = EntradaDeReclamo & { bienId: string };

/** Lo que se puede cambiar, con la `version` que se editó. La empresa no está: no cambia. */
export type CambiosDeReclamo = EntradaDeReclamo & { bienId?: string; version: number };

export type FiltroDeReclamos = {
  bienId?: string;
  linea?: string;
  ramal?: string;
  despuesDe?: string;
  limite?: number;
};

/** La fecha de un pedido como fecha argentina, para compararla con la guardada; si no es una fecha, tal cual. */
const fechaPedida = (fecha: string | null) => (fecha === null ? null : (aFechaArgentina(fecha.trim()) ?? fecha));

const TIPO = "ReclamoDeLaAc";
const recurso = (id: string) => `bienes.reclamo/${id}`;
const recursoDelReclamo = (r: { id: string; empresaId: string; linea: string; ramal: string | null }): Recurso => ({
  tipo: TIPO,
  id: r.id,
  empresa: r.empresaId,
  linea: r.linea,
  ...(r.ramal === null ? {} : { ramal: r.ramal }),
});

function consultaDeReclamos(db: Db | Trx) {
  return db
    .selectFrom("bienes.reclamos_de_la_ac as r")
    .select([
      "r.id",
      "r.bien_id",
      "r.empresa_id",
      "r.linea",
      "r.ramal",
      sql<string>`r.fecha::text`.as("fecha"),
      "r.referencia",
      "r.descripcion",
      "r.estado_constatado",
      "r.version",
      "r.registrado_por",
      "r.registrado_en",
      "r.actualizado_por",
      "r.actualizado_en",
      sql<LineaDeBaseLeida>`${lineaDeBaseEnSql(sql.ref("r.bien_id"), sql.ref("r.empresa_id"))}`.as("linea_de_base"),
      sql<EstadoLeido>`${estadoAlEnSql(sql.ref("r.bien_id"), sql.ref("r.fecha"))}`.as("al_reclamo"),
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeReclamos>["executeTakeFirstOrThrow"]>>;

function reclamoDe(f: Fila): Reclamo {
  const fecha = fechaDe(f.fecha) as string;
  const base = f.linea_de_base;
  const inicial = base?.entrada ? estadoInicialDe(base.entrada) : null;
  const estadoAlReclamo = f.al_reclamo?.estado ?? null;
  const estadoConstatado = (f.estado_constatado as EstadoDeBien | null) ?? null;
  const evaluacion = calificarReclamo({
    fecha,
    lineaDeBase: base && inicial ? { fechaDelActa: base.fechaDelActa, inicial } : null,
    actual: estadoAlReclamo,
    constatado: estadoConstatado,
  });
  return {
    id: f.id,
    bienId: f.bien_id,
    empresaId: f.empresa_id,
    linea: f.linea,
    ramal: f.ramal,
    fecha,
    referencia: f.referencia,
    descripcion: f.descripcion,
    estadoConstatado,
    version: f.version,
    registradoPor: f.registrado_por,
    registradoEn: instante(f.registrado_en),
    actualizadoPor: f.actualizado_por,
    actualizadoEn: instante(f.actualizado_en),
    evaluacion: {
      ...evaluacion,
      inventarioInicialId: base?.inventarioId ?? null,
      fechaDelActa: base?.fechaDelActa ?? null,
      inicial,
      estadoAlReclamo,
    },
  };
}

const leerPorId = async (db: Db | Trx, id: string) =>
  (await consultaDeReclamos(db).where("r.id", "=", id).executeTakeFirst()) ?? null;

/** Exige la acción sobre la ubicación del reclamo; fuera del alcance, 404 que nombra el reclamo. */
function exigirSobreElReclamo(usuario: Usuario, accion: "leer" | "escribir", reclamo: Reclamo): void {
  try {
    exigir(usuario, accion, recursoDelReclamo(reclamo));
  } catch (error) {
    if (error instanceof ErrorDeDominio && error.estado === 404) throw noEncontrado(TIPO, reclamo.id);
    throw error;
  }
}

const publicado = (reclamo: Reclamo, autor: string): DatosReclamo => ({
  reclamoId: reclamo.id,
  bienId: reclamo.bienId,
  empresaId: reclamo.empresaId,
  linea: reclamo.linea,
  ramal: reclamo.ramal,
  version: reclamo.version,
  fecha: reclamo.fecha,
  referencia: reclamo.referencia,
  descripcion: reclamo.descripcion,
  estadoConstatado: reclamo.estadoConstatado,
  calificacion: reclamo.evaluacion.calificacion,
  autor,
});

/** Lo que se audita y compara de un reclamo: sus datos, sin la calificación (que se calcula al leer). */
const datosAuditados = (r: Reclamo) => ({
  id: r.id,
  bienId: r.bienId,
  empresaId: r.empresaId,
  linea: r.linea,
  ramal: r.ramal,
  version: r.version,
  fecha: r.fecha,
  referencia: r.referencia,
  descripcion: r.descripcion,
  estadoConstatado: r.estadoConstatado,
  calificacion: r.evaluacion.calificacion,
});

/**
 * Alta de un reclamo de la AC sobre un bien (REQ-BIE-007): la fecha (no futura), la referencia de la AC y qué reclama
 * (422 `reclamo-invalido`). La empresa es la del usuario y tiene que ser la del bien; hay que poder escribir sobre el
 * bien (404 si no). El reclamo toma la línea y el ramal del bien y vuelve calificado.
 */
export async function registrarReclamo(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  nuevo: NuevoReclamo,
): Promise<Reclamo> {
  const ahora = ahoraDe(deps);
  const datos = validarReclamo(nuevo, fechaArgentina(ahora));
  return enTransaccion(deps.db, async (trx) => {
    const bien = await bienAutorizado(trx, usuario, "escribir", nuevo.bienId, { bloquear: true });
    const empresa = exigirEmpresaDelUsuario(usuario, bien);
    const id = nuevoId("rac");
    await trx
      .insertInto("bienes.reclamos_de_la_ac")
      .values({
        id,
        bien_id: bien.id,
        empresa_id: empresa,
        linea: bien.linea,
        ramal: bien.ramal,
        fecha: datos.fecha,
        referencia: datos.referencia,
        descripcion: datos.descripcion,
        estado_constatado: datos.estadoConstatado ?? null,
        registrado_por: actorDe(usuario),
        registrado_en: ahora,
        actualizado_por: actorDe(usuario),
        actualizado_en: ahora,
      })
      .execute();
    const reclamo = reclamoDe((await leerPorId(trx, id)) as Fila);
    await auditar<TablasDeBienes>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      despues: datosAuditados(reclamo),
    });
    await publicar(trx, { ...EVENTOS_DE_BIENES.reclamoRegistrado, datos: publicado(reclamo, actorDe(usuario)) });
    return reclamo;
  });
}

/**
 * Cambio de un reclamo con su `version` (409 si cambió). La empresa no cambia nunca. La fecha, la referencia y el estado
 * constatado son datos de la AC que deciden la calificación del 9.6.7: cambiarlos es 422 `reclamo-inmutable` (para
 * corregirlos se carga otro reclamo), y si la AC constató el estado, el bien tampoco cambia: la constatación es de ese
 * bien y el bien elige la línea de base. Mandar el mismo valor no es un cambio. Cambiarle el bien a uno sin constatación exige poder
 * escribir sobre el bien nuevo, de la misma empresa (404 si no), y el reclamo pasa a su línea y su ramal: si cambian, se
 * exige escribir también sobre la ubicación nueva.
 */
export async function editarReclamo(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeReclamo,
): Promise<Reclamo> {
  const ahora = ahoraDe(deps);
  const hoy = fechaArgentina(ahora);
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDeReclamos(trx).where("r.id", "=", id).forUpdate("r").executeTakeFirst();
    if (!fila) throw noEncontrado(TIPO, id);
    const anterior = reclamoDe(fila);
    exigirSobreElReclamo(usuario, "escribir", anterior);
    if (cambios.version !== anterior.version) throw registroCambiado("el reclamo");
    const inmutables = [
      // T1-168: la misma fecha argentina escrita con hora no es un cambio.
      ...(cambios.fecha !== undefined && fechaPedida(cambios.fecha) !== anterior.fecha ? ["fecha"] : []),
      ...(cambios.referencia !== undefined && cambios.referencia?.trim() !== anterior.referencia ? ["referencia"] : []),
      ...(cambios.estadoConstatado !== undefined && (cambios.estadoConstatado ?? null) !== anterior.estadoConstatado
        ? ["estadoConstatado"]
        : []),
      // Contrato 9.6.7: el estado constatado es el de ese bien, y el bien decide contra qué inventario inicial se compara.
      // Interpretación conservadora (validar con el asesor): con constatación, el bien tampoco cambia.
      ...(anterior.estadoConstatado !== null && cambios.bienId !== undefined && cambios.bienId !== anterior.bienId
        ? ["bienId"]
        : []),
    ];
    if (inmutables.length > 0) {
      // Contrato 9.6.7: la fecha y el estado que constató la AC deciden si el reclamo cae en el escudo de los 2 años.
      throw new ErrorDeDominio({
        codigo: "reclamo-inmutable",
        titulo: "La fecha, la referencia, el estado constatado y el bien constatado son datos de la AC y no se cambian",
        estado: 422,
        detalle: `Para corregir ${inmutables.join(", ")}, cargá otro reclamo`,
        errores: inmutables.map((campo) => ({ campo, mensaje: "Dato de la AC: no se cambia" })),
      });
    }

    const datos = validarReclamo(
      {
        fecha: anterior.fecha,
        referencia: anterior.referencia,
        descripcion: cambios.descripcion === undefined ? anterior.descripcion : cambios.descripcion,
      },
      hoy,
    );
    let ubicacion = { bienId: anterior.bienId, linea: anterior.linea, ramal: anterior.ramal };
    if (cambios.bienId !== undefined && cambios.bienId !== anterior.bienId) {
      const bien = await bienAutorizado(trx, usuario, "escribir", cambios.bienId, { bloquear: true });
      // La empresa del reclamo no cambia: el bien nuevo tiene que ser de la misma.
      if (bien.empresaId !== anterior.empresaId) throw noEncontrado("Bien", bien.id);
      ubicacion = { bienId: bien.id, linea: bien.linea, ramal: bien.ramal };
    }
    if (ubicacion.linea !== anterior.linea || ubicacion.ramal !== anterior.ramal) {
      exigir(usuario, "escribir", recursoDelReclamo({ id, empresaId: anterior.empresaId, ...ubicacion }));
    }
    const cambiados = [
      ...(ubicacion.bienId !== anterior.bienId ? ["bienId"] : []),
      ...(["fecha", "referencia", "descripcion"] as const).filter((campo) => datos[campo] !== anterior[campo]),
    ];
    if (cambiados.length === 0) return anterior;

    await trx
      .updateTable("bienes.reclamos_de_la_ac")
      .set({
        bien_id: ubicacion.bienId,
        linea: ubicacion.linea,
        ramal: ubicacion.ramal,
        fecha: datos.fecha,
        referencia: datos.referencia,
        descripcion: datos.descripcion,
        version: anterior.version + 1,
        actualizado_por: actorDe(usuario),
        actualizado_en: ahora,
      })
      .where("id", "=", id)
      .execute();
    const reclamo = reclamoDe((await leerPorId(trx, id)) as Fila);
    await auditar<TablasDeBienes>(trx, {
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      antes: datosAuditados(anterior),
      despues: datosAuditados(reclamo),
    });
    await publicar(trx, {
      ...EVENTOS_DE_BIENES.reclamoModificado,
      datos: { ...publicado(reclamo, actorDe(usuario)), cambios: cambiados },
    });
    return reclamo;
  });
}

/** Un reclamo con su calificación; 404 si no existe o es de otra empresa, línea o ramal. */
export async function leerReclamo(deps: DependenciasDeBienes, usuario: Usuario, id: string): Promise<Reclamo> {
  const fila = await leerPorId(deps.db, id);
  if (!fila) throw noEncontrado(TIPO, id);
  const reclamo = reclamoDe(fila);
  exigirSobreElReclamo(usuario, "leer", reclamo);
  return reclamo;
}

/** Los reclamos que el usuario puede ver (alcance filtrado en SQL), con su calificación; paginados por id. */
export async function listarReclamos(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  filtro: FiltroDeReclamos = {},
): Promise<{ reclamos: Reclamo[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeReclamos(deps.db)
    .where(alcanceDeLectura(usuario).enAlias("r"))
    .orderBy("r.id")
    .limit(limite + 1);
  if (filtro.bienId) consulta = consulta.where("r.bien_id", "=", filtro.bienId);
  if (filtro.linea) consulta = consulta.where("r.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("r.ramal", "=", filtro.ramal);
  if (filtro.despuesDe) consulta = consulta.where("r.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite).map(reclamoDe);
  return { reclamos: pagina, siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null };
}
