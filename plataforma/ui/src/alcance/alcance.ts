// Alcance de trabajo de la web: la línea y el ramal que filtran todas las pantallas (docs/diseno/layout-panel.md §3
// y §5, tarea T0-33). El selector solo ofrece lo que el login permite (REQ-PLA-006; contrato 7.2.10.2: cada empresa
// ve solo lo suyo; técnico 10.2: la CNRT ve todo, en solo lectura). Es interfaz: quien filtra de verdad es la API,
// con el alcance del token que valida @crm/identidad.

import { coincide } from "../logica/texto.ts";

export { coincide };

/** Una dimensión del alcance sin restricción (el `*` de Keycloak). El mismo valor que en @crm/identidad. */
export const SIN_RESTRICCION = "sin-restriccion";

export type Ambito = typeof SIN_RESTRICCION | readonly string[];

/** Las líneas y los ramales que el usuario del login puede ver. */
export type AlcancePermitido = { lineas: Ambito; ramales: Ambito };

/** Mínimo privilegio: sin sesión o sin los claims de alcance, no hay líneas ni ramales. */
export const SIN_ALCANCE: AlcancePermitido = { lineas: [], ramales: [] };

export type Linea = { id: string; nombre: string; sigla: string };

/** Las tres líneas de la concesión (licitación 504/2-0004-LPU26), con el id que usan los claims `lineas`. */
export const LINEAS: readonly Linea[] = [
  { id: "belgrano", nombre: "Belgrano", sigla: "LB" },
  { id: "san-martin", nombre: "San Martín", sigla: "LSM" },
  { id: "urquiza", nombre: "Urquiza", sigla: "LU" },
];

/** Lo que se elige: una línea (o todas, `null`) y un ramal (o todos, `null`). */
export type AlcanceElegido = { linea: string | null; ramal: string | null };

export type OpcionDeAlcance = AlcanceElegido & {
  clave: string;
  /** La línea en palabras: «Belgrano», «Todas las líneas». */
  texto: string;
  /** El ramal en palabras: «Ramal C3», «Todos los ramales». */
  detalle: string;
  /** Lo que se ve con la barra colapsada: LB, LSM, LU o «Todas». */
  sigla: string;
};

export type OpcionesDeAlcance = {
  opciones: OpcionDeAlcance[];
  /**
   * El usuario puede ver todos los ramales pero no hay catálogo de la red con qué elegirlos. Solo vale sin catálogo
   * (el comportamiento anterior a ADR 0014); con catálogo, el estado de los ramales lo da `estadoDeRamales`.
   * @deprecated Usar `estadoDeRamales` (en el contexto, `ramales`). Queda hasta que apps/web pase el catálogo (T1-63).
   */
  ramalesPendientes: boolean;
};

/** Un ramal del catálogo de la red: `id` es el que usan los claims `ramales` y la API; `nombre`, el que se lee. */
export type RamalDelCatalogo = { id: string; nombre: string };

/**
 * Los ramales de la red agrupados por línea (`codigo` es el id de la línea en los claims), como los entrega la web
 * desde `GET /red/ramales` (ADR 0014, opción A). `@crm/ui` no sabe de dónde salen: solo los cruza con el login. No
 * da permisos: lo que el usuario puede elegir sale siempre del token (REQ-PLA-006).
 */
export type CatalogoDeRamales = {
  estado: "cargando" | "error" | "listo";
  lineas: readonly { codigo: string; ramales: readonly RamalDelCatalogo[] }[];
  /** Por qué falló o por qué no hay ramales, en palabras para el usuario. */
  motivo?: string;
};

/** Qué pasa con los ramales del selector: el selector lo dice en lugar de inventar ramales de ejemplo. */
export type EstadoDeRamales =
  /** La web no pasó catálogo: no hay listado de la red con qué elegir ramales. */
  | { estado: "sin-catalogo" }
  | { estado: "cargando" }
  | { estado: "error"; motivo: string }
  /** El catálogo llegó, pero no trae ningún ramal de las líneas y ramales que el login permite. */
  | { estado: "sin-ramales"; motivo: string }
  | { estado: "listo" };

