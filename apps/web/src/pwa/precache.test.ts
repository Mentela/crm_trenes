import { describe, expect, it } from "vitest";
import { codigoDeLaVersion, rutasDePrecache, versionDe } from "./precache.ts";

// Lo que arma el build para el service worker (T1-68): qué guarda la cáscara y con qué versión.

describe("precache del build", () => {
  it("la cáscara lleva el documento, los archivos del build y los públicos; no el worker ni los mapas de fuente", () => {
    const lista = rutasDePrecache([
      "index.html",
      "assets/main-abc.js",
      "assets/main-abc.css",
      "marca/previ-blanco.svg",
      "sw.js",
      "assets/main-abc.js.map",
      "manifest.webmanifest",
      "marca/OFL-previ-sans.txt",
    ]);
    expect(lista).toEqual([
      "/",
      "/assets/main-abc.css",
      "/assets/main-abc.js",
      "/manifest.webmanifest",
      "/marca/OFL-previ-sans.txt",
      "/marca/previ-blanco.svg",
    ]);
  });

  it("la versión sale del contenido: cambia si cambia un archivo y no depende del orden", () => {
    const a = versionDe([
      { nombre: "index.html", contenido: "<html>1</html>" },
      { nombre: "assets/main.js", contenido: "uno" },
    ]);
    const mismoContenidoOtroOrden = versionDe([
      { nombre: "assets/main.js", contenido: "uno" },
      { nombre: "index.html", contenido: "<html>1</html>" },
    ]);
    const otroContenido = versionDe([
      { nombre: "index.html", contenido: "<html>2</html>" },
      { nombre: "assets/main.js", contenido: "uno" },
    ]);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(mismoContenidoOtroOrden).toBe(a);
    expect(otroContenido).not.toBe(a);
    // Mover contenido de un archivo a otro también es otra versión.
    expect(
      versionDe([
        { nombre: "index.html", contenido: "<html>1</html>uno" },
        { nombre: "assets/main.js", contenido: "" },
      ]),
    ).not.toBe(a);
  });

  it("el código que se antepone al worker declara la versión y la lista como datos, sin interpolar texto", () => {
    const codigo = codigoDeLaVersion("abc", ["/", '/assets/a"b.js']);
    const global: { __CRM_PWA__?: unknown } = {};
    new Function("self", codigo)(global);
    expect(global.__CRM_PWA__).toEqual({ version: "abc", archivos: ["/", '/assets/a"b.js'] });
  });
});
