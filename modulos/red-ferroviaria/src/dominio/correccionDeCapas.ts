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
import { CAPAS_DEL_INVENTARIO } from "./inventarioDeInicio.ts";
import { extremosEnMetros, normalizarKm } from "./km.ts";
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
};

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
};

/** El mismo dato da el mismo texto; `null` y lo que no está son «sin dato». */
const comoTexto = (valor: unknown) =>
  esCampoSinDato(valor) ? `sin dato: ${valor.texto}` : JSON.stringify(valor ?? null);

type Pieza = VersionNueva;

const leerDato = (p: VersionDeSegmento, campo: string): unknown =>
  campo.startsWith("valor/") ? (p.valor[campo.slice("valor/".length)] ?? null) : p[campo as "via" | "kmDesde"];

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

type Extension = Pick<VersionDeSegmento, "via" | "kmDesde" | "kmHasta">;

/** Los km y la vía de `a` están todos en `b`; dar vuelta el desde y el hasta no cambia qué km son. */
function cabeEn(a: Extension, b: Extension): boolean {
  const [desdeA, hastaA] = extremosEnMetros(a);
  const [desdeB, hastaB] = extremosEnMetros(b);
  return desdeB <= desdeA && hastaA <= hastaB && (b.via === "unica" || a.via === b.via);
}

/** La velocidad o la carga por eje de un valor, que son las que no suben sin autorización (anexo IV 5.2). */
const loQueNoSube = (valor: Valor): number | null => {
  const dato = valor.kmPorHora ?? valor.toneladas;
  return typeof dato === "number" ? dato : null;
};

const diceMas = (a: { valor: Valor }, b: { valor: Valor }) => (loQueNoSube(a.valor) ?? 0) > (loQueNoSube(b.valor) ?? 0);

const ACTO_POR_LA_EXIGIDA = "La clase exigida no cambia sin un acto de la AC";
const ACTO_POR_SUBIR = "Subir la velocidad o la carga por eje necesita el acto que lo autoriza (anexo IV 5.2)";

/** La corrección pone el segmento en km o en una vía donde no estaba, o le sube la velocidad o la carga por eje. */
export const abarcaOSubeMas = (nueva: Extension & { valor: Valor }, antes: Extension & { valor: Valor }): boolean =>
  !cabeEn(nueva, antes) || diceMas(nueva, antes);

/** Lo que dijo una versión de un segmento y desde qué día. */
export type LoQueDijo = Extension & { valor: Valor; desde: FechaCivil };

/**
 * Por qué una corrección necesita el acto, además del motivo. `antes` y `piezas` son las mismas versiones, sin corregir y
 * corregidas; `desdes`, la primera que tocó cada dato, y `descartadas`, las que dejaron de valer al correr el inicio.
 */
function actoNecesario(
  antes: readonly VersionDeSegmento[],
  piezas: readonly VersionDeSegmento[],
  desdes: readonly number[],
  descartadas: readonly LoQueDijo[],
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
  const sube = piezas.some((p, i) => {
    const vispera = piezas[i - 1];
    if (vispera) {
      // Desde ese día es más que el anterior. Si ya lo era, tuvo su acto: solo cuenta lo que lo pasa. Mira todos los días en
      // que algo cambió, no solo el corregido: bajar lo de antes también deja una suba.
      return (
        (diceMas(p, vispera) && (!diceMas(era(i), era(i - 1)) || diceMas(p, era(i)))) ||
        (!cabeEn(p, vispera) && (cabeEn(era(i), era(i - 1)) || !cabeEn(p, era(i)))) ||
        (desdes.includes(i) && p.via !== era(i).via && p.via !== vispera.via)
      );
    }
    // Lo que se corrige desde el inicio no sube desde ningún día, salvo que antes hubiera otra versión con menos y se haya
    // descartado al correr el inicio para adelante: si no, correrlo y subir sería cambiar sin el acto.
    const deAntes = descartadas.filter((h) => h.desde < p.vigenteDesde);
    return (
      (diceMas(p, era(i)) && deAntes.some((h) => diceMas(p, h))) ||
      (!cabeEn(p, era(i)) && deAntes.some((h) => !cabeEn(p, h))) ||
      (p.via !== era(i).via && deAntes.some((h) => p.via !== h.via))
    );
  });
  return sube ? ACTO_POR_SUBIR : null;
}

