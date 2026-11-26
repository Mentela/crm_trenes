import { beforeAll, describe, expect, it } from "vitest";
import type { Documento } from "./documento.ts";
import { type Medidor, maquetar, PAGINA, type Pagina, type Trazo } from "./maquetacion.ts";
import { crearMedidor } from "./pdf.ts";

let medidor: Medidor;
beforeAll(async () => {
  medidor = await crearMedidor();
});

type TrazoDeTexto = Extract<Trazo, { tipo: "texto" }>;
const textos = (pagina: Pagina): TrazoDeTexto[] => pagina.trazos.filter((t): t is TrazoDeTexto => t.tipo === "texto");
const todosLosTextos = (paginas: Pagina[]) => paginas.flatMap((p) => textos(p).map((t) => t.texto));

const documento = (bloques: Documento["bloques"]): Documento => ({
  titulo: "Parte de prueba",
  subtitulos: ["Gerencia de Línea Belgrano"],
  referencias: ["Día: lunes 1 de marzo de 2027", "SO-PE-001/01"],
  bloques,
});

const anchoUtil = PAGINA.ancho - 2 * PAGINA.margen;

function dentroDeLosMargenes(paginas: Pagina[]) {
  for (const pagina of paginas) {
    for (const t of textos(pagina)) {
      expect(t.x).toBeGreaterThanOrEqual(PAGINA.margen - 0.01);
      expect(t.x + medidor.ancho(t.texto, t.fuente, t.tamano)).toBeLessThanOrEqual(PAGINA.ancho - PAGINA.margen + 0.01);
      expect(t.y).toBeGreaterThanOrEqual(PAGINA.margen - 0.01);
      expect(t.y).toBeLessThanOrEqual(PAGINA.alto - PAGINA.margen + 0.01);
    }
  }
}

