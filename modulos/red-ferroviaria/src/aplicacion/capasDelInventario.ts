// Las capas de la vía que congela el Acta de TdP, por HTTP (T1-444; REQ-RED-008 a REQ-RED-011, REQ-RED-022 y REQ-RED-033;
// contrato 5.4.2 y 9.6.7): cargar un segmento, cargar aparte la Clase de Vía recibida (el anexo III no la trae), corregir
// un segmento y contar los km que se congelarían sin dato. Las dos importaciones van con las demás, en `cargaInicial.ts`.
//
// La clase recibida es lo que hay que mantener los dos primeros años (contrato 9.6.7; técnico 26.2.6): lo que no esté
// cargado y bien el día del acta queda así en el inventario congelado. Corregir también vale después; lo congelado no
// cambia, porque guarda su propia copia de la red.
import { auditar } from "@crm/auditoria";
import { sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { conflicto, noEncontrado } from "@crm/nucleo";
import {
  type Conexion,
  type DatosSegmentoDeCapaCorregido,
  EVENTOS_DE_RED_FERROVIARIA,
  type SegmentoDeCapaDeLaRed,
} from "../contratos.ts";
import { conLosQueFaltan } from "../dominio/activosLineales.ts";
import {
  buscarSegmentoSuperpuesto,
  type Capa,
  type ClaseDeVia,
  type DatosDeSegmentoDeCapa,
  kmFueraDelRamal,
  kmSinDatoDeCapa,
  type SegmentoDeCapa,
  segmentoInvalido,
  segmentoSuperpuesto,
  type ValorDeClase,
  type Via,
  validarSegmentoDeCapa,
} from "../dominio/capas.ts";
import {
  type CapaDelInventario,
  decidirCorreccionDeSegmento,
  esCapaDelInventario,
  exigirDatosDeLaCapa,
  type PedidoDeCorreccionDeSegmento,
  type VersionNueva,
} from "../dominio/correccionDeCapas.ts";
import { normalizarKm } from "../dominio/km.ts";
import {
  cambioInvalido,
  type DatosDelCambio,
  type FechaCivil,
  fechaCivilEnArgentina,
  validarCambio,
} from "../dominio/vigencia.ts";
import {
  bloquearCapasDelRamal,
  describirSegmento,
  insertarCambio,
  leerSegmentos,
  registrarSegmentoDeCapa,
  segmentoConcurrente,
  segmentosDeCapaALaFecha,
  versionesDelSegmento,
} from "./capas.ts";
import { candadoDeImportacion, cargar, ubicarRamal } from "./cargaInicial.ts";
import { corregir, hoyEnArgentina } from "./correcciones.ts";
import { contextoDe, type DependenciasDeEscritura, type TablasDeEscritura } from "./escrituraDelUsuario.ts";
import { tramosALaFecha } from "./redALaFecha.ts";

type Trx = Transaction<TablasDeEscritura>;

/** Un segmento como sale por HTTP: sin el autor del cambio, que es un dato personal y queda en la auditoría. */
export type SegmentoPublico = Omit<SegmentoDeCapaDeLaRed, "cambio"> & {
  cambio: Omit<SegmentoDeCapaDeLaRed["cambio"], "autor">;
};

export function segmentoSinAutor({ cambio, ...segmento }: SegmentoDeCapaDeLaRed): SegmentoPublico {
  const { autor: _autor, ...publico } = cambio;
  return { ...segmento, cambio: publico };
}

/** REQ-RED-003: las progresivas de un segmento caen en los tramos del ramal que rigen ese día (422 si no). */
async function exigirDentroDelRamal(
  trx: Trx,
  s: { ramal: string; kmDesde: number; kmHasta: number },
  fecha: FechaCivil,
): Promise<void> {
  const fuera = kmFueraDelRamal(await tramosALaFecha(trx, { fecha, ramal: s.ramal }), s);
  if (fuera === undefined) return;
  throw segmentoInvalido([
    {
      campo: fuera === s.kmDesde ? "kmDesde" : "kmHasta",
      mensaje: `El km ${fuera} no está en ningún tramo del ramal ${s.ramal} que rija el ${fecha}`,
    },
  ]);
}

// ---------------------------------------------------------------------------------------------------------------------
// Cargar

export type EntradaDeSegmento = Omit<DatosDelCambio, "vigenteDesde"> & {
  ramal: string;
  capa: CapaDelInventario;
  via?: Via;
  kmDesde: number | string;
  kmHasta: number | string;
  valor: Record<string, unknown>;
  vigenteDesde: FechaCivil;
};

/**
 * Carga un segmento de una de las cuatro capas, con el acto o el fundamento que lo respalda. La clase exigida pide el
 * acto de la AC (REQ-RED-009), y la recibida, su fundamento aunque haya acto: es la referencia del 9.6.7 y no sale de
 * ningún listado. De la superestructura, lo que imprime el listado de la línea y no vino queda «sin dato».
 */
export const cargarSegmentoDeCapa = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: EntradaDeSegmento,
): Promise<SegmentoPublico> =>
  cargar(
    deps,
    usuario,
    entrada,
    (trx) => ubicarRamal(trx, entrada.ramal),
    async (trx, contexto, reloj) => {
      const { linea } = await ubicarRamal(trx, entrada.ramal);
      exigirDatosDeLaCapa(entrada.capa, linea, entrada.valor);
      if (typeof entrada.valor.recibida === "string") exigirFundamentoDeLaRecibida(entrada.fundamento);
      const valor =
        entrada.capa === "clase"
          ? { recibida: null, actual: null, exigida: null, ...entrada.valor }
          : entrada.capa === "superestructura"
            ? conLosQueFaltan(linea, entrada.valor)
            : entrada.valor;
      const datos = { ...entrada, valor } as DatosDeSegmentoDeCapa & Omit<DatosDelCambio, "vigenteDesde">;
      const segmento = validarSegmentoDeCapa(datos);
      await exigirDentroDelRamal(trx, segmento, segmento.vigenteDesde);
      return segmentoSinAutor(await registrarSegmentoDeCapa(trx, datos, contexto, reloj));
    },
  );

