// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { type DescriptorDePagina, definirPaginas, migaDePagina, type PropsDePagina, puedeVerPagina } from "./pagina.ts";
import type { UsuarioWeb } from "./sesion/usuario.ts";

afterEach(cleanup);

function Listado() {
  return <h1>Sucesos</h1>;
}

function Ficha({ params }: PropsDePagina) {
  return <h1>Suceso {params.id}</h1>;
}

const listado: DescriptorDePagina = {
  ruta: "/",
  miga: "Sucesos",
  ancho: "completo",
  permiso: "leer",
  componente: async () => ({ default: Listado }),
};
const alta: DescriptorDePagina = {
  ruta: "/nuevo",
  miga: "Nuevo suceso",
  ancho: "lectura",
  permiso: "escribir",
  componente: async () => ({ default: Listado }),
};
const ficha: DescriptorDePagina = {
  ruta: "/$id",
  miga: (params) => params.id && `Suceso ${params.id}`,
  ancho: "lectura",
  permiso: "leer",
  componente: async () => ({ default: Ficha }),
};

const concesionario: UsuarioWeb = { id: "1", nombre: "Centro de Control", empresa: "c", roles: ["concesionario"] };
const cnrt: UsuarioWeb = { id: "4", nombre: "Inspección CNRT", empresa: "cnrt", roles: ["cnrt"] };

describe("descriptor de página de un módulo", () => {
  it("definirPaginas devuelve las páginas tal cual cuando están bien declaradas", () => {
    expect(definirPaginas([listado, alta, ficha])).toEqual([listado, alta, ficha]);
  });

  it("la ruta es relativa al módulo: empieza con /, sin barra final, en minúsculas o con parámetros $", () => {
    for (const ruta of ["", "nuevo", "/nuevo/", "/Nuevo", "/nuevo suceso", "//nuevo", "/$", "/modulos/sucesos?x=1"]) {
      expect(() => definirPaginas([{ ...listado, ruta }]), ruta).toThrow(`ruta "${ruta}"`);
    }
    expect(() => definirPaginas([{ ...listado, ruta: "/expedientes/$id/plazos" }])).not.toThrow();
  });

  it("dos páginas con la misma ruta son un error de declaración", () => {
    expect(() => definirPaginas([listado, { ...alta, ruta: "/" }])).toThrow('la ruta "/" está declarada dos veces');
  });

  it("toda página suma un tramo a las migas", () => {
    expect(() => definirPaginas([{ ...listado, miga: "  " }])).toThrow('la página "/" no tiene tramo de migas');
  });

  it("el tramo de las migas puede depender de los parámetros de la ruta", () => {
    expect(migaDePagina(listado, {})).toBe("Sucesos");
    expect(migaDePagina(ficha, { id: "S-2027-0042" })).toBe("Suceso S-2027-0042");
    expect(migaDePagina(ficha, {})).toBeUndefined();
  });

  it("REQ-PLA-006: una página de escritura no la ve la CNRT; una de lectura la ve cualquiera con sesión", () => {
    expect(puedeVerPagina(cnrt, alta)).toBe(false);
    expect(puedeVerPagina(concesionario, alta)).toBe(true);
    expect(puedeVerPagina(cnrt, listado)).toBe(true);
    expect(puedeVerPagina(null, listado)).toBe(false);
  });

  it("el componente se carga diferido y recibe los parámetros de la ruta", async () => {
    const { default: Componente } = await ficha.componente();
    render(<Componente params={{ id: "S-1" }} />);
    expect(screen.getByRole("heading", { name: "Suceso S-1" })).toBeTruthy();
  });
});
