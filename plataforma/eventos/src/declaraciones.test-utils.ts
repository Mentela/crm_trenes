// Quién puede declarar un evento externo, y cuáles (T1-573; REQ-PLA-004; contrato 7.6.5.1; técnico 9.2.1 inc. 4). El
// módulo que declara sale de la carpeta del archivo, nunca de algo que ese módulo escriba. Se lee el árbol de sintaxis:
// un comentario no cuenta, y un import escrito de otra forma, sí.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { parseAst } from "vitest/node";

/** El contrato de un módulo, o el archivo de su dominio que el contrato reexporta (como exportación). */
export const DEFINICIONES = /^modulos\/([a-z-]+)\/src\/(?:contratos|dominio\/eventos)\.ts$/;
const ENTRADA = "@crm/eventos/definicion";
const RUTA_DE_LA_DEFINICION = /(^|\/)eventos\/(src\/)?definicion(\.[cm]?[jt]s)?$/;
/** Las otras entradas de `@crm/eventos`: no llevan a la declaración. */
const OTRAS_ENTRADAS: readonly string[] = ["@crm/eventos", "@crm/eventos/fallas"];

type Nodo = { type: string; [campo: string]: unknown };
type NodoConPadre = { nodo: Nodo; padre: Nodo | undefined };

const esNodo = (valor: unknown): valor is Nodo =>
  typeof valor === "object" && valor !== null && typeof (valor as Nodo).type === "string";

function* recorrer(nodo: Nodo, padre?: Nodo): Generator<NodoConPadre> {
  yield { nodo, padre };
  for (const valor of Object.values(nodo)) {
    for (const hijo of Array.isArray(valor) ? valor : [valor]) if (esNodo(hijo)) yield* recorrer(hijo, nodo);
  }
}

function nodosDe(archivo: string, codigo: string): NodoConPadre[] {
  const lang = /\.[cm]?ts$/.test(archivo) ? "ts" : archivo.endsWith(".tsx") ? "tsx" : "jsx";
  return [...recorrer(parseAst(codigo, { lang }) as unknown as Nodo)];
}

/** El texto de un string o de cada tramo de una plantilla: así se ven el `import()`, el `require` y las comillas invertidas. */
function textoDe(nodo: Nodo): string | undefined {
  const valor = nodo.type === "TemplateElement" ? (nodo.value as { cooked?: unknown }).cooked : nodo.value;
  return (nodo.type === "Literal" || nodo.type === "TemplateElement") && typeof valor === "string" ? valor : undefined;
}

/** ¿El texto lleva a `definicion.ts`, por el paquete o por una ruta relativa al archivo? */
function llevaALaDefinicion(archivo: string, texto: string): boolean {
  if (/^\.{1,2}\//.test(texto)) {
    // También la que pasa por `node_modules/@crm/eventos`, que es un enlace a este paquete.
    return RUTA_DE_LA_DEFINICION.test(path.posix.join(path.posix.dirname(archivo), texto));
  }
  // `@crm/eventos/` seguido de algo que no se conoce también cuenta: es una ruta armada por partes.
  return RUTA_DE_LA_DEFINICION.test(texto) || (/^@crm\/eventos\/\S*$/.test(texto) && !OTRAS_ENTRADAS.includes(texto));
}

/** ¿Es `import { <nombre> } from "<ruta>"`, sin alias ni otra cosa? */
function importaSolo(nodo: Nodo | undefined, nombre: string, ruta: string): boolean {
  if (nodo?.type !== "ImportDeclaration" || (nodo.source as Nodo).value !== ruta) return false;
  const [unico, ...mas] = nodo.specifiers as Nodo[];
  return (
    mas.length === 0 &&
    unico?.type === "ImportSpecifier" &&
    (unico.imported as Nodo).name === nombre &&
    (unico.local as Nodo).name === nombre
  );
}

