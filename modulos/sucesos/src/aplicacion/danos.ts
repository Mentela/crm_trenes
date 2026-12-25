// Daños de terceros: bienes afectados, costos de la planilla SO-PE-001/04 y reconstrucción (T1-31; REQ-SUC-027). Las
// reglas están en `dominio/danos.ts`; acá, en una transacción, se carga y se autoriza el suceso del que cuelga todo
// (por su id o por el del daño; contrato 7.2.10.2: lo que el usuario no ve responde 404), se escribe, se audita y, al
// firmarse la planilla, se publica el evento de costos para el ERP.
//
// - Contrato 9.3.3 a 9.3.5: el concesionario reconstruye los bienes perdidos o destruidos, incluso por hechos de
//   terceros, y cuantifica los daños para el reclamo al tercero o a la aseguradora (SO-PE-001 V.1.3.9).
// - SO-PE-001/04: los recursos y costos por área (infraestructura, transporte y UP, material rodante, personal y costos
//   indirectos), con inicio y fin de los trabajos, firmados por el jefe de UP (SO-PE-001 V.1.6 a V.1.10 y V.3.7). La
//   firma un usuario `concesionario` de la empresa del suceso que ocupa el cargo `jefe_up` en la línea y el ramal del
//   suceso (`validarQuienFirma`; ADR 0013, opción A; T1-240, como las firmas del expediente desde T1-91), y guarda el
//   cargo como lo ocupaba (`cargo_ocupado`, 0027).
// - La reconstrucción solo avanza (pendiente → en curso → cerrada) y se cierra con los bienes cargados y la planilla
//   firmada. El suceso cerrado no impide seguirla: la reconstrucción puede durar más que la investigación.
import { createHash } from "node:crypto";
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, textoDeCargo, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { fechaCivilAR } from "@crm/plazos";
import type { ConsultasDeRed } from "@crm/red-ferroviaria/contratos";
import { EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import {
  AREAS_DE_LA_PLANILLA,
  type AreaDeLaPlanilla,
  type BienAfectado,
  type CostoDeLaPlanilla,
  type EstadoDeReconstruccion,
  sumar,
  type TipoDeBien,
  totalDelCosto,
  validarAvanceDeReconstruccion,
  validarBienAfectado,
  validarCosto,
  validarDanoDeTerceros,
  validarFirmaDeLaPlanilla,
} from "../dominio/danos.ts";
import { validarQuienFirma } from "../dominio/expediente.ts";
import { auditado } from "../dominio/textosEnLaAuditoria.ts";
import {
  actorDe,
  ahoraDe,
  condicionDe,
  conservarDe,
  type Db,
  type DependenciasDelPlan,
  iso,
  limiteDeListado,
  sinDuplicado,
  type Trx,
  versionCambiada,
} from "./comun.ts";
import { type BloqueoDelSuceso, recursoDe, type SucesoDelExpediente, sucesoAutorizado } from "./delSuceso.ts";
import { canonico } from "./investigacion.ts";

const DANO = "Daño de terceros";
const recursoDelDano = (id: string) => `sucesos.dano-de-terceros/${id}`;

export type NuevoDano = { descripcion: string };

/** Lo que necesita el alta de un bien afectado: además de lo del plan, el puerto de la red para ubicarlo (ADR 0009 §2). */
export type DependenciasDeDanos = DependenciasDelPlan & { consultasDeRed: ConsultasDeRed };

/** Un bien afectado; sin ramal, el del suceso. */
export type NuevoBienAfectado = Omit<BienAfectado, "ramal"> & { ramal?: string | null };

export type FirmaDeLaPlanilla = {
  /** ISO 8601: inicio y fin de los trabajos (SO-PE-001/04). */
  inicio: string;
  fin: string;
  version: number;
};

export type AvanceDeReconstruccion = {
  estado: Exclude<EstadoDeReconstruccion, "pendiente">;
  /** ISO 8601: cuándo empezó o terminó la reconstrucción. */
  en: string;
  version: number;
};

export type BienRegistrado = {
  id: string;
  tipo: TipoDeBien;
  descripcion: string;
  ramal: string;
  km: number;
  /** REQ-RED-001: el ramal y el km no caen en un tramo concesionado a la fecha del suceso (se registra igual). */
  fueraDeLaConcesion: boolean;
  registradoEn: string;
};

export type CostoRegistrado = {
  id: string;
  area: AreaDeLaPlanilla;
  rubro: string;
  cantidad: number;
  unidad: string;
  precioUnitario: string;
  total: string;
  registradoEn: string;
};

export type DanoDeTerceros = {
  id: string;
  sucesoId: string;
  numero: string;
  linea: string;
  ramal: string;
  descripcion: string;
  bienes: BienRegistrado[];
  costos: CostoRegistrado[];
  /** Totales de la planilla /04, en pesos con dos decimales. */
  totales: { porArea: { area: AreaDeLaPlanilla; total: string }[]; total: string };
  planilla: {
    firmada: boolean;
    inicio: string | null;
    fin: string | null;
    firmadoPor: string | null;
    /** El cargo con el que se firmó, como lo ocupaba quien firmó (`jefe_up@linea/ramal`; ADR 0013). */
    cargoOcupado: string | null;
    firmadoEn: string | null;
    /** SHA-256 de lo firmado: inicio, fin y renglones. */
    huella: string | null;
  };
  reconstruccion: { estado: EstadoDeReconstruccion; iniciadaEn: string | null; cerradaEn: string | null };
  version: number;
  registradoPor: string;
  registradoEn: string;
  actualizadoEn: string;
};

export type FiltroDeDanos = {
  linea?: string;
  ramal?: string;
  reconstruccion?: EstadoDeReconstruccion;
  despuesDe?: string;
  limite?: number;
};

const consultaDeDanos = (db: Db | Trx) =>
  db
    .selectFrom("sucesos.danos_de_terceros as d")
    .innerJoin("sucesos.sucesos as s", "s.id", "d.suceso_id")
    .select([
      "d.id",
      "d.suceso_id",
      "d.descripcion",
      "d.reconstruccion",
      "d.reconstruccion_iniciada_en",
      "d.reconstruccion_cerrada_en",
      "d.planilla_inicio",
      "d.planilla_fin",
      "d.firmado_por",
      "d.cargo_ocupado",
      "d.firmado_en",
      "d.huella",
      "d.version",
      "d.registrado_por",
      "d.registrado_en",
      "d.actualizado_en",
      "s.numero",
      "s.linea",
      "s.ramal",
    ]);

type FilaDeDano = Awaited<ReturnType<ReturnType<typeof consultaDeDanos>["executeTakeFirstOrThrow"]>>;

const isoONulo = (fecha: Date | null) => (fecha ? iso(fecha) : null);

/** Los bienes y costos de cada daño, en dos consultas (sin una por fila en los listados). */
async function renglonesDe(db: Db | Trx, danos: readonly string[]) {
  const bienes = new Map<string, BienRegistrado[]>();
  const costos = new Map<string, CostoRegistrado[]>();
  if (!danos.length) return { bienes, costos };
  const filasDeBienes = await db
    .selectFrom("sucesos.bienes_afectados_del_dano")
    .select(["id", "dano_id", "tipo", "descripcion", "ramal", "km", "fuera_de_la_concesion", "registrado_en"])
    .where("dano_id", "in", danos)
    .orderBy("registrado_en")
    .orderBy("id")
    .execute();
  for (const b of filasDeBienes) {
    const lista = bienes.get(b.dano_id) ?? [];
    lista.push({
      id: b.id,
      tipo: b.tipo,
      descripcion: b.descripcion,
      ramal: b.ramal,
      km: Number(b.km),
      fueraDeLaConcesion: b.fuera_de_la_concesion,
      registradoEn: iso(b.registrado_en),
    });
    bienes.set(b.dano_id, lista);
  }
  const filasDeCostos = await db
    .selectFrom("sucesos.costos_del_dano")
    .select([
      "id",
      "dano_id",
      "area",
      "rubro",
      sql<string>`cantidad::text`.as("cantidad"),
      "unidad",
      sql<string>`precio_unitario::text`.as("precio_unitario"),
      sql<string>`total::text`.as("total"),
      "registrado_en",
    ])
    .where("dano_id", "in", danos)
    .orderBy("registrado_en")
    .orderBy("id")
    .execute();
  for (const c of filasDeCostos) {
    const lista = costos.get(c.dano_id) ?? [];
    lista.push({
      id: c.id,
      area: c.area,
      rubro: c.rubro,
      cantidad: Number(c.cantidad),
      unidad: c.unidad,
      precioUnitario: c.precio_unitario,
      total: c.total,
      registradoEn: iso(c.registrado_en),
    });
    costos.set(c.dano_id, lista);
  }
  return { bienes, costos };
}

/** Totales por área (en el orden de la planilla, solo las que tienen costos) y el total general. */
function totalesDe(costos: readonly CostoRegistrado[]): DanoDeTerceros["totales"] {
  const porArea = AREAS_DE_LA_PLANILLA.map((area) => ({
    area,
    total: sumar(costos.filter((c) => c.area === area).map((c) => c.total)),
  })).filter(({ area }) => costos.some((c) => c.area === area));
  return { porArea, total: sumar(costos.map((c) => c.total)) };
}

const danoDe = (f: FilaDeDano, bienes: BienRegistrado[], costos: CostoRegistrado[]): DanoDeTerceros => ({
  id: f.id,
  sucesoId: f.suceso_id,
  numero: f.numero,
  linea: f.linea,
  ramal: f.ramal,
  descripcion: f.descripcion,
  bienes,
  costos,
  totales: totalesDe(costos),
  planilla: {
    firmada: f.firmado_en !== null,
    inicio: isoONulo(f.planilla_inicio),
    fin: isoONulo(f.planilla_fin),
    firmadoPor: f.firmado_por,
    cargoOcupado: f.cargo_ocupado,
    firmadoEn: isoONulo(f.firmado_en),
    huella: f.huella,
  },
  reconstruccion: {
    estado: f.reconstruccion,
    iniciadaEn: isoONulo(f.reconstruccion_iniciada_en),
    cerradaEn: isoONulo(f.reconstruccion_cerrada_en),
  },
  version: f.version,
  registradoPor: f.registrado_por,
  registradoEn: iso(f.registrado_en),
  actualizadoEn: iso(f.actualizado_en),
});

async function armarDanos(db: Db | Trx, filas: readonly FilaDeDano[]) {
  const { bienes, costos } = await renglonesDe(
    db,
    filas.map((f) => f.id),
  );
  return filas.map((f) => danoDe(f, bienes.get(f.id) ?? [], costos.get(f.id) ?? []));
}

async function leerDanoDe(db: Db | Trx, danoId: string): Promise<DanoDeTerceros> {
  const fila = await consultaDeDanos(db).where("d.id", "=", danoId).executeTakeFirstOrThrow();
  const [dano] = await armarDanos(db, [fila]);
  return dano as DanoDeTerceros;
}

/** SHA-256 de lo que se firma de la planilla: inicio, fin y renglones (SO-PE-001/04). */
const huellaDeLaPlanilla = (p: { inicio: string; fin: string; costos: readonly CostoRegistrado[] }) =>
  createHash("sha256")
    .update(
      canonico({
        inicio: p.inicio,
        fin: p.fin,
        costos: p.costos.map(({ registradoEn: _, ...c }) => c),
      }),
    )
    .digest("hex");

/**
 * Un daño por su id, bloqueado para escribir, con su suceso ya autorizado; 404 con el id del daño si no lo ve.
 *
 * T1-347: primero autoriza sin bloquear y recién después toma el daño (FOR UPDATE) y vuelve a autorizar con el bloqueo
 * del suceso que pide quien llama, como `sucesoAutorizado`: quien no tiene el suceso en su alcance no bloquea un daño
 * ajeno ni espera el bloqueo de otro (la demora antes del 404 le diría que el daño existe y que alguien lo está
 * editando; contrato 7.2.10.2, ley 25.326 art. 9). El orden de bloqueo no cambia: el daño y después el suceso.
 *
 * La segunda autorización bloquea siempre el suceso (por omisión FOR KEY SHARE, `compartir`): una edición en curso que
 * le cambia el ramal termina antes y se autoriza con el ramal nuevo; sin bloqueo, quien perdió el alcance escribía igual
 * (el INSERT del costo esperaba la clave foránea y no volvía a autorizar; la firma y la reconstrucción ni esperaban).
 */
async function danoParaEscribir(trx: Trx, usuario: Usuario, danoId: string, bloqueo: BloqueoDelSuceso = "compartir") {
  const pedido = { tipo: DANO, id: danoId };
  const consulta = () =>
    trx
      .selectFrom("sucesos.danos_de_terceros")
      .select(["id", "suceso_id", "version", "firmado_en", "reconstruccion", "reconstruccion_iniciada_en"])
      .where("id", "=", danoId);
  const libre = await consulta().executeTakeFirst();
  if (!libre) throw noEncontrado(DANO, danoId);
  await sucesoAutorizado(trx, usuario, "escribir", libre.suceso_id, pedido);
  const fila = await consulta().forUpdate().executeTakeFirst();
  // Entre la lectura libre y el bloqueo el daño pudo cambiar de suceso o dejar de existir: se autoriza sobre lo bloqueado.
  if (!fila || fila.suceso_id !== libre.suceso_id) throw noEncontrado(DANO, danoId);
  const suceso = await sucesoAutorizado(trx, usuario, "escribir", fila.suceso_id, pedido, bloqueo);
  return { fila, suceso };
}

const conflicto = (titulo: string, detalle: string) =>
  new ErrorDeDominio({ codigo: "conflicto", titulo, estado: 409, detalle });

const fechaInvalida = (campo: string, mensaje: string) =>
  new ErrorDeDominio({ codigo: "validacion", titulo: "La fecha no es válida", errores: [{ campo, mensaje }] });

function instante(valor: string, campo: string): Date {
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) throw fechaInvalida(campo, "No es una fecha y hora ISO 8601");
  return fecha;
}

