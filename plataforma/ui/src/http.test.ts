import { describe, expect, it, vi } from "vitest";
import { conectarSesion, crearClienteHttp, ErrorDeApi, esRutaDeLaApi, pedir } from "./http.ts";

type Llamada = { ruta: string; autorizacion: string | null; accept: string | null };

/** Un fetch de prueba que responde según el token que recibe y anota cada llamada. */
function servidor(responder: (autorizacion: string | null) => number) {
  const llamadas: Llamada[] = [];
  const fetch = vi.fn(async (ruta: string | URL | Request, init?: RequestInit) => {
    const encabezados = new Headers(init?.headers);
    const autorizacion = encabezados.get("authorization");
    llamadas.push({ ruta: String(ruta), autorizacion, accept: encabezados.get("accept") });
    const estado = responder(autorizacion);
    return new Response(estado === 200 ? JSON.stringify({ estado: "ok" }) : "{}", { status: estado });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, llamadas };
}

function sesion(tokens: (string | null)[], renovacion = true) {
  let i = 0;
  return {
    token: vi.fn(() => tokens[Math.min(i, tokens.length - 1)] ?? null),
    renovar: vi.fn(async () => {
      i += 1;
      return renovacion;
    }),
    alVencer: vi.fn(),
  };
}

describe("cliente HTTP de la API", () => {
  it("adjunta el token de acceso de la sesión como Bearer y pide JSON", async () => {
    const { fetch, llamadas } = servidor(() => 200);
    const pedir = crearClienteHttp({ ...sesion(["tok-1"]), fetch });
    const respuesta = await pedir("/api/salud");
    expect(respuesta.status).toBe(200);
    expect(llamadas).toEqual([{ ruta: "/api/salud", autorizacion: "Bearer tok-1", accept: "application/json" }]);
  });

  it("sin sesión no inventa un encabezado de autorización", async () => {
    const { fetch, llamadas } = servidor(() => 200);
    await crearClienteHttp({ ...sesion([null]), fetch })("/api/salud");
    expect(llamadas[0]?.autorizacion).toBeNull();
  });

  it("adjunta el token solo a rutas del mismo origen bajo /api/: nunca a otro origen ni fuera de la API", async () => {
    const { fetch, llamadas } = servidor(() => 200);
    const pedir = crearClienteHttp({ ...sesion(["tok-1"]), fetch, origen: "https://crm.example" });
    for (const ruta of [
      "/api/salud",
      "https://crm.example/api/salud",
      "https://otro.example/api/salud",
      "//otro.example/api/salud",
      "http://crm.example/api/salud",
      "/apis/salud",
      "/api",
      "/api/../marca/previ.svg",
      "/%61pi/salud",
    ]) {
      await pedir(ruta);
    }
    expect(llamadas.map((l) => [l.ruta, l.autorizacion])).toEqual([
      ["/api/salud", "Bearer tok-1"],
      ["https://crm.example/api/salud", "Bearer tok-1"],
      ["https://otro.example/api/salud", null],
      ["//otro.example/api/salud", null],
      ["http://crm.example/api/salud", null],
      ["/apis/salud", null],
      ["/api", null],
      ["/api/../marca/previ.svg", null],
      ["/%61pi/salud", null],
    ]);
  });

  it("un 401 de otro origen no renueva el token ni da la sesión por vencida", async () => {
    const { fetch, llamadas } = servidor(() => 401);
    const s = sesion(["tok-1"]);
    const respuesta = await crearClienteHttp({ ...s, fetch, origen: "https://crm.example" })("https://otro.example/x");
    expect(respuesta.status).toBe(401);
    expect(llamadas).toEqual([{ ruta: "https://otro.example/x", autorizacion: null, accept: "application/json" }]);
    expect(s.renovar).not.toHaveBeenCalled();
    expect(s.alVencer).not.toHaveBeenCalled();
  });

  it("ante un 401 renueva el token una vez y repite el pedido con el token nuevo", async () => {
    const { fetch, llamadas } = servidor((a) => (a === "Bearer tok-2" ? 200 : 401));
    const s = sesion(["tok-1", "tok-2"]);
    const respuesta = await crearClienteHttp({ ...s, fetch })("/api/salud");
    expect(respuesta.status).toBe(200);
    expect(llamadas.map((l) => l.autorizacion)).toEqual(["Bearer tok-1", "Bearer tok-2"]);
    expect(s.renovar).toHaveBeenCalledTimes(1);
    expect(s.alVencer).not.toHaveBeenCalled();
  });

  it("si no puede renovar, da la sesión por vencida y devuelve el 401", async () => {
    const { fetch, llamadas } = servidor(() => 401);
    const s = sesion(["tok-1"], false);
    const respuesta = await crearClienteHttp({ ...s, fetch })("/api/salud");
    expect(respuesta.status).toBe(401);
    expect(llamadas).toHaveLength(1);
    expect(s.alVencer).toHaveBeenCalledTimes(1);
  });

  it("si el token renovado también recibe 401, da la sesión por vencida sin reintentar en bucle", async () => {
    const { fetch, llamadas } = servidor(() => 401);
    const s = sesion(["tok-1", "tok-2"]);
    const respuesta = await crearClienteHttp({ ...s, fetch })("/api/salud");
    expect(respuesta.status).toBe(401);
    expect(llamadas).toHaveLength(2);
    expect(s.alVencer).toHaveBeenCalledTimes(1);
  });

  it("un 401 sin haber mandado token no es una sesión vencida", async () => {
    const { fetch } = servidor(() => 401);
    const s = sesion([null]);
    expect((await crearClienteHttp({ ...s, fetch })("/api/salud")).status).toBe(401);
    expect(s.renovar).not.toHaveBeenCalled();
    expect(s.alVencer).not.toHaveBeenCalled();
  });

  it("una ruta que no se puede leer como URL no es de la API", () => {
    expect(esRutaDeLaApi("http://[::1", "https://crm.example/")).toBe(false);
    expect(esRutaDeLaApi("/api/salud", "https://crm.example/modulos")).toBe(true);
  });

  it("ErrorDeApi lleva el estado HTTP y el mensaje", () => {
    const error = new ErrorDeApi(503, "La API respondió 503");
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ name: "ErrorDeApi", estado: 503, message: "La API respondió 503" });
  });
});

describe("pedir, con la sesión conectada", () => {
  it("sin sesión conectada pide sin token; conectada, adjunta el de la sesión", async () => {
    const original = globalThis.fetch;
    const { fetch, llamadas } = servidor(() => 200);
    globalThis.fetch = fetch;
    try {
      await pedir("/api/salud");
      conectarSesion(sesion(["tok-conectado"]));
      await pedir("/api/salud");
    } finally {
      globalThis.fetch = original;
      conectarSesion({ token: () => null, renovar: async () => false, alVencer: () => {} });
    }
    expect(llamadas.map((l) => l.autorizacion)).toEqual([null, "Bearer tok-conectado"]);
  });
});
