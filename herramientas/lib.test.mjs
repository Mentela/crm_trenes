import { describe, expect, it } from "vitest";
import {
  elegirTanda,
  esArchivoDeRequisitos,
  esDeControl,
  etapaEnCurso,
  evaluarPR,
  importsDe,
  parchesPorArchivo,
  parsearRequisitos,
  parsearTarea,
  requisitosEnTests,
  resumenParaOrquestador,
  violacionesDeEsquema,
  violacionesDeImport,
} from "./lib.mjs";

const paquetes = [
  { nombre: "@crm/nucleo", tipo: "plataforma", carpeta: "plataforma/nucleo" },
  { nombre: "@crm/sucesos", tipo: "modulos", carpeta: "modulos/sucesos" },
  { nombre: "@crm/peaje", tipo: "modulos", carpeta: "modulos/peaje" },
  { nombre: "@crm/material-rodante", tipo: "modulos", carpeta: "modulos/material-rodante" },
  { nombre: "@crm/api", tipo: "apps", carpeta: "apps/api" },
];
const [nucleo, sucesos, , , api] = paquetes;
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
    expect(violaciones(sucesos, "../sucesos", "modulos/sucesos/index.ts")).toEqual([]);
  });

  it("la app puede importar módulos, pero nadie importa una app", () => {
    expect(violaciones(api, "@crm/sucesos")).toEqual([]);
    expect(violaciones(sucesos, "@crm/api")).toHaveLength(1);
  });

  it("detecta imports estáticos, dinámicos, de efecto y require", () => {
    const codigo = `import { a } from "x";\nexport * from './y.ts';\nawait import("z");\nimport "w";\nimport type { T } from "@crm/nucleo";\nconst q = require("q");`;
    expect(importsDe(codigo)).toEqual(["x", "./y.ts", "z", "w", "@crm/nucleo", "q"]);
  });

  it("un comentario con apóstrofe dentro de un import multilínea no lo esconde", () => {
    const codigo = `import {\n  a, // don't\n  b,\n} from "@crm/peaje/dominio";`;
    expect(importsDe(codigo)).toEqual(["@crm/peaje/dominio"]);
  });

  it("ignora imports que solo aparecen en comentarios", () => {
    expect(importsDe(`// import { x } from "@crm/peaje";\n/* require("y") */`)).toEqual([]);
  });

  it("un módulo no consulta tablas del esquema de otro módulo", () => {
    const sql = "select * from peaje.tarifa t join sucesos.suceso s on true";
    expect(
      violacionesDeEsquema({ archivo: "modulos/sucesos/db/x.sql", codigo: sql, paquete: sucesos, paquetes }),
    ).toEqual([
      'modulos/sucesos/db/x.sql: usa una tabla del esquema "peaje", que es de otro módulo; usá sus contratos o eventos',
    ]);
    const kysely = `db.selectFrom("material_rodante.vagon").selectAll()`;
    expect(
      violacionesDeEsquema({ archivo: "modulos/sucesos/src/a.ts", codigo: kysely, paquete: sucesos, paquetes }),
    ).toHaveLength(1);
    const propio = `db.selectFrom("sucesos.suceso"); const x = peaje.map((p) => p);`;
    expect(
      violacionesDeEsquema({ archivo: "modulos/sucesos/src/a.ts", codigo: propio, paquete: sucesos, paquetes }),
    ).toEqual([]);
  });
});

