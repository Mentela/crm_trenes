// Textos libres en la exportación general del módulo (REQ-SUC-016; técnico 8.4.1.1; contrato 7.6.5.2; Ley 25.326,
// arts. 2, 4 y 10). El asunto y el texto de las comunicaciones y el destinatario de los avisos se escriben a mano y
// pueden nombrar a una persona (el conductor, un herido, un vecino). La migración no los marca `reservado` porque son
// del trabajo diario, así que la exportación de @crm/db los deja pasar: sin el rol `datos_reservados`, la exportación
// general los reemplaza por «[reservado]» (el nulo queda nulo: no había texto). En el expediente para una autoridad
// salen completos: ya exige autoridad y motivo y queda auditado.

/** Lo que sale en lugar de un texto libre sin el rol de datos reservados. */
export const MARCA_DE_RESERVADO = "[reservado]";

/** Las columnas de texto libre de cada tabla que se reservan en la exportación general. */
export const TEXTOS_LIBRES: Readonly<Record<string, readonly string[]>> = {
  comunicaciones_del_suceso: ["asunto", "texto"],
  avisos_del_suceso: ["destinatario"],
};

/** Un campo CSV tal como está en el archivo (con sus comillas) y si es el nulo (vacío sin comillas). */
type Campo = { crudo: string; nulo: boolean };

/** Las filas de un CSV en RFC 4180, con fin de línea `\n`, como lo escribe @crm/db. */
function leerCsv(contenido: string): Campo[][] {
  const filas: Campo[][] = [];
  let fila: Campo[] = [];
  let i = 0;
  while (i < contenido.length) {
    let fin = i;
    if (contenido[i] === '"') {
      fin = i + 1;
      for (;;) {
        const comilla = contenido.indexOf('"', fin);
        if (comilla < 0) throw new Error("CSV mal formado: comillas sin cerrar");
        if (contenido[comilla + 1] === '"') fin = comilla + 2;
        else {
          fin = comilla + 1;
          break;
        }
      }
    } else {
      while (fin < contenido.length && contenido[fin] !== "," && contenido[fin] !== "\n") fin++;
    }
    const crudo = contenido.slice(i, fin);
    fila.push({ crudo, nulo: crudo === "" });
    if (contenido[fin] === ",") i = fin + 1;
    else {
      filas.push(fila);
      fila = [];
      i = fin + 1;
    }
  }
  return filas;
}

/**
 * El archivo de una tabla con cada valor de `columnas` reemplazado por «[reservado]», en el mismo formato y orden en
 * que lo escribió la exportación de @crm/db (su huella se recalcula después).
 */
export function reservarTextosLibres(contenido: string, formato: "csv" | "json", columnas: readonly string[]): string {
  if (formato === "json") {
    const filas = JSON.parse(contenido) as Record<string, string | null>[];
    if (filas.length === 0) return contenido;
    const reservadas = filas.map((fila) =>
      Object.fromEntries(
        Object.entries(fila).map(([c, v]) => [c, columnas.includes(c) && v !== null ? MARCA_DE_RESERVADO : v]),
      ),
    );
    return `[${reservadas.map((f, i) => `${i === 0 ? "\n" : ",\n"}${JSON.stringify(f)}`).join("")}\n]\n`;
  }
  const [encabezado, ...filas] = leerCsv(contenido);
  if (!encabezado) return contenido;
  const indices = encabezado.flatMap((campo, i) => (columnas.includes(campo.crudo) ? [i] : []));
  if (indices.length === 0) return contenido;
  const linea = (fila: Campo[]) => fila.map((c) => c.crudo).join(",");
  const reservadas = filas.map((fila) =>
    fila.map((campo, i) => (indices.includes(i) && !campo.nulo ? { crudo: MARCA_DE_RESERVADO, nulo: false } : campo)),
  );
  return [encabezado, ...reservadas].map((f) => `${linea(f)}\n`).join("");
}
