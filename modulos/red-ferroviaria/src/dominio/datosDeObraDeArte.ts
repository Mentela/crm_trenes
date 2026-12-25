// Corregir el km y los datos del anexo de una obra de arte (T1-482; REQ-RED-017 y REQ-RED-033). Reglas puras, sin base.
//
// Los mismos dos casos y los mismos tramos que un paso a nivel (`datosDePaso.ts`): lo mal cargado vale desde el
// principio del valor equivocado, y un cambio, desde su día. Lo que difiere es «sin dato» (`null`): los anexos dejan
// muchos campos vacíos y no hay otra ruta para completarlos, así que se registra desde cualquier día, también el primero,
// y lo mal cargado puede volver a «sin dato».
import { conflicto, ErrorDeDominio } from "@crm/nucleo";
import { leerCampoDeSuperestructura } from "./activosLineales.ts";
import type { CampoSinDato } from "./capas.ts";
import {
  type CasoPedido,
  inicioDeLaCorreccion,
  type PedidoDeCaso,
  seSuperponen,
  type TramoDeValor,
  tramoPedido,
  validarCaso,
} from "./datosDePaso.ts";
import { normalizarKm } from "./km.ts";
import {
  type Calificacion,
  COMPONENTES_DE_OBRA,
  type ComponenteDeObra,
  calificacionDelEstado,
  type DatosDeObraDeArte,
  leerEstado,
  TABLEROS,
  TIPOS_DE_OBRA_DE_ARTE,
  tieneTablero,
} from "./obrasDeArte.ts";
import { leerProvincia } from "./pasosANivel.ts";
import { type ErrorDeCampo, type FechaCivil, rigeEn } from "./vigencia.ts";

/** Lo que se puede corregir de una OdA, con el nombre que lleva en `sin_dato`: el km y los datos que trae el listado. */
export const CAMPOS_CORREGIBLES_DE_OBRA = [
  "km",
  "tipo",
  "tablero",
  "longitud",
  "luz",
  "material",
  "provincia",
  "estado.tramo",
  "estado.pilares",
  "estado.alasYEstribos",
  "estado.general",
  "observaciones",
] as const;
export type CampoCorregibleDeObra = (typeof CAMPOS_CORREGIBLES_DE_OBRA)[number];

/**
 * El valor de cada campo como se guarda en una corrección: texto, el km y los metros a la milésima («240.500»), un estado
 * como sus códigos separados por un espacio («B EA»), y `null` si está «sin dato».
 */
export type ValoresDeObra = Record<CampoCorregibleDeObra, string | null>;

/** Lo que pide una corrección; un campo en `null` vuelve a «sin dato» (las observaciones, a que no hay). */
export type PedidoDeDatosDeObra = PedidoDeCaso & {
  km?: number | string;
  tipo?: string | null;
  tablero?: string | null;
  longitud?: number | null;
  luz?: number | null;
  material?: string | null;
  provincia?: string | null;
  estados?: Partial<Record<ComponenteDeObra, string | null>>;
  observaciones?: string | null;
};

export type CorreccionDeObraPedida = CasoPedido & { valores: Partial<ValoresDeObra> };

/** Lo que cambia en un campo: lo que decía, lo que dice y los días en que vale. */
export type CampoDeObraCorregido = {
  campo: CampoCorregibleDeObra;
  anterior: string | null;
  valor: string | null;
  vigenteDesde: FechaCivil;
  /** El inicio del valor siguiente, si ya había uno; `null` si es el último. */
  vigenteHasta: FechaCivil | null;
};

const obraDeArteInvalida = (errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo: "obra-de-arte-invalida",
    titulo: "La obra de arte no se puede corregir",
    estado: 422,
    detalle: errores.map((e) => e.mensaje).join("; "),
    errores,
  });

/** El estado como se guarda en una corrección; `null` si algún código no se reconoce. */
export const codigosDe = (texto: string) =>
  leerEstado(texto)
    ?.codigos.map((c) => c.codigo)
    .join(" ") ?? null;

