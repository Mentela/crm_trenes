// Textos libres en las exportaciones del módulo (REQ-SUC-016 y REQ-SUC-017; técnico 8.4.1.1 y 8.4.2; contrato 7.6.4.2 y
// 7.6.5.2; Ley 25.326, arts. 2, 4 y 10). El asunto y el texto de las comunicaciones, sus destinatarios, las causas de una
// investigación o la descripción de un daño se escriben a mano y pueden nombrar a una persona (el conductor, un herido,
// un vecino) o llevar sus datos de contacto. La migración no los marca `reservado` porque son del trabajo diario (salvo el
// fundamento del descarte de un hecho relevante y `textos_de_la_auditoria`, que sin los reservados ni salen), así
// que la exportación de @crm/db los deja pasar y acá se reemplazan por «[reservado]» (el nulo queda nulo: no había
// texto). La lista es una sola para las dos exportaciones: la general los reserva sin el rol `datos_reservados`, y el
// expediente para una autoridad, salvo con `incluirReservados` (T1-359; `plan/decisiones.md`, 2026-12-18), que exige el
// rol, la autoridad y el motivo, queda auditado y lo entrega «sin omisiones». La excepción es el fundamento de la
// validación de un envío (contrato 24.3.1, T1-358): sale solo si quien exporta lo puede ver (`veElFundamento`), aunque
// tenga el rol `datos_reservados`.
//
// Toda otra columna de texto que sale está clasificada en `columnasDeLaExportacion.ts`, y un test falla si falta una.
//
// Huellas de textos reservados (decidido por delegación, `plan/decisiones.md`, 2026-12-01; T1-189): la huella SHA-256
// de un texto de plantilla con un nombre adentro se recupera probando candidatos (el texto del hecho relevante sale del
// suceso; falta adivinar el nombre). Así que la huella individual de cada texto reservado también sale como
// «[reservado]»: la de las comunicaciones (de su texto), la de los avisos (del texto enviado, que no se guarda), la de
// la validación de la difusión (del mismo texto que el aviso), la del informe de investigación (de sus causas,
// conclusiones y medidas) y la de cada versión de un documento, que repiten sus firmas (de su contenido: un legajo o un
// nombre solo se adivina enseguida; T1-455). La integridad de lo exportado se verifica con la huella
// de la tabla ya redactada en `manifiesto.json`. La huella de una evidencia es la de su archivo, no la de un texto, y
// sigue saliendo: es la que permite verificar el archivo que entrega el expediente (REQ-SUC-016 y REQ-SUC-017).
//
// El contenido de los documentos no reservados sale aparte, en `contenidos_de_documentos.json`, y se reserva con la
// misma regla (`reservarContenidoDeDocumento`, T1-455): los formularios /02 y /05 llevan los nombres y los legajos del
// personal (PETG, 06-221 y 06-224) y la constancia de escribano, su nombre. Salen las claves; los valores, no.

/** Lo que sale en lugar de un texto libre reservado. */
export const MARCA_DE_RESERVADO = "[reservado]";

/**
 * Los textos libres de cada tabla que se reservan en las dos exportaciones (Ley 25.326, arts. 2, 4 y 10). Un campo es una
 * columna o, en un jsonb, una ruta desde la columna: `magnitud.detalle` es una clave, `causas[]` cada elemento y
 * `no_aplica[].fundamento` esa clave de cada elemento; el resto del jsonb sale igual.
 */
