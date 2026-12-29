// La lectura de los PDF que hace una verificación: la del inventario inicial (T1-356; REQ-BIE-006; contrato 5.4.2) y la
// de la constatación de un reclamo (T1-372; REQ-BIE-007; contrato 9.6.7). De cada PDF mira la versión registrada
// (`contenidoContraElAlmacen`) y el historial de su clave (`contraElHistorial`; contrato 34.3, ADR 0017). Es una sola, así
// las dos detectan lo mismo; cambia solo qué documentos leen y qué dice el log.
//
// Un PDF que no se puede leer no corta la lectura de los demás: queda sin verificar y nunca íntegro. Una falla de todo el
// almacén (la conexión, un 5xx, una credencial rechazada) sí la corta (`plan/decisiones.md`, 2026-12-22).
import type { Almacen, AlmacenS3 } from "@crm/archivos";
import { auditar } from "@crm/auditoria";
import { enTransaccion } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio } from "@crm/nucleo";
import type { TablasDeBienes } from "../db/esquema.ts";
import { actorDe, type DependenciasDeBienes } from "./bienes.ts";
import { detalleDelError } from "./errorDelAlmacen.ts";
import { type ArchivoGuardadoDelActa, almacenDeLasActas, contenidoContraElAlmacen } from "./evidencias.ts";
import {
  type AlertasDeLaVerificacion,
  contraElHistorial,
  type DocumentoConPdf,
  historialesParaAuditar,
  type LogDeLaVerificacion,
  type ManipulacionDeUnPdf,
  type PdfAlterado,
  type PdfSinVerificar,
  type PdfVerificado,
  type RegistroVerificado,
  recortarTexto,
} from "./historialDeLosPdfDelActa.ts";
import { registroQueEntra } from "./registroDeLaVerificacion.ts";

/** Un PDF que nombra lo que se verifica: de qué documento es y su archivo registrado. */
export type PdfPorVerificar<C extends DocumentoConPdf = DocumentoConPdf> = {
  comprobado: C;
  documentoId: string;
  archivo: ArchivoGuardadoDelActa;
};

/** Lo que dio leer un PDF del almacén. */
export type LecturaDeUnPdf = {
  /** Qué no coincidió o no se pudo verificar, en palabras y sin la clave ni la versión; `null` si está sano. */
  problema: string | null;
  /** Lo mismo, por su código, para la auditoría; vacío si está sano. */
  motivos: PdfVerificado["motivos"];
  /** El único problema es que no se pudo verificar: no se vio una alteración. */
  soloSinVerificar: boolean;
};

/** Las lecturas que terminaron y lo que se fue viendo, que queda aunque después falle otra. */
export type ArchivosLeidos = {
  /** Por documento: dos con la misma clave y versión son dos comprobaciones, cada una contra la huella de su fila. */
  porDocumento: Map<string, LecturaDeUnPdf>;
  /** Los PDF cuyo contenido no es el registrado. */
  alterados: PdfAlterado[];
  /** Los PDF cuyo historial no es el de una sola subida. */
  manipulaciones: ManipulacionDeUnPdf[];
  /** Los PDF que el almacén no dejó ver, enteros o su historial. */
  sinVerificar: PdfSinVerificar[];
};

export const sinLeerNada = (): ArchivosLeidos => ({
  porDocumento: new Map(),
  alterados: [],
  manipulaciones: [],
  sinVerificar: [],
});

/** Con la huella y no solo la clave y la versión: lo que se compara es la de la fila. */
export const llaveDe = ({ documentoId, archivo: { clave, version, huella } }: PdfPorVerificar) =>
  JSON.stringify([documentoId, clave, version, huella]);

/** Cómo se nombra un PDF en el log y en la auditoría, con cada texto recortado: vienen de la fila (`recortarTexto`). */
export const nombrePara = ({ comprobado, documentoId, archivo: { clave, version } }: PdfPorVerificar) => ({
  comprobado,
  documentoId: recortarTexto(documentoId),
  clave: recortarTexto(clave),
  version: recortarTexto(version),
});

type AlmacenConHistorial = Almacen & Pick<AlmacenS3, "versionesDe">;

/** El almacén de las actas, con `versionesDe` (`crearAlmacen` de `@crm/archivos` lo trae): sin él, 503. */
function almacenConHistorial(deps: DependenciasDeBienes): AlmacenConHistorial {
  const almacen = almacenDeLasActas(deps);
  if (typeof (almacen as Partial<AlmacenConHistorial>).versionesDe === "function") {
    return almacen as AlmacenConHistorial;
  }
  throw new ErrorDeDominio({
    codigo: "almacen-sin-historial",
    titulo: "El almacén de las actas no puede listar las versiones de un archivo",
    estado: 503,
    detalle: "Sin el historial de cada PDF no se puede saber si se borró y se volvió a subir: no se verifica a medias",
  });
}

