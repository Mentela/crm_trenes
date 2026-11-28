// Lógica de presentación del mapa de la red (REQ-RED-024 y REQ-RED-005; circular 5, C62; PBCG 2.1.1.85 a 2.1.1.87),
// pura y testeable: la capa de la concesión a una fecha pasada a trazos de un SVG, la tabla que la reemplaza para quien
// no ve el dibujo (cada tramo con su estado y sus km) y la descripción en palabras. Los tipos son los de la respuesta
// de `GET /red/capa` (`../aplicacion/eje.ts`): solo tipos, como en `modelo.ts`.
import type { TonoInsignia } from "@crm/ui";
import type { CapaDeLaConcesion, MotivoSinGeometria, TramoDeLaCapa } from "../aplicacion/eje.ts";
import { fechaCorta, kmMedio, nombreDeRamal, rangoDeKm } from "./modelo.ts";

export type { CapaDeLaConcesion, MotivoSinGeometria, TramoDeLaCapa };

/** REQ-RED-005: el estado operativo de un tramo, con el tono de las insignias (verde opera, rojo no). */
export const ESTADO_DEL_TRAMO: Record<"operativo" | "no-operativo", { texto: string; tono: TonoInsignia }> = {
  operativo: { texto: "Operativo", tono: "exito" },
  "no-operativo": { texto: "No operativo", tono: "alerta" },
};

export const claveDeEstado = (t: Pick<TramoDeLaCapa, "operativo">) => (t.operativo ? "operativo" : "no-operativo");

/** Técnico 25.2.14.2: por qué un tramo no tiene geometría, y qué hay que hacer. */
export const MOTIVO_SIN_GEOMETRIA: Record<MotivoSinGeometria, string> = {
  "sin-eje": "Sin eje georreferenciado",
  "sin-calibrar": "Eje sin calibrar",
  "km-fuera-del-eje": "Los km se salen del eje",
};

/** Un tramo de la capa como fila de la tabla: con geometría (y su longitud sobre el eje) o con el motivo de no tenerla. */
export type FilaDeLaCapa = TramoDeLaCapa & { longitudM: number | null; motivo: MotivoSinGeometria | null };

/** Todos los tramos de la capa, con y sin geometría, por línea, ramal y km: la alternativa en tabla del mapa. */
export function filasDeLaCapa(capa: CapaDeLaConcesion, ramal: string | null = null): FilaDeLaCapa[] {
  const filas: FilaDeLaCapa[] = [
    ...capa.features.map((f) => ({ ...f.properties, motivo: null })),
    ...capa.sinGeometria.map((t) => ({ ...t, longitudM: null })),
  ];
  return filas
    .filter((f) => ramal === null || f.ramal === ramal)
    .sort(
      (a, b) =>
        a.linea.localeCompare(b.linea) ||
        a.ramal.localeCompare(b.ramal) ||
        Math.min(a.kmDesde, a.kmHasta) - Math.min(b.kmDesde, b.kmHasta),
    );
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** El mapa en palabras, para el nombre del dibujo y el resumen de la página. */
export function descripcionDeLaCapa(filas: readonly FilaDeLaCapa[], fecha: string): string {
  if (filas.length === 0) return `Sin tramos concesionados al ${fechaCorta(fecha)}.`;
  const operativos = filas.filter((f) => f.operativo).length;
  const sinGeometria = filas.filter((f) => f.motivo !== null).length;
  const partes = [
    `${plural(filas.length, "tramo concesionado", "tramos concesionados")} al ${fechaCorta(fecha)}`,
    `${plural(operativos, "operativo", "operativos")} y ${plural(filas.length - operativos, "no operativo", "no operativos")}`,
  ];
  const conEje = filas.length - sinGeometria;
  const dibujo =
    sinGeometria === 0
      ? "todos dibujados sobre el eje"
      : `${plural(conEje, "dibujado", "dibujados")} sobre el eje y ${sinGeometria} sin geometría`;
  return `${partes.join(": ")}; ${dibujo}.`;
}

/** Un tramo dibujado: el camino del SVG y lo que dice. */
export type Trazo = { tramoId: string; d: string; operativo: boolean; etiqueta: string; km: number; ramal: string };

/** La capa proyectada al SVG: la caja de la vista y un trazo por tramo con geometría. */
export type Dibujo = { vista: string; trazos: Trazo[] };

const redondear = (n: number) => Math.round(n * 1e5) / 1e5;

/**
 * Proyección equirectangular centrada en la latitud media (la red está entre los 22° y los 35° S: la deformación es
 * chica y el dibujo es un esquema, no una cartografía). Y crece hacia el sur, como en la pantalla. La caja deja un
 * margen del 4 % y nunca es nula, aunque la capa sea un solo tramo recto.
 */
export function dibujoDeLaCapa(capa: CapaDeLaConcesion, ramal: string | null = null): Dibujo | null {
  const features = capa.features.filter((f) => ramal === null || f.properties.ramal === ramal);
  const puntos = features.flatMap((f) => f.geometry.coordinates);
  if (puntos.length === 0) return null;
  let [oeste, este, sur, norte] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [lon, lat] of puntos) {
    oeste = Math.min(oeste, lon);
    este = Math.max(este, lon);
    sur = Math.min(sur, lat);
    norte = Math.max(norte, lat);
  }
  const escalaX = Math.cos((((sur + norte) / 2) * Math.PI) / 180);
  const x = (lon: number) => redondear(lon * escalaX);
  const y = (lat: number) => redondear(-lat);
  const ancho = Math.max((este - oeste) * escalaX, 0.01);
  const alto = Math.max(norte - sur, 0.01);
  const margen = Math.max(ancho, alto) * 0.04;
  const centroX = ((oeste + este) / 2) * escalaX;
  const centroY = -(sur + norte) / 2;
  const vista = [
    redondear(centroX - ancho / 2 - margen),
    redondear(centroY - alto / 2 - margen),
    redondear(ancho + 2 * margen),
    redondear(alto + 2 * margen),
  ].join(" ");
  const trazos = features.map(({ geometry, properties: t }) => ({
    tramoId: t.tramoId,
    ramal: t.ramal,
    operativo: t.operativo,
    km: kmMedio(t),
    d: geometry.coordinates.map(([lon, lat], i) => `${i === 0 ? "M" : "L"}${x(lon)} ${y(lat)}`).join(" "),
    etiqueta: `Ramal ${nombreDeRamal(t.ramal)}, ${rangoDeKm(t.kmDesde, t.kmHasta)}, ${ESTADO_DEL_TRAMO[claveDeEstado(t)].texto.toLowerCase()}: ver la ficha`,
  }));
  return { vista, trazos };
}