/** Lo que una versión de un segmento dijo de sus km, también si después se reemplazó, y desde qué día. */
export type LoQueRegia = LoQueDijo & { capa: Capa; ramal: string };

/**
 * Por qué hace falta un acto para que `nueva` ocupe sus km, por lo que ya se había cargado ahí en otro segmento; `null` si
 * no hace falta. Cierra el rodeo de achicar un segmento y cargar otro en el hueco: es el mismo cambio en dos pasos
 * (contrato 9.6.7; anexo IV 5.2).
 */
export function actoPorLoQueRegia(
  historia: readonly LoQueRegia[],
  nueva: Extension & { capa: Capa; ramal: string; valor: object; vigenteDesde: FechaCivil },
): string | null {
  const [desde, hasta] = extremosEnMetros(nueva);
  const enEsosKm = historia.filter((h) => {
    if (h.capa !== nueva.capa || h.ramal !== nueva.ramal || !seCruzanLasVias(h.via, nueva.via)) return false;
    const [d, a] = extremosEnMetros(h);
    return Math.max(d, desde) < Math.min(a, hasta);
  });
  const valor = nueva.valor as Valor;
  if (nueva.capa === "clase") {
    const exigida = valor.exigida ?? null;
    const otra = (h: LoQueRegia) => (h.valor.exigida ?? null) !== null && h.valor.exigida !== exigida;
    return exigida !== null && enEsosKm.some(otra) ? ACTO_POR_LA_EXIGIDA : null;
  }
  const dato = loQueNoSube(valor);
  const menorDeAntes = (h: LoQueRegia) => h.desde < nueva.vigenteDesde && (loQueNoSube(h.valor) ?? 0) < (dato ?? 0);
  return enEsosKm.some(menorDeAntes) ? ACTO_POR_SUBIR : null;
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
    tocadas.some((v) => abarcaOSubeMas(laQueRige, v) || laQueRige.via !== v.via);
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
 * Qué se agrega y qué se cierra para corregir un segmento. `versiones` va de la primera a la última, y `descartadas` son
 * las anteriores a un inicio que se corrió para adelante: solo cuentan para pedir el acto. Cada dato se corrige en las versiones seguidas que lo traían igual: con «mal cargado», todas; con «cambio», desde ese día. Rechaza
 * (422) un «cambio» el mismo día en que empieza el valor (es «mal-cargado») y (409) uno que no cambia nada o cuya versión
 * no es la que rige ese día.
 */
export function decidirCorreccionDeSegmento(
  versiones: readonly VersionDeSegmento[],
  pedido: PedidoDeCorreccionDeSegmento,
  donde: { capa: CapaDelInventario; linea: string },
  descartadas: readonly LoQueDijo[] = [],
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
      comoTexto(leerDato(piezas[a] as Pieza, campo)) === comoTexto(leerDato(piezas[b] as Pieza, campo));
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

  // La última versión cortada queda como estaba, con su baja; las demás ya la tienen y se reemplazan enteras.
  const baja =
    corta && elegida.vigenteHasta === null ? { versionId: elegida.versionId, vigenteHasta: desdeCuando } : null;
  const tocadas = new Set(piezas.filter((p) => p.corregida).map((p) => p.versionId));
  return {
    corregidos,
    baja,
    reemplazadas: [...tocadas].filter((id) => id !== baja?.versionId),
    nuevas: piezas.filter((p) => p.corregida || (tocadas.has(p.versionId) && p.versionId !== baja?.versionId)),
    exigeActo: actoNecesario(antes, piezas, desdes, descartadas),
  };
}
