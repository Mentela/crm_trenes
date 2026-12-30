// La auditoría con los textos que no copia (T1-473; REQ-SUC-016; Ley 25.326, arts. 4 y 10; contrato 24.3.3; técnico 9.2.6).
// Un texto que puede nombrar a una persona y no está en ninguna otra tabla (el valor anterior de una edición, la autoridad
// y el motivo de un acceso, el motivo de una corrección) se guarda en `sucesos.textos_de_la_auditoria`, y el registro
// auditado lleva en `textosGuardados` el id de la fila y qué dato es, nunca el valor ni su huella: la de un texto corto se
// adivina. También va ahí el fundamento con que se descarta un hecho relevante (T1-532), para que quede sin poder cambiarse:
// el suceso y el reloj admiten ediciones. Y el motivo con que se reserva a mano un texto que va a la CNRT, o con que
// se asienta el envío de un documento que lo llevaba en claro (T1-494).
//
// Todo va en la transacción del caso de uso, y primero la fila y después la auditoría, que toma la cabeza de la cadena y
// frena a las demás escrituras. La fila de un suceso toma su `FOR KEY SHARE` por la clave foránea: quien bloquea algo más del
// suceso lo toma antes (`BloqueoDelSuceso` en `delSuceso.ts`).
//
// Seis campos del suceso (tren, locomotora, origen, destino, clima y vagones) no van a esa tabla: sus dos valores ya están en
// `cambios_del_suceso` (T1-496) y el registro lleva en `despues.cambiosGuardados` qué campo cambió y el id de su fila (T1-567).
//
// Ninguna ruta de consulta muestra sus textos. Los leen las exportaciones (`exportacion.ts`); la vista previa de la revisión de
// ubicaciones (`revisionDeUbicaciones.ts`) lee la tabla solo para contar los pedidos de una autoridad. Para reconstruir una
// edición: el `antes` del registro con cada texto de `textosGuardados` en su `campo`; un «[reservado]» que no está ahí no cambió en esa edición, y su valor es el del registro siguiente o, si no hay
// otro, el que está en su tabla.
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import { ErrorDeDominio, nuevoId } from "@crm/nucleo";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { CON_VALORES_RESERVADOS } from "../dominio/cambiosDelSuceso.ts";
import { MARCA_DE_RESERVADO } from "../dominio/exportacion.ts";
import { cambioAuditado, type RegistroAuditado, type TextoSuelto } from "../dominio/textosEnLaAuditoria.ts";
import type { CambioGuardado } from "./cambiosDelSuceso.ts";
import type { Trx } from "./comun.ts";

/** Por quién se autoriza el texto: el suceso del que es o, en el plan de respuesta, la empresa y la ubicación. */
export type DuenoDelTexto = { sucesoId: string } | { empresaId: string; linea: string; ramal?: string | null };

/** La fila de donde salió el dato, sin el esquema: el texto se conserva lo mismo que ella (contrato 24.3.3). */
export type OrigenDelTexto = { tabla: string; id: string };

type Registro = { actor: string; accion: string; recurso: string };
type TipoDeTexto = TablasDeSucesos["sucesos.textos_de_la_auditoria"]["tipo"];

/** Lo que `jsonb` no admite y antes rechazaba la auditoría (422): que no llegue a la base como un error suyo. */
function exigirTextosGuardables(textos: readonly TextoSuelto[]) {
  const errores = textos
    .filter(({ texto }) => texto.includes("\u0000") || !texto.isWellFormed())
    .map(({ campo }) => ({ campo, mensaje: "Tiene un carácter que no se puede guardar" }));
  if (errores.length > 0) throw new ErrorDeDominio({ codigo: "validacion", titulo: "El texto no es válido", errores });
}