function exigirFundamentoDeLaRecibida(fundamento: unknown): string {
  const texto = typeof fundamento === "string" ? fundamento.trim() : "";
  if (texto !== "") return texto;
  throw cambioInvalido([
    { campo: "fundamento", mensaje: "La clase recibida lleva su fundamento: de qué relevamiento o acta sale" },
  ]);
}

export type EntradaDeClaseRecibida = { versionId: string; recibida: ClaseDeVia; fundamento?: string | null };

/**
 * Carga la Clase de Vía recibida de un segmento que ya está, con su fundamento (contrato 9.6.7; técnico 26.2.6). Vale
 * desde el principio del segmento y no toca la actual ni la exigida. Una que ya está cargada se corrige, no se carga.
 */
export const cargarClaseRecibida = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: EntradaDeClaseRecibida,
): Promise<SegmentoCorregido> =>
  cargar(
    deps,
    usuario,
    entrada,
    (trx) => ubicarVersion(trx, entrada.versionId),
    async (trx, _contexto, reloj) => {
      const fundamento = exigirFundamentoDeLaRecibida(entrada.fundamento);
      const donde = await ubicarVersion(trx, entrada.versionId);
      if (donde.capa !== "clase") {
        throw segmentoInvalido([
          { campo: "versionId", mensaje: `Ese segmento es de ${donde.capa}, no de clase de vía` },
        ]);
      }
      const cargada = (await versionesDelSegmento(trx, donde)).find((v) => v.versionId === entrada.versionId);
      if (cargada && (cargada.valor as ValorDeClase).recibida !== null) {
        throw conflicto("El segmento ya tiene su clase recibida: si está mal, se corrige con `segmentos-de-capa`");
      }
      const pedido = {
        versionId: entrada.versionId,
        caso: "mal-cargado",
        valor: { recibida: entrada.recibida },
      } as const;
      return aplicar(trx, usuario, donde, pedido, {
        accion: "cargar-clase-de-via-recibida",
        motivo: fundamento,
        hoy: fechaCivilEnArgentina(reloj.ahora()),
      });
    },
  );

// ---------------------------------------------------------------------------------------------------------------------
// Corregir

type DondeEsta = { linea: string; ramal: string; segmentoId: string; capa: CapaDelInventario };

/** El segmento de una versión, valga o no todavía; si no existe, 404. */
async function ubicarVersion(trx: Trx, versionId: string): Promise<DondeEsta> {
  const { rows } = await sql<{ linea: string; ramal: string; segmento_id: string; capa: Capa }>`
    select linea, ramal, segmento_id::text as segmento_id, capa from red_ferroviaria.segmentos_de_capa
     where id = ${versionId}::bigint`.execute(trx);
  const fila = rows[0];
  // La intervención y el régimen no van en el inventario congelado y no tienen corrección por acá.
  if (!fila || !esCapaDelInventario(fila.capa)) throw noEncontrado("Segmento de una capa del inventario", versionId);
  return { linea: fila.linea, ramal: fila.ramal, segmentoId: fila.segmento_id, capa: fila.capa };
}

