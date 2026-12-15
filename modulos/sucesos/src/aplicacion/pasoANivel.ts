// Paso a nivel y cruce irregular después del accidente (T1-25; REQ-SUC-032; SO-PE-001 V.3.3.2 a V.3.3.4).
//
// - Un accidente en un paso a nivel o un cruce irregular emite la orden de relevamiento (Infraestructura) y, en un
//   cruce irregular, la de cierre (Vía y Obras): el evento `sucesos.orden-de-paso-a-nivel-emitida` que abre la orden en
//   mantenimiento. Se emite una sola vez por suceso y orden, cuando el alta, la edición del suceso o el expediente dejan
//   ver que corresponde. Una reclasificación posterior no la retira: la orden ya salió.
// - El cierre del cruce irregular se registra una vez, con la constancia de escribano completa en el expediente, y
//   publica `sucesos.cruce-irregular-cerrado` (lo escucha red ferroviaria, T1-41). Si trae `cruceId`, antes se valida
//   contra la red con `ConsultasDeRed.pasoANivel` a la fecha del cierre (T1-118, ADR 0009 §2).
//
// Que el expediente no se presente sin el relevamiento lo exige `requisitosDelExpediente` (`dominio/expediente.ts`).
import { auditar } from "@crm/auditoria";
import { enTransaccion } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio, nuevoId } from "@crm/nucleo";
import { fechaCivilAR } from "@crm/plazos";
import type { ConsultasDeRed } from "@crm/red-ferroviaria/contratos";
import { EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { faltantesDelExpediente, type SucesoParaExpediente } from "../dominio/expediente.ts";
import {
  ORDENES_DE_PASO,
  type Orden,
  type OrdenDePaso,
  ordenesDePaso,
  validarCierreDelCruce,
  validarCruceDelCierre,
} from "../dominio/pasoANivel.ts";
import {
  actorDe,
  ahoraDe,
  conservarDe,
  type Db,
  type DependenciasDelPlan,
  iso,
  sinDuplicado,
  type Trx,
} from "./comun.ts";
import { consultaDelSuceso, recursoDe, type SucesoDelExpediente, sucesoAutorizado } from "./delSuceso.ts";

export type OrdenEmitida = Omit<OrdenDePaso, "orden"> & { id: string; orden: Orden; emitidaEn: string };

export type CierreDelCruce = {
  id: string;
  sucesoId: string;
  cruceId: string | null;
  cerradoEn: string;
  /** La constancia de escribano del expediente (SO-PE-001 V.3.3.4). */
  documentoId: string;
  registradoPor: string;
  registradoEn: string;
};

export type SituacionDelPaso = {
  sucesoId: string;
  pasoANivel: "regular" | "cruce_irregular" | null;
  ordenes: OrdenEmitida[];
  cierre: CierreDelCruce | null;
};

export type NuevoCierreDelCruce = {
  /** ISO 8601: cuándo cerró Vía y Obras el cruce. */
  cerradoEn: string;
  /** Id del cruce en red ferroviaria, si estaba relevado. */
  cruceId?: string | null;
};

const recursoDeLaOrden = (id: string) => `sucesos.orden-de-paso/${id}`;
const recursoDelCierre = (id: string) => `sucesos.cierre-de-cruce/${id}`;

async function pasoDelExpediente(db: Db | Trx, sucesoId: string) {
  const fila = await db
    .selectFrom("sucesos.expedientes_del_suceso")
    .select(["paso_a_nivel", "con_operador", "con_danos"])
    .where("suceso_id", "=", sucesoId)
    .executeTakeFirst();
  return fila ?? null;
}

const paraExpediente = (
  s: SucesoDelExpediente,
  e: { paso_a_nivel: "regular" | "cruce_irregular" | null; con_operador: boolean; con_danos: boolean } | null,
): SucesoParaExpediente => ({
  clase: s.clase,
  categoria: s.categoria,
  subtipo: s.subtipo,
  conTerceros: s.con_terceros,
  conOperador: e?.con_operador ?? false,
  conDanos: e?.con_danos ?? false,
  pasoANivel: e?.paso_a_nivel ?? null,
});

/**
 * Emite, dentro de la transacción del caso de uso que cambió el suceso o su expediente, las órdenes que corresponden y
 * todavía no salieron (SO-PE-001 V.3.3.2 a V.3.3.4). Cada una se audita y publica una sola vez.
 */
export async function emitirOrdenesDePaso(
  deps: DependenciasDelPlan,
  trx: Trx,
  usuario: Usuario,
  sucesoId: string,
): Promise<void> {
  const suceso = await consultaDelSuceso(trx)
    .select("s.hora_suceso")
    .where("s.id", "=", sucesoId)
    .executeTakeFirstOrThrow();
  const expediente = await pasoDelExpediente(trx, sucesoId);
  const datos = paraExpediente(suceso, expediente);
  for (const orden of ordenesDePaso(datos)) {
    const id = nuevoId("ord");
    const emitida = await trx
      .insertInto("sucesos.ordenes_de_paso_del_suceso")
      .values({
        id,
        suceso_id: sucesoId,
        orden: orden.orden,
        conservar_hasta: conservarDe(deps),
        registrado_por: actorDe(usuario),
      })
      .onConflict((oc) => oc.columns(["suceso_id", "orden"]).doNothing())
      .returning("id")
      .executeTakeFirst();
    if (!emitida) continue;
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "emitir",
      recurso: recursoDeLaOrden(id),
      despues: { id, sucesoId, orden: orden.orden, area: orden.area, pasoANivel: datos.pasoANivel },
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.ordenDePasoANivelEmitida,
      datos: {
        ...recursoDe(suceso),
        ordenId: id,
        orden: orden.orden,
        area: orden.area,
        pasoANivel: datos.pasoANivel,
        horaSuceso: iso(suceso.hora_suceso),
        norma: orden.norma,
      },
    });
  }
}

