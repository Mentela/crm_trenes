// Desafectación y afectación de tramos (REQ-RED-032; contrato 6.2.1, 6.3.1 a 6.3.7 y 7.4.1; circular 5, C62).
//
// - `pedirDesafectacion`: registra la comunicación al Concedente con los tramos y las razones, y abre el reloj de 30
//   días corridos para su respuesta (6.3.4; si vence en un día inhábil, pasa al hábil siguiente, 1.2.1.15).
//   Rechaza los tramos con un pedido de Obra Adicional en curso (6.3.1) y los que ya tienen una baja.
// - `responderPedidoDeDesafectacion`: registra la respuesta; aprobada, cada tramo deja el alcance desde la fecha del
//   acto (le pone la baja a su versión vigente, con un cambio de tipo `desafectacion`, REQ-RED-033); el que ya tenía
//   una baja del Concedente (6.3.6 y 6.3.7) no se toca y queda como omitido, a la vista, en la respuesta.
// - `desafectarTramo`: la desafectación que dispone el Concedente por su cuenta (6.3.6 y 6.3.7), con su acto.
// - `afectarTramo`: el acto de afectación (6.2.1) da de alta un tramo desde la fecha del acto, con un cambio de tipo
//   `afectacion`.
// Cada escritura va en una transacción que audita y publica. La historia no se pierde: la versión del tramo conserva
// su vigencia y la red a una fecha anterior al acto lo sigue mostrando.
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { ErrorDeDominio, noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { Calendario } from "@crm/plazos";
import {
  type Conexion,
  EVENTOS_DE_RED_FERROVIARIA,
  type KmConcesionadosPorLinea,
  type PedidoDeDesafectacion,
  type RespuestaAlPedidoDeDesafectacion,
  type TramoDesafectado,
  type TramoOmitidoEnLaAprobacion,
  type VersionDeTramo,
} from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import {
  type DatosDeLaRespuesta,
  type DatosDelPedidoDeDesafectacion,
  type EstadoDelPedido,
  estadoDelPedido,
  type ObraAdicionalEnCurso,
  obraAdicionalEnCurso,
  obrasEnCursoSobre,
  pedidoEnCurso,
  pedidoInvalido,
  pedidoRespondido,
  type ResultadoDeLaRespuesta,
  tramoConProgresivasFuturas,
  validarPedidoDeDesafectacion,
  validarRespuestaAlPedido,
} from "../dominio/desafectacion.ts";
import { longitudDelTramo } from "../dominio/km.ts";
import { tramoSinVigencia } from "../dominio/situacion.ts";
import {
  type CambioConVigencia,
  cambioInvalido,
  type DatosDelCambio,
  esFechaCivil,
  type FechaCivil,
  fechaCivilEnArgentina,
  validarCambio,
  versionALaFecha,
} from "../dominio/vigencia.ts";
import { leerVersiones } from "./redALaFecha.ts";
import { type ContextoDeEscritura, registrarTramo } from "./tramos.ts";

const RE_ID = /^\d{1,18}$/;

type Tablas = TablasDeRedFerroviaria;

const fechaInvalida = () =>
  new ErrorDeDominio({
    codigo: "ubicacion-invalida",
    titulo: "Ubicación inválida",
    estado: 400,
    detalle: "fecha: la fecha va como AAAA-MM-DD",
    errores: [{ campo: "fecha", mensaje: "La fecha va como AAAA-MM-DD" }],
  });

const describirObra = (o: ObraAdicionalEnCurso) => `${o.obra} (ramal ${o.ramal}, km ${o.kmDesde} a ${o.kmHasta})`;

/**
 * Registra un pedido de desafectación de tramos ante el Concedente (contrato 6.3.1 a 6.3.4) y abre el reloj de 30 días
 * corridos para la respuesta; si el día 30 es inhábil, vence el Día Hábil siguiente (contrato 1.2.1.15) según
 * `opciones.calendario` (`calendarioAdministrativo` de @crm/plazos con los puentes y asuetos cargados; por omisión,
 * solo los feriados nacionales). Rechaza un pedido inválido o con tramos de más de una línea (`pedido-invalido`, 422), un
 * tramo que no existe (404), que no rige el día del pedido o que ya tiene una baja, aunque rija después del pedido
 * (`tramo-sin-vigencia`, 422), uno con progresivas nuevas que rigen después del día del pedido
 * (`tramo-con-progresivas-futuras`, 422), un tramo que comparte km con
 * una de las obras adicionales en curso informadas (`obra-adicional-en-curso`, 409) y uno que ya tiene otro pedido sin
 * respuesta (`pedido-en-curso`, 409; los tramos se bloquean, así dos pedidos en paralelo no pasan los dos).
 */
export async function pedirDesafectacion<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDelPedidoDeDesafectacion,
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
  opciones: { calendario?: Calendario } = {},
): Promise<PedidoDeDesafectacion> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const pedido = validarPedidoDeDesafectacion(entrada, { hoy, calendario: opciones.calendario });
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    const bloqueadas = await bloquearTramosEnOrden(trx, pedido.tramoIds);
    const tramos: VersionDeTramo[] = [];
    for (const [tramoId, versiones] of bloqueadas) {
      if (versiones.length === 0) throw noEncontrado("Tramo", tramoId);
      // Contrato 6.3.1 a 6.3.4: se pide la desafectación de un tramo del alcance. Uno que ya tiene su baja (el
      // Concedente lo desafectó por su cuenta, 6.3.6 y 6.3.7) no se pide, rija la baja antes o después del pedido.
      if (!versiones.some((v) => v.vigenteHasta === null)) {
        const baja = versiones
          .map((v) => v.vigenteHasta as string)
          .sort()
          .at(-1);
        throw tramoSinVigencia(`El tramo ${tramoId} ya tiene su baja desde el ${baja}: no se pide su desafectación`);
      }
      const vigente = versionALaFecha(versiones, pedido.pedidoEl);
      if (!vigente) throw tramoSinVigencia(`El tramo ${tramoId} no rige el ${pedido.pedidoEl}, día del pedido`);
      // Contrato 6.3.1 a 6.3.4: el pedido es sobre el tramo tal como rige. Con progresivas nuevas que empiezan después
      // del día del pedido, la aprobación ya no le podría poner la baja a esa versión y el pedido quedaría trabado.
      // Con varios cambios futuros encadenados se informa el último: es la fecha desde la que el pedido se acepta.
      const futura = versiones
        .filter((v) => v.vigenteDesde > pedido.pedidoEl)
        .reduce<VersionDeTramo | undefined>(
          (ultima, v) => (!ultima || v.vigenteDesde > ultima.vigenteDesde ? v : ultima),
          undefined,
        );
      if (futura) {
        throw tramoConProgresivasFuturas(
          `El tramo ${tramoId} tiene progresivas nuevas (km ${futura.kmDesde} a ${futura.kmHasta}) que rigen desde el ` +
            `${futura.vigenteDesde}, después del ${pedido.pedidoEl}, día del pedido: la desafectación se pide desde esa fecha`,
        );
      }
      tramos.push(vigente);
    }
    const lineas = [...new Set(tramos.map((t) => t.linea))];
    if (lineas.length > 1) {
      throw pedidoInvalido([
        {
          campo: "tramoIds",
          mensaje: `Un pedido es de una sola línea (contrato de concesión de cada línea); trae ${lineas.join(", ")}`,
        },
      ]);
    }
    // Contrato 6.3.1: no se pide la desafectación de un tramo con un pedido de Obra Adicional en curso.
    for (const tramo of tramos) {
      const obras = obrasEnCursoSobre(tramo, pedido.obrasAdicionalesEnCurso);
      if (obras.length > 0) {
        throw obraAdicionalEnCurso(
          `El tramo ${tramo.tramoId} (ramal ${tramo.ramal}, km ${tramo.kmDesde} a ${tramo.kmHasta}) tiene en curso ` +
            `${obras.map(describirObra).join("; ")} (contrato 6.3.1)`,
        );
      }
    }
    const { rows: abiertos } = await sql<{ tramo_id: string; pedido_id: string }>`
      select tp.tramo_id::text as tramo_id, p.id::text as pedido_id
        from red_ferroviaria.tramos_de_pedidos_de_desafectacion tp
        join red_ferroviaria.pedidos_de_desafectacion p on p.id = tp.pedido_id
       where p.resultado is null
         and tp.tramo_id = any(${pedido.tramoIds}::bigint[])
       order by tp.tramo_id
       limit 1`.execute(trx);
    const abierto = abiertos[0];
    if (abierto) {
      throw pedidoEnCurso(`El tramo ${abierto.tramo_id} ya está en el pedido ${abierto.pedido_id}, sin respuesta`);
    }

    const linea = lineas[0] as string;
    const { rows } = await sql<{ id: string }>`
      insert into red_ferroviaria.pedidos_de_desafectacion
             (linea, comunicacion, razones, pedido_el, vence_el, obras_informadas, autor)
      values (${linea}, ${pedido.comunicacion}, ${pedido.razones}, ${pedido.pedidoEl}::date, ${pedido.venceEl}::date,
              ${JSON.stringify(pedido.obrasAdicionalesEnCurso)}::jsonb, ${contexto.actor})
      returning id::text as id`.execute(trx);
    const pedidoId = (rows[0] as { id: string }).id;
    await sql`
      insert into red_ferroviaria.tramos_de_pedidos_de_desafectacion (pedido_id, tramo_id)
      select ${pedidoId}::bigint, unnest(${pedido.tramoIds}::bigint[])`.execute(trx);

    const registrado: PedidoDeDesafectacion = { pedidoId, linea, ...pedido, respuesta: null };
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "pedir-desafectacion",
      recurso: `red-ferroviaria.pedido-de-desafectacion/${pedidoId}`,
      despues: registrado,
    });
    const { respuesta: _, ...datos } = registrado;
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.desafectacionPedida, datos });
    return registrado;
  });
}