export type EntradaDeCorreccionDeSegmento = PedidoDeCorreccionDeSegmento & {
  motivo: string;
  acto?: string;
  actoFecha?: FechaCivil;
};

/** Lo corregido y las versiones con que queda el segmento, de la primera a la última. */
export type SegmentoCorregido = DatosSegmentoDeCapaCorregido & { versiones: SegmentoPublico[] };

/**
 * Corrige la vía, los km o los datos de un segmento de las cuatro capas. «mal-cargado» vale desde el principio del dato
 * equivocado y reemplaza las versiones que lo traían; «cambio», desde `vigenteDesde`. Ninguna versión se borra.
 */
export const corregirSegmentoDeCapa = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: EntradaDeCorreccionDeSegmento,
): Promise<SegmentoCorregido> =>
  corregir(
    deps,
    usuario,
    entrada,
    (trx) => ubicarVersion(trx, entrada.versionId),
    async (trx, donde, motivo) => {
      await candadoDeImportacion(donde.linea).execute(trx);
      const { motivo: _motivo, acto, actoFecha, ...pedido } = entrada;
      return aplicar(trx, usuario, donde, pedido, {
        accion: "corregir-segmento-de-capa",
        motivo,
        acto,
        actoFecha,
        hoy: hoyEnArgentina(deps),
      });
    },
  );

type Respaldo = { accion: string; motivo: string; acto?: string; actoFecha?: FechaCivil; hoy: FechaCivil };

/** Decide y guarda una corrección; se llama con los candados de la línea y de las importaciones tomados. */
async function aplicar(
  trx: Trx,
  usuario: Usuario,
  donde: DondeEsta,
  pedido: PedidoDeCorreccionDeSegmento,
  respaldo: Respaldo,
): Promise<SegmentoCorregido> {
  const { linea, ramal, segmentoId, capa } = donde;
  const { motivo, hoy } = respaldo;
  const { actor } = contextoDe(usuario);
  // Los candados que toman el alta de un segmento y `cambiarClaseDeVia`: la segunda ve lo que dejó la primera.
  await bloquearCapasDelRamal(trx, ramal);
  await sql`select id from red_ferroviaria.segmentos_de_capa where segmento_id = ${segmentoId}::bigint for update`.execute(
    trx,
  );
  const versiones = await versionesDelSegmento(trx, { segmentoId });
  if (!versiones.some((v) => v.versionId === pedido.versionId)) throw segmentoConcurrente(segmentoId);
  if (versiones.at(-1)?.vigenteHasta !== null) {
    throw cambioInvalido([{ campo: "versionId", mensaje: `El segmento ${segmentoId} está dado de baja` }]);
  }
  const plan = decidirCorreccionDeSegmento(versiones, pedido, { capa, linea });
  if (plan.exigeActo !== null && (respaldo.acto ?? "").trim() === "") {
    throw cambioInvalido([{ campo: "acto", mensaje: plan.exigeActo }]);
  }
  const respaldar = (vigenteDesde: FechaCivil) => {
    const { acto, actoFecha } = respaldo;
    const pedida = { vigenteDesde, acto, actoFecha, fundamento: motivo };
    return validarCambio(pedida, { autor: actor, hoy, exigirActo: plan.exigeActo !== null });
  };

  const corregidas = plan.nuevas.filter((n) => n.corregida);
  for (const nueva of corregidas) {
    respaldar(nueva.vigenteDesde);
    const segmento = validarSegmentoDeCapa({ ...nueva, capa, ramal } as unknown as DatosDeSegmentoDeCapa);
    if (nueva.cambiaKm) await exigirDentroDelRamal(trx, segmento, segmento.vigenteDesde);
    nueva.valor = segmento.valor as Record<string, unknown>;
  }
  // REQ-RED-008: tampoco una corrección encima dos segmentos de la misma capa y vía.
  const otros = (await leerSegmentos(trx, sql<boolean>`s.ramal = ${ramal} and s.capa = ${capa}`)).filter(
    (s) => s.segmentoId !== segmentoId,
  );
  for (const nueva of corregidas) {
    const otro = buscarSegmentoSuperpuesto(otros, { ...nueva, capa, ramal });
    if (otro) throw segmentoSuperpuesto(`Esos km ya tienen ${describirSegmento(otro)}`);
  }

  // Un cambio por versión que se agrega, cada uno con su vigencia (REQ-RED-033).
  const cambios = new Map<VersionNueva, string>();
  for (const nueva of corregidas) {
    const cambio = respaldar(nueva.vigenteDesde);
    cambios.set(nueva, await insertarCambio(trx, `segmento/${segmentoId}`, `correccion-de-${capa}`, cambio));
  }
  if (plan.reemplazadas.length > 0) {
    await sql`
      update red_ferroviaria.segmentos_de_capa set reemplazada_por = ${[...cambios.values()][0]}::bigint
       where id in (${sql.join(plan.reemplazadas.map((id) => sql`${id}::bigint`))})`.execute(trx);
  }
  if (plan.baja) {
    await sql`
      update red_ferroviaria.segmentos_de_capa set vigente_hasta = ${plan.baja.vigenteHasta}::date
       where id = ${plan.baja.versionId}::bigint`.execute(trx);
  }
  for (const nueva of plan.nuevas) await copiarVersion(trx, nueva, cambios.get(nueva) ?? null);

  const datos: DatosSegmentoDeCapaCorregido = {
    segmentoId,
    linea,
    ramal,
    capa,
    caso: pedido.caso,
    corregidos: plan.corregidos,
    acto: respaldo.acto?.trim() || null,
    actoFecha: respaldo.actoFecha ?? null,
    motivo,
  };
  const quedan = (await versionesDelSegmento(trx, { segmentoId })).map(segmentoSinAutor);
  await auditar<TablasDeEscritura>(trx, {
    actor,
    accion: respaldo.accion,
    recurso: `red-ferroviaria.segmento-de-capa/${segmentoId}`,
    antes: { versiones: versiones.map(segmentoSinAutor) },
    despues: { ...datos, versiones: quedan },
  });
  await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.segmentoDeCapaCorregido, datos });
  return { ...datos, versiones: quedan };
}

