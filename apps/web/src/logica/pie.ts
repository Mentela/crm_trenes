// Texto del pie de las pantallas. La etapa de construcción es dato para quien desarrolla: fuera del modo desarrollo
// (la web que ven la concesión y la CNRT) el pie dice solo el nombre del sistema.

const NOMBRE = "CRM ferroviario";

/** El texto del pie; `desarrollo` es `import.meta.env.DEV`. */
export function textoDelPie(desarrollo: boolean): string {
  return desarrollo ? `${NOMBRE} · en construcción, etapa 0` : NOMBRE;
}