/** El `tipo` de `eventoExterno({ tipo: "…", … })`, o `undefined` si no se puede leer ahí mismo. */
function tipoDeclarado(llamada: Nodo): string | undefined {
  const [objeto, ...mas] = llamada.arguments as Nodo[];
  if (mas.length || objeto?.type !== "ObjectExpression") return undefined;
  const propiedades = objeto.properties as Nodo[];
  // Un `...otro` o una clave calculada podrían cambiar el tipo que se lee.
  if (propiedades.some((p) => p.type !== "Property" || p.computed || (p.key as Nodo).type !== "Identifier")) {
    return undefined;
  }
  const tipos = propiedades.filter((p) => (p.key as Nodo).name === "tipo").map((p) => p.value as Nodo);
  return tipos.length === 1 && tipos[0]?.type === "Literal" ? textoDe(tipos[0]) : undefined;
}

/** Lo que `archivo` (su ruta desde la raíz, con `/`) hace con la declaración de externos y no puede hacer. */
export function problemasDeDeclaracion(archivo: string, codigo: string): string[] {
  const nodos = nodosDe(archivo, codigo);
  const menciones = nodos.filter(({ nodo }) => llevaALaDefinicion(archivo, textoDe(nodo) ?? ""));
  if (!menciones.length) return [];
  // `publicar` solo consulta si el evento está declarado.
  if (archivo === "plataforma/eventos/src/publicar.ts") {
    return menciones.every(({ padre }) => importaSolo(padre, "motivoDeExterno", "./definicion.ts"))
      ? []
      : [`${archivo}: de definicion.ts solo puede importar motivoDeExterno`];
  }
  const modulo = DEFINICIONES.exec(archivo)?.[1];
  if (!modulo) return [`${archivo}: un evento externo se declara solo en el contrato de su módulo`];
  if (!menciones.every(({ padre }) => importaSolo(padre, "eventoExterno", ENTRADA))) {
    return [`${archivo}: solo se admite import { eventoExterno } from "${ENTRADA}"`];
  }
  const problemas: string[] = [];
  for (const { nodo, padre } of nodos) {
    if (nodo.type !== "Identifier" || nodo.name !== "eventoExterno" || padre?.type === "ImportSpecifier") continue;
    const tipo = padre?.type === "CallExpression" && padre.callee === nodo ? tipoDeclarado(padre) : undefined;
    if (tipo === undefined) {
      problemas.push(
        `${archivo}: eventoExterno solo se usa llamándolo con un objeto y su tipo escrito como texto fijo`,
      );
    } else if (!tipo.startsWith(`${modulo}.`)) {
      problemas.push(`${archivo}: ${modulo} declara externo ${tipo}, y solo puede declarar los suyos (${modulo}.…)`);
    }
  }
  return [...new Set(problemas)];
}

/** Los archivos de código de `apps`, `plataforma` y `modulos`, sin los de prueba. */
export async function archivosDeCodigo(raiz: string): Promise<string[]> {
  const salida: string[] = [];
  const pendientes = ["apps", "plataforma", "modulos"];
  for (let carpeta = pendientes.pop(); carpeta !== undefined; carpeta = pendientes.pop()) {
    for (const entrada of await readdir(path.join(raiz, carpeta), { withFileTypes: true })) {
      const ruta = `${carpeta}/${entrada.name}`;
      if (entrada.isDirectory()) {
        if (!["node_modules", "dist"].includes(entrada.name)) pendientes.push(ruta);
      } else if (/\.[cm]?[jt]sx?$/.test(ruta) && !/\.test(-utils)?\.[cm]?[jt]sx?$/.test(ruta)) salida.push(ruta);
    }
  }
  return salida;
}

export async function problemasDelRepo(raiz: string): Promise<{ leidos: string[]; problemas: string[] }> {
  const leidos = await archivosDeCodigo(raiz);
  const problemas: string[] = [];
  for (const archivo of leidos) {
    problemas.push(...problemasDeDeclaracion(archivo, await readFile(path.join(raiz, archivo), "utf8")));
  }
  return { leidos, problemas };
}
