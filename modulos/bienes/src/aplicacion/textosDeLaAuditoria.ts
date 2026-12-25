// La auditoría con los textos que no copia (T1-499; REQ-PLA-003; Ley 25.326, arts. 4 y 10; técnico 9.2.6; ADR 0015): cada
// texto que puede nombrar a una persona se guarda en `bienes.textos_de_la_auditoria`, y el registro auditado lleva
// «[reservado]» en su lugar y, en `textosGuardados`, el id de la fila y dónde estaba. Nunca el valor ni su huella: la de un
// texto corto se adivina probando.
//
// El `antes` y el `despues` llevan los dos sus ids, así cada registro se reconstruye solo. Un valor que ya se guardó para
// el mismo registro y el mismo dato no se guarda otra vez: se repite su id. Al editar un registro anterior a la tabla, el
// valor que se pisa se guarda en ese momento.
//
// Todo va en la transacción del caso de uso, y primero la fila y después la auditoría, que toma la cabeza de la cadena y
// frena a las demás escrituras. Ninguna ruta muestra la tabla.
import { auditar } from "@crm/auditoria";
import { ErrorDeDominio, nuevoId } from "@crm/nucleo";
import type { TablasDeBienes } from "../db/esquema.ts";
import {
  esTextoGuardable,
  type RegistroAuditado,
  sinTextosReservados,
  type TextoReservado,
} from "../dominio/textosEnLaAuditoria.ts";
import type { Trx } from "./comun.ts";

/** Quién hizo el cambio, sobre qué recurso de la auditoría y de qué empresa es. */
export type DuenoDeLosTextos = { actor: string; recurso: string; empresaId: string };

/** Lo que lleva la auditoría en lugar de cada texto: dónde estaba y el id de su fila. */
export type TextoGuardado = { campo: string; id: string };

const clave = ({ campo, texto }: { campo: string; texto: string }) => JSON.stringify([campo, texto]);

/** Guarda los textos que el recurso todavía no tiene y devuelve el id de cada uno, en el mismo orden. */
export async function guardarTextos(
  trx: Trx,
  { actor, recurso, empresaId }: DuenoDeLosTextos,
  textos: readonly TextoReservado[],
): Promise<TextoGuardado[]> {
  if (textos.length === 0) return [];
  const errores = textos
    .filter(({ texto }) => !esTextoGuardable(texto))
    .map(({ ruta }) => ({ campo: ruta, mensaje: "Tiene un carácter que no se puede guardar" }));
  if (errores.length > 0) throw new ErrorDeDominio({ codigo: "validacion", titulo: "El texto no es válido", errores });
  const guardados = await trx
    .selectFrom("bienes.textos_de_la_auditoria")
    .select(["id", "campo", "texto"])
    .where("recurso", "=", recurso)
    .where("empresa_id", "=", empresaId)
    .execute();
  const ids = new Map(guardados.map((fila) => [clave(fila), fila.id]));
  const nuevas = [];
  for (const { campo, texto } of textos) {
    if (ids.has(clave({ campo, texto }))) continue;
    const id = nuevoId("tau");
    ids.set(clave({ campo, texto }), id);
    nuevas.push({ id, recurso, campo, texto, empresa_id: empresaId, registrado_por: actor });
  }
  if (nuevas.length > 0) await trx.insertInto("bienes.textos_de_la_auditoria").values(nuevas).execute();
  return textos.map((t) => ({ campo: t.ruta, id: ids.get(clave(t)) as string }));
}

/**
 * Audita un registro del módulo sin sus textos reservados. `de` dice cuáles son (`RESERVADOS_EN_LA_AUDITORIA`). Va
 * después de escribir el cambio.
 */
export async function auditarSinTextos(
  trx: Trx,
  registro: DuenoDeLosTextos & { de: RegistroAuditado; accion: string; antes?: object; despues: object },
) {
  const { de, actor, accion, recurso } = registro;
  const sinTextos = async (valor: object) => {
    const { auditado, textos } = sinTextosReservados(de, valor);
    const textosGuardados = await guardarTextos(trx, registro, textos);
    return textosGuardados.length > 0 ? { ...auditado, textosGuardados } : auditado;
  };
  const antes = registro.antes === undefined ? undefined : await sinTextos(registro.antes);
  const despues = await sinTextos(registro.despues);
  return auditar<TablasDeBienes>(trx, { actor, accion, recurso, ...(antes ? { antes } : {}), despues });
}
