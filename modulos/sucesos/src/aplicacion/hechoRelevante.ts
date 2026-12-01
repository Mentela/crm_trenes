// Descarte del hecho relevante (T1-27; REQ-SUC-006). Contrato 24.3.1: un suceso con algún motivo (víctimas fatales,
// heridos, accidente grave, interrupción de la vía principal, incendio o derrame, incidente grave) abre el reloj de
// 24 h desde la hora de conocimiento al darse de alta (T1-22, `sincronizarRelojes`), y corre hasta que alguien lo
// descarta con fundamento («Interpretación: validar con el asesor»). El fundamento queda en el suceso, en el reloj y en
// la auditoría; el evento no lo lleva (texto libre). La comunicación al Concedente y a la CNRT que cumple el reloj es
// la de `comunicaciones.ts` (T1-73).
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio } from "@crm/nucleo";
import { EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { validarDescarteDeHechoRelevante } from "../dominio/hechoRelevante.ts";
import { actorDe, ahoraDe, type DependenciasDelPlan, iso, versionCambiada } from "./comun.ts";
import { recursoDe, sucesoAutorizado } from "./delSuceso.ts";

export type DescarteDeHechoRelevante = { fundamento: string; version: number };

export type HechoRelevanteDescartado = {
  sucesoId: string;
  motivos: string[];
  fundamento: string;
  descartadoEn: string;
  /** La versión nueva del suceso. */
  version: number;
};

const sinRelojAbierto = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "conflicto",
    titulo: "No hay un reloj de hecho relevante para descartar",
    estado: 409,
    detalle,
  });

/** Descarta el hecho relevante del suceso con su fundamento: el reloj de 24 h deja de correr. */
export async function descartarHechoRelevante(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
  pedido: DescarteDeHechoRelevante,
): Promise<HechoRelevanteDescartado> {
  return enTransaccion(deps.db, async (trx) => {
    const suceso = await sucesoAutorizado(trx, usuario, "escribir", sucesoId);
    const fila = await trx
      .selectFrom("sucesos.sucesos")
      .select(["version", "estado", "motivos_de_hecho_relevante", "descarte_de_hecho_relevante"])
      .where("id", "=", sucesoId)
      .forUpdate()
      .executeTakeFirstOrThrow();
    if (pedido.version !== fila.version) throw versionCambiada();
    // Técnico 8.3: un suceso cerrado (T1-30) no cambia más.
    if (fila.estado === "cerrado") throw sinRelojAbierto("El suceso está cerrado");
    const fundamento = validarDescarteDeHechoRelevante(pedido.fundamento);
    if (fila.descarte_de_hecho_relevante) throw sinRelojAbierto("El hecho relevante ya se descartó");
    if (fila.motivos_de_hecho_relevante.length === 0) {
      throw sinRelojAbierto("El suceso no tiene motivos de hecho relevante: el reloj no corre");
    }
    const reloj = await trx
      .selectFrom("sucesos.relojes_del_suceso")
      .select(["id", "cumplido_en", "descartado_en"])
      .where("suceso_id", "=", sucesoId)
      .where("clave", "=", "hecho_relevante")
      .forUpdate()
      .executeTakeFirst();
    if (reloj?.cumplido_en) throw sinRelojAbierto("El hecho relevante ya se comunicó: el reloj está cumplido");
    const ahora = ahoraDe(deps);
    const actualizado = await trx
      .updateTable("sucesos.sucesos")
      .set({
        descarte_de_hecho_relevante: fundamento,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", sucesoId)
      .returning("version")
      .executeTakeFirstOrThrow();
    if (reloj && !reloj.descartado_en) {
      await trx
        .updateTable("sucesos.relojes_del_suceso")
        .set({ descartado_en: ahora, fundamento_del_descarte: fundamento, actualizado_en: sql<Date>`now()` })
        .where("id", "=", reloj.id)
        .execute();
    }
    const descarte: HechoRelevanteDescartado = {
      sucesoId,
      motivos: fila.motivos_de_hecho_relevante,
      fundamento,
      descartadoEn: iso(ahora),
      version: actualizado.version,
    };
    // Contrato 24.3.1: el fundamento del descarte queda en la auditoría.
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "descartar-hecho-relevante",
      recurso: `sucesos.suceso/${sucesoId}`,
      antes: { motivos: fila.motivos_de_hecho_relevante, descarte: null, version: fila.version },
      despues: descarte,
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.hechoRelevanteDescartado,
      datos: { ...recursoDe(suceso), descartadoEn: descarte.descartadoEn, motivos: descarte.motivos },
    });
    return descarte;
  });
}
