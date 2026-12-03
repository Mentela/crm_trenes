import { describe, expect, it } from "vitest";
import {
  ALCANCE_INICIAL,
  anchoDeRuta,
  type Coincidencia,
  destinoDeVuelta,
  migasDeRuta,
  recortarMigas,
} from "./migas.ts";

// Las coincidencias imitan lo que devuelve useMatches() de TanStack Router: la raíz, el layout `_app` y las rutas
// anidadas hasta la actual, cada una con lo que declara en `staticData`.
const raiz: Coincidencia = { pathname: "/", params: {}, declaracion: {} };
const app: Coincidencia = { pathname: "/", params: {}, declaracion: {} };
const panorama: Coincidencia = {
  pathname: "/",
  params: {},
  declaracion: { miga: "Panorama", ancho: "completo" },
};
const nombreDeModulo = (params: Record<string, string>) => (params.slug === "sucesos" ? "Sucesos" : undefined);
const modulo: Coincidencia = {
  pathname: "/modulos/sucesos",
  params: { slug: "sucesos" },
  declaracion: { miga: nombreDeModulo },
};
const fichaDeModulo: Coincidencia = { pathname: "/modulos/sucesos/", params: { slug: "sucesos" }, declaracion: {} };
const alta: Coincidencia = {
  pathname: "/modulos/sucesos/nuevo",
  params: { slug: "sucesos" },
  declaracion: { miga: "Nuevo registro" },
};

describe("migas de la cabecera: Alcance › Módulo › Pantalla", () => {
  it("arrancan por el alcance, que lleva al panorama, y terminan en la pantalla actual sin enlace", () => {
    expect(migasDeRuta([raiz, app, modulo, alta])).toEqual([
      { texto: ALCANCE_INICIAL, href: "/" },
      { texto: "Sucesos", href: "/modulos/sucesos" },
      { texto: "Nuevo registro" },
    ]);
  });

  it("en la página índice del módulo, el módulo es el último tramo", () => {
    expect(migasDeRuta([raiz, app, modulo, fichaDeModulo])).toEqual([
      { texto: ALCANCE_INICIAL, href: "/" },
      { texto: "Sucesos" },
    ]);
  });

  it("si la página índice del módulo declara su tramo, reemplaza al del módulo en lugar de repetir el camino", () => {
    const portada: Coincidencia = { ...fichaDeModulo, params: {}, declaracion: { miga: "Listado de sucesos" } };
    expect(migasDeRuta([raiz, app, modulo, portada])).toEqual([
      { texto: ALCANCE_INICIAL, href: "/" },
      { texto: "Listado de sucesos" },
    ]);
  });

  it("en el panorama el alcance no enlaza a la misma página", () => {
    expect(migasDeRuta([raiz, app, panorama])).toEqual([{ texto: ALCANCE_INICIAL }, { texto: "Panorama" }]);
  });

  it("una ruta que no encontró su recurso muestra «Página no encontrada» después del alcance", () => {
    const sinModulo: Coincidencia = { ...modulo, params: { slug: "no-existe" }, noEncontrada: true };
    expect(migasDeRuta([raiz, app, sinModulo])).toEqual([
      { texto: ALCANCE_INICIAL, href: "/" },
      { texto: "Página no encontrada" },
    ]);
  });

  it("usan el alcance que se les pase", () => {
    expect(migasDeRuta([raiz, app, modulo, fichaDeModulo], "Belgrano")[0]).toEqual({ texto: "Belgrano", href: "/" });
  });
});

describe("recorte de migas largas", () => {
  const migas = [
    { texto: "Belgrano", href: "/" },
    { texto: "Sucesos y emergencias", href: "/modulos/sucesos" },
    { texto: "Expedientes", href: "/modulos/sucesos/expedientes" },
    { texto: "SUC-2027-0012", href: "/modulos/sucesos/expedientes/12" },
    { texto: "Medidas correctivas y seguimiento del expediente con un nombre muy largo" },
  ];

  it("se recortan por el medio con «…» y el último tramo nunca se recorta", () => {
    const recortadas = recortarMigas(migas, 3);
    expect(recortadas).toEqual([migas[0], "…", migas[4]]);
    expect(recortadas.at(-1)).toBe(migas.at(-1));
  });

  it("con lugar para cuatro tramos conserva el primero y los dos últimos", () => {
    expect(recortarMigas(migas, 4)).toEqual([migas[0], "…", migas[3], migas[4]]);
  });

  it("si entran todas, no recorta nada", () => {
    expect(recortarMigas(migas, 5)).toEqual(migas);
  });

  it("aun con un máximo absurdo, el último tramo queda entero", () => {
    expect(recortarMigas(migas, 1)).toEqual(["…", migas[4]]);
    expect(recortarMigas(migas.slice(0, 1), 0)).toEqual([migas[0]]);
  });
});

