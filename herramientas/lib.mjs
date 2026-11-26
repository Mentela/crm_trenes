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

/** Esquema de base de un módulo: el nombre de su carpeta con guiones bajos (modulos/material-rodante → material_rodante). */
export const esquemaDe = (paquete) => paquete.carpeta.split("/")[1].replaceAll("-", "_");

const REGEX_SQL_TABLA =
  /\b(?:from|join|into|update|references|table|truncate)\s+(?:only\s+)?"?([a-z_][a-z0-9_]*)"?\s*\.\s*"?[a-z_]/gi;
const REGEX_KYSELY_TABLA =
  /\.(?:selectFrom|insertInto|updateTable|deleteFrom|mergeInto|innerJoin|leftJoin|rightJoin|fullJoin|with)\s*\(\s*["'`]([a-z_][a-z0-9_]*)\./g;

/** Un módulo no consulta tablas del esquema de otro módulo (ADR 0001). Chequeo básico sobre SQL y Kysely. */
export function violacionesDeEsquema({ archivo, codigo, paquete, paquetes }) {
  if (paquete.tipo !== "modulos") return [];
  const propio = esquemaDe(paquete);
  const ajenos = new Set(paquetes.filter((p) => p.tipo === "modulos" && p !== paquete).map(esquemaDe));
  const salida = [];
  const texto = archivo.endsWith(".sql") ? codigo : sinComentarios(codigo);
  for (const regex of [REGEX_SQL_TABLA, REGEX_KYSELY_TABLA]) {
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

const REGEX_TITULO_TEST =
  /(?:^|[^\w$.])(?:it|test|describe)(?:\.(?:concurrent|sequential|serial|each\s*\([^)]*\)))?\s*\(\s*(["'`])((?:\\.|(?!\1)[\s\S])*?)\1/g;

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
  if (!/^T\d+-\d{2}$/.test(tarea.id)) throw new Error(`${archivo}: id "${tarea.id}" inválido (T<etapa>-<NN>)`);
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

/** Elige hasta `max` tareas listas de módulos distintos, en orden de id. */
export function elegirTanda(tareas, max, opciones = {}) {
  const elegidas = [];
  const modulos = new Set();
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
// Regla por defecto: lo que no está explícitamente permitido pide una persona.
// ------------------------------------------------------------------------------------------------

/** En la raíz del repo: rutas que controlan cómo se construye, se verifica y se despliega el sistema. */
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
  "docker-compose.yml",
  ".env.example",
];
/** En cualquier carpeta: archivos que gobiernan a los agentes o a las herramientas. */
const CONTROL_POR_NOMBRE =
  /(^|\/)(CLAUDE\.md|AGENTS\.md|biome\.jsonc?|vitest\.config\.[cm]?[jt]s|\.npmrc|\.gitattributes|lefthook\.ya?ml)$/;
const CONTROL_POR_CARPETA = /(^|\/)\.(claude|github)\//;
/** Partes del esqueleto que siempre aprueba una persona, sea cual sea la tarea (CODEOWNERS). */
export const SIEMPRE_HUMANO = ["plataforma/identidad/", "plataforma/auditoria/", "plataforma/archivos/"];

const RE_UI = /\.(tsx|jsx|css|html|svg)$|^apps\/web\/|\/src\/web\//;
const RE_SEGURIDAD =
  /(^|\/)(http|db|migraciones|aplicacion)\/|\.sql$|package\.json$|^pnpm-lock\.yaml$|^plataforma\/|^apps\/api\//;

const empiezaCon = (ruta, prefijos) => prefijos.some((p) => (p.endsWith("/") ? ruta.startsWith(p) : ruta === p));

export function esDeControl(ruta) {
  return empiezaCon(ruta, CONTROL_EN_RAIZ) || CONTROL_POR_NOMBRE.test(ruta) || CONTROL_POR_CARPETA.test(ruta);
}

/** Separa un diff unificado de git en { ruta: parche }. Usa `+++ b/` (o `--- a/` en borrados). */
export function parchesPorArchivo(diff) {
  const salida = {};
  for (const bloque of diff.split(/^diff --git /m).slice(1)) {
    const nueva = bloque.match(/^\+\+\+ b\/(.+)$/m)?.[1];
    const vieja = bloque.match(/^--- a\/(.+)$/m)?.[1];
    const cabecera = bloque.match(/^a\/(.+?) b\/(.+)$/m);
    const ruta = nueva ?? vieja ?? cabecera?.[2];
    if (ruta) salida[ruta.trim()] = bloque;
  }
  return salida;
}

const lineasCambiadas = (parche = "") =>
  parche.split(/\r?\n/).filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---) /.test(l));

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
 * Decide si una PR de tarea puede integrarse sola.
 * @param {object} pr
 * @param {string} pr.base           rama destino
 * @param {string} pr.rama           rama de la PR
 * @param {boolean} pr.otroRepo      la PR viene de un fork
 * @param {{estado: string, ruta: string}[]} pr.archivos  de `git diff --no-renames --name-status` (A, M, D…)
 * @param {Record<string, string>} pr.parches             parche por archivo
 * @param {string[]} pr.etiquetas
 * @param {object} tarea             frontmatter validado de la tarea en origin/desarrollo
 * @param {{ textoBase?: string, textoCabeza?: string }} textos   archivo de la tarea en la base y en la PR
 * @param {{ sinRevision?: boolean }} opciones   la PR no pasó por los revisores (solo válido si es un bloqueo)
 */
export function evaluarPR(pr, tarea, textos = {}, opciones = {}) {
  const bloqueante = [];
  const humano = [];
  const rutas = pr.archivos.map((a) => a.ruta);
  const estadoDe = Object.fromEntries(pr.archivos.map((a) => [a.ruta, a.estado]));

  if (pr.base !== "desarrollo") bloqueante.push(`la PR apunta a "${pr.base}", no a desarrollo`);
  if (pr.rama !== `tarea/${tarea.id}`) bloqueante.push(`la rama "${pr.rama}" no es tarea/${tarea.id}`);
  if (pr.otroRepo) bloqueante.push("la PR viene de otro repositorio");
  if (rutas.length === 0) bloqueante.push("la PR no cambia ningún archivo");

  if (pr.etiquetas.includes("requiere-humano")) humano.push("tiene la etiqueta requiere-humano");
  if (tarea.requiere_humano) humano.push(`la tarea ${tarea.id} está marcada requiere_humano`);

  const deControl = rutas.filter(esDeControl);
  if (deControl.length) humano.push(`toca archivos de control: ${deControl.join(", ")}`);
  const delEsqueleto = rutas.filter((r) => empiezaCon(r, SIEMPRE_HUMANO));
  if (delEsqueleto.length) humano.push(`toca partes del esqueleto que aprueba una persona: ${delEsqueleto.join(", ")}`);

  // La tarea: solo puede cambiar su estado (a hecha o bloqueada) y el cuerpo (notas).
  const base = frontmatterCrudo(textos.textoBase);
  const cabeza = estadoDe[tarea.archivo] === "D" ? null : frontmatterCrudo(textos.textoCabeza ?? textos.textoBase);
  if (!cabeza) bloqueante.push(`la PR borra o rompe el frontmatter de ${tarea.archivo}`);
  let bloqueada = false;
  if (base && cabeza) {
    const claves = new Set([...Object.keys(base), ...Object.keys(cabeza)]);
    const cambiadas = [...claves].filter((k) => k !== "estado" && base[k] !== cabeza[k]);
    if (cambiadas.length) humano.push(`cambia ${cambiadas.join(", ")} en el frontmatter de ${tarea.archivo}`);
    if (rutas.includes(tarea.archivo) && !["hecha", "bloqueada"].includes(cabeza.estado)) {
      humano.push(`deja ${tarea.archivo} en estado "${cabeza.estado}"; al cerrar va hecha o bloqueada`);
    }
    bloqueada = cabeza.estado === "bloqueada" && rutas.includes(tarea.archivo);
  }

  // ADR: solo se agregan, nuevos y en Propuesta. Cambiar uno existente lo decide una persona.
  for (const r of rutas.filter((x) => x.startsWith("docs/adr/"))) {
    if (estadoDe[r] !== "A") humano.push(`modifica o borra el ADR ${r}`);
    else if (!/^\+Estado:\s*Propuesta\b/m.test(pr.parches[r] ?? "") || /Aceptad[ao]/i.test(pr.parches[r] ?? "")) {
      humano.push(`el ADR nuevo ${r} tiene que nacer en "Estado: Propuesta"`);
    }
  }

  // Requisitos de otro módulo: solo cambia la línea "Estado:". Arquitectura: solo se agregan líneas.
  const duenoDeRequisitos = (r) => r === tarea.modulo;
  for (const r of rutas.filter((x) => x.startsWith("plan/requisitos/") && !duenoDeRequisitos(x))) {
    const otras = lineasCambiadas(pr.parches[r]).filter((l) => !/^[+-]- Estado:\s*[a-zñ-]+\s*$/.test(l));
    if (estadoDe[r] !== "M" || otras.length) humano.push(`cambia ${r} más allá del estado de los requisitos`);
  }
  if (rutas.includes("docs/arquitectura.md")) {
    if (lineasCambiadas(pr.parches["docs/arquitectura.md"]).some((l) => l.startsWith("-"))) {
      humano.push("borra o cambia líneas de docs/arquitectura.md (solo se pueden agregar)");
    }
  }

  // El lockfile cambia solo si cambian dependencias del propio módulo.
  if (
    rutas.includes("pnpm-lock.yaml") &&
    !rutas.some((r) => r.startsWith(`${tarea.modulo}/`) && r.endsWith("package.json"))
  ) {
    humano.push("cambia pnpm-lock.yaml sin cambiar el package.json del módulo");
  }

  // Alcance: el módulo de la tarea, su archivo, requisitos, arquitectura, ADR nuevos y el lockfile.
  const permitido = (r) =>
    r === tarea.modulo ||
    r.startsWith(`${tarea.modulo}/`) ||
    r === tarea.archivo ||
    r.startsWith("plan/requisitos/") ||
    r === "docs/arquitectura.md" ||
    r.startsWith("docs/adr/") ||
    r === "pnpm-lock.yaml" ||
    (tarea.modulo === "plan/tareas" && r.startsWith("plan/tareas/"));
  const fuera = rutas.filter((r) => !permitido(r) && !esDeControl(r));
  if (fuera.length) humano.push(`toca archivos fuera de ${tarea.modulo}: ${fuera.join(", ")}`);

  if (bloqueada) {
    const extra = rutas.filter((r) => r !== tarea.archivo && !(r.startsWith("docs/adr/") && estadoDe[r] === "A"));
    if (extra.length)
      humano.push(`una PR de tarea bloqueada solo lleva la tarea y ADR nuevos; trae además: ${extra.join(", ")}`);
  }
  if (opciones.sinRevision && !bloqueada) bloqueante.push("se pidió integrar sin revisión y la PR no es un bloqueo");

  const tocaUI = rutas.some((r) => RE_UI.test(r));
  const tocaSeguridad = rutas.some((r) => RE_SEGURIDAD.test(r)) || deControl.length > 0 || delEsqueleto.length > 0;

  return {
    integrable: bloqueante.length === 0 && humano.length === 0,
    bloqueante,
    requiereHumano: [...new Set(humano)],
    tocaUI,
    tocaSeguridad,
    bloqueada,
  };
}