export type LecturaEnCurso = { deps: DependenciasDeBienes; leidos: ArchivosLeidos; alertas: AlertasDeLaVerificacion };

/**
 * Lee del almacén los PDF que `leidos` no tiene. Cada alteración se alerta y queda en `leidos` apenas se ve, y la del
 * contenido antes de pedir el historial: si después falla otra lectura, del mismo PDF o de otro, quien llama las tiene para
 * auditarlas. Un PDF que el almacén «no encuentra» espera al historial: `leer` da el mismo 404 si falta el bucket, y eso
 * es una falla del almacén, no una alteración; si el historial ya muestra la manipulación, no se alerta dos veces.
 * Sin PDF no hace falta el almacén; con alguno, sin almacén, 503.
 */
async function leerPdfs({ deps, leidos, alertas }: LecturaEnCurso, pdfs: readonly PdfPorVerificar[]): Promise<void> {
  const porLeer = pdfs.filter((pdf) => !leidos.porDocumento.has(llaveDe(pdf)));
  if (porLeer.length === 0) return;
  const almacen = almacenConHistorial(deps);
  for (const pdf of porLeer) {
    const nombre = nombrePara(pdf);
    const contenido = await contenidoContraElAlmacen(almacen, pdf.archivo).catch((error: unknown) => {
      // Sale en la respuesta sin la clave: queda en el log.
      if (error instanceof ErrorDeDominio) alertas.lecturaFallida(nombre, error.codigo);
      throw error;
    });
    const anotarAlterado = (motivo: PdfAlterado["motivo"]) => {
      const alterado: PdfAlterado = { ...nombre, motivo };
      leidos.alterados.push(alterado);
      alertas.contenidoAlterado(alterado);
    };
    const anotarSinVerificar = (motivo: PdfSinVerificar["motivo"]) => {
      const pendiente: PdfSinVerificar = { ...nombre, motivo };
      leidos.sinVerificar.push(pendiente);
      alertas.sinVerificar(pendiente);
    };
    if (contenido?.motivo === "sin-permiso-de-lectura") anotarSinVerificar(contenido.motivo);
    else if (contenido && contenido.motivo !== "no-encontrado") anotarAlterado(contenido.motivo);

    const historial = await contraElHistorial(almacen, pdf.archivo);
    const manipulado = historial !== null && "historial" in historial;
    if (manipulado) {
      const registrada = { ...historial.registrada, version: nombre.version };
      const { version: _, ...documento } = nombre;
      const manipulacion: ManipulacionDeUnPdf = { ...historial, ...documento, registrada };
      leidos.manipulaciones.push(manipulacion);
      alertas.manipulacion(manipulacion);
    } else if (historial) anotarSinVerificar(historial.motivo);
    if (contenido?.motivo === "no-encontrado" && !manipulado) anotarAlterado(contenido.motivo);

    const problemas = [contenido, historial].filter((p) => p !== null);
    const contenidoAlterado = contenido !== null && contenido.motivo !== "sin-permiso-de-lectura";
    leidos.porDocumento.set(llaveDe(pdf), {
      problema: problemas.length > 0 ? problemas.map((p) => p.problema).join("; ") : null,
      motivos: problemas.map((p) => p.motivo),
      soloSinVerificar: problemas.length > 0 && !contenidoAlterado && !manipulado,
    });
  }
}

const SIN_LEER: LecturaDeUnPdf = {
  problema: "no se pudo verificar, no se leyó del almacén",
  motivos: ["no-leido"],
  soloSinVerificar: true,
};

/** Un PDF que no se llegó a leer: queda sin verificar, con su alerta, para la respuesta y para la auditoría. */
function anotarSinLeer({ leidos, alertas }: LecturaEnCurso, pdf: PdfPorVerificar): void {
  const pendiente: PdfSinVerificar = { ...nombrePara(pdf), motivo: "no-leido" };
  leidos.sinVerificar.push(pendiente);
  alertas.sinVerificar(pendiente);
  leidos.porDocumento.set(llaveDe(pdf), SIN_LEER);
}

/** Cuántas veces se vuelve a leer porque apareció otro PDF: cada una pide que alguien haya cargado uno mientras tanto. */
const MAXIMO_DE_VUELTAS = 5;

