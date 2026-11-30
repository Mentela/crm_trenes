// Respuestas de la API para los tests del mapa y del informe de carga (T1-17), con la forma de `GET /red/capa`,
// `/red/importaciones` y `/red/relevar/*` (`src/http/`), con valores de ejemplo de Belgrano y Urquiza.
import type { HuecosParaRelevar, ImportacionConInforme, ResumenDeImportacion, SinDatoParaRelevar } from "./carga.ts";
import type { CapaDeLaConcesion, TramoDeLaCapa } from "./mapa.ts";

/** Un tramo con geometría de la capa; por omisión, del C3 de Belgrano, operativo y de 50 km. */
export const tramoDeLaCapa = (
  cambios: Partial<TramoDeLaCapa> = {},
  coordenadas: [number, number][] = [
    [-61, -26],
    [-61, -26.5],
  ],
): CapaDeLaConcesion["features"][number] => ({
  type: "Feature",
  geometry: { type: "LineString", coordinates: coordenadas },
  properties: {
    tramoId: "1",
    linea: "belgrano",
    ramal: "c3",
    kmDesde: 0,
    kmHasta: 50,
    operativo: true,
    longitudM: 50_000,
    ...cambios,
  },
});

export const capa = (
  partes: Pick<CapaDeLaConcesion, "features" | "sinGeometria">,
  fecha = "2027-03-01",
): CapaDeLaConcesion => ({ type: "FeatureCollection", fecha, sistema: { nombre: "wgs84", epsg: 4326 }, ...partes });

// ---------------------------------------------------------------------------------------------------------------
// Informe de carga y listados para relevar

/** Un resumen de importación como lo lista `GET /red/importaciones`. */
export const resumen = (cambios: Partial<ResumenDeImportacion> = {}): ResumenDeImportacion => ({
  importacionId: "12",
  linea: "belgrano",
  listado: "ramales",
  archivo: "PBCP Belgrano anexo 1, p. 22",
  huella: "a".repeat(64),
  vigenteDesde: "2027-01-01",
  registradoEn: "2027-01-02T15:00:00.000Z",
  filas: { leidas: 10, cargadas: 8, observadas: 1, rechazadas: 1, totales: 2 },
  ...cambios,
});

/** Una importación del listado de ramales con su informe: una fila rechazada, una observada, totales y un hueco. */
export const informeDeRamales = (cambios: Partial<ImportacionConInforme> = {}): ImportacionConInforme => ({
  ...resumen(),
  informe: {
    archivo: "PBCP Belgrano anexo 1, p. 22",
    filas: { leidas: 10, cargadas: 8, observadas: 1, rechazadas: 1, totales: 2 },
    entradas: [
      {
        archivo: "PBCP Belgrano anexo 1, p. 22",
        lineaDelArchivo: 3,
        pagina: 22,
        fila: 3,
        texto: ";;0;0",
        estado: "rechazada",
        motivo: "sin-ramal",
        detalle: "La fila no trae el ramal",
      },
      {
        archivo: "PBCP Belgrano anexo 1, p. 22",
        lineaDelArchivo: 7,
        pagina: 22,
        fila: 7,
        texto: "C3;40;45;6",
        estado: "observada",
        motivo: "longitud-distinta",
        detalle: "Imprime 6 km; de 40 a 45 son 5 km",
      },
    ],
    huecos: [{ ramal: "c3", kmDesde: 40, kmHasta: 45, longitud: 5 }],
    totales: {
      enOperacion: { impreso: 120.5, calculado: 120.5, diferencia: 0 },
      kmDeRamal: { impreso: 300, calculado: 299.25, diferencia: -0.75 },
      kmVia: { impreso: null, calculado: 310, diferencia: null },
    },
  },
  ...cambios,
});

export const HUECOS = {
  fecha: "2027-03-01",
  capas: [
    {
      capa: "clase",
      linea: "belgrano",
      km: 40,
      huecos: [{ tramoId: "1", ramal: "c3", kmDesde: 0, kmHasta: 40, longitud: 40 }],
    },
  ],
  jurisdiccion: [{ tramoId: "2", ramal: "c14", kmDesde: 0, kmHasta: 10 }],
  zonas: [{ linea: "urquiza", km: 0, huecos: [] }],
} as HuecosParaRelevar;

export const SIN_DATO = {
  fecha: "2027-03-01",
  superestructura: [
    {
      linea: "belgrano",
      km: 12.5,
      segmentos: [
        { tramoId: "1", ramal: "c3", via: "ascendente", kmDesde: 0, kmHasta: 12.5, longitud: 12.5, segmentoId: "9" },
      ],
    },
  ],
  pasosANivel: [
    {
      pasoANivelId: "p1",
      linea: "belgrano",
      ramal: "c3",
      km: 12.3,
      denominacion: "Calle 1",
      campos: [{ campo: "proteccion", texto: "" }],
    },
    {
      pasoANivelId: "p2",
      linea: "belgrano",
      ramal: "c3",
      km: 15,
      denominacion: "Calle 2",
      campos: [
        { campo: "tipo", texto: "" },
        { campo: "caracter", texto: "" },
      ],
    },
  ],
  obrasDeArte: [],
} as unknown as SinDatoParaRelevar;
