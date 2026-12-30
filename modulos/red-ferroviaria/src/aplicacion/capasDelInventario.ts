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
  decidirInicioEnCadaNumeracion,
  esCapaDelInventario,
  exigirDatosDeLaCapa,
  type PedidoDeCorreccionDeSegmento,
  type VersionNueva,
} from "../dominio/correccionDeCapas.ts";
import { decidirCorreccionEnCadaNumeracion } from "../dominio/correccionTrasCorrer.ts";
import { normalizarKm } from "../dominio/km.ts";
import { enLaVia, type Numeraciones, tramosEn } from "../dominio/numeraciones.ts";
import { ubicarCorte } from "../dominio/particionDeSegmento.ts";
import { exigirFundamentoDelRtv, exigirRtv, type Rtv } from "../dominio/rtv.ts";
import { MARCA_DE_RESERVADO, sinNombreDeArchivo } from "../dominio/textosEnLaAuditoria.ts";
import {
  cambioInvalido,
  type DatosDelCambio,
  esFechaCivil,
  type FechaCivil,
  fechaCivilEnArgentina,
} from "../dominio/vigencia.ts";
import {
  bloquearCapasDelRamal,
  CORRECCION_DEL_INICIO,
  corrimientosDe,
  describirSegmento,
  leerSegmentos,
  loQueRegiaEn,
  numeracionesDelRamal,
  registrarSegmentoDeCapa,
  segmentoConcurrente,
  segmentosDeCapaALaFecha,
  versionesDelSegmento,
} from "./capas.ts";
import { candadoDeImportacion, cargar, ubicarRamal } from "./cargaInicial.ts";
import { corregir, hoyEnArgentina } from "./correcciones.ts";
import { type DecisionACargar, guardarAlcanceDeLaDecision, guardarDecisionDelRtv } from "./decisionesDelRtv.ts";
import {
  ahoraEn,
  contextoDe,
  type DependenciasDeEscritura,
  exigirMotivo,
  QUIEN_ESCRIBE_LAS_CAPAS,
  type TablasDeEscritura,
} from "./escrituraDelUsuario.ts";
import { type ConNumeracion, diaDeLosKm, exigirNumeracionLeida } from "./numeracionLeida.ts";
import { taparFundamentosDelRtv, vistaDelRtv } from "./quienVeAlRtv.ts";
import { tramosALaFecha } from "./redALaFecha.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";
import {
  conSuOrigen,
  copiarVersion,
  partirSegmento,
  type RespaldoDeLaEscritura,
  reemplazar,
  type SegmentoPublico,
  segmentoSinAutor,
} from "./versionesDeSegmento.ts";

export type { SegmentoPublico };

type Trx = Transaction<TablasDeEscritura>;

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

export type EntradaDeSegmento = Omit<DatosDelCambio, "vigenteDesde"> &
  ConNumeracion & {
    ramal: string;
    capa: CapaDelInventario;
    via?: Via;
    kmDesde: number | string;
    kmHasta: number | string;
    valor: Record<string, unknown>;
    vigenteDesde: FechaCivil;
    rtv?: Rtv;
  };

/**
 * Carga un segmento de una de las cuatro capas, con el acto o el fundamento que lo respalda. La clase exigida pide el
 * acto de la AC (REQ-RED-009), y la recibida, su fundamento aunque haya acto: es la referencia del 9.6.7 y no sale de
 * ningún listado. De la superestructura, lo que imprime el listado de la línea y no vino queda «sin dato». La velocidad y la
 * carga por eje llevan el RTV que las decide y su fundamento (REQ-RED-010); también las carga el subcontratista del ramal.
 */
