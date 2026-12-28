// Descarte del hecho relevante (T1-27; REQ-SUC-006). Contrato 24.3.1: un suceso con algún motivo (víctimas fatales,
// heridos, accidente grave, interrupción de la vía principal, incendio o derrame, incidente grave) abre el reloj de
// 24 h desde la hora de conocimiento al darse de alta (T1-22, `sincronizarRelojes`), y corre hasta que alguien lo
// descarta con fundamento («Interpretación: validar con el asesor»). El fundamento es texto libre y
// puede nombrar a una persona (Ley 25.326): queda en el suceso, en el reloj y en `textos_de_la_auditoria`, que no se puede
// cambiar, y la auditoría lleva el id de esa fila y un compromiso con sal de su huella (T1-532). El evento no lo lleva. La
// comunicación al Concedente y a la CNRT que cumple el reloj es la de `comunicaciones.ts` (T1-73).
import { createHash } from "node:crypto";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio } from "@crm/nucleo";
import { EVENTOS_DE_SUCESOS } from "../contratos.ts";
import { validarDescarteDeHechoRelevante } from "../dominio/hechoRelevante.ts";
import { fotosDeSucesos, registrarCambiosDelInformado } from "./cambiosDelInformado.ts";
import { actorDe, ahoraDe, conservarDe, type DependenciasDelPlan, iso, versionCambiada } from "./comun.ts";
import { recursoDe, sucesoAutorizado } from "./delSuceso.ts";
import { guardarHuellas } from "./huellasDeLaAuditoria.ts";
import { auditarDescarte } from "./textosDeLaAuditoria.ts";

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
    // Un suceso cerrado (T1-30) no cambia más: es una decisión nuestra, ningún artículo lo pide.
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
    const antes = await fotosDeSucesos(trx, [sucesoId]);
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
    await registrarCambiosDelInformado(trx, antes);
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
    // Contrato 24.3.1 y REQ-SUC-006: el fundamento queda guardado sin poder cambiarse, y la auditoría lo referencia. El
    // compromiso prueba que el texto guardado es el que se escribió; la huella sola dejaría probar un nombre (Ley 25.326, art. 4).
    const registro = { actor: actorDe(usuario), recurso: `sucesos.suceso/${sucesoId}` };
    const huellasGuardadas = await guardarHuellas(
      trx,
      { ...registro, conservarHasta: conservarDe(deps) },
      { fundamento: createHash("sha256").update(fundamento, "utf8").digest("hex") },
    );
    await auditarDescarte(trx, {
      ...registro,
      accion: "descartar-hecho-relevante",
      sucesoId,
      textos: { fundamento },
      antes: { motivos: fila.motivos_de_hecho_relevante, descarte: null, version: fila.version },
      despues: { ...descarte, ...huellasGuardadas },
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.hechoRelevanteDescartado,
      datos: { ...recursoDe(suceso), descartadoEn: descarte.descartadoEn, motivos: descarte.motivos },
    });
    return descarte;
  });
}
