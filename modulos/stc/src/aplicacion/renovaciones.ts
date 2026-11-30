// Renovaciones del instrumento de un sistema conectado (REQ-STC-002; contrato 7.7.2: el sistema opera con licencias
// vigentes). La renovación de la licencia o el contrato se carga por adelantado, con su vigencia, sin tocar el
// instrumento vigente: el arranque y los avisos eligen a cada fecha el que rige (`dominio/arranque.ts`). Una renovación
// no se borra (contrato 24.3.3): se corrige con una edición con versión. Toda escritura va en una transacción que
// audita y publica el evento (outbox), y solo la hace el concesionario (separación de funciones).
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, type Usuario } from "@crm/identidad";
import { noEncontrado, nuevoId } from "@crm/nucleo";
import { type DatosRenovacion, EVENTOS_DE_STC } from "../contratos.ts";
import type { TablasDeStc } from "../db/esquema.ts";
import { erroresDeInstrumento, exigirSinErrores, type Instrumento } from "../dominio/sistemaConectado.ts";
import {
  actorDe,
  camposCambiados,
  conflictoSiDuplicado,
  type DependenciasDeStc,
  exigirConcesionario,
  type Trx,
  versionCambiada,
} from "./comun.ts";
import { armarRenovacion, consultaDeRenovaciones, instrumentoDe, type Renovacion } from "./lecturaDeRenovaciones.ts";
import { alcanceDe, consultaDeSistemas, TIPO } from "./sistemas.ts";

export type { Renovacion } from "./lecturaDeRenovaciones.ts";

export type NuevaRenovacion = Instrumento;

/** Lo que se puede corregir de una renovación, con la versión que se editó. */
export type CambiosDeRenovacion = Partial<Instrumento> & { version: number };

const TIPO_RENOVACION = "Renovación";
const recurso = (id: string) => `stc.renovacion/${id}`;
const REPETIDA = "El sistema ya tiene cargado ese instrumento (misma referencia y vencimiento)";

const normalizar = (instrumento: Instrumento): Instrumento => ({
  tipo: instrumento.tipo,
  referencia: instrumento.referencia.trim(),
  vigenteDesde: instrumento.vigenteDesde,
  venceEl: instrumento.venceEl,
});

const publicada = (renovacion: Renovacion): DatosRenovacion => ({
  renovacionId: renovacion.id,
  sistemaId: renovacion.sistemaId,
  empresaId: renovacion.empresaId,
  linea: renovacion.linea,
  tipo: renovacion.tipo,
  referencia: renovacion.referencia,
  vigenteDesde: renovacion.vigenteDesde,
  venceEl: renovacion.venceEl,
  conservarHasta: renovacion.conservarHasta,
});

/** El sistema, bloqueado para que no cambie de tipo mientras tanto, si el usuario puede escribir en él; si no, 404. */
async function sistemaParaEscribir(trx: Trx, usuario: Usuario, sistemaId: string) {
  const fila = await consultaDeSistemas(trx).where("s.id", "=", sistemaId).forUpdate().executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, sistemaId);
  exigir(usuario, "escribir", alcanceDe(fila));
  return fila;
}

const leerRenovacion = async (trx: Trx, id: string) =>
  armarRenovacion(await consultaDeRenovaciones(trx).where("r.id", "=", id).executeTakeFirstOrThrow());

/**
 * Carga una renovación del instrumento de un sistema real (REQ-STC-002), con su vigencia, sin tocar el instrumento
 * vigente ni la versión del sistema. El simulador no lleva licencia ni contrato (422).
 */
export async function registrarRenovacion(
  deps: DependenciasDeStc,
  usuario: Usuario,
  sistemaId: string,
  entrada: NuevaRenovacion,
): Promise<Renovacion> {
  exigirConcesionario(usuario);
  const datos = normalizar(entrada);
  return conflictoSiDuplicado(
    enTransaccion(deps.db, async (trx) => {
      const sistema = await sistemaParaEscribir(trx, usuario, sistemaId);
      exigirSinErrores([
        ...(sistema.tipo === "simulador"
          ? [{ campo: "tipo", mensaje: "El simulador no lleva licencia ni contrato (contrato 7.7.2)" }]
          : []),
        ...erroresDeInstrumento(datos),
      ]);
      const id = nuevoId("ren");
      await trx
        .insertInto("stc.renovaciones")
        .values({
          id,
          empresa_id: sistema.empresa_id,
          linea: sistema.linea,
          sistema_id: sistema.id,
          tipo: datos.tipo,
          referencia: datos.referencia,
          vigente_desde: datos.vigenteDesde,
          vence_el: datos.venceEl,
          // Se conserva lo mismo que el sistema al que respalda (contrato 24.3.3).
          conservar_hasta: sistema.conservar_hasta as string,
          registrado_por: actorDe(usuario),
        })
        .execute();
      const renovacion = await leerRenovacion(trx, id);
      await auditar<TablasDeStc>(trx, {
        actor: actorDe(usuario),
        accion: "crear",
        recurso: recurso(id),
        despues: renovacion,
      });
      await publicar(trx, { ...EVENTOS_DE_STC.renovacionRegistrada, datos: publicada(renovacion) });
      return renovacion;
    }),
    REPETIDA,
  );
}

/** Corrige una renovación de un sistema (tipo, referencia o vigencia), con versión: si es vieja, 409. */
export async function editarRenovacion(
  deps: DependenciasDeStc,
  usuario: Usuario,
  sistemaId: string,
  id: string,
  cambios: CambiosDeRenovacion,
): Promise<Renovacion> {
  exigirConcesionario(usuario);
  return conflictoSiDuplicado(
    enTransaccion(deps.db, async (trx) => {
      await sistemaParaEscribir(trx, usuario, sistemaId);
      const fila = await consultaDeRenovaciones(trx)
        .where("r.id", "=", id)
        .where("r.sistema_id", "=", sistemaId)
        .forUpdate()
        .executeTakeFirst();
      if (!fila) throw noEncontrado(TIPO_RENOVACION, id);
      if (cambios.version !== fila.version) throw versionCambiada();

      const antes = instrumentoDe(fila);
      const { version: _, ...pedidos } = cambios;
      const definidos = Object.fromEntries(Object.entries(pedidos).filter(([, valor]) => valor !== undefined));
      const despues = normalizar({ ...antes, ...definidos });
      exigirSinErrores(erroresDeInstrumento(despues));
      const cambiados = camposCambiados(antes, despues);
      const anterior = armarRenovacion(fila);
      if (cambiados.length === 0) return anterior;

      await trx
        .updateTable("stc.renovaciones")
        .set({
          tipo: despues.tipo,
          referencia: despues.referencia,
          vigente_desde: despues.vigenteDesde,
          vence_el: despues.venceEl,
          version: sql<number>`version + 1`,
          actualizado_en: sql<Date>`now()`,
        })
        .where("id", "=", id)
        .execute();
      const renovacion = await leerRenovacion(trx, id);
      await auditar<TablasDeStc>(trx, {
        actor: actorDe(usuario),
        accion: "modificar",
        recurso: recurso(id),
        antes: anterior,
        despues: renovacion,
      });
      await publicar(trx, {
        ...EVENTOS_DE_STC.renovacionActualizada,
        datos: { ...publicada(renovacion), cambios: cambiados, version: renovacion.version },
      });
      return renovacion;
    }),
    REPETIDA,
  );
}