/** Orden ascendente por id numérico (bigint): `"9"` va antes que `"10"`, que como texto irían al revés. */
const porIdNumerico = (a: string, b: string) => {
  const x = BigInt(a);
  const y = BigInt(b);
  return x < y ? -1 : x > y ? 1 : 0;
};

/**
 * Bloquea las versiones de varios tramos y las devuelve por tramo, en el orden en que se bloquearon: ascendente por id
 * numérico, sin repetidos (un tramo sin versiones vuelve con la lista vacía). El orden se fija acá, donde se toman los
 * locks, y no depende de quien llama: dos transacciones que bloquean los mismos tramos los piden en el mismo orden y no
 * se interbloquean (PostgreSQL, «Explicit Locking», «Deadlocks», 13.3.4). Si se recorrieran tal como llegan, un pedido
 * con `[A, B]` y otro con `[B, A]` podrían quedar esperándose y terminar en `40P01` (deadlock_detected).
 */
export async function bloquearTramosEnOrden(
  trx: Transaction<Tablas>,
  tramoIds: readonly string[],
): Promise<Map<string, VersionDeTramo[]>> {
  const bloqueadas = new Map<string, VersionDeTramo[]>();
  for (const tramoId of [...new Set(tramoIds)].sort(porIdNumerico)) {
    bloqueadas.set(tramoId, await versionesBloqueadas(trx, tramoId));
  }
  return bloqueadas;
}