export const TEXTOS_LIBRES: Readonly<Record<string, readonly string[]>> = {
  comunicaciones_del_suceso: ["asunto", "texto", "destinatario", "constancia"],
  avisos_del_suceso: ["destinatario"],
  // El autor lo escribe quien carga y su formato (`testigo:Ramon_Ortiz`) no impide un nombre; `cargada_por` lo pone el servidor.
  evidencias_del_suceso: ["autor", "descripcion", "nombre_de_archivo"],
  sucesos: ["otros_datos", "descarte_de_hecho_relevante", "magnitud.detalle", "no_aplica[].fundamento"],
  // El mismo fundamento del descarte queda también en el reloj de 24 h del hecho relevante (`hechoRelevante.ts`). La
  // migración 0037 además marca las dos columnas `reservado` (T1-532): sin los reservados no salen.
  relojes_del_suceso: ["fundamento_del_descarte"],
  danos_de_terceros: ["descripcion"],
  bienes_afectados_del_dano: ["descripcion"],
  // El responsable es texto libre: puede ser un cargo o el nombre de una persona (por eso tampoco va en los eventos).
  // La autoridad que la ordenó también se escribe a mano y puede nombrar a un juez o a un fiscal.
  medidas_del_suceso: ["autoridad", "descripcion", "responsable", "evaluacion_de_eficacia"],
  normalizaciones_del_suceso: ["fundamento_sin_precaucion"],
  informes_de_investigacion: ["causas[]", "conclusiones", "fundamento_sin_medidas"],
  // La referencia puede ser una carátula («Pérez, Juan c/ …»): la ruta pide que no lleve datos personales, pero no lo valida.
  demandas_del_suceso: ["referencia", "copia_nombre", "aviso_destinatario", "constancia_referencia"],
  // Las versiones de los documentos reservados ni salen; el motivo de la corrección de los demás es texto libre.
  versiones_de_documento: ["motivo"],
  // El valor anterior de un texto editado y el motivo de un acceso (T1-473). La migración además lo marca `reservado`: sin los
  // reservados la columna ni sale.
  textos_de_la_auditoria: ["texto"],
  // El plan de respuesta (T1-456), que solo sale en la general. El responsable y el instructor pueden ser un cargo o el nombre
  // de una persona, y el teléfono de un contacto, el de alguien. De un simulacro se reservan solo esas partes de sus jsonb.
  versiones_del_pre: ["motivo", "responsable"],
  coordinaciones_del_pre: ["constancia"],
  cambios_significativos_del_pre: ["descripcion"],
  contactos_de_emergencia: ["telefono", "canal_alternativo"],
  capacitaciones_del_pre: ["instructor", "constancia"],
  simulacros_del_pre: [
    "resultados",
    "participantes[].nombre",
    "acciones[].descripcion",
    "acciones[].responsable",
    "acciones[].evidencia.referencia",
  ],
};

/** Las columnas con la huella de un texto reservado, que se reservan igual que el texto. */
export const HUELLAS_DE_TEXTOS_RESERVADOS: Readonly<Record<string, readonly string[]>> = {
  comunicaciones_del_suceso: ["huella"],
  avisos_del_suceso: ["huella"],
  validaciones_de_difusion: ["huella"],
  informes_de_investigacion: ["huella"],
  // La del contenido de los documentos no reservados y la de lo firmado, que es la misma (T1-455).
  versiones_de_documento: ["huella"],
  firmas_de_documento: ["huella"],
};

/** Todo lo que las exportaciones reservan de cada tabla: sus textos libres y sus huellas. */
export const COLUMNAS_RESERVADAS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  [...new Set([...Object.keys(TEXTOS_LIBRES), ...Object.keys(HUELLAS_DE_TEXTOS_RESERVADOS)])].map((tabla) => [
    tabla,
    [...(TEXTOS_LIBRES[tabla] ?? []), ...(HUELLAS_DE_TEXTOS_RESERVADOS[tabla] ?? [])],
  ]),
);

/**
 * El contenido de una versión de documento con cada valor reservado (Ley 25.326, arts. 2, 4 y 10; T1-455). Quedan las
 * claves, que son los campos del formulario, y los nulos. Un valor que no es un texto se reserva entero, y un contenido
 * que no es un objeto, también: nunca pasa.
 */
export function reservarContenidoDeDocumento(contenido: unknown): unknown {
  if (typeof contenido !== "object" || contenido === null || Array.isArray(contenido)) return MARCA_DE_RESERVADO;
  return Object.fromEntries(
    Object.entries(contenido).map(([clave, valor]) => [clave, valor === null ? null : MARCA_DE_RESERVADO]),
  );
}

/** La columna de un campo reservado y, si es de un jsonb, los pasos de su ruta (`[]` es «cada elemento»). */
export function partesDelCampo(campo: string): { columna: string; pasos: string[] } {
  const partes = /^([a-z0-9_]+)((?:\[\]|\.[a-z0-9_]+)*)$/i.exec(campo);
  if (!partes?.[1]) throw new Error(`Campo reservado mal escrito: ${campo}`);
  return { columna: partes[1], pasos: partes[2]?.match(/\[\]|[a-z0-9_]+/gi) ?? [] };
}

/**
 * `valor` con lo que hay en la ruta cambiado por `transformar`. Los nulos quedan nulos. Si no tiene la forma de la ruta, se
 * reserva entero: nunca pasa.
 */
