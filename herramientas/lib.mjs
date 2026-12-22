// Funciones puras de las herramientas del repo (límites, trazabilidad, tareas, evaluación de PR).
// Tienen tests en lib.test.mjs. Las herramientas que leen disco o llaman a git/gh solo las envuelven.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export const raiz = path.resolve(import.meta.dirname, "..");

/** Lista archivos recursivamente, salteando node_modules, dist y carpetas ocultas. */
export function listarArchivos(dir, filtro = () => true) {
  const salida = [];
  let entradas;
  try {
    entradas = readdirSync(dir);
  } catch {
    return salida;
  }
  for (const nombre of entradas) {
    if (nombre === "node_modules" || nombre === "dist" || nombre.startsWith(".")) continue;
    const ruta = path.join(dir, nombre);
    if (statSync(ruta).isDirectory()) salida.push(...listarArchivos(ruta, filtro));
    else if (filtro(ruta)) salida.push(ruta);
  }
  return salida;
}

/** Paquetes del workspace: { nombre: "@crm/sucesos", tipo: "modulos", carpeta: "modulos/sucesos", scripts }. */
export function paquetesDelWorkspace(base = raiz) {
  const paquetes = [];
  for (const tipo of ["apps", "plataforma", "modulos"]) {
    let carpetas = [];
    try {
      carpetas = readdirSync(path.join(base, tipo));
    } catch {
      continue;
    }
    for (const c of carpetas) {
      try {
        const pkg = JSON.parse(readFileSync(path.join(base, tipo, c, "package.json"), "utf8"));
        paquetes.push({ nombre: pkg.name, tipo, carpeta: `${tipo}/${c}`, scripts: pkg.scripts ?? {} });
      } catch {
        // carpeta sin package.json: no es un paquete
      }
    }
  }
  return paquetes;
}

// ------------------------------------------------------------------------------------------------
// Límites entre módulos (ADR 0001)
// ------------------------------------------------------------------------------------------------