/**
 * Todas las versiones del tramo, bloqueadas: un pedido, una desafectación o un cambio de progresivas en paralelo espera.
 * Si al tomar el lock otra transacción ya había cerrado una versión y creado la siguiente (`cambiarProgresivas`), el
 * `select ... for update` en READ COMMITTED devuelve la vieja ya cerrada pero no ve la nueva: se vuelve a leer con una
 * lectura nueva hasta que el conjunto no cambie. Con todas las versiones bloqueadas, nadie puede agregar otra (hay que
 * bloquear la última para cerrarla), así que la última lectura es la que rige hasta el final de la transacción.
 */
async function versionesBloqueadas(trx: Transaction<Tablas>, tramoId: string): Promise<VersionDeTramo[]> {
  const delTramo = sql<boolean>`t.tramo_id = ${tramoId}::bigint`;
  let versiones = await leerVersiones(trx, delTramo, { bloquear: true });
  for (;;) {
    const releidas = await leerVersiones(trx, delTramo, { bloquear: true });
    const firma = (vs: VersionDeTramo[]) => vs.map((v) => `${v.versionId}:${v.vigenteHasta}`).join(",");
    if (firma(releidas) === firma(versiones)) return releidas;
    versiones = releidas;
  }
}

type FilaDePedido = {
  id: string;
  linea: string;
  comunicacion: string;
  razones: string;
  pedido_el: string;
  vence_el: string;
  obras_informadas: ObraAdicionalEnCurso[];
  resultado: ResultadoDeLaRespuesta | null;
  respuesta_acto: string | null;
  respuesta_acto_fecha: string | null;
  respuesta_fundamento: string | null;
  respuesta_vigente_desde: string | null;
  tramo_ids: string[];
};

