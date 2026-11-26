// Maquetación de un Documento en páginas A4: decide qué texto va dónde, sin dibujar nada. Es una función pura de
// (documento, pie, medidas de las fuentes): las mismas entradas dan las mismas páginas, condición para que el PDF
// se reproduzca byte a byte (REQ-PLA-009). Separarla del dibujo permite probar la paginación sin leer el PDF.
import type { Bloque, Columna, Documento } from "./documento.ts";

/** A4 en puntos PDF (1/72 de pulgada). */
export const PAGINA = { ancho: 595.28, alto: 841.89, margen: 48 } as const;

export type Fuente = "normal" | "negrita" | "mono";

export type Medidor = {
  /** Ancho en puntos de un texto ya saneado. */
  ancho(texto: string, fuente: Fuente, tamano: number): number;
  /** La fuente puede dibujar este punto de código. */
  admite(puntoDeCodigo: number): boolean;
};

export type Trazo =
  | { tipo: "texto"; texto: string; x: number; y: number; fuente: Fuente; tamano: number; tenue: boolean }
  | { tipo: "rectangulo"; x: number; y: number; ancho: number; alto: number }
  | { tipo: "linea"; x1: number; y1: number; x2: number; y2: number };

export type Pagina = { trazos: Trazo[] };

const TAMANO = { titulo: 15, subtitulo: 9, seccion: 11, parrafo: 9, tabla: 8, pie: 7 } as const;
const INTERLINEA = 1.3;
const RELLENO_CELDA = { horizontal: 3, vertical: 2 } as const;
const ANCHO_UTIL = PAGINA.ancho - 2 * PAGINA.margen;
const TECHO = PAGINA.alto - PAGINA.margen;
/** Lo más bajo que llega el contenido: debajo va el pie. */
const PISO = PAGINA.margen + 18;

const alto = (tamano: number) => tamano * INTERLINEA;

/** Cambia por «?» lo que la fuente no puede dibujar (emojis, símbolos fuera de WinAnsi). Conserva los saltos. */
function sanear(texto: string, medidor: Medidor): string {
  let saneado = "";
  for (const caracter of texto.normalize("NFC").replaceAll("\r", "").replaceAll("\t", " ")) {
    const punto = caracter.codePointAt(0) as number;
    saneado += caracter === "\n" || medidor.admite(punto) ? caracter : "?";
  }
  return saneado;
}

/** Parte un texto en renglones que entran en `ancho`. Una palabra más larga que el renglón se corta por letras. */
export function envolver(texto: string, fuente: Fuente, tamano: number, ancho: number, medidor: Medidor): string[] {
  const mide = (t: string) => medidor.ancho(t, fuente, tamano);
  const renglones: string[] = [];
  for (const parrafo of sanear(texto, medidor).split("\n")) {
    let actual = "";
    for (const palabra of parrafo.split(/ +/)) {
      const candidato = actual ? `${actual} ${palabra}` : palabra;
      if (mide(candidato) <= ancho) {
        actual = candidato;
        continue;
      }
      if (actual) renglones.push(actual);
      actual = "";
      for (const letra of palabra) {
        if (actual && mide(actual + letra) > ancho) {
          renglones.push(actual);
          actual = "";
        }
        actual += letra;
      }
    }
    renglones.push(actual);
  }
  return renglones;
}

type Lienzo = {
  paginas: Pagina[];
  actual: Pagina;
  /** Borde superior del próximo renglón (coordenadas PDF: crecen hacia arriba). */
  cursor: number;
};

function nuevaPagina(lienzo: Lienzo) {
  lienzo.actual = { trazos: [] };
  lienzo.paginas.push(lienzo.actual);
  lienzo.cursor = TECHO;
}

function texto(
  lienzo: Lienzo,
  contenido: string,
  x: number,
  tope: number,
  estilo: { fuente: Fuente; tamano: number; tenue?: boolean },
) {
  if (contenido === "") return;
  lienzo.actual.trazos.push({
    tipo: "texto",
    texto: contenido,
    x,
    y: tope - estilo.tamano,
    fuente: estilo.fuente,
    tamano: estilo.tamano,
    tenue: estilo.tenue ?? false,
  });
}

