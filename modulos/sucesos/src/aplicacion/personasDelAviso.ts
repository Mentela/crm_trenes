// El conductor y el jefe de tren del aviso (T1-22 y T1-485; REQ-SUC-001, REQ-SUC-016 y REQ-PLA-003), uno por rol en la
// tabla reservada `personas_del_suceso` (Ley 25.326). Los guardan el alta y la edición del suceso (`sucesos.ts`), en su
// transacción.
//
// Corregirlos no pierde lo que decían (contrato 24.3.3): el nombre y el legajo que una edición pisa o borra van a
// `textos_de_la_auditoria` y la auditoría lleva, de `sucesos.persona/<id>`, el rol, qué dato cambió y el id de esa fila,
// nunca el valor ni su huella. La edición tiene el suceso bloqueado (`FOR UPDATE`) desde antes de leerlos: dos correcciones
// a la vez se esperan, y la segunda ve la versión nueva (409).
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio, nuevoId } from "@crm/nucleo";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { auditado } from "../dominio/textosEnLaAuditoria.ts";
import { actorDe, conservarDe, type DependenciasDelPlan, type Trx, textoONulo } from "./comun.ts";
import { auditarCambio } from "./textosDeLaAuditoria.ts";

/** Conductor o jefe de tren: dato reservado, con nombre o legajo. */
export type PersonaDelAviso = { nombre?: string | null; legajo?: string | null };

type DatosDeLaPersona = { nombre: string | null; legajo: string | null };
type PersonaGuardada = DatosDeLaPersona & { id: string };

type CampoDePersona = "conductor" | "jefeTren";
const ROLES = { conductor: "conductor", jefeTren: "jefe_tren" } as const;

/** La persona del alta, sin espacios sueltos; sin nombre ni legajo no hay persona. */
export const personaONula = (p: PersonaDelAviso | null | undefined): DatosDeLaPersona | null => {
  const nombre = textoONulo(p?.nombre);
  const legajo = textoONulo(p?.legajo);
  return nombre || legajo ? { nombre, legajo } : null;
};

/** El conductor y el jefe de tren guardados, para compararlos con lo que pide la edición: no salen del caso de uso. */
export async function personasDelAviso(
  trx: Trx,
  sucesoId: string,
): Promise<Record<CampoDePersona, PersonaGuardada | null>> {
  const filas = await trx
    .selectFrom("sucesos.personas_del_suceso")
    .select(["id", "rol", "nombre", "legajo"])
    .where("suceso_id", "=", sucesoId)
    .where("rol", "in", Object.values(ROLES))
    .execute();
  const de = (campo: CampoDePersona): PersonaGuardada | null => {
    const fila = filas.find((f) => f.rol === ROLES[campo]);
    return fila ? { id: fila.id, nombre: fila.nombre, legajo: fila.legajo } : null;
  };
  return { conductor: de("conductor"), jefeTren: de("jefeTren") };
}

/** Un cambio de la edición: cómo estaba la persona (o null si no estaba) y cómo queda. */
export type CambioDePersona = { campo: CampoDePersona; antes: PersonaGuardada | null; queda: DatosDeLaPersona };

/**
 * La corrección que pide la edición de una persona, o null si no pide ninguna: sin la persona (o con `null`), sin ninguno de
 * sus datos, o vacía si no estaba cargada. El dato que el pedido no trae se conserva; `null` o un texto vacío lo borra.
 * Borrar el último que la identifica es 422.
 *
 * Un dato igual al guardado también es una corrección: sube la versión, publica y se audita como cualquier otra. Si no, la
 * respuesta diría si es el guardado, y un dato reservado no se confirma fuera de su lectura auditada (Ley 25.326, arts. 9 y 10).
 */
export function cambioDePersona(
  campo: CampoDePersona,
  antes: PersonaGuardada | null,
  pedido: PersonaDelAviso | null | undefined,
): CambioDePersona | null {
  if (!pedido || (pedido.nombre === undefined && pedido.legajo === undefined)) return null;
  const dato = (clave: keyof DatosDeLaPersona) =>
    pedido[clave] === undefined ? (antes?.[clave] ?? null) : textoONulo(pedido[clave]);
  const queda = { nombre: dato("nombre"), legajo: dato("legajo") };
  if (!queda.nombre && !queda.legajo) {
    if (!antes) return null;
    throw new ErrorDeDominio({
      codigo: "validacion",
      titulo: "La persona no puede quedar sin ningún dato que la identifique",
      errores: [{ campo, mensaje: "Tiene que quedar el nombre o el legajo" }],
    });
  }
  return { campo, antes, queda };
}

/** Agrega el conductor o el jefe de tren (uno por rol) en la tabla reservada. */
export async function agregarPersona(
  deps: DependenciasDelPlan,
  trx: Trx,
  usuario: Usuario,
  sucesoId: string,
  campo: CampoDePersona,
  datos: DatosDeLaPersona,
): Promise<string> {
  const id = nuevoId("per");
  await trx
    .insertInto("sucesos.personas_del_suceso")
    .values({
      id,
      suceso_id: sucesoId,
      rol: ROLES[campo],
      ...datos,
      conservar_hasta: conservarDe(deps),
      registrado_por: actorDe(usuario),
    })
    .execute();
  return id;
}

/** Guarda el cambio y devuelve el id de la persona, para auditarlo después (`auditarCambioDePersona`). */
export async function guardarCambioDePersona(
  deps: DependenciasDelPlan,
  trx: Trx,
  usuario: Usuario,
  sucesoId: string,
  { campo, antes, queda }: CambioDePersona,
): Promise<string> {
  if (!antes) return agregarPersona(deps, trx, usuario, sucesoId, campo, queda);
  await trx
    .updateTable("sucesos.personas_del_suceso")
    .set({ ...queda, actualizado_en: sql<Date>`now()` })
    .where("id", "=", antes.id)
    .execute();
  return antes.id;
}

/**
 * Audita el cambio de una persona ya guardado, con el valor que pisó en su tabla. Va al final de la edición, junto a la
 * auditoría del suceso: la auditoría toma la cabeza de la cadena y frena a las demás escrituras.
 */
export async function auditarCambioDePersona(
  trx: Trx,
  usuario: Usuario,
  sucesoId: string,
  id: string,
  { campo, antes, queda }: CambioDePersona,
): Promise<void> {
  const actor = actorDe(usuario);
  const recurso = `sucesos.persona/${id}`;
  const registro = ({ nombre, legajo }: DatosDeLaPersona) => ({ id, sucesoId, rol: ROLES[campo], nombre, legajo });
  const despues = registro(queda);
  if (!antes) {
    await auditar<TablasDeSucesos>(trx, {
      actor,
      accion: "crear",
      recurso,
      despues: auditado("personaDelAviso", despues),
    });
    return;
  }
  await auditarCambio(trx, {
    actor,
    accion: "modificar",
    recurso,
    de: "personaDelAviso",
    origen: { tabla: "personas_del_suceso", id },
    dueno: { sucesoId },
    antes: registro(antes),
    despues,
  });
}
