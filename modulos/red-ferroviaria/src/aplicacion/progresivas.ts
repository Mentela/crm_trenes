// Cambio de progresivas de un tramo (REQ-RED-003 y REQ-RED-033). En una sola transacción: bloquea la versión vigente,
// valida el cambio con el dominio (acto y fecha obligatorios; fundamento si es retroactivo), rechaza que el tramo pase
// a superponerse con otro del ramal o deje en los km viejos lo que tiene encima (`elementosEncima.ts`), registra el
// cambio, le pone la baja a la versión vigente, crea la nueva, corre con ella las capas de la vía
// (`corrimientoDeCapas.ts`), audita y publica `red-ferroviaria.progresivas-cambiadas`. Técnico 24.1.3: las progresivas
// son referenciales y la AC puede cambiarlas; la versión anterior se conserva para leer lo guardado antes con lo que regía su día (anexo IV 5).
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import { EVENTOS_DE_RED_FERROVIARIA, type ProgresivasDeVersion, type VersionDeTramo } from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import { pedidoEnCurso } from "../dominio/desafectacion.ts";
import { numeracionesDe } from "../dominio/numeraciones.ts";
import { type DatosDeCambioDeProgresivas, validarCambioDeProgresivas } from "../dominio/progresivas.ts";
import { buscarSuperpuesto, tramoSuperpuesto } from "../dominio/tramos.ts";
import { fechaCivilEnArgentina } from "../dominio/vigencia.ts";
import { bloquearSegmentosDelRamal, correrCapas } from "./corrimientoDeCapas.ts";
import { rechazarCruceDeLimite, traducirCruceDeLimite } from "./cruces.ts";
import { rechazarSiDejaAlgoColgado } from "./elementosEncima.ts";
import type { TablasDeEscritura } from "./escrituraDelUsuario.ts";
import { leerVersiones } from "./redALaFecha.ts";
import { type ContextoDeEscritura, describir, tramosDelRamal } from "./tramos.ts";

const RE_ID = /^\d{1,18}$/;

/** Tipo con que queda el cambio en `red_ferroviaria.cambios`. */
const TIPO_DE_CAMBIO = "progresivas";

const progresivas = (v: VersionDeTramo): ProgresivasDeVersion => ({
  versionId: v.versionId,
  kmDesde: v.kmDesde,
  kmHasta: v.kmHasta,
  vigenteDesde: v.vigenteDesde,
  vigenteHasta: v.vigenteHasta,
});

/**
 * Cambia las progresivas de un tramo desde una fecha, con el acto que lo ordena. Devuelve la versión nueva. Rechaza un
 * tramo que no existe (404), un cambio sin acto o sin su fecha, retroactivo sin fundamento, sobre una versión con baja
 * o que no cambia nada (`cambio-invalido`, 422), uno que haría superponer el tramo con otro (`tramo-superpuesto`, 409),
 * el que dejaría en los km viejos a un responsable, una estación, un paso a nivel o una obra de arte, o
 * que tiene una capa de la vía que no se puede correr con él (`tramo-con-elementos-encima`, 409, con la lista) y un tramo
 * con un pedido de desafectación sin respuesta (`pedido-en-curso`, 409; contrato 6.3.4).
 * «Hoy» (para decidir si es retroactivo) es la fecha de Argentina según `reloj`.
 */
