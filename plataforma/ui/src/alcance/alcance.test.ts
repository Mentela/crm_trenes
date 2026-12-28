import { SIN_RESTRICCION as SIN_RESTRICCION_IDENTIDAD, type Usuario } from "@crm/identidad";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { describe, expect, it } from "vitest";
import {
  type AlcancePermitido,
  type CatalogoDeRamales,
  estadoDeRamales,
  filtrarOpciones,
  LINEAS,
  opcionesDeAlcance,
  opcionVigente,
  SIN_ALCANCE,
  SIN_RESTRICCION,
  textoDeMiga,
} from "./alcance.ts";

/**
 * El alcance del usuario de prueba de @crm/identidad, como lo pasa la web al contexto de sesión. Leerlo del token de
 * Keycloak (`alcanceDesdeToken`) queda en apps/web, que lo prueba contra estos mismos usuarios.
 */
const alcanceDe = (usuario: Usuario): AlcancePermitido => ({
  lineas: usuario.alcance.lineas,
  ramales: usuario.alcance.ramales,
});

/** Las opciones como se leen en la lista: «Línea · Ramal». */
const leer = (permitido: AlcancePermitido) =>
  opcionesDeAlcance(permitido).opciones.map((o) => `${o.texto} · ${o.detalle}`);

describe("alcance permitido", () => {
  it("usa el mismo valor «sin restricción» que @crm/identidad", () => {
    expect(SIN_RESTRICCION).toBe(SIN_RESTRICCION_IDENTIDAD);
  });
});

describe("opciones del selector de alcance", () => {
  it("REQ-PLA-006: la CNRT y el concesionario ven todas las líneas, sin ramales de ejemplo", () => {
    for (const usuario of [USUARIOS_DE_EJEMPLO.cnrt, USUARIOS_DE_EJEMPLO.concesionario]) {
      expect(leer(alcanceDe(usuario))).toEqual([
        "Todas las líneas · Todos los ramales",
        "Belgrano · Todos los ramales",
        "San Martín · Todos los ramales",
        "Urquiza · Todos los ramales",
      ]);
      // Sin el catálogo de la red no se elige ramal: el selector lo dice con el estado de los ramales.
      expect(estadoDeRamales(alcanceDe(usuario))).toEqual({ estado: "sin-catalogo" });
    }
  });

  it("REQ-PLA-006: el subcontratista solo ve su línea y su ramal", () => {
    const { opciones } = opcionesDeAlcance(alcanceDe(USUARIOS_DE_EJEMPLO.subcontratista));
    expect(opciones.map((o) => `${o.texto} · ${o.detalle}`)).toEqual(["Belgrano · Ramal c3"]);
    expect(opciones[0]).toMatchObject({ linea: "belgrano", ramal: "c3", sigla: "LB" });
    // Sin catálogo, su ramal sale del claim: no queda esperando el listado de la red.
    expect(estadoDeRamales(alcanceDe(USUARIOS_DE_EJEMPLO.subcontratista))).toEqual({ estado: "sin-catalogo" });
  });

  it("REQ-PLA-006: el operador ve solo sus líneas, juntas o de a una", () => {
    expect(leer(alcanceDe(USUARIOS_DE_EJEMPLO.operador))).toEqual([
      "Todas tus líneas · Todos los ramales",
      "Belgrano · Todos los ramales",
      "Urquiza · Todos los ramales",
    ]);
  });

  it("con varios ramales asignados ofrece cada uno y todos juntos, en cada línea suya", () => {
    expect(leer({ lineas: ["urquiza"], ramales: ["U1", "U2"] })).toEqual([
      "Urquiza · Todos tus ramales",
      "Urquiza · Ramal U1",
      "Urquiza · Ramal U2",
    ]);
  });

  it("ignora líneas que no son de la concesión y sin líneas no ofrece nada", () => {
    expect(leer({ lineas: ["roca", "urquiza"], ramales: SIN_RESTRICCION })).toEqual(["Urquiza · Todos los ramales"]);
    expect(opcionesDeAlcance(SIN_ALCANCE)).toEqual({ opciones: [] });
    expect(estadoDeRamales(SIN_ALCANCE)).toEqual({ estado: "sin-catalogo" });
  });

  it("cada línea tiene su sigla y «todas» se abrevia «Todas»", () => {
    expect(LINEAS.map((l) => l.sigla)).toEqual(["LB", "LSM", "LU"]);
    const siglas = opcionesDeAlcance({ lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION }).opciones.map(
      (o) => o.sigla,
    );
    expect(siglas).toEqual(["Todas", "LB", "LSM", "LU"]);
  });

  it("las claves son únicas", () => {
    const { opciones } = opcionesDeAlcance({ lineas: SIN_RESTRICCION, ramales: ["A", "B"] });
    expect(new Set(opciones.map((o) => o.clave)).size).toBe(opciones.length);
  });
});

