// Avisos de una línea que no puede operar con su sistema conectado (REQ-STC-002, T1-387; dominio/avisosDeLinea.ts):
// - la que tiene la licencia o el contrato vencido (contrato 7.7.2), uno por día hábil mientras siga así;
// - la línea de la concesión con el simulador, sin sistema o con uno sin instrumento vigente (contrato 5.2.1 inc. 7 y
//   7.7.2; anexo IV 5.5), desde 30 y desde 7 días antes de la TdP y, desde la TdP, uno por día hábil.
// Los emite la tarea programada (`src/worker.ts`) y es idempotente: la base guarda uno por umbral y uno por día hábil, y
// solo quien lo guardó lo audita y lo publica, en la misma transacción.
import { auditar } from "@crm/auditoria";
import { enTransaccion } from "@crm/db";
import { publicar } from "@crm/eventos";
import { nuevoId } from "@crm/nucleo";
import { type Calendario, calendarioAdministrativo, fechaCivilAR } from "@crm/plazos";
import { type DatosLicenciaVencida, type DatosLineaSinSistema, EVENTOS_DE_STC } from "../contratos.ts";
import type { TablasDeStc } from "../db/esquema.ts";
import {
  type AvisoDeLicenciaVencida,
  type AvisoSinSistema,
  avisoDeLicenciaVencida,
  avisosSinSistema,
} from "../dominio/avisosDeLinea.ts";
import { ACTOR_DE_AVISOS } from "./avisos.ts";
import type { Db } from "./comun.ts";
import { type AlFallarUnaLinea, reunirFallas } from "./fallasDeAvisos.ts";
import { type ConfiguracionConRenovaciones, configuracionesConRenovaciones, porLinea } from "./sistemas.ts";

/** Los datos de la concesión que necesitan los relojes; las fechas son civiles argentinas, `AAAA-MM-DD`. */
export type ConcesionDeLosAvisos = {
  /** Empresa concesionaria (la `empresa` de su token). */
  empresa: string;
  /** Las líneas de la concesión: cada una avisa aunque nadie le haya cargado un sistema. */
  lineas: readonly string[];
  tomaDePosesion: string;
  /** No la usa: se admite para que el worker pase el mismo objeto a STC y a tráfico. */
  firmaDelContrato?: string;
};

export type AvisoDeLineaEmitido =
  | { tipo: "licencia-vencida"; datos: DatosLicenciaVencida }
  | { tipo: "linea-sin-sistema"; datos: DatosLineaSinSistema };

type Aviso = AvisoDeLicenciaVencida<ConfiguracionConRenovaciones> | AvisoSinSistema<ConfiguracionConRenovaciones>;

/** Guarda, audita y publica un aviso en una transacción; `null` si ya estaba emitido. */
function emitir(
  db: Db,
  { empresa, linea, dia, tomaDePosesion }: { empresa: string; linea: string; dia: string; tomaDePosesion: string },
  aviso: Aviso,
): Promise<AvisoDeLineaEmitido | null> {
  const { motivo, sistema, venceEl, umbralDias, restanteDias } = aviso;
  return enTransaccion(db, async (trx) => {
    const insertado = await trx
      .insertInto("stc.avisos_de_linea")
      .values({
        id: nuevoId("avs"),
        empresa_id: empresa,
        linea,
        motivo,
        sistema_id: sistema?.id ?? null,
        instrumento_referencia: aviso.motivo === "instrumento-vencido" ? aviso.instrumento.referencia : null,
        vence_el: venceEl,
        umbral_dias: umbralDias,
        dia,
        // Se conserva lo mismo que el sistema conectado que lo originó (contrato 24.3.3).
        conservar_hasta: sistema?.conservarHasta ?? null,
      })
      // Uno por umbral o uno por día: con dos corridas a la vez, la segunda espera a la primera y no inserta nada.
      .onConflict((c) => c.doNothing())
      .returning("id")
      .executeTakeFirst();
    if (!insertado) return null;
    const comunes = { avisoId: insertado.id, empresaId: empresa, linea, venceEl, restanteDias };
    const emitido: AvisoDeLineaEmitido =
      aviso.motivo === "instrumento-vencido"
        ? {
            tipo: "licencia-vencida",
            datos: {
              ...comunes,
              sistemaId: aviso.sistema.id,
              tipoDeInstrumento: aviso.instrumento.tipo,
              referencia: aviso.instrumento.referencia,
            },
          }
        : {
            tipo: "linea-sin-sistema",
            datos: {
              ...comunes,
              motivo: aviso.motivo,
              sistemaId: aviso.sistema?.id ?? null,
              tomaDePosesion,
              umbralDias: aviso.umbralDias,
            },
          };
    await auditar<TablasDeStc>(trx, {
      actor: ACTOR_DE_AVISOS,
      accion: "crear",
      recurso: `stc.aviso-de-linea/${insertado.id}`,
      despues: emitido.datos,
    });
    if (emitido.tipo === "licencia-vencida") {
      await publicar(trx, { ...EVENTOS_DE_STC.licenciaVencida, datos: emitido.datos });
    } else {
      await publicar(trx, { ...EVENTOS_DE_STC.lineaSinSistema, datos: emitido.datos });
    }
    return emitido;
  });
}

/**
 * Emite los avisos que correspondan en `ahora` y todavía no se emitieron; devuelve los que emitió. La licencia vencida
 * se avisa en toda línea con un sistema cargado, de cualquier empresa (lo corre el sistema, no un usuario), como los
 * avisos de 90 y 30 días; la falta de un sistema que pueda operar, en las líneas de la concesión. Una línea que falla no
 * corta las demás: va a `alFallar` o, sin él, se lanza al final.
 */
export async function avisarLineasQueNoPuedenOperar(
  db: Db,
  concesion: ConcesionDeLosAvisos,
  ahora: Date,
  calendario: Calendario = calendarioAdministrativo(),
  alFallar?: AlFallarUnaLinea,
): Promise<AvisoDeLineaEmitido[]> {
  const { tomaDePosesion } = concesion;
  const dia = fechaCivilAR(ahora);
  const grupos = porLinea(await configuracionesConRenovaciones(db));
  const emitidos: AvisoDeLineaEmitido[] = [];
  const fallas = reunirFallas(alFallar);
  const emitirUno = async (empresa: string, linea: string, aviso: Aviso) => {
    const emitido = await emitir(db, { empresa, linea, dia, tomaDePosesion }, aviso);
    if (emitido) emitidos.push(emitido);
  };

  for (const { empresa, linea, configuraciones } of grupos) {
    await fallas.en({ aviso: "licencia-vencida", empresaId: empresa, linea }, async () => {
      const vencida = avisoDeLicenciaVencida(configuraciones, linea, ahora, calendario);
      if (vencida) await emitirUno(empresa, linea, vencida);
    });
  }
  for (const linea of new Set(concesion.lineas)) {
    await fallas.en({ aviso: "linea-sin-sistema", empresaId: concesion.empresa, linea }, async () => {
      const suyas = grupos.find((g) => g.empresa === concesion.empresa && g.linea === linea)?.configuraciones ?? [];
      for (const aviso of avisosSinSistema(suyas, linea, tomaDePosesion, ahora, calendario)) {
        await emitirUno(concesion.empresa, linea, aviso);
      }
    });
  }
  fallas.terminar();
  return emitidos;
}
