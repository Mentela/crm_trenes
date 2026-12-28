// Corregir un segmento de las capas de la vía que congela el Acta de TdP (T1-444; REQ-RED-008 a REQ-RED-011 y
// REQ-RED-033). Reglas puras, sin base.
//
// Los mismos dos casos que en un paso a nivel (`datosDePaso.ts`). «Estaba mal cargado»: el dato nunca fue ese, y el
// correcto vale desde el principio del equivocado. «Cambió tal día»: el de antes era cierto y rige hasta ese día. Un
// segmento guarda una versión entera por cada cambio de cualquiera de sus datos, así que cada dato se sigue por separado:
// corregir la clase recibida la corrige en todas las versiones seguidas que la traían igual, aunque en el medio haya
// cambiado la clase actual.
import { conflicto } from "@crm/nucleo";
import { camposImpresos } from "./activosLineales.ts";
import { type Capa, esCampoSinDato, seCruzanLasVias, segmentoInvalido, type Via } from "./capas.ts";
import type { CasoDeCorreccion } from "./datosDePaso.ts";
import { extremosPorNumeracion, seguirCorreccion } from "./extremosDeSegmentos.ts";
import { CAPAS_DEL_INVENTARIO } from "./inventarioDeInicio.ts";
import { extremosEnMetros, normalizarKm } from "./km.ts";
import {
  type CampoDeKm,
  diaDeLectura,
  enLaVia,
  extremosEn,
  type KmDeUnosDias,
  llevarSeguido,
  type Numeraciones,
  seCorrio,
} from "./numeraciones.ts";
import { cambioInvalido, type ErrorDeCampo, esFechaCivil, type FechaCivil, rigeEn } from "./vigencia.ts";

/** Una de las capas que congela el Acta de TdP: las que se cargan y se corrigen por HTTP. */
export type CapaDelInventario = (typeof CAPAS_DEL_INVENTARIO)[number];

export const esCapaDelInventario = (capa: Capa): capa is CapaDelInventario =>
  (CAPAS_DEL_INVENTARIO as readonly Capa[]).includes(capa);

type Valor = Readonly<Record<string, unknown>>;

/** Lo que mira la corrección de una versión de un segmento. */
export type VersionDeSegmento = {
  versionId: string;
  via: Via;
  kmDesde: number;
  kmHasta: number;
  valor: Valor;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
  /** Qué vía es, si el ramal cambió de numeración (`enLaVia`): si falta, se comparan los km como están. */
  enLaVia?: Metros[];
  /**
   * Hasta dónde llega la corrección de cada extremo, si el ramal cambió de numeración (`seguirCorreccion`): dos versiones
   * seguidas tienen el mismo si le llega a las dos, tengan el número que tengan. Si falta, se comparan los números.
   */
  puntas?: Readonly<Record<CampoDeKm, number>>;
};

type Metros = readonly [desde: number, hasta: number];

/** Los datos que trae cada capa. Uno que no es de la capa se rechaza: no se descarta en silencio (contrato 5.2.7). */
function errorDeNombres(capa: CapaDelInventario, linea: string, valor: Valor): ErrorDeCampo[] {
  const admitidos: Record<CapaDelInventario, readonly string[]> = {
    clase: ["recibida", "actual", "exigida"],
    velocidad: ["kmPorHora"],
    "carga-por-eje": ["toneladas"],
    superestructura: camposImpresos(linea),
  };
  return Object.keys(valor)
    .filter((campo) => !admitidos[capa].includes(campo))
    .map((campo) => ({
      campo: `valor/${campo}`,
      mensaje: `«${campo}» no es un dato de la capa ${capa} en ${linea}: van ${admitidos[capa].join(", ")}`,
    }));
}

/** Rechaza (422) un valor con un dato que la capa no tiene. */
export function exigirDatosDeLaCapa(capa: CapaDelInventario, linea: string, valor: Valor): void {
  const errores = errorDeNombres(capa, linea, valor);
  if (errores.length > 0) throw segmentoInvalido(errores);
}

export type PedidoDeCorreccionDeSegmento = {
  /** La versión que se leyó. Si ya no vale, alguien la corrigió antes. */
  versionId: string;
  caso: CasoDeCorreccion;
  /** Con «cambio», el día desde el que vale. */
  vigenteDesde?: FechaCivil;
  via?: Via;
  kmDesde?: number | string;
  kmHasta?: number | string;
  /** Solo los datos que se corrigen; los demás quedan como estaban. */
  valor?: Valor;
  /** Con «mal cargado» y solo: el día desde el que rige de verdad el segmento, si la fecha de inicio estaba mal. */
  inicio?: FechaCivil;
};

