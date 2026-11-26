import { describe, expect, it } from "vitest";
import {
  buscarComandos,
  type Comando,
  mensajeSinResultados,
  moverActivo,
  opcionesEnOrden,
  type Seccion,
  sumarReciente,
} from "./comandos.ts";

// Lógica pura del menú de comandos (T0-34, docs/diseno/layout-panel.md §3 y §5): sin DOM ni React.

const COMANDOS: Comando[] = [
  { id: "ir:/", grupo: "ir-a", titulo: "Panorama", destino: "/" },
  {
    id: "ir:/modulos/sucesos",
    grupo: "ir-a",
    titulo: "Sucesos y emergencias",
    detalle: "Operación · etapa 1",
    palabras: ["SUC"],
    destino: "/modulos/sucesos",
  },
  {
    id: "ir:/modulos/trafico",
    grupo: "ir-a",
    titulo: "Tráfico",
    detalle: "Operación · etapa 2",
    palabras: ["TRA"],
    destino: "/modulos/trafico",
  },
  {
    id: "ir:/modulos/control-de-trenes",
    grupo: "ir-a",
    titulo: "Control de trenes",
    detalle: "Operación · etapa 2",
    palabras: ["STC"],
    destino: "/modulos/control-de-trenes",
  },
  { id: "alcance:belgrano", grupo: "alcance", titulo: "Belgrano", detalle: "Todos los ramales", palabras: ["LB"] },
  { id: "alcance:san-martin", grupo: "alcance", titulo: "San Martín", detalle: "Todos los ramales" },
  { id: "tema", grupo: "acciones", titulo: "Cambiar al tema oscuro", palabras: ["modo noche"] },
  {
    id: "nuevo:sucesos",
    grupo: "acciones",
    titulo: "Nuevo registro en Sucesos y emergencias",
    escritura: true,
  },
];

const titulos = (secciones: Seccion[]) => opcionesEnOrden(secciones).map((o) => o.comando.titulo);
const grupos = (secciones: Seccion[]) => secciones.map((s) => s.nombre);

const conEscritura = { puedeEscribir: true, recientes: [] };

describe("búsqueda del menú de comandos", () => {
  it("«trafico» encuentra «Tráfico»: ignora tildes y mayúsculas", () => {
    expect(titulos(buscarComandos(COMANDOS, "trafico", conEscritura))).toEqual(["Tráfico"]);
    expect(titulos(buscarComandos(COMANDOS, "TRÁFICO", conEscritura))).toEqual(["Tráfico"]);
    expect(titulos(buscarComandos(COMANDOS, "sucesos", conEscritura))[0]).toBe("Sucesos y emergencias");
  });

  it("«SUC» encuentra «Sucesos y emergencias» por el código del módulo y lo pone primero", () => {
    const encontrados = titulos(buscarComandos(COMANDOS, "SUC", conEscritura));
    expect(encontrados[0]).toBe("Sucesos y emergencias");
    // «stc» está en las palabras de Control de trenes, no en su título: igual lo encuentra.
    expect(titulos(buscarComandos(COMANDOS, "stc", conEscritura))).toEqual(["Control de trenes"]);
  });

  it("varias palabras tienen que estar todas, en cualquier orden y en título, detalle o palabras", () => {
    expect(titulos(buscarComandos(COMANDOS, "etapa 2 operacion", conEscritura))).toEqual([
      "Tráfico",
      "Control de trenes",
    ]);
    expect(titulos(buscarComandos(COMANDOS, "noche", conEscritura))).toEqual(["Cambiar al tema oscuro"]);
  });

  it("en el detalle y en las palabras clave cuenta el comienzo de cada palabra, no cualquier pedazo", () => {
    const comandos: Comando[] = [
      { id: "fin", grupo: "ir-a", titulo: "Finanzas de la concesión", detalle: "Administración · etapa 3" },
      { id: "tra", grupo: "ir-a", titulo: "Tráfico", detalle: "Operación · etapa 2" },
    ];
    expect(titulos(buscarComandos(comandos, "tra", conEscritura))).toEqual(["Tráfico"]);
    expect(titulos(buscarComandos(comandos, "admin", conEscritura))).toEqual(["Finanzas de la concesión"]);
  });

  it("lo que empieza con la consulta va antes que lo que solo la contiene", () => {
    const comandos: Comando[] = [
      { id: "a", grupo: "ir-a", titulo: "Control de trenes" },
      { id: "b", grupo: "ir-a", titulo: "Trenes" },
    ];
    expect(titulos(buscarComandos(comandos, "tren", conEscritura))).toEqual(["Trenes", "Control de trenes"]);
  });

  it("los resultados quedan agrupados en Ir a, Alcance y Acciones, en ese orden", () => {
    expect(grupos(buscarComandos(COMANDOS, "", conEscritura))).toEqual(["Ir a", "Alcance", "Acciones"]);
    expect(grupos(buscarComandos(COMANDOS, "san", conEscritura))).toEqual(["Alcance"]);
  });

  it("con consulta, el grupo con la mejor coincidencia va primero; los empates conservan el orden", () => {
    const comandos: Comando[] = [
      { id: "sistema", grupo: "ir-a", titulo: "Sistema de diseño" },
      { id: "tema", grupo: "acciones", titulo: "Cambiar al tema oscuro" },
    ];
    expect(grupos(buscarComandos(comandos, "tema", conEscritura))).toEqual(["Acciones", "Ir a"]);
    expect(grupos(buscarComandos(comandos, "", conEscritura))).toEqual(["Ir a", "Acciones"]);
  });

  it("con 0 resultados no hay secciones y el mensaje repite lo buscado", () => {
    expect(buscarComandos(COMANDOS, "roca", conEscritura)).toEqual([]);
    expect(mensajeSinResultados("  roca ")).toBe("Sin resultados para «roca».");
  });

  it("REQ-PLA-006: un usuario de solo lectura (CNRT) no ve acciones de escritura, ni buscándolas", () => {
    const soloLectura = { puedeEscribir: false, recientes: [] };
    expect(titulos(buscarComandos(COMANDOS, "", soloLectura))).not.toContain("Nuevo registro en Sucesos y emergencias");
    expect(buscarComandos(COMANDOS, "nuevo registro", soloLectura)).toEqual([]);
    expect(titulos(buscarComandos(COMANDOS, "nuevo registro", conEscritura))).toEqual([
      "Nuevo registro en Sucesos y emergencias",
    ]);
  });
});