export const cargarSegmentoDeCapa = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  { numeracion, rtv, ...entrada }: EntradaDeSegmento,
): Promise<SegmentoPublico> =>
  cargar(
    deps,
    usuario,
    { ...entrada, rtv },
    async (trx) => ({ ...(await ubicarRamal(trx, entrada.ramal)), capa: entrada.capa, km: async () => [entrada] }),
    async (trx, contexto, reloj) => {
      const { linea } = await ubicarRamal(trx, entrada.ramal);
      exigirDatosDeLaCapa(entrada.capa, linea, entrada.valor);
      const decide = conSuEmpresa(usuario, exigirRtv([entrada.capa], rtv));
      exigirFundamentoDelRtv(entrada.capa, entrada.fundamento);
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
      await exigirNumeracionLeida(trx, ramal, { numeracion }, vigenteDesde);
      const deEstaVia = enLaVia(await numeracionesDelRamal(trx, ramal), segmento, vigenteDesde);
      const acto = actoPorLoQueRegia(await loQueRegiaEn(trx, [ramal]), { ...segmento, enLaVia: deEstaVia });
      if (acto !== null && (entrada.acto ?? "").trim() === "") throw cambioInvalido([{ campo: "acto", mensaje: acto }]);
      const cargado = segmentoSinAutor(await registrarSegmentoDeCapa(trx, datos, contexto, reloj, decide));
      const [visto] = await comoLosVe(trx, deps, usuario, ramal, [cargado]);
      return visto as SegmentoPublico;
    },
    { quien: QUIEN_ESCRIBE_LAS_CAPAS },
  );

/** La empresa sale del usuario autenticado, nunca del pedido: es la que después ve la decisión (`quienVeAlRtv.ts`). */
const conSuEmpresa = ({ empresa }: Usuario, rtv: Rtv | undefined): DecisionACargar | undefined =>
  rtv && { ...rtv, empresa };

/** Lo que responde una escritura, con lo mismo a la vista que en las lecturas. */
const comoLosVe = async (
  trx: Trx,
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  ramal: string,
  versiones: readonly SegmentoPublico[],
): Promise<SegmentoPublico[]> => {
  const { empresaConcesionaria } = deps;
  const ver = await vistaDelRtv(trx, usuario, { ramal, hoy: hoyEnArgentina(deps), empresaConcesionaria });
  return taparFundamentosDelRtv(trx, ver, versiones);
};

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

/** `diaDeLosKm` de una versión. La que ya no vale se rechaza después (409 `segmento-concurrente`): da lo mismo qué día. */
async function diaDeLaVersion(trx: Trx, donde: DondeEsta, versionId: string, hoy: FechaCivil): Promise<FechaCivil> {
  const leida = (await versionesDelSegmento(trx, donde)).find((v) => v.versionId === versionId);
  return leida ? diaDeLosKm(trx, donde.ramal, leida, hoy) : hoy;
}

function exigirCapaDeClase({ capa }: DondeEsta): void {
  if (capa === "clase") return;
  throw segmentoInvalido([{ campo: "versionId", mensaje: `Ese segmento es de ${capa}, no de clase de vía` }]);
}

export type EntradaDeCorreccionDeSegmento = PedidoDeCorreccionDeSegmento &
  ConNumeracion & {
    motivo: string;
    acto?: string;
    actoFecha?: FechaCivil;
    rtv?: Rtv;
  };

/** Lo corregido y las versiones con que queda el segmento, de la primera a la última. */
export type SegmentoCorregido = DatosSegmentoDeCapaCorregido & { versiones: SegmentoPublico[] };

