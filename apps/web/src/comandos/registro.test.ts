import { afterEach, describe, expect, it } from "vitest";
import type { Comando } from "./comandos.ts";
import { comandosRegistrados, registrarComandos, suscribirRegistro } from "./registro.ts";

// Registro abierto de acciones (T0-34): cada módulo suma las suyas («Nuevo suceso») sin tocar el menú.

const quitar: (() => void)[] = [];
afterEach(() => {
  for (const q of quitar.splice(0)) q();
});

const nuevoSuceso: Comando = { id: "nuevo-suceso", grupo: "acciones", titulo: "Nuevo suceso", escritura: true };

describe("registro de comandos de los módulos", () => {
  it("un módulo registra sus acciones, que reciben el contexto, y las quita al desregistrarse", () => {
    quitar.push(registrarComandos("sucesos", ({ ruta }) => (ruta.startsWith("/modulos/sucesos") ? [nuevoSuceso] : [])));
    expect(comandosRegistrados({ ruta: "/modulos/sucesos" })).toEqual([{ ...nuevoSuceso, id: "sucesos:nuevo-suceso" }]);
    expect(comandosRegistrados({ ruta: "/" })).toEqual([]);
    quitar.pop()?.();
    expect(comandosRegistrados({ ruta: "/modulos/sucesos" })).toEqual([]);
  });

  it("los ids quedan prefijados por módulo: dos módulos no se pisan", () => {
    quitar.push(registrarComandos("sucesos", () => [nuevoSuceso]));
    quitar.push(registrarComandos("boletines", () => [{ ...nuevoSuceso, titulo: "Nuevo boletín" }]));
    expect(comandosRegistrados({ ruta: "/" }).map((c) => c.id)).toEqual([
      "sucesos:nuevo-suceso",
      "boletines:nuevo-suceso",
    ]);
  });

  it("avisa a quien escucha cuando cambia el registro", () => {
    let avisos = 0;
    const dejar = suscribirRegistro(() => avisos++);
    quitar.push(registrarComandos("sucesos", () => [nuevoSuceso]));
    quitar.pop()?.();
    dejar();
    quitar.push(registrarComandos("sucesos", () => [nuevoSuceso]));
    expect(avisos).toBe(2);
  });
});