export async function cambiarProgresivas<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeCambioDeProgresivas & { tramoId: string },
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<VersionDeTramo> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const tramoId = String(entrada?.tramoId ?? "");
  if (!RE_ID.test(tramoId)) throw noEncontrado("Tramo", tramoId);
  return enTransaccion(db as unknown as Kysely<TablasDeRedFerroviaria>, async (trx) => {
    // La última versión, bloqueada: un cambio en paralelo espera y después ve que esta ya tiene su baja.
    const [vigente] = await leerVersiones(trx, sql<boolean>`t.tramo_id = ${tramoId}::bigint`, {
      ultima: true,
      bloquear: true,
    });
    if (!vigente) throw noEncontrado("Tramo", tramoId);
    // Contrato 6.3.4: un tramo con un pedido de desafectación sin respuesta espera la del Concedente tal como se pidió;
    // con una versión nueva, la aprobación ya no podría ponerle la baja y el pedido quedaría sin responder (REQ-RED-032).
    // La afectación (6.2.1) no tiene pedido abierto: es un acto que da de alta el tramo en el momento.
    const { rows: abiertos } = await sql<{ pedido_id: string }>`
      select p.id::text as pedido_id
        from red_ferroviaria.tramos_de_pedidos_de_desafectacion tp
        join red_ferroviaria.pedidos_de_desafectacion p on p.id = tp.pedido_id
       where p.resultado is null and tp.tramo_id = ${tramoId}::bigint
       order by p.id
       limit 1`.execute(trx);
    if (abiertos[0]) {
      throw pedidoEnCurso(
        `El tramo ${tramoId} está en el pedido de desafectación ${abiertos[0].pedido_id}, sin respuesta: sus progresivas no se cambian hasta que el Concedente responda`,
      );
    }
    const { kmDesde, kmHasta, cambio } = validarCambioDeProgresivas(vigente, entrada, { autor: contexto.actor, hoy });

    // REQ-RED-001: con las progresivas nuevas el tramo tampoco se superpone con otro del ramal.
    const otros = (await tramosDelRamal(trx, vigente.ramal)).filter((t) => t.id !== vigente.versionId);
    const extension = { ramal: vigente.ramal, kmDesde, kmHasta, vigenteDesde: cambio.vigenteDesde, vigenteHasta: null };
    const superpuesto = buscarSuperpuesto(otros, extension);
    if (superpuesto) throw tramoSuperpuesto(`Con las progresivas nuevas se superpone con ${describir(superpuesto)}`);
    // REQ-RED-007: con las progresivas nuevas el tramo tampoco cruza un límite de la concesión.
    await rechazarCruceDeLimite(trx, extension, "Con las progresivas nuevas, el tramo");
    // REQ-RED-006 y contrato 7.2.10.2: nada de lo que va por ramal y km cambia de vía en silencio. Por la ruta, lo que se
    // carga o se corrige en la línea a la vez espera el candado del Acta de TdP (`corregir` y `cargar`): se ve acá o llega
    // después y ve el tramo ya corrido.
    const segmentos = await bloquearSegmentosDelRamal(trx, vigente.ramal);
    const corrimiento = { vigente, nueva: extension, linea: vigente.linea, segmentos };
    await rechazarSiDejaAlgoColgado(trx, { ...corrimiento, otros });

    const { id: cambioId } = await trx
      .insertInto("red_ferroviaria.cambios")
      .values({
        recurso: `tramo/${tramoId}`,
        tipo: TIPO_DE_CAMBIO,
        vigente_desde: cambio.vigenteDesde,
        acto: cambio.acto,
        acto_fecha: cambio.actoFecha,
        fundamento: cambio.fundamento,
        autor: cambio.autor,
        retroactivo: cambio.retroactivo,
      })
      .returning(sql<string>`id::text`.as("id"))
      .executeTakeFirstOrThrow();
    await trx
      .updateTable("red_ferroviaria.tramos")
      .set({ vigente_hasta: cambio.vigenteDesde })
      .where("id", "=", vigente.versionId)
      .execute();
    const versionId = await insertarVersion(trx, vigente.versionId, {
      kmDesde,
      kmHasta,
      cambioId,
      desde: cambio.vigenteDesde,
    });

    const nueva: VersionDeTramo = {
      ...vigente,
      versionId,
      kmDesde,
      kmHasta,
      vigenteDesde: cambio.vigenteDesde,
      vigenteHasta: null,
      cambio,
    };
    // REQ-RED-033: el cambio queda en la auditoría de la plataforma con la versión de antes y la de después.
    await auditar<TablasDeRedFerroviaria>(trx, {
      actor: contexto.actor,
      accion: "cambiar-progresivas",
      recurso: `red-ferroviaria.tramo/${tramoId}`,
      antes: vigente,
      despues: nueva,
    });
    await publicar(trx, {
      ...EVENTOS_DE_RED_FERROVIARIA.progresivasCambiadas,
      datos: {
        tramoId,
        linea: vigente.linea,
        ramal: vigente.ramal,
        anterior: progresivas({ ...vigente, vigenteHasta: cambio.vigenteDesde }),
        nueva: progresivas(nueva),
        cambio,
      },
    });
    await correrCapas(trx as unknown as Transaction<TablasDeEscritura>, {
      ...corrimiento,
      tramoId,
      cambio,
      cambioId,
      numeraciones: numeracionesDe([...otros, vigente]),
      hoy,
    });
    return nueva;
  });
}

/** Copia la versión anterior (línea, ramal, origen y tramo) con los km nuevos, desde la fecha del cambio. */
async function insertarVersion(
  trx: Transaction<TablasDeRedFerroviaria>,
  anteriorId: string,
  nueva: { kmDesde: number; kmHasta: number; cambioId: string; desde: string },
): Promise<string> {
  try {
    const { rows } = await sql<{ id: string }>`
      insert into red_ferroviaria.tramos (linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea, origen_pagina,
             origen_fila, origen_acto, origen_fecha, vigente_desde, tramo_id, cambio_id)
      select linea, ramal, ${nueva.kmDesde.toFixed(3)}::numeric, ${nueva.kmHasta.toFixed(3)}::numeric, origen_tipo,
             origen_linea, origen_pagina, origen_fila, origen_acto, origen_fecha, ${nueva.desde}::date, tramo_id,
             ${nueva.cambioId}::bigint
        from red_ferroviaria.tramos
       where id = ${anteriorId}::bigint
      returning id::text as id`.execute(trx);
    return (rows[0] as { id: string }).id;
  } catch (error) {
    // Otra alta o cambio del mismo ramal confirmó primero algo que se superpone: lo detecta la exclusión de la base.
    if ((error as { code?: unknown }).code === "23P01") {
      throw tramoSuperpuesto(
        "Con las progresivas nuevas se superpone con otro tramo del ramal cargado al mismo tiempo",
      );
    }
    throw traducirCruceDeLimite(error);
  }
}