describe("ancho del contenido por ruta", () => {
  it("cada ruta declara lectura o completo y manda la más profunda", () => {
    expect(anchoDeRuta([raiz, app, panorama])).toBe("completo");
    const tablaDelModulo: Coincidencia = { ...alta, declaracion: { miga: "Tabla", ancho: "completo" } };
    const moduloDeLectura: Coincidencia = { ...modulo, declaracion: { ...modulo.declaracion, ancho: "lectura" } };
    expect(anchoDeRuta([raiz, app, moduloDeLectura, tablaDelModulo])).toBe("completo");
  });

  it("sin declaración, el ancho es el de lectura", () => {
    expect(anchoDeRuta([raiz, app, modulo, fichaDeModulo])).toBe("lectura");
  });
});

describe("vuelta atrás en el teléfono", () => {
  it("vuelve al tramo anterior que tiene enlace", () => {
    expect(destinoDeVuelta(migasDeRuta([raiz, app, modulo, alta]))).toEqual({
      texto: "Sucesos",
      href: "/modulos/sucesos",
    });
    expect(destinoDeVuelta(migasDeRuta([raiz, app, modulo, fichaDeModulo]))).toEqual({
      texto: ALCANCE_INICIAL,
      href: "/",
    });
  });

  it("en el panorama no hay a dónde volver", () => {
    expect(destinoDeVuelta(migasDeRuta([raiz, app, panorama]))).toBeUndefined();
  });
});

describe("una página del módulo que cuelga de otra (T1-160)", () => {
  // Así declara el montaje (modulos.ts) el expediente de sucesos: su ruta empieza con la del detalle, `/$id`.
  const detalle = { ruta: "/modulos/sucesos/$id", miga: "Detalle del suceso" };
  const expediente: Coincidencia = {
    pathname: "/modulos/sucesos/BEL-2026-0001/expediente",
    params: { id: "BEL-2026-0001" },
    declaracion: { miga: "Expediente", antecesoras: [detalle] },
  };

  it("suma el tramo de la página padre, enlazado con los parámetros actuales, entre el módulo y la página", () => {
    expect(migasDeRuta([raiz, app, modulo, expediente])).toEqual([
      { texto: ALCANCE_INICIAL, href: "/" },
      { texto: "Sucesos", href: "/modulos/sucesos" },
      { texto: "Detalle del suceso", href: "/modulos/sucesos/BEL-2026-0001" },
      { texto: "Expediente" },
    ]);
  });

  it("la vuelta del teléfono lleva a la página padre, no a la portada del módulo", () => {
    expect(destinoDeVuelta(migasDeRuta([raiz, app, modulo, expediente]))).toEqual({
      texto: "Detalle del suceso",
      href: "/modulos/sucesos/BEL-2026-0001",
    });
  });

  it("codifica los parámetros en el enlace del tramo padre", () => {
    const conEspacio: Coincidencia = { ...expediente, params: { id: "A B/1" } };
    expect(migasDeRuta([raiz, app, modulo, conEspacio])[2]).toEqual({
      texto: "Detalle del suceso",
      href: "/modulos/sucesos/A%20B%2F1",
    });
  });

  it("si el tramo padre depende de los parámetros, se resuelve con los actuales; si no da texto, se omite", () => {
    const conFuncion: Coincidencia = {
      ...expediente,
      declaracion: { miga: "Expediente", antecesoras: [{ ...detalle, miga: (p) => `Suceso ${p.id}` }] },
    };
    expect(migasDeRuta([raiz, app, modulo, conFuncion]).map((m) => m.texto)).toEqual([
      ALCANCE_INICIAL,
      "Sucesos",
      "Suceso BEL-2026-0001",
      "Expediente",
    ]);
    const sinTexto: Coincidencia = {
      ...expediente,
      declaracion: { miga: "Expediente", antecesoras: [{ ...detalle, miga: () => undefined }] },
    };
    expect(migasDeRuta([raiz, app, modulo, sinTexto])).toEqual([
      { texto: ALCANCE_INICIAL, href: "/" },
      { texto: "Sucesos", href: "/modulos/sucesos" },
      { texto: "Expediente" },
    ]);
    expect(destinoDeVuelta(migasDeRuta([raiz, app, modulo, sinTexto]))?.href).toBe("/modulos/sucesos");
  });

  it("si falta un parámetro de la ruta padre, el tramo se omite en lugar de enlazar a una dirección rota", () => {
    const sinParametro: Coincidencia = { ...expediente, params: {} };
    expect(migasDeRuta([raiz, app, modulo, sinParametro]).map((m) => m.texto)).toEqual([
      ALCANCE_INICIAL,
      "Sucesos",
      "Expediente",
    ]);
  });

  it("varias generaciones se suman en orden, de la más cercana al módulo a la más cercana a la página", () => {
    const nieta: Coincidencia = {
      pathname: "/modulos/sucesos/7/expediente/evidencias",
      params: { id: "7" },
      declaracion: {
        miga: "Evidencias",
        antecesoras: [detalle, { ruta: "/modulos/sucesos/$id/expediente", miga: "Expediente" }],
      },
    };
    expect(migasDeRuta([raiz, app, modulo, nieta])).toEqual([
      { texto: ALCANCE_INICIAL, href: "/" },
      { texto: "Sucesos", href: "/modulos/sucesos" },
      { texto: "Detalle del suceso", href: "/modulos/sucesos/7" },
      { texto: "Expediente", href: "/modulos/sucesos/7/expediente" },
      { texto: "Evidencias" },
    ]);
  });
});