/**
 * Corrige la vía, los km o los datos de un segmento de las cuatro capas. «mal-cargado» vale desde el principio del dato
 * equivocado y reemplaza las versiones que lo traían; «cambio», desde `vigenteDesde`. Con `inicio`, lo que estaba mal
 * cargado es el día desde el que rige el segmento. Ninguna versión se borra. Con km, el pedido dice en qué numeración se
 * leyeron: si no es la del día en que se toman, o si después se corrió un tramo del ramal, 409 (T1-560).
 *
 * En la velocidad y la carga por eje, toda corrección lleva el RTV que la decide, con los dos casos y también si baja, si
 * corre los km o si cambia el inicio (REQ-RED-010; anexo IV 5.2). También las corrige el subcontratista del ramal.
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
    async (trx) => {
      const donde = await ubicarVersion(trx, entrada.versionId);
      return { ...donde, km: () => versionesDelSegmento(trx, donde) };
    },
    async (trx, donde, motivo) => {
      const { motivo: _motivo, acto, actoFecha, numeracion, rtv, ...pedido } = entrada;
      const decide = conSuEmpresa(usuario, exigirRtv([donde.capa], rtv));
      await candadoDeImportacion(donde.linea).execute(trx);
      if (pedido.kmDesde !== undefined || pedido.kmHasta !== undefined) {
        const { caso, vigenteDesde, versionId } = pedido;
        const suyo = caso === "cambio" ? vigenteDesde : undefined;
        const dia = suyo ?? (await diaDeLaVersion(trx, donde, versionId, hoyEnArgentina(deps)));
        await exigirNumeracionLeida(trx, donde.ramal, { numeracion }, dia);
      }
      exigirVigenciaHastaHoy(pedido.inicio, hoyEnArgentina(deps), { campo: "inicio" });
      const { versiones, ...datos } = await aplicar(trx, usuario, donde, pedido, {
        accion: "corregir-segmento-de-capa",
        motivo,
        acto,
        actoFecha,
        rtv: decide,
        hoy: hoyEnArgentina(deps),
        // Los km con que queda también tienen que ser de quien escribe: si no, extendería lo suyo a lo que mantiene otro.
        exigirSusKm: (nuevas) => {
          const lugar = { ...donde, km: async () => nuevas };
          return QUIEN_ESCRIBE_LAS_CAPAS.ahi(usuario, deps.empresaConcesionaria, lugar, ahoraEn(trx, deps));
        },
      });
      return { ...datos, versiones: await comoLosVe(trx, deps, usuario, donde.ramal, versiones) };
    },
    QUIEN_ESCRIBE_LAS_CAPAS,
  );

type Respaldo = RespaldoDeLaEscritura & { accion: string; rtv?: DecisionACargar };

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
  // Un segmento sin ninguna versión que valga se dio de baja por mal cargado (T1-514).
  if (versiones.length === 0) throw noEncontrado("Segmento de una capa del inventario", versionId);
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
  { exigirSusKm, ...respaldo }: Respaldo & { exigirSusKm?: (nuevas: readonly VersionNueva[]) => Promise<void> },
): Promise<SegmentoCorregido> {
  const { linea, ramal, segmentoId, capa } = donde;
  const { motivo, rtv } = respaldo;
  const { actor } = contextoDe(usuario);
  const versiones = await bloquearVersiones(trx, donde, pedido.versionId);
  const historia = await loQueRegiaEn(trx, [ramal]);
  const dicho = historia.filter((h) => h.capa === capa).map((h) => ({ ...h, ajeno: h.segmentoId !== segmentoId }));
  const n = await numeracionesDelRamal(trx, ramal);
  const conOrigen = await conSuOrigen(trx, segmentoId, versiones);
  const otros = (await leerSegmentos(trx, sql<boolean>`s.ramal = ${ramal} and s.capa = ${capa}`)).filter(
    (s) => s.segmentoId !== segmentoId,
  );
  // Los pasos que indica un 422 pasan por los mismos controles que lo que se guarda.
  const controlar = (ensayada: CorreccionDeSegmento) => {
    const corregidas = corregidasDe(ensayada, { capa, ramal }, n);
    exigirQueNoSeEncimen(corregidas, otros);
    return corregidas.some((c) => pideActoPorLoQueRegia(historia, n, c) !== null);
  };
  const plan = decidirCorreccionEnCadaNumeracion(n, conOrigen, pedido, { capa, linea }, dicho, respaldo.hoy, controlar);
  await exigirSusKm?.(plan.nuevas);
  await guardar(trx, actor, [{ segmentoId, versiones, plan }], new Map([[ramal, n]]), {
    ...respaldo,
    ...{ linea, ramal, recurso: `segmento/${segmentoId}` },
    tipo: pedido.inicio === undefined ? `correccion-de-${capa}` : CORRECCION_DEL_INICIO,
  });

  const datos: DatosSegmentoDeCapaCorregido = {
    segmentoId,
    linea,
    ramal,
    capa,
    caso: pedido.caso,
    corregidos: plan.corregidos,
    ...(plan.kmPorNumeracion && { kmPorNumeracion: plan.kmPorNumeracion }),
    ...(pedido.inicio !== undefined && plan.nuevas.length > 1 && { corrimientos: corrimientosDe(plan.nuevas) }),
    acto: respaldo.acto?.trim() || null,
    actoFecha: respaldo.actoFecha ?? null,
    motivo,
  };
  const quedan = (await versionesDelSegmento(trx, { segmentoId })).map(segmentoSinAutor);
  await auditarSinTextos(trx, {
    ...{ de: "cambioDelRtv", actor, linea },
    accion: respaldo.accion,
    recurso: `red-ferroviaria.segmento-de-capa/${segmentoId}`,
    antes: sinNombreDeArchivo({ versiones: versiones.map(segmentoSinAutor) }),
    despues: sinNombreDeArchivo({ ...datos, versiones: quedan, ...(rtv && { rtv }) }),
  });
  await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.segmentoDeCapaCorregido, datos: sinMotivoDelRtv(datos, rtv) });
  return { ...datos, versiones: quedan };
}

/**
 * Lo que se publica de una corrección: si la decidió un RTV, el motivo es su fundamento y no va. Un evento va a otros módulos y
 * pierde la regla de quién lo ve (`quienVeAlRtv.ts`; Ley 25.326, art. 4).
 */