async function horaDelSuceso(db: Db | Trx, sucesoId: string) {
  const { hora_suceso } = await db
    .selectFrom("sucesos.sucesos")
    .select("hora_suceso")
    .where("id", "=", sucesoId)
    .executeTakeFirstOrThrow();
  return new Date(hora_suceso);
}

/**
 * Ubicación del bien en la concesión a la fecha del suceso, dentro de la transacción (ADR 0009 §2; REQ-RED-001), con
 * el criterio de `ubicar` del suceso: fuera de la concesión no se rechaza, el daño ocurrió igual y el bien queda marcado.
 * `tramo` no distingue un ramal inexistente de un km fuera de la concesión: los dos quedan marcados. Un ramal concesionado
 * de otra línea sí se rechaza (422): es un error de carga, no un hecho fuera de la concesión.
 */
async function ubicarBien(
  deps: DependenciasDeDanos,
  trx: Trx,
  bien: Pick<BienAfectado, "ramal" | "km">,
  suceso: { id: string; linea: string },
) {
  const ubicacion = await deps.consultasDeRed.tramo(trx, {
    ramal: bien.ramal,
    km: bien.km,
    fecha: fechaCivilAR(await horaDelSuceso(trx, suceso.id)),
  });
  if (ubicacion.dentro && ubicacion.tramo.linea !== suceso.linea) {
    throw new ErrorDeDominio({
      codigo: "ramal-de-otra-linea",
      titulo: "El ramal es de otra línea",
      detalle: `El ramal ${bien.ramal} es de la línea ${ubicacion.tramo.linea}, no de la del suceso (${suceso.linea})`,
      errores: [{ campo: "ramal", mensaje: "Va un ramal de la línea del suceso" }],
    });
  }
  return {
    km: ubicacion.km,
    fuera_de_la_concesion: !ubicacion.dentro,
    tramo_id: ubicacion.dentro ? ubicacion.tramo.tramoId : null,
  };
}