/** Guarda los textos y devuelve lo que lleva la auditoría en su lugar: el campo y el id de cada fila. */
async function guardarTextos(
  trx: Trx,
  tipo: TipoDeTexto,
  registro: Registro,
  origen: OrigenDelTexto,
  dueno: DuenoDelTexto,
  textos: readonly TextoSuelto[],
) {
  if (textos.length === 0) return {};
  exigirTextosGuardables(textos);
  const { rows } = await sql<{ conservar_hasta: string }>`
    select conservar_hasta::text from ${sql.table(`sucesos.${origen.tabla}`)} where id = ${origen.id}`.execute(trx);
  const conservarHasta = rows[0]?.conservar_hasta;
  if (!conservarHasta) throw new Error(`No existe ${origen.id} en sucesos.${origen.tabla}: no se guarda su texto`);
  const filas = textos.map(({ campo, texto }) => ({
    id: nuevoId("tau"),
    tipo,
    recurso: registro.recurso,
    campo,
    texto,
    ...("sucesoId" in dueno
      ? { suceso_id: dueno.sucesoId }
      : { empresa_id: dueno.empresaId, linea: dueno.linea, ramal: dueno.ramal ?? null }),
    conservar_hasta: conservarHasta,
    registrado_por: registro.actor,
  }));
  await trx.insertInto("sucesos.textos_de_la_auditoria").values(filas).execute();
  return { textosGuardados: filas.map(({ campo, id }) => ({ campo, id })) };
}

/**
 * De qué registro es la edición. La de un suceso trae las filas que devolvió `registrarCambiosDelSuceso` en la misma
 * transacción, también cuando son ninguna.
 */
type RegistroEditado =
  | { de: Exclude<RegistroAuditado, "suceso"> }
  | { de: "suceso"; cambios: readonly CambioGuardado[] };

/**
 * Los textos pisados que van a `textos_de_la_auditoria`: todos menos los que ya están en su fila de `cambios_del_suceso`
 * (T1-567; REQ-PLA-003; contrato 24.3.3). Si uno no tiene fila, falla y se deshace todo: su valor se perdería sin aviso.
 */
function sinLosDeCambios(pisados: readonly TextoSuelto[], cambios: readonly CambioGuardado[]) {
  return pisados.filter(({ campo }) => {
    if (!CON_VALORES_RESERVADOS.includes(campo)) return true;
    // El mensaje no lleva el valor: puede terminar en el log (Ley 25.326).
    if (!cambios.some((cambio) => cambio.campo === campo)) {
      throw new Error(`El valor anterior de ${campo} no tiene su fila en cambios_del_suceso`);
    }
    return false;
  });
}

/**
 * Audita la edición de un registro con textos reservados: `antes` y `despues` van con «[reservado]» y los valores que la
 * edición pisó quedan en la tabla, con su id en `antes.textosGuardados`. `de` dice qué textos lleva el registro
 * (`RESERVADOS_EN_LA_AUDITORIA`). Con `motivo` (T1-442), lo que escribió quien corrigió también va a la tabla, y en
 * `despues` queda «[reservado]» y su id. En un suceso, `despues.cambiosGuardados` dice cuáles de los campos con sus valores en
 * `cambios_del_suceso` cambiaron y el id de cada fila. Va después de escribir el cambio.
 */
export async function auditarCambio(
  trx: Trx,
  cambio: Registro &
    RegistroEditado & {
      origen: OrigenDelTexto;
      dueno: DuenoDelTexto;
      antes: object;
      despues: object;
      motivo?: string;
    },
) {
  const { de, origen, dueno, actor, accion, recurso, motivo } = cambio;
  const { antes, despues, pisados } = cambioAuditado(de, cambio.antes, cambio.despues);
  const enCambios = cambio.de === "suceso" ? cambio.cambios : [];
  const sueltos = cambio.de === "suceso" ? sinLosDeCambios(pisados, enCambios) : pisados;
  const guardados = await guardarTextos(trx, "valor_anterior", cambio, origen, dueno, sueltos);
  const conMotivo =
    motivo === undefined
      ? {}
      : {
          motivo: MARCA_DE_RESERVADO,
          ...(await guardarTextos(trx, "motivo_de_correccion", cambio, origen, dueno, [
            { campo: "motivo", texto: motivo },
          ])),
        };
  await auditar<TablasDeSucesos>(trx, {
    actor,
    accion,
    recurso,
    antes: { ...antes, ...guardados },
    despues: { ...despues, ...conMotivo, ...(enCambios.length > 0 ? { cambiosGuardados: enCambios } : {}) },
  });
}