/** Un dato corregido, con lo que decía y los días en que vale el nuevo; `null` es «sin dato». */
export type DatoDeSegmentoCorregido = {
  /** `via`, `kmDesde`, `kmHasta`, `inicio` o `valor/<dato>`. */
  campo: string;
  anterior: unknown;
  valor: unknown;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
};

/** Una versión que se agrega, copiada de `versionId`; con `corregida: false` son los días que no cambian. */
export type VersionNueva = VersionDeSegmento & {
  corregida: boolean;
  /** Los datos corregidos, por campo: los demás siguen con el acto o el fundamento que ya tenían. */
  campos: string[];
  cambiaKm: boolean;
};

export type CorreccionDeSegmento = {
  corregidos: DatoDeSegmentoCorregido[];
  /** La última versión, si alcanza con ponerle la baja. */
  baja: { versionId: string; vigenteHasta: FechaCivil } | null;
  /** Las que quedan reemplazadas porque estaban mal cargadas, o porque el cambio cae en una que ya tenía su baja. */
  reemplazadas: string[];
  nuevas: VersionNueva[];
  /** Por qué hace falta el acto de la AC o la autorización; `null` si alcanza con el motivo. */
  exigeActo: string | null;
  /** Los extremos corregidos, con el número de cada numeración: solo si `corregidos` no los dice todos (T1-517). */
  kmPorNumeracion?: DatoDeSegmentoCorregido[];
};

/** El mismo dato da el mismo texto; `null` y lo que no está son «sin dato». */
const comoTexto = (valor: unknown) =>
  esCampoSinDato(valor) ? `sin dato: ${valor.texto}` : JSON.stringify(valor ?? null);

type Pieza = VersionNueva;

const leerDato = (p: VersionDeSegmento, campo: string): unknown =>
  campo.startsWith("valor/") ? (p.valor[campo.slice("valor/".length)] ?? null) : p[campo as "via" | "kmDesde"];

const esCampoDeKm = (campo: string): campo is CampoDeKm => campo === "kmDesde" || campo === "kmHasta";

/** Dicen lo mismo en ese campo; en un extremo, si terminan en el mismo punto de la vía (técnico 24.1.3). */
const dicenLoMismo = (a: VersionDeSegmento, b: VersionDeSegmento, campo: string): boolean =>
  esCampoDeKm(campo) && a.puntas && b.puntas
    ? a.puntas[campo] === b.puntas[campo]
    : comoTexto(leerDato(a, campo)) === comoTexto(leerDato(b, campo));

function conDato(p: Pieza, campo: string, valor: unknown): Pieza {
  const corregida = { ...p, corregida: true, campos: [...p.campos, campo] };
  return campo.startsWith("valor/")
    ? { ...corregida, valor: { ...p.valor, [campo.slice("valor/".length)]: valor } }
    : { ...corregida, cambiaKm: p.cambiaKm || campo !== "via", [campo]: valor };
}

/** Los datos pedidos, por campo. Rechaza (422) un pedido vacío, con fechas que no van con el caso o con datos ajenos. */
function validarPedido(
  pedido: PedidoDeCorreccionDeSegmento,
  { capa, linea }: { capa: CapaDelInventario; linea: string },
): [campo: string, valor: unknown][] {
  const { caso, vigenteDesde } = pedido;
  const errores: ErrorDeCampo[] = [];
  if (caso === "cambio" && vigenteDesde === undefined) {
    errores.push({
      campo: "vigenteDesde",
      mensaje: "Indicá qué día cambió; si nunca fue ese valor, es «mal-cargado»",
    });
  } else if (caso === "mal-cargado" && vigenteDesde !== undefined) {
    errores.push({
      campo: "vigenteDesde",
      mensaje:
        "Lo mal cargado se corrige desde el principio, sin fecha; si cambió ese día, es «cambio», y si lo que está mal es " +
        "la fecha de inicio, va en `inicio`",
    });
  } else if (vigenteDesde !== undefined && !esFechaCivil(vigenteDesde)) {
    errores.push({ campo: "vigenteDesde", mensaje: "La fecha va como AAAA-MM-DD" });
  }
  // Contrato 9.6.7 y técnico 26.2.6: la recibida es la del inventario inicial, un hecho de un día; la que cambia después
  // es la actual.
  if (caso === "cambio" && pedido.valor?.recibida !== undefined) {
    errores.push({
      campo: "valor/recibida",
      mensaje: "La clase recibida no cambia con el tiempo: si está mal, es «mal-cargado»; lo que cambia es la actual",
    });
  }
  if (errores.length > 0) throw cambioInvalido(errores);
  exigirDatosDeLaCapa(capa, linea, pedido.valor ?? {});
  const datos: [string, unknown][] = [];
  if (pedido.via !== undefined) datos.push(["via", pedido.via]);
  if (pedido.kmDesde !== undefined) datos.push(["kmDesde", normalizarKm(pedido.kmDesde, "kmDesde")]);
  if (pedido.kmHasta !== undefined) datos.push(["kmHasta", normalizarKm(pedido.kmHasta, "kmHasta")]);
  for (const [campo, valor] of Object.entries(pedido.valor ?? {})) {
    datos.push([`valor/${campo}`, capa === "superestructura" && typeof valor === "string" ? valor.trim() : valor]);
  }
  if (datos.length === 0) {
    throw segmentoInvalido([
      { campo: "valor", mensaje: "Indicá qué se corrige: la vía, los km o los datos de la capa" },
    ]);
  }
  return datos;
}