/**
 * Un bien afectado cualquiera del suceso, si tiene alguno. Va por el daño: `suceso_id` del bien no tiene índice y la
 * tabla se conserva 10 años; así usa `un_dano_por_suceso` y después `bienes_afectados_por_dano` (0013), sin recorrer
 * todos los bienes mientras la edición tiene el suceso bloqueado.
 */
export const primerBienDelSuceso = (db: Db | Trx, sucesoId: string) =>
  db
    .selectFrom("sucesos.danos_de_terceros as d")
    .innerJoin("sucesos.bienes_afectados_del_dano as b", "b.dano_id", "d.id")
    .select("b.id")
    .where("d.suceso_id", "=", sucesoId)
    .limit(1);

/**
 * REQ-SUC-027 (T1-328; ADR 0009 §2): cada bien afectado quedó ubicado a la fecha civil del suceso y contra su línea
 * (`ubicarBien`), y es inalterable (técnico 8.3; 0013 `valor_inalterable`). Si el suceso ya tiene bienes, cambiarle la
 * línea o la fecha civil los dejaría con una ubicación vieja, así que la edición se rechaza (409) en vez de reubicarlos.
 * El ramal y el km del suceso sí cambian: el bien tiene los suyos. Se llama con el suceso ya bloqueado.
 */