export function transformarEnRuta(
  valor: unknown,
  pasos: readonly string[],
  transformar: (hoja: unknown) => unknown,
): unknown {
  if (valor === null) return null;
  const [paso, ...resto] = pasos;
  if (paso === undefined) return transformar(valor);
  if (paso === "[]") {
    return Array.isArray(valor)
      ? valor.map((elemento) => transformarEnRuta(elemento, resto, transformar))
      : MARCA_DE_RESERVADO;
  }
  if (typeof valor !== "object" || Array.isArray(valor)) return MARCA_DE_RESERVADO;
  return Object.fromEntries(
    Object.entries(valor).map(([clave, v]) => [clave, clave === paso ? transformarEnRuta(v, resto, transformar) : v]),
  );
}

/** `valor` con lo que hay en la ruta reservado. */
const reservarEnRuta = (valor: unknown, pasos: readonly string[]) =>
  transformarEnRuta(valor, pasos, () => MARCA_DE_RESERVADO);

/** El texto exportado de cada columna con algo reservado: la marca o, en un jsonb, el mismo objeto con sus rutas. */
function redactoresDe(campos: readonly string[]): ReadonlyMap<string, (texto: string) => string> {
  const rutas = new Map<string, string[][]>();
  for (const campo of campos) {
    const { columna, pasos } = partesDelCampo(campo);
    rutas.set(columna, [...(rutas.get(columna) ?? []), pasos]);
  }
  return new Map(
    [...rutas].map(([columna, deLaColumna]) => [
      columna,
      (texto: string) =>
        deLaColumna.some((pasos) => pasos.length === 0)
          ? MARCA_DE_RESERVADO
          : JSON.stringify(deLaColumna.reduce<unknown>(reservarEnRuta, JSON.parse(texto))),
    ]),
  );
}

/** Un campo CSV tal como está en el archivo (con sus comillas) y si es el nulo (vacío sin comillas). */
type Campo = { crudo: string; nulo: boolean };

/** El valor de un campo CSV sin sus comillas. */
const valorDe = ({ crudo }: Campo) => (crudo.startsWith('"') ? crudo.slice(1, -1).replaceAll('""', '"') : crudo);

/** Un valor como campo CSV, entre comillas con la misma regla que @crm/db. */
const crudoDe = (valor: string) =>
  valor === "" || /[",\r\n]/.test(valor) ? `"${valor.replaceAll('"', '""')}"` : valor;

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
 * El archivo de una tabla con cada campo de `campos` (una columna o una ruta de un jsonb, como en `TEXTOS_LIBRES`)
 * reemplazado por «[reservado]», en el mismo formato y orden en que lo escribió la exportación de @crm/db (su huella se
 * recalcula después). Con `soloIds`, solo en las filas con ese `id`; las demás quedan como están.
 */
export function reservarTextosLibres(
  contenido: string,
  formato: "csv" | "json",
  campos: readonly string[],
  soloIds?: ReadonlySet<string>,
): string {
  const redactores = redactoresDe(campos);
  const seReserva = (id: string | null | undefined) => !soloIds || soloIds.has(id ?? "");
  if (formato === "json") {
    const filas = JSON.parse(contenido) as Record<string, string | null>[];
    if (filas.length === 0) return contenido;
    const reservadas = filas.map((fila) =>
      Object.fromEntries(
        Object.entries(fila).map(([c, v]) => {
          const redactar = redactores.get(c);
          return [c, redactar && v !== null && seReserva(fila.id) ? redactar(v) : v];
        }),
      ),
    );
    return `[${reservadas.map((f, i) => `${i === 0 ? "\n" : ",\n"}${JSON.stringify(f)}`).join("")}\n]\n`;
  }
  const [encabezado, ...filas] = leerCsv(contenido);
  if (!encabezado) return contenido;
  const porIndice = encabezado.map((campo) => redactores.get(campo.crudo));
  if (!porIndice.some(Boolean)) return contenido;
  const columnaDelId = encabezado.findIndex((campo) => campo.crudo === "id");
  if (soloIds && columnaDelId < 0) throw new Error("La tabla no tiene la columna id: no se sabe qué filas reservar");
  const idDe = (fila: Campo[]) => fila[columnaDelId]?.crudo.replace(/^"|"$/g, "");
  const linea = (fila: Campo[]) => fila.map((c) => c.crudo).join(",");
  const reservadas = filas.map((fila) =>
    seReserva(idDe(fila))
      ? fila.map((campo, i) => {
          const redactar = porIndice[i];
          return redactar && !campo.nulo ? { crudo: crudoDe(redactar(valorDe(campo))), nulo: false } : campo;
        })
      : fila,
  );
  return [encabezado, ...reservadas].map((f) => `${linea(f)}\n`).join("");
}