const claveDe = (linea: string | null, ramal: string | null) => `${linea ?? "todas"}:${ramal ?? "todos"}`;

/** Los ramales del catálogo de cada línea permitida que el claim `ramales` permite, sin repetidos (REQ-PLA-006). */
function ramalesDelCatalogo(
  lineas: readonly Linea[],
  ramales: Ambito,
  catalogo: CatalogoDeRamales,
): Map<string, RamalDelCatalogo[]> {
  const porLinea = new Map<string, RamalDelCatalogo[]>();
  for (const linea of lineas) {
    const vistos = new Set<string>();
    const permitidos: RamalDelCatalogo[] = [];
    for (const del of catalogo.lineas) {
      if (del.codigo !== linea.id) continue;
      for (const ramal of del.ramales) {
        if (vistos.has(ramal.id)) continue;
        if (ramales !== SIN_RESTRICCION && !ramales.includes(ramal.id)) continue;
        vistos.add(ramal.id);
        permitidos.push(ramal);
      }
    }
    porLinea.set(linea.id, permitidos);
  }
  return porLinea;
}

const lineasDe = (lineas: Ambito) =>
  lineas === SIN_RESTRICCION ? LINEAS : LINEAS.filter((l) => lineas.includes(l.id));

/**
 * Las opciones del selector para el alcance del login, en el orden en que se muestran. Con `catalogo` listo (ADR
 * 0014), cada línea ofrece sus ramales del catálogo que el claim permite; sin él, o mientras carga o si falló, los
 * ramales del claim, como antes.
 */
export function opcionesDeAlcance(
  { lineas, ramales }: AlcancePermitido,
  catalogo?: CatalogoDeRamales,
): OpcionesDeAlcance {
  const todasLasLineas = lineas === SIN_RESTRICCION;
  const lineasPermitidas = lineasDe(lineas);
  if (lineasPermitidas.length === 0) return { opciones: [], ramalesPendientes: false };

  const todosLosRamales = ramales === SIN_RESTRICCION;
  const detalleGeneral = todosLosRamales ? "Todos los ramales" : "Todos tus ramales";

  const opcion = (linea: Linea | null, ramal: RamalDelCatalogo | null, texto: string): OpcionDeAlcance => ({
    clave: claveDe(linea?.id ?? null, ramal?.id ?? null),
    linea: linea?.id ?? null,
    ramal: ramal?.id ?? null,
    texto,
    detalle: ramal ? `Ramal ${ramal.nombre}` : detalleGeneral,
    sigla: linea?.sigla ?? "Todas",
  });

  // Sin catálogo listo (no hay, carga o falló), los ramales del claim valen para cada línea (no se sabe de qué línea
  // es cada uno): quien tiene ramales asignados no los pierde mientras la red no responde. Quien ve todos los ramales
  // no tiene ramales sueltos hasta que llega el catálogo.
  const delClaim = (todosLosRamales ? [] : ramales).map((id) => ({ id, nombre: id }));
  const conCatalogo = catalogo?.estado === "listo";
  const porLinea = conCatalogo
    ? ramalesDelCatalogo(lineasPermitidas, ramales, catalogo)
    : new Map(lineasPermitidas.map((l) => [l.id, delClaim]));
  const ramalesDe = (linea: Linea) => porLinea.get(linea.id) ?? [];

  // Con un solo ramal asignado, «todos tus ramales» y ese ramal son lo mismo: se ofrece solo el ramal. Con catálogo,
  // además, ese ramal tiene que estar en la red de alguna de sus líneas.
  const ofrecidos = conCatalogo ? lineasPermitidas.flatMap(ramalesDe) : delClaim;
  const ramalUnico = delClaim.length === 1 && ofrecidos.length === 1 ? (ofrecidos[0] ?? null) : null;

  const opciones: OpcionDeAlcance[] = [];
  if (lineasPermitidas.length > 1) {
    opciones.push(opcion(null, ramalUnico, todasLasLineas ? "Todas las líneas" : "Todas tus líneas"));
  }
  for (const linea of lineasPermitidas) {
    const deLaLinea = ramalesDe(linea);
    // Restringido a un solo ramal en esta línea: ese ramal es «todos tus ramales» de la línea.
    if (!todosLosRamales && deLaLinea.length === 1 && deLaLinea[0]) {
      opciones.push(opcion(linea, deLaLinea[0], linea.nombre));
      continue;
    }
    opciones.push(opcion(linea, null, linea.nombre));
    for (const ramal of deLaLinea) opciones.push(opcion(linea, ramal, linea.nombre));
  }
  return { opciones, ramalesPendientes: todosLosRamales && !catalogo };
}

