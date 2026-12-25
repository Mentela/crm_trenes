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
import { type Capa, esCampoSinDato, segmentoInvalido, type Via } from "./capas.ts";
import type { CasoDeCorreccion } from "./datosDePaso.ts";
import { CAPAS_DEL_INVENTARIO } from "./inventarioDeInicio.ts";
import { normalizarKm } from "./km.ts";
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
};

/** Un dato corregido, con lo que decía y los días en que vale el nuevo; `null` es «sin dato». */
export type DatoDeSegmentoCorregido = {
  /** `via`, `kmDesde`, `kmHasta` o `valor/<dato>`. */
  campo: string;
  anterior: unknown;
  valor: unknown;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
};

/** Una versión que se agrega, copiada de `versionId`; con `corregida: false` son los días que no cambian. */
export type VersionNueva = VersionDeSegmento & { corregida: boolean; cambiaKm: boolean };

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

const conDato = (p: Pieza, campo: string, valor: unknown): Pieza =>
  campo.startsWith("valor/")
    ? { ...p, corregida: true, valor: { ...p.valor, [campo.slice("valor/".length)]: valor } }
    : { ...p, corregida: true, cambiaKm: p.cambiaKm || campo !== "via", [campo]: valor };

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
      mensaje: "Lo mal cargado se corrige desde el principio, sin fecha; si cambió ese día, es «cambio»",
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

/** Por qué una corrección necesita el acto, además del motivo. */
function actoNecesario(caso: CasoDeCorreccion, corregidos: readonly DatoDeSegmentoCorregido[]): string | null {
  // Contrato 9.6.7 y técnico anexo III: la exigida solo la cambia un acto de la AC, también si estaba mal cargada.
  if (corregidos.some((c) => c.campo === "valor/exigida")) return "La clase exigida no cambia sin un acto de la AC";
  // Anexo IV 5.2: subir la velocidad o la carga por eje sin cumplir los requisitos son 10.000 UP.
  const sube = corregidos.some(
    (c) =>
      (c.campo === "valor/kmPorHora" || c.campo === "valor/toneladas") &&
      typeof c.valor === "number" &&
      typeof c.anterior === "number" &&
      c.valor > c.anterior,
  );
  return caso === "cambio" && sube
    ? "Subir la velocidad o la carga por eje necesita el acto que lo autoriza (anexo IV 5.2)"
    : null;
}

/**
 * Qué se agrega y qué se cierra para corregir un segmento. `versiones` va de la primera a la última. Cada dato se
 * corrige en las versiones seguidas que lo traían igual: con «mal cargado», todas; con «cambio», desde ese día. Rechaza
 * (422) un «cambio» el mismo día en que empieza el valor (es «mal-cargado») y (409) uno que no cambia nada o cuya versión
 * no es la que rige ese día.
 */
export function decidirCorreccionDeSegmento(
  versiones: readonly VersionDeSegmento[],
  pedido: PedidoDeCorreccionDeSegmento,
  donde: { capa: CapaDelInventario; linea: string },
): CorreccionDeSegmento {
  const datos = validarPedido(pedido, donde);
  const desdeCuando = pedido.caso === "cambio" ? (pedido.vigenteDesde as FechaCivil) : null;
  const elegida = versiones.find((v) => v.versionId === pedido.versionId);
  if (!elegida) throw conflicto("Esa versión del segmento ya no vale: volvé a leerlo");
  if (desdeCuando !== null && !rigeEn(elegida, desdeCuando)) {
    throw conflicto(`El ${desdeCuando} no rige esa versión del segmento: leelo a esa fecha`);
  }

  const corta = desdeCuando !== null && desdeCuando > elegida.vigenteDesde;
  const piezas = versiones.flatMap((v): Pieza[] => {
    const igual = { ...v, corregida: false, cambiaKm: false };
    if (v !== elegida || !corta) return [igual];
    return [
      { ...igual, vigenteHasta: desdeCuando },
      { ...igual, vigenteDesde: desdeCuando },
    ];
  });
  const inicio = versiones.indexOf(elegida) + (corta ? 1 : 0);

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
    exigeActo: actoNecesario(pedido.caso, corregidos),
  };
}
