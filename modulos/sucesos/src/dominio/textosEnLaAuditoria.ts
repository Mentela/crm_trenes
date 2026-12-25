// Textos que la auditoría no copia (T1-471; REQ-SUC-016 y REQ-SUC-017; Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6). La
// cadena no se puede corregir ni borrar y sale entera en la exportación completa, así que un nombre copiado ahí queda
// para siempre. De cada registro auditado, los textos que las exportaciones reservan (`TEXTOS_LIBRES`), sus huellas
// (`HUELLAS_DE_TEXTOS_RESERVADOS`) y las columnas que la migración comenta como `reservado` van como «[reservado]»: el
// registro dice que había un dato y cuál es la fila, y el valor está en su tabla.
//
// Hay una excepción: el valor anterior de un texto que se pisa. Su tabla ya no lo tiene y la auditoría es la única copia,
// así que queda en `antes` (lo pidió la sesión de revisión; si tiene que salir lo decide una persona).
//
// Los documentos del expediente no pasan por acá: `documentoAuditado` lleva solo ids y claves. El fundamento del descarte
// del hecho relevante sigue en la auditoría porque REQ-SUC-006 lo pide así.
import { MARCA_DE_RESERVADO, partesDelCampo, transformarEnRuta } from "./exportacion.ts";

/**
 * Lo que se reserva de cada registro auditado, con las rutas de `TEXTOS_LIBRES` pero sobre el objeto que se audita. Un
 * test compara esta lista con `COLUMNAS_RESERVADAS`: una columna reservada nueva que nadie clasificó acá lo hace fallar.
 */
export const RESERVADOS_EN_LA_AUDITORIA = {
  suceso: ["otrosDatos", "magnitud.detalle", "noAplica[].fundamento"],
  comunicacion: ["destinatario", "asunto", "texto", "constancia", "huella"],
  aviso: ["destinatario", "huella"],
  validacionDeDifusion: ["huella"],
  evidencia: ["autor"],
  dano: ["descripcion", "bienes[].descripcion"],
  bienAfectado: ["descripcion"],
  // El cronograma repite la descripción y el responsable de cada medida.
  informeDeInvestigacion: [
    "causas[]",
    "conclusiones",
    "fundamentoSinMedidas",
    "cronograma[].descripcion",
    "cronograma[].responsable",
    "huella",
  ],
  medida: ["autoridad", "descripcion", "responsable", "evaluacionDeEficacia"],
  normalizacion: ["fundamentoSinPrecaucion"],
  // Las huellas de la demanda son de archivos (la copia y la constancia), no de estos textos.
  demanda: ["referencia", "aviso.destinatario", "aviso.copia.nombre", "aviso.constancia.referencia"],
  // Reservados en la migración 0004: la tabla entera y los legajos de quienes asistieron.
  personalDelPre: ["legajo", "nombre"],
  capacitacion: ["asistentes[]"],
} as const satisfies Readonly<Record<string, readonly string[]>>;

export type RegistroAuditado = keyof typeof RESERVADOS_EN_LA_AUDITORIA;

type Auditado = Record<string, unknown>;

/** Las rutas que pasan por una lista. */
type RutaDeLista = Extract<
  (typeof RESERVADOS_EN_LA_AUDITORIA)[RegistroAuditado][number],
  `${string}[]` | `${string}[].${string}`
>;

const delElemento = (clave: string) => (elemento: unknown) => (elemento as Auditado | null)?.[clave];

/**
 * Qué identifica a cada elemento de una lista, para comparar su texto con el del mismo elemento y no con el de otro que
 * dice lo mismo. Una ruta de lista nueva no compila hasta que se decide acá.
 */
const IDENTIDAD_EN_LA_LISTA: Readonly<Record<RutaDeLista, (elemento: unknown, lugar: number) => unknown>> = {
  // Cada dato se marca una sola vez (`erroresDeNoAplica`).
  "noAplica[].fundamento": delElemento("dato"),
  "bienes[].descripcion": delElemento("id"),
  "cronograma[].descripcion": delElemento("id"),
  "cronograma[].responsable": delElemento("id"),
  // Una causa es un texto sin id: vale su lugar. Si se quita una, las que se corren quedan en claro en `antes`: no se sabe
  // cuál es cuál, y perder la única copia no se puede deshacer.
  "causas[]": (_, lugar) => lugar,
  // El legajo identifica al asistente, y va una sola vez (`erroresDeCapacitacion`): si está en la lista nueva, sigue guardado.
  "asistentes[]": (legajo) => legajo,
};

/** `valor` con cada texto de la ruta cambiado por `transformar`, que recibe también qué elemento de la lista lo lleva. */
function transformarTextos(
  campo: string,
  valor: unknown,
  pasos: readonly string[],
  transformar: (texto: unknown, elemento: unknown) => unknown,
) {
  const lista = pasos.indexOf("[]");
  // Un campo simple es uno solo: lo identifica su ruta.
  if (lista < 0) return transformarEnRuta(valor, pasos, (texto) => transformar(texto, campo));
  const identidadDe = IDENTIDAD_EN_LA_LISTA[campo as RutaDeLista];
  return transformarEnRuta(valor, pasos.slice(0, lista), (elementos) =>
    Array.isArray(elementos)
      ? elementos.map((elemento, lugar) =>
          transformarEnRuta(elemento, pasos.slice(lista + 1), (texto) =>
            transformar(texto, identidadDe(elemento, lugar)),
          ),
        )
      : MARCA_DE_RESERVADO,
  );
}

/** `registro` con cada ruta reservada; `conservar` dice qué textos de esa ruta quedan como están. */
function reservar(
  de: RegistroAuditado,
  registro: object,
  conservar: (campo: string, texto: unknown, elemento: unknown) => boolean,
) {
  const resultado: Auditado = { ...registro };
  for (const campo of RESERVADOS_EN_LA_AUDITORIA[de]) {
    const { columna, pasos } = partesDelCampo(campo);
    if (resultado[columna] === undefined) continue;
    resultado[columna] = transformarTextos(campo, resultado[columna], pasos, (texto, elemento) =>
      conservar(campo, texto, elemento) ? texto : MARCA_DE_RESERVADO,
    );
  }
  return resultado;
}

/** Lo que se audita de un registro recién guardado: sus textos reservados están en su tabla, acá va la marca. */
export const auditado = (de: RegistroAuditado, registro: object): Auditado => reservar(de, registro, () => false);

/**
 * El `antes` y el `despues` de un cambio. `despues` es lo guardado y va reservado. De `antes` queda en claro solo el valor
 * que el cambio pisó, que ya no está en su tabla; el que sigue guardado en el mismo elemento, reservado. Ante la duda queda
 * en claro.
 */
export function cambioAuditado(de: RegistroAuditado, antes: object, despues: object) {
  const siguen = new Set<string>();
  const clave = (campo: string, texto: unknown, elemento: unknown) => JSON.stringify([campo, elemento, texto]);
  // Recorre `despues` igual que `antes`: lo que junta son los textos guardados, cada uno con su elemento.
  const guardado = reservar(de, despues, (campo, texto, elemento) => {
    if (elemento !== undefined && elemento !== null) siguen.add(clave(campo, texto, elemento));
    return false;
  });
  return {
    antes: reservar(de, antes, (campo, texto, elemento) => !siguen.has(clave(campo, texto, elemento))),
    despues: guardado,
  };
}