const uno = (valores: readonly string[]) => (texto: string) => (valores.includes(texto) ? texto : null);

function leerMaterial(texto: string): string | null {
  const material = leerCampoDeSuperestructura(texto);
  return typeof material === "string" ? material : null;
}

/** Cómo se lee cada texto y qué se le dice a quien manda otra cosa. */
const TEXTOS: { [C in CampoCorregibleDeObra]?: { leer: (texto: string) => string | null; admite: string } } = {
  tipo: { leer: uno(TIPOS_DE_OBRA_DE_ARTE), admite: `El tipo es uno de ${TIPOS_DE_OBRA_DE_ARTE.join(", ")}` },
  tablero: { leer: uno(TABLEROS), admite: `El tablero es uno de ${TABLEROS.join(", ")}` },
  material: { leer: leerMaterial, admite: "Indicá el material; si nunca se supo, va en `null`" },
  provincia: { leer: leerProvincia, admite: "La provincia va por su nombre o su código ISO 3166-2:AR" },
  ...Object.fromEntries(
    COMPONENTES_DE_OBRA.map((c) => [
      `estado.${c}`,
      { leer: codigosDe, admite: "El estado va con los códigos del anexo (B, R, M, MB, EA, CB, FB, CR, ES)" },
    ]),
  ),
  observaciones: { leer: (texto) => texto.trim() || null, admite: "Sin observaciones, van en `null`" },
};

/** Valida el pedido (422 con todos los problemas juntos) y deja cada valor como se guarda. */
export function validarPedidoDeDatosDeObra(pedido: PedidoDeDatosDeObra): CorreccionDeObraPedida {
  const caso = validarCaso(pedido);
  const errores: ErrorDeCampo[] = [];
  const valores: Partial<ValoresDeObra> = {};
  if (pedido.km !== undefined) valores.km = normalizarKm(pedido.km, "km").toFixed(3);

  const { tipo, tablero, material, provincia, observaciones, longitud, luz } = pedido;
  const estados = Object.entries(pedido.estados ?? {}).map(([c, estado]) => [`estado.${c}`, estado]);
  const pedidos = { tipo, tablero, longitud, luz, material, provincia, ...Object.fromEntries(estados), observaciones };
  for (const [nombre, valor] of Object.entries(pedidos)) {
    if (valor === undefined) continue;
    const campo = nombre as CampoCorregibleDeObra;
    if (valor === null) {
      // Que nunca se supo no es algo que cambie un día.
      if (caso.caso === "cambio") {
        errores.push({ campo, mensaje: "«Sin dato» va solo con «mal-cargado»: dice que nunca se supo" });
      }
      valores[campo] = null;
      continue;
    }
    const textos = TEXTOS[campo];
    const leido = textos ? textos.leer(String(valor)) : normalizarKm(valor as number, campo).toFixed(3);
    if (leido === null || (!textos && Number(leido) <= 0)) {
      errores.push({ campo, mensaje: textos?.admite ?? "Los metros son un número mayor que cero" });
      continue;
    }
    valores[campo] = leido;
  }
  if (errores.length === 0 && Object.keys(valores).length === 0) {
    errores.push({ campo: "km", mensaje: "Indicá qué se corrige: el km o un dato del listado" });
  }
  if (errores.length > 0) throw obraDeArteInvalida(errores);
  return { ...caso, valores };
}

/**
 * Qué se agrega para cada campo pedido, según sus valores en el tiempo. Un campo que ya tiene ese valor no se toca; si
 * ninguno cambia, 409. Rechaza (422) una fecha en que la OdA todavía no regía, un «cambio» desde el mismo día en que
 * empieza un valor (es «mal-cargado») y el tablero de una clase que no tiene (anexo IV 5.3.1.1), también si es el que ya
 * estaba guardado.
 */