export async function exigirSinBienesAfectados(trx: Trx, sucesoId: string): Promise<void> {
  const bien = await primerBienDelSuceso(trx, sucesoId).executeTakeFirst();
  if (bien) {
    throw new ErrorDeDominio({
      codigo: "suceso-con-bienes-afectados",
      titulo: "El suceso tiene bienes afectados cargados",
      estado: 409,
      detalle:
        "Los bienes afectados del daño de terceros quedaron ubicados a la fecha y en la línea del suceso, y no se " +
        "modifican: la línea y la fecha del suceso se corrigen antes de cargar los bienes",
    });
  }
}

/** Suma una versión al daño (cada renglón nuevo, la firma y cada avance de la reconstrucción). */
const tocarDano = (trx: Trx, danoId: string) =>
  trx
    .updateTable("sucesos.danos_de_terceros")
    .set({ version: sql<number>`version + 1`, actualizado_en: sql<Date>`now()` })
    .where("id", "=", danoId)
    .execute();

/** REQ-SUC-027 (contrato 9.3.3): registra el daño por terceros del suceso (uno por suceso; 422 si no hay terceros). */
export async function registrarDano(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
  datos: NuevoDano,
): Promise<DanoDeTerceros> {
  return enTransaccion(deps.db, async (trx) => {
    const suceso = await sucesoAutorizado(trx, usuario, "escribir", sucesoId);
    validarDanoDeTerceros({ conTerceros: suceso.con_terceros, descripcion: datos.descripcion });
    const id = nuevoId("dan");
    await sinDuplicado(
      trx
        .insertInto("sucesos.danos_de_terceros")
        .values({
          id,
          suceso_id: sucesoId,
          descripcion: datos.descripcion.trim(),
          conservar_hasta: conservarDe(deps),
          registrado_por: actorDe(usuario),
        })
        .execute(),
      "El suceso ya tiene su daño de terceros: sumale los bienes y los costos",
    );
    const dano = await leerDanoDe(trx, id);
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoDelDano(id),
      despues: auditado("dano", dano),
    });
    return dano;
  });
}

