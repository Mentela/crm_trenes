// Ayudas de los tests de integración del paquete: base efímera con el esquema `red` migrado y ejes de prueba
// construidos con geodesia de PostGIS (`ST_Project` sobre el elipsoide), que es la referencia contra la que se mide
// el error de la conversión km ↔ coordenada.
import { crearDb, type Generated, type Kysely, migrar, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import type { TablasDeRed } from "./esquema.ts";
import { lineaWgs84, puntoWgs84 } from "./geometria.ts";
import { fuenteDeMigracionesRed } from "./migraciones.ts";
import type { Wgs84 } from "./ubicacion.ts";

export type EsquemaDePrueba = TablasDeRed & {
  "prueba.elementos": { id: Generated<string>; ramal: string; km: string };
};

export type Entorno = { base: BaseDePrueba; db: Kysely<EsquemaDePrueba>; cerrar(): Promise<void> };

export async function prepararEntorno(): Promise<Entorno> {
  const base = await crearBaseDePrueba();
  await migrar(base.pool, [fuenteDeMigracionesRed]);
  const db = crearDb<EsquemaDePrueba>(base.pool);
  await db.insertInto("red.lineas").values({ codigo: "prueba", nombre: "Línea de prueba" }).execute();
  return { base, db, cerrar: () => base.cerrar() };
}

/** Un tramo recto del eje de prueba: rumbo geodésico (grados desde el norte) y largo. */
export type Recta = { azimut: number; largoKm: number };

export type EjeDePrueba = { vertices: [number, number][]; rectas: Recta[]; acumuladoKm: number[]; largoKm: number };

/** Punto a `distanciaM` metros de `desde` con rumbo `azimut`, sobre el elipsoide WGS84. */
export async function proyectar(db: Kysely<EsquemaDePrueba>, desde: Wgs84, distanciaM: number, azimut: number) {
  const { rows } = await sql<Wgs84>`
    select public.st_x(p) as lon, public.st_y(p) as lat
      from (select public.st_project(
              public.st_setsrid(public.st_makepoint(${desde.lon}, ${desde.lat}), 4326)::public.geography,
              ${distanciaM}::float8, radians(${azimut}::float8))::public.geometry as p) as proyectado`.execute(db);
  const [punto] = rows;
  if (!punto) throw new Error("ST_Project no devolvió un punto");
  return punto;
}

/** Eje hecho de rectas geodésicas encadenadas desde `inicio`. */
export async function ejeGeodesico(db: Kysely<EsquemaDePrueba>, inicio: Wgs84, rectas: Recta[]): Promise<EjeDePrueba> {
  const vertices: [number, number][] = [[inicio.lon, inicio.lat]];
  const acumuladoKm = [0];
  let actual = inicio;
  for (const recta of rectas) {
    actual = await proyectar(db, actual, recta.largoKm * 1000, recta.azimut);
    vertices.push([actual.lon, actual.lat]);
    acumuladoKm.push((acumuladoKm.at(-1) ?? 0) + recta.largoKm);
  }
  return { vertices, rectas, acumuladoKm, largoKm: acumuladoKm.at(-1) ?? 0 };
}

/** Posición geodésica exacta a `distanciaKm` del inicio del eje, medida sobre sus rectas. */
export async function posicionGeodesica(db: Kysely<EsquemaDePrueba>, eje: EjeDePrueba, distanciaKm: number) {
  let i = 0;
  while (i < eje.rectas.length - 1 && distanciaKm > (eje.acumuladoKm[i + 1] ?? 0)) i++;
  const [lon, lat] = eje.vertices[i] ?? [0, 0];
  const recta = eje.rectas[i] ?? { azimut: 0, largoKm: 0 };
  return proyectar(db, { lon, lat }, (distanciaKm - (eje.acumuladoKm[i] ?? 0)) * 1000, recta.azimut);
}

/** Distancia geodésica en metros entre dos puntos WGS84. */
export async function distanciaM(db: Kysely<EsquemaDePrueba>, a: Wgs84, b: Wgs84) {
  const { rows } = await sql<{ metros: number }>`
    select public.st_distance(
      public.st_setsrid(public.st_makepoint(${a.lon}, ${a.lat}), 4326)::public.geography,
      public.st_setsrid(public.st_makepoint(${b.lon}, ${b.lat}), 4326)::public.geography) as metros`.execute(db);
  return rows[0]?.metros ?? Number.NaN;
}

/**
 * Ramal sobre `eje` con puntos fijos cada `cadaKm` (técnico 25.2.14.2: cada 500 m) desde el inicio hasta `hastaKm`
 * de distancia. Las progresivas arrancan en `kmInicial` y crecen (`sentido` 1) o decrecen (-1) a lo largo del eje.
 */
export async function sembrarRamal(
  db: Kysely<EsquemaDePrueba>,
  opciones: { id: string; eje: EjeDePrueba; kmInicial: number; sentido?: 1 | -1; cadaKm?: number; hastaKm?: number },
) {
  const { id, eje, kmInicial, sentido = 1, cadaKm = 0.5, hastaKm = eje.largoKm } = opciones;
  await db
    .insertInto("red.ramales")
    .values({ id, linea: "prueba", nombre: `Ramal ${id}`, eje: lineaWgs84(eje.vertices) })
    .execute();
  for (let d = 0; d <= hastaKm + 1e-9; d += cadaKm) {
    const punto = await posicionGeodesica(db, eje, d);
    await db
      .insertInto("red.puntos_fijos")
      .values({ ramal: id, km: (kmInicial + sentido * d).toFixed(3), ubicacion: puntoWgs84(punto) })
      .execute();
  }
}
