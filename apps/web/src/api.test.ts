import { CODIGO_ROL_RESERVADO_NO_HABILITADO, ErrorDeApi } from "@crm/ui";
import { crearClienteHttp } from "@crm/ui/sesion";
import { describe, expect, it, vi } from "vitest";
import { obtenerRamales, obtenerSalud } from "./api.ts";
import { ErrorDeRolNoHabilitado, esRolNoHabilitado } from "./logica/errores.ts";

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

describe("ramales de la red (T1-63)", () => {
  const RED = { lineas: [{ codigo: "belgrano", nombre: "Belgrano", ramales: [{ id: "C3", nombre: "C3" }] }] };

  it("obtenerRamales pide GET /api/red/ramales con el token y devuelve las líneas con sus ramales", async () => {
    const pedidos: Request[] = [];
    const fetch = vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
      pedidos.push(new Request(new URL(String(entrada), "http://crm.invalid"), init));
      return new Response(JSON.stringify(RED), { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    await expect(obtenerRamales(undefined, crearClienteHttp({ ...sesion, fetch }))).resolves.toEqual(RED);
    expect(pedidos.map((p) => [p.method, new URL(p.url).pathname, p.headers.get("authorization")])).toEqual([
      ["GET", "/api/red/ramales", "Bearer t"],
    ]);
  });

  it("un estado de error es un ErrorDeApi con ese estado, y una red caída un ErrorDeApi con estado 0", async () => {
    await expect(
      obtenerRamales(undefined, crearClienteHttp({ ...sesion, fetch: servidor(403) })),
    ).rejects.toMatchObject({ estado: 403 });
    const caida = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    const error = await obtenerRamales(undefined, crearClienteHttp({ ...sesion, fetch: caida })).catch((e) => e);
    expect(error).toBeInstanceOf(ErrorDeApi);
    expect(error).toMatchObject({ estado: 0 });
  });

  it("una respuesta 200 sin la lista de líneas es un error de la API", async () => {
    await expect(
      obtenerRamales(undefined, crearClienteHttp({ ...sesion, fetch: servidor(200, { ramales: [] }) })),
    ).rejects.toThrow("La API respondió algo inesperado");
  });
});

describe("403 rol-reservado-no-habilitado (T1-138)", () => {
  /** Un fetch de prueba que responde un 403 problem+json con ese código. */
  const prohibido = (codigo: string) =>
    vi.fn(
      async () =>
        new Response(JSON.stringify({ title: "Prohibido", status: 403, codigo }), {
          status: 403,
          headers: { "content-type": "application/problem+json" },
        }),
    ) as unknown as typeof fetch;

  it("la salud y los ramales lo distinguen con ErrorDeRolNoHabilitado, que sigue siendo un ErrorDeApi 403", async () => {
    for (const consulta of [obtenerSalud, obtenerRamales]) {
      const cliente = crearClienteHttp({ ...sesion, fetch: prohibido(CODIGO_ROL_RESERVADO_NO_HABILITADO) });
      const error: unknown = await consulta(undefined, cliente).catch((e) => e);
      expect(error).toBeInstanceOf(ErrorDeRolNoHabilitado);
      expect(error).toBeInstanceOf(ErrorDeApi);
      expect(error).toMatchObject({ estado: 403 });
      expect(esRolNoHabilitado(error)).toBe(true);
    }
  });

  it("otro 403, un 401 o un error suelto no son el rol reservado no habilitado", async () => {
    for (const consulta of [obtenerSalud, obtenerRamales]) {
      const cliente = crearClienteHttp({ ...sesion, fetch: prohibido("sin-permiso") });
      const error: unknown = await consulta(undefined, cliente).catch((e) => e);
      expect(error).toMatchObject({ estado: 403 });
      expect(esRolNoHabilitado(error)).toBe(false);
    }
    expect(esRolNoHabilitado(new ErrorDeApi(401, "x"))).toBe(false);
    expect(esRolNoHabilitado(new ErrorDeApi(403, "x"))).toBe(false);
    expect(esRolNoHabilitado(new TypeError("Failed to fetch"))).toBe(false);
  });
});
