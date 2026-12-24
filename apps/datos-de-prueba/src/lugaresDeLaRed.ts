// La red de prueba, como datos (T1-380): red.ts la lleva a las rutas. Las líneas, los ramales, las estaciones y las
// progresivas salen de docs/fuentes/hallazgos, y cada una dice de qué archivo; lo que las fuentes no dan es inventado o
// aproximado y también lo dice.
//
// Es una parte de cada línea: los lugares donde pasan los sucesos (ubicaciones.ts) y unos pocos más. Las fuentes no
// transcriben las coordenadas del anexo 2: las posiciones son aproximadas, de la localidad, y el eje las une en línea
// recta. No sirven para medir.
import type { Linea } from "./ubicaciones.ts";

/** `[lon, lat]` en WGS 84, aproximada. */
export type Posicion = readonly [lon: number, lat: number];

export type TramoDePrueba = {
  desde: number;
  hasta: number;
  entre: string;
  provincia: string;
  /** Los archivos de docs/fuentes/hallazgos que dan las progresivas, o `INVENTADA`. */
  fuentes: readonly string[];
  /** La que imprime el listado, si no es la diferencia de progresivas. */
  longitud?: string;
};
export type EstacionDePrueba = {
  nombre: string;
  km: number;
  posicion: Posicion;
  /** El archivo que pone la estación en ese km, `APROXIMADA` o `INVENTADA`. */
  fuente: string;
  tipo?: "patio";
};
export type RamalDePrueba = {
  /** Como lo imprime el listado; en minúscula es el id. */
  codigo: string;
  /** Las fuentes dan las progresivas pero no el código. */
  codigoInventado?: true;
  tramos: readonly TramoDePrueba[];
  estaciones: readonly EstacionDePrueba[];
  /** Del primer km al último. */
  eje: { kmInicial: number; kmFinal: number; vertices: readonly Posicion[] };
  /** REQ-RED-007: dónde termina la concesión. */
  limite?: { km: number; fuente: string; descripcion: string };
};

const F09 = "09_PETG_p501-608.md";
const F10 = "10_PBCP_LB.md";
const F13 = "13_PBCP_LU.md";
const F17 = "17_OCR_PBCP_LB_p007-170.md";
const F18 = "18_OCR_PBCP_LB_p171-245.md";
const F19 = "19_OCR_PBCP_LSM_LU.md";
/** El km cae cerca, pero ninguna fuente dice que el lugar esté ahí: casi siempre es el extremo de una obra. */
const APROXIMADA = "progresiva aproximada";
export const INVENTADA = "progresiva inventada";

const SANTA_FE: Posicion = [-60.697, -31.611];
const SAN_JUSTO: Posicion = [-60.592, -30.789];
const ROSARIO_DE_LA_FRONTERA: Posicion = [-64.971, -25.797];
const METAN: Posicion = [-64.973, -25.496];
const GUEMES: Posicion = [-65.049, -24.667];
const SAN_FRANCISCO: Posicion = [-62.083, -31.428];
const RIO_PRIMERO: Posicion = [-63.62, -31.331];
const ALTA_CORDOBA: Posicion = [-64.182, -31.396];
const CORDOBA_MITRE: Posicion = [-64.17, -31.419];
const DEAN_FUNES: Posicion = [-64.35, -30.423];
const RECREO: Posicion = [-65.061, -29.281];
const SAENZ_PENA: Posicion = [-60.439, -26.785];
const BARRANQUERAS: Posicion = [-58.934, -27.483];
const CERRILLOS: Posicion = [-65.486, -24.897];
const SAN_ANTONIO: Posicion = [-66.319, -24.225];
const PILAR: Posicion = [-58.914, -34.459];
const CABRED: Posicion = [-59.087, -34.495];
const MEMBRILLAR: Posicion = [-60.58, -34.61];
const RUFINO: Posicion = [-62.711, -34.268];
const VENADO_TUERTO: Posicion = [-61.95, -33.78];
const BEAZLEY: Posicion = [-66.645, -33.756];
const ALTO_VERDE: Posicion = [-68.4, -33.1];
const CONCORDIA: Posicion = [-58.017, -31.389];
const LA_CRIOLLA: Posicion = [-58.1, -31.27];
const CHAJARI: Posicion = [-57.985, -30.757];
const PASO_DE_LOS_LIBRES: Posicion = [-57.087, -29.713];
const GARUPA: Posicion = [-55.829, -27.481];
const POSADAS: Posicion = [-55.896, -27.367];
const SALTO_GRANDE: Posicion = [-57.94, -31.27];
const ZARATE: Posicion = [-59.029, -34.098];

