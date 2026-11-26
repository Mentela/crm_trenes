import { ErrorDeApi } from "@crm/ui";
import { crearClienteHttp } from "@crm/ui/sesion";
import { describe, expect, it, vi } from "vitest";
import { obtenerSalud } from "./api.ts";

// El cliente HTTP (token solo a la API del mismo origen, renovación ante un 401) es de @crm/ui y se prueba allá
// (plataforma/ui/src/http.test.ts). Acá, la consulta propia del shell.

/** Un fetch de prueba que responde siempre con el mismo estado. */
function servidor(estado: number, cuerpo: unknown = { estado: "ok" }) {
  return vi.fn(
    async () => new Response(estado === 200 ? JSON.stringify(cuerpo) : "{}", { status: estado }),
  ) as unknown as typeof fetch;
}

const sesion = { token: () => "t", renovar: async () => false, alVencer: () => {} };

describe("salud de la API", () => {
  it("obtenerSalud usa el cliente indicado y traduce un error en ErrorDeApi", async () => {
    await expect(obtenerSalud(undefined, crearClienteHttp({ ...sesion, fetch: servidor(200) }))).resolves.toEqual({
      estado: "ok",
    });
    await expect(obtenerSalud(undefined, crearClienteHttp({ ...sesion, fetch: servidor(503) }))).rejects.toBeInstanceOf(
      ErrorDeApi,
    );
  });

  it("una respuesta 200 que no es la salud esperada también es un error de la API", async () => {
    await expect(
      obtenerSalud(undefined, crearClienteHttp({ ...sesion, fetch: servidor(200, { estado: "degradado" }) })),
    ).rejects.toThrow("La API respondió algo inesperado");
  });
});
