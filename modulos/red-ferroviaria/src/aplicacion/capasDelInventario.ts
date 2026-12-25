// Las capas de la vía que congela el Acta de TdP, por HTTP (T1-444; REQ-RED-008 a REQ-RED-011, REQ-RED-022 y REQ-RED-033;
// contrato 5.4.2 y 9.6.7): cargar un segmento, cargar aparte la Clase de Vía recibida (el anexo III no la trae), corregir
// un segmento, partir uno de clase (T1-468) y contar los km que se congelarían sin dato. Las dos importaciones van con las demás, en `cargaInicial.ts`.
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
  type DatosInicioDeImportacionCorregido,
  type DatosSegmentoDeCapaCorregido,
  type DatosSegmentoDeCapaPartido,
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
import { exigirVigenciaHastaHoy } from "../dominio/cargaInicial.ts";
import {
  actoPorLoQueRegia,
  type CapaDelInventario,
  type CorreccionDeSegmento,
  decidirCorreccionDeSegmento,
  decidirInicioDeSegmento,
  esCapaDelInventario,
  exigirDatosDeLaCapa,
  type PedidoDeCorreccionDeSegmento,
  type VersionNueva,
} from "../dominio/correccionDeCapas.ts";
import { normalizarKm } from "../dominio/km.ts";
import { decidirParticion } from "../dominio/particionDeSegmento.ts";
import {
  cambioInvalido,
  type DatosDelCambio,
  esFechaCivil,
  type FechaCivil,
  fechaCivilEnArgentina,
  validarCambio,
} from "../dominio/vigencia.ts";
import {
  bloquearCapasDelRamal,
  CORRECCION_DEL_INICIO,
  describirSegmento,
  insertarCambio,
  leerSegmentos,
  loQueRegiaEn,
  registrarSegmentoDeCapa,
  respaldosDeLaCopia,
  segmentoConcurrente,
  segmentosDeCapaALaFecha,
  versionesDelSegmento,
} from "./capas.ts";
import { candadoDeImportacion, cargar, ubicarRamal } from "./cargaInicial.ts";
import { corregir, hoyEnArgentina } from "./correcciones.ts";
import {
  contextoDe,
  type DependenciasDeEscritura,
  exigirMotivo,
  type TablasDeEscritura,
} from "./escrituraDelUsuario.ts";
import { tramosALaFecha, tramosPorRamal } from "./redALaFecha.ts";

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
function exigirDentroDelRamal(
  tramos: Parameters<typeof kmFueraDelRamal>[0],
  s: { ramal: string; kmDesde: number; kmHasta: number },
  fecha: FechaCivil,
): void {
  const fuera = kmFueraDelRamal(tramos, s);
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
      const { ramal, vigenteDesde } = segmento;
      exigirVigenciaHastaHoy(vigenteDesde, fechaCivilEnArgentina(reloj.ahora()), { que: "Un segmento" });
      exigirDentroDelRamal(await tramosALaFecha(trx, { fecha: vigenteDesde, ramal }), segmento, vigenteDesde);
      const acto = actoPorLoQueRegia(await loQueRegiaEn(trx, [ramal]), segmento);
      if (acto !== null && (entrada.acto ?? "").trim() === "") throw cambioInvalido([{ campo: "acto", mensaje: acto }]);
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
      exigirCapaDeClase(donde);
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

function exigirCapaDeClase({ capa }: DondeEsta): void {
  if (capa === "clase") return;
  throw segmentoInvalido([{ campo: "versionId", mensaje: `Ese segmento es de ${capa}, no de clase de vía` }]);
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
 * equivocado y reemplaza las versiones que lo traían; «cambio», desde `vigenteDesde`. Con `inicio`, lo que estaba mal
 * cargado es el día desde el que rige el segmento. Ninguna versión se borra.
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
      exigirVigenciaHastaHoy(pedido.inicio, hoyEnArgentina(deps), { campo: "inicio" });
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

/**
 * Las versiones de un segmento, bloqueadas hasta el fin de la transacción. Rechaza (409) si la que se leyó ya no vale y
 * (422) si el segmento está dado de baja.
 */
async function bloquearVersiones(
  trx: Trx,
  { ramal, segmentoId }: DondeEsta,
  versionId: string,
): Promise<SegmentoDeCapaDeLaRed[]> {
  // Los candados que toman el alta de un segmento y `cambiarClaseDeVia`: la segunda ve lo que dejó la primera.
  await bloquearCapasDelRamal(trx, ramal);
  await sql`select id from red_ferroviaria.segmentos_de_capa where segmento_id = ${segmentoId}::bigint for update`.execute(
    trx,
  );
  const versiones = await versionesDelSegmento(trx, { segmentoId });
  if (!versiones.some((v) => v.versionId === versionId)) throw segmentoConcurrente(segmentoId);
  if (versiones.at(-1)?.vigenteHasta !== null) {
    throw cambioInvalido([{ campo: "versionId", mensaje: `El segmento ${segmentoId} está dado de baja` }]);
  }
  return versiones;
}

/** Decide y guarda una corrección; se llama con los candados de la línea y de las importaciones tomados. */
async function aplicar(
  trx: Trx,
  usuario: Usuario,
  donde: DondeEsta,
  pedido: PedidoDeCorreccionDeSegmento,
  respaldo: Respaldo,
): Promise<SegmentoCorregido> {
  const { linea, ramal, segmentoId, capa } = donde;
  const { motivo } = respaldo;
  const { actor } = contextoDe(usuario);
  const versiones = await bloquearVersiones(trx, donde, pedido.versionId);
  const historia = await loQueRegiaEn(trx, [ramal]);
  const dicho = historia.filter((h) => h.capa === capa).map((h) => ({ ...h, ajeno: h.segmentoId !== segmentoId }));
  const plan = decidirCorreccionDeSegmento(versiones, pedido, { capa, linea }, dicho);
  await guardar(trx, actor, [{ segmentoId, versiones, plan }], {
    ...respaldo,
    recurso: `segmento/${segmentoId}`,
    tipo: pedido.inicio === undefined ? `correccion-de-${capa}` : CORRECCION_DEL_INICIO,
  });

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

type PlanDeSegmento = { segmentoId: string; versiones: SegmentoDeCapaDeLaRed[]; plan: CorreccionDeSegmento };

/**
 * Controla y guarda la corrección de uno o de varios segmentos: el acto si hace falta, los km dentro del ramal y que no
 * se encimen con los que no se corrigen. Se llama con los candados de los ramales tomados.
 */
async function guardar(
  trx: Trx,
  actor: string,
  planes: readonly PlanDeSegmento[],
  respaldo: Omit<Respaldo, "accion"> & { recurso: string; tipo: string },
): Promise<void> {
  const { acto } = respaldo;
  const deInicio = respaldo.tipo === CORRECCION_DEL_INICIO;
  const conActo = (acto ?? "").trim() !== "";
  let exigirActo = false;
  const pedirActo = (porQue: string | null) => {
    if (porQue === null) return;
    if (!conActo) throw cambioInvalido([{ campo: "acto", mensaje: porQue }]);
    exigirActo = true;
  };
  for (const { plan } of planes) pedirActo(plan.exigeActo);

  const tramos = new Map<FechaCivil, ReturnType<typeof tramosPorRamal>>();
  const corregidas: (SegmentoDeCapa & { nueva: VersionNueva })[] = [];
  for (const { plan, versiones } of planes) {
    for (const nueva of plan.nuevas.filter((n) => n.corregida)) {
      const era = versiones.find((v) => v.versionId === nueva.versionId) as SegmentoDeCapaDeLaRed;
      const { capa, ramal } = era;
      const segmento = validarSegmentoDeCapa({ ...nueva, capa, ramal } as unknown as DatosDeSegmentoDeCapa);
      nueva.valor = segmento.valor as Record<string, unknown>;
      if (nueva.cambiaKm || deInicio) {
        const delRamal = tramos.get(nueva.vigenteDesde) ?? tramosPorRamal(trx, nueva.vigenteDesde);
        tramos.set(nueva.vigenteDesde, delRamal);
        exigirDentroDelRamal(await delRamal(ramal), segmento, nueva.vigenteDesde);
      }
      corregidas.push({ ...segmento, nueva });
    }
  }

  // REQ-RED-008: tampoco una corrección encima dos segmentos de la misma capa y vía.
  const propios = planes.map((p) => p.segmentoId);
  const ramales = [...new Set(corregidas.map((c) => c.ramal))];
  const capas = [...new Set(corregidas.map((c) => c.capa))];
  const enLosMismos = sql<boolean>`s.ramal in (${sql.join(ramales)}) and s.capa in (${sql.join(capas)})`;
  const otros = (await leerSegmentos(trx, enLosMismos)).filter((s) => !propios.includes(s.segmentoId));
  for (const corregida of corregidas) {
    const otro = buscarSegmentoSuperpuesto(otros, corregida);
    if (otro) throw segmentoSuperpuesto(`Esos km ya tienen ${describirSegmento(otro)}`);
  }
  const historia = await loQueRegiaEn(trx, ramales);
  for (const corregida of corregidas) pedirActo(actoPorLoQueRegia(historia, corregida));

  const cambios = await reemplazar(trx, actor, {
    ...respaldo,
    exigirActo,
    dias: corregidas.map((c) => c.vigenteDesde),
    reemplazadas: planes.flatMap((p) => p.plan.reemplazadas),
  });
  for (const { plan } of planes) {
    if (plan.baja) {
      await sql`
        update red_ferroviaria.segmentos_de_capa set vigente_hasta = ${plan.baja.vigenteHasta}::date
         where id = ${plan.baja.versionId}::bigint`.execute(trx);
    }
    for (const nueva of plan.nuevas) {
      await copiarVersion(trx, nueva, cambios.get(nueva.vigenteDesde));
    }
  }
}

/**
 * Registra un cambio por cada día desde el que vale lo que se va a agregar, con su vigencia (REQ-RED-033), y marca con el
 * primero las versiones reemplazadas. Devuelve el cambio de cada día.
 */
async function reemplazar(
  trx: Trx,
  actor: string,
  pedido: Omit<Respaldo, "accion"> & {
    recurso: string;
    tipo: string;
    exigirActo: boolean;
    dias: readonly FechaCivil[];
    reemplazadas: readonly string[];
  },
): Promise<Map<FechaCivil, string>> {
  const { hoy, acto, actoFecha, motivo: fundamento, exigirActo, reemplazadas } = pedido;
  const cambios = new Map<FechaCivil, string>();
  for (const vigenteDesde of new Set(pedido.dias)) {
    const cambio = validarCambio({ vigenteDesde, acto, actoFecha, fundamento }, { autor: actor, hoy, exigirActo });
    cambios.set(vigenteDesde, await insertarCambio(trx, pedido.recurso, pedido.tipo, cambio));
  }
  if (reemplazadas.length > 0) {
    await sql`
      update red_ferroviaria.segmentos_de_capa set reemplazada_por = ${[...cambios.values()][0]}::bigint
       where id in (${sql.join(reemplazadas.map((id) => sql`${id}::bigint`))})`.execute(trx);
  }
  return cambios;
}

export type EntradaDeInicioDeImportacion = {
  importacionId: string;
  /** El día que quedó mal: se corrigen los segmentos de la importación que hoy empiezan ahí, y no los demás. */
  inicioAnterior: FechaCivil;
  inicio: FechaCivil;
  motivo: string;
  acto?: string;
  actoFecha?: FechaCivil;
};

/**
 * Corrige de una vez el día desde el que rigen los segmentos de una importación del anexo III o de los activos lineales
 * cargada con otra fecha (REQ-RED-033), también los de intervención. Entran todos o ninguno, con el motivo y, si alguno
 * trae la clase exigida, con el acto de la AC.
 */
export const corregirInicioDeImportacion = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: EntradaDeInicioDeImportacion,
): Promise<InicioDeImportacionCorregido> =>
  corregir(
    deps,
    usuario,
    entrada,
    (trx) => ubicarImportacionDeCapas(trx, entrada.importacionId),
    async (trx, { linea, listado }, motivo) => {
      const { importacionId, inicioAnterior, inicio, acto, actoFecha } = entrada;
      const { actor } = contextoDe(usuario);
      const hoy = hoyEnArgentina(deps);
      if (!esFechaCivil(inicio)) {
        throw cambioInvalido([{ campo: "inicio", mensaje: "La fecha va como AAAA-MM-DD" }]);
      }
      exigirVigenciaHastaHoy(inicio, hoy, { campo: "inicio" });
      await candadoDeImportacion(linea).execute(trx);
      const deLaImportacion = sql<boolean>`s.segmento_id in (
        select x.segmento_id from red_ferroviaria.segmentos_de_capa x
         where x.fila_del_anexo_iii_id in (
                 select id from red_ferroviaria.filas_del_anexo_iii where importacion_id = ${importacionId}::bigint)
            or x.fila_de_activos_lineales_id in (
                 select id from red_ferroviaria.filas_de_activos_lineales where importacion_id = ${importacionId}::bigint))`;
      const { rows: ramales } = await sql<{ ramal: string }>`
        select distinct s.ramal from red_ferroviaria.segmentos_de_capa s where ${deLaImportacion} order by 1`.execute(
        trx,
      );
      for (const { ramal } of ramales) await bloquearCapasDelRamal(trx, ramal);
      await sql`select s.id from red_ferroviaria.segmentos_de_capa s where ${deLaImportacion} order by s.id for update`.execute(
        trx,
      );
      const porSegmento = new Map<string, SegmentoDeCapaDeLaRed[]>();
      for (const s of await leerSegmentos(trx, deLaImportacion)) {
        porSegmento.set(s.segmentoId, [...(porSegmento.get(s.segmentoId) ?? []), s]);
      }
      const planes = [...porSegmento].flatMap(([segmentoId, leidas]): PlanDeSegmento[] => {
        const versiones = leidas.sort((a, b) => (a.vigenteDesde < b.vigenteDesde ? -1 : 1));
        if (versiones[0]?.vigenteDesde !== inicioAnterior) return [];
        return [{ segmentoId, versiones, plan: decidirInicioDeSegmento(versiones, inicio) }];
      });
      if (planes.length === 0) {
        throw conflicto(`Ningún segmento de la importación ${importacionId} empieza el ${inicioAnterior}`);
      }
      await guardar(trx, actor, planes, {
        motivo,
        acto,
        actoFecha,
        hoy,
        recurso: `importacion/${importacionId}`,
        tipo: CORRECCION_DEL_INICIO,
      });

      const datos: DatosInicioDeImportacionCorregido = {
        importacionId,
        linea,
        listado,
        inicioAnterior,
        inicio,
        segmentoIds: planes.map((p) => p.segmentoId),
        acto: acto?.trim() || null,
        actoFecha: actoFecha ?? null,
        motivo,
      };
      await auditar<TablasDeEscritura>(trx, {
        actor,
        accion: "corregir-inicio-de-importacion",
        recurso: `red-ferroviaria.importacion/${importacionId}`,
        antes: { reemplazadas: planes.flatMap((p) => p.plan.reemplazadas) },
        despues: datos,
      });
      await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.inicioDeImportacionCorregido, datos });
      const { segmentoIds, ...resto } = datos;
      return { ...resto, segmentos: segmentoIds.length };
    },
  );

