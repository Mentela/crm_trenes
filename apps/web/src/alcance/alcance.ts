// Alcance de trabajo de la web: la línea y el ramal que filtran todas las pantallas (docs/diseno/layout-panel.md §3
// y §5, tarea T0-33). El selector solo ofrece lo que el login permite (REQ-PLA-006; contrato 7.2.10.2: cada empresa
// ve solo lo suyo; técnico 10.2: la CNRT ve todo, en solo lectura). Es interfaz: quien filtra de verdad es la API,
// con el alcance del token que valida @crm/identidad.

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
   * El usuario puede ver todos los ramales pero todavía no se pueden elegir: no existe el listado de la red
   * (`GET /red/ramales`). El selector lo dice en lugar de inventar ramales de ejemplo.
   */
  ramalesPendientes: boolean;
};

const claveDe = (linea: string | null, ramal: string | null) => `${linea ?? "todas"}:${ramal ?? "todos"}`;

/** Las opciones del selector para el alcance del login, en el orden en que se muestran. */
export function opcionesDeAlcance({ lineas, ramales }: AlcancePermitido): OpcionesDeAlcance {
  const todasLasLineas = lineas === SIN_RESTRICCION;
  const lineasPermitidas = todasLasLineas ? LINEAS : LINEAS.filter((l) => lineas.includes(l.id));
  if (lineasPermitidas.length === 0) return { opciones: [], ramalesPendientes: false };

  const todosLosRamales = ramales === SIN_RESTRICCION;
  const ramalesPermitidos = todosLosRamales ? [] : ramales;
  // Con un solo ramal asignado, «todos tus ramales» y ese ramal son lo mismo: se ofrece solo el ramal.
  const ramalUnico = ramalesPermitidos.length === 1 ? (ramalesPermitidos[0] ?? null) : null;
  const detalleGeneral = todosLosRamales ? "Todos los ramales" : "Todos tus ramales";

  const opcion = (linea: Linea | null, ramal: string | null, texto: string): OpcionDeAlcance => ({
    clave: claveDe(linea?.id ?? null, ramal),
    linea: linea?.id ?? null,
    ramal,
    texto,
    detalle: ramal ? `Ramal ${ramal}` : detalleGeneral,
    sigla: linea?.sigla ?? "Todas",
  });

  const opciones: OpcionDeAlcance[] = [];
  if (lineasPermitidas.length > 1) {
    opciones.push(opcion(null, ramalUnico, todasLasLineas ? "Todas las líneas" : "Todas tus líneas"));
  }
  for (const linea of lineasPermitidas) {
    if (ramalUnico) {
      opciones.push(opcion(linea, ramalUnico, linea.nombre));
      continue;
    }
    opciones.push(opcion(linea, null, linea.nombre));
    for (const ramal of ramalesPermitidos) opciones.push(opcion(linea, ramal, linea.nombre));
  }
  return { opciones, ramalesPendientes: todosLosRamales };
}

/** Minúsculas y sin tildes: «Martín» = «martin». */
const normalizar = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("es-AR");

/** El texto contiene cada palabra de la consulta, sin mirar tildes ni mayúsculas. Sin consulta, coincide. */
export function coincide(texto: string, consulta: string): boolean {
  const normalizado = normalizar(texto);
  return normalizar(consulta)
    .split(/\s+/)
    .filter(Boolean)
    .every((p) => normalizado.includes(p));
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
