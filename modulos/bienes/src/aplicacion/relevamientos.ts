// Casos de uso del relevamiento de los bienes transferidos para el informe conjunto (REQ-BIE-003; contrato 6.1.1,
// 6.1.4 a 6.1.6). Toda escritura va en una transacción que también audita y publica el evento (outbox). El cierre del
// informe con efecto ante el Concedente es T1-76.
//
// Autorización por recurso (contrato 7.2.10.2): un relevamiento se autoriza a través de su bien (empresa, línea y ramal
// actuales); el alta toma la empresa del usuario; el listado filtra el alcance en SQL.
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { noEncontrado, nuevoId } from "@crm/nucleo";
import { type DatosRelevamiento, EVENTOS_DE_BIENES } from "../contratos.ts";
import { fechaArgentina } from "../dominio/bienes.ts";
import {
  type ContratoOGravamen,
  type DatosDeRelevamiento,
  type EntradaDeRelevamiento,
  type Existencia,
  exigirBienTransferido,
  validarRelevamiento,
} from "../dominio/relevamiento.ts";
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
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

/** El relevamiento de un bien transferido, tal como lo devuelven las rutas. */
export type Relevamiento = DatosDeRelevamiento & {
  id: string;
  bienId: string;
  empresaId: string;
  version: number;
  registradoPor: string;
  registradoEn: string;
  actualizadoPor: string;
  actualizadoEn: string;
};

export type NuevoRelevamiento = EntradaDeRelevamiento & { bienId: string };

export type CambiosDeRelevamiento = EntradaDeRelevamiento & { version: number };

export type FiltroDeRelevamientos = {
  linea?: string;
  ramal?: string;
  existencia?: Existencia;
  despuesDe?: string;
  limite?: number;
};

/** Un bien transferido del informe conjunto: sin relevamiento cargado, «no relevado». */
export type BienDelInforme = {
  bienId: string;
  linea: string;
  ramal: string | null;
  tipo: string;
  descripcion: string;
  existencia: Existencia;
  relevamiento: Relevamiento | null;
  /** REQ-BIE-005: el bien tiene alguna observación del concesionario (contrato 6.1.5). */
  enDiscrepancia: boolean;
};

const TIPO = "Relevamiento";
const recurso = (id: string) => `bienes.relevamiento/${id}`;