function encabezado(lienzo: Lienzo, documento: Documento, medidor: Medidor) {
  const anchoIzquierda = ANCHO_UTIL * 0.6;
  const anchoDerecha = ANCHO_UTIL - anchoIzquierda - 12;
  let izquierda = lienzo.cursor;
  for (const renglon of envolver(documento.titulo, "negrita", TAMANO.titulo, anchoIzquierda, medidor)) {
    texto(lienzo, renglon, PAGINA.margen, izquierda, { fuente: "negrita", tamano: TAMANO.titulo });
    izquierda -= alto(TAMANO.titulo);
  }
  for (const subtitulo of documento.subtitulos) {
    for (const renglon of envolver(subtitulo, "normal", TAMANO.subtitulo, anchoIzquierda, medidor)) {
      texto(lienzo, renglon, PAGINA.margen, izquierda, { fuente: "normal", tamano: TAMANO.subtitulo });
      izquierda -= alto(TAMANO.subtitulo);
    }
  }
  let derecha = lienzo.cursor;
  for (const referencia of documento.referencias) {
    for (const renglon of envolver(referencia, "normal", TAMANO.subtitulo, anchoDerecha, medidor)) {
      const x = PAGINA.ancho - PAGINA.margen - medidor.ancho(renglon, "normal", TAMANO.subtitulo);
      texto(lienzo, renglon, x, derecha, { fuente: "normal", tamano: TAMANO.subtitulo });
      derecha -= alto(TAMANO.subtitulo);
    }
  }
  const base = Math.min(izquierda, derecha) - 6;
  lienzo.actual.trazos.push({ tipo: "linea", x1: PAGINA.margen, y1: base, x2: PAGINA.ancho - PAGINA.margen, y2: base });
  lienzo.cursor = base - 12;
}

function parrafo(lienzo: Lienzo, contenido: string, tenue: boolean, medidor: Medidor) {
  const interlinea = alto(TAMANO.parrafo);
  for (const renglon of envolver(contenido, "normal", TAMANO.parrafo, ANCHO_UTIL, medidor)) {
    if (lienzo.cursor - interlinea < PISO) nuevaPagina(lienzo);
    texto(lienzo, renglon, PAGINA.margen, lienzo.cursor, { fuente: "normal", tamano: TAMANO.parrafo, tenue });
    lienzo.cursor -= interlinea;
  }
  lienzo.cursor -= 4;
}

function seccion(lienzo: Lienzo, titulo: string, medidor: Medidor) {
  const renglones = envolver(titulo, "negrita", TAMANO.seccion, ANCHO_UTIL, medidor);
  const espacioPrevio = lienzo.cursor === TECHO ? 0 : 8;
  // El título no queda solo al pie: necesita lugar para sí y para al menos dos renglones de lo que sigue.
  const necesario = espacioPrevio + renglones.length * alto(TAMANO.seccion) + 4 + 2 * alto(TAMANO.parrafo);
  if (lienzo.cursor - necesario < PISO) nuevaPagina(lienzo);
  else lienzo.cursor -= espacioPrevio;
  for (const renglon of renglones) {
    texto(lienzo, renglon, PAGINA.margen, lienzo.cursor, { fuente: "negrita", tamano: TAMANO.seccion });
    lienzo.cursor -= alto(TAMANO.seccion);
  }
  lienzo.cursor -= 4;
}

type Tabla = Extract<Bloque, { tipo: "tabla" }>;