const SIN_BAJA = "9999-12-31";

type Extension = Pick<VersionDeSegmento, "via" | "kmDesde" | "kmHasta" | "enLaVia">;

/** La vía que ocupa, en pedazos que se pueden comparar entre dos días aunque el ramal haya cambiado de numeración. */
const metrosDe = (e: Extension): readonly Metros[] => e.enLaVia ?? [extremosEnMetros(e)];

/** Los km y la vía de `a` están todos en `b`; dar vuelta el desde y el hasta no cambia qué km son. */
function cabeEn(a: Extension, b: Extension): boolean {
  const deB = metrosDe(b);
  return (
    metrosDe(a).every(([desde, hasta]) => deB.some((m) => m[0] <= desde && hasta <= m[1])) &&
    (b.via === "unica" || a.via === b.via)
  );
}

/** La velocidad o la carga por eje de un valor, que son las que no suben sin autorización (anexo IV 5.2). */
const loQueNoSube = (valor: Valor): number | null => {
  const dato = valor.kmPorHora ?? valor.toneladas;
  return typeof dato === "number" ? dato : null;
};

const diceMas = (a: { valor: Valor }, b: { valor: Valor }) => (loQueNoSube(a.valor) ?? 0) > (loQueNoSube(b.valor) ?? 0);

const ACTO_POR_LA_EXIGIDA = "La clase exigida no cambia sin un acto de la AC";
const ACTO_POR_SUBIR =
  "Un valor mayor que otro que ya se cargó para esos km, o que llega a más km, a otra vía o a otros días, necesita el " +
  "acto que autoriza subir la velocidad o la carga por eje (anexo IV 5.2); si el valor menor fue un error de carga, va el " +
  "acto que respalda el correcto";

const ACTO_POR_LLEVAR_LA_SUBA =
  "El segmento trae una suba de la velocidad o de la carga por eje: llevarlo a más km o a otra vía necesita el acto que " +
  "la autoriza también ahí (anexo IV 5.2)";

/** Lo que dijo una versión de un segmento, también si después se reemplazó, y los días en que dijo regir. */
export type LoQueDijo = Extension & {
  valor: Valor;
  desde: FechaCivil;
  hasta: FechaCivil | null;
  /** Dejó de valer porque el inicio se corrió para adelante. */
  descartada: boolean;
  /** Lo dijo otro segmento de la misma capa y el mismo ramal. */
  ajeno?: boolean;
};

/** Comparten km, más que un extremo, y alguna vía. */
function seTocan(a: Extension, b: Extension): boolean {
  const deB = metrosDe(b);
  return (
    seCruzanLasVias(a.via, b.via) &&
    metrosDe(a).some(([desde, hasta]) => deB.some((m) => Math.max(m[0], desde) < Math.min(m[1], hasta)))
  );
}

/**
 * Lo que un segmento decía y se subió después, de un día a otro o corrigiendo lo mal cargado. `dicho` va en el orden en
 * que se cargó: lo que se cargó más tarde, es más y rige algún día desde que regía lo menor, lo subió. Bajar no deja nada
 * acá, porque lo menor es lo último que se cargó para esos días. Lo que decía otro segmento cuenta igual en los km y la vía
 * que este ocupó diciendo más: si no, la suba se repartía entre los dos.
 */
const loQueSeSubio = (dicho: readonly LoQueDijo[]) =>
  dicho.filter((h, i) =>
    dicho
      .slice(i + 1)
      .some((g) => !g.ajeno && diceMas(g, h) && h.desde < (g.hasta ?? SIN_BAJA) && (!h.ajeno || seTocan(g, h))),
  );

/**
 * Anexo IV 5.2: el acto que autorizó una suba nombra los km y la vía de ese día. La corrección lleva a más km, o a otra
 * vía, un valor mayor que otro que se subió con el segmento, aunque en esos km nunca haya habido nada (T1-475).
 */
