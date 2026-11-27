// Exportación del listado de pasivos de la línea de base por línea y ramal, con sus fotos y coordenadas (REQ-AMB-002;
// contrato 19.4.1 a 19.4.3; circular 5, consulta 68). El CSV lleva una fila por foto, con los datos del pasivo
// repetidos: así cada foto queda con su huella, su hora y su posición de captura junto al tramo que respalda.

type Coordenadas = {
  wgs84: { lat: number; lon: number };
  posgar07: { x: number; y: number; faja: number; epsg: number };
} | null;

export type PasivoExportado = {
  id: string;
  linea: string;
  ramal: string;
  kmInicio: number;
  kmFin: number;
  tipo: string;
  descripcion: string | null;
  extensionEstimadaM: number;
  relevadoEl: string;
  coordenadasInicio: Coordenadas;
  coordenadasFin: Coordenadas;
  fotos: {
    id: string;
    huella: string;
    clave: string;
    version: string;
    tomadaEn: string;
    posicion: { lat: number; lon: number };
  }[];
};

export const COLUMNAS_DEL_CSV = [
  "pasivo_id",
  "linea",
  "ramal",
  "km_inicio",
  "km_fin",
  "tipo",
  "descripcion",
  "extension_estimada_m",
  "relevado_el",
  "inicio_lat",
  "inicio_lon",
  "inicio_posgar07_x",
  "inicio_posgar07_y",
  "inicio_posgar07_epsg",
  "fin_lat",
  "fin_lon",
  "fin_posgar07_x",
  "fin_posgar07_y",
  "fin_posgar07_epsg",
  "foto_id",
  "foto_huella_sha256",
  "foto_clave",
  "foto_version",
  "foto_tomada_en",
  "foto_lat",
  "foto_lon",
] as const;

/**
 * Celda de CSV (RFC 4180): entre comillas si lleva separador, comillas o saltos. Un texto que empieza con `=`, `+`,
 * `-`, `@`, tabulación o retorno se antepone con un apóstrofo para que una planilla no lo ejecute como fórmula.
 */
export function celda(valor: string | number | null): string {
  if (valor === null) return "";
  let texto = String(valor);
  if (typeof valor === "string" && /^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
  return /[",\r\n]/.test(texto) ? `"${texto.replaceAll('"', '""')}"` : texto;
}

const puntoDe = (c: Coordenadas) =>
  c ? [c.wgs84.lat, c.wgs84.lon, c.posgar07.x, c.posgar07.y, c.posgar07.epsg] : [null, null, null, null, null];

/** CSV con encabezado y una fila por foto, separado por comas y con fin de línea CRLF. */
export function pasivosEnCsv(pasivos: readonly PasivoExportado[]): string {
  const filas: (string | number | null)[][] = [];
  for (const p of pasivos) {
    const datos = [
      p.id,
      p.linea,
      p.ramal,
      p.kmInicio,
      p.kmFin,
      p.tipo,
      p.descripcion,
      p.extensionEstimadaM,
      p.relevadoEl,
      ...puntoDe(p.coordenadasInicio),
      ...puntoDe(p.coordenadasFin),
    ];
    for (const f of p.fotos) {
      filas.push([...datos, f.id, f.huella, f.clave, f.version, f.tomadaEn, f.posicion.lat, f.posicion.lon]);
    }
  }
  return [[...COLUMNAS_DEL_CSV], ...filas]
    .map((fila) => fila.map(celda).join(","))
    .join("\r\n")
    .concat("\r\n");
}
