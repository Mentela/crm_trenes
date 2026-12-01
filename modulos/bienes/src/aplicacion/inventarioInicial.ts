// Inventario inicial firmado en el Acta de TdP (REQ-BIE-006; contrato 5.4.2 y 1.1.1.158) y línea de base de los dos
// primeros años (REQ-BIE-007; contrato 9.6.7, técnico 26.2.6).
//
// Congelar toma, en una transacción, cada bien transferido vigente de la empresa en la línea con su versión del maestro
// y su estado, su relevamiento, sus observaciones («en discrepancia», contrato 6.1.5) y sus ocupaciones (sin la
// identidad de los ocupantes), y lo guarda con la huella SHA-256 de su JSON canónico y las constancias de firma de las
// tres partes, cada una sobre esa huella. Sale del informe conjunto cerrado de la línea (REQ-BIE-003): sin él no hay
// inventario inicial. No cambia ni se borra (la base lo rechaza): los cambios posteriores son versiones nuevas del
// inventario vivo. La verificación recalcula la huella y detecta una alteración.
//
// Autorización por recurso (contrato 7.2.10.2): el inventario es de una empresa y una línea, sin ramal (quien está
// restringido a algunos ramales no lo congela ni lo lee entero); el alta toma la empresa del usuario; leer o verificar
// por id carga el inventario y llama `exigir`; el listado filtra el alcance en SQL. La línea de base de un bien se
// autoriza por el bien.
import { auditar } from "@crm/auditoria";
import { condicionDeAlcance, enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Recurso, type Usuario } from "@crm/identidad";
import { conflicto, ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import type { RawBuilder } from "kysely";
import { type DatosInventarioInicialCongelado, EVENTOS_DE_BIENES } from "../contratos.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import { type EstadoDeBien, fechaArgentina, fechaValida } from "../dominio/bienes.ts";
import { huellaDeContenido } from "../dominio/huella.ts";
import {
  compararConElInicio,
  dentroDeLaLineaDeBase,
  type EntradaDelActa,
  type EstadoInicial,
  type FirmaDelActa,
  finDeLaLineaDeBase,
  validarActa,
} from "../dominio/lineaDeBase.ts";
import { actorDe, ahoraDe, type DependenciasDeBienes, recursoDe } from "./bienes.ts";
import { type Db, instante, limiteDeListado, type Trx } from "./comun.ts";
import { armarContenido, type BienDelInformeCerrado } from "./informesConjuntos.ts";
import { candadoDelInforme } from "./observaciones.ts";

/** Un bien tal como quedó en el inventario inicial: lo del informe conjunto más su versión del maestro y su estado. */
export type BienDelInventarioInicial = BienDelInformeCerrado & {
  /** La versión del maestro que se congeló. */
  version: number;
  km: number | null;
  /** REQ-BIE-007: el estado inicial, la línea de base de los 2 años; `null` si no se cargó. */
  estado: EstadoDeBien | null;
};

/** Lo que se congela y firma: su huella es la del JSON canónico de este objeto. */
export type ContenidoDelInventarioInicial = {
  empresaId: string;
  linea: string;
  informeConjuntoId: string;
  fechaDelActa: string;
  referenciaDelActa: string;
  bienes: BienDelInventarioInicial[];
};

/** La constancia de firma de una parte, con la huella del contenido que firmó. */
export type FirmaConstatada = FirmaDelActa & { huellaFirmada: string };

export type ResumenDelInventarioInicial = {
  id: string;
  empresaId: string;
  linea: string;
  informeConjuntoId: string;
  fechaDelActa: string;
  referenciaDelActa: string;
  /** AAAA-MM-DD, exclusive: hasta ahí rige la línea de base del contrato 9.6.7. */
  finDeLaLineaDeBase: string;
  huella: string;
  firmas: FirmaConstatada[];
  bienes: number;
  enDiscrepancia: number;
  congeladoPor: string;
  congeladoEn: string;
};

export type InventarioInicial = ResumenDelInventarioInicial & { contenido: ContenidoDelInventarioInicial };

export type PedidoDeCongelamiento = EntradaDelActa & { linea: string };

export type FiltroDeInventariosIniciales = { linea?: string; despuesDe?: string; limite?: number };

export type VerificacionDelInventarioInicial = {
  inventarioId: string;
  /** La huella guardada al congelar. */
  huella: string;
  /** La huella del contenido tal como está hoy en la base. */
  huellaRecalculada: string;
  /** El contenido coincide con su huella y cada firma con la huella que firmó. */
  integro: boolean;
  firmas: { parte: string; huellaFirmada: string; coincide: boolean }[];
};

const TIPO = "InventarioInicial";
const recurso = (id: string) => `bienes.inventario-inicial/${id}`;
const recursoDelInventario = (inventario: { id?: string; empresaId: string; linea: string }): Recurso => ({
  tipo: TIPO,
  ...(inventario.id ? { id: inventario.id } : {}),
  empresa: inventario.empresaId,
  linea: inventario.linea,
});

const informeAbierto = (linea: string) =>
  new ErrorDeDominio({
    codigo: "informe-conjunto-abierto",
    titulo: "El informe conjunto de la línea no está cerrado",
    estado: 422,
    detalle:
      `El inventario inicial de la línea ${linea} sale del informe conjunto cerrado (contrato 6.1): ` +
      "cerralo antes de congelar el inventario del Acta de TdP",
  });

function consultaDeInventarios(db: Db | Trx) {
  return db
    .selectFrom("bienes.inventarios_iniciales as i")
    .select([
      "i.id",
      "i.empresa_id",
      "i.linea",
      "i.informe_conjunto_id",
      sql<string>`i.fecha_del_acta::text`.as("fecha_del_acta"),
      "i.referencia_del_acta",
      "i.huella",
      "i.firmas",
      "i.bienes",
      "i.en_discrepancia",
      "i.congelado_por",
      "i.congelado_en",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeInventarios>["executeTakeFirstOrThrow"]>>;

const resumenDe = (f: Fila): ResumenDelInventarioInicial => ({
  id: f.id,
  empresaId: f.empresa_id,
  linea: f.linea,
  informeConjuntoId: f.informe_conjunto_id,
  fechaDelActa: f.fecha_del_acta,
  referenciaDelActa: f.referencia_del_acta,
  finDeLaLineaDeBase: finDeLaLineaDeBase(f.fecha_del_acta),
  huella: f.huella,
  firmas: f.firmas as FirmaConstatada[],
  bienes: f.bienes,
  enDiscrepancia: f.en_discrepancia,
  congeladoPor: f.congelado_por,
  congeladoEn: instante(f.congelado_en),
});

async function leerPorId(db: Db | Trx, id: string): Promise<InventarioInicial | null> {
  const fila = await consultaDeInventarios(db).select("i.contenido").where("i.id", "=", id).executeTakeFirst();
  if (!fila) return null;
  return { ...resumenDe(fila), contenido: fila.contenido as ContenidoDelInventarioInicial };
}

/** Carga el inventario y exige la acción sobre su empresa y línea; si no existe o es de otro alcance, 404. */
async function inventarioAutorizado(db: Db | Trx, usuario: Usuario, id: string): Promise<InventarioInicial> {
  const inventario = await leerPorId(db, id);
  if (!inventario) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", recursoDelInventario(inventario));
  return inventario;
}

/** Cada bien del informe conjunto con su versión vigente del maestro: el número, el km y el estado. */
async function conSuVersion(
  trx: Trx,
  empresa: string,
  bienes: BienDelInformeCerrado[],
): Promise<BienDelInventarioInicial[]> {
  if (bienes.length === 0) return [];
  const versiones = await trx
    .selectFrom("bienes.versiones_bien")
    .select(["bien_id", "numero", sql<string | null>`km::text`.as("km"), "estado"])
    .where(sql<boolean>`vigente_hasta is null`)
    .where("empresa_id", "=", empresa)
    .where(
      "bien_id",
      "in",
      bienes.map((b) => b.bienId),
    )
    .execute();
  const porBien = new Map(versiones.map((v) => [v.bien_id, v]));
  return bienes.map((b) => {
    const version = porBien.get(b.bienId);
    if (!version) throw new Error(`El bien ${b.bienId} no tiene versión vigente`);
    return {
      ...b,
      version: version.numero,
      km: version.km === null ? null : Number(version.km),
      estado: (version.estado as EstadoDeBien | null) ?? null,
    };
  });
}

/**
 * Congela el inventario inicial de la línea de la empresa del usuario con el Acta de TdP y las constancias de firma de
 * las tres partes (REQ-BIE-006). Exige escribir en la línea entera (404 fuera del alcance), el informe conjunto de la
 * línea cerrado (422) y un acta completa (422 `acta-invalida`). Uno solo por empresa y línea (409). Todo en una
 * transacción: el inventario, su auditoría y el evento.
 */
export async function congelarInventarioInicial(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  pedido: PedidoDeCongelamiento,
): Promise<InventarioInicial> {
  const ahora = ahoraDe(deps);
  const empresa = usuario.empresa;
  const { linea } = pedido;
  exigir(usuario, "escribir", recursoDelInventario({ empresaId: empresa, linea }));
  const acta = validarActa(pedido, fechaArgentina(ahora));
  return enTransaccion(deps.db, async (trx) => {
    // El candado del informe de la empresa y la línea: ordena dos congelamientos y el cierre del informe.
    if (!(await candadoDelInforme(trx, empresa, linea))) throw informeAbierto(linea);
    const existente = await trx
      .selectFrom("bienes.inventarios_iniciales")
      .select("id")
      .where("empresa_id", "=", empresa)
      .where("linea", "=", linea)
      .executeTakeFirst();
    if (existente) {
      throw conflicto(`El inventario inicial de la línea ${linea} ya está congelado: es uno solo (contrato 5.4.2)`);
    }
    const informe = await trx
      .selectFrom("bienes.informes_conjuntos")
      .select("id")
      .where("empresa_id", "=", empresa)
      .where("linea", "=", linea)
      .executeTakeFirstOrThrow();
    // Lo que se congela no cambia durante la transacción: las raíces de los bienes de la línea, FOR SHARE.
    await trx
      .selectFrom("bienes.bienes")
      .select("id")
      .where("empresa_id", "=", empresa)
      .where("linea", "=", linea)
      .forShare()
      .execute();
    const bienes = await conSuVersion(trx, empresa, await armarContenido(trx, empresa, linea));
    if (bienes.length === 0) {
      throw new ErrorDeDominio({
        codigo: "inventario-sin-bienes",
        titulo: "La línea no tiene bienes transferidos",
        estado: 422,
        detalle: `No hay bienes transferidos vigentes de la línea ${linea} para congelar`,
      });
    }

    const contenido: ContenidoDelInventarioInicial = {
      empresaId: empresa,
      linea,
      informeConjuntoId: informe.id,
      fechaDelActa: acta.fechaDelActa,
      referenciaDelActa: acta.referenciaDelActa,
      bienes,
    };
    const huella = huellaDeContenido(contenido);
    const firmas: FirmaConstatada[] = acta.firmas.map((f) => ({ ...f, huellaFirmada: huella }));
    const enDiscrepancia = bienes.filter((b) => b.enDiscrepancia).map((b) => b.bienId);
    const id = nuevoId("bii");
    await trx
      .insertInto("bienes.inventarios_iniciales")
      .values({
        id,
        empresa_id: empresa,
        linea,
        informe_conjunto_id: informe.id,
        fecha_del_acta: acta.fechaDelActa,
        referencia_del_acta: acta.referenciaDelActa,
        contenido: JSON.stringify(contenido),
        huella,
        firmas: JSON.stringify(firmas),
        bienes: bienes.length,
        en_discrepancia: enDiscrepancia.length,
        congelado_por: actorDe(usuario),
        congelado_en: ahora,
      })
      .execute();
    const inventario = (await leerPorId(trx, id)) as InventarioInicial;
    const { contenido: _, ...resumen } = inventario;
    await auditar<TablasDeBienes>(trx, {
      actor: actorDe(usuario),
      accion: "congelar",
      recurso: recurso(id),
      despues: { ...resumen, bienesEnDiscrepancia: enDiscrepancia },
    });
    const datos: DatosInventarioInicialCongelado = {
      inventarioId: id,
      empresaId: empresa,
      linea,
      informeConjuntoId: informe.id,
      fechaDelActa: acta.fechaDelActa,
      referenciaDelActa: acta.referenciaDelActa,
      huella,
      partes: firmas.map((f) => f.parte),
      bienes: bienes.length,
      bienesEnDiscrepancia: enDiscrepancia,
      congeladoEn: resumen.congeladoEn,
      autor: actorDe(usuario),
    };
    await publicar(trx, { ...EVENTOS_DE_BIENES.inventarioInicialCongelado, datos });
    return inventario;
  });
}

/** El inventario inicial congelado, con su contenido; 404 si no existe o es de otra empresa o línea. */
export async function leerInventarioInicial(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
): Promise<InventarioInicial> {
  return inventarioAutorizado(deps.db, usuario, id);
}

/**
 * Verifica el inventario inicial (REQ-BIE-006): recalcula la huella del contenido tal como está en la base y la compara
 * con la guardada y con la que firmó cada parte. Una alteración (aun saltando los triggers) da `integro: false`. Deja
 * el resultado en la auditoría.
 */
export async function verificarInventarioInicial(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
): Promise<VerificacionDelInventarioInicial> {
  return enTransaccion(deps.db, async (trx) => {
    const inventario = await inventarioAutorizado(trx, usuario, id);
    const huellaRecalculada = huellaDeContenido(inventario.contenido);
    const firmas = inventario.firmas.map((f) => ({
      parte: f.parte,
      huellaFirmada: f.huellaFirmada,
      coincide: f.huellaFirmada === huellaRecalculada,
    }));
    const resultado: VerificacionDelInventarioInicial = {
      inventarioId: id,
      huella: inventario.huella,
      huellaRecalculada,
      integro: inventario.huella === huellaRecalculada && firmas.every((f) => f.coincide),
      firmas,
    };
    await auditar<TablasDeBienes>(trx, {
      actor: actorDe(usuario),
      accion: "verificar",
      recurso: recurso(id),
      despues: resultado,
    });
    return resultado;
  });
}

/** Los inventarios iniciales que el usuario puede ver (alcance filtrado en SQL), sin su contenido; paginados por id. */
export async function listarInventariosIniciales(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  filtro: FiltroDeInventariosIniciales = {},
): Promise<{ inventarios: ResumenDelInventarioInicial[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  const alcance = condicionDeAlcance(filtroDeAlcance(usuario, "leer"), { empresa: "empresa_id", linea: "linea" });
  let consulta = consultaDeInventarios(deps.db)
    .where(alcance.enAlias("i"))
    .orderBy("i.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("i.linea", "=", filtro.linea);
  if (filtro.despuesDe) consulta = consulta.where("i.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    inventarios: pagina.map(resumenDe),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Línea de base de un bien (REQ-BIE-007)

/** Fin del día argentino (UTC−3, sin horario de verano) de una fecha SQL: el corte del inventario «a una fecha». */
const finDelDiaEnSql = (fecha: RawBuilder<unknown>) => sql`((${fecha} + 1)::timestamp at time zone interval '-03:00')`;

/**
 * Subconsulta (jsonb) con la línea de base de un bien: el primer inventario inicial de su empresa que lo tiene, con
 * su id, la fecha del acta y la entrada del bien tal como se congeló; `null` si ninguno lo tiene.
 */
export const lineaDeBaseEnSql = (bienId: RawBuilder<unknown>, empresa: RawBuilder<unknown>) => sql<unknown>`(
  select jsonb_build_object(
    'inventarioId', i.id,
    'fechaDelActa', i.fecha_del_acta::text,
    'entrada', (select e from jsonb_array_elements(i.contenido -> 'bienes') e where e ->> 'bienId' = ${bienId} limit 1))
  from bienes.inventarios_iniciales i
  where i.empresa_id = ${empresa}
    and i.contenido -> 'bienes' @> jsonb_build_array(jsonb_build_object('bienId', ${bienId}))
  order by i.fecha_del_acta, i.id
  limit 1)`;

/**
 * Subconsulta (jsonb) con el estado de un bien al terminar una fecha (hora argentina): el de la versión del maestro
 * que regía entonces, con su número; `null` si el bien todavía no existía.
 */
export const estadoAlEnSql = (bienId: RawBuilder<unknown>, fecha: RawBuilder<unknown>) => sql<unknown>`(
  select jsonb_build_object('estado', v.estado, 'version', v.numero)
  from bienes.versiones_bien v
  where v.bien_id = ${bienId}
    and v.vigente_desde < ${finDelDiaEnSql(fecha)}
    and (v.vigente_hasta is null or v.vigente_hasta >= ${finDelDiaEnSql(fecha)}))`;

/** La línea de base de un bien tal como la devuelven las subconsultas. */
export type LineaDeBaseLeida = {
  inventarioId: string;
  fechaDelActa: string;
  entrada: BienDelInventarioInicial | null;
} | null;

export type EstadoLeido = { estado: EstadoDeBien | null; version: number } | null;

/** El estado inicial de la entrada congelada de un bien. */
export const estadoInicialDe = (entrada: BienDelInventarioInicial): EstadoInicial => ({
  existencia: entrada.existencia,
  estado: entrada.estado ?? null,
});

export type LineaDeBaseDelBien = {
  bienId: string;
  /** AAAA-MM-DD de la consulta: el estado actual es el de esa fecha. */
  fecha: string;
  inventarioInicial: { id: string; fechaDelActa: string; finDeLaLineaDeBase: string } | null;
  /** Si la fecha cae en los 2 años desde la TdP (contrato 9.6.7). */
  dentroDeLaLineaDeBase: boolean;
  /** Cómo estaba en el inventario inicial congelado; `null` si no está en uno. */
  inicial: (EstadoInicial & { version: number }) | null;
  /** Su estado al terminar la fecha, de la versión del maestro que regía; `null` si todavía no existía. */
  actual: { estado: EstadoDeBien | null; version: number } | null;
  /** Si hay con qué comparar. */
  comparable: boolean;
  /** «Deterioro respecto del inicio»: solo un estado peor que el inicial. */
  deterioro: boolean;
};

/**
 * Dados un bien y una fecha (por omisión, hoy en la Argentina), su estado en el inventario inicial congelado y el de
 * esa fecha, con la marca «deterioro respecto del inicio» solo si está peor (REQ-BIE-007). Se autoriza por el bien
 * (404 si es de otro alcance); devuelve solo la entrada de ese bien, no el inventario entero.
 */
export async function lineaDeBaseDelBien(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  bienId: string,
  consulta: { fecha?: string } = {},
): Promise<LineaDeBaseDelBien> {
  const fecha = consulta.fecha ?? fechaArgentina(ahoraDe(deps));
  if (!fechaValida(fecha)) {
    throw new ErrorDeDominio({
      codigo: "fecha-invalida",
      titulo: "Fecha inválida",
      estado: 422,
      detalle: `${fecha} no es una fecha AAAA-MM-DD`,
      errores: [{ campo: "fecha", mensaje: "Fecha AAAA-MM-DD" }],
    });
  }
  const raiz = await deps.db
    .selectFrom("bienes.bienes")
    .select(["id", "empresa_id", "linea", "ramal"])
    .where("id", "=", bienId)
    .executeTakeFirst();
  if (!raiz) throw noEncontrado("Bien", bienId);
  exigir(usuario, "leer", recursoDe(raiz.id, raiz.empresa_id, raiz));

  const { rows } = await sql<{ linea_de_base: LineaDeBaseLeida; actual: EstadoLeido }>`
    select ${lineaDeBaseEnSql(sql`${bienId}::text`, sql`${raiz.empresa_id}::text`)} as linea_de_base,
           ${estadoAlEnSql(sql`${bienId}::text`, sql`${fecha}::date`)} as actual`.execute(deps.db);
  const { linea_de_base: base, actual } = rows[0] ?? { linea_de_base: null, actual: null };
  const entrada = base?.entrada ?? null;
  const inicial = entrada ? estadoInicialDe(entrada) : null;
  const comparacion = inicial ? compararConElInicio(inicial, actual?.estado ?? null) : null;
  return {
    bienId,
    fecha,
    inventarioInicial: base
      ? {
          id: base.inventarioId,
          fechaDelActa: base.fechaDelActa,
          finDeLaLineaDeBase: finDeLaLineaDeBase(base.fechaDelActa),
        }
      : null,
    dentroDeLaLineaDeBase: base ? dentroDeLaLineaDeBase(base.fechaDelActa, fecha) : false,
    inicial: inicial && entrada ? { ...inicial, version: entrada.version } : null,
    actual: actual ? { estado: actual.estado ?? null, version: actual.version } : null,
    comparable: comparacion?.comparable ?? false,
    deterioro: comparacion?.deterioro ?? false,
  };
}