/**
 * REQ-SUC-027: suma un bien afectado, ubicado por ramal y km (sin ramal, el del suceso; uno distinto también tiene que
 * estar en el alcance del usuario) y en la concesión a la fecha del suceso (`ubicarBien`: fuera de ella, marcado; un
 * ramal de otra línea, 422). 409 con la reconstrucción cerrada.
 */
export async function registrarBienAfectado(
  deps: DependenciasDeDanos,
  usuario: Usuario,
  danoId: string,
  datos: NuevoBienAfectado,
): Promise<DanoDeTerceros> {
  return enTransaccion(deps.db, async (trx) => {
    // T1-328: el bien se ubica con la línea y la fecha del suceso, que la edición no cambia con bienes cargados
    // (`exigirSinBienesAfectados`). Con el suceso compartido, una edición en curso termina antes de leerlas y una que
    // llega después ve el bien: ninguna lo deja con una ubicación vieja.
    const { fila, suceso } = await danoParaEscribir(trx, usuario, danoId, "compartir");
    const bien: BienAfectado = {
      tipo: datos.tipo,
      descripcion: datos.descripcion,
      ramal: datos.ramal?.trim() || suceso.ramal,
      km: datos.km,
    };
    validarBienAfectado(bien);
    if (bien.ramal !== suceso.ramal) {
      exigir(usuario, "escribir", {
        tipo: "Ramal",
        id: bien.ramal,
        empresa: suceso.empresa_id,
        linea: suceso.linea,
        ramal: bien.ramal,
      });
    }
    if (fila.reconstruccion === "cerrada") {
      throw conflicto("La reconstrucción está cerrada", "Un daño con la reconstrucción cerrada no suma bienes");
    }
    const ubicacion = await ubicarBien(deps, trx, bien, suceso);
    const id = nuevoId("bie");
    await trx
      .insertInto("sucesos.bienes_afectados_del_dano")
      .values({
        id,
        suceso_id: suceso.id,
        dano_id: danoId,
        tipo: bien.tipo,
        descripcion: bien.descripcion.trim(),
        ramal: bien.ramal,
        ...ubicacion,
        conservar_hasta: conservarDe(deps),
        registrado_por: actorDe(usuario),
      })
      .execute();
    await tocarDano(trx, danoId);
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "agregar-bien",
      recurso: recursoDelDano(danoId),
      despues: auditado("bienAfectado", {
        bienId: id,
        ...bien,
        km: ubicacion.km,
        fueraDeLaConcesion: ubicacion.fuera_de_la_concesion,
      }),
    });
    return leerDanoDe(trx, danoId);
  });
}

