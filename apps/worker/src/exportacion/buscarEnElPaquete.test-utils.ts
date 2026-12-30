// Lo que comparten los tests que buscan cada valor reservado en todos los archivos del paquete (T1-469 y T1-509;
// REQ-PLA-011; Ley 25.326, arts. 4 y 10): correr la exportación completa como el worker, abrirla y buscar en ella.
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Kysely } from "@crm/db";
import { crearTrabajoDeExportacionCompleta, type ManifiestoDelPaquete } from "./exportacionCompleta.ts";
import {
  abrirPaquete,
  archivosDe,
  type EntornoDeExportacion,
  filaDelPedido,
  leerCsv,
  leerTexto,
  logDePrueba,
  pedidoAprobado,
} from "./pruebas.test-utils.ts";

export type Paquete = { carpeta: string; manifiesto: ManifiestoDelPaquete; archivos: Map<string, Buffer> };

/** El trabajo lee con `crm_exportacion` y escribe el pedido con `crm_app`, como en el worker. */
export async function exportarPaquete(entorno: EntornoDeExportacion, incluyeReservados: boolean): Promise<Paquete> {
  const pedidoId = await pedidoAprobado(entorno.base, { incluyeReservados });
  const trabajo = crearTrabajoDeExportacionCompleta({
    databaseUrlExportacion: entorno.base.urlExportacion,
    almacen: entorno.almacen,
    vencimientoDias: 7,
    carpetaTemporal: entorno.temporales,
  });
  await trabajo.manejar(
    { pedidoId },
    {
      trabajoId: randomUUID(),
      db: entorno.base.dbApp as unknown as Kysely<object>,
      log: logDePrueba().log,
      senal: new AbortController().signal,
      intento: 1,
      ultimoIntento: true,
      apagando: () => false,
    },
  );
  const { clave, version } = await filaDelPedido(entorno.base, pedidoId);
  const carpeta = await abrirPaquete(entorno, clave ?? "", version ?? "");
  const archivos = new Map<string, Buffer>();
  for (const archivo of await archivosDe(carpeta)) archivos.set(archivo, await readFile(path.join(carpeta, archivo)));
  return { carpeta, manifiesto: JSON.parse(await leerTexto(carpeta, "manifiesto.json")), archivos };
}

/** El valor tal cual, en hexadecimal (como sale un `bytea`) o en base64, empiece donde empiece. */
export function lleva(contenido: Buffer, valor: string): boolean {
  const bytes = Buffer.from(valor);
  const enBase64 = [0, 1, 2].map((corrido) => {
    const texto = Buffer.concat([Buffer.alloc(corrido), bytes])
      .toString("base64")
      .replace(/=+$/, "");
    // Sin los caracteres que dependen de lo que hay antes o después del valor.
    return texto.slice(corrido === 0 ? 0 : corrido + 1, -1);
  });
  return [valor, bytes.toString("hex"), ...enBase64].some((forma) => contenido.includes(forma));
}

export const archivosCon = ({ archivos }: Paquete, valor: string) =>
  [...archivos].filter(([, contenido]) => lleva(contenido, valor)).map(([archivo]) => archivo);

/** Las filas de una tabla exportada, por el nombre de cada columna. */
export function filas({ archivos }: Paquete, archivo: string): Record<string, string>[] {
  const [encabezado = [], ...resto] = leerCsv(archivos.get(archivo)?.toString("utf8") ?? "");
  if (encabezado.length === 0) throw new Error(`${archivo} no está en el paquete`);
  return resto.map((fila) => Object.fromEntries(encabezado.map((columna, i) => [columna, fila[i] ?? ""])));
}

export const columnasDe = ({ manifiesto }: Paquete, esquema: string, tabla: string) =>
  manifiesto.esquemas.find((m) => m.esquema === esquema)?.tablas.find((t) => t.tabla === tabla)?.columnas ?? [];
export const excluidas = ({ manifiesto }: Paquete, esquema: string) =>
  manifiesto.esquemas.find((m) => m.esquema === esquema)?.excluidos.columnas ?? [];
export const tratadas = ({ manifiesto }: Paquete, esquema: string) =>
  manifiesto.esquemas.find((m) => m.esquema === esquema)?.columnasTratadas ?? [];