const cierreDe = (f: {
  id: string;
  suceso_id: string;
  cruce_id: string | null;
  cerrado_en: Date;
  documento_id: string;
  registrado_por: string;
  registrado_en: Date;
}): CierreDelCruce => ({
  id: f.id,
  sucesoId: f.suceso_id,
  cruceId: f.cruce_id,
  cerradoEn: iso(f.cerrado_en),
  documentoId: f.documento_id,
  registradoPor: f.registrado_por,
  registradoEn: iso(f.registrado_en),
});

const consultaDelCierre = (db: Db | Trx) =>
  db
    .selectFrom("sucesos.cierres_de_cruce_del_suceso")
    .select(["id", "suceso_id", "cruce_id", "cerrado_en", "documento_id", "registrado_por", "registrado_en"]);

/** Las órdenes emitidas y el cierre del cruce, si lo hubo. */
export async function leerPasoANivel(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
): Promise<SituacionDelPaso> {
  await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  const expediente = await pasoDelExpediente(deps.db, sucesoId);
  const ordenes = await deps.db
    .selectFrom("sucesos.ordenes_de_paso_del_suceso")
    .select(["id", "orden", "emitida_en"])
    .where("suceso_id", "=", sucesoId)
    .orderBy("emitida_en")
    .orderBy("orden", "desc")
    .execute();
  const cierre = await consultaDelCierre(deps.db).where("suceso_id", "=", sucesoId).executeTakeFirst();
  return {
    sucesoId,
    pasoANivel: expediente?.paso_a_nivel ?? null,
    ordenes: ordenes.map((o) => ({ ...ORDENES_DE_PASO[o.orden], id: o.id, emitidaEn: iso(o.emitida_en) })),
    cierre: cierre ? cierreDe(cierre) : null,
  };
}

/**
 * T1-118: el cruce del cierre, validado contra red ferroviaria a la fecha del cierre (en Argentina) y dentro de la
 * transacción del cierre (ADR 0009 §2). Sin la consulta en el puerto no se publica un cruce sin validar: 503.
 */
async function validarCruceEnLaRed(
  consultasDeRed: ConsultasDeRed,
  trx: Trx,
  suceso: SucesoDelExpediente,
  cruceId: string,
  cerradoEn: Date,
): Promise<void> {
  const consultar = consultasDeRed.pasoANivel?.bind(consultasDeRed);
  if (!consultar) {
    throw new ErrorDeDominio({
      codigo: "red-no-disponible",
      titulo: "No se puede validar el cruce contra la red ferroviaria",
      estado: 503,
      detalle: "La consulta de pasos a nivel por id no está disponible: el cierre con cruce no se registra",
    });
  }
  const paso = await consultar(trx, { id: cruceId, fecha: fechaCivilAR(cerradoEn) });
  validarCruceDelCierre({ linea: suceso.linea, ramal: suceso.ramal, km: Number(suceso.km) }, cruceId, paso);
}

/**
 * Registra el cierre del cruce irregular por Vía y Obras (SO-PE-001 V.3.3.4): solo después de un accidente en un cruce
 * irregular, con la constancia de escribano completa en el expediente, y una sola vez. Si trae `cruceId`, tiene que
 * ser un PaN vigente de la línea, el ramal y el km del suceso (T1-118; 422 si no). Publica
 * `sucesos.cruce-irregular-cerrado` con la constancia como referencia del acta.
 */
