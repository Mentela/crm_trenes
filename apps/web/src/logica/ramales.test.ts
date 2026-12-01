import { ErrorDeApi, type OpcionDeAlcance, opcionesDeAlcance, SIN_RESTRICCION } from "@crm/ui";
import { describe, expect, it } from "vitest";
import { ErrorDeRolNoHabilitado } from "./errores.ts";
import {
  avisoDeRamales,
  catalogoDeLaConsulta,
  motivoDelError,
  opcionesALaVista,
  type RamalesDeLaRed,
  rolNoHabilitadoEnLaConsulta,
} from "./ramales.ts";

// El selector de alcance con los ramales de la red (T1-63, ADR 0014): cómo se arma el catálogo desde la consulta a
// GET /red/ramales, qué ramales se ven según la línea elegida y qué se dice cuando no hay o falló.

const RED: RamalesDeLaRed = {
  lineas: [
    {
      codigo: "belgrano",
      nombre: "Belgrano",
      ramales: [
        { id: "C3", nombre: "C3" },
        { id: "F1", nombre: "F1" },
      ],
    },
    { codigo: "urquiza", nombre: "Urquiza", ramales: [{ id: "U1", nombre: "U1" }] },
  ],
};

const TODO = { lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION } as const;

describe("catálogo de ramales desde la consulta", () => {
  it("mientras la consulta no respondió, el catálogo está cargando", () => {
    expect(catalogoDeLaConsulta({ status: "pending", data: undefined, error: null })).toEqual({
      estado: "cargando",
      lineas: [],
    });
  });

  it("con la respuesta, cada línea con sus ramales (id y nombre), sin el nombre de la línea", () => {
    expect(catalogoDeLaConsulta({ status: "success", data: RED, error: null })).toEqual({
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
    });
  });

  it("con error, el motivo en palabras según lo que respondió la API", () => {
    expect(catalogoDeLaConsulta({ status: "error", data: undefined, error: new ErrorDeApi(503, "x") })).toEqual({
      estado: "error",
      lineas: [],
      motivo: "El servidor no respondió. Probá de nuevo en un momento.",
    });
  });

  it("si un reintento falla con datos ya traídos, rigen los datos: el selector no pierde los ramales", () => {
    expect(catalogoDeLaConsulta({ status: "success", data: RED, error: new ErrorDeApi(503, "x") }).estado).toBe(
      "listo",
    );
  });

  it("con el 403 rol-reservado-no-habilitado no hay catálogo ni motivo propio: lo dice la franja de roles (T1-138)", () => {
    const rol = new ErrorDeRolNoHabilitado("x");
    expect(rolNoHabilitadoEnLaConsulta({ status: "error", data: undefined, error: rol })).toBe(true);
    // Con datos ya traídos, rigen los datos aunque el reintento haya chocado con el rol.
    expect(rolNoHabilitadoEnLaConsulta({ status: "success", data: RED, error: rol })).toBe(false);
    expect(catalogoDeLaConsulta({ status: "success", data: RED, error: rol }).estado).toBe("listo");
    // Los demás 403 y el 401 no son ese caso y siguen con su motivo.
    expect(rolNoHabilitadoEnLaConsulta({ status: "error", data: undefined, error: new ErrorDeApi(403, "x") })).toBe(
      false,
    );
    expect(rolNoHabilitadoEnLaConsulta({ status: "error", data: undefined, error: new ErrorDeApi(401, "x") })).toBe(
      false,
    );
    expect(catalogoDeLaConsulta({ status: "error", data: undefined, error: new ErrorDeApi(403, "x") })).toMatchObject({
      estado: "error",
      motivo: "Tu rol no permite ver los ramales de la red.",
    });
    expect(catalogoDeLaConsulta({ status: "error", data: undefined, error: new ErrorDeApi(401, "x") })).toMatchObject({
      estado: "error",
      motivo: "Tu sesión venció. Volvé a ingresar para ver los ramales.",
    });
  });

  it("motivoDelError: sesión vencida, rol sin permiso, servidor caído y otro error", () => {
    expect(motivoDelError(new ErrorDeApi(401, "x"))).toBe("Tu sesión venció. Volvé a ingresar para ver los ramales.");
    expect(motivoDelError(new ErrorDeApi(403, "x"))).toBe("Tu rol no permite ver los ramales de la red.");
    expect(motivoDelError(new ErrorDeApi(0, "x"))).toBe("El servidor no respondió. Probá de nuevo en un momento.");
    expect(motivoDelError(new ErrorDeApi(500, "x"))).toBe("El servidor no respondió. Probá de nuevo en un momento.");
    expect(motivoDelError(new ErrorDeApi(422, "La API respondió 422."))).toBe("La API respondió 422.");
    expect(motivoDelError(new TypeError("Failed to fetch"))).toBe("No se pudo cargar el listado de ramales.");
  });
});

