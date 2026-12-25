// Arrollamientos (T1-31; REQ-SUC-026; CCT LF art. 34 y CCT UF, anexo 4 de los PBCP; Res. SRT 558/2009 y 65/2011).
//
// - Una colisión con una persona del lado del conductor (`esArrollamiento` de `dominio/derivacion.ts`), con el conductor
//   identificado por su legajo, registra el arrollamiento del suceso una sola vez y publica
//   `sucesos.arrollamiento-registrado`, que abre el seguimiento del conductor en el módulo de personal (evaluación
//   psicofísica y entrevistas mensuales). Lo registran el alta y la edición del suceso cuando dejan ver que corresponde;
//   `POST /sucesos/:id/arrollamiento` lo registra en un suceso cargado antes (409 si ya está, 422 si no corresponde).
// - El legajo es un dato reservado (Ley 25.326): viaja solo en el evento, en la ruta `reservados` (lo reciben los
//   handlers internos, nunca una entrega externa), y no sale en ninguna respuesta, auditoría ni listado. Una vez
//   registrado el arrollamiento, el legajo del conductor de ese suceso no cambia: el seguimiento ya se abrió con él.
// - El historial del trabajador se consulta desde sus sucesos: la lectura del arrollamiento lista los otros
//   arrollamientos del mismo legajo en la misma empresa, filtrados por el alcance del usuario, sin el legajo. Como
//   revela el vínculo entre un trabajador y otros sucesos (Ley 25.326), sale solo con el rol `datos_reservados` (T1-137)
//   y cada lectura queda auditada (recurso `sucesos.historial-del-conductor/<id>`), sin el legajo.
// - Con el arrollamiento registrado, el suceso no se reclasifica a algo que deja de serlo (409; T1-137): el seguimiento
//   del conductor ya se abrió.
//
// Cada caso de uso carga el suceso del que cuelga (por su id o por el del arrollamiento) y llama `exigir`; lo que el
// usuario no ve responde 404 (contrato 7.2.10.2).
import { auditar } from "@crm/auditoria";
import { enTransaccion } from "@crm/db";
import { publicar } from "@crm/eventos";
import { tieneRol, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { EVENTOS_DE_SUCESOS, RESERVADOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { abreArrollamiento } from "../dominio/danos.ts";
import { esArrollamiento } from "../dominio/derivacion.ts";
import {
  actorDe,
  condicionDe,
  conservarDe,
  type Db,
  type DependenciasDelPlan,
  iso,
  limiteDeListado,
  type Trx,
} from "./comun.ts";
import { consultaDelSuceso, recursoDe, sucesoAutorizado } from "./delSuceso.ts";

const ARROLLAMIENTO = "Arrollamiento";
const recursoDelArrollamiento = (id: string) => `sucesos.arrollamiento/${id}`;

/** Un arrollamiento de otro suceso del mismo trabajador (sin su legajo). */
export type ArrollamientoAnterior = {
  id: string;
  sucesoId: string;
  numero: string;
  linea: string;
  ramal: string;
  km: number;
  horaSuceso: string;
};

export type Arrollamiento = ArrollamientoAnterior & {
  registradoPor: string;
  registradoEn: string;
};

/**
 * El arrollamiento con el historial del trabajador: sus otros arrollamientos que el usuario puede ver. Solo con el rol
 * `datos_reservados` (Ley 25.326); para los demás, sin `historial`.
 */
export type ArrollamientoConHistorial = Arrollamiento & { historial?: ArrollamientoAnterior[] };

export type FiltroDeArrollamientos = { linea?: string; ramal?: string; despuesDe?: string; limite?: number };

const consultaDeArrollamientos = (db: Db | Trx) =>
  db
    .selectFrom("sucesos.arrollamientos_del_suceso as a")
    .innerJoin("sucesos.sucesos as s", "s.id", "a.suceso_id")
    .select([
      "a.id",
      "a.suceso_id",
      "a.persona_id",
      "a.registrado_por",
      "a.registrado_en",
      "s.numero",
      "s.empresa_id",
      "s.linea",
      "s.ramal",
      "s.km",
      "s.hora_suceso",
    ]);

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeArrollamientos>["executeTakeFirstOrThrow"]>>;

const anteriorDe = (f: Fila): ArrollamientoAnterior => ({
  id: f.id,
  sucesoId: f.suceso_id,
  numero: f.numero,
  linea: f.linea,
  ramal: f.ramal,
  km: Number(f.km),
  horaSuceso: iso(f.hora_suceso),
});

const arrollamientoDe = (f: Fila): Arrollamiento => ({
  ...anteriorDe(f),
  registradoPor: f.registrado_por,
  registradoEn: iso(f.registrado_en),
});

/** El conductor del suceso con su legajo (dato reservado: solo para decidir y para el evento). */
async function conductorDe(db: Db | Trx, sucesoId: string) {
  const fila = await db
    .selectFrom("sucesos.personas_del_suceso")
    .select(["id", "legajo"])
    .where("suceso_id", "=", sucesoId)
    .where("rol", "=", "conductor")
    .executeTakeFirst();
  return fila ?? null;
}

/**
 * Registra el arrollamiento del suceso, si corresponde y todavía no está, dentro de la transacción del caso de uso que
 * cambió el suceso: audita y publica `sucesos.arrollamiento-registrado` con el legajo como dato reservado. Devuelve el
 * id del registrado, o null si no correspondía o ya estaba.
 */
export async function registrarArrollamientoSiCorresponde(
  deps: DependenciasDelPlan,
  trx: Trx,
  usuario: Usuario,
  sucesoId: string,
): Promise<string | null> {
  const suceso = await consultaDelSuceso(trx)
    .select("s.hora_suceso")
    .where("s.id", "=", sucesoId)
    .executeTakeFirstOrThrow();
  const conductor = await conductorDe(trx, sucesoId);
  const legajo = conductor?.legajo?.trim() || null;
  if (
    !conductor ||
    !abreArrollamiento({ categoria: suceso.categoria, subtipo: suceso.subtipo, legajoDelConductor: legajo })
  ) {
    return null;
  }
  const id = nuevoId("arr");
  const registrado = await trx
    .insertInto("sucesos.arrollamientos_del_suceso")
    .values({
      id,
      suceso_id: sucesoId,
      persona_id: conductor.id,
      conservar_hasta: conservarDe(deps),
      registrado_por: actorDe(usuario),
    })
    .onConflict((oc) => oc.column("suceso_id").doNothing())
    .returning("id")
    .executeTakeFirst();
  if (!registrado) return null;
  await auditar<TablasDeSucesos>(trx, {
    actor: actorDe(usuario),
    accion: "crear",
    recurso: recursoDelArrollamiento(id),
    // Sin el legajo: la auditoría general no guarda datos reservados.
    despues: { id, sucesoId },
  });
  await publicar(trx, {
    ...EVENTOS_DE_SUCESOS.arrollamientoRegistrado,
    datos: { ...recursoDe(suceso), horaSuceso: iso(suceso.hora_suceso), conductor: { legajo: legajo as string } },
    reservados: [...RESERVADOS_DE_SUCESOS.arrollamientoRegistrado],
  });
  return id;
}

/**
 * Con el arrollamiento registrado, el legajo del conductor no cambia: el seguimiento ya se abrió con él (409). Lo llama
 * la edición del suceso antes de guardar el conductor, con el legajo que queda: el que ya estaba, si el pedido no lo trae.
 */
export async function exigirLegajoDelArrollamiento(trx: Trx, sucesoId: string, legajoQueQueda: string | null) {
  const fila = await trx
    .selectFrom("sucesos.arrollamientos_del_suceso as a")
    .innerJoin("sucesos.personas_del_suceso as p", "p.id", "a.persona_id")
    .select("p.legajo")
    .where("a.suceso_id", "=", sucesoId)
    .executeTakeFirst();
  if (fila && (fila.legajo?.trim() || null) !== legajoQueQueda) {
    throw new ErrorDeDominio({
      codigo: "conflicto",
      titulo: "El arrollamiento ya abrió el seguimiento del conductor",
      estado: 409,
      detalle: "El legajo del conductor de un arrollamiento registrado no cambia (CCT LF art. 34)",
    });
  }
}

/**
 * REQ-SUC-026 (CCT LF art. 34): con el arrollamiento registrado, el suceso no se reclasifica a algo que deja de ser un
 * arrollamiento (409): el seguimiento del conductor ya se abrió con él. Se eligió rechazar en lugar de filtrar el
 * historial y el listado por la clasificación vigente. Lo llama la edición del suceso, con el suceso bloqueado, al lado
 * de la validación de la reclasificación del expediente.
 */
export async function exigirArrollamientoVigente(
  trx: Trx,
  sucesoId: string,
  nueva: { categoria: string; subtipo: string | null },
) {
  if (esArrollamiento(nueva.categoria, nueva.subtipo)) return;
  const registrado = await trx
    .selectFrom("sucesos.arrollamientos_del_suceso")
    .select("id")
    .where("suceso_id", "=", sucesoId)
    .executeTakeFirst();
  if (registrado) {
    throw new ErrorDeDominio({
      codigo: "arrollamiento-registrado",
      titulo: "El suceso tiene el arrollamiento registrado",
      estado: 409,
      detalle:
        "El arrollamiento ya abrió el seguimiento del conductor (CCT LF art. 34): el suceso no se reclasifica a algo " +
        "que deja de ser una colisión con una persona",
    });
  }
}

/**
 * Los otros arrollamientos del mismo trabajador (por legajo del conductor, en la misma empresa) que el usuario puede
 * ver. Las dos lecturas de `personas_del_suceso` filtran por el rol de conductor para usar el índice parcial
 * `personas_del_suceso_conductor_por_legajo` (0013).
 */
export const consultaDelHistorial = (
  db: Db | Trx,
  usuario: Usuario,
  f: Pick<Fila, "id" | "empresa_id" | "persona_id">,
) =>
  consultaDeArrollamientos(db)
    .innerJoin("sucesos.personas_del_suceso as p", "p.id", "a.persona_id")
    .where("p.rol", "=", "conductor")
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .where("s.empresa_id", "=", f.empresa_id)
    .where("a.id", "<>", f.id)
    .where("p.legajo", "is not", null)
    .where((eb) =>
      eb(
        "p.legajo",
        "=",
        eb
          .selectFrom("sucesos.personas_del_suceso as yo")
          .select("yo.legajo")
          .where("yo.id", "=", f.persona_id)
          .where("yo.rol", "=", "conductor"),
      ),
    )
    .orderBy("s.hora_suceso")
    .orderBy("a.id");

/** El recurso auditado de cada lectura del historial del trabajador (Ley 25.326). */
export const recursoDelHistorial = (arrollamientoId: string) => `sucesos.historial-del-conductor/${arrollamientoId}`;

/**
 * El arrollamiento, con el historial del trabajador solo si el usuario tiene el rol `datos_reservados`: el historial
 * revela el vínculo entre un legajo y otros sucesos (Ley 25.326; T1-86). Para los demás, sin `historial`. Cada lectura
 * del historial queda en la auditoría, en la misma transacción: si no se audita, no se lee (como T1-87). Se audita el
 * usuario, el arrollamiento, su suceso, los campos y los ids leídos; nunca el legajo.
 */
const conHistorial = async (trx: Trx, usuario: Usuario, f: Fila): Promise<ArrollamientoConHistorial> => {
  if (!tieneRol(usuario, "datos_reservados")) return arrollamientoDe(f);
  const historial = (await consultaDelHistorial(trx, usuario, f).execute()).map(anteriorDe);
  await auditar<TablasDeSucesos>(trx, {
    actor: actorDe(usuario),
    accion: "leer",
    recurso: recursoDelHistorial(f.id),
    despues: {
      arrollamientoId: f.id,
      sucesoId: f.suceso_id,
      campos: ["historial"],
      arrollamientos: historial.map((a) => a.id),
    },
  });
  return { ...arrollamientoDe(f), historial };
};

/**
 * REQ-SUC-026: registra el arrollamiento de un suceso cargado antes (o cuyo alta no lo registró). 422 si no es una
 * colisión con persona con el conductor identificado por legajo; 409 si ya está registrado.
 */
export async function registrarArrollamiento(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
): Promise<ArrollamientoConHistorial> {
  return enTransaccion(deps.db, async (trx) => {
    await sucesoAutorizado(trx, usuario, "escribir", sucesoId);
    // Bloquea el suceso: una edición o un pedido simultáneos esperan y ven el arrollamiento ya registrado (409).
    await trx.selectFrom("sucesos.sucesos").select("id").where("id", "=", sucesoId).forUpdate().execute();
    const existente = await trx
      .selectFrom("sucesos.arrollamientos_del_suceso")
      .select("id")
      .where("suceso_id", "=", sucesoId)
      .executeTakeFirst();
    if (existente) {
      throw new ErrorDeDominio({
        codigo: "conflicto",
        titulo: "El arrollamiento ya está registrado",
        estado: 409,
        detalle: "Se registra una sola vez por suceso",
      });
    }
    const id = await registrarArrollamientoSiCorresponde(deps, trx, usuario, sucesoId);
    if (!id) {
      throw new ErrorDeDominio({
        codigo: "no-es-arrollamiento",
        titulo: "El suceso no es un arrollamiento con el conductor identificado",
        detalle:
          "Corresponde a una colisión con una persona con el legajo del conductor cargado (CCT LF art. 34): " +
          "completá la clasificación o el conductor del suceso",
      });
    }
    const fila = await consultaDeArrollamientos(trx).where("a.id", "=", id).executeTakeFirstOrThrow();
    return conHistorial(trx, usuario, fila);
  });
}

/** El arrollamiento del suceso con el historial del trabajador; 404 si el suceso no lo tiene o el usuario no lo ve. */
export async function arrollamientoDelSuceso(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
): Promise<ArrollamientoConHistorial> {
  await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  const fila = await consultaDeArrollamientos(deps.db).where("a.suceso_id", "=", sucesoId).executeTakeFirst();
  if (!fila) throw noEncontrado(ARROLLAMIENTO, sucesoId);
  return enTransaccion(deps.db, (trx) => conHistorial(trx, usuario, fila));
}

/** Un arrollamiento por su id: se carga el suceso del que cuelga y se autoriza antes de devolverlo. */
export async function leerArrollamiento(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  arrollamientoId: string,
): Promise<ArrollamientoConHistorial> {
  const fila = await consultaDeArrollamientos(deps.db).where("a.id", "=", arrollamientoId).executeTakeFirst();
  if (!fila) throw noEncontrado(ARROLLAMIENTO, arrollamientoId);
  await sucesoAutorizado(deps.db, usuario, "leer", fila.suceso_id, { tipo: ARROLLAMIENTO, id: arrollamientoId });
  return enTransaccion(deps.db, (trx) => conHistorial(trx, usuario, fila));
}

/** Los arrollamientos que el usuario puede ver: el alcance se filtra en la consulta (contrato 7.2.10.2). */
export async function listarArrollamientos(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  filtro: FiltroDeArrollamientos = {},
): Promise<{ arrollamientos: Arrollamiento[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeArrollamientos(deps.db)
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .orderBy("a.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("s.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("s.ramal", "=", filtro.ramal);
  if (filtro.despuesDe) consulta = consulta.where("a.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    arrollamientos: pagina.map(arrollamientoDe),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}
