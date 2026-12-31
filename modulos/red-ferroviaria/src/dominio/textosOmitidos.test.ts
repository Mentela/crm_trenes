import { describe, expect, it } from "vitest";
import { controlDeMotivos } from "./textosOmitidos.ts";

describe("cuánto cuesta controlar los motivos de un acta", () => {
  /** 500 textos y uno de 200 letras sin espacios; 500 motivos de 1.000 letras, de a una por palabra. */
  const LETRAS = 500;
  const textos = (largo: string) => [largo, ...Array.from({ length: 499 }, (_, i) => `Persona ${i + 1000}`)];
  const comparar = (largo: string, palabra: (i: number) => string) => {
    const control = controlDeMotivos(textos(largo));
    const alArmar = control.comparaciones();
    const motivo = Array.from({ length: LETRAS }, (_, i) => palabra(i)).join(" ");
    expect(control.repite(motivo)).toBe(false);
    return { alArmar, porMotivo: control.comparaciones() - alArmar };
  };

  it("REQ-RED-022: unas palabras de una letra no se unen más allá de lo que se busca, por largo que sea un texto omitido", () => {
    // Uniéndolas hasta el largo del texto serían 200 por cada una: 100.000 por motivo.
    const { alArmar, porMotivo } = comparar("abcdefghij".repeat(20), (i) => "xyzwv"[i % 5] as string);
    expect(porMotivo).toBeLessThanOrEqual(10 * LETRAS);
    // Armar lo que se busca también crece con lo escrito, no con el producto de los textos.
    expect(alArmar).toBeLessThan(500 * 200 * 10);
  });

  it("REQ-RED-022: ni aunque empiecen como el texto: se deja de unir donde ya no puede ser él", () => {
    const { porMotivo } = comparar("abcdefghij".repeat(20), (i) => "abcde"[i % 5] as string);
    expect(porMotivo).toBeLessThanOrEqual(15 * LETRAS);
  });

  it("REQ-RED-022: una palabra cortada en letras se sigue encontrando", () => {
    expect(controlDeMotivos(textos("Parada de Juan Carlos Pérez")).repite("Era J u a n, de apellido P-é-r-e-z")).toBe(
      true,
    );
  });
});
