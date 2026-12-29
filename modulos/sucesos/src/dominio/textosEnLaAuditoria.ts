// Textos que la auditoría no copia (T1-471; REQ-SUC-016 y REQ-SUC-017; Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6). La
// cadena no se puede corregir ni borrar y sale entera en la exportación completa, así que un nombre copiado ahí queda
// para siempre. De cada registro auditado, los textos que las exportaciones reservan (`TEXTOS_LIBRES`), sus huellas
// (`HUELLAS_DE_TEXTOS_RESERVADOS`) y las columnas que la migración comenta como `reservado` van como «[reservado]»: el
// registro dice que había un dato y cuál es la fila, y el valor está en su tabla.
//
// El valor anterior de un texto que se pisa ya no está en su tabla: va a `sucesos.textos_de_la_auditoria` (T1-473), que
// tampoco se borra ni se cambia, y el registro lleva en `textosGuardados` el id de esa fila y qué dato era. Lo mismo la
// autoridad y el motivo de un acceso. Los escribe `aplicacion/textosDeLaAuditoria.ts`, que es lo que usa cada caso de uso.
//
// El tren, la locomotora, el origen, el destino, el clima y los vagones de un suceso tampoco se copian (T1-567). Su valor
// anterior y el nuevo ya están en `cambios_del_suceso` (T1-496): el registro lleva en `cambiosGuardados` el id de esa fila.
//
// Los documentos del expediente no pasan por acá: `documentoAuditado` lleva solo ids y claves. El fundamento del descarte
// del hecho relevante, tampoco: `auditarDescarte` lo guarda en `textos_de_la_auditoria` y audita su id (REQ-SUC-006, T1-532).
import { MARCA_DE_RESERVADO, partesDelCampo, transformarEnRuta } from "./exportacion.ts";

/**
 * Lo que se reserva de cada registro auditado, con las rutas de `TEXTOS_LIBRES` pero sobre el objeto que se audita. Un
 * test compara esta lista con `COLUMNAS_RESERVADAS`: una columna reservada nueva que nadie clasificó acá lo hace fallar.
 */
export const RESERVADOS_EN_LA_AUDITORIA = {
  // Los seis primeros se escriben a mano y las exportaciones sacan el vigente completo (`COLUMNAS_PUBLICAS`), pero de la tabla
  // se corrigen y de la auditoría, no (T1-567; REQ-PLA-003). Son los `CON_VALORES_RESERVADOS` de `cambiosDelSuceso.ts`.
  suceso: [
    "tren",
    "locomotora",
    "origen",
    "destino",
    "clima",
    "magnitud.vagones",
    "otrosDatos",
    "magnitud.detalle",
    "noAplica[].fundamento",
  ],
  // El tren del convenio de pasajeros se escribe a mano, como el del suceso, y no se edita: su valor está en el vínculo.
  vinculoConConvenio: ["tren"],
  // El conductor o el jefe de tren (T1-485): su tabla entera es reservada en la migración 0002.
  personaDelAviso: ["nombre", "legajo"],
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
  // El plan de respuesta (T1-456). Acá van sus textos escritos a mano, también los que las exportaciones sacan completos
  // (`COLUMNAS_PUBLICAS`): si uno termina nombrando a alguien, de la tabla se corrige y de la auditoría, no.
  capacitacion: ["contenido", "instructor", "constancia", "asistentes[]"],
  versionDelPre: ["motivo", "responsable", "constanciaCnrt", "coordinaciones[].constancia"],
  coordinacionDelPre: ["constancia"],
  cambioSignificativoDelPre: ["descripcion"],
  contactoDeEmergencia: ["nombre", "telefono", "canalAlternativo"],
  recursoDeAuxilio: ["descripcion", "base"],
  simulacro: [
    "escenario",
    "resultados",
    "participantes[].nombre",
    "acciones[].descripcion",
    "acciones[].responsable",
    "acciones[].evidencia.referencia",
  ],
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
  // Una causa es un texto sin id: vale su lugar. Si se quita una, las que se corren también se guardan como valor anterior:
  // no se sabe cuál es cuál, y perder la única copia no se puede deshacer.
  "causas[]": (_, lugar) => lugar,
  // Los participantes y las acciones de un simulacro tampoco tienen id: por su lugar, como las causas.
  "participantes[].nombre": (_, lugar) => lugar,
  "acciones[].descripcion": (_, lugar) => lugar,
  "acciones[].responsable": (_, lugar) => lugar,
  "acciones[].evidencia.referencia": (_, lugar) => lugar,
  "coordinaciones[].constancia": delElemento("id"),
  // El legajo identifica al asistente, y va una sola vez (`erroresDeCapacitacion`): si está en la lista nueva, sigue guardado.
  "asistentes[]": (legajo) => legajo,
};