describe("requisitos y trazabilidad", () => {
  it("lee id y estado de cada requisito", () => {
    const texto =
      "# PLA\n\n### REQ-PLA-001 · Uno\n\n- Fuente: x\n- Estado: hecho\n\n### REQ-PLA-002 · Dos\n\n- Estado: pendiente\n";
    expect(parsearRequisitos(texto)).toEqual([
      { id: "REQ-PLA-001", estado: "hecho", archivo: "" },
      { id: "REQ-PLA-002", estado: "pendiente", archivo: "" },
    ]);
  });

  it("README.md no es un archivo de requisitos", () => {
    expect(esArchivoDeRequisitos("plan/requisitos/README.md")).toBe(false);
    expect(esArchivoDeRequisitos("plan/requisitos/SUC.md")).toBe(true);
    expect(esArchivoDeRequisitos("plan\\requisitos\\PLA.md")).toBe(true);
  });

  it("cuenta solo requisitos en títulos de tests que corren", () => {
    const codigo = [
      `it("REQ-SUC-001: avisa a las 18 h", () => {});`,
      `test.concurrent('REQ-SUC-002 y REQ-SUC-003', async () => {});`,
      // Armado por partes para que el pre-commit no lo tome como un test salteado de verdad.
      `${["it", "skip"].join(".")}("REQ-SUC-004: salteado", () => {});`,
      `// it("REQ-SUC-005: comentado")`,
      `const x = "REQ-SUC-006"; // mención suelta`,
      "describe(`REQ-SUC-007 · bloque`, () => {});",
    ].join("\n");
    expect(requisitosEnTests(codigo).sort()).toEqual(["REQ-SUC-001", "REQ-SUC-002", "REQ-SUC-003", "REQ-SUC-007"]);
  });
});

const tarea = (id, extra = {}) => ({
  id,
  titulo: id,
  etapa: 0,
  modulo: id,
  estado: "lista",
  depende: [],
  requisitos: [],
  requiere_humano: false,
  ...extra,
});

describe("tareas", () => {
  const frontmatter = (cuerpo) => `---\n${cuerpo}\n---\n`;
  const completa =
    "id: T0-03\ntitulo: Auditoría\netapa: 0\nmodulo: plataforma/auditoria\nestado: lista\ndepende: [T0-02] \nrequisitos: []\nrequiere_humano: false";

  it("lee el frontmatter de una tarea, con espacios al final", () => {
    expect(parsearTarea(frontmatter(completa))).toMatchObject({
      id: "T0-03",
      etapa: 0,
      depende: ["T0-02"],
      requisitos: [],
      requiere_humano: false,
    });
  });

  it("rechaza frontmatter mal formado con un mensaje claro", () => {
    expect(() => parsearTarea(frontmatter(completa.replace("depende: [T0-02] ", "depende: T0-02")), "x.md")).toThrow(
      /lista/,
    );
    expect(() => parsearTarea(frontmatter(completa.replace("estado: lista", "estado: hecho")), "x.md")).toThrow(
      /estado "hecho" inválido/,
    );
    expect(() => parsearTarea(frontmatter(completa.replace("requiere_humano: false", "")), "x.md")).toThrow(
      /requiere_humano/,
    );
    expect(() => parsearTarea("sin frontmatter", "x.md")).toThrow(/frontmatter/);
  });

  it("elige tareas listas, con dependencias hechas y de módulos distintos", () => {
    const tareas = [
      tarea("T0-01", { modulo: "a", estado: "hecha" }),
      tarea("T0-02", { modulo: "b", depende: ["T0-01"] }),
      tarea("T0-03", { modulo: "b" }),
      tarea("T0-04", { modulo: "c", depende: ["T0-05"] }),
      tarea("T0-05", { modulo: "d" }),
      tarea("T0-10", { modulo: "e" }),
    ];
    expect(elegirTanda(tareas, 2).map((t) => t.id)).toEqual(["T0-02", "T0-05"]);
    expect(elegirTanda(tareas, 4).map((t) => t.id)).toEqual(["T0-02", "T0-05", "T0-10"]);
  });

  it("no vuelve a elegir tareas con PR abierta", () => {
    const tareas = [tarea("T0-02"), tarea("T0-03")];
    expect(elegirTanda(tareas, 4, { excluir: ["T0-02"] }).map((t) => t.id)).toEqual(["T0-03"]);
  });

  it("no adelanta tareas de la etapa siguiente hasta cerrar la actual", () => {
    const tareas = [tarea("T0-30", { estado: "en-curso" }), tarea("T1-01", { etapa: 1 })];
    expect(etapaEnCurso(tareas)).toBe(0);
    expect(elegirTanda(tareas, 4)).toEqual([]);
    const cerrada = [tarea("T0-30", { estado: "hecha" }), tarea("T1-01", { etapa: 1 })];
    expect(elegirTanda(cerrada, 4).map((t) => t.id)).toEqual(["T1-01"]);
  });

  it("calcula si la etapa está completa sin depender de un agente", () => {
    expect(resumenParaOrquestador([tarea("T0-01", { estado: "hecha" })], 4)).toMatchObject({
      etapaActual: null,
      etapaCompleta: true,
      tareas: [],
    });
    expect(resumenParaOrquestador([tarea("T0-01", { estado: "bloqueada" })], 4)).toMatchObject({
      etapaActual: 0,
      etapaCompleta: false,
      pendientesDeLaEtapa: ["T0-01:bloqueada"],
    });
  });
});

