// Ayudas de los tests de integración del paquete: base efímera con el esquema `red` migrado y ejes de prueba
// construidos con geodesia de PostGIS (`ST_Project` sobre el elipsoide), que es la referencia contra la que se mide
// el error de la conversión km ↔ coordenada. La red se siembra con las funciones de escritura del paquete, dentro de
// una transacción, como lo hará el caso de uso del módulo.
import { crearDb, type Generated, type Kysely, migrar, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { darDeAltaLinea, darDeAltaRamal, registrarEje, registrarPuntoFijo } from "./escritura.ts";
import type { TablasDeRed } from "./esquema.ts";
import type { Wgs84 } from "./geometria.ts";
import { fuenteDeMigracionesRed } from "./migraciones.ts";

export type EsquemaDePrueba = TablasDeRed & {
  "prueba.elementos": { id: Generated<string>; ramal: string; km: string };
};

export type Entorno = { base: BaseDePrueba; db: Kysely<EsquemaDePrueba>; cerrar(): Promise<void> };

/** Desde cuándo rige la red sembrada por defecto, y una fecha posterior para consultarla. */
export const VIGENTE_DESDE = "2020-01-01";
export const FECHA = "2026-06-01";

export async function prepararEntorno(): Promise<Entorno> {
  const base = await crearBaseDePrueba();
  await migrar(base.pool, [fuenteDeMigracionesRed]);
  const db = crearDb<EsquemaDePrueba>(base.pool);
  await db.transaction().execute((trx) => darDeAltaLinea(trx, { codigo: "prueba", nombre: "Línea de prueba" }));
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
  return rows[0] as Wgs84;
}

/** Eje hecho de rectas geodésicas encadenadas desde `inicio`. */
export async function ejeGeodesico(db: Kysely<EsquemaDePrueba>, inicio: Wgs84, rectas: Recta[]): Promise<EjeDePrueba> {
  const vertices: [number, number][] = [[inicio.lon, inicio.lat]];
  const acumuladoKm = [0];
  let actual = inicio;
  let largoKm = 0;
  for (const recta of rectas) {
    actual = await proyectar(db, actual, recta.largoKm * 1000, recta.azimut);
    vertices.push([actual.lon, actual.lat]);
    largoKm += recta.largoKm;
    acumuladoKm.push(largoKm);
  }
  return { vertices, rectas, acumuladoKm, largoKm };
}

/** Posición geodésica exacta a `distanciaKm` del inicio del eje, medida sobre sus rectas. */
export async function posicionGeodesica(db: Kysely<EsquemaDePrueba>, eje: EjeDePrueba, distanciaKm: number) {
  let i = 0;
  while (i < eje.rectas.length - 1 && distanciaKm > (eje.acumuladoKm[i + 1] as number)) i++;
  const [lon, lat] = eje.vertices[i] as [number, number];
  const { azimut } = eje.rectas[i] as Recta;
  return proyectar(db, { lon, lat }, (distanciaKm - (eje.acumuladoKm[i] as number)) * 1000, azimut);
}

/** Distancia geodésica en metros entre dos puntos WGS84. */
export async function distanciaM(db: Kysely<EsquemaDePrueba>, a: Wgs84, b: Wgs84) {
  const { rows } = await sql<{ metros: number }>`
    select public.st_distance(
      public.st_setsrid(public.st_makepoint(${a.lon}, ${a.lat}), 4326)::public.geography,
      public.st_setsrid(public.st_makepoint(${b.lon}, ${b.lat}), 4326)::public.geography) as metros`.execute(db);
  return (rows[0] as { metros: number }).metros;
}

/**
 * Puntos fijos sobre `eje` cada `cadaKm` (técnico 25.2.14.2: cada 500 m) desde el inicio hasta `hastaKm` de distancia.
 * Las progresivas arrancan en `kmInicial` y crecen (`sentido` 1) o decrecen (-1) a lo largo del eje.
 */
export async function sembrarPuntosFijos(
  db: Kysely<EsquemaDePrueba>,
  opciones: {
    ramal: string;
    eje: EjeDePrueba;
    kmInicial: number;
    sentido?: 1 | -1;
    cadaKm?: number;
    hastaKm?: number;
    vigenteDesde?: string;
  },
) {
  const { ramal, eje, kmInicial, sentido = 1, cadaKm = 0.5, hastaKm = eje.largoKm } = opciones;
  const vigenteDesde = opciones.vigenteDesde ?? VIGENTE_DESDE;
  const puntos: { km: number; wgs84: Wgs84 }[] = [];
  for (let d = 0; d <= hastaKm + 1e-9; d += cadaKm) {
    puntos.push({ km: Number((kmInicial + sentido * d).toFixed(3)), wgs84: await posicionGeodesica(db, eje, d) });
  }
  await db.transaction().execute(async (trx) => {
    for (const { km, wgs84 } of puntos) {
      await registrarPuntoFijo(trx, { ramal, km, ubicacion: { wgs84 }, vigenteDesde });
    }
  });
}

/** Ramal sobre `eje`, georreferenciado desde `vigenteDesde`, con sus puntos fijos (ver `sembrarPuntosFijos`). */
export async function sembrarRamal(
  db: Kysely<EsquemaDePrueba>,
  opciones: {
    id: string;
    eje: EjeDePrueba;
    kmInicial: number;
    sentido?: 1 | -1;
    cadaKm?: number;
    hastaKm?: number;
    vigenteDesde?: string;
  },
) {
  const { id, eje } = opciones;
  const vigenteDesde = opciones.vigenteDesde ?? VIGENTE_DESDE;
  await db.transaction().execute(async (trx) => {
    await darDeAltaRamal(trx, { id, linea: "prueba", nombre: `Ramal ${id}` });
    await registrarEje(trx, { ramal: id, vertices: eje.vertices, vigenteDesde });
  });
  await sembrarPuntosFijos(db, { ...opciones, ramal: id, vigenteDesde });
}