export const LINEAS_DE_LA_RED: Record<Linea, { nombre: string; ramales: readonly RamalDePrueba[] }> = {
  belgrano: {
    nombre: "Belgrano",
    ramales: [
      {
        codigo: "C",
        tramos: [
          { desde: 0, hasta: 38.5, entre: "Santa Fe – San Justo", provincia: "Santa Fe", fuentes: [F09] },
          {
            desde: 973.14,
            hasta: 976.203,
            entre: "Rosario de la Frontera – Metán",
            provincia: "Salta",
            fuentes: [F10],
          },
          { desde: 976.203, hasta: 1086, entre: "Metán – General Güemes", provincia: "Salta", fuentes: [F09, F10] },
        ],
        estaciones: [
          { nombre: "Santa Fe", km: 0, posicion: SANTA_FE, fuente: F09 },
          { nombre: "San Justo", km: 38.5, posicion: SAN_JUSTO, fuente: APROXIMADA },
          { nombre: "Rosario de la Frontera", km: 973.14, posicion: ROSARIO_DE_LA_FRONTERA, fuente: APROXIMADA },
          { nombre: "Metán", km: 976.203, posicion: METAN, fuente: F09 },
          { nombre: "General Güemes", km: 1086, posicion: GUEMES, fuente: F10 },
        ],
        eje: {
          kmInicial: 0,
          kmFinal: 1086,
          vertices: [SANTA_FE, SAN_JUSTO, ROSARIO_DE_LA_FRONTERA, METAN, GUEMES],
        },
      },
      {
        codigo: "C3",
        tramos: [
          { desde: 813.226, hasta: 964, entre: "Roque Sáenz Peña – Empalme C3/S1", provincia: "Chaco", fuentes: [F18] },
          { desde: 964, hasta: 986.4, entre: "Empalme C3/S1 – Barranqueras", provincia: "Chaco", fuentes: [F18] },
        ],
        estaciones: [
          { nombre: "Roque Sáenz Peña", km: 813.226, posicion: SAENZ_PENA, fuente: F18 },
          { nombre: "Barranqueras", km: 986.4, posicion: BARRANQUERAS, fuente: F18 },
        ],
        eje: { kmInicial: 813.226, kmFinal: 986.4, vertices: [SAENZ_PENA, BARRANQUERAS] },
      },
      {
        codigo: "C14",
        tramos: [
          // El tramo del peaje (contrato 13.3.1). Ninguna fuente da sus progresivas.
          {
            desde: 1087.01,
            hasta: 1172.295,
            entre: "Cerrillos – San Antonio de los Cobres",
            provincia: "Salta",
            fuentes: [INVENTADA],
          },
        ],
        estaciones: [
          { nombre: "Cerrillos", km: 1087.01, posicion: CERRILLOS, fuente: INVENTADA },
          { nombre: "San Antonio de los Cobres", km: 1172.295, posicion: SAN_ANTONIO, fuente: INVENTADA },
        ],
        eje: { kmInicial: 1087.01, kmFinal: 1172.295, vertices: [CERRILLOS, [-65.64, -24.912], SAN_ANTONIO] },
      },
      {
        codigo: "CC",
        tramos: [
          { desde: 537.5, hasta: 600, entre: "San Francisco – Río Primero", provincia: "Córdoba", fuentes: [F10] },
          {
            desde: 648.952,
            hasta: 723.805,
            entre: "Boulevard Los Granaderos – Alta Córdoba",
            provincia: "Córdoba",
            fuentes: [F17],
          },
          { desde: 906, hasta: 987.769, entre: "Deán Funes – Recreo", provincia: "Córdoba", fuentes: [F10] },
        ],
        estaciones: [
          { nombre: "San Francisco", km: 537.5, posicion: SAN_FRANCISCO, fuente: APROXIMADA },
          { nombre: "Río Primero", km: 600, posicion: RIO_PRIMERO, fuente: APROXIMADA },
          { nombre: "Alta Córdoba", km: 723.805, posicion: ALTA_CORDOBA, fuente: F17 },
          { nombre: "Deán Funes", km: 906, posicion: DEAN_FUNES, fuente: APROXIMADA },
          { nombre: "Recreo", km: 987.769, posicion: RECREO, fuente: APROXIMADA },
        ],
        eje: {
          kmInicial: 537.5,
          kmFinal: 987.769,
          vertices: [SAN_FRANCISCO, RIO_PRIMERO, ALTA_CORDOBA, DEAN_FUNES, RECREO],
        },
      },
      {
        codigo: "CC7",
        tramos: [
          // La fuente lo da desde Boulevard Los Granaderos, en el km 648,952 del CC: el km 0 y esa cabecera son inventados.
          {
            desde: 0,
            hasta: 4.445,
            entre: "Alta Córdoba – Córdoba Mitre",
            provincia: "Córdoba",
            fuentes: [INVENTADA],
          },
        ],
        estaciones: [{ nombre: "Córdoba Mitre", km: 4.445, posicion: CORDOBA_MITRE, fuente: F17 }],
        eje: { kmInicial: 0, kmFinal: 4.445, vertices: [ALTA_CORDOBA, CORDOBA_MITRE] },
      },
      {
        // Con las progresivas al revés, como lo da el pliego.
        codigo: "F1",
        tramos: [{ desde: 11.63, hasta: 0.211, entre: "Santa Fe", provincia: "Santa Fe", fuentes: [F09] }],
        estaciones: [
          {
            nombre: "Patio inventado de Santa Fe",
            km: 5,
            posicion: [-60.733, -31.578],
            fuente: "inventado",
            tipo: "patio",
          },
        ],
        eje: { kmInicial: 11.63, kmFinal: 0.211, vertices: [[-60.77, -31.55], SANTA_FE] },
      },
    ],
  },
  "san-martin": {
    nombre: "San Martín",
    ramales: [
      {
        codigo: "PRUEBA-DIV30",
        codigoInventado: true,
        tramos: [
          { desde: 56.135, hasta: 73.3, entre: "Pilar – Domingo Cabred", provincia: "Buenos Aires", fuentes: [F19] },
        ],
        estaciones: [
          { nombre: "Pilar", km: 56.135, posicion: PILAR, fuente: APROXIMADA },
          { nombre: "Domingo Cabred", km: 73.3, posicion: CABRED, fuente: APROXIMADA },
        ],
        eje: { kmInicial: 56.135, kmFinal: 73.3, vertices: [PILAR, CABRED] },
      },
      {
        codigo: "PRUEBA-DIV31",
        codigoInventado: true,
        tramos: [
          {
            desde: 112.5,
            hasta: 223.023,
            entre: "Domingo Cabred – Membrillar",
            provincia: "Buenos Aires",
            fuentes: [F09],
          },
        ],
        estaciones: [{ nombre: "Membrillar", km: 223.023, posicion: MEMBRILLAR, fuente: APROXIMADA }],
        eje: { kmInicial: 112.5, kmFinal: 223.023, vertices: [[-59.43, -34.65], MEMBRILLAR] },
      },
      {
        codigo: "PRUEBA-DIV32",
        codigoInventado: true,
        tramos: [{ desde: 310, hasta: 421.066, entre: "Membrillar – Rufino", provincia: "Santa Fe", fuentes: [F09] }],
        estaciones: [{ nombre: "Rufino", km: 421.066, posicion: RUFINO, fuente: F09 }],
        eje: { kmInicial: 310, kmFinal: 421.066, vertices: [[-62.1, -34.42], RUFINO] },
      },
      {
        codigo: "PRUEBA-DIV35",
        codigoInventado: true,
        tramos: [{ desde: 831.2, hasta: 852, entre: "Beazley – Alto Verde", provincia: "San Luis", fuentes: [F09] }],
        estaciones: [
          { nombre: "Beazley", km: 831.2, posicion: BEAZLEY, fuente: APROXIMADA },
          { nombre: "Alto Verde", km: 852, posicion: ALTO_VERDE, fuente: APROXIMADA },
        ],
        eje: { kmInicial: 831.2, kmFinal: 852, vertices: [BEAZLEY, ALTO_VERDE] },
      },
      {
        codigo: "PRUEBA-DIV66",
        codigoInventado: true,
        tramos: [
          { desde: 0, hasta: 83.5, entre: "Rufino – Empalme Venado Tuerto", provincia: "Santa Fe", fuentes: [F09] },
        ],
        estaciones: [{ nombre: "Empalme Venado Tuerto", km: 83.5, posicion: VENADO_TUERTO, fuente: F09 }],
        eje: { kmInicial: 0, kmFinal: 83.5, vertices: [RUFINO, VENADO_TUERTO] },
      },
    ],
  },
  urquiza: {
    nombre: "Urquiza",
    ramales: [
      {
        codigo: "UC",
        tramos: [
          {
            desde: 22.1,
            hasta: 251.412,
            entre: "Concordia – Paso de los Libres",
            provincia: "Entre Ríos",
            fuentes: [F13, F19],
          },
          {
            desde: 251.412,
            hasta: 582.4,
            entre: "Paso de los Libres – Garupá",
            provincia: "Corrientes",
            fuentes: [F13, F19],
          },
          // Pasa el límite: el listado lo trae y queda fuera de la concesión.
          { desde: 582.4, hasta: 598.199, entre: "Garupá – Posadas", provincia: "Misiones", fuentes: [F13] },
        ],
        estaciones: [
          { nombre: "Concordia", km: 22.1, posicion: CONCORDIA, fuente: APROXIMADA },
          { nombre: "La Criolla", km: 31.1, posicion: LA_CRIOLLA, fuente: APROXIMADA },
          { nombre: "Chajarí", km: 60.8, posicion: CHAJARI, fuente: APROXIMADA },
          { nombre: "Paso de los Libres", km: 251.412, posicion: PASO_DE_LOS_LIBRES, fuente: F19 },
          { nombre: "Garupá", km: 581.555, posicion: GARUPA, fuente: F19 },
        ],
        eje: {
          kmInicial: 22.1,
          kmFinal: 598.199,
          vertices: [
            CONCORDIA,
            LA_CRIOLLA,
            CHAJARI,
            [-57.636, -30.255],
            PASO_DE_LOS_LIBRES,
            [-56.041, -28.549],
            GARUPA,
            POSADAS,
          ],
        },
        limite: { km: 582.4, fuente: F13, descripcion: "La troncal llega a Garupá" },
      },
      {
        codigo: "PRUEBA-SALTO-GRANDE",
        codigoInventado: true,
        tramos: [
          { desde: 3.35, hasta: 22.028, entre: "Concordia – Salto Grande", provincia: "Entre Ríos", fuentes: [F13] },
        ],
        estaciones: [{ nombre: "Salto Grande", km: 22.028, posicion: SALTO_GRANDE, fuente: F13 }],
        eje: { kmInicial: 3.35, kmFinal: 22.028, vertices: [CONCORDIA, SALTO_GRANDE] },
      },
      {
        codigo: "PRUEBA-PUENTE",
        codigoInventado: true,
        tramos: [
          {
            desde: 251.113,
            hasta: 255.043,
            entre: "Paso de los Libres – Puente Internacional",
            provincia: "Corrientes",
            fuentes: [F13],
            // La que imprime el listado: no es la diferencia, y el informe de la carga lo observa.
            longitud: "3,994",
          },
        ],
        estaciones: [],
        eje: { kmInicial: 251.113, kmFinal: 255.043, vertices: [PASO_DE_LOS_LIBRES, [-57.073, -29.75]] },
      },
      {
        codigo: "UA",
        tramos: [{ desde: 46.5, hasta: 97.4, entre: "Pilar – Zárate", provincia: "Buenos Aires", fuentes: [F19] }],
        estaciones: [
          { nombre: "Pilar", km: 46.5, posicion: PILAR, fuente: F19 },
          { nombre: "Zárate", km: 97.4, posicion: ZARATE, fuente: F19 },
        ],
        eje: { kmInicial: 46.5, kmFinal: 97.4, vertices: [PILAR, ZARATE] },
      },
    ],
  },
};

