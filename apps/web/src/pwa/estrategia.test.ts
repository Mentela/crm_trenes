import { describe, expect, it } from "vitest";
import { esCacheDeLaCascara, estrategiaPara, nombreDeCache } from "./estrategia.ts";

// Qué hace el service worker con cada pedido (T1-68, ADR 0005): la cáscara sale de la caché de su versión, los
// pedidos a la API van siempre a la red y lo ajeno no lo toca.

const ORIGEN = "https://crm.example";
const pedido = (ruta: string, extra: { method?: string; mode?: string } = {}) => ({
  url: ruta.startsWith("http") ? ruta : `${ORIGEN}${ruta}`,
  method: extra.method ?? "GET",
  mode: extra.mode ?? "cors",
});

describe("estrategia del service worker", () => {
  it("los pedidos a la API nunca se sirven desde la caché, sea cual sea el método o el modo", () => {
    for (const ruta of ["/api/salud", "/api", "/api/", "/api/sucesos?pagina=2", "/api/../api/salud"]) {
      expect(estrategiaPara(pedido(ruta), ORIGEN)).toBe("red");
      expect(estrategiaPara(pedido(ruta, { mode: "navigate" }), ORIGEN)).toBe("red");
    }
    expect(estrategiaPara(pedido("/api/sucesos", { method: "POST" }), ORIGEN)).toBe("red");
  });

  it("una navegación dentro del sitio abre la cáscara de la versión instalada", () => {
    expect(estrategiaPara(pedido("/", { mode: "navigate" }), ORIGEN)).toBe("cascara");
    expect(estrategiaPara(pedido("/modulos/sucesos/123", { mode: "navigate" }), ORIGEN)).toBe("cascara");
    // Una ruta que solo empieza con «api» no es la API.
    expect(estrategiaPara(pedido("/apis-de-terceros", { mode: "navigate" }), ORIGEN)).toBe("cascara");
  });

  it("los archivos del sitio salen de la caché de la versión (si no están, de la red)", () => {
    expect(estrategiaPara(pedido("/assets/main-abc123.js"), ORIGEN)).toBe("estatico");
    expect(estrategiaPara(pedido("/marca/previ-blanco.svg"), ORIGEN)).toBe("estatico");
    expect(estrategiaPara(pedido("/manifest.webmanifest"), ORIGEN)).toBe("estatico");
  });

  it("lo que no es GET o sale a otro origen (Keycloak, mapas) va directo a la red", () => {
    expect(estrategiaPara(pedido("/assets/main.js", { method: "POST" }), ORIGEN)).toBe("red");
    expect(estrategiaPara(pedido("/", { method: "HEAD", mode: "navigate" }), ORIGEN)).toBe("red");
    expect(
      estrategiaPara(
        pedido("http://localhost:8080/realms/crm/protocol/openid-connect/auth", { mode: "navigate" }),
        ORIGEN,
      ),
    ).toBe("red");
    expect(estrategiaPara(pedido("https://crm.example.evil.test/assets/main.js"), ORIGEN)).toBe("red");
  });
});

describe("nombre de la caché", () => {
  it("cada versión tiene su propia caché: la anterior sigue entera hasta que se activa la nueva", () => {
    expect(nombreDeCache("abc123")).toBe("crm-cascara-abc123");
    expect(nombreDeCache("def456")).not.toBe(nombreDeCache("abc123"));
    expect(esCacheDeLaCascara(nombreDeCache("abc123"))).toBe(true);
    expect(esCacheDeLaCascara("otra-cosa")).toBe(false);
  });
});