const columnasDePedido = sql`
  p.id::text as id, p.linea, p.comunicacion, p.razones, p.pedido_el::text as pedido_el, p.vence_el::text as vence_el,
  p.obras_informadas, p.resultado, p.respuesta_acto, p.respuesta_acto_fecha::text as respuesta_acto_fecha,
  p.respuesta_fundamento, p.respuesta_vigente_desde::text as respuesta_vigente_desde,
  array(select tp.tramo_id::text from red_ferroviaria.tramos_de_pedidos_de_desafectacion tp
         where tp.pedido_id = p.id order by tp.tramo_id) as tramo_ids`;

function aPedido(f: FilaDePedido): PedidoDeDesafectacion {
  return {
    pedidoId: f.id,
    linea: f.linea,
    tramoIds: f.tramo_ids,
    comunicacion: f.comunicacion,
    razones: f.razones,
    pedidoEl: f.pedido_el,
    venceEl: f.vence_el,
    obrasAdicionalesEnCurso: f.obras_informadas,
    respuesta:
      f.resultado === null
        ? null
        : {
            resultado: f.resultado,
            acto: f.respuesta_acto as string,
            actoFecha: f.respuesta_acto_fecha as string,
            fundamento: f.respuesta_fundamento,
            vigenteDesde: f.respuesta_vigente_desde,
          },
  };
}

/**
 * Registra la respuesta del Concedente a un pedido (contrato 6.3.4) y detiene su reloj. Aprobada, cada tramo del pedido
 * deja el alcance desde la fecha del acto (o desde `vigenteDesde`), con su cambio de tipo `desafectacion`; rechazada,
 * el alcance no cambia. Rechaza un pedido que no existe (404), uno ya respondido (`pedido-respondido`, 409), una
 * respuesta inválida o anterior al pedido (`pedido-invalido`, 422), sin acto o retroactiva sin fundamento, y una
 * desafectación que rige desde el inicio de la versión vigente de un tramo o antes (`cambio-invalido`, 422). Todo o nada.
 */