function llevaUnaSuba(
  antes: readonly VersionDeSegmento[],
  piezas: readonly VersionDeSegmento[],
  dicho: readonly LoQueDijo[],
): boolean {
  const subido = loQueSeSubio(dicho);
  return piezas.some((p, i) => {
    const era = antes[i] as VersionDeSegmento;
    if (cabeEn(p, era) && p.via === era.via) return false;
    // La víspera el segmento ya decía eso o más en todos esos km: no los lleva a ningún lado.
    const vispera = antes[i - 1];
    if (vispera && cabeEn(p, vispera) && !diceMas(p, vispera)) return false;
    return [...piezas.slice(0, i), ...subido].some((h) => diceMas(p, h));
  });
}

/**
 * Por qué una corrección necesita el acto, además del motivo. `antes` y `piezas` son las mismas versiones, sin corregir y
 * corregidas; `desdes`, la primera que tocó cada dato, y `dicho`, todo lo que se dijo alguna vez en la capa y el ramal.
 */
function actoNecesario(
  antes: readonly VersionDeSegmento[],
  piezas: readonly VersionDeSegmento[],
  desdes: readonly number[],
  dicho: readonly LoQueDijo[],
): string | null {
  // Contrato 9.6.7 y técnico anexo III: la exigida solo la cambia un acto de la AC, también si estaba mal cargada. Los km
  // y la vía dicen dónde rige: moverlos le cambia la exigida a esos km.
  const cambiaLaExigida = piezas.some((p, i) => {
    const era = antes[i] as VersionDeSegmento;
    if (comoTexto(p.valor.exigida) !== comoTexto(era.valor.exigida)) return true;
    return (p.valor.exigida ?? null) !== null && !(cabeEn(p, era) && cabeEn(era, p));
  });
  if (cambiaLaExigida) return ACTO_POR_LA_EXIGIDA;
  // Anexo IV 5.2: subir la velocidad o la carga por eje sin cumplir los requisitos son 10.000 UP.
  if (piezas.every((p) => loQueNoSube(p.valor) === null)) return null;
  const era = (i: number) => antes[i] as VersionDeSegmento;
  // Toda suba lo lleva, también la que corrige un error de carga: si no, declarar mal cargado el valor de antes la esquiva.
  const sube = piezas.some((p, i) => {
    if (diceMas(p, era(i))) return true;
    const vispera = piezas[i - 1];
    if (vispera) {
      // Mira todos los días en que algo cambió, no solo el corregido: bajar lo de antes también deja una suba.
      return (
        (diceMas(p, vispera) && !diceMas(era(i), era(i - 1))) ||
        (!cabeEn(p, vispera) && (cabeEn(era(i), era(i - 1)) || !cabeEn(p, era(i)))) ||
        (desdes.includes(i) && p.via !== era(i).via && p.via !== vispera.via)
      );
    }
    // Correr el inicio para adelante y después extender o cambiar la vía sería hacerlo desde un día sin el acto.
    const deAntes = dicho.filter((h) => !h.ajeno && h.descartada && h.desde < p.vigenteDesde);
    return (
      (!cabeEn(p, era(i)) && deAntes.some((h) => !cabeEn(p, h))) ||
      (p.via !== era(i).via && deAntes.some((h) => p.via !== h.via))
    );
  });
  if (sube) return ACTO_POR_SUBIR;
  return llevaUnaSuba(antes, piezas, dicho) ? ACTO_POR_LLEVAR_LA_SUBA : null;
}

/** Lo que una versión de un segmento dijo de sus km, también si después se reemplazó, y desde qué día. */
export type LoQueRegia = Omit<LoQueDijo, "descartada" | "ajeno"> & {
  capa: Capa;
  ramal: string;
  /** No está reemplazada: es lo que se lee hoy de esos días. */
  vale: boolean;
};

const VIAS_DE_DOBLE_VIA = ["ascendente", "descendente"] as const;

/** Los km y los días de un segmento. */
type Zona = { desdeKm: number; hastaKm: number; desde: FechaCivil; hasta: FechaCivil };
function zonaDe(e: Extension, desde: FechaCivil, hasta: FechaCivil | null): Zona {
  const [desdeKm, hastaKm] = extremosEnMetros(e);
  return { desdeKm, hastaKm, desde, hasta: hasta ?? SIN_BAJA };
}

/** Uno por cada pedazo de vía, con los km de ese pedazo. */
const enPedazos = <E extends Extension>(e: E): E[] =>
  metrosDe(e).map(([desde, hasta]) => ({ ...e, kmDesde: desde / 1000, kmHasta: hasta / 1000, enLaVia: undefined }));

