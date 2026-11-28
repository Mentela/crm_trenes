// Baja de un paso a nivel que conserva su historia (REQ-RED-014).
//
// Contrato 24.3.3: nada se borra ni se pisa. La baja le pone fecha al PaN (`vigente_hasta`) y cierra sus versiones
// abiertas (atributos, condición legal y autoridad vial) desde esa fecha, con un cambio que la respalda (REQ-RED-033):
// después de la baja el PaN deja de salir en las lecturas a una fecha, y antes sigue igual. Sus acciones legales y
// señales colocadas quedan. La baja por el cierre de un cruce irregular que informa sucesos (REQ-SUC-032) la usa T1-41.
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { type Reloj, relojDelSistema } from "@crm/nucleo";
import { type DatosPasoANivelDadoDeBaja, EVENTOS_DE_RED_FERROVIARIA } from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import { cambioInvalido, type DatosDelCambio, fechaCivilEnArgentina, validarCambio } from "../dominio/vigencia.ts";
import { insertarCambio } from "./capas.ts";
import { idDePaso, pasoParaCambiar, recursoDePaso } from "./condicionLegal.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

/** Las tablas versionadas de un PaN: la baja cierra la versión abierta de cada una. */
const VERSIONADAS = [
  "atributos_de_pasos_a_nivel",
  "condiciones_legales_de_pasos",
  "autoridades_viales_de_pasos",
] as const;

/**
 * Da de baja un PaN desde `vigenteDesde` (o la fecha del acto), con el acto o el fundamento (REQ-RED-014 y
 * REQ-RED-033). Rechaza un PaN que no existe (404), uno que ya tiene su baja, una baja sin acto ni fundamento o que no
 * es posterior al inicio de alguna de sus versiones vigentes (`cambio-invalido`, 422).
 */
export async function darDeBajaPasoANivel<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDelCambio & { pasoANivelId: string },
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<DatosPasoANivelDadoDeBaja> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const pasoANivelId = idDePaso(entrada);
  const baja = validarCambio(entrada, { autor: contexto.actor, hoy });
  return enTransaccion(db as unknown as Kysely<TablasDeRedFerroviaria>, async (trx) => {
    const paso = await pasoParaCambiar(trx, pasoANivelId, { vivo: true });
    for (const tabla of VERSIONADAS) {
      const { rows } = await sql<{ vigente_desde: string }>`
        select vigente_desde::text as vigente_desde from ${sql.table(`red_ferroviaria.${tabla}`)}
         where paso_a_nivel_id = ${pasoANivelId}::bigint and vigente_hasta is null`.execute(trx);
      const abierta = rows[0];
      if (abierta && baja.vigenteDesde <= abierta.vigente_desde) {
        throw cambioInvalido([
          {
            campo: "vigenteDesde",
            mensaje: `La baja tiene que ser posterior al inicio de las versiones vigentes del paso a nivel (${abierta.vigente_desde})`,
          },
        ]);
      }
    }
    await insertarCambio(trx, recursoDePaso(pasoANivelId), "baja", baja);
    for (const tabla of VERSIONADAS) {
      await sql`
        update ${sql.table(`red_ferroviaria.${tabla}`)} set vigente_hasta = ${baja.vigenteDesde}::date
         where paso_a_nivel_id = ${pasoANivelId}::bigint and vigente_hasta is null`.execute(trx);
    }
    await sql`
      update red_ferroviaria.pasos_a_nivel set vigente_hasta = ${baja.vigenteDesde}::date
       where id = ${pasoANivelId}::bigint`.execute(trx);
    const datos: DatosPasoANivelDadoDeBaja = {
      pasoANivelId,
      linea: paso.linea,
      ramal: paso.ramal,
      km: paso.km,
      vigenteHasta: baja.vigenteDesde,
      baja,
    };
    await auditar<TablasDeRedFerroviaria>(trx, {
      actor: contexto.actor,
      accion: "dar-de-baja-paso-a-nivel",
      recurso: `red-ferroviaria.${recursoDePaso(pasoANivelId)}`,
      antes: { ...paso, vigenteHasta: null },
      despues: datos,
    });
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.pasoANivelDadoDeBaja, datos });
    return datos;
  });
}