export async function responderPedidoDeDesafectacion<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeLaRespuesta & { pedidoId: string },
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<PedidoDeDesafectacion> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const pedidoId = String(entrada?.pedidoId ?? "");
  if (!RE_ID.test(pedidoId)) throw noEncontrado("Pedido de desafectación", pedidoId);
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    const { rows } = await sql<FilaDePedido>`
      select ${columnasDePedido}
        from red_ferroviaria.pedidos_de_desafectacion p
       where p.id = ${pedidoId}::bigint
         for update of p`.execute(trx);
    const fila = rows[0];
    if (!fila) throw noEncontrado("Pedido de desafectación", pedidoId);
    const antes = aPedido(fila);
    if (antes.respuesta !== null) {
      throw pedidoRespondido(`El pedido ${pedidoId} ya se respondió (${antes.respuesta.resultado})`);
    }
    const validada = validarRespuestaAlPedido(entrada, { pedidoEl: antes.pedidoEl, autor: contexto.actor, hoy });
    const registrada: RespuestaAlPedidoDeDesafectacion = {
      resultado: validada.resultado,
      acto: validada.acto,
      actoFecha: validada.actoFecha,
      fundamento: validada.fundamento,
      vigenteDesde: validada.cambio?.vigenteDesde ?? null,
    };
    await sql`
      update red_ferroviaria.pedidos_de_desafectacion
         set resultado = ${registrada.resultado}, respuesta_acto = ${registrada.acto},
             respuesta_acto_fecha = ${registrada.actoFecha}::date, respuesta_fundamento = ${registrada.fundamento},
             respuesta_vigente_desde = ${registrada.vigenteDesde}::date, respuesta_autor = ${contexto.actor},
             respondido_en = now()
       where id = ${pedidoId}::bigint`.execute(trx);

    // Contrato 6.3.6 y 6.3.7: un tramo que el Concedente ya dio de baja por su cuenta no se toca (la baja ya rige),
    // pero la omisión queda explícita en la respuesta, en el evento y en la auditoría.
    const omitidos: TramoOmitidoEnLaAprobacion[] = [];
    if (validada.cambio) {
      // Los tramos se bloquean todos antes de tocar ninguno, en el orden de `bloquearTramosEnOrden` (contra el
      // interbloqueo con otro pedido, una desafectación o un cambio de progresivas), y se desafectan en ese orden.
      const bloqueados = await bloquearTramosEnOrden(trx, antes.tramoIds);
      for (const tramoId of bloqueados.keys()) {
        const resultado = await desafectarEn(trx, tramoId, validada.cambio, pedidoId, contexto, {
          omitirSiYaNoRige: true,
        });
        if ("omitido" in resultado) omitidos.push(resultado.omitido);
      }
    }
    const respuesta: RespuestaAlPedidoDeDesafectacion = omitidos.length > 0 ? { ...registrada, omitidos } : registrada;
    const despues: PedidoDeDesafectacion = { ...antes, respuesta };
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "responder-pedido-de-desafectacion",
      recurso: `red-ferroviaria.pedido-de-desafectacion/${pedidoId}`,
      antes,
      despues,
    });
    await publicar(trx, {
      ...EVENTOS_DE_RED_FERROVIARIA.desafectacionRespondida,
      datos: { pedidoId, linea: antes.linea, tramoIds: antes.tramoIds, respuesta },
    });
    return despues;
  });
}

/**
 * La desafectación que dispone el Concedente por su cuenta, sin pedido (contrato 6.3.6 y 6.3.7: un acto que transfiere
 * el dominio a un tercero). El tramo deja el alcance desde la fecha del acto (o `vigenteDesde`). Rechaza un tramo que
 * no existe (404) o que ya tiene su baja (`tramo-sin-vigencia`, 422) y un cambio sin acto, retroactivo sin fundamento o
 * que rige desde el inicio de la versión vigente o antes (`cambio-invalido`, 422).
 */
export async function desafectarTramo<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDelCambio & { tramoId: string },
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<TramoDesafectado> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const tramoId = String(entrada?.tramoId ?? "");
  if (!RE_ID.test(tramoId)) throw noEncontrado("Tramo", tramoId);
  const cambio = validarCambio(entrada, { autor: contexto.actor, hoy, exigirActo: true });
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    // Sin `omitirSiYaNoRige`, un tramo que ya no rige se rechaza: nunca vuelve omitido.
    const resultado = await desafectarEn(trx, tramoId, cambio, null, contexto);
    if (!("desafectado" in resultado)) throw new Error(`El tramo ${tramoId} se omitió sin pedirlo`);
    return resultado.desafectado;
  });
}

/**
 * Le pone la baja a la versión vigente del tramo desde la fecha del cambio, registra el cambio, audita y publica. Con
 * `omitirSiYaNoRige`, un tramo que ya tiene su baja (el Concedente lo desafectó por su cuenta mientras el pedido
 * esperaba, contrato 6.3.6 y 6.3.7) no se toca y vuelve como omitido, con la fecha de la baja y el acto que la
 * dispuso, sea la baja anterior o posterior a la fecha de la
 * aprobación: la respuesta aprobatoria se registra igual y el pedido no queda sin respuesta. La baja de una versión se
 * pone una sola vez (la base la protege), así que el tramo conserva la que dispuso el Concedente; la fecha de la
 * aprobación queda en la respuesta del pedido.
 */