/**
 * `valor` con cada texto de la ruta cambiado por `transformar`, que recibe también qué elemento de la lista lo lleva y la
 * ruta exacta del texto, con el lugar en la lista (`noAplica[0].fundamento`).
 */
function transformarTextos(
  campo: string,
  valor: unknown,
  pasos: readonly string[],
  transformar: (texto: unknown, elemento: unknown, ruta: string) => unknown,
) {
  const lista = pasos.indexOf("[]");
  // Un campo simple es uno solo: lo identifica su ruta.
  if (lista < 0) {
    // Una lista vacía (un suceso sin vagones) queda vacía, como el nulo: no hay nada que reservar ni que guardar.
    return transformarEnRuta(valor, pasos, (texto) =>
      Array.isArray(texto) && texto.length === 0 ? texto : transformar(texto, campo, campo),
    );
  }
  const identidadDe = IDENTIDAD_EN_LA_LISTA[campo as RutaDeLista];
  return transformarEnRuta(valor, pasos.slice(0, lista), (elementos) =>
    Array.isArray(elementos)
      ? elementos.map((elemento, lugar) =>
          transformarEnRuta(elemento, pasos.slice(lista + 1), (texto) =>
            transformar(texto, identidadDe(elemento, lugar), campo.replace("[]", `[${lugar}]`)),
          ),
        )
      : MARCA_DE_RESERVADO,
  );
}

/** `registro` con cada texto de sus rutas reservadas como «[reservado]»; `alReservar` recibe cada uno. */
function reservar(
  de: RegistroAuditado,
  registro: object,
  alReservar: (campo: string, texto: unknown, elemento: unknown, ruta: string) => void = () => {},
) {
  const resultado: Auditado = { ...registro };
  for (const campo of RESERVADOS_EN_LA_AUDITORIA[de]) {
    const { columna, pasos } = partesDelCampo(campo);
    if (resultado[columna] === undefined) continue;
    resultado[columna] = transformarTextos(campo, resultado[columna], pasos, (texto, elemento, ruta) => {
      alReservar(campo, texto, elemento, ruta);
      return MARCA_DE_RESERVADO;
    });
  }
  return resultado;
}

/** Lo que se audita de un registro recién guardado: sus textos reservados están en su tabla, acá va la marca. */
export const auditado = (de: RegistroAuditado, registro: object): Auditado => reservar(de, registro);

/** Un texto que la auditoría no copia y no está en otra tabla: dónde estaba en el registro auditado y qué decía. */
export type TextoSuelto = { campo: string; texto: string };

/**
 * El `antes` y el `despues` de un cambio, los dos sin ningún texto, y `pisados`: los valores que ya no están en su tabla,
 * cada uno con su ruta en `antes`. El que sigue guardado en el mismo elemento no va; ante la duda, sí.
 */
export function cambioAuditado(de: RegistroAuditado, antes: object, despues: object) {
  const siguen = new Set<string>();
  const clave = (campo: string, texto: unknown, elemento: unknown) => JSON.stringify([campo, elemento, texto]);
  // Recorre `despues` igual que `antes`: lo que junta son los textos guardados, cada uno con su elemento.
  const guardado = reservar(de, despues, (campo, texto, elemento) => {
    if (elemento !== undefined && elemento !== null) siguen.add(clave(campo, texto, elemento));
  });
  const pisados: TextoSuelto[] = [];
  const anterior = reservar(de, antes, (campo, texto, elemento, ruta) => {
    if (siguen.has(clave(campo, texto, elemento))) return;
    pisados.push({ campo: ruta, texto: typeof texto === "string" ? texto : JSON.stringify(texto) });
  });
  return { antes: anterior, despues: guardado, pisados };
}
