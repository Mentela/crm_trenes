// Chequeo rápido de un archivo para el hook post-edición del plugin delta4c-dev.
// En Windows el hook corre con cmd.exe y le pasa la ruta entre comillas simples, que cmd no quita:
// por eso se limpian acá antes de llamar a Biome. Aplica el formato y los arreglos seguros, y reporta
// solo lo que queda por corregir a mano.
import { spawnSync } from "node:child_process";

const archivo = (process.argv[2] ?? "").replace(/^'(.*)'$/, "$1");
if (!archivo) process.exit(0);
const r = spawnSync("pnpm", ["exec", "biome", "check", "--write", "--no-errors-on-unmatched", archivo], {
  stdio: "inherit",
  shell: process.platform === "win32",
});
process.exit(r.status ?? 1);