/** El estado de los ramales que ofrece el selector, con el motivo cuando no hay o falló (ADR 0014). */
export function estadoDeRamales({ lineas, ramales }: AlcancePermitido, catalogo?: CatalogoDeRamales): EstadoDeRamales {
  if (!catalogo) return { estado: "sin-catalogo" };
  if (catalogo.estado === "cargando") return { estado: "cargando" };
  if (catalogo.estado === "error") {
    return { estado: "error", motivo: catalogo.motivo ?? "No se pudo cargar el listado de ramales." };
  }
  const lineasPermitidas = lineasDe(lineas);
  // Sin líneas no hay ramales que mostrar, pero no por la red ni por los ramales asignados (REQ-PLA-006).
  if (lineasPermitidas.length === 0) return { estado: "sin-ramales", motivo: "Sin líneas asignadas" };
  const porLinea = ramalesDelCatalogo(lineasPermitidas, ramales, catalogo);
  if ([...porLinea.values()].some((r) => r.length > 0)) return { estado: "listo" };
  const motivo =
    catalogo.motivo ??
    (ramales === SIN_RESTRICCION
      ? "Todavía no hay ramales cargados en la red de tus líneas."
      : "Ninguno de los ramales que tenés asignados está cargado en la red.");
  return { estado: "sin-ramales", motivo };
}

/** Las opciones que contienen cada palabra de la consulta en la línea, el ramal o la sigla. */
export function filtrarOpciones(opciones: readonly OpcionDeAlcance[], consulta: string): OpcionDeAlcance[] {
  return opciones.filter((o) => coincide(`${o.texto} ${o.detalle} ${o.sigla}`, consulta));
}

const esElegido = (valor: unknown): valor is AlcanceElegido => {
  if (typeof valor !== "object" || valor === null) return false;
  const { linea, ramal } = valor as Record<string, unknown>;
  const valido = (v: unknown) => v === null || typeof v === "string";
  return valido(linea) && valido(ramal);
};

/**
 * La opción que rige: la elegida (o guardada) si el usuario todavía la puede elegir; si no, la primera. `null` si
 * el usuario no tiene ninguna línea.
 */
export function opcionVigente(elegido: unknown, opciones: readonly OpcionDeAlcance[]): OpcionDeAlcance | null {
  const encontrada = esElegido(elegido)
    ? opciones.find((o) => o.linea === elegido.linea && o.ramal === elegido.ramal)
    : undefined;
  return encontrada ?? opciones[0] ?? null;
}

/** El primer tramo de las migas: «Todas las líneas», «Belgrano» o «Belgrano · Ramal C3». */
export function textoDeMiga(opcion: OpcionDeAlcance | null): string {
  if (!opcion) return "Sin líneas asignadas";
  return opcion.ramal ? `${opcion.texto} · ${opcion.detalle}` : opcion.texto;
}