describe("búsqueda en el selector", () => {
  const { opciones } = opcionesDeAlcance({ lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION });
  const textos = (consulta: string) => filtrarOpciones(opciones, consulta).map((o) => o.texto);

  it("ignora tildes y mayúsculas", () => {
    expect(textos("san martin")).toEqual(["San Martín"]);
    expect(textos("MARTÍN")).toEqual(["San Martín"]);
  });

  it("busca también por la sigla y por cada palabra", () => {
    expect(textos("lu")).toEqual(["Urquiza"]);
    expect(textos("  todas   lineas ")).toEqual(["Todas las líneas"]);
  });

  it("sin consulta muestra todo; sin coincidencias, nada", () => {
    expect(filtrarOpciones(opciones, "")).toEqual(opciones);
    expect(filtrarOpciones(opciones, "roca")).toEqual([]);
  });
});

describe("alcance vigente", () => {
  const { opciones } = opcionesDeAlcance({ lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION });

  it("respeta lo elegido si sigue siendo una opción", () => {
    expect(opcionVigente({ linea: "urquiza", ramal: null }, opciones)?.texto).toBe("Urquiza");
  });

  it("vuelve a la primera opción si lo guardado ya no se puede elegir o no tiene forma", () => {
    expect(opcionVigente({ linea: "roca", ramal: null }, opciones)?.texto).toBe("Todas las líneas");
    expect(opcionVigente({ linea: "belgrano", ramal: "C3" }, opciones)?.texto).toBe("Todas las líneas");
    expect(opcionVigente("basura", opciones)?.texto).toBe("Todas las líneas");
    expect(opcionVigente(null, opciones)?.texto).toBe("Todas las líneas");
    expect(opcionVigente({ linea: 3 }, opciones)?.texto).toBe("Todas las líneas");
  });

  it("sin opciones no hay alcance", () => {
    expect(opcionVigente({ linea: "urquiza", ramal: null }, [])).toBeNull();
  });

  it("el alcance encabeza las migas: la línea y, si hay, el ramal", () => {
    const [todas, belgrano] = opciones;
    expect(textoDeMiga(todas ?? null)).toBe("Todas las líneas");
    expect(textoDeMiga(belgrano ?? null)).toBe("Belgrano");
    const [conRamal] = opcionesDeAlcance({ lineas: ["belgrano"], ramales: ["C3"] }).opciones;
    expect(textoDeMiga(conRamal ?? null)).toBe("Belgrano · Ramal C3");
    expect(textoDeMiga(null)).toBe("Sin líneas asignadas");
  });
});

/** El catálogo de la red como lo arma la web desde `GET /red/ramales` (ADR 0014): ids de ramal, agrupados por línea. */
const CATALOGO: CatalogoDeRamales = {
  estado: "listo",
  lineas: [
    {
      codigo: "belgrano",
      ramales: [
        { id: "C3", nombre: "C3" },
        { id: "F1", nombre: "F1" },
      ],
    },
    { codigo: "urquiza", ramales: [{ id: "U1", nombre: "U1" }] },
  ],
};

/** El mismo catálogo con el ramal en minúscula, como lo guarda la red y como lo tiene el subcontratista de prueba. */
const CATALOGO_EN_MINUSCULA: CatalogoDeRamales = {
  estado: "listo",
  lineas: [
    {
      codigo: "belgrano",
      ramales: [
        { id: "c3", nombre: "c3" },
        { id: "F1", nombre: "F1" },
      ],
    },
    { codigo: "urquiza", ramales: [{ id: "U1", nombre: "U1" }] },
  ],
};

const leerCon = (permitido: AlcancePermitido, catalogo?: CatalogoDeRamales) =>
  opcionesDeAlcance(permitido, catalogo).opciones.map((o) => `${o.texto} · ${o.detalle}`);

const TODO: AlcancePermitido = { lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION };

