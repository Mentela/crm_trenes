// Funciones puras de las herramientas del repo (límites, trazabilidad, tareas). Tienen tests en lib.test.mjs.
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

/** Paquetes del workspace: { nombre: "@crm/sucesos", tipo: "modulos", carpeta: "modulos/sucesos" }. */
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
        paquetes.push({ nombre: pkg.name, tipo, carpeta: `${tipo}/${c}` });
      } catch {
        // carpeta sin package.json: no es un paquete
      }
    }
  }
  return paquetes;
}

const REGEX_IMPORT =
  /(?:import|export)\s[^'"`]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|import\s+["']([^"']+)["']/g;

export function importsDe(codigo) {
  const salida = [];
  for (const m of codigo.matchAll(REGEX_IMPORT)) salida.push(m[1] ?? m[2] ?? m[3]);
  return salida;
}

/**
 * Reglas de límites (ADR 0001):
 * - un módulo importa plataforma y solo `@crm/<otro>/contratos` de otros módulos;
 * - la plataforma nunca importa módulos;
 * - ningún import relativo sale de la carpeta de su paquete.
 */
export function violacionesDeImport({ archivo, especificador, paquete, paquetes }) {
  if (especificador.startsWith(".")) {
    const destino = path.posix.normalize(path.posix.join(path.posix.dirname(archivo), especificador));
    if (!destino.startsWith(`${paquete.carpeta}/`)) {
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
  if (paquete.tipo === "plataforma" && destino.tipo === "modulos") {
    return [`${archivo}: la plataforma no puede depender del módulo ${nombre}`];
  }
  if (destino.tipo === "apps") return [`${archivo}: nadie importa una app (${nombre})`];
  if (paquete.tipo === "modulos" && destino.tipo === "modulos" && resto.join("/") !== "contratos") {
    return [`${archivo}: un módulo solo puede importar "${nombre}/contratos" de otro módulo, no "${especificador}"`];
  }
  return [];
}

/** Requisitos de plan/requisitos/*.md: [{ id, estado, archivo }]. */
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

export const REGEX_REQ = /REQ-[A-Z]{2,4}-\d{3}/g;

/** Frontmatter simple de una tarea (claves escalares y listas [a, b]). */
export function parsearTarea(texto, archivo = "") {
  const m = texto.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const tarea = { archivo };
  for (const linea of m[1].split(/\r?\n/)) {
    const kv = linea.match(/^([a-z_]+):\s*(.*)$/);
    if (!kv) continue;
    const [, clave, valor] = kv;
    if (valor.startsWith("[")) {
      tarea[clave] = valor
        .slice(1, -1)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (valor === "true" || valor === "false") tarea[clave] = valor === "true";
    else tarea[clave] = valor.trim();
  }
  return tarea;
}

/** Tareas que se pueden tomar ya: estado lista y todas sus dependencias hechas. */
export function tareasListas(tareas) {
  const porId = new Map(tareas.map((t) => [t.id, t]));
  return tareas.filter((t) => t.estado === "lista" && (t.depende ?? []).every((d) => porId.get(d)?.estado === "hecha"));
}

/** Elige hasta `max` tareas listas de módulos distintos, en orden de id. */
export function elegirTanda(tareas, max) {
  const elegidas = [];
  const modulos = new Set();
  for (const t of tareasListas(tareas).sort((a, b) => a.id.localeCompare(b.id, "es", { numeric: true }))) {
    if (modulos.has(t.modulo)) continue;
    elegidas.push(t);
    modulos.add(t.modulo);
    if (elegidas.length >= max) break;
  }
  return elegidas;
}
