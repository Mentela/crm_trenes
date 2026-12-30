// Asignar un responsable desde antes de un corrimiento que ya está registrado (T1-422; REQ-RED-006). Reglas puras, sin base.
//
// Técnico 24.1.3: correr un tramo cambia los números, no la vía. Una asignación guarda unos km fijos, así que desde ese día
// cubriría otra vía. Contrato 7.2.10.2 y 21.1: el responsable de un tramo decide qué ve un subcontratista. Es la misma
// regla con que se corre un tramo que ya tiene una asignación encima (`cambioDeVia`, T1-434), mirada desde el otro lado.
import { ErrorDeDominio } from "@crm/nucleo";
import { cambioDeVia, type Progresivas, rango } from "./elementosEncima.ts";
import type { ExtensionDeJurisdiccion } from "./jurisdiccion.ts";
import { type Dias, llevarKm, type Numeraciones, porQueNoSeLlevan } from "./numeraciones.ts";
import { primerDiaFueraDeLaConcesion } from "./responsables.ts";
import { type FechaCivil, rigeEn } from "./vigencia.ts";

export type OtraVia = {
  /** El primer día en que cubriría otra vía. */
  desde: FechaCivil;
  /** Las asignaciones con que se carga la misma vía todos los días; vacía si no se puede decir en qué km va. */
  asignaciones: (Progresivas & Dias)[];
};

/** El primer día, dentro de la asignación, en que se corrió un tramo y sus km pasan a ser otra vía; `null` si ninguno. */
export function otraViaAlCorrer(n: Numeraciones, asignacion: ExtensionDeJurisdiccion): OtraVia | null {
  const [desde] = n
    .flatMap((tramo) =>
      tramo.filter((nueva, i) => {
        const antes = tramo[i - 1];
        const alMedio = asignacion.vigenteDesde < nueva.vigenteDesde && rigeEn(asignacion, nueva.vigenteDesde);
        return antes !== undefined && alMedio && cambioDeVia(antes, nueva, asignacion) !== null;
      }),
    )
    .map((v) => v.vigenteDesde)
    .sort();
  if (desde === undefined) return null;
  const llevados = llevarKm(n, asignacion, asignacion.vigenteDesde, asignacion);
  const partes = porQueNoSeLlevan(llevados) === null ? llevados.partes.flatMap((p) => p.dias) : [];
  const tramos = n.flat().map((v) => ({ ...v, ramal: asignacion.ramal }));
  // Si esa vía sale de la concesión más adelante, la asignación llega hasta ahí.
  const asignaciones = partes.flatMap((parte) => {
    const fuera = primerDiaFueraDeLaConcesion({ ...parte, ramal: asignacion.ramal }, tramos);
    if (fuera === null) return [parte];
    return fuera.desde > parte.vigenteDesde ? [{ ...parte, vigenteHasta: fuera.desde }] : [];
  });
  return { desde, asignaciones };
}

const describir = (a: Progresivas & Dias) =>
  `${rango(a)} con \`vigenteDesde\` ${a.vigenteDesde}${a.vigenteHasta ? ` y \`vigenteHasta\` ${a.vigenteHasta}` : ""}`;

/** Los km de la asignación pasan a ser otra vía (422): dice desde qué día y con qué asignaciones se carga. */
export function responsableEnOtraVia(asignacion: ExtensionDeJurisdiccion, { desde, asignaciones }: OtraVia) {
  const cuantas = asignaciones.length > 2 ? `${asignaciones.length} asignaciones` : "dos asignaciones";
  const mensaje =
    `El ${desde} se corrió un tramo del ramal ${asignacion.ramal}, y desde ese día los ${rango(asignacion)} son otra vía ` +
    `que antes. Cargalo en ${cuantas}, una hasta ese día y otra desde ahí` +
    (asignaciones.length > 1
      ? `: ${asignaciones.map(describir).join("; ")}`
      : ", con los km que esa vía tiene desde entonces");
  return new ErrorDeDominio({
    codigo: "responsable-cambia-de-via",
    titulo: "Esos km son otra vía desde que se corrió el tramo",
    estado: 422,
    detalle: mensaje,
    errores: [{ campo: "vigenteHasta", mensaje }],
  });
}