/** Los que `cubren` abarcan juntos, sin huecos, todos los km y los días de la zona en esa vía. */
function estaCubierta(zona: Zona, via: Via, cubren: readonly LoQueRegia[]): boolean {
  const zonas = cubren.filter((c) => seCruzanLasVias(c.via, via)).map((c) => zonaDe(c, c.desde, c.hasta));
  // Alcanza con mirar donde empieza cada pedazo: entre un corte y el siguiente no cambia nada.
  const cortesDeKm = [zona.desdeKm, ...zonas.flatMap((z) => [z.desdeKm, z.hastaKm])].filter(
    (km) => zona.desdeKm <= km && km < zona.hastaKm,
  );
  const cortesDeDias = [zona.desde, ...zonas.flatMap((z) => [z.desde, z.hasta])].filter(
    (dia) => zona.desde <= dia && dia < zona.hasta,
  );
  return cortesDeKm.every((km) =>
    cortesDeDias.every((dia) =>
      zonas.some((z) => z.desdeKm <= km && km < z.hastaKm && z.desde <= dia && dia < z.hasta),
    ),
  );
}

/**
 * Por qué hace falta un acto para que `nueva` ocupe sus km y sus días, por todo lo que se cargó alguna vez ahí, en el
 * mismo segmento o en otro y también reemplazado; `null` si no hace falta. Es la misma regla para el alta, la importación
 * y toda corrección, así que no importa en cuántos pasos se llegue (contrato 9.6.7; anexo IV 5.2).
 *
 * Cuenta cada versión desde el día en que dijo empezar, sea antes, el mismo día o después del inicio de `nueva`, y sin
 * mirar su baja: lo que empieza al día siguiente de un valor menor es una suba. No cuenta donde hoy ya vale lo mismo (o,
 * en velocidad y carga por eje, algo mayor): ese valor ya tuvo su acto o no lo necesitó.
 */
export function actoPorLoQueRegia(
  historia: readonly LoQueRegia[],
  nueva: Extension & {
    capa: Capa;
    ramal: string;
    valor: object;
    vigenteDesde: FechaCivil;
    vigenteHasta?: FechaCivil | null;
  },
): string | null {
  const deClase = nueva.capa === "clase";
  const exigidaDe = (valor: Valor) => valor.exigida ?? null;
  const valor = nueva.valor as Valor;
  if (deClase && exigidaDe(valor) === null) return null;
  const loContradice = (h: LoQueRegia) =>
    deClase
      ? exigidaDe(h.valor) !== null && exigidaDe(h.valor) !== exigidaDe(valor)
      : (loQueNoSube(h.valor) ?? 0) < (loQueNoSube(valor) ?? 0);
  const yaLoDice = (h: LoQueRegia) => h.vale && (deClase ? exigidaDe(h.valor) === exigidaDe(valor) : !loContradice(h));

  // Cada pedazo de vía por separado: los km que se comparan son siempre de la misma numeración.
  const suyos = metrosDe(nueva);
  if (suyos.length > 1 || nueva.enLaVia || historia.some((h) => h.enLaVia)) {
    const deLaHistoria = historia.flatMap(enPedazos);
    const pide = enPedazos(nueva).map((p) => actoPorLoQueRegia(deLaHistoria, p));
    return pide.find((porQue) => porQue !== null) ?? null;
  }
  const suya = zonaDe(nueva, nueva.vigenteDesde, nueva.vigenteHasta ?? null);
  const enEsosKm = historia.filter((h) => {
    if (h.capa !== nueva.capa || h.ramal !== nueva.ramal || !seCruzanLasVias(h.via, nueva.via)) return false;
    const [desde, hasta] = extremosEnMetros(h);
    return Math.max(desde, suya.desdeKm) < Math.min(hasta, suya.hastaKm) && h.desde < suya.hasta;
  });
  const cubren = enEsosKm.filter(yaLoDice);
  const pide = enEsosKm.filter(loContradice).some((h) => {
    const [desde, hasta] = extremosEnMetros(h);
    const comun: Zona = {
      desdeKm: Math.max(desde, suya.desdeKm),
      hastaKm: Math.min(hasta, suya.hastaKm),
      desde: [h.desde, suya.desde].sort().at(-1) as FechaCivil,
      hasta: suya.hasta,
    };
    return VIAS_DE_DOBLE_VIA.some(
      (via) => seCruzanLasVias(h.via, via) && seCruzanLasVias(nueva.via, via) && !estaCubierta(comun, via, cubren),
    );
  });
  if (!pide) return null;
  return deClase ? ACTO_POR_LA_EXIGIDA : ACTO_POR_SUBIR;
}

/**
 * Corrige el día desde el que rige un segmento (REQ-RED-033). Para atrás, la primera versión empieza antes; para adelante,
 * lo que decía hasta el día nuevo queda reemplazado y la versión que rige ese día empieza ahí. `versiones` va de la
 * primera a la última. Rechaza (409) el mismo inicio.
 */
