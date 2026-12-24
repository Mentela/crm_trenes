// `pnpm --filter @crm/datos-de-prueba cargar [--referencia 2026-12-22T12:00:00-03:00] [--semilla crm]`
import { parseArgs } from "node:util";
import { cargar, type Resumen } from "./cargar.ts";
import { NegativaDeCarga } from "./entorno.ts";

function mostrar(resumen: Resumen) {
  const grupo = (titulo: string, cuenta: Record<string, number>) =>
    console.log(
      `  ${titulo}: ${Object.entries(cuenta)
        .map(([clave, n]) => `${clave} ${n}`)
        .join(", ")}`,
    );
  console.log(`Datos de prueba cargados, con referencia ${resumen.referencia.toISOString()}`);
  console.log(`  Sucesos: ${resumen.registrados} registrados ahora, ${resumen.existentes} de una carga anterior`);
  grupo("Por línea", resumen.porLinea);
  grupo("Por estado", resumen.porEstado);
  grupo("Por gravedad", resumen.porGravedad);
  grupo("Hecho relevante (24 h)", resumen.hechoRelevante);
  console.log(`  Red ferroviaria: ${resumen.ramales} ramales. El módulo no tiene rutas para cargarla (ver README)`);
  for (const [modulo, { cuenta }] of Object.entries(resumen.modulos))
    if (Object.keys(cuenta).length) grupo(modulo, cuenta);
  console.log("  Sin cargar (ver README):");
  for (const { pendientes } of Object.values(resumen.modulos)) for (const p of pendientes) console.log(`    - ${p}`);
}

const { values } = parseArgs({ options: { referencia: { type: "string" }, semilla: { type: "string" } } });
const referencia = values.referencia === undefined ? undefined : new Date(values.referencia);
try {
  if (referencia && Number.isNaN(referencia.getTime())) {
    throw new NegativaDeCarga(["--referencia no es una fecha ISO 8601 válida"]);
  }
  mostrar(
    await cargar({
      entorno: process.env,
      ...(referencia ? { referencia } : {}),
      ...(values.semilla ? { semilla: values.semilla } : {}),
    }),
  );
} catch (error) {
  console.error(error instanceof NegativaDeCarga ? error.message : error);
  process.exitCode = 1;
}