export function decidirCorreccionDeObra(
  pedida: CorreccionDeObraPedida,
  enElTiempo: Record<CampoCorregibleDeObra, readonly TramoDeValor[]>,
): CampoDeObraCorregido[] {
  const corregidos: CampoDeObraCorregido[] = [];
  for (const campo of CAMPOS_CORREGIBLES_DE_OBRA) {
    const valor = pedida.valores[campo];
    if (valor === undefined) continue;
    const tramo = tramoPedido(pedida, enElTiempo[campo], "La obra de arte");
    if (tramo.valor === valor) continue;
    const vigenteDesde =
      tramo.valor === null
        ? // Ahí no había un valor que desmentir: vale desde el día pedido, también el primero.
          ((pedida.caso === "cambio" ? pedida.fecha : null) ?? tramo.vigenteDesde)
        : inicioDeLaCorreccion(pedida, tramo, tramo.valor);
    corregidos.push({ campo, anterior: tramo.valor, valor, vigenteDesde, vigenteHasta: tramo.vigenteHasta });
  }
  if (typeof pedida.valores.tablero === "string") {
    const nuevo = corregidos.find((c) => c.campo === "tipo");
    const guardado = tramoPedido(pedida, enElTiempo.tablero, "La obra de arte");
    // Si el tablero no cambia, los días son los de la clase nueva o, sin ella, los que toca el pedido.
    const dias = corregidos.find((c) => c.campo === "tablero") ??
      nuevo ?? { ...guardado, vigenteDesde: pedida.fecha ?? guardado.vigenteDesde };
    const otros = enElTiempo.tipo.filter((t) => !nuevo || !rigeEn(t, nuevo.vigenteDesde));
    const tipos = nuevo ? [...otros, nuevo] : otros;
    if (!tipos.some((t) => seSuperponen(t, dias) && tieneTablero(t.valor))) {
      const mensaje = "En esos días la obra de arte es de una clase que no tiene tablero";
      throw obraDeArteInvalida([{ campo: "tablero", mensaje }]);
    }
  }
  if (corregidos.length === 0) throw conflicto("La obra de arte ya tiene esos datos en esa fecha");
  return corregidos;
}

/** Los datos de una OdA como se leen, desde lo que rige de cada campo. `textos` son los del anexo, por campo. */
export function datosDeObra(
  valores: Omit<ValoresDeObra, "km">,
  textos: Readonly<Record<string, string>>,
): DatosDeObraDeArte {
  const sinDato = (campo: string): CampoSinDato => ({ sinDato: true, texto: textos[campo] ?? "" });
  const { tipo, tablero, longitud, luz, material, provincia, observaciones } = valores;
  const estado = (c: ComponenteDeObra) => {
    const texto = valores[`estado.${c}`];
    return (texto === null ? null : leerEstado(texto)) ?? sinDato(`estado.${c}`);
  };
  return {
    tipo: (tipo as Exclude<DatosDeObraDeArte["tipo"], CampoSinDato> | null) ?? sinDato("tipo"),
    // Si se corrigió la clase, el tablero que se había cargado no se lee en una que no tiene.
    tablero: tieneTablero(tipo)
      ? ((tablero as Exclude<DatosDeObraDeArte["tablero"], CampoSinDato>) ?? sinDato("tablero"))
      : null,
    longitud: longitud === null ? sinDato("longitud") : Number(longitud),
    luz: luz === null ? sinDato("luz") : Number(luz),
    material: material ?? sinDato("material"),
    provincia: (provincia as Exclude<DatosDeObraDeArte["provincia"], CampoSinDato> | null) ?? sinDato("provincia"),
    estados: Object.fromEntries(COMPONENTES_DE_OBRA.map((c) => [c, estado(c)])) as DatosDeObraDeArte["estados"],
    observaciones,
  };
}

/**
 * La calificación del inventario inicial que sale de un estado general corregido (REQ-RED-018), con la misma regla que la
 * importación; `null` si no trae ninguna.
 */
export function calificacionDelEstadoCorregido(
  codigos: string | null,
): { calificacion: Calificacion; valorOriginal: string } | null {
  const estado = codigos === null ? null : leerEstado(codigos);
  return estado && calificacionDelEstado(estado);
}
