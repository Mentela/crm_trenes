// Comparación de textos para los buscadores de la web (selector de alcance, menú de comandos): sin tildes ni
// mayúsculas, como se escribe apurado (docs/diseno/layout-panel.md §3: «tráfico» = «trafico»).

/** Minúsculas y sin tildes: «Martín» = «martin». */
export const normalizar = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("es-AR");

/** Las palabras de una consulta, normalizadas y sin vacíos. */
export const palabrasDe = (consulta: string) => normalizar(consulta).split(/\s+/).filter(Boolean);

/** El texto contiene cada palabra de la consulta, sin mirar tildes ni mayúsculas. Sin consulta, coincide. */
export function coincide(texto: string, consulta: string): boolean {
  const normalizado = normalizar(texto);
  return palabrasDe(consulta).every((p) => normalizado.includes(p));
}