/** SO-PE-001/04: suma un renglón de costos por área. 409 con la planilla firmada. */
export async function registrarCostoDelDano(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  danoId: string,
  datos: CostoDeLaPlanilla,
): Promise<DanoDeTerceros> {
  return enTransaccion(deps.db, async (trx) => {
    const { fila, suceso } = await danoParaEscribir(trx, usuario, danoId);
    validarCosto(datos);
    if (fila.firmado_en) throw conflicto("La planilla está firmada", "Lo firmado no cambia (SO-PE-001/04)");
    const id = nuevoId("cos");
    const total = totalDelCosto(datos.cantidad, datos.precioUnitario);
    await trx
      .insertInto("sucesos.costos_del_dano")
      .values({
        id,
        suceso_id: suceso.id,
        dano_id: danoId,
        area: datos.area,
        rubro: datos.rubro.trim(),
        cantidad: datos.cantidad,
        unidad: datos.unidad.trim(),
        precio_unitario: datos.precioUnitario,
        total,
        conservar_hasta: conservarDe(deps),
        registrado_por: actorDe(usuario),
      })
      .execute();
    await tocarDano(trx, danoId);
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "agregar-costo",
      recurso: recursoDelDano(danoId),
      despues: { costoId: id, area: datos.area, rubro: datos.rubro.trim(), total },
    });
    return leerDanoDe(trx, danoId);
  });
}