function consultaDeRelevamientos(db: Db | Trx) {
  return db
    .selectFrom("bienes.relevamientos as r")
    .select([
      "r.id",
      "r.bien_id",
      "r.empresa_id",
      "r.existencia",
      "r.estado_fisico",
      "r.estado_juridico",
      "r.contratos_y_gravamenes",
      sql<string | null>`r.fecha::text`.as("fecha"),
      "r.responsable",
      "r.version",
      "r.registrado_por",
      "r.registrado_en",
      "r.actualizado_por",
      "r.actualizado_en",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeRelevamientos>["executeTakeFirstOrThrow"]>>;

function relevamientoDe(fila: Fila): Relevamiento {
  return {
    id: fila.id,
    bienId: fila.bien_id,
    empresaId: fila.empresa_id,
    existencia: fila.existencia as Existencia,
    estadoFisico: fila.estado_fisico,
    estadoJuridico: fila.estado_juridico,
    contratosYGravamenes: fila.contratos_y_gravamenes as ContratoOGravamen[],
    fecha: fechaDe(fila.fecha),
    responsable: fila.responsable,
    version: fila.version,
    registradoPor: fila.registrado_por,
    registradoEn: instante(fila.registrado_en),
    actualizadoPor: fila.actualizado_por,
    actualizadoEn: instante(fila.actualizado_en),
  };
}

const publicado = (r: Relevamiento): DatosRelevamiento => ({
  relevamientoId: r.id,
  bienId: r.bienId,
  empresaId: r.empresaId,
  version: r.version,
  existencia: r.existencia,
  estadoFisico: r.estadoFisico,
  // T1-499 (Ley 25.326): sin el responsable, el estado jurídico ni los textos de cada contrato o gravamen.
  contratosYGravamenes: r.contratosYGravamenes.map(({ tipo }) => ({ tipo })),
  fecha: r.fecha,
  autor: r.actualizadoPor,
});

const datosDe = (r: Relevamiento): DatosDeRelevamiento => ({
  existencia: r.existencia,
  estadoFisico: r.estadoFisico,
  estadoJuridico: r.estadoJuridico,
  contratosYGravamenes: r.contratosYGravamenes,
  fecha: r.fecha,
  responsable: r.responsable,
});

const leerPorId = async (db: Db | Trx, id: string) => {
  const fila = await consultaDeRelevamientos(db).where("r.id", "=", id).executeTakeFirst();
  return fila ? relevamientoDe(fila) : null;
};

/** Los relevamientos de unos bienes de una empresa (para el informe conjunto, T1-76). */
export async function relevamientosDeBienes(
  db: Db | Trx,
  empresa: string,
  bienIds: readonly string[],
): Promise<Relevamiento[]> {
  if (bienIds.length === 0) return [];
  const filas = await consultaDeRelevamientos(db)
    .where("r.empresa_id", "=", empresa)
    .where("r.bien_id", "in", [...bienIds])
    .execute();
  return filas.map(relevamientoDe);
}

/**
 * Alta del relevamiento de un bien transferido (REQ-BIE-003): existencia, estado físico y jurídico, contratos y
 * gravámenes, fecha y responsable. Uno solo por bien: el segundo es un 409 (se edita el que hay).
 */
export async function registrarRelevamiento(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  entrada: NuevoRelevamiento,
): Promise<Relevamiento> {
  const ahora = ahoraDe(deps);
  const { bienId, ...pedido } = entrada;
  return enTransaccion(deps.db, async (trx) => {
    const bien = await bienAutorizado(trx, usuario, "escribir", bienId, { bloquear: true });
    const empresa = exigirEmpresaDelUsuario(usuario, bien);
    exigirBienTransferido(bien.clase, bien.id);
    const datos = validarRelevamiento(pedido, fechaArgentina(ahora));
    const id = nuevoId("rlv");
    const insertado = await trx
      .insertInto("bienes.relevamientos")
      .values({
        id,
        bien_id: bien.id,
        empresa_id: empresa,
        existencia: datos.existencia,
        estado_fisico: datos.estadoFisico,
        estado_juridico: datos.estadoJuridico,
        contratos_y_gravamenes: JSON.stringify(datos.contratosYGravamenes),
        fecha: datos.fecha,
        responsable: datos.responsable,
        registrado_por: actorDe(usuario),
        registrado_en: ahora,
        actualizado_por: actorDe(usuario),
        actualizado_en: ahora,
      })
      .onConflict((oc) => oc.column("bien_id").doNothing())
      .returning("id")
      .executeTakeFirst();
    if (!insertado) throw registroCambiado(`el relevamiento del bien ${bien.id}`);
    const relevamiento = (await leerPorId(trx, id)) as Relevamiento;
    await auditarSinTextos(trx, {
      de: "relevamiento",
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      empresaId: empresa,
      despues: relevamiento,
    });
    await publicar(trx, { ...EVENTOS_DE_BIENES.relevamientoRegistrado, datos: publicado(relevamiento) });
    return relevamiento;
  });
}

const CAMPOS = [
  "existencia",
  "estadoFisico",
  "estadoJuridico",
  "contratosYGravamenes",
  "fecha",
  "responsable",
] as const;

/** Edición del relevamiento con control de versión (409 si otra persona lo cambió). */
export async function editarRelevamiento(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeRelevamiento,
): Promise<Relevamiento> {
  const ahora = ahoraDe(deps);
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDeRelevamientos(trx).where("r.id", "=", id).forUpdate().executeTakeFirst();
    if (!fila) throw noEncontrado(TIPO, id);
    const anterior = relevamientoDe(fila);
    const bien = await bienAutorizado(trx, usuario, "escribir", anterior.bienId, { registro: { tipo: TIPO, id } });
    if (bien.empresaId !== anterior.empresaId) throw noEncontrado(TIPO, id);
    if (cambios.version !== anterior.version) throw registroCambiado("el relevamiento");

    const { version: _, ...pedidos } = cambios;
    const definidos = Object.fromEntries(Object.entries(pedidos).filter(([, valor]) => valor !== undefined));
    const despues = validarRelevamiento({ ...datosDe(anterior), ...definidos }, fechaArgentina(ahora));
    const cambiados = CAMPOS.filter(
      (campo) => JSON.stringify(despues[campo]) !== JSON.stringify(datosDe(anterior)[campo]),
    );
    if (cambiados.length === 0) return anterior;

    await trx
      .updateTable("bienes.relevamientos")
      .set({
        existencia: despues.existencia,
        estado_fisico: despues.estadoFisico,
        estado_juridico: despues.estadoJuridico,
        contratos_y_gravamenes: JSON.stringify(despues.contratosYGravamenes),
        fecha: despues.fecha,
        responsable: despues.responsable,
        version: anterior.version + 1,
        actualizado_por: actorDe(usuario),
        actualizado_en: ahora,
      })
      .where("id", "=", id)
      .execute();
    const relevamiento = (await leerPorId(trx, id)) as Relevamiento;
    await auditarSinTextos(trx, {
      de: "relevamiento",
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      empresaId: anterior.empresaId,
      antes: anterior,
      despues: relevamiento,
    });
    await publicar(trx, {
      ...EVENTOS_DE_BIENES.relevamientoModificado,
      datos: { ...publicado(relevamiento), cambios: [...cambiados] },
    });
    return relevamiento;
  });
}

/** Un relevamiento por id; 404 si no existe o su bien es de otro alcance. */
export async function leerRelevamiento(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
): Promise<Relevamiento> {
  const relevamiento = await leerPorId(deps.db, id);
  if (!relevamiento) throw noEncontrado(TIPO, id);
  const bien = await bienAutorizado(deps.db, usuario, "leer", relevamiento.bienId, { registro: { tipo: TIPO, id } });
  if (bien.empresaId !== relevamiento.empresaId) throw noEncontrado(TIPO, id);
  return relevamiento;
}

/**
 * Los bienes transferidos vigentes que el usuario puede ver, con su relevamiento o «no relevado» si no lo tienen
 * (REQ-BIE-003): el borrador del informe conjunto. Filtra el alcance en SQL sobre la versión vigente del bien; paginado
 * por id del bien.
 */
export async function listarRelevamientos(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  filtro: FiltroDeRelevamientos = {},
): Promise<{ bienes: BienDelInforme[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = deps.db
    .selectFrom("bienes.versiones_bien as v")
    .leftJoin("bienes.relevamientos as r", (j) =>
      j.onRef("r.bien_id", "=", "v.bien_id").onRef("r.empresa_id", "=", "v.empresa_id"),
    )
    .select(["v.bien_id", "v.linea", "v.ramal", "v.tipo", "v.descripcion", "r.id as relevamiento_id"])
    .select(
      sql<boolean>`exists (select 1 from bienes.observaciones o where o.bien_id = v.bien_id and o.empresa_id = v.empresa_id)`.as(
        "en_discrepancia",
      ),
    )
    .where(sql<boolean>`v.vigente_hasta is null`)
    .where("v.clase", "=", "transferido")
    .where(alcanceDeLectura(usuario).enAlias("v"))
    .orderBy("v.bien_id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("v.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("v.ramal", "=", filtro.ramal);
  if (filtro.existencia) {
    consulta = consulta.where(sql<boolean>`coalesce(r.existencia, 'no_relevada') = ${filtro.existencia}`);
  }
  if (filtro.despuesDe) consulta = consulta.where("v.bien_id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  const ids = pagina.flatMap((f) => (f.relevamiento_id ? [f.relevamiento_id] : []));
  const relevamientos = new Map(
    ids.length === 0
      ? []
      : (await consultaDeRelevamientos(deps.db).where("r.id", "in", ids).execute()).map((f) => [
          f.id,
          relevamientoDe(f),
        ]),
  );
  const bienes = pagina.map((f): BienDelInforme => {
    const relevamiento = f.relevamiento_id ? (relevamientos.get(f.relevamiento_id) ?? null) : null;
    return {
      bienId: f.bien_id,
      linea: f.linea,
      ramal: f.ramal,
      tipo: f.tipo,
      descripcion: f.descripcion,
      existencia: relevamiento?.existencia ?? "no_relevada",
      relevamiento,
      enDiscrepancia: f.en_discrepancia,
    };
  });
  return { bienes, siguiente: filas.length > limite ? (pagina.at(-1)?.bien_id ?? null) : null };
}