describe("opciones del selector con el catálogo de ramales (ADR 0014)", () => {
  it("REQ-PLA-006: con todos los ramales permitidos ofrece los de cada línea bajo su línea, sin cruzarlos", () => {
    expect(leerCon(TODO, CATALOGO)).toEqual([
      "Todas las líneas · Todos los ramales",
      "Belgrano · Todos los ramales",
      "Belgrano · Ramal C3",
      "Belgrano · Ramal F1",
      "San Martín · Todos los ramales",
      "Urquiza · Todos los ramales",
      "Urquiza · Ramal U1",
    ]);
    const { opciones } = opcionesDeAlcance(TODO, CATALOGO);
    expect(opciones.find((o) => o.ramal === "C3")).toMatchObject({ linea: "belgrano", ramal: "C3", sigla: "LB" });
    expect(estadoDeRamales(TODO, CATALOGO)).toEqual({ estado: "listo" });
  });

  it("REQ-PLA-006: del catálogo solo ofrece los ramales y las líneas que permite el login", () => {
    // Un operador de Belgrano y Urquiza con dos ramales: F1 y U1 están en el catálogo pero no en su claim.
    expect(leerCon({ lineas: ["belgrano", "urquiza"], ramales: ["C3", "U9"] }, CATALOGO)).toEqual([
      "Todas tus líneas · Todos tus ramales",
      "Belgrano · Ramal C3",
      "Urquiza · Todos tus ramales",
    ]);
    // Belgrano no está en su claim aunque el catálogo la traiga.
    expect(leerCon({ lineas: ["urquiza"], ramales: SIN_RESTRICCION }, CATALOGO)).toEqual([
      "Urquiza · Todos los ramales",
      "Urquiza · Ramal U1",
    ]);
  });

  it("REQ-PLA-006: el subcontratista de un ramal ve solo ese ramal aunque el catálogo traiga otros", () => {
    expect(leerCon(alcanceDe(USUARIOS_DE_EJEMPLO.subcontratista), CATALOGO_EN_MINUSCULA)).toEqual([
      "Belgrano · Ramal c3",
    ]);
  });

  it("con varios ramales suyos en una línea ofrece todos juntos y cada uno", () => {
    expect(leerCon({ lineas: ["belgrano"], ramales: ["C3", "F1"] }, CATALOGO)).toEqual([
      "Belgrano · Todos tus ramales",
      "Belgrano · Ramal C3",
      "Belgrano · Ramal F1",
    ]);
  });

  it("muestra el nombre del ramal e ignora líneas ajenas a la concesión y ramales repetidos", () => {
    const catalogo: CatalogoDeRamales = {
      estado: "listo",
      lineas: [
        { codigo: "roca", ramales: [{ id: "R1", nombre: "R1" }] },
        {
          codigo: "urquiza",
          ramales: [
            { id: "u-1", nombre: "U1 Lacroze" },
            { id: "u-1", nombre: "U1 Lacroze" },
          ],
        },
      ],
    };
    const { opciones } = opcionesDeAlcance(TODO, catalogo);
    expect(opciones.map((o) => `${o.texto} · ${o.detalle}`)).toEqual([
      "Todas las líneas · Todos los ramales",
      "Belgrano · Todos los ramales",
      "San Martín · Todos los ramales",
      "Urquiza · Todos los ramales",
      "Urquiza · Ramal U1 Lacroze",
    ]);
    expect(new Set(opciones.map((o) => o.clave)).size).toBe(opciones.length);
  });

  it("sin catálogo ofrece lo mismo que antes del catálogo: los ramales del claim", () => {
    const esperado: [AlcancePermitido, string[]][] = [
      [
        TODO,
        [
          "Todas las líneas · Todos los ramales",
          "Belgrano · Todos los ramales",
          "San Martín · Todos los ramales",
          "Urquiza · Todos los ramales",
        ],
      ],
      [alcanceDe(USUARIOS_DE_EJEMPLO.subcontratista), ["Belgrano · Ramal c3"]],
      [
        alcanceDe(USUARIOS_DE_EJEMPLO.operador),
        ["Todas tus líneas · Todos los ramales", "Belgrano · Todos los ramales", "Urquiza · Todos los ramales"],
      ],
      [
        { lineas: ["urquiza"], ramales: ["U1", "U2"] },
        ["Urquiza · Todos tus ramales", "Urquiza · Ramal U1", "Urquiza · Ramal U2"],
      ],
      [SIN_ALCANCE, []],
    ];
    for (const [permitido, opciones] of esperado) {
      expect(leerCon(permitido, undefined)).toEqual(opciones);
    }
  });

  it("REQ-PLA-006: mientras carga o si falló, quien ve todos los ramales elige la línea entera, sin ramales sueltos", () => {
    const catalogos: CatalogoDeRamales[] = [
      { estado: "cargando", lineas: [] },
      { estado: "error", lineas: [], motivo: "Sin conexión" },
    ];
    for (const catalogo of catalogos) {
      expect(leerCon({ lineas: ["belgrano"], ramales: SIN_RESTRICCION }, catalogo)).toEqual([
        "Belgrano · Todos los ramales",
      ]);
      expect(estadoDeRamales(TODO, catalogo).estado).toBe(catalogo.estado);
    }
  });

  it("REQ-PLA-006: mientras carga o si falló, quien tiene ramales asignados los sigue eligiendo desde el claim", () => {
    const catalogos: CatalogoDeRamales[] = [
      { estado: "cargando", lineas: [] },
      { estado: "error", lineas: [], motivo: "Sin conexión" },
    ];
    for (const catalogo of catalogos) {
      // Como sin catálogo: el subcontratista no pierde su ramal mientras la red no responde.
      const { opciones } = opcionesDeAlcance(alcanceDe(USUARIOS_DE_EJEMPLO.subcontratista), catalogo);
      expect(opciones.map((o) => `${o.texto} · ${o.detalle}`)).toEqual(["Belgrano · Ramal c3"]);
      expect(opciones[0]).toMatchObject({ linea: "belgrano", ramal: "c3", sigla: "LB" });
      expect(leerCon({ lineas: ["urquiza"], ramales: ["U1", "U2"] }, catalogo)).toEqual([
        "Urquiza · Todos tus ramales",
        "Urquiza · Ramal U1",
        "Urquiza · Ramal U2",
      ]);
    }
  });
});

