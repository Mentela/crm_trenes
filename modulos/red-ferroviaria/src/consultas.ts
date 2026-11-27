// Implementación del puerto `ConsultasDeRed` (ADR 0009 §2). La interfaz está en `contratos.ts`, que nunca reexporta
// este archivo: las apps la arman con `crearConsultasDeRed()` en su punto de composición y la inyectan al registrar a
// cada consumidor. Solo lee, con el ejecutor del consumidor (su `Kysely` o su transacción) y la fecha explícita, y
// devuelve objetos planos congelados, sin tipos de Kysely ni filas de la base. La red no tiene datos reservados.
import { jurisdiccionesALaFecha } from "./aplicacion/jurisdicciones.ts";
import { tramosALaFecha } from "./aplicacion/redALaFecha.ts";
import type {
  Conexion,
  ConsultaDeUbicacion,
  ConsultasDeRed,
  JurisdiccionDeLaUbicacion,
  SoloLectura,
  UbicacionEnLaRed,
} from "./contratos.ts";
import { jurisdiccionEn } from "./dominio/jurisdiccion.ts";
import { normalizarKm } from "./dominio/km.ts";
import { situacionEnLaConcesion } from "./dominio/tramos.ts";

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

async function tramo(conexion: Conexion, consulta: ConsultaDeUbicacion): Promise<UbicacionEnLaRed> {
  const { ramal, km, fecha } = ubicacion(consulta);
  // `tramosALaFecha` rechaza una fecha inválida (`ubicacion-invalida`, 400).
  const situacion = situacionEnLaConcesion(await tramosALaFecha(conexion, { fecha, ramal }), { ramal, km, fecha });
  if (!situacion.dentro) return congelar({ ramal, km, fecha, dentro: false, situacion: situacion.situacion });
  const { cambio: _cambio, ...tramoDeLaUbicacion } = situacion.tramo;
  return congelar({ ramal, km, fecha, dentro: true, tramo: tramoDeLaUbicacion });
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

/** La implementación del puerto de consulta de la red contra el esquema `red_ferroviaria`. */
export function crearConsultasDeRed(): ConsultasDeRed {
  return Object.freeze({ tramo, jurisdiccion });
}