export const EXTENSIONES_CODIGO = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/** Saca comentarios de línea y de bloque sin tocar el contenido de los strings. */
export function sinComentarios(codigo) {
  let salida = "";
  let i = 0;
  let enString = null;
  while (i < codigo.length) {
    const c = codigo[i];
    const sig = codigo[i + 1];
    if (enString) {
      salida += c;
      if (c === "\\") {
        salida += sig ?? "";
        i += 2;
        continue;
      }
      if (c === enString) enString = null;
      i++;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      enString = c;
      salida += c;
      i++;
      continue;
    }
    if (c === "/" && sig === "/") {
      while (i < codigo.length && codigo[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && sig === "*") {
      const fin = codigo.indexOf("*/", i + 2);
      i = fin < 0 ? codigo.length : fin + 2;
      continue;
    }
    salida += c;
    i++;
  }
  return salida;
}

const REGEX_IMPORT =
  /(?:^|[^\w$.])(?:import|export)\s[^;]*?\sfrom\s*["']([^"']+)["']|(?:^|[^\w$.])import\s*\(\s*["']([^"']+)["']\s*\)|(?:^|[^\w$.])import\s+["']([^"']+)["']|(?:^|[^\w$.])require\s*\(\s*["']([^"']+)["']\s*\)/g;

export function importsDe(codigo) {
  const salida = [];
  for (const m of sinComentarios(codigo).matchAll(REGEX_IMPORT)) salida.push(m[1] ?? m[2] ?? m[3] ?? m[4]);
  return salida;
}

const dentroDe = (ruta, carpeta) => ruta === carpeta || ruta.startsWith(`${carpeta}/`);

/**
 * Reglas de límites (ADR 0001):
 * - un módulo importa plataforma y solo `@crm/<otro>/contratos` de otros módulos;
 * - la plataforma nunca importa módulos;
 * - nadie importa una app;
 * - ningún import relativo sale de la carpeta de su paquete.
 */
export function violacionesDeImport({ archivo, especificador, paquete, paquetes }) {
  if (especificador.startsWith(".")) {
    const destino = path.posix.normalize(path.posix.join(path.posix.dirname(archivo), especificador));
    if (!dentroDe(destino, paquete.carpeta)) {
      return [
        `${archivo}: el import relativo "${especificador}" sale de ${paquete.carpeta}; usá el paquete @crm/… correspondiente`,
      ];
    }
    return [];
  }
  if (!especificador.startsWith("@crm/")) return [];
  const [, nombreCorto, ...resto] = especificador.split("/");
  const nombre = `@crm/${nombreCorto}`;
  const destino = paquetes.find((p) => p.nombre === nombre);
  if (!destino) return [`${archivo}: importa ${especificador}, que no es un paquete del workspace`];
  if (destino.nombre === paquete.nombre) return [];
  if (destino.tipo === "apps") return [`${archivo}: nadie importa una app (${nombre})`];
  if (paquete.tipo === "plataforma" && destino.tipo === "modulos") {
    return [`${archivo}: la plataforma no puede depender del módulo ${nombre}`];
  }
  if (paquete.tipo === "modulos" && destino.tipo === "modulos" && resto.join("/") !== "contratos") {
    return [`${archivo}: un módulo solo puede importar "${nombre}/contratos" de otro módulo, no "${especificador}"`];
  }
  return [];
}

/**
 * El `contratos.ts` de un módulo es lo único que otro módulo puede importar (ADR 0001 y 0009): tipos, eventos,
 * interfaces de puertos y funciones puras de `dominio/`. Si reexportara la implementación, el control de imports no
 * lo vería: un archivo de contratos solo puede traer, con imports relativos, otros contratos o `dominio/`.
 */
export function violacionesDeContratos({ archivo, especificador, paquete }) {
  if (paquete.tipo !== "modulos" || !especificador.startsWith(".")) return [];
  const src = `${paquete.carpeta}/src`;
  const relativoAlSrc = (ruta) => (dentroDe(ruta, src) ? ruta.slice(src.length + 1) : null);
  const esContratos = (ruta) => /^contratos(\.[a-z]+)?$|^contratos\//.test(ruta);
  const origen = relativoAlSrc(archivo);
  if (origen === null || !esContratos(origen)) return [];
  const destino = relativoAlSrc(path.posix.normalize(path.posix.join(path.posix.dirname(archivo), especificador)));
  if (destino !== null && (esContratos(destino) || dentroDe(destino, "dominio"))) return [];
  return [`${archivo}: los contratos solo importan otros contratos o dominio/, no "${especificador}" (ADR 0009)`];
}

/**
 * Ciclos entre paquetes del workspace (ADR 0009): dos módulos que se importan entre sí no tienen orden de
 * construcción. Recibe las aristas nombre → nombres importados y devuelve cada ciclo una vez ("a → b → a"),
 * empezando por el nombre menor.
 */
export function ciclosEntrePaquetes(aristas) {
  const ciclos = new Set();
  const visitar = (nodo, camino) => {
    for (const siguiente of aristas.get(nodo) ?? []) {
      const i = camino.indexOf(siguiente);
      if (i >= 0) {
        const ciclo = camino.slice(i);
        const menor = ciclo.indexOf([...ciclo].sort()[0]);
        const rotado = [...ciclo.slice(menor), ...ciclo.slice(0, menor)];
        ciclos.add([...rotado, rotado[0]].join(" → "));
      } else visitar(siguiente, [...camino, siguiente]);
    }
  };
  for (const nodo of [...aristas.keys()].sort()) visitar(nodo, [nodo]);
  return [...ciclos].sort();
}

/** Esquema de base de un módulo: el nombre de su carpeta con guiones bajos (modulos/material-rodante → material_rodante). */
export const esquemaDe = (paquete) => paquete.carpeta.split("/")[1].replaceAll("-", "_");

const REGEX_SQL_TABLA =
  /\b(?:from|join|into|update|references|table|truncate)\s+(?:only\s+)?"?([a-z_][a-z0-9_]*)"?\s*\.\s*"?[a-z_]/gi;
const REGEX_KYSELY_TABLA =
  /\.(?:selectFrom|insertInto|updateTable|deleteFrom|mergeInto|innerJoin|leftJoin|rightJoin|fullJoin|with)\s*\(\s*["'`]([a-z_][a-z0-9_]*)\./g;
const REGEX_KYSELY_ESQUEMA = /\.withSchema\s*\(\s*["'`]([a-z_][a-z0-9_]*)["'`]\s*\)/g;

/**
 * Un módulo no consulta tablas del esquema de otro módulo (ADR 0001). Chequeo básico sobre SQL y Kysely:
 * no detecta listas separadas por coma (`from a.t, b.t`) ni SQL armado dinámicamente. La revisión lo cubre.
 */
export function violacionesDeEsquema({ archivo, codigo, paquete, paquetes }) {
  if (paquete.tipo !== "modulos") return [];
  const propio = esquemaDe(paquete);
  const ajenos = new Set(paquetes.filter((p) => p.tipo === "modulos" && p !== paquete).map(esquemaDe));
  const salida = [];
  const texto = archivo.endsWith(".sql") ? codigo : sinComentarios(codigo);
  for (const regex of [REGEX_SQL_TABLA, REGEX_KYSELY_TABLA, REGEX_KYSELY_ESQUEMA]) {
    for (const m of texto.matchAll(regex)) {
      const esquema = m[1].toLowerCase();
      if (esquema !== propio && ajenos.has(esquema)) {
        salida.push(
          `${archivo}: usa una tabla del esquema "${esquema}", que es de otro módulo; usá sus contratos o eventos`,
        );
      }
    }
  }
  return [...new Set(salida)];
}

// ------------------------------------------------------------------------------------------------
// Requisitos y trazabilidad (ADR 0006)
// ------------------------------------------------------------------------------------------------

export const ESTADOS_REQUISITO = ["pendiente", "en-curso", "hecho", "bloqueado"];
export const esArchivoDeRequisitos = (ruta) => /(^|[\\/])[A-Z]{2,4}\.md$/.test(ruta) && !/README\.md$/.test(ruta);

/** Requisitos de plan/requisitos/<COD>.md: [{ id, estado, archivo }]. */
export function parsearRequisitos(texto, archivo = "") {
  const requisitos = [];
  const bloques = texto.split(/^### /m).slice(1);
  for (const bloque of bloques) {
    const id = bloque.match(/^(REQ-[A-Z]{2,4}-\d{3})/)?.[1];
    if (!id) continue;
    const estado = bloque.match(/^- Estado:\s*([a-zñ-]+)/im)?.[1]?.toLowerCase() ?? "pendiente";
    requisitos.push({ id, estado, archivo });
  }
  return requisitos;
}

// it/test/describe con modificadores que corren (concurrent, sequential, serial, each(...), each`tabla`, for(...)).
const REGEX_TITULO_TEST =
  /(?:^|[^\w$.])(?:it|test|describe)(?:\.(?:concurrent|sequential|serial|(?:each|for)\s*(?:\([^)]*\)|`[^`]*`)))?\s*\(\s*(["'`])((?:\\.|(?!\1)[\s\S])*?)\1/g;

/** Bloques de requisitos { id → texto sin la línea "- Estado:" } y su estado, para comparar versiones. */
export function bloquesDeRequisitos(texto = "") {
  const salida = new Map();
  const partes = texto.split(/^### /m);
  salida.set("__encabezado__", { cuerpo: partes[0] ?? "", estado: null });
  for (const bloque of partes.slice(1)) {
    const id = bloque.match(/^(REQ-[A-Z]{2,4}-\d{3})/)?.[1] ?? `__sin_id_${salida.size}`;
    const estado = bloque.match(/^- Estado:\s*([a-zñ-]+)\s*$/im)?.[1]?.toLowerCase() ?? null;
    const cuerpo = bloque.replace(/^- Estado:.*$/im, "").replace(/\s+$/, "");
    salida.set(id, { cuerpo, estado });
  }
  return salida;
}

/**
 * Cambios entre dos versiones de un archivo de requisitos. `otros` lista todo lo que no es un cambio de
 * estado (texto editado, requisitos agregados o borrados); `estados` los ids cuyo estado cambió.
 */
export function cambiosDeRequisitos(base, cabeza) {
  const a = bloquesDeRequisitos(base);
  const b = bloquesDeRequisitos(cabeza);
  const otros = [];
  const estados = [];
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(id);
    const y = b.get(id);
    if (!x || !y) otros.push(`${id} ${x ? "borrado" : "agregado"}`);
    else if (x.cuerpo !== y.cuerpo) otros.push(`${id} editado`);
    else if (x.estado !== y.estado) estados.push({ id, de: x.estado, a: y.estado });
  }
  return { otros, estados };
}

/** Requisitos nombrados en el título de un test que corre (no cuenta comentarios ni tests salteados). */
export function requisitosEnTests(codigo) {
  const ids = new Set();
  for (const m of sinComentarios(codigo).matchAll(REGEX_TITULO_TEST)) {
    for (const id of m[2].match(/REQ-[A-Z]{2,4}-\d{3}/g) ?? []) ids.add(id);
  }
  return [...ids];
}

// ------------------------------------------------------------------------------------------------
// Tareas (plan/tareas)
// ------------------------------------------------------------------------------------------------

export const ESTADOS_TAREA = ["pendiente", "lista", "en-curso", "hecha", "bloqueada"];
const CLAVES_OBLIGATORIAS = ["id", "titulo", "etapa", "modulo", "estado", "depende", "requisitos", "requiere_humano"];

/** Frontmatter de una tarea, validado. Lanza con un mensaje claro si está mal formado. */
export function parsearTarea(texto, archivo = "") {
  const m = texto.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) throw new Error(`${archivo}: falta el frontmatter (--- … ---) al principio`);
  const tarea = { archivo };
  for (const linea of m[1].split(/\r?\n/)) {
    if (!linea.trim()) continue;
    const kv = linea.match(/^([a-z_]+):\s*(.*?)\s*$/);
    if (!kv) throw new Error(`${archivo}: línea de frontmatter inválida: "${linea}"`);
    const [, clave, valor] = kv;
    if (clave === "depende" || clave === "requisitos") {
      if (!/^\[.*\]$/.test(valor))
        throw new Error(`${archivo}: "${clave}" tiene que ser una lista [a, b] (puede ser [])`);
      tarea[clave] = valor
        .slice(1, -1)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (clave === "requiere_humano") {
      if (valor !== "true" && valor !== "false")
        throw new Error(`${archivo}: "requiere_humano" tiene que ser true o false`);
      tarea[clave] = valor === "true";
    } else tarea[clave] = valor;
  }
  for (const clave of CLAVES_OBLIGATORIAS) {
    if (!(clave in tarea)) throw new Error(`${archivo}: falta "${clave}" en el frontmatter`);
  }
  // Dos o tres dígitos: una etapa puede pasar de 99 tareas.
  if (!/^T\d+-\d{2,3}$/.test(tarea.id)) throw new Error(`${archivo}: id "${tarea.id}" inválido (T<etapa>-<NN>)`);
  if (!ESTADOS_TAREA.includes(tarea.estado)) {
    throw new Error(`${archivo}: estado "${tarea.estado}" inválido; usá ${ESTADOS_TAREA.join(", ")}`);
  }
  if (!/^\d+$/.test(tarea.etapa)) throw new Error(`${archivo}: etapa "${tarea.etapa}" inválida`);
  tarea.etapa = Number(tarea.etapa);
  return tarea;
}

/** Etapa en curso: la más baja con alguna tarea que no esté hecha. Null si todo está hecho. */
export function etapaEnCurso(tareas) {
  const abiertas = tareas.filter((t) => t.estado !== "hecha").map((t) => t.etapa);
  return abiertas.length ? Math.min(...abiertas) : null;
}

/** Tareas que se pueden tomar ya: estado lista, dependencias hechas, de la etapa en curso y sin PR abierta. */
export function tareasListas(tareas, { excluir = [] } = {}) {
  const porId = new Map(tareas.map((t) => [t.id, t]));
  const etapa = etapaEnCurso(tareas);
  const excluidas = new Set(excluir);
  return tareas.filter(
    (t) =>
      t.estado === "lista" &&
      t.etapa === etapa &&
      !excluidas.has(t.id) &&
      t.depende.every((d) => porId.get(d)?.estado === "hecha"),
  );
}

/**
 * Elige hasta `max` tareas listas de módulos distintos, en orden de id. Los módulos de las tareas excluidas
 * (con PR abierta o ya tomadas) cuentan como ocupados: dos agentes nunca trabajan el mismo módulo a la vez.
 */
export function elegirTanda(tareas, max, opciones = {}) {
  const elegidas = [];
  const excluidas = new Set(opciones.excluir ?? []);
  // Una tarea ya hecha no ocupa su módulo: la siguiente del mismo módulo se puede tomar.
  const modulos = new Set(tareas.filter((t) => excluidas.has(t.id) && t.estado !== "hecha").map((t) => t.modulo));
  const ordenadas = tareasListas(tareas, opciones).sort((a, b) => a.id.localeCompare(b.id, "es", { numeric: true }));
  for (const t of ordenadas) {
    if (modulos.has(t.modulo)) continue;
    elegidas.push(t);
    modulos.add(t.modulo);
    if (elegidas.length >= max) break;
  }
  return elegidas;
}

/** Resumen para el orquestador: etapa en curso, si está completa y la tanda. */
export function resumenParaOrquestador(tareas, max, opciones = {}) {
  const etapa = etapaEnCurso(tareas);
  const deLaEtapa = tareas.filter((t) => t.etapa === etapa);
  return {
    etapaActual: etapa,
    etapaCompleta: etapa === null,
    pendientesDeLaEtapa: deLaEtapa.filter((t) => t.estado !== "hecha").map((t) => `${t.id}:${t.estado}`),
    tareas: elegirTanda(tareas, max, opciones),
  };
}

// ------------------------------------------------------------------------------------------------
// Evaluación de una PR antes de integrarla (ADR 0007). La decisión es de este código, no de un agente.
// Regla por defecto: lo que no está explícitamente permitido pide una persona. Toda comparación de
// rutas es sin distinguir mayúsculas (Windows/NTFS abre "claude.md" al pedir "CLAUDE.md").
// ------------------------------------------------------------------------------------------------

/** En la raíz del repo (en minúsculas): rutas que controlan cómo se construye, verifica y despliega el sistema. */
export const CONTROL_EN_RAIZ = [
  ".claude/",
  ".github/",
  "herramientas/",
  "scripts/",
  "infra/",
  "lefthook.yml",
  "biome.json",
  "vitest.config.ts",
  "tsconfig.base.json",
  "pnpm-workspace.yaml",
  "package.json",
  ".npmrc",
  ".gitignore",
  ".gitattributes",
  ".mcp.json",
  "docker-compose.yml",
  ".env.example",
];
/** En cualquier carpeta: archivos que gobiernan a los agentes o a las herramientas (CLAUDE.local.md incluido). */
const CONTROL_POR_NOMBRE =
  /(^|\/)(claude[^/]*\.md|agents[^/]*\.md|biome\.jsonc?|vitest\.(config|workspace)[^/]*|\.npmrc|\.gitattributes|\.mcp\.json|lefthook[^/]*\.ya?ml|\.pnpmfile\.c?js|package\.(yaml|yml|json5))$/i;
const CONTROL_POR_CARPETA = /(^|\/)\.(claude|github|husky)\//i;
/** STC, boletines de vía, tráfico y el modo degradado (ADR 0019): riesgo en la operación, siempre en prioridad alta. */
const RIESGO_EN_LA_OPERACION = [
  "modulos/stc/",
  "modulos/boletines/",
  "modulos/trafico/",
  "apps/api/src/mododegradado.ts",
];
/** Lo que siempre es sensible, sea cual sea la tarea (docs/automatizacion.md). En minúsculas: así compara empiezaCon. */
export const SIEMPRE_SENSIBLE = [
  "plataforma/identidad/",
  "plataforma/auditoria/",
  "plataforma/archivos/",
  ...RIESGO_EN_LA_OPERACION,
];

/** Lo que toca una PR de plan, además de los archivos de tareas y los ADR. */
const MODULO_DE_PLAN = "plan/tareas";
/** El archivo de una tarea, con su id: directo en plan/tareas, no en una subcarpeta. */
const RE_ARCHIVO_DE_TAREA = /^plan\/tareas\/(T\d+-\d{2,3})-[^/]+\.md$/;
const REVISION_FINAL = "plan/revision-final.md";
const REGISTROS_DE_PLAN = ["plan/decisiones.md", "plan/handoff-cierre.md", REVISION_FINAL];
/** La regla del ciclo y el plan raíz: los cambia una persona, sea cual sea el módulo de la tarea. */
const REGLA_DEL_CICLO = ["docs/automatizacion.md", "plan/plan.md"];
/** ADR fuera de la delegación (base de datos, compuertas, ciclo de agentes y escalado): los decide una persona. */
const ADR_SIN_DELEGAR = /^docs\/adr\/(0002|0006|0007|0008)\D/i;
/** Dónde queda registrada la decisión de un ADR. */
const REGISTROS_DE_DECISIONES = ["plan/decisiones.md", "plan/handoff-cierre.md"];
/** Las fuentes del pliego no se editan (CLAUDE.md). */
const FUENTES = "docs/fuentes";

const SECCION_REVISION_FINAL = "Para la revisión final";
/** Palabras que no dicen nada: no cuentan para el contenido mínimo de un campo. */
const RELLENO = new Set(
  (
    "todo tbd fixme na pendiente pendientes por a completar definir confirmar ninguno ninguna nada " +
    "no se corresponde corresponda aplica completará más adelante ahora luego después sin todavía cuando"
  ).split(" "),
);
const MINIMO_DE_LETRAS = 10;
/**
 * Un campo dice algo si tiene al menos dos palabras distintas y diez letras, sin contar el relleno, las entidades HTML
 * ni las direcciones: de un enlace o una imagen cuenta su texto.
 */
const tieneContenido = (valor) => {
  const aLaVista = valor
    .replace(/&#?\w+;/g, " ")
    .replace(/\[([^\]]*)\](?:\([^)]*\)|\[[^\]]*\])/g, "$1")
    .replace(/https?:\/\/\S+/gi, " ");
  const palabras = new Set((aLaVista.toLowerCase().match(/\p{L}+/gu) ?? []).filter((p) => !RELLENO.has(p)));
  return palabras.size >= 2 && [...palabras].join("").length >= MINIMO_DE_LETRAS;
};
const CAMPOS_REVISION_FINAL = {
  Tema: tieneContenido,
  Prioridad: (valor) => /^(alta|media)\b/i.test(valor),
  "Qué cambió": tieneContenido,
  "Por qué es sensible": tieneContenido,
  "Qué mirar": tieneContenido,
  "Si está mal": tieneContenido,
};
/** Lo que se lee de un texto: sin caracteres invisibles (U+200B y similares), énfasis ni espacios de más. */
const textoLegible = (texto) =>
  texto
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .replace(/[*_]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Una línea que abre o cierra un bloque de código, también dentro de una lista o de una cita. */
const RE_CERCA = /^((?:[\s>]|[-+*]\s|\d+[.)]\s)*)(`{3,}(?=[^`]*$)|~{3,})(.*)$/;
/** Un comentario HTML que ocupa líneas enteras y no puede tapar otra cosa: adentro no hay etiquetas ni código. */
const RE_COMENTARIO = /^<!--(?!-?>)(?:(?!-->)[^<`~])*-->[ \t]*$/gm;

/**
 * Las líneas de un Markdown que se ven como texto: sin bloques de código ni comentarios. No es un parser: `dudosa` es
 * la primera línea desde la que no es seguro qué queda adentro de un bloque (una cerca dentro del marcador de una lista
 * o de una cita, con cuatro espacios o más, o que no cierra con su misma forma). Ahí se frena en vez de adivinar.
 */
function lineasVisibles(texto) {
  const visibles = [];
  let cerca = null;
  let dudosa = Number.POSITIVE_INFINITY;
  for (const linea of texto.replace(RE_COMENTARIO, "").split(/\r?\n/)) {
    const [, margen, marca, resto] = linea.match(RE_CERCA) ?? [];
    if (!cerca) {
      if (marca && !/^ {0,3}$/.test(margen)) dudosa = Math.min(dudosa, visibles.length);
      if (marca) cerca = { margen, marca };
      else visibles.push(linea);
      continue;
    }
    const cierra = marca?.[0] === cerca.marca[0] && marca.length >= cerca.marca.length && !resto.trim();
    // Una línea con menos sangría que la cerca termina la lista que la contiene, y con ella el bloque.
    const seSale = linea.trim() !== "" && !linea.startsWith(cerca.margen);
    if (seSale || (cierra && margen !== cerca.margen)) dudosa = Math.min(dudosa, visibles.length);
    if (cierra) cerca = null;
  }
  return { visibles, dudosa };
}

/** Dónde está la sección «Para la revisión final» entre las líneas visibles, o null si no está a la vista. */
function ubicarRevisionFinal(lineas) {
  const inicio = lineas.findIndex((l) => l.trimEnd() === `## ${SECCION_REVISION_FINAL}`);
  if (inicio < 0) return null;
  const fin = lineas.findIndex((l, i) => i > inicio && /^#{1,2}\s/.test(l));
  return { inicio, fin: fin < 0 ? lineas.length : fin };
}

/** Las líneas de la sección «Para la revisión final», o null si no está a la vista. */
function seccionRevisionFinal(texto = "") {
  const { visibles } = lineasVisibles(texto);
  const lugar = ubicarRevisionFinal(visibles);
  return lugar && visibles.slice(lugar.inicio, lugar.fin);
}

/** Una etiqueta (<details>), una instrucción (<?) o una declaración (<!). «< 24 h» y <https://…> no lo son. */
const RE_HTML = /<(?:[?!]|\/?[a-z][a-z0-9-]*(?=[\s/>]|$))/i;

const sinCodigo = (linea) => linea.replace(/(`+)(?!`).*?(?<!`)\1(?!`)/g, "");
/** No es seguro qué queda entre backticks: uno escapado, uno sin pareja en su línea o uno dentro de un <enlace>. */
const codigoDudoso = (linea) => /\\`|<[a-z][^\s<>`]*`/i.test(linea) || sinCodigo(linea).includes("`");

/** Por qué la sección podría no verse al mostrar el Markdown, mirando hasta donde termina; null si se ve. */
function loQueTapaLaRevisionFinal(texto) {
  if (/\r(?!\n)/.test(texto)) return "sin retornos de carro sueltos";
  const { visibles, dudosa } = lineasVisibles(texto);
  const { fin } = ubicarRevisionFinal(visibles);
  if (dudosa <= fin)
    return "sin bloques de código en listas o citas, o que no cierran con la misma sangría, antes ni adentro";
  const lineas = visibles.slice(0, fin);
  const comoSeLeen = lineas.some(codigoDudoso) ? lineas : lineas.map(sinCodigo);
  return comoSeLeen.some((l) => RE_HTML.test(l))
    ? "sin HTML antes ni adentro (o entre backticks, bien cerrados)"
    : null;
}

/** La misma nota aunque cambien espacios, énfasis o caracteres invisibles. */
const mismaNota = (a, b) =>
  textoLegible((seccionRevisionFinal(a) ?? []).join("\n")) === textoLegible((seccionRevisionFinal(b) ?? []).join("\n"));

/**
 * Qué le falta a la sección «Para la revisión final» de una tarea (docs/automatizacion.md, «Cómo se anota»):
 * la lista de campos ausentes, vacíos o de relleno, o la sección entera. Que lo escrito sea verdad lo controlan los revisores.
 */
export function faltaEnRevisionFinal(texto, { siempreAlta = false } = {}) {
  const seccion = seccionRevisionFinal(texto);
  if (!seccion) return [`la sección «${SECCION_REVISION_FINAL}»`];
  const tapa = loQueTapaLaRevisionFinal(texto);
  if (tapa) return [`la sección «${SECCION_REVISION_FINAL}» a la vista: ${tapa}`];
  const campos = siempreAlta
    ? { ...CAMPOS_REVISION_FINAL, Prioridad: (v) => /^alta\b/i.test(v) }
    : CAMPOS_REVISION_FINAL;
  return Object.entries(campos)
    .filter(([campo, valido]) => {
      const etiqueta = `- **${campo}:**`;
      const i = seccion.findIndex((l) => l.startsWith(etiqueta));
      if (i < 0) return true;
      // El valor puede seguir en las líneas de abajo, con sangría.
      const siguientes = seccion.slice(i + 1);
      const corte = siguientes.findIndex((l) => /^\S/.test(l));
      const valor = [seccion[i].slice(etiqueta.length), ...siguientes.slice(0, corte < 0 ? undefined : corte)].join(
        " ",
      );
      return !valido(textoLegible(valor));
    })
    .map(([campo]) => (campo === "Prioridad" && siempreAlta ? "Prioridad alta (es de operación)" : campo));
}

/** Las celdas de una fila de tabla como las separa GFM: un "\|" es texto. Null si no es una fila con sus dos bordes. */
const celdas = (linea = "") => {
  const partes = linea.trimEnd().split(/(?<!\\)\|/);
  return partes.length > 2 && partes[0] === "" && partes.at(-1) === ""
    ? partes.slice(1, -1).map((c) => c.trim())
    : null;
};
const esSeparador = (linea) => celdas(linea)?.every((c) => /^:?-+:?$/.test(c)) ?? false;

/** La línea i es una fila de una tabla con «Revisado», con una celda por columna y esa vacía. */
function esFilaSinRevisar(lineas, i) {
  let inicio = i;
  while (lineas[inicio - 1]?.startsWith("|")) inicio--;
  const encabezado = celdas(lineas[inicio]);
  const fila = celdas(lineas[i]);
  if (!encabezado?.includes("Revisado") || !fila || i < inicio + 2 || !esSeparador(lineas[inicio + 1])) return false;
  // HTML o "\\|" en una celda pueden correr las columnas al mostrarse.
  if (RE_HTML.test(lineas[i]) || lineas[i].includes("\\\\|")) return false;
  return fila.length === encabezado.length && fila.every((c, n) => encabezado[n] !== "Revisado" || c === "");
}

/**
 * Qué cambia plan/revision-final.md que solo puede hacer una persona. Una PR de plan solo agrega filas sin «Revisado»
 * a una tabla que ya está: todo lo demás, también el texto, sigue igual y en el mismo orden. Si el archivo es nuevo,
 * se miran solo las filas.
 */
export function cambiosDeRevisionFinal(base = "", cabeza = "") {
  if (cabeza.includes("\r")) return [`${REVISION_FINAL} tiene retornos de carro`];
  const lineasDe = (texto) => (texto.trim() ? texto.replace(/\n+$/, "").split("\n") : []);
  const antes = lineasDe(base);
  const despues = lineasDe(cabeza);
  let vistas = 0;
  const agregadas = [];
  despues.forEach((linea, i) => {
    if (vistas < antes.length && linea === antes[vistas]) vistas++;
    else agregadas.push(i);
  });
  const motivos = [];
  if (vistas < antes.length || !despues.length) motivos.push(`quita, cambia o reordena líneas de ${REVISION_FINAL}`);
  const esEncabezado = (i) => esSeparador(despues[i]) || esSeparador(despues[i + 1]);
  const aRevisar = antes.length ? agregadas : agregadas.filter((i) => despues[i].includes("|") && !esEncabezado(i));
  if (!aRevisar.every((i) => esFilaSinRevisar(despues, i)))
    motivos.push(`agrega a ${REVISION_FINAL} algo que no es una fila sin revisar: «Revisado» lo completa una persona`);
  return motivos;
}

/**
 * Toda tarea existe en desarrollo antes de su PR, salvo la de una PR de plan, que nace con ella: solo si es del
 * módulo de plan, está marcada sensible, queda hecha y no lista requisitos (se autorizaría sola a cerrarlos).
 * evaluarPR() limita lo que esa PR puede tocar. Si no cumple, null.
 */
export function tareaDePlanNueva(texto, archivo, id) {
  try {
    const t = parsearTarea(texto ?? "", archivo);
    if (archivo.match(RE_ARCHIVO_DE_TAREA)?.[1] !== id) return null;
    const valida = t.id === id && t.modulo === MODULO_DE_PLAN && t.requiere_humano && t.estado === "hecha";
    return valida && t.requisitos.length === 0 ? t : null;
  } catch {
    return null;
  }
}

/** Cómo dice un ADR que pisa a otro. */
const RE_REEMPLAZA = /reempla[zc]|sustitu|sin efecto|derog/i;

const estadoDeADR = (texto) => texto?.match(/^Estado:\s*(\p{L}+)/mu)?.[1];

/** Por qué una PR de plan no puede decidir este ADR por delegación (del 2026-12-01, plan/decisiones.md); [] si puede. */
function frenosParaDecidirADR(ruta, { base, cabeza } = {}) {
  if (estadoDeADR(base) !== "Propuesta" || !["Aceptada", "Rechazada"].includes(estadoDeADR(cabeza)))
    return [`modifica el ADR ${ruta}`];
  const motivos = [];
  if (ADR_SIN_DELEGAR.test(ruta)) motivos.push(`decide ${ruta}, que está fuera de la delegación`);
  if (RE_REEMPLAZA.test(textoLegible(base + cabeza))) motivos.push(`decide ${ruta}, que dice que reemplaza a otro`);
  const sinEstado = (texto) => texto.replace(/^Estado:.*$/m, "Estado:");
  if (sinEstado(base) !== sinEstado(cabeza)) motivos.push(`cambia en ${ruta} algo más que la línea «Estado:»`);
  return motivos;
}

/**
 * Módulos que puede nombrar una tarea nueva: los paquetes del workspace, las carpetas de la tabla de módulos de
 * plan/PLAN.md y los especiales. No lo valida parsearTarea() porque hay tareas de módulos que todavía no se crearon.
 */
export function modulosConocidos(planRaiz = "", paquetes = []) {
  const filas = planRaiz.split(/\r?\n/).filter((l) => /^\|\s*[A-Z]{3}\s*\|/.test(l));
  const carpetas = filas.flatMap((l) => [...l.matchAll(/`((?:plataforma|modulos)\/[a-z0-9-]+)`/g)].map((m) => m[1]));
  const requisitos = filas.map((l) => `plan/requisitos/${l.match(/[A-Z]{3}/)[0]}.md`);
  return new Set([...paquetes, ...carpetas, ...requisitos, MODULO_DE_PLAN, "herramientas", "infra"]);
}

const leerTarea = (texto) => {
  try {
    return parsearTarea(texto ?? "");
  } catch {
    return null;
  }
};

/** Los archivos de una tarea entre estas rutas, sin distinguir mayúsculas (Windows): tiene que haber uno solo. */
export const archivosDeTarea = (rutas, id) =>
  rutas.filter((r) => new RegExp(RE_ARCHIVO_DE_TAREA, "i").exec(r)?.[1].toUpperCase() === id);

/** Por qué una PR de plan no puede agregar esta tarea; [] si puede. `otras`: las demás rutas, de desarrollo y de la PR. */
function frenosEnTareaNueva(ruta, texto, otras, modulos) {
  const nueva = leerTarea(texto);
  if (!nueva || !otras) return [`agrega ${ruta}, que no es una tarea válida o no se pudo leer`];
  const motivos = [];
  if (!modulos?.has(nueva.modulo))
    motivos.push(`agrega ${ruta} con un módulo que el plan no conoce: "${nueva.modulo}"`);
  if (ruta.match(RE_ARCHIVO_DE_TAREA)?.[1] !== nueva.id)
    motivos.push(`agrega ${ruta} con un id que no es el del nombre del archivo: "${nueva.id}"`);
  const repetidas = archivosDeTarea(otras, nueva.id);
  if (repetidas.length) motivos.push(`agrega ${ruta} con un id que ya usa ${repetidas.join(", ")}`);
  return motivos;
}

/** Qué cambia una PR de plan en otra tarea que solo puede cambiar una persona; [] si nada. */
function frenosEnOtraTarea(ruta, { base, cabeza } = {}) {
  const [antes, despues] = [leerTarea(base), leerTarea(cabeza)];
  if (!antes || !despues) return [`borra ${ruta}, o no se pudo leer`];
  const motivos = ["id", "modulo", "requisitos"]
    .filter((k) => !igual(antes[k], despues[k]))
    .map((k) => `cambia ${k} en ${ruta}`);
  const quitadas = antes.depende.filter((d) => !despues.depende.includes(d));
  if (quitadas.length) motivos.push(`le saca dependencias a ${ruta}: ${quitadas.join(", ")}`);
  if (antes.estado === "hecha" && despues.estado !== "hecha") motivos.push(`reabre ${ruta}, que ya estaba hecha`);
  if (antes.requiere_humano && !despues.requiere_humano) motivos.push(`le saca la marca de sensible a ${ruta}`);
  return motivos;
}

const RE_UI = /\.(tsx|jsx|css|html|svg)$|^apps\/web\/|\/src\/web\//i;
const RE_SEGURIDAD =
  /(^|\/)(http|db|migraciones|aplicacion)\/|\.sql$|package\.json$|^pnpm-lock\.yaml$|^plataforma\/|^apps\/api\//i;

const min = (s) => s.toLowerCase();
const empiezaCon = (ruta, prefijos) => {
  const r = min(ruta);
  return prefijos.some((p) => (p.endsWith("/") ? r.startsWith(p) : r === p));
};
const dentroDeMin = (ruta, carpeta) => {
  const r = min(ruta);
  const c = min(carpeta);
  return r === c || r.startsWith(`${c}/`);
};

export function esDeControl(ruta) {
  return empiezaCon(ruta, CONTROL_EN_RAIZ) || CONTROL_POR_NOMBRE.test(ruta) || CONTROL_POR_CARPETA.test(ruta);
}

/**
 * Separa un diff unificado de git en { ruta: parche }, línea por línea y solo por "\n", como git: un "\r"
 * suelto dentro del contenido no puede abrir un bloque falso. Espera el diff de pr.mjs (--text, --no-color,
 * prefijos a/ b/ fijos); si algo no tiene esa forma, la ruta queda sin parche y evaluarPR pide una persona.
 * Si una ruta aparece en dos bloques, se guarda con la marca "__duplicado__".
 */
export function parchesPorArchivo(diff) {
  const salida = {};
  const bloques = [];
  for (const linea of diff.split("\n")) {
    if (linea.startsWith("diff --git ")) bloques.push([linea]);
    else if (bloques.length) bloques.at(-1).push(linea);
  }
  for (const lineas of bloques) {
    const nueva = lineas.find((l) => l.startsWith("+++ b/"))?.slice(6);
    const vieja = lineas.find((l) => l.startsWith("--- a/"))?.slice(6);
    const ruta = (nueva ?? vieja ?? lineas[0].match(/^diff --git a\/(.+?) b\/(.+)$/)?.[2])?.trim();
    if (!ruta) continue;
    salida[ruta] = ruta in salida ? "__duplicado__" : lineas.join("\n");
  }
  return salida;
}

/** Archivos de `git diff --raw --no-renames`: estado, modo (el de la cabeza; el de la base si se borra) y ruta. */
export function archivosDelDiff(raw) {
  return raw
    .split("\n")
    .filter(Boolean)
    .map((linea) => {
      const [datos, ...resto] = linea.split("\t");
      const [modoBase, modoCabeza, , , estado] = datos.slice(1).split(" ");
      return {
        estado: estado.slice(0, 1),
        modo: estado.startsWith("D") ? modoBase : modoCabeza,
        ruta: resto.join("\t"),
      };
    });
}

/** Líneas agregadas o quitadas de un parche, solo dentro de los hunks (después del primer @@). */
export function lineasCambiadas(parche = "") {
  const lineas = parche.split("\n");
  const inicio = lineas.findIndex((l) => l.startsWith("@@ "));
  if (inicio < 0) return [];
  return lineas.slice(inicio).filter((l) => /^[+-]/.test(l));
}

/** Un parche que no se puede leer como texto: binario, sin hunks, duplicado, con "\r" o ausente. */
const parcheIlegible = (parche) => {
  if (!parche || parche === "__duplicado__" || parche.includes("\r")) return true;
  const lineas = parche.split("\n");
  if (lineas.some((l) => l.startsWith("Binary files ") || l.startsWith("GIT binary patch"))) return true;
  return !lineas.some((l) => l.startsWith("@@ "));
};

/** Igualdad estructural (objetos con claves en cualquier orden). */
export function igual(a, b) {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && igual(a[k], b[k]));
}

const SECCIONES_DE_DEPENDENCIAS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
const RE_ESPECIFICADOR = /^(workspace:[*^~]|[\^~]?\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?)$/;
const EVENTOS_DE_CICLO = [
  "install",
  "prepare",
  "prepublish",
  "prepublishOnly",
  "publish",
  "pack",
  "dependencies",
  "uninstall",
  "version",
  "shrinkwrap",
];
/** Un script corre solo si es un evento del ciclo de vida, o pre/post de un evento o de otro script del paquete. */
const scriptsAutomaticos = (scripts = {}) =>
  Object.keys(scripts).filter((nombre) => {
    if (EVENTOS_DE_CICLO.includes(nombre)) return true;
    const base = nombre.match(/^(?:pre|post)(.+)$/)?.[1];
    return base !== undefined && (EVENTOS_DE_CICLO.includes(base) || Object.hasOwn(scripts, base));
  });
const CAMPOS_DE_RESOLUCION = [
  "pnpm",
  "overrides",
  "resolutions",
  "dependenciesMeta",
  "bin",
  "workspaces",
  "bundledDependencies",
];

/**
 * package.json de un módulo, comparando el JSON parseado (lo mismo que ve pnpm): sin scripts que corran solos,
 * sin campos que cambien la resolución y con especificadores semver exactos o de workspace.
 */
export function revisarPaquete(base, cabeza, ruta) {
  let a;
  let b;
  try {
    a = base === undefined ? {} : JSON.parse(base);
    b = JSON.parse(cabeza ?? "");
  } catch {
    return [`${ruta} no es JSON válido`];
  }
  const motivos = [];
  const scripts = scriptsAutomaticos(b.scripts ?? {});
  if (scripts.length) motivos.push(`${ruta} tiene scripts que corren solos al instalar: ${scripts.join(", ")}`);
  const campos = CAMPOS_DE_RESOLUCION.filter((c) => c in b && !igual(a[c], b[c]));
  if (campos.length) motivos.push(`${ruta} cambia campos de resolución: ${campos.join(", ")}`);
  for (const seccion of SECCIONES_DE_DEPENDENCIAS) {
    for (const [nombre, especificador] of Object.entries(b[seccion] ?? {})) {
      if (typeof especificador !== "string" || !RE_ESPECIFICADOR.test(especificador)) {
        motivos.push(`${ruta} usa un especificador no permitido: ${nombre}@${especificador}`);
      }
    }
  }
  return motivos;
}

/**
 * pnpm-lock.yaml parseado (base y cabeza): solo puede cambiar el importer del módulo de la tarea, las
 * entradas existentes de packages y snapshots quedan idénticas y toda entrada nueva viene del registro de
 * npm (solo integrity en la resolución). Todo lo demás pide una persona.
 */
export function revisarLockfile(base, cabeza, modulo) {
  if (!base || !cabeza || typeof base !== "object" || typeof cabeza !== "object")
    return ["pnpm-lock.yaml no se pudo leer"];
  const conMerge = (o) => o && typeof o === "object" && Object.entries(o).some(([k, v]) => k === "<<" || conMerge(v));
  if (conMerge(cabeza)) return ["pnpm-lock.yaml tiene claves de merge (<<)"];
  const motivos = [];
  for (const k of new Set([...Object.keys(base), ...Object.keys(cabeza)])) {
    if (["importers", "packages", "snapshots"].includes(k)) continue;
    if (!igual(base[k], cabeza[k])) motivos.push(`pnpm-lock.yaml cambia "${k}"`);
  }
  const importers = new Set([...Object.keys(base.importers ?? {}), ...Object.keys(cabeza.importers ?? {})]);
  for (const imp of importers) {
    if (imp === modulo) continue;
    if (!igual(base.importers?.[imp], cabeza.importers?.[imp]))
      motivos.push(`pnpm-lock.yaml cambia el importer "${imp}"`);
  }
  for (const seccion of SECCIONES_DE_DEPENDENCIAS) {
    for (const [nombre, dep] of Object.entries(cabeza.importers?.[modulo]?.[seccion] ?? {})) {
      const version = String(dep?.version ?? "");
      const enlace = version.match(/^link:(.+)$/)?.[1];
      const destino = enlace ? path.posix.normalize(path.posix.join(modulo, enlace)) : null;
      const valido = enlace ? /^(apps|plataforma|modulos)\/[a-z0-9-]+$/.test(destino) : /^\d/.test(version);
      if (!valido) motivos.push(`pnpm-lock.yaml resuelve ${nombre} a "${version}"`);
    }
  }
  for (const seccion of ["packages", "snapshots"]) {
    const a = base[seccion] ?? {};
    const b = cabeza[seccion] ?? {};
    for (const k of Object.keys(a)) {
      if (!igual(a[k], b[k])) motivos.push(`pnpm-lock.yaml cambia o quita ${seccion}["${k}"]`);
    }
    if (seccion === "packages") {
      for (const k of Object.keys(b).filter((x) => !(x in a))) {
        const r = b[k]?.resolution ?? {};
        if (!igual(Object.keys(r), ["integrity"]) || typeof r.integrity !== "string") {
          motivos.push(`pnpm-lock.yaml agrega ${k} desde fuera del registro de npm`);
        }
      }
    }
  }
  return [...new Set(motivos)].slice(0, 20);
}

/** Frontmatter crudo (clave → valor como texto) para comparar base y cabeza sin validar. */
function frontmatterCrudo(texto) {
  const m = texto?.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  return Object.fromEntries(
    m[1]
      .split(/\r?\n/)
      .map((l) => l.match(/^([a-z_]+):\s*(.*?)\s*$/))
      .filter(Boolean)
      .map(([, k, v]) => [k, v]),
  );
}

/**
 * Decide si una PR de tarea puede integrarse sola. Tres niveles (docs/automatizacion.md): lo común se integra; lo
 * `sensible` también, si su tarea trae la sección «Para la revisión final»; lo que está en `requiereHumano` frena.
 * @param {object} pr
 * @param {string} pr.base           rama destino
 * @param {string} pr.rama           rama de la PR
 * @param {boolean} pr.otroRepo      la PR viene de un fork
 * @param {{estado: string, modo: string, ruta: string}[]} pr.archivos  de archivosDelDiff() (A, M, D, T…)
 * @param {Record<string, string>} pr.parches             parche por archivo (diff de texto)
 * @param {string[]} pr.etiquetas
 * @param {object} tarea             frontmatter validado de la tarea en origin/desarrollo
 * @param {object} textos
 * @param {string} [textos.textoBase]      archivo de la tarea en desarrollo
 * @param {string} [textos.textoCabeza]    archivo de la tarea en la PR
 * @param {string} [textos.textoPartida]   archivo de la tarea en el commit del que salió la rama
 * @param {boolean} [textos.hayRevisionFinal]  plan/revision-final.md existe en desarrollo
 * @param {Set<string>} [textos.modulos]   modulosConocidos() de desarrollo
 * @param {string[]} [textos.tareas]       archivos de plan/tareas en desarrollo
 * @param {Record<string, {base?: string, cabeza?: string}>} [textos.requisitos]  archivos de requisitos tocados
 * @param {Record<string, {base?: string, cabeza?: string}>} [textos.paquetes]    package.json de módulos tocados
 * @param {{base?: object, cabeza?: object, conRetornoDeCarro?: boolean}} [textos.lockfile]  pnpm-lock.yaml parseado
 * @param {Record<string, {base?: string, cabeza?: string}>} [textos.adrs]        ADR existentes que cambian
 * @param {Record<string, {base?: string, cabeza?: string}>} [textos.plan]        otras tareas y registros que cambian
 * @param {{ sinRevision?: boolean }} opciones   la PR no pasó por los revisores (solo válido si es un bloqueo)
 */
export function evaluarPR(pr, tarea, textos = {}, opciones = {}) {
  const bloqueante = [];
  const humano = [];
  const sensible = [];
  const rutas = pr.archivos.map((a) => a.ruta);
  const estadoDe = Object.fromEntries(pr.archivos.map((a) => [a.ruta, a.estado]));
  const parche = (r) => pr.parches?.[r];

  if (pr.base !== "desarrollo") bloqueante.push(`la PR apunta a "${pr.base}", no a desarrollo`);
  if (pr.rama !== `tarea/${tarea.id}`) bloqueante.push(`la rama "${pr.rama}" no es tarea/${tarea.id}`);
  if (pr.otroRepo) bloqueante.push("la PR viene de otro repositorio");
  if (rutas.length === 0) bloqueante.push("la PR no cambia ningún archivo");

  if (pr.etiquetas.includes("requiere-humano")) humano.push("tiene la etiqueta requiere-humano");
  if (tarea.requiere_humano) sensible.push(`la tarea ${tarea.id} está marcada requiere_humano`);

  // Dos rutas que solo difieren en mayúsculas son el mismo archivo en Windows.
  const porMinuscula = Object.groupBy(rutas, min);
  const choques = Object.values(porMinuscula).filter((g) => g.length > 1);
  if (choques.length)
    humano.push(`rutas que solo difieren en mayúsculas: ${choques.map((g) => g.join(" / ")).join("; ")}`);

  const deControl = rutas.filter(esDeControl);
  if (deControl.length) humano.push(`toca archivos de control: ${deControl.join(", ")}`);
  const porRuta = rutas.filter((r) => empiezaCon(r, SIEMPRE_SENSIBLE));
  if (porRuta.length) sensible.push(`toca partes sensibles: ${porRuta.join(", ")}`);
  const delCiclo = rutas.filter((r) => REGLA_DEL_CICLO.includes(min(r)));
  const fuentes = rutas.filter((r) => dentroDeMin(r, FUENTES));
  if (fuentes.length) humano.push(`cambia las fuentes del pliego, que no se editan: ${fuentes.join(", ")}`);
  if (delCiclo.length) humano.push(`cambia la regla del ciclo o el plan raíz: ${delCiclo.join(", ")}`);
  const ocultas = rutas.filter((r) => r.split("/").some((s) => s.startsWith(".")) && !esDeControl(r));
  if (ocultas.length) humano.push(`agrega archivos en carpetas o con nombres ocultos: ${ocultas.join(", ")}`);

  // La tarea: solo puede cambiar su estado (a hecha o bloqueada) y el cuerpo (notas).
  const base = frontmatterCrudo(textos.textoBase);
  const cabeza = estadoDe[tarea.archivo] === "D" ? null : frontmatterCrudo(textos.textoCabeza ?? textos.textoBase);
  // Solo una tarea de plan nace en su PR (tareaDePlanNueva); las demás ya están en desarrollo.
  const nace = textos.textoBase === undefined;
  if (base?.estado === "hecha") bloqueante.push(`la tarea ${tarea.id} ya figura hecha en desarrollo`);
  if (!cabeza) bloqueante.push(`la PR borra o rompe el frontmatter de ${tarea.archivo}`);
  let bloqueada = false;
  if (base && cabeza) {
    const claves = new Set([...Object.keys(base), ...Object.keys(cabeza)]);
    const cambiadas = [...claves].filter((k) => k !== "estado" && base[k] !== cabeza[k]);
    if (cambiadas.length) humano.push(`cambia ${cambiadas.join(", ")} en el frontmatter de ${tarea.archivo}`);
    if (rutas.includes(tarea.archivo) && !["hecha", "bloqueada"].includes(cabeza.estado)) {
      humano.push(`deja ${tarea.archivo} en estado "${cabeza.estado}"; al cerrar va hecha o bloqueada`);
    }
    if (rutas.includes(tarea.archivo)) {
      try {
        parsearTarea(textos.textoCabeza ?? "", tarea.archivo);
      } catch (e) {
        humano.push(`la tarea queda con un frontmatter inválido: ${e.message}`);
      }
    }
    bloqueada = cabeza.estado === "bloqueada" && rutas.includes(tarea.archivo);
  }

  // ADR: solo se agregan, nuevos y en Propuesta. Una PR de plan además decide uno que seguía en Propuesta, si su tarea
  // ya estaba en desarrollo y lo deja registrado. Cambiar uno ya decidido lo hace una persona.
  const esDePlan = tarea.modulo === MODULO_DE_PLAN;
  for (const r of rutas.filter((x) => min(x).startsWith("docs/adr/"))) {
    const p = parche(r);
    if (esDePlan && estadoDe[r] === "M") {
      const frenos = frenosParaDecidirADR(r, textos.adrs?.[r]);
      if (nace) frenos.push(`decide ${r} con una tarea que nace en esta PR`);
      if (!REGISTROS_DE_DECISIONES.some((d) => ["A", "M"].includes(estadoDe[d])))
        frenos.push(`decide ${r} sin registrarlo en ${REGISTROS_DE_DECISIONES.join(" ni en ")}`);
      humano.push(...frenos);
      if (!frenos.length) sensible.push(`decide el ADR ${r}`);
    } else if (estadoDe[r] !== "A") humano.push(`modifica o borra el ADR ${r}`);
    else if (parcheIlegible(p) || !/^\+Estado:\s*Propuesta\b/m.test(p) || /Aceptad[ao]/i.test(p)) {
      humano.push(`el ADR nuevo ${r} tiene que nacer en "Estado: Propuesta" y ser texto`);
    }
  }

  // Los registros del plan los lleva la PR de plan. Lo que una tarea puede tocar, si es sensible, si desaparece, y la
  // columna «Revisado» los decide una persona: si no, el control se podría desarmar en dos pasos.
  const registros = rutas.filter((r) => REGISTROS_DE_PLAN.includes(min(r)));
  if (registros.length && !esDePlan) humano.push(`toca registros del plan: ${registros.join(", ")}`);
  // En plan/tareas todo es una tarea, salvo el README: otro archivo, o uno en una subcarpeta, no se podría controlar.
  const enTareas = rutas.filter((r) => min(r).startsWith(`${MODULO_DE_PLAN}/`));
  const otrasTareas = enTareas.filter((r) => r !== tarea.archivo && r !== `${MODULO_DE_PLAN}/README.md`);
  const raros = pr.archivos.filter(
    (a) =>
      [...registros, ...enTareas, tarea.archivo].includes(a.ruta) &&
      !(["A", "M", "D"].includes(a.estado) && /^100(644|755)$/.test(a.modo)),
  );
  if (raros.length)
    humano.push(
      `no es un archivo de texto común o cambia de tipo: ${raros.map((a) => `${a.ruta} (${a.estado} ${a.modo})`).join(", ")}`,
    );
  if (rutas.includes(REVISION_FINAL)) {
    const t = textos.plan?.[REVISION_FINAL];
    const esAlta = estadoDe[REVISION_FINAL] === "A";
    if (t?.cabeza === undefined || (!esAlta && t.base === undefined)) humano.push(`${REVISION_FINAL} no se pudo leer`);
    else humano.push(...cambiosDeRevisionFinal(t.base, t.cabeza));
    if (esAlta && (textos.hayRevisionFinal || t?.base !== undefined))
      humano.push(`agrega ${REVISION_FINAL}, que ya existía`);
  }
  for (const r of otrasTareas) {
    const t = textos.plan?.[r];
    const otras = textos.tareas && [...new Set([...textos.tareas, ...rutas, tarea.archivo])].filter((x) => x !== r);
    if (estadoDe[r] === "A") humano.push(...frenosEnTareaNueva(r, t?.cabeza, otras, textos.modulos));
    else humano.push(...frenosEnOtraTarea(r, t));
  }

  // Requisitos de otro módulo: solo cambia el estado de los requisitos que lista la tarea.
  const deRequisitos = rutas.filter((r) => min(r).startsWith("plan/requisitos/"));
  if (nace && deRequisitos.length) humano.push(`toca ${deRequisitos.join(", ")} con una tarea que nace en esta PR`);
  const esDuenoDe = (r) => min(r) === min(tarea.modulo);
  for (const r of deRequisitos.filter((x) => !esDuenoDe(x))) {
    const t = textos.requisitos?.[r];
    if (estadoDe[r] !== "M" || !t?.base || !t?.cabeza || parcheIlegible(parche(r))) {
      humano.push(`cambia ${r} de una forma que no se puede verificar (alta, borrado, binario o sin texto)`);
      continue;
    }
    const { otros, estados } = cambiosDeRequisitos(t.base, t.cabeza);
    if (otros.length) humano.push(`cambia ${r} más allá de los estados: ${otros.join(", ")}`);
    const ajenos = estados.filter((e) => !tarea.requisitos.includes(e.id));
    if (ajenos.length)
      humano.push(`cambia el estado de requisitos que la tarea no lista: ${ajenos.map((e) => e.id).join(", ")}`);
    const raros = estados.filter((e) => !["en-curso", "hecho", "bloqueado"].includes(e.a));
    if (raros.length)
      humano.push(`pone requisitos en un estado no permitido: ${raros.map((e) => `${e.id}→${e.a}`).join(", ")}`);
  }

  // Arquitectura: solo se agregan líneas, y el parche tiene que ser texto legible.
  const arq = rutas.find((r) => min(r) === "docs/arquitectura.md");
  if (arq) {
    if (estadoDe[arq] !== "M" || parcheIlegible(parche(arq)))
      humano.push("cambia docs/arquitectura.md de una forma que no se puede verificar");
    else if (lineasCambiadas(parche(arq)).some((l) => l.startsWith("-"))) {
      humano.push("borra o cambia líneas de docs/arquitectura.md (solo se pueden agregar)");
    }
  }

  // Dependencias: se comparan los archivos parseados (lo que ve pnpm), no el diff.
  const lock = rutas.find((r) => min(r) === "pnpm-lock.yaml");
  if (lock) {
    const paqueteDelModulo = rutas.some((r) => min(r) === min(`${tarea.modulo}/package.json`));
    if (!paqueteDelModulo) humano.push("cambia pnpm-lock.yaml sin cambiar el package.json del módulo");
    if (textos.lockfile?.conRetornoDeCarro) humano.push("pnpm-lock.yaml tiene retornos de carro sueltos");
    if (textos.lockfile?.inseguro?.length) {
      humano.push(
        `pnpm-lock.yaml usa construcciones de YAML que pnpm lee distinto: ${textos.lockfile.inseguro.join(", ")}`,
      );
    }
    humano.push(...revisarLockfile(textos.lockfile?.base, textos.lockfile?.cabeza, tarea.modulo));
  }
  for (const r of rutas.filter((x) => min(x).endsWith("package.json") && !esDeControl(x))) {
    const t = textos.paquetes?.[r];
    if (estadoDe[r] === "D") {
      humano.push(`borra ${r}: el manifiesto de un paquete del workspace lo cambia una persona`);
      continue;
    }
    if (!t || t.cabeza === undefined) humano.push(`${r} no se pudo leer`);
    else humano.push(...revisarPaquete(t.base, t.cabeza, r));
  }

  // Una ruta en dos bloques del diff es un bloque falso (por ejemplo, dentro de un binario). Los "\r" sueltos se
  // controlan solo en los parches que se leen (parcheIlegible): un PNG o un xlsx legítimos los tienen.
  const duplicados = rutas.filter((r) => parche(r) === "__duplicado__");
  if (duplicados.length) humano.push(`el diff trae bloques duplicados para: ${duplicados.join(", ")}`);

  // Alcance: el módulo de la tarea, su archivo, requisitos, arquitectura, ADR y el lockfile. En una PR de plan, también
  // los registros del plan (sin borrarlos); plan/PLAN.md y docs/automatizacion.md los cambia una persona.
  const permitido = (r) =>
    dentroDeMin(r, tarea.modulo) ||
    min(r) === min(tarea.archivo) ||
    min(r).startsWith("plan/requisitos/") ||
    min(r) === "docs/arquitectura.md" ||
    min(r).startsWith("docs/adr/") ||
    min(r) === "pnpm-lock.yaml" ||
    (esDePlan && REGISTROS_DE_PLAN.includes(r) && estadoDe[r] !== "D");
  const fuera = rutas.filter((r) => !permitido(r) && !esDeControl(r));
  if (fuera.length) humano.push(`toca archivos fuera de ${tarea.modulo}: ${fuera.join(", ")}`);

  if (bloqueada) {
    const extra = rutas.filter((r) => r !== tarea.archivo && !(min(r).startsWith("docs/adr/") && estadoDe[r] === "A"));
    if (extra.length)
      humano.push(`una PR de tarea bloqueada solo lleva la tarea y ADR nuevos; trae además: ${extra.join(", ")}`);
  }
  // Una tarea bloqueada no construyó nada: no hay qué anotar.
  if (sensible.length && !bloqueada) {
    const siempreAlta = rutas.some((r) => empiezaCon(r, RIESGO_EN_LA_OPERACION));
    const falta = faltaEnRevisionFinal(textos.textoCabeza, { siempreAlta });
    if (falta.length)
      bloqueante.push(`es sensible y a ${tarea.archivo} le falta anotar, con contenido: ${falta.join(", ")}`);
    // La nota describe esta PR: no estaba en desarrollo ni en el commit del que salió la rama.
    else if ([textos.textoBase, textos.textoPartida].some((t) => mismaNota(t, textos.textoCabeza)))
      bloqueante.push(`es sensible y «${SECCION_REVISION_FINAL}» de ${tarea.archivo} no cambió: describe otra PR`);
    if (!rutas.includes(tarea.archivo)) bloqueante.push(`es sensible y no modifica ${tarea.archivo}`);
    if (!textos.hayRevisionFinal && estadoDe[REVISION_FINAL] !== "A")
      bloqueante.push(`es sensible y ${REVISION_FINAL} no existe en desarrollo`);
  }
  if (opciones.sinRevision && !bloqueada) bloqueante.push("se pidió integrar sin revisión y la PR no es un bloqueo");

  const tocaUI = rutas.some((r) => RE_UI.test(r));
  const tocaSeguridad = rutas.some((r) => RE_SEGURIDAD.test(r)) || deControl.length > 0 || porRuta.length > 0;

  return {
    integrable: bloqueante.length === 0 && humano.length === 0,
    bloqueante,
    requiereHumano: [...new Set(humano)],
    sensible,
    // Se integra revisada y anotada: la etiqueta de GitHub. Una bloqueada no pasó por ninguna de las dos cosas.
    llevaEtiquetaSensible: sensible.length > 0 && !bloqueada,
    tocaUI,
    tocaSeguridad,
    bloqueada,
  };
}

/**
 * Separa las opciones de execFileSync (último argumento, si es un objeto) de los argumentos de un comando.
 * Sin esto, `gh("pr", "comment", n, "--body-file", "-", { input })` pasaba el objeto como argumento.
 */
export const separarOpciones = (a) =>
  a.length && typeof a.at(-1) === "object" && a.at(-1) !== null
    ? { args: a.slice(0, -1), opciones: a.at(-1) }
    : { args: a, opciones: {} };