/**
 * REQ-SUC-027 (SO-PE-001/04): firma la planilla con el inicio y el fin de los trabajos (con la `version` que se leyó;
 * 409 si cambió o ya está firmada, 422 sin costos o con las fechas fuera de orden). La firma un usuario
 * `concesionario` de la empresa del suceso (403). Guarda la huella y publica `sucesos.planilla-de-costos-firmada` para
 * el ERP.
 */
export async function firmarPlanillaDeCostos(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  danoId: string,
  pedido: FirmaDeLaPlanilla,
): Promise<DanoDeTerceros> {
  return enTransaccion(deps.db, async (trx) => {
    const { fila, suceso } = await danoParaEscribir(trx, usuario, danoId);
    if (fila.firmado_en) throw conflicto("La planilla ya está firmada", "Se firma una sola vez");
    if (pedido.version !== fila.version) throw versionCambiada();
    // SO-PE-001 V.1.6 a V.1.10 y V.3.7: la /04 la firma el Jefe de UP. ADR 0013, opción A: además de la empresa y el
    // rol de base, quien firma ocupa el cargo en la línea y el ramal del suceso; se guarda el más específico.
    const cargoOcupado = textoDeCargo(
      validarQuienFirma("jefe_up", usuario, {
        empresaDelSuceso: suceso.empresa_id,
        empresaOperadora: null,
        linea: suceso.linea,
        ramal: suceso.ramal,
      }),
    );
    const anterior = await leerDanoDe(trx, danoId);
    const inicio = instante(pedido.inicio, "inicio");
    const fin = instante(pedido.fin, "fin");
    const ahora = ahoraDe(deps);
    validarFirmaDeLaPlanilla(
      { costos: anterior.costos.length, inicio, fin },
      { horaSuceso: await horaDelSuceso(trx, suceso.id), ahora },
    );
    const huella = huellaDeLaPlanilla({ inicio: iso(inicio), fin: iso(fin), costos: anterior.costos });
    await trx
      .updateTable("sucesos.danos_de_terceros")
      .set({
        planilla_inicio: inicio,
        planilla_fin: fin,
        firmado_por: actorDe(usuario),
        cargo_ocupado: cargoOcupado,
        firmado_en: ahora,
        huella,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", danoId)
      .execute();
    const dano = await leerDanoDe(trx, danoId);
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "firmar",
      recurso: recursoDelDano(danoId),
      antes: { version: anterior.version, firmada: false },
      // El cargo y quién lo ocupaba al firmar (ADR 0013), como las firmas del expediente.
      despues: {
        version: dano.version,
        firmadoEn: dano.planilla.firmadoEn,
        firmadoPor: actorDe(usuario),
        cargo: "jefe_up",
        cargoOcupado,
        huella,
        total: dano.totales.total,
      },
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.planillaDeCostosFirmada,
      datos: datosDelEvento(suceso, dano),
    });
    return dano;
  });
}

const datosDelEvento = (suceso: SucesoDelExpediente, dano: DanoDeTerceros) => ({
  ...recursoDe(suceso),
  danoId: dano.id,
  firmadoEn: dano.planilla.firmadoEn as string,
  inicio: dano.planilla.inicio as string,
  fin: dano.planilla.fin as string,
  huella: dano.planilla.huella as string,
  moneda: "ARS" as const,
  total: dano.totales.total,
  porArea: dano.totales.porArea,
  costos: dano.costos.map(({ id, registradoEn: _, ...c }) => ({ costoId: id, ...c })),
});

