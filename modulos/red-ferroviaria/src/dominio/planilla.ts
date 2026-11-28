// Lectura de un listado del pliego pasado a planilla (REQ-RED-004). Reglas puras, sin base.
//
// Los listados del anexo I vienen en PDF; la carga parte de su transcripción a una planilla de texto separada por punto
// y coma (la coma es el separador decimal de los listados), con la página y la fila del PDF en las dos primeras
// columnas. Las líneas vacías y las que empiezan con «#» (notas de quien transcribió) no son filas. Contrato 5.2.7: lo
// que no se puede leer no se adivina: la fila se rechaza con su texto y queda en el informe.
import { ErrorDeDominio } from "@crm/nucleo";
import { type EntradaSinArchivo, rechazo, type UbicacionEnElArchivo } from "./informeDeCarga.ts";

/** Una fila leída: su ubicación en el PDF y en el archivo, el texto original y las celdas sin espacios de más. */
export type FilaDePlanilla<C extends string> = UbicacionEnElArchivo & {
  pagina: number;
  fila: number;
  celdas: Record<C, string>;
};

export type PlanillaLeida<C extends string> = { filas: FilaDePlanilla<C>[]; rechazos: EntradaSinArchivo[] };

export const planillaInvalida = (detalle: string) =>
  new ErrorDeDominio({ codigo: "planilla-invalida", titulo: "El archivo no se puede leer", estado: 422, detalle });

const SEPARADOR = ";";
const RE_ENTERO_POSITIVO = /^[1-9]\d{0,5}$/;

const enteroPositivo = (celda: string | undefined) =>
  celda !== undefined && RE_ENTERO_POSITIVO.test(celda.trim()) ? Number(celda.trim()) : null;

/**
 * Lee la planilla: el primer renglón que no es nota tiene que ser exactamente `columnas` (que empiezan con `pagina` y
 * `fila`), o se rechaza el archivo entero (`planilla-invalida`, 422). Cada fila con otra cantidad de celdas se
 * rechaza por desalineada, sin página o fila válidas por `ubicacion-invalida` y con la página y la fila de otra
 * anterior por `fila-repetida` (la página y la fila son el origen del dato: no puede haber dos).
 */
export function leerPlanilla<C extends string>(contenido: string, columnas: readonly C[]): PlanillaLeida<C> {
  if (typeof contenido !== "string") throw planillaInvalida("El contenido del archivo tiene que ser texto");
  const filas: FilaDePlanilla<C>[] = [];
  const rechazos: EntradaSinArchivo[] = [];
  const vistas = new Set<string>();
  let encabezado = false;

  contenido.split("\n").forEach((cruda, indice) => {
    const texto = cruda.replace(/\r$/, "");
    if (texto.trim() === "" || texto.trimStart().startsWith("#")) return;
    const celdas = texto.split(SEPARADOR).map((c) => c.trim());
    if (!encabezado) {
      if (celdas.join(SEPARADOR).toLowerCase() !== columnas.join(SEPARADOR)) {
        throw planillaInvalida(`El encabezado tiene que ser «${columnas.join(SEPARADOR)}» y es «${texto}»`);
      }
      encabezado = true;
      return;
    }
    const pagina = enteroPositivo(celdas[0]);
    const fila = enteroPositivo(celdas[1]);
    const ubicacion: UbicacionEnElArchivo = { lineaDelArchivo: indice + 1, pagina, fila, texto };
    const clave = `${pagina}/${fila}`;
    const repetida = pagina !== null && fila !== null && vistas.has(clave);
    if (pagina !== null && fila !== null) vistas.add(clave);
    if (celdas.length !== columnas.length) {
      rechazos.push(
        rechazo(
          ubicacion,
          "fila-desalineada",
          `La fila tiene ${celdas.length} celdas y el listado tiene ${columnas.length} columnas`,
        ),
      );
      return;
    }
    if (pagina === null || fila === null) {
      rechazos.push(
        rechazo(ubicacion, "ubicacion-invalida", "La página y la fila del listado son enteros mayores que cero"),
      );
      return;
    }
    if (repetida) {
      rechazos.push(rechazo(ubicacion, "fila-repetida", `Ya hay otra fila ${fila} en la página ${pagina}`));
      return;
    }
    const porColumna = Object.fromEntries(columnas.map((c, i) => [c, celdas[i] ?? ""])) as Record<C, string>;
    filas.push({ pagina, fila, lineaDelArchivo: indice + 1, texto, celdas: porColumna });
  });

  if (!encabezado) throw planillaInvalida(`El archivo está vacío: falta el encabezado «${columnas.join(SEPARADOR)}»`);
  return { filas, rechazos };
}