export async function cerrarCruceIrregular(
  deps: DependenciasDelPlan & { consultasDeRed: ConsultasDeRed },
  usuario: Usuario,
  sucesoId: string,
  entrada: NuevoCierreDelCruce,
): Promise<CierreDelCruce> {
  return enTransaccion(deps.db, async (trx) => {
    // Primero el suceso y después el expediente, como todo el expediente (`BloqueoDelSuceso`): el cierre depende de la
    // clasificación y una edición simultánea del suceso lo espera en lugar de trabarse con él (40P01).
    const suceso = await sucesoAutorizado(trx, usuario, "escribir", sucesoId, undefined, "actualizar");
    const { hora_suceso } = await trx
      .selectFrom("sucesos.sucesos")
      .select("hora_suceso")
      .where("id", "=", sucesoId)
      .executeTakeFirstOrThrow();
    // El expediente bloqueado: un cambio concurrente de su paso a nivel espera al cierre.
    const expediente = await trx
      .selectFrom("sucesos.expedientes_del_suceso")
      .select(["paso_a_nivel", "con_operador", "con_danos"])
      .where("suceso_id", "=", sucesoId)
      .forUpdate()
      .executeTakeFirst();
    if (!expediente) {
      throw new ErrorDeDominio({
        codigo: "expediente-sin-abrir",
        titulo: "El suceso todavía no tiene expediente",
        estado: 409,
        detalle: "Abrí el expediente con el cruce irregular y cargá la constancia de escribano antes de cerrarlo",
      });
    }
    const datos = paraExpediente(suceso, expediente);
    const cerradoEn = new Date(entrada.cerradoEn);
    validarCierreDelCruce(datos, { cerradoEn, horaSuceso: new Date(hora_suceso), ahora: ahoraDe(deps) });

    // SO-PE-001 V.3.3.4: la constancia de escribano completa, en su versión vigente.
    const constancias = await trx
      .selectFrom("sucesos.documentos_del_suceso as d")
      .innerJoin("sucesos.versiones_de_documento as v", "v.documento_id", "d.id")
      .select(["d.id", "d.registrado_en", "v.contenido"])
      .distinctOn("d.id")
      .where("d.suceso_id", "=", sucesoId)
      .where("d.tipo", "=", "constancia_escribano")
      .orderBy("d.id")
      .orderBy("v.numero", "desc")
      .execute();
    constancias.sort((x, y) => x.registrado_en.getTime() - y.registrado_en.getTime() || (x.id < y.id ? -1 : 1));
    const documentos = constancias.map((c) => ({
      id: c.id,
      tipo: "constancia_escribano" as const,
      firmas: [],
      contenido: c.contenido as Record<string, string>,
    }));
    const faltaLaConstancia = (docs: typeof documentos) =>
      faltantesDelExpediente(datos, docs, "cierre").find((f) => f.tipo === "constancia_escribano");
    const faltante = faltaLaConstancia(documentos);
    if (faltante) {
      throw new ErrorDeDominio({
        codigo: "constancia-faltante",
        titulo: "El cierre del cruce irregular exige la constancia de escribano",
        errores: [{ campo: "constancia_escribano", mensaje: faltante.detalle }],
      });
    }
    // Entre varias completas, la última cargada (los ids no ordenan por fecha: se elige por el orden de carga).
    const constancia = documentos.filter((d) => !faltaLaConstancia([d])).at(-1) as (typeof documentos)[number];

    // T1-118: red ferroviaria da de baja el PaN que publica el cierre; antes se valida que sea el del suceso.
    const cruceId = entrada.cruceId?.trim() || null;
    if (cruceId) await validarCruceEnLaRed(deps.consultasDeRed, trx, suceso, cruceId, cerradoEn);

    const id = nuevoId("cie");
    await sinDuplicado(
      trx
        .insertInto("sucesos.cierres_de_cruce_del_suceso")
        .values({
          id,
          suceso_id: sucesoId,
          cruce_id: cruceId,
          cerrado_en: cerradoEn,
          documento_id: constancia.id,
          conservar_hasta: conservarDe(deps),
          registrado_por: actorDe(usuario),
        })
        .execute(),
      "El cruce irregular de este suceso ya se cerró",
    );
    const cierre = cierreDe(await consultaDelCierre(trx).where("id", "=", id).executeTakeFirstOrThrow());
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoDelCierre(id),
      despues: cierre,
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.cruceIrregularCerrado,
      datos: {
        ...recursoDe(suceso),
        cruceId: cierre.cruceId,
        cerradoEn: cierre.cerradoEn,
        actaDeCierre: cierre.documentoId,
      },
    });
    return cierre;
  });
}
