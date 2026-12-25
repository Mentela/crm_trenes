// La auditoría con los textos que no copia (T1-502; REQ-PLA-003; Ley 25.326, arts. 4 y 10; técnico 9.2.6): cada texto que
// puede nombrar a una persona se guarda en `acceso.textos_de_la_auditoria`, y el registro auditado lleva «[reservado]» en
// su lugar y, en `textosGuardados`, el id de la fila y dónde estaba. Nunca el valor ni su huella: la de un texto corto se
// adivina probando.
//
// El `antes` y el `despues` llevan los dos sus ids, así cada registro se reconstruye solo. Un valor que ya se guardó para
// el mismo registro y el mismo dato no se guarda otra vez: se repite su id. Lo que decía un
// registro anterior a la tabla se guarda la primera vez que se audita entero por acá; el cambio de marca de un operador no
// pasa por acá, porque audita solo la marca y la versión. Todo va en la transacción del caso de uso. Ninguna ruta muestra la tabla.
import { auditar } from "@crm/auditoria";
import { nuevoId } from "@crm/nucleo";
import type { TablasDeAcceso } from "../db/esquema.ts";
import { type RegistroAuditado, sinTextosReservados } from "../dominio/textosEnLaAuditoria.ts";
import type { Trx } from "./comun.ts";

type RegistroDeAcceso = { empresaId: string; conservarHasta: string };

const clave = (campo: string, texto: string) => JSON.stringify([campo, texto]);

/**
 * Audita un registro del módulo sin sus textos reservados. `de` dice cuáles son (`RESERVADOS_EN_LA_AUDITORIA`). La fila de
 * cada texto lleva la empresa y la conservación del registro. Va después de escribir el cambio.
 */
export async function auditarSinTextos(
  trx: Trx,
  registro: {
    de: RegistroAuditado;
    actor: string;
    accion: string;
    recurso: string;
    antes?: object;
    despues: RegistroDeAcceso;
  },
) {
  const { de, actor, accion, recurso, despues } = registro;
  const guardados = await trx
    .selectFrom("acceso.textos_de_la_auditoria")
    .select(["id", "campo", "texto"])
    .where("recurso", "=", recurso)
    .execute();
  const ids = new Map(guardados.map((fila) => [clave(fila.campo, fila.texto), fila.id]));

  const guardar = async (campo: string, texto: string) => {
    const existente = ids.get(clave(campo, texto));
    if (existente) return existente;
    const id = nuevoId("tau");
    ids.set(clave(campo, texto), id);
    await trx
      .insertInto("acceso.textos_de_la_auditoria")
      .values({
        id,
        recurso,
        campo,
        texto,
        empresa_id: despues.empresaId,
        conservar_hasta: despues.conservarHasta,
        registrado_por: actor,
      })
      .execute();
    return id;
  };
  const sinTextos = async (lado: object) => {
    const { auditado, textos } = sinTextosReservados(de, lado);
    const textosGuardados: { campo: string; id: string }[] = [];
    for (const { campo, ruta, texto } of textos) {
      textosGuardados.push({ campo: ruta, id: await guardar(campo, texto) });
    }
    return { ...auditado, textosGuardados };
  };

  const antes = registro.antes && (await sinTextos(registro.antes));
  await auditar<TablasDeAcceso>(trx, {
    actor,
    accion,
    recurso,
    ...(antes ? { antes } : {}),
    despues: await sinTextos(despues),
  });
}
