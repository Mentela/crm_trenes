// La auditoría con los textos que no copia (T1-498; REQ-PLA-003; Ley 25.326, arts. 4 y 10; técnico 9.2.6; ADR 0015): cada
// texto que puede nombrar a una persona se guarda en `ambiente.textos_de_la_auditoria`, y el registro auditado lleva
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
import { nuevoId } from "@crm/nucleo";
import type { TablasDeAmbiente } from "../db/esquema.ts";
import {
  ENVIO_EN_LA_AUDITORIA,
  type RegistroAuditado,
  sinTextosReservados,
  type TextoReservado,
} from "../dominio/textosEnLaAuditoria.ts";
import type { Trx } from "./comun.ts";
import { guardarHuellasDelEnvio } from "./huellasDeLaAuditoria.ts";

export type DuenoDeLosTextos = {
  actor: string;
  /** El `recurso` del registro de auditoría. */
  recurso: string;
  /** El registro que se audita, por su empresa y por cuánto se conserva (contrato 24.3.3). */
  registro: { empresaId: string; conservarHasta: string };
};

/** Lo que lleva la auditoría en lugar de cada texto: dónde estaba y el id de su fila. */
type TextoGuardado = { campo: string; id: string };

const clave = ({ campo, texto }: { campo: string; texto: string }) => JSON.stringify([campo, texto]);

/** Guarda los textos que el recurso todavía no tiene y devuelve el id de cada uno, en el mismo orden. */
async function guardarTextos(
  trx: Trx,
  { actor, recurso, registro }: DuenoDeLosTextos,
  textos: readonly TextoReservado[],
): Promise<TextoGuardado[]> {
  if (textos.length === 0) return [];
  const guardados = await trx
    .selectFrom("ambiente.textos_de_la_auditoria")
    .select(["id", "campo", "texto"])
    .where("empresa_id", "=", registro.empresaId)
    .where("recurso", "=", recurso)
    .execute();
  const ids = new Map(guardados.map((fila) => [clave(fila), fila.id]));
  const nuevas = [];
  for (const { campo, texto } of textos) {
    if (ids.has(clave({ campo, texto }))) continue;
    const id = nuevoId("tau");
    ids.set(clave({ campo, texto }), id);
    nuevas.push({
      id,
      recurso,
      campo,
      texto,
      empresa_id: registro.empresaId,
      registrado_por: actor,
      conservar_hasta: registro.conservarHasta,
    });
  }
  if (nuevas.length > 0) await trx.insertInto("ambiente.textos_de_la_auditoria").values(nuevas).execute();
  return textos.map((t) => ({ campo: t.ruta, id: ids.get(clave(t)) as string }));
}

type Objeto = Record<string, unknown>;

/** El registro con el compromiso en lugar de las huellas del envío a la AC, si lleva uno. */
async function sinHuellasDelEnvio(
  trx: Trx,
  entrada: DuenoDeLosTextos & { de: RegistroAuditado },
  registro: Objeto,
): Promise<Objeto> {
  const lugar = ENVIO_EN_LA_AUDITORIA[entrada.de];
  if (lugar === undefined) return registro;
  const envio = (lugar === null ? registro : registro[lugar]) as Objeto | null;
  if (!envio) return registro;
  const { textoHuella, huella, ...resto } = envio as Objeto & { textoHuella: string; huella: string };
  const sinHuellas = { ...resto, ...(await guardarHuellasDelEnvio(trx, entrada, { textoHuella, huella })) };
  return lugar === null ? sinHuellas : { ...registro, [lugar]: sinHuellas };
}

/**
 * Audita un registro del módulo sin sus textos reservados ni las huellas de lo enviado a la AC. `de` dice cuáles son
 * (`RESERVADOS_EN_LA_AUDITORIA` y `ENVIO_EN_LA_AUDITORIA`). Va después de escribir el cambio.
 */
export async function auditarSinTextos(
  trx: Trx,
  entrada: DuenoDeLosTextos & { de: RegistroAuditado; accion: string; antes?: object; despues: object },
) {
  const { de, actor, accion, recurso } = entrada;
  const sinTextos = async (valor: object) => {
    const { auditado: tapado, textos } = sinTextosReservados(de, valor);
    const auditado = await sinHuellasDelEnvio(trx, entrada, tapado);
    const textosGuardados = await guardarTextos(trx, entrada, textos);
    return textosGuardados.length > 0 ? { ...auditado, textosGuardados } : auditado;
  };
  const antes = entrada.antes === undefined ? undefined : await sinTextos(entrada.antes);
  const despues = await sinTextos(entrada.despues);
  return auditar<TablasDeAmbiente>(trx, { actor, accion, recurso, ...(antes ? { antes } : {}), despues });
}
