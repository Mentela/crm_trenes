// Motivos para tratar un suceso como hecho relevante, migrados de la demo (motivosHechoRelevante de domain/reglas.ts).
// Contrato 24.3.1: hecho relevante es lo que pueda afectar significativamente la continuidad del servicio, la
// seguridad operacional, el contrato o la conservación de los bienes. Es una sugerencia: el reloj de 24 h corre hasta
// que alguien lo descarta con fundamento (REQ-SUC-006, lo cuenta el dominio de relojes).
import { ErrorDeDominio } from "@crm/nucleo";
import { type Categoria, type Gravedad, heridos, type Victimas } from "./catalogos.ts";

export type EntradaDeHechoRelevante = {
  categoria: Categoria;
  gravedad: Gravedad;
  victimas: Victimas;
  interrumpe: boolean;
  afectaViaPrincipal: boolean | null;
};

export function motivosDeHechoRelevante(s: EntradaDeHechoRelevante): string[] {
  const motivos: string[] = [];
  if (s.victimas.fatales > 0) motivos.push("Víctimas fatales");
  if (s.gravedad === "accidente_grave") motivos.push("Accidente grave");
  if (heridos(s.victimas) > 0) motivos.push("Personas heridas");
  // Continuidad del servicio: solo cuenta la interrupción de la vía principal (dato 6 del aviso).
  if (s.interrumpe && s.afectaViaPrincipal === true) motivos.push("Interrupción de la vía principal");
  if (s.categoria === "incendio_derrame") motivos.push("Incendio o derrame");
  if (s.gravedad === "incidente_grave") motivos.push("Incidente grave de seguridad");
  return motivos;
}

/** Lo mínimo que dice un fundamento: un descarte sin razones no cuenta (contrato 24.3.1, REQ-SUC-006). */
export const LARGO_MINIMO_DEL_FUNDAMENTO = 20;

/**
 * Contrato 24.3.1: el reloj del hecho relevante corre hasta que alguien lo descarta con fundamento («Interpretación:
 * validar con el asesor»). El fundamento queda guardado sin poder cambiarse y la auditoría lo referencia.
 */
export function validarDescarteDeHechoRelevante(fundamento: string): string {
  const limpio = fundamento?.trim() ?? "";
  if (limpio.length < LARGO_MINIMO_DEL_FUNDAMENTO) {
    throw new ErrorDeDominio({
      codigo: "descarte-sin-fundamento",
      titulo: "Descartar el hecho relevante exige un fundamento",
      errores: [
        {
          campo: "fundamento",
          mensaje: `Explicá por qué no afecta significativamente el servicio, la seguridad, el contrato o los bienes (al menos ${LARGO_MINIMO_DEL_FUNDAMENTO} caracteres)`,
        },
      ],
    });
  }
  return limpio;
}