export function decidirInicioDeSegmento(
  versiones: readonly VersionDeSegmento[],
  inicio: FechaCivil,
): CorreccionDeSegmento {
  const primera = versiones[0] as VersionDeSegmento;
  if (primera.vigenteDesde === inicio) throw conflicto(`El segmento ya rige desde el ${inicio}`);
  const tocadas = versiones.filter((v) => v === primera || v.vigenteDesde <= inicio);
  const laQueRige = tocadas.at(-1) as VersionDeSegmento;
  // Contrato 9.6.7: desde cuándo rige una exigida también es de la AC.
  const conExigida = tocadas.some((v) => (v.valor.exigida ?? null) !== null);
  // Anexo IV 5.2: lo que rige desde el inicio nuevo es más que lo que regía en los días que se descartan.
  const sube =
    loQueNoSube(laQueRige.valor) !== null &&
    tocadas.some((v) => !cabeEn(laQueRige, v) || diceMas(laQueRige, v) || laQueRige.via !== v.via);
  return {
    corregidos: [
      { campo: "inicio", anterior: primera.vigenteDesde, valor: inicio, vigenteDesde: inicio, vigenteHasta: null },
    ],
    baja: null,
    reemplazadas: tocadas.map((v) => v.versionId),
    nuevas: [{ ...laQueRige, vigenteDesde: inicio, corregida: true, campos: ["inicio"], cambiaKm: false }],
    exigeActo: conExigida ? ACTO_POR_LA_EXIGIDA : sube ? ACTO_POR_SUBIR : null,
  };
}

/** El inicio va con «mal cargado», solo y con una fecha que existe (422 si no). */
function exigirInicioSolo({ versionId: _v, caso, inicio, ...resto }: PedidoDeCorreccionDeSegmento): FechaCivil {
  const solo = caso === "mal-cargado" && Object.values(resto).every((dato) => dato === undefined);
  if (solo && esFechaCivil(inicio)) return inicio;
  const mensaje = solo
    ? "La fecha va como AAAA-MM-DD"
    : "El inicio se corrige solo, sin otros datos y como «mal-cargado»: nunca rigió desde ese día";
  throw cambioInvalido([{ campo: "inicio", mensaje }]);
}

/**
 * Qué se agrega y qué se cierra para corregir un segmento. `versiones` va de la primera a la última. `dicho` es
 * todo lo que el segmento y los demás de su capa y su ramal dijeron alguna vez, en el orden en que se cargó y también lo
 * reemplazado: solo cuenta para pedir el acto, y si falta es lo que dicen las versiones. Cada dato se corrige en las versiones seguidas que lo traían igual: con «mal cargado», todas; con «cambio», desde ese día. Rechaza
 * (422) un «cambio» el mismo día en que empieza el valor (es «mal-cargado») y (409) uno que no cambia nada o cuya versión
 * no es la que rige ese día.
 */