/**
 * Contrato 9.3.3: avanza la reconstrucción (en curso o cerrada, con la hora en que pasó; con la `version` que se leyó).
 * 409 si vuelve atrás o no avanza; 422 si se cierra sin bienes o sin la planilla firmada, o con la hora fuera de rango.
 */
export async function avanzarReconstruccion(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  danoId: string,
  pedido: AvanceDeReconstruccion,
): Promise<DanoDeTerceros> {
  return enTransaccion(deps.db, async (trx) => {
    const { fila, suceso } = await danoParaEscribir(trx, usuario, danoId);
    if (pedido.version !== fila.version) throw versionCambiada();
    const anterior = await leerDanoDe(trx, danoId);
    validarAvanceDeReconstruccion(fila.reconstruccion, pedido.estado, {
      bienes: anterior.bienes.length,
      planillaFirmada: anterior.planilla.firmada,
    });
    const en = instante(pedido.en, "en");
    const desde = fila.reconstruccion_iniciada_en
      ? new Date(fila.reconstruccion_iniciada_en)
      : await horaDelSuceso(trx, suceso.id);
    if (en < desde || en > ahoraDe(deps)) {
      throw fechaInvalida("en", "Va entre el suceso (o el inicio de la reconstrucción) y ahora");
    }
    await trx
      .updateTable("sucesos.danos_de_terceros")
      .set({
        reconstruccion: pedido.estado,
        // Cerrar sin haberla marcado en curso: empezó y terminó en el mismo momento registrado.
        ...(fila.reconstruccion_iniciada_en ? {} : { reconstruccion_iniciada_en: en }),
        ...(pedido.estado === "cerrada" ? { reconstruccion_cerrada_en: en } : {}),
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", danoId)
      .execute();
    const dano = await leerDanoDe(trx, danoId);
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: pedido.estado === "cerrada" ? "cerrar-reconstruccion" : "iniciar-reconstruccion",
      recurso: recursoDelDano(danoId),
      antes: { version: anterior.version, reconstruccion: anterior.reconstruccion },
      despues: { version: dano.version, reconstruccion: dano.reconstruccion },
    });
    return dano;
  });
}

/** El daño de terceros del suceso, si el usuario lo ve; 404 si no existe todavía. */
export async function danoDelSuceso(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
): Promise<DanoDeTerceros> {
  await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  const fila = await consultaDeDanos(deps.db).where("d.suceso_id", "=", sucesoId).executeTakeFirst();
  if (!fila) throw noEncontrado(DANO, sucesoId);
  const [dano] = await armarDanos(deps.db, [fila]);
  return dano as DanoDeTerceros;
}

/** Un daño por su id: se carga el suceso del que cuelga y se autoriza antes de devolverlo. */
export async function leerDano(deps: DependenciasDelPlan, usuario: Usuario, danoId: string): Promise<DanoDeTerceros> {
  const fila = await consultaDeDanos(deps.db).where("d.id", "=", danoId).executeTakeFirst();
  if (!fila) throw noEncontrado(DANO, danoId);
  await sucesoAutorizado(deps.db, usuario, "leer", fila.suceso_id, { tipo: DANO, id: danoId });
  const [dano] = await armarDanos(deps.db, [fila]);
  return dano as DanoDeTerceros;
}

/** Los daños de terceros que el usuario puede ver: el alcance se filtra en la consulta (contrato 7.2.10.2). */
export async function listarDanos(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  filtro: FiltroDeDanos = {},
): Promise<{ danos: DanoDeTerceros[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeDanos(deps.db)
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .orderBy("d.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("s.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("s.ramal", "=", filtro.ramal);
  if (filtro.reconstruccion) consulta = consulta.where("d.reconstruccion", "=", filtro.reconstruccion);
  if (filtro.despuesDe) consulta = consulta.where("d.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    danos: await armarDanos(deps.db, pagina),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}
