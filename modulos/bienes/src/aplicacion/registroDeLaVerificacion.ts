// El registro de auditoría de una verificación, acotado (T1-372; REQ-BIE-006 y REQ-BIE-007; contrato 5.4.2, 9.6.7 y 34.3):
// `auditar` rechaza uno de más de 128 KiB (`LIMITES_DE_AUDITORIA`), y entonces quien consulta no recibe el resultado justo
// cuando hay algo que ver. Un reclamo no tiene un máximo de comunicaciones, y los 31 PDF de un inventario, con todas sus
// filas reescritas, tampoco entran con un tope fijo de entradas: se
// reparte lo que deja libre el resto del registro. Nunca se recorta qué documentos no coinciden ni por qué, y lo que se
// recorta queda dicho en `recortado`.
import { LIMITES_DE_AUDITORIA } from "@crm/auditoria";
import {
  entradasParaAuditar,
  historialesParaAuditar,
  type ManipulacionDeUnPdf,
  type PdfAlterado,
  type PdfSinVerificar,
  type PdfVerificado,
  recortarTexto,
  TOPE_DE_UN_TEXTO_AUDITADO,
  topePorPdf,
} from "./historialDeLosPdfDelActa.ts";
import type { ArchivosLeidos } from "./lecturaDeLosPdf.ts";

/** Un PDF como lo nombra la auditoría (`nombrePara`). */
type NombreDeUnPdf = Omit<PdfSinVerificar, "motivo">;

/** Lo que se audita, con lo que el registro resumido junta por PDF. */
export type RegistroPorAcotar = {
  /** Lo que va siempre, entero. */
  fijo: Record<string, unknown>;
  /** Lo que el registro entero agrega y el resumido junta en `archivos`. */
  detalle: Record<string, unknown>;
  /** Los PDF que se verificaron, si terminó; se suman los que se vieron y ya no están. */
  pdfs: readonly PdfVerificado[];
  /** Por el id del documento, entero, qué no coincidió con su registro encadenado: en el resumido va en su PDF. */
  contraElRegistro?: ReadonlyMap<string, string>;
  /** Las comprobaciones que no son de un PDF y no coincidieron, y cuántas había en total. */
  comprobaciones?: { sinPdf: readonly unknown[]; habia: number };
};

const entra = (registro: object) => Buffer.byteLength(JSON.stringify(registro)) <= LIMITES_DE_AUDITORIA.bytes;

const entradasDe = (manipulaciones: readonly ManipulacionDeUnPdf[], tope: number) => ({
  habia: manipulaciones.reduce((suma, m) => suma + (m.historial?.length ?? 0), 0),
  guardadas: manipulaciones.reduce((suma, m) => suma + Math.min(m.historial?.length ?? 0, tope), 0),
});

/** Las entradas del historial que se guardan, solo si no son todas. */
const recorteDeEntradas = (manipulaciones: readonly ManipulacionDeUnPdf[], tope: number) => {
  const entradasDelHistorial = entradasDe(manipulaciones, tope);
  return entradasDelHistorial.guardadas < entradasDelHistorial.habia ? { entradasDelHistorial } : {};
};

const llave = ({ comprobado, documentoId, clave, version }: NombreDeUnPdf) =>
  JSON.stringify([comprobado, documentoId, clave, version]);

/**
 * El contenido alterado que los motivos de `pdfs` no dicen: todo, si la verificación no terminó; si terminó, el de una
 * fila que mientras tanto se volvió a reescribir y ya no nombra ese PDF, o no con esa huella.
 */
function alteradosSinDecir(pdfs: readonly PdfVerificado[], { alterados }: ArchivosLeidos): PdfAlterado[] {
  const dichos = new Set(pdfs.flatMap((pdf) => pdf.motivos.map((motivo) => `${motivo} ${llave(pdf)}`)));
  return alterados.filter((alterado) => !dichos.has(`${alterado.motivo} ${llave(alterado)}`));
}

/** El registro entero, con a lo sumo `tope` entradas del historial de cada PDF. */
function entero({ fijo, detalle, pdfs }: RegistroPorAcotar, leidos: ArchivosLeidos, tope: number): object {
  const { manipulaciones, sinVerificar } = leidos;
  const alterados = alteradosSinDecir(pdfs, leidos);
  const recortado = recorteDeEntradas(manipulaciones, tope);
  return {
    ...fijo,
    ...detalle,
    ...(manipulaciones.length > 0 ? { historiales: historialesParaAuditar(manipulaciones, tope) } : {}),
    ...(alterados.length > 0 ? { alterados } : {}),
    ...(sinVerificar.length > 0 ? { sinVerificar } : {}),
    ...(Object.keys(recortado).length > 0 ? { recortado } : {}),
  };
}

type PdfResumido = PdfVerificado & {
  contraElRegistro?: string;
  manipulacion?: ManipulacionDeUnPdf;
};