export function decidirCorreccionDeSegmento(
  versiones: readonly VersionDeSegmento[],
  pedido: PedidoDeCorreccionDeSegmento,
  donde: { capa: CapaDelInventario; linea: string },
  dicho: readonly LoQueDijo[] = versiones.map((v) => ({
    ...v,
    desde: v.vigenteDesde,
    hasta: v.vigenteHasta,
    descartada: false,
  })),
  laViaDe?: (v: VersionDeSegmento) => Metros[],
): CorreccionDeSegmento {
  if (pedido.inicio !== undefined) return decidirInicioDeSegmento(versiones, exigirInicioSolo(pedido));
  const datos = validarPedido(pedido, donde);
  const desdeCuando = pedido.caso === "cambio" ? (pedido.vigenteDesde as FechaCivil) : null;
  const elegida = versiones.find((v) => v.versionId === pedido.versionId);
  if (!elegida) throw conflicto("Esa versión del segmento ya no vale: volvé a leerlo");
  if (desdeCuando !== null && !rigeEn(elegida, desdeCuando)) {
    throw conflicto(`El ${desdeCuando} no rige esa versión del segmento: leelo a esa fecha`);
  }

  const corta = desdeCuando !== null && desdeCuando > elegida.vigenteDesde;
  const piezas = versiones.flatMap((v): Pieza[] => {
    const igual = { ...v, corregida: false, campos: [], cambiaKm: false };
    if (v !== elegida || !corta) return [igual];
    return [
      { ...igual, vigenteHasta: desdeCuando },
      { ...igual, vigenteDesde: desdeCuando },
    ];
  });
  const inicio = versiones.indexOf(elegida) + (corta ? 1 : 0);

  const antes = [...piezas];
  const desdes: number[] = [];
  const corregidos: DatoDeSegmentoCorregido[] = [];
  for (const [campo, valor] of datos) {
    const anterior = leerDato(piezas[inicio] as Pieza, campo);
    if (comoTexto(anterior) === comoTexto(valor)) continue;
    const sigueIgual = (a: number, b: number) =>
      piezas[a]?.vigenteHasta === piezas[b]?.vigenteDesde &&
      dicenLoMismo(piezas[a] as Pieza, piezas[b] as Pieza, campo);
    let desde = inicio;
    let hasta = inicio;
    while (desde > 0 && sigueIgual(desde - 1, desde)) desde--;
    while (hasta < piezas.length - 1 && sigueIgual(hasta, hasta + 1)) hasta++;
    if (desdeCuando !== null) {
      if (desde === inicio) {
        throw cambioInvalido([
          {
            campo: "vigenteDesde",
            mensaje: `El valor de antes rige desde ese mismo día (${desdeCuando}): si nunca fue ese, es «mal-cargado»`,
          },
        ]);
      }
      desde = inicio;
    }
    desdes.push(desde);
    corregidos.push({
      campo,
      anterior,
      valor,
      vigenteDesde: (piezas[desde] as Pieza).vigenteDesde,
      vigenteHasta: (piezas[hasta] as Pieza).vigenteHasta,
    });
    for (let i = desde; i <= hasta; i++) piezas[i] = conDato(piezas[i] as Pieza, campo, valor);
  }
  if (corregidos.length === 0) throw conflicto("El segmento ya tiene esos datos en esa fecha");
  const conSuVia = (v: VersionDeSegmento) => (laViaDe ? { ...v, enLaVia: laViaDe(v) } : v);

  // La última versión cortada queda como estaba, con su baja; las demás ya la tienen y se reemplazan enteras.
  const baja =
    corta && elegida.vigenteHasta === null ? { versionId: elegida.versionId, vigenteHasta: desdeCuando } : null;
  const tocadas = new Set(piezas.filter((p) => p.corregida).map((p) => p.versionId));
  return {
    corregidos,
    baja,
    reemplazadas: [...tocadas].filter((id) => id !== baja?.versionId),
    nuevas: piezas.filter((p) => p.corregida || (tocadas.has(p.versionId) && p.versionId !== baja?.versionId)),
    exigeActo: actoNecesario(antes.map(conSuVia), piezas.map(conSuVia), desdes, dicho),
  };
}

const COMO_SEGUIR =
  "Antes hay que cortarlo ahí: uno de clase se parte con `particiones-de-segmentos-de-clase`; a uno de otra capa se le " +
  "corrige el extremo y el resto se carga aparte. Las dos cosas, hasta el Acta de TdP";

/**
 * Lo mismo que `decidirCorreccionDeSegmento`, en un ramal que cambió de numeración (T1-517; técnico 24.1.3). Los km del
 * pedido se leen en la numeración de hoy si la versión leída rige hoy, y si no, en la de los últimos días en que rigió; con
 * «cambio», en la del día desde el que vale. Un extremo se corrige en las versiones seguidas que terminan en el mismo punto
 * de la vía, y cada una queda con los km de sus propios días. Rechaza (422) los km que algún día no son un solo pedazo.
 */