/**
 * Los pasos a nivel que nombran las fuentes, con el archivo que da la progresiva; los demás son inventados (red.ts). Un
 * test busca cada una en su archivo.
 */
export const PASOS_DE_LAS_FUENTES: Record<
  Linea,
  readonly (readonly [
    ramal: string,
    km: number,
    nombre: string,
    provincia: string,
    proteccion: string,
    fuente: string,
  ])[]
> = {
  belgrano: [],
  "san-martin": [
    // Acuerdo de explotación, condiciones 4 y 5. La barrera de Ceballos es semiautomática, que no es un valor de la red: va vacía.
    ["PRUEBA-DIV30", 56.135, "Cruce Pilar", "Buenos Aires", "Barrera manual", "19_OCR_PBCP_LSM_LU.md"],
    ["PRUEBA-DIV30", 56.26, "Calle Ceballos", "Buenos Aires", "", "19_OCR_PBCP_LSM_LU.md"],
    ["PRUEBA-DIV30", 56.98, "Calle Néstor Kirchner", "Buenos Aires", "Barrera automática", "19_OCR_PBCP_LSM_LU.md"],
  ],
  // El lugar de los sucesos `PAN-RECURRENTE-*` (casos.ts).
  urquiza: [
    ["UC", 251.6, "Paso inventado de los sucesos recurrentes", "Corrientes", "Señalización pasiva", "inventado"],
  ],
};

/** Las obras de arte que nombran las fuentes, con su archivo; las demás son inventadas (red.ts). */
export const OBRAS_DE_LAS_FUENTES: Record<
  Linea,
  readonly (readonly [ramal: string, km: number, tipo: string, provincia: string, detalle: string, fuente: string])[]
> = {
  belgrano: [],
  "san-martin": [],
  // La obra LGU 2 y los hallazgos I3 e I6. El último queda más allá del límite.
  urquiza: [
    ["UC", 22.1, "Alcantarilla", "Entre Ríos", "caños de hormigón", "13_PBCP_LU.md"],
    ["PRUEBA-PUENTE", 251.4, "Puente metálico", "Corrientes", "Puente Internacional con Brasil", "13_PBCP_LU.md"],
    ["UC", 598.199, "Puente metálico", "Misiones", "Puente con Paraguay", "13_PBCP_LU.md"],
  ],
};