describe("ramales a la vista según la línea elegida", () => {
  const { opciones } = opcionesDeAlcance(TODO, catalogoDeLaConsulta({ status: "success", data: RED, error: null }));
  const de = (linea: string | null, ramal: string | null) =>
    opciones.find((o) => o.linea === linea && o.ramal === ramal) as OpcionDeAlcance;
  const textos = (lista: readonly OpcionDeAlcance[]) => lista.map((o) => `${o.texto} · ${o.detalle}`);

  it("con todas las líneas elegidas se ven solo las líneas: los ramales son de la línea que se elija", () => {
    expect(textos(opcionesALaVista(opciones, de(null, null), ""))).toEqual([
      "Todas las líneas · Todos los ramales",
      "Belgrano · Todos los ramales",
      "San Martín · Todos los ramales",
      "Urquiza · Todos los ramales",
    ]);
  });

  it("con una línea elegida se ven sus ramales debajo de ella, y no los de las otras", () => {
    const esperado = [
      "Todas las líneas · Todos los ramales",
      "Belgrano · Todos los ramales",
      "Belgrano · Ramal C3",
      "Belgrano · Ramal F1",
      "San Martín · Todos los ramales",
      "Urquiza · Todos los ramales",
    ];
    expect(textos(opcionesALaVista(opciones, de("belgrano", null), ""))).toEqual(esperado);
    // Con un ramal elegido, igual: la línea sigue siendo Belgrano.
    expect(textos(opcionesALaVista(opciones, de("belgrano", "F1"), "  "))).toEqual(esperado);
  });

  it("al buscar, se encuentra cualquier ramal de cualquier línea", () => {
    expect(textos(opcionesALaVista(opciones, de(null, null), "u1"))).toEqual(["Urquiza · Ramal U1"]);
    expect(textos(opcionesALaVista(opciones, de("urquiza", null), "ramal c"))).toEqual(["Belgrano · Ramal C3"]);
  });

  it("REQ-PLA-006: quien tiene un solo ramal en una línea la ve igual (la línea es ese ramal)", () => {
    const restringido = opcionesDeAlcance(
      { lineas: ["belgrano", "urquiza"], ramales: ["C3", "U1"] },
      catalogoDeLaConsulta({ status: "success", data: RED, error: null }),
    ).opciones;
    expect(textos(opcionesALaVista(restringido, restringido[0] ?? null, ""))).toEqual([
      "Todas tus líneas · Todos tus ramales",
      "Belgrano · Ramal C3",
      "Urquiza · Ramal U1",
    ]);
  });
});

describe("aviso de los ramales", () => {
  it("sin catálogo, quien ve todos los ramales tiene «Todos los ramales» deshabilitado con el motivo de siempre", () => {
    expect(avisoDeRamales({ estado: "sin-catalogo" }, TODO, null)).toEqual({
      tipo: "deshabilitado",
      texto: "Los ramales de cada línea se eligen cuando esté cargada la red ferroviaria.",
    });
    expect(avisoDeRamales({ estado: "sin-catalogo" }, { lineas: ["belgrano"], ramales: ["C3"] }, null)).toBeNull();
  });

  it("sin catálogo por el rol reservado no habilitado, «Todos los ramales» remite a la asignación de roles (T1-138)", () => {
    expect(avisoDeRamales({ estado: "sin-catalogo" }, TODO, null, true, true)).toEqual({
      tipo: "deshabilitado",
      texto: "Los ramales se eligen cuando corrijan tu asignación de roles.",
    });
    const restringido = { lineas: ["belgrano"], ramales: ["C3"] };
    expect(avisoDeRamales({ estado: "sin-catalogo" }, restringido, null, true, true)).toBeNull();
  });

  it("cargando, con error (y su motivo) o sin ramales (y su motivo)", () => {
    expect(avisoDeRamales({ estado: "cargando" }, TODO, null)).toEqual({
      tipo: "cargando",
      texto: "Cargando los ramales de la red…",
    });
    expect(avisoDeRamales({ estado: "error", motivo: "El servidor no respondió." }, TODO, null)).toEqual({
      tipo: "error",
      texto: "No se pudieron cargar los ramales. El servidor no respondió.",
    });
    expect(avisoDeRamales({ estado: "sin-ramales", motivo: "Todavía no hay ramales." }, TODO, null)).toEqual({
      tipo: "sin-ramales",
      texto: "Todavía no hay ramales.",
    });
  });

  it("listo y con todas las líneas elegidas, invita a elegir una línea; con una línea elegida no dice nada", () => {
    expect(avisoDeRamales({ estado: "listo" }, TODO, { linea: null, ramal: null })).toEqual({
      tipo: "elegir-linea",
      texto: "Elegí una línea para ver sus ramales, o buscá el ramal por su nombre.",
    });
    expect(avisoDeRamales({ estado: "listo" }, TODO, { linea: "belgrano", ramal: null })).toBeNull();
  });

  it("con todas las líneas pero sin ramales ocultos (cada línea es su único ramal), no invita a nada", () => {
    const restringido = { lineas: ["belgrano", "urquiza"], ramales: ["C3", "U1"] };
    expect(avisoDeRamales({ estado: "listo" }, restringido, { linea: null, ramal: null }, false)).toBeNull();
  });
});