/**
 * Lee `pdfs` y después corre `foto`, que abre su transacción y lee las filas: la del almacén va siempre sin transacción
 * abierta, que retendría una conexión mientras responde. Si en la foto hay un PDF que no se leyó, porque se cargó entre
 * una cosa y la otra (`estanLeidos` da `false`), `foto` devuelve `null`: se lee afuera y se saca otra.
 */
export async function conLosPdfLeidos<R>(
  lectura: LecturaEnCurso,
  pdfs: readonly PdfPorVerificar[],
  foto: (estanLeidos: (deLaFoto: readonly PdfPorVerificar[]) => boolean) => Promise<R | null>,
): Promise<R> {
  let porLeer = pdfs;
  for (let vuelta = 1; ; vuelta += 1) {
    await leerPdfs(lectura, porLeer);
    const resultado = await foto((deLaFoto) => {
      porLeer = deLaFoto.filter((pdf) => !lectura.leidos.porDocumento.has(llaveDe(pdf)));
      if (vuelta < MAXIMO_DE_VUELTAS) return porLeer.length === 0;
      // En la última se sigue igual, y lo que no se leyó queda sin verificar.
      for (const pdf of porLeer) anotarSinLeer(lectura, pdf);
      return true;
    });
    if (resultado !== null) return resultado;
  }
}

const NOMBRES: Readonly<Record<DocumentoConPdf, string>> = {
  "pdf-del-acta": "PDF del acta",
  "acta-de-constatacion": "Acta de constatación",
  "constancia-de-envio": "Constancia de la comunicación",
};

/** Lo que dio leer un PDF; uno sin lectura nunca pasa por sano. */
export const lecturaDe = (leidos: ArchivosLeidos, pdf: PdfPorVerificar): LecturaDeUnPdf =>
  leidos.porDocumento.get(llaveDe(pdf)) ?? SIN_LEER;

/** La comprobación de un PDF contra el almacén, nombrado por su documento y no por su clave (T1-356). */
export function contraLoLeido<C extends DocumentoConPdf>(leidos: ArchivosLeidos, pdf: PdfPorVerificar<C>) {
  const nombre = `${NOMBRES[pdf.comprobado]} ${recortarTexto(pdf.documentoId)}`;
  const { problema, soloSinVerificar } = lecturaDe(leidos, pdf);
  return {
    comprobado: pdf.comprobado,
    contra: "almacen" as const,
    coincide: problema === null,
    ...(soloSinVerificar ? { sinVerificar: true as const } : {}),
    detalle: `${nombre}: ${problema ?? "el almacén lo tiene con su SHA-256 y una sola versión, la registrada"}`,
  };
}

/** Lo que la verificación audita de los PDF, además de su resultado: solo si vio algo. */
export const loVistoEnElAlmacen = ({ manipulaciones, sinVerificar }: ArchivosLeidos) => ({
  ...(manipulaciones.length > 0 ? { historiales: historialesParaAuditar(manipulaciones) } : {}),
  ...(sinVerificar.length > 0 ? { sinVerificar } : {}),
});

/**
 * Una verificación que falló después de ver una alteración, del historial o del contenido de un PDF, o un PDF que el
 * almacén no deja ver, lo deja en la auditoría, sin afirmar un resultado (T1-356; contrato 5.4.2, 9.6.7 y 34.3): el log
 * solo no es evidencia. Los `alterados` van solo acá: una verificación que termina ya los dice en sus `archivos`. No
 * lanza: el error que sale es el de la verificación, y si esto falla queda en el log.
 */
export async function auditarLoVisto(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  { accion, recurso, registro }: { accion: string; recurso: string; registro: RegistroVerificado },
  leidos: ArchivosLeidos,
  log?: LogDeLaVerificacion,
): Promise<void> {
  try {
    const { alterados } = leidos;
    const detalle = alterados.length > 0 ? { alterados } : {};
    const visto = { ...loVistoEnElAlmacen(leidos), ...detalle };
    if (Object.keys(visto).length === 0) return;
    // Un inventario tiene un máximo de comunicaciones y siempre entra; un reclamo no lo tiene.
    const despues =
      "reclamoId" in registro
        ? registroQueEntra({ fijo: registro, detalle, pdfs: [] }, leidos)
        : { ...registro, ...visto };
    await enTransaccion(deps.db, (trx) =>
      auditar<TablasDeBienes>(trx, { actor: actorDe(usuario), accion, recurso, despues }),
    );
  } catch (err) {
    // El error de la base puede copiar el registro, con la clave: el log del reclamo no la lleva (Ley 25.326, art. 9).
    const falla = "reclamoId" in registro ? { falla: detalleDelError(err) } : { err };
    log?.error({ ...falla, ...registro }, "No se pudo auditar lo visto en el almacén por una verificación que falló");
  }
}