export function decidirCorreccionEnCadaNumeracion(
  n: Numeraciones,
  versiones: readonly VersionDeSegmento[],
  pedido: PedidoDeCorreccionDeSegmento,
  donde: { capa: CapaDelInventario; linea: string },
  dicho: readonly LoQueDijo[],
  hoy: FechaCivil,
): CorreccionDeSegmento {
  // Si nada se corrió, un número es la misma vía todos los días: alcanza con compararlos.
  if (!seCorrio(n)) {
    const comoEstan = dicho.map(({ enLaVia: _enLaVia, ...d }) => d);
    return decidirCorreccionDeSegmento(versiones, pedido, donde, comoEstan);
  }
  if (pedido.inicio !== undefined) return decidirInicioEnCadaNumeracion(n, versiones, exigirInicioSolo(pedido));
  const leida = versiones.find((v) => v.versionId === pedido.versionId);
  const dia =
    pedido.caso === "cambio" && esFechaCivil(pedido.vigenteDesde)
      ? pedido.vigenteDesde
      : leida && diaDeLectura(n, leida, hoy);
  if (!leida || dia === undefined) return decidirCorreccionDeSegmento(versiones, pedido, donde, dicho);
  const campo = pedido.kmDesde === undefined ? "kmHasta" : "kmDesde";

  const pedidos = {
    kmDesde: normalizarKm(pedido.kmDesde ?? leida.kmDesde, "kmDesde"),
    kmHasta: normalizarKm(pedido.kmHasta ?? leida.kmHasta, "kmHasta"),
  };
  // Sin largo no hay nada que llevar: lo rechaza (422) la validación del segmento.
  if (pedidos.kmDesde === pedidos.kmHasta) return decidirCorreccionDeSegmento(versiones, pedido, donde, dicho);
  const alcance = seguirCorreccion(n, versiones, versiones.indexOf(leida), { de: leida, a: pedidos, dia });

  /** Los km corregidos de una versión, y el día en cuya numeración están. */
  const kmDe = (p: VersionDeSegmento & Partial<Pieza>): { km: Pick<Pieza, CampoDeKm>; dia: FechaCivil } => {
    const { kmDesde, kmHasta } = p;
    if (!p.cambiaKm) return { km: { kmDesde, kmHasta }, dia: p.vigenteDesde };
    if (p.versionId === leida.versionId) return { km: { kmDesde, kmHasta }, dia };
    const i = versiones.findIndex((v) => v.versionId === p.versionId);
    const era = versiones[i] as VersionDeSegmento;
    const suya = alcance[i] as (typeof alcance)[number];
    if (suya.km !== null) return { km: suya.km, dia: suya.dia };
    const [desde, hasta] = extremosEnMetros(extremosEn(n, pedidos, dia, era.vigenteDesde)).map((m) => m / 1000);
    const mensaje =
      `La corrección también llega a los días desde el ${era.vigenteDesde}, cuando el segmento iba del km ${era.kmDesde} al ` +
      `${era.kmHasta}. Con las progresivas de ese día los km pedidos son del ${desde} al ${hasta}, y el segmento no quedaría ` +
      `en un solo pedazo de vía. ${COMO_SEGUIR}`;
    throw segmentoInvalido([{ campo, mensaje }]);
  };

  const plan = decidirCorreccionDeSegmento(
    versiones.map((v, i) => ({ ...v, puntas: alcance[i]?.ids })),
    pedido,
    donde,
    dicho,
    (v) => {
      const suyos = kmDe(v);
      return enLaVia(n, suyos.km, suyos.dia);
    },
  );
  const movidas: Parameters<typeof extremosPorNumeracion>[1][number][] = [];
  const nuevas = plan.nuevas.flatMap(({ puntas: _puntas, ...nueva }): VersionNueva[] => {
    if (!nueva.cambiaKm) return [nueva];
    const i = versiones.findIndex((v) => v.versionId === nueva.versionId);
    const era = versiones[i] as VersionDeSegmento;
    const suyos = kmDe(nueva);
    const dias: KmDeUnosDias[] = llevarSeguido(n, suyos.km, suyos.dia, nueva, { campo, comoSeguir: COMO_SEGUIR });
    movidas.push({
      era,
      ...suyos,
      dias,
      campos: nueva.campos.filter(esCampoDeKm),
      bajoEn: alcance[i]?.bajoEn ?? [],
    });
    if (era === leida) return dias.map((km) => ({ ...nueva, ...km }));
    // En esos días el extremo que cambió puede ser el otro: el respaldo va con el que cambió (REQ-RED-033).
    const cambiaron = (["kmDesde", "kmHasta"] as const).filter((c) => suyos.km[c] !== era[c]);
    const campos = [...nueva.campos.filter((c) => !esCampoDeKm(c)), ...cambiaron];
    if (campos.length === 0) return [{ ...nueva, ...suyos.km, corregida: false, campos, cambiaKm: false }];
    return dias.map((km) => ({ ...nueva, ...km, campos }));
  });
  const deKm = plan.corregidos.filter((c) => esCampoDeKm(c.campo));
  const kmPorNumeracion = extremosPorNumeracion(n, movidas);
  const yaLoDice = comoTexto(kmPorNumeracion) === comoTexto(deKm);
  return { ...plan, nuevas, ...(yaLoDice ? {} : { kmPorNumeracion }) };
}

/**
 * Lo mismo que `decidirInicioDeSegmento`, en un ramal que cambió de numeración (T1-517): los días que se agregan van con los
 * km que tenía esa vía cada día, y si algún día no era un solo pedazo, 422.
 */
export function decidirInicioEnCadaNumeracion(
  n: Numeraciones,
  versiones: readonly VersionDeSegmento[],
  inicio: FechaCivil,
): CorreccionDeSegmento {
  const plan = decidirInicioDeSegmento(
    versiones.map((v) => ({ ...v, enLaVia: enLaVia(n, v, v.vigenteDesde) })),
    inicio,
  );
  return {
    ...plan,
    nuevas: plan.nuevas.flatMap((nueva): VersionNueva[] => {
      const era = versiones.find((v) => v.versionId === nueva.versionId) as VersionDeSegmento;
      const suyos = llevarSeguido(n, era, era.vigenteDesde, nueva, { campo: "inicio", comoSeguir: COMO_SEGUIR });
      const { enLaVia: _enLaVia, ...sinLaVia } = nueva;
      return suyos.map((km, i) => ({ ...sinLaVia, ...km, campos: i === 0 ? nueva.campos : [] }));
    }),
  };
}
