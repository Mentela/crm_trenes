// La ubicación de la ficha (REQ-RED-035; técnico 25.3.7.10 y 9.2.1 inc. 2): por ramal y km, o por una coordenada que se
// proyecta al eje georreferenciado que rige a la fecha (REQ-RED-024). El km sigue siendo la fuente de verdad: la
// coordenada solo sirve para encontrarlo. El eje y su calibración son de `plataforma/red` (ADR 0009 §1): esto solo lee,
// con el ejecutor del consumidor y la fecha explícita (ADR 0009 §2).
import { sql } from "@crm/db";
import { ErrorDeDominio } from "@crm/nucleo";
import {
  type Coordenada,
  coordenadaAKm,
  EPSG_POSGAR07_FAJA5,
  puntoDeCoordenada,
  ubicacionInvalida,
  vigenteEn,
} from "@crm/red";
import type { Conexion, ConsultaDeFicha, ProyeccionAlEje } from "../contratos.ts";
import { normalizarKm } from "../dominio/km.ts";
import { esFechaCivil, type FechaCivil } from "../dominio/vigencia.ts";
import { DISTANCIA_MAXIMA_KM, distanciaInvalida, fechaInvalida } from "./puntos.ts";

/** Ningún ramal tiene eje vigente a la fecha: una coordenada no se puede llevar a ramal y km (se ubica solo por km). */
export const redSinEje = (fecha: FechaCivil) =>
  new ErrorDeDominio({
    codigo: "red-sin-eje",
    titulo: "No hay eje georreferenciado para proyectar la coordenada",
    estado: 422,
    detalle: `Ningún ramal tiene eje vigente al ${fecha}: la ubicación va por ramal y km`,
  });

const esNumero = (valor: unknown): valor is number => typeof valor === "number" && Number.isFinite(valor);

/** Una coordenada con la forma de `@crm/red`; los rangos los valida la plataforma al armar el punto. */
function validarCoordenada(valor: unknown): Coordenada {
  const c = valor as Record<string, Record<string, unknown> | undefined> | null;
  if (typeof c === "object" && c !== null) {
    if (typeof c.wgs84 === "object" && c.wgs84 !== null && esNumero(c.wgs84.lon) && esNumero(c.wgs84.lat)) {
      return { wgs84: { lon: c.wgs84.lon, lat: c.wgs84.lat } };
    }
    if (typeof c.posgar07 === "object" && c.posgar07 !== null && esNumero(c.posgar07.x) && esNumero(c.posgar07.y)) {
      return { posgar07: { x: c.posgar07.x, y: c.posgar07.y } };
    }
  }
  throw ubicacionInvalida(
    "La coordenada va en WGS 84 ({ wgs84: { lon, lat } }) o en POSGAR 07 ({ posgar07: { x, y } })",
    [{ campo: "coordenada", mensaje: "Indicá la coordenada en WGS 84 o en POSGAR 07" }],
  );
}

/** El ramal cuyo eje vigente a la fecha pasa más cerca de la coordenada (a igual distancia, el primero por id). */
async function ramalMasCercano(conexion: Conexion, coordenada: Coordenada, fecha: FechaCivil): Promise<string> {
  const { rows } = await sql<{ ramal: string }>`
    select e.ramal
      from red.ejes e,
           (select public.st_transform(${puntoDeCoordenada(coordenada)}, ${sql.lit(EPSG_POSGAR07_FAJA5)}) as punto) as c
     where ${vigenteEn("e", fecha)}
     order by public.st_distance(e.eje_posgar, c.punto), e.ramal
     limit 1`.execute(conexion);
  const fila = rows[0];
  if (!fila) throw redSinEje(fecha);
  return fila.ramal;
}

export type UbicacionDeLaFicha = {
  ramal: string;
  km: number;
  fecha: FechaCivil;
  distanciaKm: number;
  proyeccion: ProyeccionAlEje | null;
};

/**
 * Valida la consulta de la ficha y la lleva a ramal y km: la fecha AAAA-MM-DD y la distancia (`ubicacion-invalida`,
 * 400), el km a la milésima (`km-invalido`, 422) y, si viene una coordenada, su proyección sobre el eje del ramal pedido
 * o del más cercano (`red-sin-eje` o `ramal-sin-eje`, 422, si no hay eje vigente a la fecha).
 */
export async function ubicacionDeLaFicha(conexion: Conexion, consulta: ConsultaDeFicha): Promise<UbicacionDeLaFicha> {
  const fecha = consulta?.fecha;
  if (!esFechaCivil(fecha)) throw fechaInvalida();
  const { distanciaKm } = consulta;
  if (!esNumero(distanciaKm) || distanciaKm < 0 || distanciaKm > DISTANCIA_MAXIMA_KM) throw distanciaInvalida();
  if (consulta.coordenada === undefined) {
    if (typeof consulta.ramal !== "string" || consulta.ramal.trim() === "") {
      throw ubicacionInvalida("Falta el ramal y el km, o la coordenada", [
        { campo: "ramal", mensaje: "Indicá el ramal y el km, o una coordenada" },
      ]);
    }
    return { ramal: consulta.ramal, km: normalizarKm(consulta.km), fecha, distanciaKm, proyeccion: null };
  }
  const coordenada = validarCoordenada(consulta.coordenada);
  const ramal =
    typeof consulta.ramal === "string" && consulta.ramal.trim() !== ""
      ? consulta.ramal
      : await ramalMasCercano(conexion, coordenada, fecha);
  const proyectado = await coordenadaAKm(conexion, { ramal, coordenada, fecha });
  return {
    ramal,
    km: normalizarKm(proyectado.km),
    fecha,
    distanciaKm,
    proyeccion: { coordenada, enEje: proyectado.enEje, desvioM: Math.round(proyectado.desvioM * 100) / 100 },
  };
}
