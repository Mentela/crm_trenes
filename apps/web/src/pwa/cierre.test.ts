import type { ColaSinConexion, EntradaDeCola, UsuarioWeb } from "@crm/ui";
import { describe, expect, it, vi } from "vitest";
import { preguntaDeCierre, puedeCerrarSesion } from "./cierre.ts";

// Cerrar la sesión a propósito con envíos sin conexión pendientes (T1-68 con la cola de T1-57): se pregunta con la
// cantidad y, si confirma, se descartan; si no, la sesión sigue abierta.

const usuario = { id: "u-1" } as UsuarioWeb;

function colaCon(pendientes: number) {
  const entradas = Array.from({ length: pendientes }, (_, i) => ({ clave: `c${i}` })) as EntradaDeCola[];
  return {
    entradasDe: vi.fn(async () => entradas),
    descartarDe: vi.fn(async () => entradas.length),
  } as unknown as ColaSinConexion & { descartarDe: ReturnType<typeof vi.fn> };
}

describe("cierre de sesión con la cola sin conexión", () => {
  it("la pregunta dice cuántos envíos se pierden, en singular o plural", () => {
    expect(preguntaDeCierre(1)).toBe(
      "Hay 1 envío guardado sin conexión que todavía no llegó al servidor. Si cerrás la sesión, se descarta. ¿Cerrar igual?",
    );
    expect(preguntaDeCierre(3)).toContain("Hay 3 envíos guardados sin conexión que todavía no llegaron al servidor.");
  });

  it("sin pendientes cierra sin preguntar", async () => {
    const confirmar = vi.fn(() => true);
    await expect(puedeCerrarSesion(usuario, { cola: colaCon(0), confirmar })).resolves.toBe(true);
    expect(confirmar).not.toHaveBeenCalled();
  });

  it("con pendientes pregunta; si no confirma, no cierra ni descarta nada", async () => {
    const cola = colaCon(2);
    const confirmar = vi.fn(() => false);
    await expect(puedeCerrarSesion(usuario, { cola, confirmar })).resolves.toBe(false);
    expect(confirmar).toHaveBeenCalledWith(preguntaDeCierre(2));
    expect(cola.descartarDe).not.toHaveBeenCalled();
  });

  it("con pendientes y confirmación, los descarta y cierra", async () => {
    const cola = colaCon(2);
    await expect(puedeCerrarSesion(usuario, { cola, confirmar: () => true })).resolves.toBe(true);
    expect(cola.descartarDe).toHaveBeenCalledWith(usuario);
  });

  it("si la cola no se puede leer (IndexedDB bloqueado), cierra igual: no hay nada que perder a la vista", async () => {
    const cola = { entradasDe: async () => Promise.reject(new Error("bloqueado")) } as unknown as ColaSinConexion;
    await expect(puedeCerrarSesion(usuario, { cola, confirmar: () => false })).resolves.toBe(true);
  });
});
