import { describe, expect, it } from "vitest";
import { AccesoDeSoloLectura, exigirEscritura } from "./guardas.ts";
import type { UsuarioWeb } from "./usuario.ts";

const concesionario: UsuarioWeb = {
  id: "1",
  nombre: "Centro de Control",
  empresa: "concesionaria",
  roles: ["concesionario"],
};
const cnrt: UsuarioWeb = { id: "4", nombre: "Inspección CNRT", empresa: "cnrt", roles: ["cnrt"] };

function capturar(fn: () => void): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("guarda por rol", () => {
  it("REQ-PLA-006: una ruta de escritura rechaza a la CNRT con un error de solo lectura", () => {
    expect(capturar(() => exigirEscritura(cnrt))).toBeInstanceOf(AccesoDeSoloLectura);
    expect(capturar(() => exigirEscritura(null))).toBeInstanceOf(AccesoDeSoloLectura);
    expect(() => exigirEscritura(concesionario)).not.toThrow();
  });

  it("el error de solo lectura se reconoce por su nombre", () => {
    const error = new AccesoDeSoloLectura();
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("AccesoDeSoloLectura");
  });
});