/** Todo lo visto de cada PDF, una vez: sus motivos, por su código, y su historial. */
function porPdf({ pdfs, contraElRegistro }: RegistroPorAcotar, leidos: ArchivosLeidos): PdfResumido[] {
  const vistos = new Map<string, PdfResumido>();
  // Los PDF se nombran con el id recortado: se busca igual.
  const problemas = new Map([...(contraElRegistro ?? [])].map(([id, problema]) => [recortarTexto(id), problema]));
  const de = ({ comprobado, documentoId, clave, version }: NombreDeUnPdf): PdfResumido => {
    const nombre = { comprobado, documentoId, clave, version };
    const visto = vistos.get(llave(nombre)) ?? { ...nombre, motivos: [] };
    vistos.set(llave(nombre), visto);
    return visto;
  };
  const anotar = (visto: PdfResumido, ...motivos: PdfVerificado["motivos"]) => {
    visto.motivos = [...new Set([...visto.motivos, ...motivos])];
  };
  for (const pdf of pdfs) {
    const visto = de(pdf);
    anotar(visto, ...pdf.motivos);
    const problema = problemas.get(pdf.documentoId);
    if (problema !== undefined) visto.contraElRegistro = problema;
  }
  for (const alterado of leidos.alterados) anotar(de(alterado), alterado.motivo);
  for (const pendiente of leidos.sinVerificar) anotar(de(pendiente), pendiente.motivo);
  for (const manipulacion of leidos.manipulaciones) {
    const visto = de({ ...manipulacion, version: manipulacion.registrada.version });
    anotar(visto, manipulacion.motivo);
    visto.manipulacion = manipulacion;
  }
  return [...vistos.values()];
}

/** El registro resumido: una entrada por PDF, sin repetir en cada parte de qué documento es. */
function resumido(
  { fijo, comprobaciones }: RegistroPorAcotar,
  { manipulaciones }: ArchivosLeidos,
  pdfs: readonly PdfResumido[],
  { entradas, texto }: { entradas: number; texto: number },
): object {
  const archivos = pdfs.map(({ manipulacion, clave, version, ...pdf }) => ({
    ...pdf,
    clave: recortarTexto(clave, texto),
    version: recortarTexto(version, texto),
    ...(manipulacion
      ? {
          historial: {
            registradaModificada: manipulacion.registrada.modificado,
            versionVigente: manipulacion.versionVigente,
            otrasEntradas: manipulacion.historial?.length ?? null,
            entradas: entradasParaAuditar(manipulacion.historial ?? [], entradas),
          },
        }
      : {}),
  }));
  return {
    ...fijo,
    ...(comprobaciones ? { comprobaciones: comprobaciones.sinPdf } : {}),
    archivos,
    recortado: {
      ...recorteDeEntradas(manipulaciones, entradas),
      ...(comprobaciones
        ? { comprobaciones: { habia: comprobaciones.habia, guardadas: comprobaciones.sinPdf.length } }
        : {}),
      resumen: "Por PDF en `archivos`: motivos vacío y sin contraElRegistro, coincide con el almacén y con su registro",
    },
  };
}

/** El mayor tope de `minimo` a `maximo` con el que `armar` da un registro que entra; `null` si no entra con ninguno. */
function elMayorQueEntra(minimo: number, maximo: number, armar: (tope: number) => object): object | null {
  let mejor: object | null = null;
  let [desde, hasta] = [minimo, maximo];
  while (desde <= hasta) {
    const tope = Math.floor((desde + hasta) / 2);
    const registro = armar(tope);
    if (entra(registro)) {
      mejor = registro;
      desde = tope + 1;
    } else hasta = tope - 1;
  }
  return mejor;
}

/**
 * Hasta dónde se recorta cada clave y cada versión en el resumido, solo si no entra; las del módulo miden unos 130 bytes.
 * Es una función porque los módulos del acta se importan en ronda: al cargar este, la constante puede no estar todavía.
 */
const topesDeTexto = () => [TOPE_DE_UN_TEXTO_AUDITADO, 150, 60];

/**
 * El registro de una verificación que vio algo, para que entre en la auditoría. De más a menos, el primero que entra:
 * 1. el entero, con el tope de siempre (`TOPE_DE_ENTRADAS_AUDITADAS`);
 * 2. el entero, con menos entradas del historial de cada PDF, y al menos una: su primera marca de borrado;
 * 3. el resumido, que ocupa menos que el de los mismos PDF sanos.
 * Si no entra ninguno, el resumido más corto: lo rechaza `auditar`. Pasa solo con más comunicaciones que las que entran
 * sin una manipulación.
 */
export function registroQueEntra(por: RegistroPorAcotar, leidos: ArchivosLeidos): object {
  const deSiempre = topePorPdf(leidos.manipulaciones.length);
  const completo = entero(por, leidos, deSiempre);
  if (entra(completo)) return completo;
  const conMenos = elMayorQueEntra(1, deSiempre - 1, (tope) => entero(por, leidos, tope));
  if (conMenos) return conMenos;
  const pdfs = porPdf(por, leidos);
  const masLargo = Math.max(0, ...leidos.manipulaciones.map((m) => m.historial?.length ?? 0));
  for (const texto of topesDeTexto()) {
    const entradas = elMayorQueEntra(0, masLargo, (tope) => resumido(por, leidos, pdfs, { entradas: tope, texto }));
    if (entradas) return entradas;
  }
  return resumido(por, leidos, pdfs, { entradas: 0, texto: Math.min(...topesDeTexto()) });
}

/** Si se vio algo en el almacén, aunque el PDF ya no sea el que nombra la fila. */
export const vioAlgo = ({ alterados, manipulaciones, sinVerificar }: ArchivosLeidos): boolean =>
  alterados.length + manipulaciones.length + sinVerificar.length > 0;

/**
 * El registro de una verificación que terminó. Si todo coincide y no se vio nada, va entero, sin acotar. Lo que se vio se
 * registra también si el resultado es íntegro: es el de la última foto de la base, y una fila que nombraba un PDF
 * manipulado pudo volver a su valor mientras se leían los demás.
 */
export const registroDeLaTerminada = (
  por: RegistroPorAcotar & { fijo: { integro: boolean } },
  leidos: ArchivosLeidos,
) => (por.fijo.integro && !vioAlgo(leidos) ? { ...por.fijo, ...por.detalle } : registroQueEntra(por, leidos));
