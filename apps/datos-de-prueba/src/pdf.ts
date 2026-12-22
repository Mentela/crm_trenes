import { PREFIJO } from "./ficticios.ts";

const LINEA = 80;

/** Texto de un PDF: sin paréntesis ni barras sueltas, que abren y cierran cadenas. */
const escapar = (linea: string) => linea.replace(/[\\()]/g, (c) => `\\${c}`);

function renglones(contenido: string): string[] {
  const lineas: string[] = [""];
  for (const palabra of contenido.split(/\s+/)) {
    const actual = lineas.at(-1) ?? "";
    if (actual && actual.length + palabra.length >= LINEA) lineas.push(palabra);
    else lineas[lineas.length - 1] = actual ? `${actual} ${palabra}` : palabra;
  }
  return lineas;
}

/** Un PDF de una página que empieza con «DATO DE PRUEBA». El mismo contenido da los mismos bytes. */
export function crearPdf(contenido: string): Buffer {
  const lineas = [PREFIJO, "Documento ficticio, sin ningún valor.", "", ...renglones(contenido)];
  const pagina = `BT /F1 14 Tf 18 TL 56 780 Td\n${lineas.map((l) => `(${escapar(l)}) Tj T*`).join("\n")}\nET`;
  const objetos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${pagina.length} >>\nstream\n${pagina}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  let salida = "%PDF-1.4\n";
  const posiciones = objetos.map((objeto, i) => {
    const posicion = salida.length;
    salida += `${i + 1} 0 obj\n${objeto}\nendobj\n`;
    return posicion;
  });
  const tabla = salida.length;
  salida += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  salida += posiciones.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("");
  salida += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${tabla}\n%%EOF\n`;
  // Un byte por carácter: las posiciones de la tabla se cuentan en bytes.
  return Buffer.from(salida, "latin1");
}
