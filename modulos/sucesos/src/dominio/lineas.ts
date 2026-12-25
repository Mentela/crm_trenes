// Las líneas de la concesión, con el nombre que va en lo que se presenta a la CNRT (T1-72). Red ferroviaria tiene la misma
// lista (`LINEAS_DE_LA_CONCESION`), pero no la publica en sus contratos ni en `ConsultasDeRed`, y la de `@crm/ui` es de las
// pantallas: `web/lineas.test.ts` comprueba que esta coincida con ella.

export type LineaDeLaConcesion = { id: string; nombre: string };

/** Licitación 504/2-0004-LPU26: las tres líneas, con el identificador que usan los permisos y la red. */
export const LINEAS_DE_LA_CONCESION: readonly LineaDeLaConcesion[] = [
  { id: "belgrano", nombre: "Belgrano" },
  { id: "san-martin", nombre: "San Martín" },
  { id: "urquiza", nombre: "Urquiza" },
];

export const lineaDeLaConcesion = (id: string): LineaDeLaConcesion | undefined =>
  LINEAS_DE_LA_CONCESION.find((l) => l.id === id);
