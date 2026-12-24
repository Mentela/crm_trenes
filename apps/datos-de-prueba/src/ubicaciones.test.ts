// Los extremos de cada lugar son los que da la fuente (T1-375): el origen y el destino de los sucesos salen de ahí.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { UBICACIONES } from "./ubicaciones.ts";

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
});