/** Agrega una versión copiada de otra: conserva la fila del anexo y, si no se corrigió, también su cambio. */
async function copiarVersion(trx: Trx, n: VersionNueva, cambioId: string | null): Promise<void> {
  await sql`
    insert into red_ferroviaria.segmentos_de_capa (segmento_id, linea, ramal, capa, via, km_desde, km_hasta, valor,
           fila_del_anexo_iii_id, fila_de_activos_lineales_id, cambio_id, vigente_desde, vigente_hasta)
    select segmento_id, linea, ramal, capa, ${n.via}, ${normalizarKm(n.kmDesde).toFixed(3)}::numeric,
           ${normalizarKm(n.kmHasta).toFixed(3)}::numeric, ${JSON.stringify(n.valor)}::jsonb, fila_del_anexo_iii_id,
           fila_de_activos_lineales_id, coalesce(${cambioId}::bigint, cambio_id), ${n.vigenteDesde}::date,
           ${n.vigenteHasta}::date
      from red_ferroviaria.segmentos_de_capa where id = ${n.versionId}::bigint`.execute(trx);
}

// ---------------------------------------------------------------------------------------------------------------------
// Lo que se congelaría sin dato

/**
 * Los km de una línea que el acta congelaría sin Clase de Vía recibida, sin velocidad y sin carga por eje (contrato
 * 5.4.2 y 9.6.7). Cuenta todos los tramos que rigen ese día, también los no operativos: se congelan igual.
 */
export async function kmSinDatoDeLasCapas(
  conexion: Conexion,
  { linea, fecha }: { linea: string; fecha: FechaCivil },
): Promise<{ kmDeClaseRecibida: number; kmDeVelocidad: number; kmDeCargaPorEje: number }> {
  const tramos = (await tramosALaFecha(conexion, { fecha })).filter((t) => t.linea === linea);
  const segmentos = await segmentosDeCapaALaFecha(conexion, {
    linea,
    fecha,
    capa: ["clase", "velocidad", "carga-por-eje"],
  });
  const deLa = (capa: SegmentoDeCapa["capa"]) => segmentos.filter((s) => s.capa === capa);
  return {
    kmDeClaseRecibida: kmSinDatoDeCapa(tramos, deLa("clase"), (s) => (s.valor as ValorDeClase).recibida !== null),
    kmDeVelocidad: kmSinDatoDeCapa(tramos, deLa("velocidad")),
    kmDeCargaPorEje: kmSinDatoDeCapa(tramos, deLa("carga-por-eje")),
  };
}