const sinMotivoDelRtv = <D extends { motivo: string }>(datos: D, rtv: DecisionACargar | undefined): D =>
  rtv === undefined ? datos : { ...datos, motivo: MARCA_DE_RESERVADO };

type Corregida = SegmentoDeCapa & { nueva: VersionNueva };

/** Las versiones corregidas de un segmento: tienen que ser válidas y, cada día, con los km en un tramo (REQ-RED-003; 422). */
const corregidasDe = (
  plan: CorreccionDeSegmento,
  { capa, ramal }: Pick<SegmentoDeCapaDeLaRed, "capa" | "ramal">,
  n: Numeraciones,
  deInicio = false,
): Corregida[] =>
  plan.nuevas
    .filter((nueva) => nueva.corregida)
    .map((nueva) => {
      const segmento = validarSegmentoDeCapa({ ...nueva, capa, ramal } as unknown as DatosDeSegmentoDeCapa);
      const { vigenteDesde } = nueva;
      if (nueva.cambiaKm || deInicio) exigirDentroDelRamal(tramosEn(n, vigenteDesde), segmento, vigenteDesde);
      return { ...segmento, nueva };
    });

/** REQ-RED-008: tampoco una corrección encima dos segmentos de la misma capa y vía (409). */
function exigirQueNoSeEncimen(corregidas: readonly Corregida[], otros: readonly SegmentoDeCapaDeLaRed[]): void {
  for (const corregida of corregidas) {
    const otro = buscarSegmentoSuperpuesto(otros, corregida);
    if (otro) throw segmentoSuperpuesto(`Esos km ya tienen ${describirSegmento(otro)}`);
  }
}

/** Por qué una versión corregida pide el acto, por lo que se cargó alguna vez en esa vía; `null` si no. */
const pideActoPorLoQueRegia = (
  historia: Parameters<typeof actoPorLoQueRegia>[0],
  n: Numeraciones,
  corregida: Corregida,
): string | null =>
  actoPorLoQueRegia(historia, { ...corregida, enLaVia: enLaVia(n, corregida, corregida.vigenteDesde) });

type PlanDeSegmento = { segmentoId: string; versiones: SegmentoDeCapaDeLaRed[]; plan: CorreccionDeSegmento };

/**
 * Controla y guarda la corrección de uno o de varios segmentos: el acto si hace falta, los km dentro del ramal y que no
 * se encimen con los que no se corrigen. Se llama con los candados de los ramales tomados y las numeraciones de cada uno.
 */