/**
 * Audita un acceso a los datos de un suceso (la exportación para una autoridad o la lectura de los datos reservados) con lo
 * que escribió quien lo hizo: cada uno de `textos` va a la tabla y en `despues` queda «[reservado]» y su id.
 */
export const auditarAcceso = (trx: Trx, acceso: RegistroConTextos) => auditarConTextos(trx, "acceso", acceso);

/**
 * Audita el descarte de un hecho relevante con su fundamento (contrato 24.3.1; REQ-SUC-006, T1-532), que va a la tabla: en
 * `despues` queda «[reservado]» y su id.
 */
export const auditarDescarte = (trx: Trx, descarte: RegistroConTextos & { textos: { fundamento: string } }) =>
  auditarConTextos(trx, "fundamento_de_descarte", descarte);

/**
 * Los motivos con que se reservaron a mano textos de un documento para la CNRT (T1-494; REQ-SUC-014), cada uno en su fila,
 * con la conservación del documento. Son del documento y no de un suceso: el expediente no los lleva. Los audita la emisión.
 */
export async function guardarMotivosDeReserva(
  trx: Trx,
  registro: { actor: string; recurso: string },
  documento: { id: string; empresa: string; linea: string },
  motivos: readonly TextoSuelto[],
) {
  const { textosGuardados = [] } = await guardarTextos(
    trx,
    "motivo_de_reserva",
    { ...registro, accion: "emitir" },
    { tabla: "documentos_a_la_cnrt", id: documento.id },
    { empresaId: documento.empresa, linea: documento.linea },
    motivos,
  );
  return textosGuardados;
}

/**
 * Por qué se asentó el envío de un documento que lleva en claro un texto reservado a mano (T1-494; contrato 7.6.5.1), con la
 * conservación del envío. También es del documento y no de un suceso. Lo audita el registro del envío.
 */
export const guardarMotivoDeEnvioEnClaro = (
  trx: Trx,
  registro: { actor: string; recurso: string },
  envio: { id: string; empresa: string; linea: string },
  motivo: TextoSuelto,
) =>
  guardarTextos(
    trx,
    "motivo_de_envio_en_claro",
    { ...registro, accion: "registrar-envio" },
    { tabla: "envios_a_la_cnrt", id: envio.id },
    { empresaId: envio.empresa, linea: envio.linea },
    [motivo],
  );

/** Un registro sobre un suceso y, por su campo, lo que se escribió al hacerlo y la auditoría no copia. */
type RegistroConTextos = Registro & {
  sucesoId: string;
  textos: Readonly<Record<string, string>>;
  antes?: object;
  despues: object;
};

async function auditarConTextos(trx: Trx, tipo: TipoDeTexto, registro: RegistroConTextos) {
  const { actor, accion, recurso, sucesoId, antes } = registro;
  const textos = Object.entries(registro.textos).map(([campo, texto]) => ({ campo, texto }));
  const origen = { tabla: "sucesos", id: sucesoId };
  const guardados = await guardarTextos(trx, tipo, registro, origen, { sucesoId }, textos);
  const marcas = Object.fromEntries(textos.map(({ campo }) => [campo, MARCA_DE_RESERVADO]));
  await auditar<TablasDeSucesos>(trx, {
    actor,
    accion,
    recurso,
    ...(antes === undefined ? {} : { antes }),
    // Las marcas van después: un texto que también venga en `despues` no pasa.
    despues: { ...registro.despues, ...marcas, ...guardados },
  });
}