/** Lo corregido, con cuántos segmentos cambiaron de inicio. */
export type InicioDeImportacionCorregido = Omit<DatosInicioDeImportacionCorregido, "segmentoIds"> & {
  segmentos: number;
};

/** La línea de una importación de capas; de otro listado, o si no existe, 404. Pide alcance sobre la línea entera. */
async function ubicarImportacionDeCapas(trx: Trx, id: string) {
  const { rows } = await sql<Pick<DatosInicioDeImportacionCorregido, "linea" | "listado">>`
    select linea, listado from red_ferroviaria.importaciones
     where id = ${id}::bigint and listado in ('anexo-iii', 'activos-lineales')`.execute(trx);
  if (!rows[0]) throw noEncontrado("Importación de capas de la vía", id);
  return rows[0];
}

/**
 * Agrega una versión copiada de otra: conserva la fila del anexo y, si no se corrigió, también su cambio. Si se corrigió,
 * los datos que no se tocaron conservan el acto o el fundamento que los respaldaba. Queda en el mismo segmento, salvo que
 * se diga otro: `null` empieza uno nuevo. Devuelve su id.
 */
async function copiarVersion(
  trx: Trx,
  n: VersionNueva,
  cambioDelDia: string | undefined,
  segmentoId?: string | null,
): Promise<string> {
  const cambioId = n.corregida ? (cambioDelDia as string) : null;
  const { campos, vigenteDesde } = n;
  const respaldos =
    cambioId === null ? sql`respaldos` : respaldosDeLaCopia(n.versionId, { campos, cambioId, vigenteDesde });
  const copia = sql<{ id: string }>`
    insert into red_ferroviaria.segmentos_de_capa (segmento_id, linea, ramal, capa, via, km_desde, km_hasta, valor,
           fila_del_anexo_iii_id, fila_de_activos_lineales_id, cambio_id, vigente_desde, vigente_hasta,
           respaldos)
    select ${segmentoId === undefined ? sql`segmento_id` : sql`${segmentoId}::bigint`}, linea, ramal, capa, ${n.via}, ${normalizarKm(n.kmDesde).toFixed(3)}::numeric,
           ${normalizarKm(n.kmHasta).toFixed(3)}::numeric, ${JSON.stringify(n.valor)}::jsonb, fila_del_anexo_iii_id,
           fila_de_activos_lineales_id, coalesce(${cambioId}::bigint, cambio_id), ${n.vigenteDesde}::date,
           ${n.vigenteHasta}::date, ${respaldos}
      from red_ferroviaria.segmentos_de_capa where id = ${n.versionId}::bigint
    returning id::text as id`;
  try {
    const { rows } = await copia.execute(trx);
    return (rows[0] as { id: string }).id;
  } catch (error) {
    // La base cuida lo mismo comparando con la versión que se reemplaza.
    if ((error as { constraint?: unknown }).constraint !== "clase_exigida_sin_acto") throw error;
    throw cambioInvalido([{ campo: "acto", mensaje: "La clase exigida no cambia sin un acto de la AC" }]);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Partir

export type EntradaDeParticion = { versionId: string; km: number | string; motivo?: string };

/** La partición y sus dos partes, con las versiones de cada una de la primera a la última. */
export type SegmentoPartido = DatosSegmentoDeCapaPartido & {
  partes: { segmentoId: string; versiones: SegmentoPublico[] }[];
};

/** El tipo de cambio que mira la base: solo con él dos partes cubren a la vez una versión reemplazada (migración 0023). */
const PARTICION_DE_SEGMENTO = "particion-de-segmento";

/**
 * Parte un segmento de clase de vía en un km, para que cada parte tenga después su clase recibida (T1-468; REQ-RED-009).
 * Se parten todas sus versiones, y cada parte conserva la recibida, la actual, la exigida, su vigencia y lo que respalda
 * cada una. No pide un acto porque no cambia la exigida de ningún km (contrato 9.6.7); correr después el corte sí lo pide.
 *
 * Solo hasta el Acta de TdP (409 después): el inventario congelado se compara elemento por elemento, por su id, y los km de
 * la parte nueva quedarían afuera de esa comparación, que es la defensa del concesionario (contrato 5.4.2 y 9.6.7).
 */
export const partirSegmentoDeClase = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: EntradaDeParticion,
): Promise<SegmentoPartido> =>
  cargar(
    deps,
    usuario,
    entrada,
    (trx) => ubicarVersion(trx, entrada.versionId),
    async (trx, { actor }, reloj) => {
      const motivo = exigirMotivo(entrada.motivo);
      const km = normalizarKm(entrada.km);
      const donde = await ubicarVersion(trx, entrada.versionId);
      exigirCapaDeClase(donde);
      const { linea, ramal, segmentoId } = donde;
      const versiones = await bloquearVersiones(trx, donde, entrada.versionId);
      const { reemplazadas, primera, segunda } = decidirParticion(versiones, { versionId: entrada.versionId, km });
      for (const { vigenteDesde: fecha } of primera) {
        // REQ-RED-003: el corte pasa a ser una progresiva de las dos partes.
        if (kmFueraDelRamal(await tramosALaFecha(trx, { fecha, ramal }), { kmDesde: km, kmHasta: km }) === undefined) {
          continue;
        }
        const mensaje = `El km ${km} no está en ningún tramo del ramal ${ramal} que rija el ${fecha}`;
        throw segmentoInvalido([{ campo: "km", mensaje }]);
      }

      const cambios = await reemplazar(trx, actor, {
        motivo,
        hoy: fechaCivilEnArgentina(reloj.ahora()),
        recurso: `segmento/${segmentoId}`,
        tipo: PARTICION_DE_SEGMENTO,
        exigirActo: false,
        dias: primera.map((v) => v.vigenteDesde),
        reemplazadas,
      });
      for (const v of primera) await copiarVersion(trx, v, cambios.get(v.vigenteDesde));
      let segmentoNuevoId: string | null = null;
      for (const v of segunda) {
        const id = await copiarVersion(trx, v, cambios.get(v.vigenteDesde), segmentoNuevoId);
        segmentoNuevoId ??= id;
      }

      const datos: DatosSegmentoDeCapaPartido = {
        segmentoId,
        segmentoNuevoId: segmentoNuevoId as string,
        linea,
        ramal,
        capa: "clase",
        km,
        motivo,
      };
      const partes: SegmentoPartido["partes"] = [];
      for (const id of [datos.segmentoId, datos.segmentoNuevoId]) {
        const quedan = await versionesDelSegmento(trx, { segmentoId: id });
        partes.push({ segmentoId: id, versiones: quedan.map(segmentoSinAutor) });
      }
      // Un registro por segmento: el de la parte nueva dice de cuál salió.
      const antes = { segmentoId, versiones: versiones.map(segmentoSinAutor) };
      for (const parte of partes) {
        await auditar<TablasDeEscritura>(trx, {
          actor,
          accion: "partir-segmento-de-clase",
          recurso: `red-ferroviaria.segmento-de-capa/${parte.segmentoId}`,
          antes,
          despues: { ...datos, versiones: parte.versiones },
        });
      }
      await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.segmentoDeCapaPartido, datos });
      return { ...datos, partes };
    },
  );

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