async function guardar(
  trx: Trx,
  actor: string,
  planes: readonly PlanDeSegmento[],
  numeraciones: ReadonlyMap<string, Numeraciones>,
  respaldo: Omit<Respaldo, "accion"> & { recurso: string; tipo: string; linea: string; ramal: string | null },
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

  const propios = planes.map((p) => p.segmentoId);
  const deCada = planes.map(({ plan, versiones }) => ({ plan, era: versiones[0] as SegmentoDeCapaDeLaRed }));
  const ramales = [...new Set(deCada.map(({ era }) => era.ramal))];
  const capas = [...new Set(deCada.map(({ era }) => era.capa))];
  const enLosMismos = sql<boolean>`s.ramal in (${sql.join(ramales)}) and s.capa in (${sql.join(capas)})`;
  const otros = (await leerSegmentos(trx, enLosMismos)).filter((s) => !propios.includes(s.segmentoId));
  const delRamal = (ramal: string) => numeraciones.get(ramal) ?? [];
  const corregidas = deCada.flatMap(({ plan, era }) => corregidasDe(plan, era, delRamal(era.ramal), deInicio));
  exigirQueNoSeEncimen(corregidas, otros);
  for (const { nueva, valor } of corregidas) nueva.valor = valor as Record<string, unknown>;
  const historia = await loQueRegiaEn(trx, ramales);
  for (const c of corregidas) pedirActo(pideActoPorLoQueRegia(historia, delRamal(c.ramal), c));

  const cambios = await reemplazar(trx, actor, {
    ...respaldo,
    exigirActo,
    dias: corregidas.map((c) => c.vigenteDesde),
    reemplazadas: planes.flatMap((p) => p.plan.reemplazadas),
  });
  await guardarDecisionDelRtv(trx, cambios.values(), respaldo);
  for (const { plan, versiones } of respaldo.rtv === undefined ? [] : planes) {
    for (const nueva of plan.nuevas.filter((x) => x.corregida)) {
      const era = versiones.find((v) => v.versionId === nueva.versionId) as SegmentoDeCapaDeLaRed;
      const cambioId = cambios.get(nueva.vigenteDesde) as string;
      await guardarAlcanceDeLaDecision(trx, cambioId, delRamal(era.ramal), { era, nueva });
    }
  }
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

export type EntradaDeInicioDeImportacion = {
  importacionId: string;
  /** El día que quedó mal: se corrigen los segmentos de la importación que hoy empiezan ahí, y no los demás. */
  inicioAnterior: FechaCivil;
  inicio: FechaCivil;
  motivo: string;
  acto?: string;
  actoFecha?: FechaCivil;
  rtv?: Rtv;
};

/**
 * Corrige de una vez el día desde el que rigen los segmentos de una importación del anexo III o de los activos lineales
 * cargada con otra fecha (REQ-RED-033), también los de intervención. Entran todos o ninguno, con el motivo y, si alguno
 * trae la clase exigida, con el acto de la AC. Si alguno es de velocidad o de carga por eje, con el RTV (REQ-RED-010).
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
      const numeraciones = new Map<string, Numeraciones>();
      for (const { ramal } of ramales) numeraciones.set(ramal, await numeracionesDelRamal(trx, ramal));
      const porSegmento = new Map<string, SegmentoDeCapaDeLaRed[]>();
      for (const s of await leerSegmentos(trx, deLaImportacion)) {
        porSegmento.set(s.segmentoId, [...(porSegmento.get(s.segmentoId) ?? []), s]);
      }
      const planes = [...porSegmento].flatMap(([segmentoId, leidas]): PlanDeSegmento[] => {
        const versiones = leidas.sort((a, b) => (a.vigenteDesde < b.vigenteDesde ? -1 : 1));
        if (versiones[0]?.vigenteDesde !== inicioAnterior) return [];
        const n = numeraciones.get(versiones[0].ramal) ?? [];
        return [{ segmentoId, versiones, plan: decidirInicioEnCadaNumeracion(n, versiones, inicio) }];
      });
      if (planes.length === 0) {
        throw conflicto(`Ningún segmento de la importación ${importacionId} empieza el ${inicioAnterior}`);
      }
      const capas = planes.flatMap(({ versiones }) => versiones.map((v) => v.capa));
      const rtv = conSuEmpresa(usuario, exigirRtv(capas, entrada.rtv));
      await guardar(trx, actor, planes, numeraciones, {
        ...{ linea, ramal: null, rtv },
        motivo,
        acto,
        actoFecha,
        hoy,
        recurso: `importacion/${importacionId}`,
        tipo: CORRECCION_DEL_INICIO,
      });

      const corridos = planes
        .filter(({ plan }) => plan.nuevas.length > 1)
        .map(({ segmentoId, plan }) => ({ segmentoId, corrimientos: corrimientosDe(plan.nuevas) }));
      const datos: DatosInicioDeImportacionCorregido = {
        importacionId,
        linea,
        listado,
        inicioAnterior,
        inicio,
        segmentoIds: planes.map((p) => p.segmentoId),
        ...(corridos.length > 0 && { corridos }),
        acto: acto?.trim() || null,
        actoFecha: actoFecha ?? null,
        motivo,
      };
      await auditarSinTextos(trx, {
        ...{ de: "cambioDelRtv", actor, linea },
        accion: "corregir-inicio-de-importacion",
        recurso: `red-ferroviaria.importacion/${importacionId}`,
        antes: { reemplazadas: planes.flatMap((p) => p.plan.reemplazadas) },
        despues: { ...datos, ...(rtv && { rtv }) },
      });
      await publicar(trx, {
        ...EVENTOS_DE_RED_FERROVIARIA.inicioDeImportacionCorregido,
        datos: sinMotivoDelRtv(datos, rtv),
      });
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

// ---------------------------------------------------------------------------------------------------------------------
// Partir

export type EntradaDeParticion = ConNumeracion & { versionId: string; km: number | string; motivo?: string };

/** La partición y sus dos partes, con las versiones de cada una de la primera a la última. */
export type SegmentoPartido = DatosSegmentoDeCapaPartido & {
  partes: { segmentoId: string; versiones: SegmentoPublico[] }[];
};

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
      const hoy = fechaCivilEnArgentina(reloj.ahora());
      await exigirNumeracionLeida(trx, ramal, entrada, await diaDeLaVersion(trx, donde, entrada.versionId, hoy));
      const versiones = await bloquearVersiones(trx, donde, entrada.versionId);
      const n = await numeracionesDelRamal(trx, ramal);
      const corte = ubicarCorte(versiones, { versionId: entrada.versionId, km }, n, hoy);
      // REQ-RED-003: el corte pasa a ser una progresiva de las dos partes, y la vía entre dos tramos no es de ninguno.
      const exigirEnUnTramo = async (enEsosDias: number, fecha: FechaCivil) => {
        const tramos = await tramosALaFecha(trx, { fecha, ramal });
        if (kmFueraDelRamal(tramos, { kmDesde: enEsosDias, kmHasta: enEsosDias }) === undefined) return;
        const mensaje = `El km ${enEsosDias} no está en ningún tramo del ramal ${ramal} que rija el ${fecha}`;
        throw segmentoInvalido([{ campo: "km", mensaje }]);
      };
      await exigirEnUnTramo(km, corte.dia);
      const partido = await partirSegmento(trx, actor, segmentoId, { versiones, corte, n }, { motivo, hoy });
      const { segmentoNuevoId } = partido;
      for (const { vigenteDesde, km: enEsosDias } of partido.cortes) await exigirEnUnTramo(enEsosDias, vigenteDesde);
      const datos: DatosSegmentoDeCapaPartido = {
        segmentoId,
        segmentoNuevoId,
        linea,
        ramal,
        capa: "clase",
        km,
        ...(partido.cortes.some((c) => c.km !== km || c.invertido) && { cortes: partido.cortes }),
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
          antes: sinNombreDeArchivo(antes),
          despues: sinNombreDeArchivo({ ...datos, versiones: parte.versiones }),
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
