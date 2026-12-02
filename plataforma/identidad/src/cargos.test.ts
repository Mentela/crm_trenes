import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { CARGOS, type CargoOcupado, cargosDesdeClaim, esCargo, ocupaCargo, textoDeCargo } from "./cargos.ts";
import { exigir, filtroDeAlcance, puede, type Recurso, rolPermite, SIN_RESTRICCION, type Usuario } from "./permisos.ts";

const base: Usuario = {
  id: "u-1",
  nombre: "Jefe de Vía",
  empresa: "concesionaria",
  roles: ["concesionario"],
  alcance: { empresas: ["concesionaria"], lineas: ["belgrano"], ramales: SIN_RESTRICCION },
  cargos: [],
};

const con = (...cargos: CargoOcupado[]): Usuario => ({ ...base, cargos });

describe("catálogo de cargos funcionales (ADR 0013)", () => {
  it("define los siete cargos firmantes, cada uno con su nombre y el artículo que lo pide", () => {
    expect(Object.keys(CARGOS).sort()).toEqual(
      [
        "jefe_mecanica",
        "jefe_transporte",
        "jefe_up",
        "jefe_via_y_obras",
        "referente_so",
        "responsable_concesionario",
        "responsable_operador",
      ].sort(),
    );
    for (const [cargo, definicion] of Object.entries(CARGOS)) {
      expect(definicion.nombre, cargo).not.toBe("");
      expect(definicion.articulo, cargo).toMatch(/SO-PE-001|SO-001/);
    }
  });

  it("no comparte nombres con los roles de base: un cargo no es un rol", () => {
    for (const cargo of Object.keys(CARGOS)) {
      expect([
        "concesionario",
        "subcontratista",
        "operador",
        "cnrt",
        "administracion",
        "datos_reservados",
      ]).not.toContain(cargo);
    }
    expect(esCargo("jefe_up")).toBe(true);
    expect(esCargo("concesionario")).toBe(false);
    expect(esCargo("toString")).toBe(false);
  });
});

describe("cargos en el claim del token", () => {
  it("lee el cargo solo, con su línea y con su línea y ramal", () => {
    expect(cargosDesdeClaim(["referente_so", "jefe_via_y_obras@belgrano", "jefe_transporte@belgrano/C3"])).toEqual([
      { cargo: "referente_so" },
      { cargo: "jefe_via_y_obras", linea: "belgrano" },
      { cargo: "jefe_transporte", linea: "belgrano", ramal: "C3" },
    ]);
  });

  it("acepta un solo valor como texto, como manda Keycloak un atributo de un valor", () => {
    expect(cargosDesdeClaim("jefe_up@urquiza")).toEqual([{ cargo: "jefe_up", linea: "urquiza" }]);
  });

  it("descarta los cargos desconocidos y los mal formados sin descartar los demás", () => {
    expect(
      cargosDesdeClaim([
        "jefe_up@belgrano",
        "gerente_general",
        "concesionario",
        "",
        "jefe_up@",
        "jefe_up@belgrano/",
        "jefe_up@/C3",
        "jefe_up@belgrano/C3/extra",
        "jefe_up@*",
        "jefe_up@bel grano",
        "toString",
        42,
        null,
        { cargo: "jefe_up" },
      ]),
    ).toEqual([{ cargo: "jefe_up", linea: "belgrano" }]);
  });

  it("sin el claim, o con un claim que no es texto ni lista, no hay cargos", () => {
    expect(cargosDesdeClaim(undefined)).toEqual([]);
    expect(cargosDesdeClaim(7)).toEqual([]);
    expect(cargosDesdeClaim({ jefe_up: true })).toEqual([]);
  });

  it("un cargo repetido queda una sola vez", () => {
    expect(cargosDesdeClaim(["jefe_up@belgrano", "jefe_up@belgrano"])).toEqual([
      { cargo: "jefe_up", linea: "belgrano" },
    ]);
  });

  it("textoDeCargo es lo inverso de la lectura del claim", () => {
    const cargos: CargoOcupado[] = [
      { cargo: "responsable_concesionario" },
      { cargo: "jefe_mecanica", linea: "san-martin" },
      { cargo: "jefe_up", linea: "belgrano", ramal: "C3" },
    ];
    expect(cargosDesdeClaim(cargos.map(textoDeCargo))).toEqual(cargos);
  });
});

describe("un cargo con ramal exige su línea", () => {
  it("el tipo no admite un cargo con ramal y sin línea", () => {
    // @ts-expect-error: un ramal sin su línea no dice dónde se ocupa el cargo.
    const sinLinea: CargoOcupado = { cargo: "jefe_up", ramal: "C3" };
    expect(sinLinea.ramal).toBe("C3");
    const conLinea: CargoOcupado = { cargo: "jefe_up", linea: "belgrano", ramal: "C3" };
    expect(textoDeCargo(conLinea)).toBe("jefe_up@belgrano/C3");
  });

  it("textoDeCargo rechaza un cargo con ramal y sin línea en vez de ampliarlo a toda la concesión", () => {
    const sinLinea = { cargo: "jefe_up", ramal: "C3" } as unknown as CargoOcupado;
    expect(() => textoDeCargo(sinLinea)).toThrow(ErrorDeDominio);
    expect(() => textoDeCargo(sinLinea)).toThrow(expect.objectContaining({ codigo: "cargo-sin-linea" }));
  });
});