describe("recientes", () => {
  it("sin consulta, los últimos destinos van arriba, en el orden recordado y sin pisar el grupo Ir a", () => {
    const secciones = buscarComandos(COMANDOS, "", {
      puedeEscribir: true,
      recientes: ["/modulos/trafico", "/no-existe", "/"],
    });
    expect(grupos(secciones)).toEqual(["Recientes", "Ir a", "Alcance", "Acciones"]);
    expect(secciones[0]?.opciones.map((o) => o.comando.titulo)).toEqual(["Tráfico", "Panorama"]);
    // El mismo destino puede estar en Recientes y en Ir a: cada opción tiene su propia clave.
    const claves = opcionesEnOrden(secciones).map((o) => o.clave);
    expect(new Set(claves).size).toBe(claves.length);
  });

  it("con consulta, los recientes no se repiten: se busca en los grupos", () => {
    const secciones = buscarComandos(COMANDOS, "trafico", { puedeEscribir: true, recientes: ["/modulos/trafico"] });
    expect(grupos(secciones)).toEqual(["Ir a"]);
  });

  it("se recuerdan como mucho cinco, el último primero y sin repetir", () => {
    let lista: string[] = [];
    for (const destino of ["/a", "/b", "/c", "/a", "/d", "/e", "/f"]) lista = sumarReciente(lista, destino);
    expect(lista).toEqual(["/f", "/e", "/d", "/a", "/c"]);
  });
});

describe("recorrido con el teclado", () => {
  const claves = ["a", "b", "c"];

  it("flechas avanzan y retroceden sin salirse de la lista; Inicio y Fin van a los extremos", () => {
    expect(moverActivo("ArrowDown", claves, "a")).toBe("b");
    expect(moverActivo("ArrowDown", claves, "c")).toBe("c");
    expect(moverActivo("ArrowUp", claves, "a")).toBe("a");
    expect(moverActivo("ArrowUp", claves, "c")).toBe("b");
    expect(moverActivo("Home", claves, "b")).toBe("a");
    expect(moverActivo("End", claves, "a")).toBe("c");
  });

  it("sin activa, la flecha abajo va a la primera y la de arriba a la última; sin opciones, nada", () => {
    expect(moverActivo("ArrowDown", claves, null)).toBe("a");
    expect(moverActivo("ArrowUp", claves, null)).toBe("c");
    expect(moverActivo("ArrowDown", [], null)).toBeNull();
  });
});
