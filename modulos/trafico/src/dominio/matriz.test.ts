// Matriz de cumplimiento del técnico 9.2 y 9.3 (REQ-TRA-002): cada inciso con los requisitos que lo citan en su
// fuente y su estado, generada desde plan/requisitos.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  INCISOS_DEL_TECNICO_9,
  matrizDeCumplimiento,
  matrizEnMarkdown,
  referenciasAlTecnico,
  requisitosDe,
} from "./matriz.ts";

describe("referencias al técnico en la fuente de un requisito", () => {
  it("REQ-TRA-002: lee artículo e inciso, varios incisos seguidos y vuelve a leer después de un «;»", () => {
    expect(
      referenciasAlTecnico(
        "Técnico 9.2.1 inc. 1 (procesos operativos estandarizados) e inc. 3 (trazabilidad); reglamento, art. 151",
      ),
    ).toEqual([
      { articulo: "9.2.1", inciso: 1 },
      { articulo: "9.2.1", inciso: 3 },
    ]);
    expect(referenciasAlTecnico("Técnico 9.2.5 y 9.2.6; RO art. 131")).toEqual([
      { articulo: "9.2.5", inciso: null },
      { articulo: "9.2.6", inciso: null },
    ]);
  });

  it("REQ-TRA-002: no confunde el contrato con el técnico, ni en otro segmento ni en el mismo", () => {
    expect(referenciasAlTecnico("Contrato 9.3.1 y 9.3.2; PBCG 3.2.2.5; técnico 20.1 a 20.4")).toEqual([
      { articulo: "20.1", inciso: null },
      { articulo: "20.4", inciso: null },
    ]);
    expect(referenciasAlTecnico("contrato 7.7.1; técnico 9.1.3 y contrato 5.3.1 inc. 3 (sistema)")).toEqual([
      { articulo: "9.1.3", inciso: null },
    ]);
  });

  it("REQ-TRA-002: ignora lo que está entre paréntesis y entre comillas", () => {
    expect(
      referenciasAlTecnico("Contrato 5.2.1 inc. 7 (mantener o proponer otro que cumpla el técnico art. 9)"),
    ).toEqual([]);
    expect(referenciasAlTecnico("Técnico 9.3.1 inc. 3 («Sistema de Control 9.9.9»)")).toEqual([
      { articulo: "9.3.1", inciso: 3 },
    ]);
  });
});

const TRA = `# Requisitos de prueba

### REQ-TRA-004 · Procesos estandarizados

- Fuente: Técnico 9.2.1 inc. 1 (procesos) e inc. 3 (trazabilidad); reglamento operativo, art. 151
- Estado: hecho

### REQ-TRA-024 · Registro electrónico

- Fuente: Técnico 9.2.5 y 9.2.1 inc. 5
- Estado: en-curso

### REQ-TRA-099 · Sin fuente del técnico

- Fuente: Contrato 9.3.1
`;

const PLA = `### REQ-PLA-004 · Integraciones

- Fuente: Técnico 9.3.1 (integraciones)
- Estado: pendiente
`;