describe("evaluación de una PR antes de integrarla", () => {
  const fm = (extra = {}) => {
    const campos = {
      id: "T0-02",
      titulo: "Base",
      etapa: "0",
      modulo: "plataforma/db",
      estado: "lista",
      depende: "[T0-01]",
      requisitos: "[REQ-PLA-002]",
      requiere_humano: "false",
      ...extra,
    };
    return `---\n${Object.entries(campos)
      .map(([k, v]) => `${k}: ${v}`)
      .join("\n")}\n---\n\n## Notas\n`;
  };
  const db = { ...tarea("T0-02", { modulo: "plataforma/db" }), archivo: "plan/tareas/T0-02-db.md" };
  const textos = { textoBase: fm(), textoCabeza: fm({ estado: "hecha" }) };
  const M = (ruta) => ({ estado: "M", ruta });
  const A = (ruta) => ({ estado: "A", ruta });
  const D = (ruta) => ({ estado: "D", ruta });
  const pr = (extra = {}) => ({
    base: "desarrollo",
    rama: "tarea/T0-02",
    otroRepo: false,
    archivos: [
      A("plataforma/db/src/index.ts"),
      A("plataforma/db/package.json"),
      M("plan/tareas/T0-02-db.md"),
      M("pnpm-lock.yaml"),
    ],
    parches: {},
    etiquetas: [],
    ...extra,
  });
  const con = (...archivos) => pr({ archivos: [...pr().archivos, ...archivos] });

  it("una PR dentro de su módulo, contra desarrollo, sin etiqueta y con la tarea en hecha se integra", () => {
    expect(evaluarPR(pr(), db, textos)).toMatchObject({ integrable: true, requiereHumano: [], bloqueante: [] });
  });

  it("nunca integra una PR que no apunta a desarrollo, de otra rama o de un fork", () => {
    expect(evaluarPR(pr({ base: "master" }), db, textos).bloqueante[0]).toMatch(/master/);
    expect(evaluarPR(pr({ rama: "tarea/T0-03" }), db, textos).integrable).toBe(false);
    expect(evaluarPR(pr({ otroRepo: true }), db, textos).integrable).toBe(false);
  });

  it("respeta requiere_humano de la tarea (leída de desarrollo) y la etiqueta", () => {
    expect(evaluarPR(pr(), { ...db, requiere_humano: true }, textos).requiereHumano[0]).toMatch(/requiere_humano/);
    expect(evaluarPR(pr({ etiquetas: ["requiere-humano"] }), db, textos).integrable).toBe(false);
  });

  it("no integra una PR que toca los controles del repo, en la raíz o anidados", () => {
    for (const archivo of [
      ".github/workflows/ci.yml",
      "herramientas/limites.mjs",
      ".claude/delta4c.json",
      "vitest.config.ts",
      "package.json",
      "docker-compose.yml",
      "infra/keycloak/realm.json",
      ".env.example",
      "plataforma/db/CLAUDE.md",
      "plataforma/db/.claude/settings.json",
      "plataforma/db/vitest.config.ts",
      "plataforma/db/biome.json",
    ]) {
      const r = evaluarPR(con(A(archivo)), db, textos);
      expect(r.integrable, archivo).toBe(false);
      expect(r.tocaSeguridad, archivo).toBe(true);
    }
  });

  it("un archivo de control renombrado al módulo se ve como borrado: no se integra", () => {
    // git diff --no-renames: el renombre llega como D de la ruta vieja + A de la nueva
    const r = evaluarPR(con(D("vitest.config.ts"), A("plataforma/db/vitest.config.ts")), db, textos);
    expect(r.integrable).toBe(false);
    expect(esDeControl("vitest.config.ts")).toBe(true);
    expect(esDeControl("plataforma/db/src/vitest.ts")).toBe(false);
  });

  it("identidad, auditoría y archivos siempre los aprueba una persona", () => {
    const identidad = { ...db, id: "T0-06", modulo: "plataforma/identidad", archivo: "plan/tareas/T0-06-identidad.md" };
    const r = evaluarPR(
      pr({ rama: "tarea/T0-06", archivos: [A("plataforma/identidad/src/a.ts"), M("plan/tareas/T0-06-identidad.md")] }),
      identidad,
      { textoBase: fm({ id: "T0-06" }), textoCabeza: fm({ id: "T0-06", estado: "hecha" }) },
    );
    expect(r.integrable).toBe(false);
    expect(r.requiereHumano.join()).toMatch(/esqueleto/);
  });

  it("una PR no puede cambiar el frontmatter de su tarea más allá del estado", () => {
    for (const cambio of [{ modulo: "plataforma/identidad" }, { requiere_humano: "true" }, { depende: "[]" }]) {
      const r = evaluarPR(pr(), db, { textoBase: fm(), textoCabeza: fm({ estado: "hecha", ...cambio }) });
      expect(r.integrable, JSON.stringify(cambio)).toBe(false);
    }
    const sigueLista = evaluarPR(pr(), db, { textoBase: fm(), textoCabeza: fm({ estado: "lista" }) });
    expect(sigueLista.integrable).toBe(false);
  });

  it("borrar la tarea bloquea la integración", () => {
    const r = evaluarPR(pr({ archivos: [A("plataforma/db/src/a.ts"), D("plan/tareas/T0-02-db.md")] }), db, {
      textoBase: fm(),
    });
    expect(r.bloqueante.join()).toMatch(/borra/);
  });

  it("no integra una PR que toca otro módulo u otra tarea", () => {
    expect(evaluarPR(con(M("modulos/peaje/src/a.ts")), db, textos).requiereHumano.join()).toMatch(/fuera de/);
    expect(evaluarPR(con(M("plan/tareas/T0-03-auditoria.md")), db, textos).integrable).toBe(false);
    const dbx = { ...db, modulo: "plataforma/db" };
    expect(evaluarPR(con(A("plataforma/dbx/src/a.ts")), dbx, textos).integrable).toBe(false);
  });

  it("los ADR solo se agregan, nuevos y en Propuesta", () => {
    const nuevo = "+# 0009. Algo\n+\n+Estado: Propuesta · Fecha: 2026-12-01\n";
    expect(evaluarPR(con(A("docs/adr/0009-algo.md")), db, textos, {}).integrable, "sin parche no sabe el estado").toBe(
      false,
    );
    expect(
      evaluarPR(
        pr({ archivos: [...pr().archivos, A("docs/adr/0009-algo.md")], parches: { "docs/adr/0009-algo.md": nuevo } }),
        db,
        textos,
      ).integrable,
    ).toBe(true);
    expect(evaluarPR(con(M("docs/adr/0001-monolito-modular-typescript.md")), db, textos).integrable).toBe(false);
    const aceptado = "+Estado: Propuesta\n+Más abajo dice Aceptada\n";
    expect(
      evaluarPR(
        pr({ archivos: [...pr().archivos, A("docs/adr/0009-x.md")], parches: { "docs/adr/0009-x.md": aceptado } }),
        db,
        textos,
      ).integrable,
    ).toBe(false);
  });

  it("de los requisitos de otro módulo solo cambia la línea Estado; la arquitectura solo suma líneas", () => {
    const req = "plan/requisitos/PLA.md";
    const soloEstado = "@@ -1 +1 @@\n-- Estado: pendiente\n+- Estado: hecho\n";
    expect(
      evaluarPR(pr({ archivos: [...pr().archivos, M(req)], parches: { [req]: soloEstado } }), db, textos).integrable,
    ).toBe(true);
    const borraUno = "@@ -1,2 +0,0 @@\n-### REQ-PLA-006 · Acceso\n-- Estado: pendiente\n";
    expect(
      evaluarPR(pr({ archivos: [...pr().archivos, M(req)], parches: { [req]: borraUno } }), db, textos).integrable,
    ).toBe(false);
    const arq = "docs/arquitectura.md";
    expect(
      evaluarPR(pr({ archivos: [...pr().archivos, M(arq)], parches: { [arq]: "+- ejemplo: x.ts\n" } }), db, textos)
        .integrable,
    ).toBe(true);
    expect(
      evaluarPR(
        pr({ archivos: [...pr().archivos, M(arq)], parches: { [arq]: "-- Toda escritura pasa por aplicacion\n" } }),
        db,
        textos,
      ).integrable,
    ).toBe(false);
  });

  it("el lockfile solo cambia junto con el package.json del módulo", () => {
    const sinPaquete = pr({
      archivos: [A("plataforma/db/src/a.ts"), M("plan/tareas/T0-02-db.md"), M("pnpm-lock.yaml")],
    });
    expect(evaluarPR(sinPaquete, db, textos).integrable).toBe(false);
  });

  it("una PR de tarea bloqueada solo trae la tarea y ADR nuevos, y es la única que se integra sin revisión", () => {
    const bloq = { textoBase: fm(), textoCabeza: fm({ estado: "bloqueada" }) };
    const adr = "docs/adr/0009-orm.md";
    const ok = pr({
      archivos: [M("plan/tareas/T0-02-db.md"), A(adr)],
      parches: { [adr]: "+Estado: Propuesta · Fecha: 2026-12-01\n" },
    });
    expect(evaluarPR(ok, db, bloq, { sinRevision: true })).toMatchObject({ integrable: true, bloqueada: true });
    const conCodigo = pr({ archivos: [M("plan/tareas/T0-02-db.md"), A("plataforma/db/src/a.ts")] });
    expect(evaluarPR(conCodigo, db, bloq).integrable).toBe(false);
    // "estado: bloqueada" en otro archivo no convierte la PR en un bloqueo
    expect(evaluarPR(pr(), db, textos, { sinRevision: true }).bloqueante.join()).toMatch(/sin revisión/);
  });

  it("decide qué revisores hacen falta por los archivos, no por lo que declara el autor", () => {
    expect(evaluarPR(pr(), db, textos)).toMatchObject({ tocaSeguridad: true, tocaUI: false });
    const web = { ...db, id: "T0-10", modulo: "apps/web", archivo: "plan/tareas/T0-10-web-shell.md" };
    const r = evaluarPR(
      pr({ rama: "tarea/T0-10", archivos: [A("apps/web/src/App.tsx"), M("plan/tareas/T0-10-web-shell.md")] }),
      web,
      { textoBase: fm({ id: "T0-10" }), textoCabeza: fm({ id: "T0-10", estado: "hecha" }) },
    );
    expect(r).toMatchObject({ integrable: true, tocaUI: true });
  });

  it("separa un diff de git por archivo, también altas y borrados", () => {
    const diff = [
      "diff --git a/x.ts b/x.ts",
      "--- a/x.ts",
      "+++ b/x.ts",
      "@@ -1 +1 @@",
      "-a",
      "+b",
      "diff --git a/borrado.ts b/borrado.ts",
      "deleted file mode 100644",
      "--- a/borrado.ts",
      "+++ /dev/null",
      "@@ -1 +0,0 @@",
      "-c",
    ].join("\n");
    const parches = parchesPorArchivo(diff);
    expect(Object.keys(parches).sort()).toEqual(["borrado.ts", "x.ts"]);
    expect(parches["x.ts"]).toContain("+b");
  });
});