async function desafectarEn(
  trx: Transaction<Tablas>,
  tramoId: string,
  cambio: CambioConVigencia,
  pedidoId: string | null,
  contexto: ContextoDeEscritura,
  opciones: { omitirSiYaNoRige?: boolean } = {},
): Promise<{ desafectado: TramoDesafectado } | { omitido: TramoOmitidoEnLaAprobacion }> {
  const [vigente] = await leerVersiones(trx, sql<boolean>`t.tramo_id = ${tramoId}::bigint`, {
    ultima: true,
    bloquear: true,
  });
  if (!vigente) throw noEncontrado("Tramo", tramoId);
  if (vigente.vigenteHasta !== null) {
    if (opciones.omitirSiYaNoRige) {
      const bajaEl = vigente.vigenteHasta;
      const { rows: actos } = await sql<{ acto: string | null }>`
        select acto from red_ferroviaria.cambios
         where recurso = ${`tramo/${tramoId}`} and tipo = 'desafectacion' and vigente_desde = ${bajaEl}::date
         order by id desc
         limit 1`.execute(trx);
      const acto = actos[0]?.acto ?? null;
      const detalle =
        `Tramo ${tramoId} ya dado de baja el ${bajaEl}` +
        `${acto === null ? "" : ` (${acto})`}: la aprobación no lo toca`;
      return { omitido: { tramoId, bajaEl, acto, detalle } };
    }
    throw tramoSinVigencia(`El tramo ${tramoId} ya dejó de regir el ${vigente.vigenteHasta}`);
  }
  if (cambio.vigenteDesde <= vigente.vigenteDesde) {
    throw cambioInvalido([
      {
        campo: "vigenteDesde",
        mensaje: `La desafectación del tramo ${tramoId} tiene que regir después del ${vigente.vigenteDesde}, inicio de su versión vigente`,
      },
    ]);
  }
  const { rows } = await sql<{ id: string }>`
    insert into red_ferroviaria.cambios (recurso, tipo, vigente_desde, acto, acto_fecha, fundamento, autor, retroactivo)
    values (${`tramo/${tramoId}`}, 'desafectacion', ${cambio.vigenteDesde}::date, ${cambio.acto},
            ${cambio.actoFecha}::date, ${cambio.fundamento}, ${cambio.autor}, ${cambio.retroactivo})
    returning id::text as id`.execute(trx);
  if (!rows[0]) throw new Error("No se registró el cambio de la desafectación");
  await trx
    .updateTable("red_ferroviaria.tramos")
    .set({ vigente_hasta: cambio.vigenteDesde })
    .where("id", "=", vigente.versionId)
    .execute();

  const { cambio: _, ...version } = vigente;
  const desafectado: TramoDesafectado = { ...version, vigenteHasta: cambio.vigenteDesde, pedidoId, cambio };
  // REQ-RED-033: el cambio queda en la auditoría con la versión de antes y la de después.
  await auditar<Tablas>(trx, {
    actor: contexto.actor,
    accion: "desafectar",
    recurso: `red-ferroviaria.tramo/${tramoId}`,
    antes: vigente,
    despues: desafectado,
  });
  await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.tramoDesafectado, datos: desafectado });
  return { desafectado };
}

export type DatosDeAfectacion = DatosDelCambio & { ramal: string; kmDesde: number | string; kmHasta: number | string };

/**
 * Un acto de afectación del Concedente (contrato 6.2.1; circular 5, C62) suma un tramo al alcance desde la fecha del
 * acto (o `vigenteDesde`, no anterior al acto), con su origen en el acto y un cambio de tipo `afectacion`. Valida como
 * `registrarTramo` (ramal en la red, sin superponerse ni cruzar un límite) y como un cambio de la red con el acto
 * obligatorio (`cambio-invalido`, 422).
 */