describe("estado de los ramales del selector (ADR 0014)", () => {
  it("sin catálogo, no hay listado de la red", () => {
    expect(estadoDeRamales(TODO)).toEqual({ estado: "sin-catalogo" });
  });

  it("cargando y listo, tal cual", () => {
    expect(estadoDeRamales(TODO, { estado: "cargando", lineas: [] })).toEqual({ estado: "cargando" });
    expect(estadoDeRamales(TODO, CATALOGO)).toEqual({ estado: "listo" });
  });

  it("si falló, con el motivo que trae o uno por defecto", () => {
    expect(estadoDeRamales(TODO, { estado: "error", lineas: [], motivo: "La red no responde" })).toEqual({
      estado: "error",
      motivo: "La red no responde",
    });
    expect(estadoDeRamales(TODO, { estado: "error", lineas: [] })).toEqual({
      estado: "error",
      motivo: "No se pudo cargar el listado de ramales.",
    });
  });

  it("REQ-PLA-006: sin ramales que el login permita, dice por qué", () => {
    expect(estadoDeRamales(TODO, { estado: "listo", lineas: [] })).toEqual({
      estado: "sin-ramales",
      motivo: "Todavía no hay ramales cargados en la red de tus líneas.",
    });
    // El catálogo tiene ramales, pero ninguno de los asignados al usuario.
    expect(estadoDeRamales({ lineas: ["belgrano"], ramales: ["Z9"] }, CATALOGO)).toEqual({
      estado: "sin-ramales",
      motivo: "Ninguno de los ramales que tenés asignados está cargado en la red.",
    });
    // Los ramales del catálogo son de líneas que el usuario no tiene.
    expect(estadoDeRamales({ lineas: ["san-martin"], ramales: SIN_RESTRICCION }, CATALOGO)).toMatchObject({
      estado: "sin-ramales",
    });
    expect(estadoDeRamales(TODO, { estado: "listo", lineas: [], motivo: "Red sin cargar" })).toEqual({
      estado: "sin-ramales",
      motivo: "Red sin cargar",
    });
  });

  it("REQ-PLA-006: sin líneas asignadas lo dice, en lugar de culpar a la red o a los ramales", () => {
    const esperado = { estado: "sin-ramales", motivo: "Sin líneas asignadas" };
    expect(estadoDeRamales(SIN_ALCANCE, CATALOGO)).toEqual(esperado);
    expect(estadoDeRamales({ lineas: [], ramales: SIN_RESTRICCION }, CATALOGO)).toEqual(esperado);
    expect(estadoDeRamales({ lineas: [], ramales: ["C3"] }, CATALOGO)).toEqual(esperado);
    expect(estadoDeRamales(SIN_ALCANCE, { estado: "listo", lineas: [], motivo: "Red sin cargar" })).toEqual(esperado);
  });
});

describe("alcance vigente con el catálogo (ADR 0014)", () => {
  it("REQ-PLA-006: acepta un ramal del catálogo que el claim permite y descarta uno que no, aunque esté en el catálogo", () => {
    const { opciones } = opcionesDeAlcance(alcanceDe(USUARIOS_DE_EJEMPLO.subcontratista), CATALOGO_EN_MINUSCULA);
    expect(opcionVigente({ linea: "belgrano", ramal: "c3" }, opciones)).toMatchObject({
      linea: "belgrano",
      ramal: "c3",
    });
    // F1 viene en el catálogo de Belgrano, pero el subcontratista solo tiene c3: no rige.
    expect(opcionVigente({ linea: "belgrano", ramal: "F1" }, opciones)?.ramal).toBe("c3");
    expect(opciones.some((o) => o.ramal === "F1")).toBe(false);
  });

  it("acepta un ramal del catálogo para quien ve toda la red, solo bajo su línea", () => {
    const { opciones } = opcionesDeAlcance(TODO, CATALOGO);
    expect(opcionVigente({ linea: "urquiza", ramal: "U1" }, opciones)?.detalle).toBe("Ramal U1");
    expect(opcionVigente({ linea: "belgrano", ramal: "U1" }, opciones)?.texto).toBe("Todas las líneas");
  });
});
