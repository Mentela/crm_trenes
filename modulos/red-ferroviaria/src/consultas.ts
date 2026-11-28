// Implementación del puerto `ConsultasDeRed` (ADR 0009 §2). La interfaz está en `contratos.ts`, que nunca reexporta
// este archivo: las apps la arman con `crearConsultasDeRed()` en su punto de composición y la inyectan al registrar a
// cada consumidor. Solo lee, con el ejecutor del consumidor (su `Kysely` o su transacción) y la fecha explícita, y
// devuelve objetos planos congelados, sin tipos de Kysely ni filas de la base. La red no tiene datos reservados.
import { segmentosDeCapaALaFecha } from "./aplicacion/capas.ts";
import { jurisdiccionesALaFecha } from "./aplicacion/jurisdicciones.ts";
import { obrasDeArteCercanas } from "./aplicacion/obrasDeArte.ts";
import { pasosANivelCercanos } from "./aplicacion/pasosANivel.ts";
import { estacionesCercanas } from "./aplicacion/puntos.ts";
import { tramosALaFecha } from "./aplicacion/redALaFecha.ts";
import { ramalesAsignados, responsablesALaFecha, responsablesDelKm } from "./aplicacion/responsables.ts";
import { situacionesALaFecha } from "./aplicacion/situacion.ts";
import { limitesDeZonaALaFecha } from "./aplicacion/zonas.ts";
import type {
  AsignacionesDeRed,
  AtributoDelKm,
  Conexion,
  ConsultaDeCercania,
  ConsultaDeUbicacion,
  ConsultasDeRed,
  JurisdiccionDeLaUbicacion,
  SegmentoDeCapaDeLaRed,
  SoloLectura,
  UbicacionEnLaRed,
  ZonaDelKm,
} from "./contratos.ts";
import { atributosEn, SIN_DATO } from "./dominio/capas.ts";
import { jurisdiccionEn } from "./dominio/jurisdiccion.ts";
import { normalizarKm } from "./dominio/km.ts";
import { EMPRESA_CONCESIONARIA } from "./dominio/responsables.ts";
import { situacionEnLaConcesion } from "./dominio/tramos.ts";
import { zonaEn } from "./dominio/zonas.ts";

/** Congela el objeto y todo lo que tiene adentro: el consumidor no puede modificar lo que devuelve el puerto. */
function congelar<T>(valor: T): SoloLectura<T> {
  if (typeof valor === "object" && valor !== null) {
    for (const hijo of Object.values(valor)) congelar(hijo);
    Object.freeze(valor);
  }
  return valor as SoloLectura<T>;
}

/** La ubicación validada: el km normalizado a la milésima (`km-invalido`, 422) y la fecha AAAA-MM-DD. */
const ubicacion = (consulta: ConsultaDeUbicacion) => ({
  ramal: String(consulta?.ramal ?? ""),
  km: normalizarKm(consulta?.km),
  fecha: consulta?.fecha,
});

/** Opciones de las apps al armar el puerto. */
export type OpcionesDeConsultasDeRed = {
  /** La empresa del concesionario, responsable por defecto de cada km (`EMPRESA_CONCESIONARIA` si no se dice). */
  empresaConcesionaria?: string;
};

async function tramo(
  conexion: Conexion,
  consulta: ConsultaDeUbicacion,
  empresaConcesionaria: string,
): Promise<UbicacionEnLaRed> {
  const { ramal, km, fecha } = ubicacion(consulta);
  // `tramosALaFecha` rechaza una fecha inválida (`ubicacion-invalida`, 400).
  const enLaConcesion = situacionEnLaConcesion(await tramosALaFecha(conexion, { fecha, ramal }), { ramal, km, fecha });
  if (!enLaConcesion.dentro) return congelar({ ramal, km, fecha, dentro: false, situacion: enLaConcesion.situacion });
  const { cambio: _cambio, ...tramoDeLaUbicacion } = enLaConcesion.tramo;
  // REQ-RED-005 y REQ-RED-006: la situación del tramo y los responsables del km que regían en la fecha.
  const [situacion] = await situacionesALaFecha(conexion, { fecha, tramoIds: [tramoDeLaUbicacion.tramoId] });
  const asignaciones = await responsablesALaFecha(conexion, { fecha, ramal });
  // REQ-RED-008 y REQ-RED-009: la clase, la velocidad y la carga por eje que regían en ese km, o «sin dato».
  const atributos = atributosEn(
    await segmentosDeCapaALaFecha(conexion, { fecha, ramal, capa: ["clase", "velocidad", "carga-por-eje"] }),
    { ramal, km, fecha },
  );
  // REQ-RED-021: la zona de vía en que cae el km a la fecha, para el registro de inspecciones.
  const limite = zonaEn(await limitesDeZonaALaFecha(conexion, { fecha, ramal }), { ramal, km, fecha });
  const zona: ZonaDelKm | null = limite
    ? {
        zonaId: limite.zonaId,
        linea: limite.linea,
        codigo: limite.codigo,
        nombre: limite.nombre,
        limite: { ramal: limite.ramal, kmDesde: limite.kmDesde, kmHasta: limite.kmHasta },
        vigenteDesde: limite.vigenteDesde,
        vigenteHasta: limite.vigenteHasta,
      }
    : null;
  return congelar({
    ramal,
    km,
    fecha,
    dentro: true,
    tramo: tramoDeLaUbicacion,
    situacion: situacion ?? null,
    responsables: responsablesDelKm(asignaciones, tramoDeLaUbicacion, { km, fecha }, empresaConcesionaria),
    clase: valorDelKm(atributos.clase),
    velocidad: valorDelKm(atributos.velocidad),
    cargaPorEje: valorDelKm(atributos["carga-por-eje"]),
    zona,
  });
}