export async function afectarTramo<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeAfectacion,
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<VersionDeTramo> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const cambio = validarCambio(entrada, { autor: contexto.actor, hoy, exigirActo: true });
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    const tramo = await registrarTramo(
      trx,
      {
        ramal: entrada.ramal,
        kmDesde: entrada.kmDesde,
        kmHasta: entrada.kmHasta,
        origen: { tipo: "acto-de-afectacion", acto: cambio.acto as string, fecha: cambio.actoFecha as string },
        vigenteDesde: cambio.vigenteDesde,
      } as Parameters<typeof registrarTramo>[1],
      contexto,
    );
    await sql`
      insert into red_ferroviaria.cambios (recurso, tipo, vigente_desde, acto, acto_fecha, fundamento, autor, retroactivo)
      values (${`tramo/${tramo.tramoId}`}, 'afectacion', ${cambio.vigenteDesde}::date, ${cambio.acto},
              ${cambio.actoFecha}::date, ${cambio.fundamento}, ${cambio.autor}, ${cambio.retroactivo})`.execute(trx);
    return { ...tramo, versionId: tramo.tramoId, cambio };
  });
}

export type PedidoALaFecha = PedidoDeDesafectacion & {
  fecha: FechaCivil;
  /** El estado del reloj de la respuesta en `fecha` (contrato 6.3.4). */
  estado: EstadoDelPedido;
  /** Días que quedan hasta el vencimiento (negativo si venció); `null` si ya se respondió. */
  diasRestantes: number | null;
};

/**
 * Los pedidos de desafectación hechos hasta `fecha` (de una línea o de todas), del más nuevo al más viejo, con el estado
 * de su reloj ese día (REQ-RED-032): una respuesta cuenta desde la fecha de su acto. Con `estado`, solo los que están en
 * él (por ejemplo `vencido`: los que el Concedente no respondió en 30 días).
 */
export async function pedidosDeDesafectacion(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; linea?: string; estado?: EstadoDelPedido },
): Promise<PedidoALaFecha[]> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const { fecha } = consulta;
  const { rows } = await sql<FilaDePedido>`
    select ${columnasDePedido}
      from red_ferroviaria.pedidos_de_desafectacion p
     where p.pedido_el <= ${fecha}::date
       and ${consulta.linea === undefined ? sql`true` : sql`p.linea = ${consulta.linea}`}
     order by p.pedido_el desc, p.id desc`.execute(conexion);
  return rows
    .map((fila) => {
      const pedido = aPedido(fila);
      // A una fecha anterior al acto de la respuesta, el pedido seguía esperándola.
      const respuesta = pedido.respuesta !== null && pedido.respuesta.actoFecha <= fecha ? pedido.respuesta : null;
      const reloj = estadoDelPedido({ venceEl: pedido.venceEl, resultado: respuesta?.resultado ?? null }, fecha);
      return { ...pedido, respuesta, fecha, ...reloj };
    })
    .filter((p) => consulta.estado === undefined || p.estado === consulta.estado);
}

/**
 * Los km concesionados de cada línea a una fecha (REQ-RED-001 y REQ-RED-032): la cantidad de tramos del alcance que
 * rigen ese día y la suma de sus longitudes, a la milésima. Un tramo desafectado deja de contarse desde la fecha del
 * acto y uno afectado empieza a contarse desde la suya.
 */
export async function kmConcesionadosALaFecha(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; linea?: string },
): Promise<KmConcesionadosPorLinea[]> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const delaLinea = consulta.linea === undefined ? sql`true` : sql`t.linea = ${consulta.linea}`;
  const tramos = await leerVersiones(
    conexion,
    sql<boolean>`${delaLinea} and daterange(t.vigente_desde, t.vigente_hasta) @> ${consulta.fecha}::date`,
  );
  const porLinea = new Map<string, { tramos: number; metros: number }>();
  for (const t of tramos) {
    const suma = porLinea.get(t.linea) ?? { tramos: 0, metros: 0 };
    suma.tramos += 1;
    suma.metros += Math.round(longitudDelTramo(t) * 1000);
    porLinea.set(t.linea, suma);
  }
  return [...porLinea.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([linea, s]) => ({ linea, tramos: s.tramos, km: s.metros / 1000 }));
}