describe("maquetar", () => {
  it("arma una página con encabezado, bloques y pie numerado", () => {
    const paginas = maquetar(
      documento([
        { tipo: "seccion", titulo: "Accidentes" },
        { tipo: "parrafo", texto: "Sin novedades.", tenue: true },
      ]),
      "parte-diario v1 · corte 01/03/2027 23:59",
      medidor,
    );

    expect(paginas).toHaveLength(1);
    const [pagina] = paginas as [Pagina];
    expect(textos(pagina).map((t) => t.texto)).toEqual([
      "Parte de prueba",
      "Gerencia de Línea Belgrano",
      "Día: lunes 1 de marzo de 2027",
      "SO-PE-001/01",
      "Accidentes",
      "Sin novedades.",
      "parte-diario v1 · corte 01/03/2027 23:59",
      "Página 1 de 1",
    ]);
    const [titulo] = textos(pagina);
    expect(titulo).toMatchObject({ fuente: "negrita" });
    expect(textos(pagina).find((t) => t.texto === "Sin novedades.")).toMatchObject({ tenue: true });
    // Las referencias van alineadas al margen derecho.
    const referencia = textos(pagina).find((t) => t.texto === "SO-PE-001/01") as TrazoDeTexto;
    expect(referencia.x + medidor.ancho(referencia.texto, referencia.fuente, referencia.tamano)).toBeCloseTo(
      PAGINA.ancho - PAGINA.margen,
      3,
    );
    dentroDeLosMargenes(paginas);
  });

  it("una tabla vacía muestra su leyenda en lugar de encabezados sin filas", () => {
    const paginas = maquetar(
      documento([{ tipo: "tabla", columnas: [{ titulo: "Suceso", ancho: 1 }], filas: [], siVacia: "Sin novedades." }]),
      "pie",
      medidor,
    );
    const lista = todosLosTextos(paginas);
    expect(lista).toContain("Sin novedades.");
    expect(lista).not.toContain("Suceso");
  });

  it("parte una tabla larga en varias páginas, repite el encabezado y no pierde ni duplica filas", () => {
    const filas = Array.from({ length: 150 }, (_, i) => [`S-${String(i + 1).padStart(3, "0")}`, `Fila ${i + 1}`]);
    const paginas = maquetar(
      documento([
        {
          tipo: "tabla",
          columnas: [
            { titulo: "Suceso", ancho: 1, mono: true },
            { titulo: "Novedad", ancho: 3 },
          ],
          filas,
          siVacia: "Sin novedades.",
        },
      ]),
      "pie",
      medidor,
    );

    expect(paginas.length).toBeGreaterThan(2);
    for (const [i, pagina] of paginas.entries()) {
      const lista = textos(pagina).map((t) => t.texto);
      expect(lista).toContain("Suceso");
      expect(lista).toContain("Novedad");
      expect(lista).toContain(`Página ${i + 1} de ${paginas.length}`);
    }
    const sucesos = todosLosTextos(paginas).filter((t) => /^S-\d{3}$/.test(t));
    expect(sucesos).toEqual(filas.map(([s]) => s));
    const celda = paginas.flatMap(textos).find((t) => t.texto === "S-001");
    expect(celda?.fuente).toBe("mono");
    dentroDeLosMargenes(paginas);
  });

  it("envuelve párrafos largos, respeta los saltos de línea y parte palabras que no entran en el ancho", () => {
    const largo = Array.from({ length: 120 }, (_, i) => `palabra${i}`).join(" ");
    const sinEspacios = "x".repeat(400);
    const paginas = maquetar(
      documento([
        { tipo: "parrafo", texto: `Primera línea\nSegunda línea` },
        { tipo: "parrafo", texto: largo },
        { tipo: "parrafo", texto: sinEspacios },
      ]),
      "pie",
      medidor,
    );

    const lista = todosLosTextos(paginas);
    expect(lista).toContain("Primera línea");
    expect(lista).toContain("Segunda línea");
    const palabras = lista.filter((t) => t.startsWith("palabra")).join(" ");
    expect(palabras).toBe(largo);
    const equis = lista.filter((t) => /^x+$/.test(t));
    expect(equis.length).toBeGreaterThan(1);
    expect(equis.join("")).toBe(sinEspacios);
    for (const t of paginas.flatMap(textos))
      expect(medidor.ancho(t.texto, t.fuente, t.tamano)).toBeLessThanOrEqual(anchoUtil + 0.01);
    dentroDeLosMargenes(paginas);
  });

  it("continúa en la página siguiente una celda que no entra entera en una página", () => {
    const enorme = Array.from({ length: 140 }, (_, i) => `renglón ${i + 1}`).join("\n");
    const paginas = maquetar(
      documento([
        {
          tipo: "tabla",
          columnas: [
            { titulo: "Suceso", ancho: 1 },
            { titulo: "Novedad", ancho: 3 },
          ],
          filas: [["S-001", enorme]],
          siVacia: "",
        },
      ]),
      "pie",
      medidor,
    );

    expect(paginas.length).toBeGreaterThan(1);
    const renglones = todosLosTextos(paginas).filter((t) => t.startsWith("renglón "));
    expect(renglones).toEqual(enorme.split("\n"));
    dentroDeLosMargenes(paginas);
  });

  it("no deja el título de una sección solo al pie de una página", () => {
    const relleno = Array.from({ length: 300 }, () => "relleno").join(" ");
    let paginas: Pagina[] = [];
    // Busca un relleno que deje el título justo al final de la primera página.
    for (let n = 1; n < 80; n++) {
      const bloques: Documento["bloques"] = [
        ...Array.from({ length: n }, () => ({ tipo: "parrafo" as const, texto: relleno.slice(0, 80) })),
        { tipo: "seccion", titulo: "Medidas" },
        { tipo: "parrafo", texto: "Primera medida" },
      ];
      paginas = maquetar(documento(bloques), "pie", medidor);
      if (paginas.length > 1) break;
    }
    const conTitulo = paginas.find((p) => textos(p).some((t) => t.texto === "Medidas"));
    expect(textos(conTitulo as Pagina).some((t) => t.texto === "Primera medida")).toBe(true);
  });

  it("rechaza tablas mal armadas por la plantilla en lugar de perder datos o no terminar", () => {
    const columnas = [
      { titulo: "Suceso", ancho: 1 },
      { titulo: "Novedad", ancho: 3 },
    ];
    expect(() =>
      maquetar(documento([{ tipo: "tabla", columnas, filas: [["S-1", "a", "b"]], siVacia: "" }]), "pie", medidor),
    ).toThrow(/La fila 0 tiene 3 celdas y la tabla 2 columnas/);
    const tituloEnorme = Array.from({ length: 200 }, (_, i) => `t${i}`).join("\n");
    expect(() =>
      maquetar(
        documento([{ tipo: "tabla", columnas: [{ titulo: tituloEnorme, ancho: 1 }], filas: [["x"]], siVacia: "" }]),
        "pie",
        medidor,
      ),
    ).toThrow(/no dejan lugar/);
  });

  it("cambia por «?» los caracteres que la fuente del PDF no puede dibujar", () => {
    const paginas = maquetar(documento([{ tipo: "parrafo", texto: "Vía ≥ 2 km\tñandú 🚆 — “ok”" }]), "pie", medidor);
    expect(todosLosTextos(paginas)).toContain("Vía ? 2 km ñandú ? — “ok”");
  });
});