function tabla(lienzo: Lienzo, { columnas, filas, siVacia }: Tabla, medidor: Medidor) {
  if (filas.length === 0) {
    if (siVacia) parrafo(lienzo, siVacia, true, medidor);
    return;
  }
  // Una celda de más o de menos es un error de la plantilla: se perdería un dato sin que nadie lo note.
  const desparejas = filas.findIndex((fila) => fila.length !== columnas.length);
  if (desparejas >= 0) {
    throw new Error(
      `La fila ${desparejas} tiene ${filas[desparejas]?.length} celdas y la tabla ${columnas.length} columnas`,
    );
  }
  const total = columnas.reduce((suma, c) => suma + c.ancho, 0);
  const anchos = columnas.map((c) => (ANCHO_UTIL * c.ancho) / total);
  const xs = anchos.map((_, i) => PAGINA.margen + anchos.slice(0, i).reduce((s, a) => s + a, 0));
  const interlinea = alto(TAMANO.tabla);
  const { horizontal, vertical } = RELLENO_CELDA;
  const envolverCelda = (contenido: string, i: number, fuente: Fuente) =>
    envolver(contenido, fuente, TAMANO.tabla, (anchos[i] as number) - 2 * horizontal, medidor);

  const titulos = columnas.map((c, i) => envolverCelda(c.titulo, i, "negrita"));
  const altoTitulos = Math.max(...titulos.map((t) => t.length)) * interlinea + 2 * vertical;
  const capacidadEnPaginaNueva = Math.floor((TECHO - altoTitulos - PISO - 2 * vertical) / interlinea);
  // Sin lugar para un renglón debajo de los títulos, ninguna página alcanzaría: se cortaría en un bucle sin fin.
  if (capacidadEnPaginaNueva < 1) throw new Error("Los títulos de la tabla no dejan lugar para filas en una página");

  const dibujarFila = (celdas: string[][], renglones: number, fuente: (c: Columna) => Fuente, fondo: boolean) => {
    const altoFila = renglones * interlinea + 2 * vertical;
    if (fondo) {
      lienzo.actual.trazos.push({
        tipo: "rectangulo",
        x: PAGINA.margen,
        y: lienzo.cursor - altoFila,
        ancho: ANCHO_UTIL,
        alto: altoFila,
      });
    }
    celdas.forEach((renglonesCelda, i) => {
      const columna = columnas[i] as Columna;
      renglonesCelda.slice(0, renglones).forEach((renglon, r) => {
        texto(lienzo, renglon, (xs[i] as number) + horizontal, lienzo.cursor - vertical - r * interlinea, {
          fuente: fuente(columna),
          tamano: TAMANO.tabla,
        });
      });
    });
    lienzo.cursor -= altoFila;
    const y = lienzo.cursor;
    lienzo.actual.trazos.push({ tipo: "linea", x1: PAGINA.margen, y1: y, x2: PAGINA.ancho - PAGINA.margen, y2: y });
  };
  const dibujarTitulos = () => dibujarFila(titulos, Math.max(...titulos.map((t) => t.length)), () => "negrita", true);

  // Encabezado y al menos un renglón juntos: los títulos de columna nunca quedan solos al pie.
  if (lienzo.cursor - altoTitulos - interlinea - 2 * vertical < PISO) nuevaPagina(lienzo);
  dibujarTitulos();
  for (const fila of filas) {
    let restantes = columnas.map((c, i) => envolverCelda(fila[i] ?? "", i, c.mono ? "mono" : "normal"));
    for (;;) {
      const renglones = Math.max(1, ...restantes.map((c) => c.length));
      const disponibles = Math.floor((lienzo.cursor - PISO - 2 * vertical) / interlinea);
      if (renglones <= disponibles) {
        dibujarFila(restantes, renglones, (c) => (c.mono ? "mono" : "normal"), false);
        break;
      }
      // Una fila que entra entera en una página nueva no se corta; una que no entra en ninguna, se continúa.
      if (renglones > capacidadEnPaginaNueva && disponibles >= 1) {
        dibujarFila(restantes, disponibles, (c) => (c.mono ? "mono" : "normal"), false);
        restantes = restantes.map((c) => c.slice(disponibles));
      }
      nuevaPagina(lienzo);
      dibujarTitulos();
    }
  }
  lienzo.cursor -= 6;
}

/** Reparte el documento en páginas A4 con el pie (`pie` a la izquierda, «Página n de N» a la derecha). */
export function maquetar(documento: Documento, pie: string, medidor: Medidor): Pagina[] {
  const primera: Pagina = { trazos: [] };
  const lienzo: Lienzo = { paginas: [primera], actual: primera, cursor: TECHO };
  encabezado(lienzo, documento, medidor);
  for (const bloque of documento.bloques) {
    if (bloque.tipo === "seccion") seccion(lienzo, bloque.titulo, medidor);
    else if (bloque.tipo === "parrafo") parrafo(lienzo, bloque.texto, bloque.tenue ?? false, medidor);
    else tabla(lienzo, bloque, medidor);
  }

  const piesaneado = sanear(pie, medidor);
  const estiloPie = { fuente: "normal", tamano: TAMANO.pie, tenue: true } as const;
  lienzo.paginas.forEach((pagina, i) => {
    lienzo.actual = pagina;
    const numero = `Página ${i + 1} de ${lienzo.paginas.length}`;
    const tope = PAGINA.margen + TAMANO.pie;
    texto(lienzo, piesaneado, PAGINA.margen, tope, estiloPie);
    const x = PAGINA.ancho - PAGINA.margen - medidor.ancho(numero, "normal", TAMANO.pie);
    texto(lienzo, numero, x, tope, estiloPie);
  });
  return lienzo.paginas;
}
