// Genera la matriz de cumplimiento del técnico 9.2 y 9.3 (REQ-TRA-002) desde plan/requisitos y la escribe en Markdown
// por la salida estándar: `pnpm --filter @crm/trafico matriz > matriz.md`. Se genera cada vez: los estados cambian
// a medida que avanzan las tareas, así que no se guarda una copia en el repo.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { matrizDeCumplimiento, matrizEnMarkdown, requisitosDe } from "./dominio/matriz.ts";

const carpeta = path.resolve(import.meta.dirname, "../../../plan/requisitos");
const archivos = (await readdir(carpeta)).filter((a) => /^[A-Z]{2,4}\.md$/.test(a)).sort();
const requisitos = (
  await Promise.all(archivos.map(async (a) => requisitosDe(await readFile(path.join(carpeta, a), "utf8"), a)))
).flat();
process.stdout.write(matrizEnMarkdown(matrizDeCumplimiento(requisitos)));