describe("ocupaCargo", () => {
  it("un Jefe de Vía y Obras de una línea ocupa el cargo en esa línea y no en otra", () => {
    const jefe = con({ cargo: "jefe_via_y_obras", linea: "belgrano" });
    expect(ocupaCargo(jefe, "jefe_via_y_obras", { linea: "belgrano" })).toBe(true);
    expect(ocupaCargo(jefe, "jefe_via_y_obras", { linea: "belgrano", ramal: "C3" })).toBe(true);
    expect(ocupaCargo(jefe, "jefe_via_y_obras", { linea: "urquiza" })).toBe(false);
  });

  it("no ocupa otro cargo que el suyo", () => {
    const jefe = con({ cargo: "jefe_via_y_obras", linea: "belgrano" });
    expect(ocupaCargo(jefe, "jefe_up", { linea: "belgrano" })).toBe(false);
  });

  it("un cargo de un ramal no se ocupa en otro ramal ni en toda la línea", () => {
    const jefe = con({ cargo: "jefe_up", linea: "belgrano", ramal: "C3" });
    expect(ocupaCargo(jefe, "jefe_up", { linea: "belgrano", ramal: "C3" })).toBe(true);
    expect(ocupaCargo(jefe, "jefe_up", { linea: "belgrano", ramal: "C14" })).toBe(false);
    expect(ocupaCargo(jefe, "jefe_up", { linea: "belgrano" })).toBe(false);
    expect(ocupaCargo(jefe, "jefe_up", { linea: "urquiza", ramal: "C3" })).toBe(false);
  });

  it("un cargo de una línea no se ocupa donde no se sabe la línea (se cierra, no se abre)", () => {
    const jefe = con({ cargo: "jefe_transporte", linea: "belgrano" });
    expect(ocupaCargo(jefe, "jefe_transporte", {})).toBe(false);
    expect(ocupaCargo(jefe, "jefe_transporte", { ramal: "C3" })).toBe(false);
  });

  it("un cargo sin línea vale para toda la concesión", () => {
    const referente = con({ cargo: "referente_so" });
    expect(ocupaCargo(referente, "referente_so", { linea: "urquiza", ramal: "U1" })).toBe(true);
    expect(ocupaCargo(referente, "referente_so", {})).toBe(true);
  });

  it("un usuario sin cargos, o sin la lista, no ocupa ninguno", () => {
    expect(ocupaCargo(base, "jefe_up", { linea: "belgrano" })).toBe(false);
    const { cargos: _, ...sinLista } = base;
    expect(ocupaCargo(sinLista, "referente_so", {})).toBe(false);
  });
});

describe("un cargo no da acciones ni alcance", () => {
  const todos = Object.keys(CARGOS).map((cargo) => ({ cargo }) as CargoOcupado);
  const sinRoles: Usuario = { ...base, roles: [], cargos: todos };
  const deOtraLinea: Recurso = { tipo: "suceso", id: "s-1", empresa: "concesionaria", linea: "urquiza" };
  const deSuLinea: Recurso = { tipo: "suceso", id: "s-2", empresa: "concesionaria", linea: "belgrano" };

  it("un usuario sin roles con todos los cargos no puede leer ni escribir", () => {
    expect(rolPermite(sinRoles, "leer")).toBe(false);
    expect(puede(sinRoles, "leer", deSuLinea)).toBe(false);
    expect(filtroDeAlcance(sinRoles, "leer")).toBeNull();
    expect(() => exigir(sinRoles, "leer", deSuLinea)).toThrow();
  });

  it("un cargo en otra línea no amplía el alcance del rol de base", () => {
    const jefe = con({ cargo: "jefe_via_y_obras", linea: "urquiza" });
    expect(puede(jefe, "leer", deOtraLinea)).toBe(false);
    expect(() => exigir(jefe, "leer", deOtraLinea)).toThrow(expect.objectContaining({ estado: 404 }));
    expect(filtroDeAlcance(jefe, "leer")).toEqual(base.alcance);
  });

  it("los cargos no cambian lo que el rol de base permite", () => {
    const jefe = con(...todos);
    for (const accion of ["leer", "escribir"] as const) {
      expect(puede(jefe, accion, deSuLinea)).toBe(puede(base, accion, deSuLinea));
      expect(filtroDeAlcance(jefe, accion)).toEqual(filtroDeAlcance(base, accion));
    }
    const cnrtConCargo: Usuario = { ...base, roles: ["cnrt"], cargos: todos };
    expect(puede(cnrtConCargo, "escribir", deSuLinea)).toBe(false);
  });
});
