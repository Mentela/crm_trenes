// Los pasos de la pila de un error, sin nada que pueda ser de su mensaje (T1-580; REQ-PLA-003; Ley 25.326, art. 4).
// La pila es un texto: el nombre y el mensaje del error y, a cada renglón, «    at función (archivo:línea:columna)». El
// mensaje puede traer renglones que imitan un paso, y la función, el valor de una propiedad calculada (`{ [nombre]() {} }`).
// Por eso de cada paso queda solo el lugar, desde la carpeta del repositorio: con eso se encuentra la función.

/** El más útil es el primero: dónde falló. */
const MAXIMO_DE_PASOS = 30;
/** De un paso. Una ruta real no llega. */
const LARGO_DE_UN_PASO = 1_000;
/** Lo que se mira del final de la pila y del mensaje, para que uno enorme no frene a quien escribe el log. */
const LARGO_QUE_SE_MIRA = 256_000;

const EMPIEZA_UN_PASO = "    at ";
/** `/srv/crm/apps/api/src/app.ts:10:3`, con o sin `file://`. Lo que sigue a un «?» puede traer un dato y no queda. */
const DE_UN_ARCHIVO =
  /[/(\s]((?:apps|plataforma|modulos|herramientas|node_modules)\/[\w@.+/[\]-]+\.[cm]?[jt]sx?)(?:\?[^\s()]*)?(:\d{1,7}:\d{1,7})\)?$/;
/** `node:internal/process/task_queues:104:5`. */
const DE_NODE = /[(\s](node:[a-z][a-z\d_/-]*:\d{1,7}:\d{1,7})\)?$/;

function lugarDe(linea: string): string | undefined {
  if (linea.length > LARGO_DE_UN_PASO) return undefined;
  const archivo = DE_UN_ARCHIVO.exec(linea.replaceAll("\\", "/"));
  return archivo ? `${archivo[1]}${archivo[2]}` : DE_NODE.exec(linea)?.[1];
}

/** V8 separa los pasos solo con «\n»: un «\r» o un separador unicode es parte del texto. */
const renglones = (texto: string) => texto.slice(-LARGO_QUE_SE_MIRA).split("\n");

/**
 * `modulos/bienes/src/aplicacion/fotos.ts:27:12`, un texto por paso. Son los renglones del final de la pila que tienen
 * la forma de un paso, menos los que están en el nombre o en el mensaje del error.
 */
export function pasosDeLaPila(pila: string, nombre: string, mensaje: string): string[] {
  const encabezado = new Set([nombre, mensaje, `${nombre}: ${mensaje}`].flatMap(renglones));
  const lineas = renglones(pila);
  let primero = lineas.length;
  // El renglón 0 nunca es un paso: es el nombre y el mensaje, aunque lo imite.
  while (primero > 1 && lineas[primero - 1]?.startsWith(EMPIEZA_UN_PASO)) primero--;

  const pasos: string[] = [];
  for (const linea of lineas.slice(primero)) {
    if (pasos.length === MAXIMO_DE_PASOS) break;
    const lugar = encabezado.has(linea) ? undefined : lugarDe(linea);
    if (lugar) pasos.push(lugar);
  }
  return pasos;
}