describe("matriz", () => {
  const requisitos = [...requisitosDe(TRA, "TRA.md"), ...requisitosDe(PLA, "PLA.md")];

  it("REQ-TRA-002: lee id, título, fuente y estado de cada requisito (sin estado, pendiente)", () => {
    expect(requisitos.map(({ id, titulo, estado, archivo }) => ({ id, titulo, estado, archivo }))).toEqual([
      { id: "REQ-TRA-004", titulo: "Procesos estandarizados", estado: "hecho", archivo: "TRA.md" },
      { id: "REQ-TRA-024", titulo: "Registro electrónico", estado: "en-curso", archivo: "TRA.md" },
      { id: "REQ-TRA-099", titulo: "Sin fuente del técnico", estado: "pendiente", archivo: "TRA.md" },
      { id: "REQ-PLA-004", titulo: "Integraciones", estado: "pendiente", archivo: "PLA.md" },
    ]);
  });

  it("REQ-TRA-002: lista cada inciso del técnico 9.2 y 9.3 con los requisitos que lo cubren y su estado", () => {
    const matriz = matrizDeCumplimiento(requisitos);
    expect(matriz.map((f) => f.inciso.clave)).toEqual(INCISOS_DEL_TECNICO_9.map((i) => i.clave));
    const fila = (clave: string) => matriz.find((f) => f.inciso.clave === clave);
    expect(fila("9.2.1 inc. 1")).toMatchObject({
      requisitos: [{ id: "REQ-TRA-004", estado: "hecho" }],
      estado: "cubierto",
    });
    expect(fila("9.2.1 inc. 2")).toMatchObject({ requisitos: [], estado: "sin-requisitos" });
    expect(fila("9.2.1 inc. 5")).toMatchObject({ requisitos: [{ id: "REQ-TRA-024" }], estado: "en-curso" });
    expect(fila("9.2.5")).toMatchObject({ requisitos: [{ id: "REQ-TRA-024" }], estado: "en-curso" });
    // Un artículo citado sin inciso cubre todos sus incisos.
    for (const clave of ["9.3.1 inc. 1", "9.3.1 inc. 2", "9.3.1 inc. 3"]) {
      expect(fila(clave)).toMatchObject({ requisitos: [{ id: "REQ-PLA-004" }], estado: "pendiente" });
    }
  });

  it("REQ-TRA-002: un inciso con requisitos hechos y pendientes está en curso", () => {
    const mezcla = requisitosDe(
      `${TRA}\n### REQ-TRA-005 · Otro\n\n- Fuente: Técnico 9.2.1 inc. 1\n- Estado: pendiente\n`,
    );
    expect(matrizDeCumplimiento(mezcla).find((f) => f.inciso.clave === "9.2.1 inc. 1")?.estado).toBe("en-curso");
    const bloqueado = requisitosDe("### REQ-TRA-006 · B\n\n- Fuente: Técnico 9.2.4\n- Estado: bloqueado\n");
    expect(matrizDeCumplimiento(bloqueado).find((f) => f.inciso.clave === "9.2.4")?.estado).toBe("pendiente");
  });

  it("REQ-TRA-002: la matriz sale en Markdown con una fila por inciso", () => {
    const texto = matrizEnMarkdown(matrizDeCumplimiento(requisitos));
    expect(texto).toContain("| Inciso | Qué pide | Requisitos | Estado |");
    expect(texto).toContain(
      "| 9.2.1 inc. 1 | Estandarización de procesos de operación y logística | REQ-TRA-004 (hecho) | cubierto |",
    );
    expect(texto).toContain("| 9.2.1 inc. 2 |");
    expect(texto).toContain("| — | sin-requisitos |");
    expect(
      texto
        .trim()
        .split("\n")
        .filter((l) => l.startsWith("| 9.")).length,
    ).toBe(INCISOS_DEL_TECNICO_9.length);
  });
});

describe("matriz desde plan/requisitos", () => {
  it("REQ-TRA-002: se genera desde plan/requisitos/TRA.md y los demás archivos de requisitos", async () => {
    const carpeta = path.resolve(import.meta.dirname, "../../../../plan/requisitos");
    const archivos = (await readdir(carpeta)).filter((a) => /^[A-Z]{2,4}\.md$/.test(a));
    expect(archivos).toContain("TRA.md");
    const requisitos = (
      await Promise.all(archivos.map(async (a) => requisitosDe(await readFile(path.join(carpeta, a), "utf8"), a)))
    ).flat();
    const matriz = matrizDeCumplimiento(requisitos);
    const ids = (clave: string) => matriz.find((f) => f.inciso.clave === clave)?.requisitos.map((r) => r.id) ?? [];
    // Los que ya citan cada inciso en su fuente (pueden sumarse otros, nunca desaparecer sin cambiar su fuente).
    expect(ids("9.2.1 inc. 1")).toContain("REQ-TRA-004");
    expect(ids("9.2.5")).toContain("REQ-TRA-024");
    expect(ids("9.3.1 inc. 2")).toContain("REQ-BOL-001");
    expect(ids("9.3.1 inc. 3")).toContain("REQ-STC-001");
    expect(ids("9.3.2")).toContain("REQ-STC-020");
    expect(matriz).toHaveLength(INCISOS_DEL_TECNICO_9.length);
  });
});
