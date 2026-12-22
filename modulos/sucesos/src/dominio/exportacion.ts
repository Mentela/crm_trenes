// Textos libres en la exportación general del módulo (REQ-SUC-016; técnico 8.4.1.1; contrato 7.6.5.2; Ley 25.326,
// arts. 2, 4 y 10). El asunto y el texto de las comunicaciones, el destinatario de los avisos, la descripción y el
// nombre de archivo de las evidencias, los otros datos del suceso, el fundamento del descarte de su hecho relevante (en
// el suceso y en su reloj) y la descripción del daño y de cada bien afectado se escriben a mano y pueden nombrar a una
// persona (el conductor, un herido, un vecino). La migración no los marca `reservado` porque son del trabajo diario,
// así que la exportación de @crm/db los deja pasar: sin el rol `datos_reservados`, la exportación general los reemplaza
// por «[reservado]» (el nulo queda nulo: no había texto). En el expediente para una autoridad salen completos: ya exige
// autoridad y motivo y queda auditado. La excepción es el fundamento de la validación de un envío (contrato 24.3.1,
// T1-358): sale solo si quien exporta lo puede ver (`veElFundamento`), aunque tenga el rol `datos_reservados`.
//
// Huellas de textos reservados (decidido por delegación, `plan/decisiones.md`, 2026-12-01; T1-189): la huella SHA-256
// de un texto de plantilla con un nombre adentro se recupera probando candidatos (el texto del hecho relevante sale del
// suceso; falta adivinar el nombre). Así que, sin el rol, la huella individual de cada texto reservado también sale como
// «[reservado]»: la de las comunicaciones (de su texto), la de los avisos (del texto enviado, que no se guarda) y la de
// la validación de la difusión (del mismo texto que el aviso). La integridad de lo exportado se verifica con la huella
// de la tabla ya redactada en `manifiesto.json`. La huella de una evidencia es la de su archivo, no la de un texto, y
// sigue saliendo: es la que permite verificar el archivo que entrega el expediente (REQ-SUC-016 y REQ-SUC-017).

/** Lo que sale en lugar de un texto libre sin el rol de datos reservados. */
export const MARCA_DE_RESERVADO = "[reservado]";

/** Las columnas de texto libre de cada tabla que se reservan en la exportación general. */
export const TEXTOS_LIBRES: Readonly<Record<string, readonly string[]>> = {
  comunicaciones_del_suceso: ["asunto", "texto"],
  avisos_del_suceso: ["destinatario"],
  evidencias_del_suceso: ["descripcion", "nombre_de_archivo"],
  sucesos: ["otros_datos", "descarte_de_hecho_relevante"],
  // El mismo fundamento del descarte queda también en el reloj de 24 h del hecho relevante (`hechoRelevante.ts`).
  relojes_del_suceso: ["fundamento_del_descarte"],
  danos_de_terceros: ["descripcion"],
  bienes_afectados_del_dano: ["descripcion"],
};

/** Las columnas con la huella de un texto reservado, que se reservan igual que el texto en la exportación general. */
export const HUELLAS_DE_TEXTOS_RESERVADOS: Readonly<Record<string, readonly string[]>> = {
  comunicaciones_del_suceso: ["huella"],
  avisos_del_suceso: ["huella"],
  validaciones_de_difusion: ["huella"],
};

/** Todo lo que la exportación general reserva de cada tabla sin el rol: sus textos libres y sus huellas. */
export const COLUMNAS_RESERVADAS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  [...new Set([...Object.keys(TEXTOS_LIBRES), ...Object.keys(HUELLAS_DE_TEXTOS_RESERVADOS)])].map((tabla) => [
    tabla,
    [...(TEXTOS_LIBRES[tabla] ?? []), ...(HUELLAS_DE_TEXTOS_RESERVADOS[tabla] ?? [])],
  ]),
);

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
 * que lo escribió la exportación de @crm/db (su huella se recalcula después). Con `soloIds`, solo en las filas con ese
 * `id`; las demás quedan como están.
 */
export function reservarTextosLibres(
  contenido: string,
  formato: "csv" | "json",
  columnas: readonly string[],
  soloIds?: ReadonlySet<string>,
): string {
  const seReserva = (id: string | null | undefined) => !soloIds || soloIds.has(id ?? "");
  if (formato === "json") {
    const filas = JSON.parse(contenido) as Record<string, string | null>[];
    if (filas.length === 0) return contenido;
    const reservadas = filas.map((fila) =>
      Object.fromEntries(
        Object.entries(fila).map(([c, v]) => [
          c,
          columnas.includes(c) && v !== null && seReserva(fila.id) ? MARCA_DE_RESERVADO : v,
        ]),
      ),
    );
    return `[${reservadas.map((f, i) => `${i === 0 ? "\n" : ",\n"}${JSON.stringify(f)}`).join("")}\n]\n`;
  }
  const [encabezado, ...filas] = leerCsv(contenido);
  if (!encabezado) return contenido;
  const indices = encabezado.flatMap((campo, i) => (columnas.includes(campo.crudo) ? [i] : []));
  if (indices.length === 0) return contenido;
  const columnaDelId = encabezado.findIndex((campo) => campo.crudo === "id");
  if (soloIds && columnaDelId < 0) throw new Error("La tabla no tiene la columna id: no se sabe qué filas reservar");
  const idDe = (fila: Campo[]) => fila[columnaDelId]?.crudo.replace(/^"|"$/g, "");
  const linea = (fila: Campo[]) => fila.map((c) => c.crudo).join(",");
  const reservadas = filas.map((fila) =>
    seReserva(idDe(fila))
      ? fila.map((campo, i) =>
          indices.includes(i) && !campo.nulo ? { crudo: MARCA_DE_RESERVADO, nulo: false } : campo,
        )
      : fila,
  );
  return [encabezado, ...reservadas].map((f) => `${linea(f)}\n`).join("");
}
