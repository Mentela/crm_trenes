// Los extremos de cada lugar son los que da la fuente (T1-375): el origen y el destino de los sucesos salen de ahí.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LINEAS_DE_LA_RED, OBRAS_DE_LAS_FUENTES, PASOS_DE_LAS_FUENTES } from "./lugaresDeLaRed.ts";
import { type Linea, UBICACIONES } from "./ubicaciones.ts";

const HALLAZGOS = path.resolve(import.meta.dirname, "../../../docs/fuentes/hallazgos");

describe("ubicaciones", () => {
  it("el tramo del ramal C3 va del empalme con el S1 a Barranqueras, como en la fuente", () => {
    const fuente = readFileSync(path.join(HALLAZGOS, "18_OCR_PBCP_LB_p171-245.md"), "utf8");
    const tramo = fuente.match(
      /Empalme Ramal (\w+) \/ Ramal (\w+) \(km ([\d,]+), Ramal C3\) a Estación (\w+) \(km (\d+)\+(\d+), Ramal C3\)/,
    );
    if (!tramo) throw new Error("la fuente ya no trae el tramo del ramal C3");
    const [, ramal, otro, desde, estacion, km, metros] = tramo;
    expect(UBICACIONES.belgrano.filter((u) => u.ramal === "c3")).toEqual([
      {
        ramal: "c3",
        desde: Number(desde?.replace(",", ".")),
        hasta: Number(`${km}.${metros}`),
        entre: [`Empalme ${ramal}/${otro}`, estacion],
      },
    ]);
  });

  it("todos los lugares de los sucesos caen en un tramo de la red de prueba, dentro de su límite", () => {
    for (const linea of Object.keys(UBICACIONES) as Linea[]) {
      for (const { ramal, desde, hasta } of UBICACIONES[linea]) {
        const suyo = LINEAS_DE_LA_RED[linea].ramales.find((r) => r.codigo.toLowerCase() === ramal);
        expect(hasta, ramal).toBeLessThanOrEqual(suyo?.limite?.km ?? Number.POSITIVE_INFINITY);
        const tramos = suyo?.tramos.filter((t) => t.desde <= desde && t.hasta >= hasta);
        expect(tramos, `${ramal} ${desde}`).toHaveLength(1);
      }
    }
  });
});

describe("la red de prueba", () => {
  const ramales = Object.values(LINEAS_DE_LA_RED).flatMap((l) => l.ramales);
  const leida = (archivo: string) => readFileSync(path.join(HALLAZGOS, archivo), "utf8");
  /** Como la escriben las fuentes: `976,203`, `22,1`, `964`, `986+400`. */
  const formas = (km: number) => {
    const [enteros, metros] = km.toFixed(3).split(".") as [string, string];
    const cortos = metros.replace(/0+$/, "");
    return [`${enteros},${metros}`, `${enteros}+${metros}`, cortos ? `${enteros},${cortos}` : enteros];
  };
  const figura = (donde: string, km: number) =>
    formas(km).some((f) => new RegExp(`(?<![\\d,.])${f.replace("+", "\\+")}(?![\\d]|,\\d)`).test(donde));

  it("cada progresiva que cita una fuente figura en ella", () => {
    const citadas = ramales.flatMap(({ codigo, tramos, estaciones, limite }) => [
      ...tramos.flatMap((t) => [t.desde, t.hasta].map((km) => ({ codigo, km, fuentes: t.fuentes }))),
      ...[...estaciones, ...(limite ? [limite] : [])].map(({ km, fuente }) => ({ codigo, km, fuentes: [fuente] })),
    ]);
    const puntos = [...Object.values(PASOS_DE_LAS_FUENTES), ...Object.values(OBRAS_DE_LAS_FUENTES)]
      .flat()
      .map(([codigo, km, , , , fuente]) => ({ codigo, km, fuentes: [fuente] }));
    expect(puntos.filter((c) => c.fuentes[0] !== "inventado")).toHaveLength(6);
    citadas.push(...puntos);
    const deFuentes = citadas.filter((c) => c.fuentes.every((f) => f.endsWith(".md")));
    expect(deFuentes.length).toBeGreaterThan(40);
    expect(deFuentes.filter((c) => !c.fuentes.some((f) => figura(leida(f), c.km)))).toEqual([]);
  });

  it("una estación cita una fuente solo si esa fuente la nombra en el renglón de su km", () => {
    const simple = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    const citan = ramales.flatMap((r) => r.estaciones).filter((e) => e.fuente.endsWith(".md"));
    expect(citan.length).toBeGreaterThan(10);
    const laNombra = ({ nombre, km, fuente }: (typeof citan)[number]) =>
      leida(fuente)
        .split("\n")
        .some((renglon) => figura(renglon, km) && simple(renglon).includes(simple(nombre.split(" ").at(-1) as string)));
    expect(citan.filter((e) => !laNombra(e)).map((e) => e.nombre)).toEqual([]);
  });

  it("un código de ramal que no está en las fuentes lo dice", () => {
    for (const { codigo, codigoInventado } of ramales) {
      expect(codigo.startsWith("PRUEBA-"), codigo).toBe(codigoInventado === true);
    }
  });
});