/** Una capa en el km para el puerto: los segmentos (uno por vía) con su valor, sin el cambio ni el origen, o «sin dato». */
function valorDelKm<V>(segmentos: SegmentoDeCapaDeLaRed[] | typeof SIN_DATO): AtributoDelKm<V> {
  if (segmentos === SIN_DATO) return SIN_DATO;
  return segmentos.map((s) => ({
    segmentoId: s.segmentoId,
    via: s.via,
    kmDesde: s.kmDesde,
    kmHasta: s.kmHasta,
    valor: s.valor as V,
    vigenteDesde: s.vigenteDesde,
    vigenteHasta: s.vigenteHasta,
  }));
}

async function jurisdiccion(
  conexion: Conexion,
  consulta: ConsultaDeUbicacion,
): Promise<JurisdiccionDeLaUbicacion | null> {
  const { ramal, km, fecha } = ubicacion(consulta);
  const segmento = jurisdiccionEn(await jurisdiccionesALaFecha(conexion, { fecha, ramal }), { ramal, km, fecha });
  if (!segmento) return null;
  return congelar({
    ramal,
    km,
    fecha,
    provincia: segmento.provincia,
    departamento: segmento.departamento,
    municipio: segmento.municipio,
    segmento: {
      jurisdiccionId: segmento.jurisdiccionId,
      kmDesde: segmento.kmDesde,
      kmHasta: segmento.kmHasta,
      fuente: segmento.fuente,
    },
  });
}

/**
 * La implementación del puerto de consulta de la red contra el esquema `red_ferroviaria`, con todos sus métodos
 * (también los opcionales de la interfaz, como `estacionesCercanas`, `pasosANivelCercanos` y `obrasDeArteCercanas`).
 */
export function crearConsultasDeRed(opciones: OpcionesDeConsultasDeRed = {}): Required<ConsultasDeRed> {
  const empresaConcesionaria = opciones.empresaConcesionaria ?? EMPRESA_CONCESIONARIA;
  return Object.freeze({
    tramo: (conexion: Conexion, consulta: ConsultaDeUbicacion) => tramo(conexion, consulta, empresaConcesionaria),
    jurisdiccion,
    // REQ-RED-012: las estaciones, apeaderos, puertos y patios del ramal a menos de la distancia pedida.
    estacionesCercanas: async (conexion: Conexion, consulta: ConsultaDeCercania) =>
      congelar(await estacionesCercanas(conexion, consulta)),
    // REQ-RED-013: los pasos a nivel del ramal a menos de la distancia pedida, con sus atributos de la fecha.
    pasosANivelCercanos: async (conexion: Conexion, consulta: ConsultaDeCercania) =>
      congelar(await pasosANivelCercanos(conexion, consulta)),
    // REQ-RED-017 y REQ-RED-018: las obras de arte del ramal a menos de la distancia pedida, con su calificación.
    obrasDeArteCercanas: async (conexion: Conexion, consulta: ConsultaDeCercania) =>
      congelar(await obrasDeArteCercanas(conexion, consulta)),
  });
}

/**
 * La consulta inversa de ADR 0009 §4 (`ramalesAsignados(conexion, { empresa, fecha })`), con la forma exacta de la
 * interfaz `AsignacionesDeRed` de `plataforma/identidad`: las apps la inyectan al registrar el plugin de identidad.
 * Devuelve una lista nueva de `{ linea, ramal }` en cada llamada (mutable, como la pide la interfaz de identidad).
 */
export function crearAsignacionesDeRed(opciones: OpcionesDeConsultasDeRed = {}): AsignacionesDeRed {
  const empresaConcesionaria = opciones.empresaConcesionaria ?? EMPRESA_CONCESIONARIA;
  return Object.freeze({
    ramalesAsignados: (conexion: Conexion, consulta: { empresa: string; fecha: string }) =>
      ramalesAsignados(conexion, consulta, empresaConcesionaria),
  });
}
