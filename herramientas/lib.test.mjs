import { describe, expect, it } from "vitest";
import { elegirTanda, importsDe, parsearRequisitos, parsearTarea, violacionesDeImport } from "./lib.mjs";

const paquetes = [
  { nombre: "@crm/nucleo", tipo: "plataforma", carpeta: "plataforma/nucleo" },
  { nombre: "@crm/sucesos", tipo: "modulos", carpeta: "modulos/sucesos" },
  { nombre: "@crm/peaje", tipo: "modulos", carpeta: "modulos/peaje" },
  { nombre: "@crm/api", tipo: "apps", carpeta: "apps/api" },
];
const [nucleo, sucesos, , api] = paquetes;
const violaciones = (paquete, especificador, archivo = `${paquete.carpeta}/src/a.ts`) =>
  violacionesDeImport({ archivo, especificador, paquete, paquetes });

describe("límites entre módulos", () => {
  it("un módulo puede importar la plataforma y los contratos de otro módulo", () => {
    expect(violaciones(sucesos, "@crm/nucleo")).toEqual([]);
    expect(violaciones(sucesos, "@crm/peaje/contratos")).toEqual([]);
  });

  it("un módulo no puede importar el código interno de otro módulo", () => {
    expect(violaciones(sucesos, "@crm/peaje")).toHaveLength(1);
    expect(violaciones(sucesos, "@crm/peaje/dominio/tarifa")).toHaveLength(1);
  });

  it("la plataforma no puede depender de un módulo", () => {
    expect(violaciones(nucleo, "@crm/sucesos/contratos")).toHaveLength(1);
  });

  it("un import relativo no puede salir de su paquete", () => {
    expect(violaciones(sucesos, "../../peaje/src/x.ts", "modulos/sucesos/src/a.ts")).toHaveLength(1);
    expect(violaciones(sucesos, "./dominio/reglas.ts", "modulos/sucesos/src/a.ts")).toEqual([]);
  });

  it("la app puede importar módulos, pero nadie importa una app", () => {
    expect(violaciones(api, "@crm/sucesos")).toEqual([]);
    expect(violaciones(sucesos, "@crm/api")).toHaveLength(1);
  });

  it("detecta imports estáticos, dinámicos y de efecto", () => {
    const codigo = `import { a } from "x";\nexport * from './y.ts';\nawait import("z");\nimport "w";\nimport type { T } from "@crm/nucleo";`;
    expect(importsDe(codigo)).toEqual(["x", "./y.ts", "z", "w", "@crm/nucleo"]);
  });
});

describe("requisitos y tareas", () => {
  it("lee id y estado de cada requisito", () => {
    const texto =
      "# PLA\n\n### REQ-PLA-001 · Uno\n\n- Fuente: x\n- Estado: hecho\n\n### REQ-PLA-002 · Dos\n\n- Estado: pendiente\n";
    expect(parsearRequisitos(texto)).toEqual([
      { id: "REQ-PLA-001", estado: "hecho", archivo: "" },
      { id: "REQ-PLA-002", estado: "pendiente", archivo: "" },
    ]);
  });

  it("lee el frontmatter de una tarea", () => {
    const texto =
      "---\nid: T0-03\nmodulo: plataforma/auditoria\nestado: lista\ndepende: [T0-02]\nrequiere_humano: false\n---\n";
    expect(parsearTarea(texto)).toMatchObject({ id: "T0-03", depende: ["T0-02"], requiere_humano: false });
  });

  it("elige tareas listas, con dependencias hechas y de módulos distintos", () => {
    const tareas = [
      { id: "T0-01", modulo: "a", estado: "hecha" },
      { id: "T0-02", modulo: "b", estado: "lista", depende: ["T0-01"] },
      { id: "T0-03", modulo: "b", estado: "lista", depende: [] },
      { id: "T0-04", modulo: "c", estado: "lista", depende: ["T0-05"] },
      { id: "T0-05", modulo: "d", estado: "lista", depende: [] },
      { id: "T0-10", modulo: "e", estado: "lista", depende: [] },
    ];
    expect(elegirTanda(tareas, 2).map((t) => t.id)).toEqual(["T0-02", "T0-05"]);
    expect(elegirTanda(tareas, 4).map((t) => t.id)).toEqual(["T0-02", "T0-05", "T0-10"]);
  });
});
