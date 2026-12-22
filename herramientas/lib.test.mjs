import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  aflojaElTest,
  archivosDelDiff,
  archivosDeTarea,
  cambiosDeRequisitos,
  cambiosDeRevisionFinal,
  ciclosEntrePaquetes,
  EXPRESIONES_DEL_PRECOMMIT,
  elegirTanda,
  esArchivoDeRequisitos,
  esDeControl,
  etapaEnCurso,
  evaluarPR,
  faltaEnRevisionFinal,
  importsDe,
  lineasCambiadas,
  modulosConocidos,
  motivoParaNoConfiar,
  motivoParaNoIntegrar,
  ocultosParaGit,
  parchesPorArchivo,
  parsearRequisitos,
  parsearTarea,
  pedidoDePR,
  raiz,
  requisitosEnTests,
  resumenParaOrquestador,
  tareaDePlanNueva,
  temasDelRegistro,
  violacionesDeContratos,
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
  // Los temas de plan/revision-final.md, con su número: así se escribe el campo «Tema».
  const TEMAS_DEL_REGISTRO = [
    "1. Actas, inventario inicial y escudo del 9.6.7",
    "2. Plazos y comunicaciones a la CNRT, el Concedente y la AC",
    "3. Datos personales y reservados",
    "4. Quién firma y con qué cargo",
    "5. STC y sistema de tráfico",
    "6. Auditoría encadenada y anclas",
    "7. Exportación completa",
    "8. Identidad y permisos de la base",
    "9. Evidencias que no se pueden borrar",
    "10. Límites de uso",
    "11. Asserts cambiados en tests existentes",
  ];
  const REVISION_FINAL = `# Revisión final\n\n| Tema | Prioridad | Revisado |\n| --- | --- | --- |\n${TEMAS_DEL_REGISTRO.map((t) => `| ${t} | alta | |\n`).join("")}`;
  const faltaEnLaNota = (texto) => faltaEnRevisionFinal(texto, { temas: TEMAS_DEL_REGISTRO });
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
  const db = {
    ...tarea("T0-02", { modulo: "plataforma/db", requisitos: ["REQ-PLA-002"] }),
    archivo: "plan/tareas/T0-02-db.md",
  };
  // pnpm-lock.yaml parseado: la PR de T0-02 agrega su importer con kysely y @crm/nucleo (workspace).
  const LOCK_BASE = {
    lockfileVersion: "9.0",
    settings: { autoInstallPeers: true },
    importers: {
      ".": { devDependencies: { vitest: { specifier: "^5.1.2", version: "5.1.2" } } },
      "plataforma/nucleo": {},
    },
    packages: { "esbuild@0.28.2": { resolution: { integrity: "sha512-esb" }, hasBin: true } },
    snapshots: { "esbuild@0.28.2": {} },
  };
  const lockCabeza = (cambio = (l) => l) => {
    const l = structuredClone(LOCK_BASE);
    l.importers["plataforma/db"] = {
      dependencies: {
        kysely: { specifier: "^0.29.9", version: "0.29.9" },
        "@crm/nucleo": { specifier: "workspace:*", version: "link:../nucleo" },
      },
    };
    l.packages["kysely@0.29.9"] = { resolution: { integrity: "sha512-kys" } };
    l.snapshots["kysely@0.29.9"] = {};
    return cambio(l) ?? l;
  };
  const PAQUETE = JSON.stringify({
    name: "@crm/db",
    scripts: { typecheck: "tsc --noEmit -p ." },
    dependencies: { kysely: "^0.29.9", "@crm/nucleo": "workspace:*" },
  });
  const textos = {
    textoBase: fm(),
    textoCabeza: fm({ estado: "hecha" }),
    lockfile: { base: LOCK_BASE, cabeza: lockCabeza() },
    paquetes: { "plataforma/db/package.json": { base: undefined, cabeza: PAQUETE } },
    revisionFinal: REVISION_FINAL,
  };
  const M = (ruta) => ({ estado: "M", ruta, modo: "100644" });
  const A = (ruta) => ({ estado: "A", ruta, modo: "100644" });
  const D = (ruta) => ({ estado: "D", ruta, modo: "100644" });
  // Parches de texto como los que arma pr.mjs (git diff --text con prefijos a/ b/).
  const PARCHES = {
    "pnpm-lock.yaml":
      "--- a/pnpm-lock.yaml\n+++ b/pnpm-lock.yaml\n@@ -10,2 +10,5 @@\n   plataforma/db:\n+    dependencies:\n+      kysely:\n+        specifier: ^0.29.9\n",
    "plataforma/db/package.json":
      '--- /dev/null\n+++ b/plataforma/db/package.json\n@@ -0,0 +1,3 @@\n+{\n+  "dependencies": { "kysely": "^0.29.9" }\n+}\n',
  };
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
    etiquetas: [],
    ...extra,
    parches: { ...PARCHES, ...(extra.parches ?? {}) },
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
    expect(evaluarPR(pr(), { ...db, requiere_humano: true }, textos).sensible[0]).toMatch(/requiere_humano/);
    expect(evaluarPR(pr(), { ...db, requiere_humano: true }, textos).integrable, "sin anotar").toBe(false);
    expect(evaluarPR(pr({ etiquetas: ["requiere-humano"] }), db, textos).integrable).toBe(false);
    for (const etiqueta of ["requiere-humano", "Requiere-Humano", "REQUIERE-HUMANO"])
      expect(evaluarPR(pr({ etiquetas: ["sensible", etiqueta] }), db, textos).requiereHumano, etiqueta).toEqual([
        "tiene la etiqueta requiere-humano",
      ]);
  });

  it("un enlace simbólico agregado o cambiado frena en cualquier ruta", () => {
    const ruta = "plataforma/db/src/enlace.ts";
    for (const estado of ["A", "M", "T"])
      expect(evaluarPR(con({ estado, ruta, modo: "120000" }), db, textos).requiereHumano, estado).toEqual([
        `agrega o cambia enlaces simbólicos: ${ruta}`,
      ]);
    expect(evaluarPR(con({ estado: "D", ruta, modo: "120000" }), db, textos).integrable, "borrarlo").toBe(true);
  });

  // docs/automatizacion.md, «Qué se integra, qué se anota y qué frena»
  const NOTA = `
## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** un envío retroactivo cuenta recién cuando otro usuario lo aprueba.
- **Por qué es sensible:** define si se cumplió el plazo de 24 h (contrato 24.3.1).
- **Qué mirar:** si está bien que apruebe el Jefe de UP.
- **Si está mal:** se cambia el cargo.
`;
  const sensible = { ...db, requiere_humano: true };
  const fmSensible = (extra = {}) => fm({ requiere_humano: "true", ...extra });
  const conNota = (nota) => ({
    ...textos,
    textoBase: fmSensible(),
    textoCabeza: `${fmSensible({ estado: "hecha" })}${nota}`,
  });

  it("una PR sensible y anotada se integra, y dice por qué es sensible", () => {
    const r = evaluarPR(pr(), sensible, conNota(NOTA));
    expect(r).toMatchObject({ integrable: true, requiereHumano: [], bloqueante: [] });
    expect(r.sensible.join()).toMatch(/T0-02/);
    expect(evaluarPR(pr(), db, textos).sensible).toEqual([]);
  });

  it("una PR sensible sin la sección, o con un campo ausente o vacío, no se integra y dice qué falta", () => {
    expect(evaluarPR(pr(), sensible, conNota("")).bloqueante.join()).toMatch(/Para la revisión final/);
    for (const campo of ["Tema", "Prioridad", "Qué cambió", "Por qué es sensible", "Qué mirar", "Si está mal"]) {
      const linea = new RegExp(`^- \\*\\*${campo}:\\*\\*.*\n`, "m");
      for (const nota of [NOTA.replace(linea, ""), NOTA.replace(linea, `- **${campo}:**\n`)]) {
        const r = evaluarPR(pr(), sensible, conNota(nota));
        expect(r.integrable, campo).toBe(false);
        expect(r.bloqueante.join(), campo).toContain(campo);
      }
    }
    expect(evaluarPR(pr(), sensible, conNota(NOTA.replace("alta", "baja"))).bloqueante.join()).toMatch(/Prioridad/);
  });

  it("la sección no vale dentro de un bloque de código, en un comentario ni repartida en otra sección", () => {
    for (const nota of [
      `\n\`\`\`markdown${NOTA}\`\`\`\n`,
      `\n~~~${NOTA}~~~\n`,
      `\n<!--${NOTA}-->\n`,
      NOTA.replace("- **Si está mal:**", "## Notas\n\n- **Si está mal:**"),
    ]) {
      expect(evaluarPR(pr(), sensible, conNota(nota)).integrable, nota).toBe(false);
    }
  });

  it("la sección no vale dentro de un bloque que una cerca con texto no cierra", () => {
    expect(faltaEnLaNota(`\`\`\`\n\`\`\`js\n${NOTA}\`\`\`\n`)).toEqual([
      expect.stringMatching(/^la sección «Para la revisión final» .*bloque de código que no cierra/),
    ]);
  });

  it("la sección no vale si hay HTML crudo que la pueda ocultar", () => {
    for (const texto of [
      `<?\n${NOTA}?>\n`,
      `<!X\n${NOTA}>\n`,
      `<![CDATA[\n${NOTA}]]>\n`,
      `<details>\n${NOTA}</details>\n`,
      `Texto <div\nhidden>\n${NOTA}`,
      NOTA.replace("- **Qué mirar:**", "<details>\n\n- **Qué mirar:**"),
    ])
      expect(faltaEnLaNota(texto).join(), texto).toMatch(/sin HTML/);
    for (const texto of [
      `Una \`<table>\`, < 24 h, a<b, <https://x.ar>.\n${NOTA}`,
      `\`\`\`html\n<details>\n\`\`\`\n${NOTA}`,
      `${NOTA}\n## Notas\n\n<br>\n`,
    ])
      expect(faltaEnLaNota(texto), texto).toEqual([]);
  });

  it("la sección no vale si no es seguro que se vea al mostrar el Markdown", () => {
    for (const texto of [
      // Un <details> o un comentario que parecen código y no lo son.
      `Ver \\\`<details>\\\` acá.\n${NOTA}`,
      `Usa \` una\ncosa \` <details> \` otra\n${NOTA}`,
      `<https://x.ar/\`> <details> \`\n${NOTA}`,
      `Ver \\\`<!--\\\` acá.\n${NOTA}`,
      // Un comentario que termina, o no empieza, donde parece.
      `<!-->\n\n<details>\n\n-->\n${NOTA}`,
      `\\<!--\n\n<details>\n\n-->\n${NOTA}`,
      `<!-- a --> <details>\n${NOTA}`,
      // Un retorno de carro suelto es un fin de línea en Markdown.
      `Texto\r\`\`\`\r\n${NOTA}`,
      // Una cerca que termina con su lista o su cita: la siguiente abre otro bloque.
      `- a\n  \`\`\`\n  x\n\nPárrafo.\n\n\`\`\`\n${NOTA}`,
      `- a\n  ~~~\n  x\n\nPárrafo.\n\n~~~\n${NOTA}`,
      `- \`\`\`\n  x\n  \`\`\`\n\n\`\`\`\n${NOTA}`,
      `1. \`\`\`\n   x\n   \`\`\`\n\n\`\`\`\n${NOTA}`,
      `- a\n    \`\`\`\n  \`\`\`\n  <details>\n  \`\`\`\n${NOTA}`,
      `Texto\n    ~~~\n    <details>\n    ~~~\n${NOTA}`,
      `  \`\`\`\nx\n  \`\`\`\n\n\`\`\`\n${NOTA}`,
    ])
      expect(faltaEnLaNota(texto).join(), JSON.stringify(texto.replace(NOTA, ""))).toMatch(
        /la sección «Para la revisión final»/,
      );
    for (const texto of [
      `- a\n  \`\`\`js\n  <details>\n\n    x\n  \`\`\`\n${NOTA}`,
      `Un \\\` suelto y un \` sin pareja.\n${NOTA}`,
      `${NOTA}\n## Notas\n\n- \`\`\`\n  x\n`,
    ])
      expect(faltaEnLaNota(texto), texto).toEqual([]);
  });

  it("acepta una nota completa aunque la tarea hable de comentarios o de código, o un campo siga abajo", () => {
    for (const texto of [
      `Se quitan los \`<!--\` del html.\n${NOTA}`,
      `\`\`\`html\n<!-- x\n\`\`\`\n${NOTA}`,
      `\`\`\`pnpm test\`\`\` corre todo.\n${NOTA}`,
      `<!-- nota\nlarga -->\n${NOTA}`,
      NOTA.replace("si está bien", "si `<!--` se ve y está bien"),
      NOTA.replace("- **Qué cambió:** ", "- **Qué cambió:**\n  "),
      NOTA.replace("alta", "**alta**"),
      NOTA.replaceAll("\n", "\r\n"),
    ]) {
      expect(faltaEnLaNota(texto), texto).toEqual([]);
    }
  });

  it("una nota que ya estaba en desarrollo no habilita otra PR", () => {
    const vieja = { ...conNota(NOTA), textoBase: `${fmSensible()}${NOTA}` };
    expect(evaluarPR(pr(), sensible, vieja).bloqueante.join()).toMatch(/describe otra PR/);
    const nueva = { ...vieja, textoCabeza: vieja.textoCabeza.replace("Jefe de UP", "Jefe de Línea") };
    expect(evaluarPR(pr(), sensible, nueva).integrable).toBe(true);
    // La PR ni siquiera toca su tarea.
    const sinTarea = pr({ archivos: [A("plataforma/db/src/a.ts")] });
    const igualQueAntes = { textoBase: vieja.textoBase, textoCabeza: vieja.textoBase };
    expect(evaluarPR(sinTarea, sensible, igualQueAntes).integrable).toBe(false);
  });

  it("lo sensible modifica el archivo de su tarea y su nota es distinta de la de desarrollo y de la del punto de partida", () => {
    const sinTarea = pr({ archivos: [A("plataforma/db/src/a.ts")] });
    expect(evaluarPR(sinTarea, sensible, conNota(NOTA)).bloqueante.join()).toMatch(/no modifica/);
    // La rama es vieja: desarrollo cambió la nota después y la PR solo trae la que ya estaba al partir.
    const partida = `${fmSensible()}${NOTA}`;
    const atrasada = {
      ...conNota(NOTA),
      textoBase: `${fmSensible()}${NOTA.replace("Jefe de UP", "Jefe de Línea")}`,
      textoPartida: partida,
    };
    expect(evaluarPR(pr(), sensible, atrasada).bloqueante.join()).toMatch(/describe otra PR/);
    // Espacios, retornos de carro o caracteres invisibles no son una nota nueva.
    for (const nota of [NOTA.replaceAll("\n", "\r\n"), NOTA.replace("Plazos y", "Plazos  y"), `${NOTA}\u200b\n`])
      expect(evaluarPR(pr(), sensible, { ...conNota(nota), textoBase: partida }).integrable).toBe(false);
  });

  it("bloquea una PR cuya tarea ya figura hecha en desarrollo", () => {
    const r = evaluarPR(pr(), { ...db, estado: "hecha" }, { ...textos, textoBase: fm({ estado: "hecha" }) });
    expect(r.integrable).toBe(false);
    expect(r.bloqueante.join()).toMatch(/ya figura hecha/);
  });

  it("lo sensible no se integra si desarrollo no tiene plan/revision-final.md", () => {
    const r = evaluarPR(pr(), sensible, { ...conNota(NOTA), revisionFinal: undefined });
    expect(r.integrable).toBe(false);
    expect(r.bloqueante.join()).toMatch(/revision-final.md no existe/);
    expect(evaluarPR(pr(), db, { ...textos, revisionFinal: undefined }).integrable, "común").toBe(true);
  });

  it("los campos de la nota tienen contenido, no un relleno", () => {
    const relleno = [".", "-", "…", "TODO", "N/A", "n/a", "pendiente", "Pendiente.", "\u00a0", "¿?", "---"];
    relleno.push("**pendiente**", "TODO: completar", "por completar", "ok", "xxxxxxxxxxxxxxxx", "a definir");
    relleno.push("pendiente pendiente pendiente");
    relleno.push(
      "&nbsp;&zwnj;&ensp;&emsp;",
      "&#8203;&#x200b;",
      "No corresponde",
      "Se completa más adelante",
      "No aplica",
      "sin completar todavía",
      "completar cuando corresponda",
      "[](https://ejemplo.com/aaaaaa)",
      "![](https://aaaa.com/bbbbbb)",
      "[][una referencia larga]",
      "https://ejemplo.com/aaaaaa",
    );
    for (const campo of ["Tema", "Prioridad", "Qué cambió", "Por qué es sensible", "Qué mirar", "Si está mal"]) {
      const linea = new RegExp(`^- \\*\\*${campo}:\\*\\*.*$`, "m");
      for (const valor of relleno)
        expect(faltaEnLaNota(NOTA.replace(linea, `- **${campo}:** ${valor}`)), `${campo}: ${valor}`).toEqual([campo]);
      for (const valor of ["\u200b", "\u3164\u3164", "T\u200bO\u200bD\u200bO"])
        expect(faltaEnLaNota(NOTA.replace(linea, `- **${campo}:** ${valor}`)).join(), campo).toMatch(/invisibles/);
    }
    const conTema = (tema) => faltaEnLaNota(NOTA.replace(/Tema:.*/, `Tema:** ${tema}`));
    for (const tema of [...TEMAS_DEL_REGISTRO, "**10. Límites de uso**, y el 2"])
      expect(conTema(tema), tema).toEqual([]);
    // El tema es uno de los numerados del registro, no un texto libre.
    for (const tema of [
      "7) Exportación completa",
      "quién aprueba y decide en el proyecto",
      "ver [los plazos con multa](https://x.ar)",
      "2. Otra cosa que parece un tema",
      "2.",
    ])
      expect(conTema(tema), tema).toEqual(["Tema"]);
    expect(faltaEnRevisionFinal(NOTA), "sin registro").toEqual(["Tema"]);
  });

  it("docs/fuentes no se edita nunca, sea cual sea el módulo de la tarea", () => {
    for (const a of [M("docs/fuentes/x.txt"), A("docs/Fuentes/x.txt"), D("docs/fuentes/x.txt"), A("docs/fuentes")]) {
      const r = evaluarPR(pr({ archivos: [M(db.archivo), a] }), { ...db, modulo: "docs" }, textos);
      expect(r.requiereHumano.join(), a.ruta).toMatch(/fuentes del pliego/);
    }
  });

  it("lee estado, modo y ruta de git diff --raw", () => {
    const raw = [
      ":100644 100644 aaa bbb M\tplan/decisiones.md",
      ":100644 120000 aaa bbb T\tplan/con espacio.md",
      ":000000 100755 000 bbb A\ta.sh",
      ":100644 000000 aaa 000 D\tb.ts",
      "",
    ].join("\n");
    expect(archivosDelDiff(raw)).toEqual([
      { estado: "M", modo: "100644", ruta: "plan/decisiones.md" },
      { estado: "T", modo: "120000", ruta: "plan/con espacio.md" },
      { estado: "A", modo: "100755", ruta: "a.sh" },
      { estado: "D", modo: "100644", ruta: "b.ts" },
    ]);
  });

  it("los módulos conocidos salen de los paquetes, la tabla de plan/PLAN.md y los especiales", () => {
    const planRaiz =
      "| Código | Módulo | Carpeta | Etapa |\n| --- | --- | --- | --- |\n| PLA | Común | `plataforma/*` | 0 |\n| RED | Red | `plataforma/red` + `modulos/red-ferroviaria` (ADR 0009) | 1 |\n| BOL | Boletines | `modulos/boletines` | 2 |\n\nTexto con `modulos/no-es`.\n";
    const m = modulosConocidos(planRaiz, ["apps/api"]);
    for (const x of ["apps/api", "plataforma/red", "modulos/red-ferroviaria", "modulos/boletines"])
      expect(m.has(x), x).toBe(true);
    for (const x of ["plan/tareas", "plan/requisitos/BOL.md", "herramientas", "infra", "docs"])
      expect(m.has(x), x).toBe(false);
    for (const x of ["plataforma/*", "modulos/no-es", "plan", ""]) expect(m.has(x), x).toBe(false);
  });

  it("la regla del ciclo, el plan raíz y los registros no los cambia una tarea común, sea cual sea su módulo", () => {
    for (const [modulo, ruta] of [
      ["docs", "docs/automatizacion.md"],
      ["docs", "docs/Automatizacion.md"],
      ["plan", "plan/PLAN.md"],
      ["plan/PLAN.md", "plan/PLAN.md"],
      ["plan", "plan/revision-final.md"],
      ["plan", "plan/decisiones.md"],
    ]) {
      const r = evaluarPR(pr({ archivos: [M(ruta), M(db.archivo)] }), { ...db, modulo }, textos);
      expect(r.requiereHumano.length, `${modulo}: ${ruta}`).toBeGreaterThan(0);
      expect(r.integrable, `${modulo}: ${ruta}`).toBe(false);
    }
  });

  it("anotar no levanta lo que frena: la etiqueta, los controles, salirse del módulo o el frontmatter", () => {
    const t = conNota(NOTA);
    expect(evaluarPR(pr({ etiquetas: ["requiere-humano"] }), sensible, t).integrable).toBe(false);
    for (const archivo of ["herramientas/pr.mjs", ".github/workflows/ci.yml", "CLAUDE.md", "modulos/peaje/src/a.ts"]) {
      expect(evaluarPR(con(M(archivo)), sensible, t).integrable, archivo).toBe(false);
    }
    // Una PR no puede sacarse la marca de sensible a sí misma.
    const sinMarca = { ...t, textoCabeza: `${fm({ estado: "hecha" })}${NOTA}` };
    expect(evaluarPR(pr(), sensible, sinMarca).requiereHumano.join()).toMatch(/requiere_humano/);
  });

  describe("PR de plan: solo el backlog y sus registros", () => {
    const archivo = "plan/tareas/T1-90-plan.md";
    const plan = { ...tarea("T1-90", { modulo: "plan/tareas" }), archivo, requiere_humano: true };
    const campos = { id: "T1-90", etapa: "1", modulo: "plan/tareas", requiere_humano: "true", estado: "hecha" };
    const texto = `${fm(campos)}${NOTA}`;
    const evaluarPlan = (archivos, extra = {}, parches = {}) =>
      evaluarPR(pr({ rama: "tarea/T1-90", archivos: [A(archivo), ...archivos], parches }), plan, {
        textoCabeza: texto,
        plan: {
          "plan/revision-final.md": { base: REGISTRO, cabeza: `${REGISTRO}${FILA}\n` },
          "plan/tareas/T1-91-x.md": { cabeza: fm({ id: "T1-91" }) },
        },
        modulos: new Set(["plataforma/db"]),
        tareas: ["plan/tareas/README.md", "plan/tareas/T1-248-real.md"],
        revisionFinal: REVISION_FINAL,
        ...extra,
      });
    const REGISTRO =
      "# Revisión\n\n| Tema | Qué mirar | Revisado |\n| --- | --- | --- |\n| 1. Actas | ¿Rige? | |\n| Plazos | ¿Vence? | ok, Lorenzo |\n";
    const FILA = "| STC | ¿Opera? | |";

    it("se integra con tareas, decisiones, handoff y registro", () => {
      const r = evaluarPlan([
        A("plan/tareas/T1-91-x.md"),
        M("plan/decisiones.md"),
        M("plan/handoff-cierre.md"),
        M("plan/revision-final.md"),
      ]);
      expect(r).toMatchObject({ integrable: true, requiereHumano: [], bloqueante: [] });
      expect(r.sensible.join()).toMatch(/T1-90/);
    });

    it("no se integra si toca el plan raíz, la regla del ciclo, código o si borra un registro", () => {
      for (const a of [M("plan/PLAN.md"), M("docs/automatizacion.md"), M("apps/api/src/a.ts"), M("herramientas/a.mjs")])
        expect(evaluarPlan([a]).integrable, a.ruta).toBe(false);
      for (const r of ["plan/decisiones.md", "plan/handoff-cierre.md", "plan/revision-final.md"])
        expect(evaluarPlan([D(r)]).integrable, r).toBe(false);
    });

    it("agrega filas al registro, pero no las saca, no las cambia ni completa «Revisado»", () => {
      const cambios = (cabeza) => cambiosDeRevisionFinal(REGISTRO, cabeza);
      expect(cambios(`${REGISTRO}${FILA}\n`)).toEqual([]);
      expect(cambiosDeRevisionFinal(undefined, `${REGISTRO.replace("ok, Lorenzo", "")}`)).toEqual([]);
      for (const cabeza of [
        "",
        REGISTRO.replace("| ¿Rige? | |", "| ¿Rige? | ok, Lorenzo |"),
        REGISTRO.replace("ok, Lorenzo", ""),
        REGISTRO.replace("¿Vence?", "otra cosa"),
        `${REGISTRO}| STC | ¿Opera? | ok, Lorenzo |\n`,
        `${REGISTRO}| STC | ¿Opera? | ok, Lorenzo\n`,
        `${REGISTRO}STC | ¿Opera? | ok, Lorenzo\n`,
      ]) {
        expect(cambios(cabeza).length, cabeza).toBeGreaterThan(0);
      }
      const ruta = "plan/revision-final.md";
      const marcado = { plan: { [ruta]: { base: REGISTRO, cabeza: REGISTRO.replace("¿Rige? | |", "¿Rige? | ok |") } } };
      expect(evaluarPlan([M(ruta)], marcado).integrable).toBe(false);
      expect(evaluarPlan([M(ruta)], { plan: {} }).integrable, "sin texto").toBe(false);
    });

    describe("plan/revision-final.md: solo suma filas que se ven sin revisar", () => {
      const agrega = (fila) => cambiosDeRevisionFinal(REGISTRO, `${REGISTRO}${fila}\n`);

      it("acepta filas nuevas en el medio, varias a la vez y con una barra escapada", () => {
        const enElMedio = REGISTRO.replace("| Plazos", `${FILA}\n| Plazos`);
        expect(cambiosDeRevisionFinal(REGISTRO, enElMedio)).toEqual([]);
        expect(agrega(`${FILA}\n| Red | ¿Pide \`a \\| b\` en < 24 h? | |`)).toEqual([]);
        expect(cambiosDeRevisionFinal(REGISTRO, `${REGISTRO}${FILA}`), "sin fin de línea").toEqual([]);
      });

      it("rechaza una fila que se vería revisada, aunque la última celda esté vacía", () => {
        for (const fila of [
          "| STC | ¿Opera? | ok, Lorenzo 2026-12-22 | |",
          "| STC | ¿Opera? | |  |",
          "| STC | ¿Opera? | ok, Lorenzo \\||",
          "| STC | ¿Opera? \\\\| | |",
          "| STC | ¿Opera? | ok, Lorenzo |\r| STC | ¿Opera? | |",
          "| STC | ¿Opera?</td><td>ok, Lorenzo | |",
          "| STC | |",
          "| Plazos | ¿Vence? | ok, Lorenzo |",
        ])
          expect(agrega(fila).length, fila).toBeGreaterThan(0);
      });

      it("rechaza ocultar, borrar, reordenar o agregar texto alrededor de las filas", () => {
        const filas = REGISTRO.split("\n").filter((l) => l.includes("|"));
        for (const cabeza of [
          `<!--\n${REGISTRO}-->\n`,
          REGISTRO.replace("| Tema", "<!--\n| Tema"),
          `\`\`\`\n${REGISTRO}\`\`\`\n`,
          filas.join("\n"),
          `${REGISTRO}\nTodo lo de arriba: ok, Lorenzo 2026-12-22\n`,
          `${REGISTRO}\n${FILA}\n`,
          `${REGISTRO}\n| Tema | Qué mirar | Revisado |\n| --- | --- | --- |\n${FILA}\n`,
          REGISTRO.replace("| --- |", `${FILA}\n| --- |`),
          [...filas.slice(0, 2), filas[3], filas[2]].join("\n"),
        ])
          expect(cambiosDeRevisionFinal(REGISTRO, cabeza).length, cabeza).toBeGreaterThan(0);
      });

      it("un registro nuevo no trae filas revisadas", () => {
        expect(cambiosDeRevisionFinal(undefined, REGISTRO).length).toBeGreaterThan(0);
        expect(cambiosDeRevisionFinal(undefined, REGISTRO.replace("| Plazos | ¿Vence? | ok, Lorenzo |\n", ""))).toEqual(
          [],
        );
      });
    });

    it("no le saca la marca de sensible a otra tarea ni la borra", () => {
      const otra = "plan/tareas/T1-91-x.md";
      const cambia = (antes, despues) =>
        evaluarPlan([M(otra)], { plan: { [otra]: { base: fm(antes), cabeza: despues && fm(despues) } } });
      expect(cambia({ requiere_humano: "true" }, { requiere_humano: "false" }).requiereHumano.join()).toMatch(/T1-91/);
      expect(
        cambia({ requiere_humano: "true" }, { requiere_humano: "true", depende: "[T0-01, T0-03]" }).integrable,
      ).toBe(true);
      expect(cambia({ requiere_humano: "false" }, { requiere_humano: "true" }).integrable).toBe(true);
      expect(cambia({ requiere_humano: "false" }, undefined).integrable, "ilegible").toBe(false);
      expect(evaluarPlan([D(otra)]).integrable, "borrada").toBe(false);
    });

    it("una tarea de otro módulo no puede tocar los registros", () => {
      expect(evaluarPR(con(M("plan/revision-final.md")), db, textos).requiereHumano.join()).toMatch(
        /registros del plan/,
      );
    });

    it("decide un ADR que estaba en Propuesta, pero no toca uno ya decidido ni los del proceso", () => {
      const adr = (ruta, base, cabeza) =>
        evaluarPlan([M(ruta), M("plan/decisiones.md")], {
          textoBase: fm({ ...campos, estado: "lista" }),
          adrs: { [ruta]: { base: `# X\n\nEstado: ${base}\n`, cabeza: `# X\n\nEstado: ${cabeza}\n` } },
        });
      const ruta = "docs/adr/0025-x.md";
      const ok = adr(ruta, "Propuesta · Fecha: 2026-12-22", "Aceptada por delegación: opción A");
      expect(ok).toMatchObject({ integrable: true, requiereHumano: [] });
      expect(ok.sensible.join()).toMatch(/0025/);
      expect(adr(ruta, "Propuesta", "Rechazada").integrable).toBe(true);
      expect(adr(ruta, "Aceptada", "Aceptada").integrable).toBe(false);
      expect(adr(ruta, "Aceptada", "Rechazada").integrable).toBe(false);
      expect(adr(ruta, "Propuesta", "Propuesta").integrable, "sigue sin decidir").toBe(false);
      expect(adr("docs/adr/0006-calidad-y-compuertas.md", "Propuesta", "Aceptada").integrable).toBe(false);
      expect(evaluarPlan([M(ruta)]).integrable, "sin texto").toBe(false);
      expect(evaluarPlan([D(ruta)]).integrable, "borrado").toBe(false);
      // Fuera de una PR de plan, ningún ADR existente se cambia.
      const deModulo = evaluarPR(con(M(ruta)), sensible, {
        ...conNota(NOTA),
        adrs: { [ruta]: { base: "Estado: Propuesta", cabeza: "Estado: Aceptada" } },
      });
      expect(deModulo.integrable).toBe(false);
    });

    describe("decidir un ADR", () => {
      const ruta = "docs/adr/0025-x.md";
      const BASE = "# X\n\nEstado: Propuesta\n\n## Contexto\n\nTexto.\n";
      const ACEPTADA = BASE.replace("Propuesta", "Aceptada por delegación");
      const yaExistia = { textoBase: fm({ ...campos, estado: "lista" }) };
      const decidir = ({ r = ruta, base = BASE, cabeza = ACEPTADA, registro = M("plan/decisiones.md"), extra } = {}) =>
        evaluarPlan([M(r), ...(registro ? [registro] : [])], {
          ...yaExistia,
          adrs: { [r]: { base, cabeza } },
          ...extra,
        });

      it("cambia solo la línea «Estado:»", () => {
        expect(decidir()).toMatchObject({ integrable: true, requiereHumano: [] });
        for (const cabeza of [
          ACEPTADA.replace("Texto.", "Otro texto."),
          `${ACEPTADA}Una línea más.\n`,
          ACEPTADA.replace("Texto.\n", ""),
          ACEPTADA.replaceAll("\n", "\r\n"),
        ])
          expect(decidir({ cabeza }).requiereHumano.join(), cabeza).toMatch(/algo más que la línea «Estado:»/);
      });

      it("0002, 0006, 0007, 0008 y los que reemplazan a otro quedan fuera de la delegación", () => {
        for (const n of ["0002", "0006", "0007", "0008"])
          expect(decidir({ r: `docs/adr/${n}-x.md` }).requiereHumano.join(), n).toMatch(/delegación/);
        const reemplaza = (t) => t.replace("Texto.", "Reemplaza al ADR 0006.");
        expect(decidir({ base: reemplaza(BASE), cabeza: reemplaza(ACEPTADA) }).requiereHumano.join()).toMatch(
          /reemplaza/,
        );
        for (const frase of [
          "Reem\u200bplaza al ADR 0007.",
          "Reem**plaza** al ADR 0007.",
          "En reemplazo del ADR 0007.",
          "Se reemplace el ADR 0007.",
          "Sustituye al ADR 0007.",
          "Deja sin\nefecto el ADR 0007.",
          "Deroga el ADR 0007.",
        ]) {
          const con = (t) => t.replace("Texto.", frase);
          expect(decidir({ base: con(BASE), cabeza: con(ACEPTADA) }).requiereHumano.join(), frase).toMatch(/reemplaza/);
        }
        const enCabeza = BASE.replace("Propuesta", "Aceptada. Reemplaza al 0006");
        expect(decidir({ cabeza: enCabeza }).requiereHumano.join()).toMatch(/reemplaza/);
      });

      it("queda registrado en decisiones o en el handoff", () => {
        expect(decidir({ registro: M("plan/handoff-cierre.md") }).integrable).toBe(true);
        expect(decidir({ registro: null }).requiereHumano.join()).toMatch(/sin registrarlo/);
        expect(decidir({ registro: M("plan/revision-final.md") }).requiereHumano.join()).toMatch(/sin registrarlo/);
      });

      it("no lo decide una tarea que nace en la misma PR, que tampoco toca plan/requisitos", () => {
        expect(decidir({ extra: { textoBase: undefined } }).requiereHumano.join()).toMatch(/nace en esta PR/);
        const req = "plan/requisitos/PLA.md";
        const cuerpo = "# PLA\n\n### REQ-PLA-002 · Base\n\n- Estado: pendiente\n";
        const conRequisito = (extra) =>
          evaluarPlan(
            [M(req)],
            { requisitos: { [req]: { base: cuerpo, cabeza: cuerpo.replace("pendiente", "hecho") } }, ...extra },
            { [req]: "@@ -1 +1 @@\n-x\n+y\n" },
          );
        const t = { ...plan, requisitos: ["REQ-PLA-002"] };
        expect(conRequisito({}).requiereHumano.join()).toMatch(/nace en esta PR/);
        const existente = evaluarPR(
          pr({
            rama: "tarea/T1-90",
            archivos: [M(archivo), M(req)],
            parches: { [req]: "@@ -1 +1 @@\n-x\n+y\n" },
          }),
          t,
          {
            ...yaExistia,
            textoCabeza: texto,
            revisionFinal: REVISION_FINAL,
            requisitos: { [req]: { base: cuerpo, cabeza: cuerpo.replace("pendiente", "hecho") } },
          },
        );
        expect(existente.requiereHumano).toEqual([]);
      });
    });

    it("otra tarea no cambia de módulo ni de requisitos, y solo suma dependencias", () => {
      const otra = "plan/tareas/T1-91-x.md";
      const cambia = (despues, antes = {}) =>
        evaluarPlan([M(otra)], {
          textoCabeza: texto.replace("Jefe de UP.", "Jefe de UP. T1-91: lista → bloqueada."),
          plan: { [otra]: { base: fm(antes), cabeza: fm(despues) } },
        });
      expect(cambia({ modulo: "modulos/peaje" }).requiereHumano.join()).toMatch(/modulo/);
      expect(cambia({ requisitos: "[]" }).requiereHumano.join()).toMatch(/requisitos/);
      expect(cambia({ requisitos: "[REQ-PLA-002, REQ-PLA-003]" }).requiereHumano.join()).toMatch(/requisitos/);
      expect(cambia({ depende: "[]" }).requiereHumano.join()).toMatch(/T0-01/);
      expect(cambia({ depende: "[T0-03]" }).requiereHumano.join()).toMatch(/T0-01/);
      expect(cambia({ requiere_humano: "si" }, { requiere_humano: "true" }).integrable).toBe(false);
      expect(cambia({ depende: "[T0-03, T0-01]", estado: "bloqueada", titulo: "Otro" }).integrable).toBe(true);
    });

    it("una tarea nueva es de un módulo conocido por el plan", () => {
      const nueva = "plan/tareas/T1-91-x.md";
      const nace = (cabeza, extra) => evaluarPlan([A(nueva)], { plan: { [nueva]: { cabeza } }, ...extra });
      const t91 = (extra) => fm({ id: "T1-91", ...extra });
      expect(nace(t91()).integrable).toBe(true);
      for (const modulo of ["modulos", "plan", ".", "modulos/peajes"])
        expect(nace(t91({ modulo })).requiereHumano.join(), modulo).toMatch(/módulo/);
      expect(nace(undefined).integrable, "ilegible").toBe(false);
      for (const estado of ["pendiente", "bloqueada"])
        expect(nace(t91({ estado })), estado).toMatchObject({ integrable: true, requiereHumano: [] });
      expect(nace(t91({ estado: "hecha" })).requiereHumano.join(), "nadie la construyó").toMatch(/en estado "hecha"/);
      expect(nace(t91(), { modulos: undefined }).integrable, "sin módulos").toBe(false);
      expect(nace(t91(), { tareas: undefined }).integrable, "sin la lista de tareas").toBe(false);
    });

    it("una tarea nueva no usa el id de otra, ni uno distinto del de su archivo", () => {
      const agrega = (id, ...rutas) =>
        evaluarPlan(rutas.map(A), { plan: Object.fromEntries(rutas.map((x) => [x, { cabeza: fm({ id }) }])) });
      expect(agrega("T1-249", "plan/tareas/T1-249-a.md")).toMatchObject({ integrable: true, requiereHumano: [] });
      expect(agrega("T1-24", "plan/tareas/T1-24-a.md").integrable, "prefijo de otro id").toBe(true);
      // Ya está en desarrollo, repetido dentro de la PR, o el de la propia tarea de la PR.
      for (const [id, ...rutas] of [
        ["T1-248", "plan/tareas/T1-248-a.md"],
        ["T1-249", "plan/tareas/T1-249-a.md", "plan/tareas/T1-249-b.md"],
        ["T1-90", "plan/tareas/T1-90-a.md"],
      ])
        expect(agrega(id, ...rutas).requiereHumano.join(), id).toMatch(/que ya usa/);
      // El id del frontmatter no es el del archivo, o el archivo no está donde van las tareas.
      for (const ruta of [
        "plan/tareas/T1-250-a.md",
        "plan/tareas/t1-249-a.md",
        "plan/tareas/x/T1-249-a.md",
        "plan/tareas/T1-249-a.txt",
      ])
        expect(agrega("T1-249", ruta).requiereHumano.join(), ruta).toMatch(/nombre del archivo/);
    });

    it("en plan/tareas solo hay tareas y el README: nada en subcarpetas ni con otro nombre", () => {
      const cabeza = fm({ id: "T1-901" });
      for (const ruta of [
        "plan/tareas/T1-901-x/nota.md",
        "plan/tareas/T1-901-x/T1-901-y.md",
        "plan/tareas/T2-54-x/nota.md",
        "plan/tareas/nota.md",
        "plan/tareas/readme.md",
      ])
        for (const texto of [cabeza, "Una nota."])
          expect(evaluarPlan([A(ruta)], { plan: { [ruta]: { cabeza: texto } } }).integrable, ruta).toBe(false);
    });

    it("otra tarea no se reabre ni cambia de id", () => {
      const otra = "plan/tareas/T1-91-x.md";
      const cambia = (antes, despues) =>
        evaluarPlan([M(otra)], {
          textoCabeza: texto.replace("Jefe de UP.", "Jefe de UP. Cambia T1-91."),
          plan: { [otra]: { base: fm(antes), cabeza: fm(despues) } },
        });
      for (const estado of ["lista", "bloqueada"])
        expect(cambia({ estado: "hecha" }, { estado }).requiereHumano.join(), estado).toMatch(/reabre/);
      expect(cambia({ estado: "hecha" }, { estado: "hecha", titulo: "Otro" }).integrable).toBe(true);
      expect(cambia({ id: "T1-91" }, { id: "T1-92" }).requiereHumano.join()).toMatch(/cambia id/);
      expect(cambia({ estado: "lista" }, { estado: "hecha" }).requiereHumano.join()).toMatch(/da por hecha/);
    });

    it("tocar otra tarea es sensible, y la nota dice cuál cambia y su transición", () => {
      const otra = "plan/tareas/T1-91-x.md";
      const cuerpo = "\n## Criterio de aceptación\n\n- Suma.\n\n## Notas\n\n- Una.\n";
      const t = (extra, c = cuerpo) => fm({ id: "T1-91", ...extra }).replace("\n## Notas\n", c);
      const cambia = (cabeza, { base = t(), nombra = "" } = {}) =>
        evaluarPlan([M(otra)], {
          textoCabeza: texto.replace("Jefe de UP.", `Jefe de UP. ${nombra}`),
          plan: { [otra]: { base, cabeza } },
        });
      const de = (estado) => ({ base: t({ estado }) });
      for (const [que, cabeza, dice, opciones] of [
        ["etapa", t({ etapa: "2" }), "T1-91"],
        ["título", t({ titulo: "Otro" }), "T1-91"],
        ["criterio", t({}, cuerpo.replace("Suma", "Resta")), "T1-91"],
        ["sección nueva", t({}, `${cuerpo}\n## Alcance\n\nMás.\n`), "T1-91"],
        ["nota para la revisión final", t({}, `${cuerpo}\n## Para la revisión final\n\nEl acta se toca.\n`), "T1-91"],
        ["se desbloquea", t(), "T1-91: bloqueada → lista", de("bloqueada")],
        ["se bloquea", t({ estado: "bloqueada" }), "T1-91: lista → bloqueada"],
        ["se habilita", t(), "T1-91: pendiente → lista", de("pendiente")],
        ["estado y título", t({ estado: "pendiente", titulo: "Otro" }), "T1-91: lista → pendiente"],
      ]) {
        const r = cambia(cabeza, opciones);
        expect(r.requiereHumano, que).toEqual([]);
        expect(r.sensible.join(), que).toMatch(/toca otras tareas: .*T1-91/);
        expect(r.bloqueante.join(), que).toContain(`qué otra tarea cambia: ${dice}`);
        const nombrada = (nombra) => cambia(cabeza, { ...opciones, nombra }).integrable;
        expect(nombrada(`Cambia ${dice.replace("T1-91", "T1-910")}.`), `${que}, otro id`).toBe(false);
        expect(nombrada(`Cambia ${dice}.`), `${que}, nombrada`).toBe(true);
        expect(nombrada(`Cambia \`${dice.replace(": ", "`:\n  ")}.`), `${que}, en dos líneas`).toBe(true);
      }
      // Con un cambio de estado no alcanza el id, ni otra transición.
      for (const nombra of ["Cambia T1-91.", "T1-91: lista → bloqueada.", "T1-91: bloqueada → lista-para-todos."])
        expect(cambia(t(), { ...de("bloqueada"), nombra }).integrable, nombra).toBe(false);
      const soloNotas = cambia(t({}, cuerpo.replace("Una", "Otra")));
      expect(soloNotas).toMatchObject({ integrable: true, bloqueante: [] });
      expect(soloNotas.sensible.join()).toMatch(/toca otras tareas/);
    });

    it("si cambia dos tareas y la nota nombra una, bloquea por la otra", () => {
      const ids = ["T1-91", "T1-92"];
      const cambio = (id) => ({ base: fm({ id, estado: "bloqueada" }), cabeza: fm({ id }) });
      const r = evaluarPlan(
        ids.map((id) => M(`plan/tareas/${id}-x.md`)),
        {
          textoCabeza: texto.replace("Jefe de UP.", "Jefe de UP. T1-91: bloqueada → lista."),
          plan: Object.fromEntries(ids.map((id) => [`plan/tareas/${id}-x.md`, cambio(id)])),
        },
      );
      expect(r.bloqueante).toEqual([expect.stringMatching(/qué otra tarea cambia: T1-92: bloqueada → lista$/)]);
    });

    it("plan/tareas/README.md no es una tarea, pero tiene que ser un archivo común", () => {
      const ruta = "plan/tareas/README.md";
      expect(evaluarPlan([M(ruta)])).toMatchObject({ integrable: true, requiereHumano: [] });
      expect(evaluarPlan([{ ...M(ruta), modo: "120000" }]).integrable).toBe(false);
    });

    it("los registros y las tareas son archivos de texto comunes, no enlaces ni otra cosa", () => {
      const rutas = [
        "plan/revision-final.md",
        "plan/decisiones.md",
        "plan/handoff-cierre.md",
        "plan/tareas/T1-91-x.md",
      ];
      const otra = { "plan/tareas/T1-91-x.md": { base: fm({ id: "T1-91" }), cabeza: fm({ id: "T1-91" }) } };
      const registro = { "plan/revision-final.md": { base: REGISTRO, cabeza: `${REGISTRO}${FILA}\n` } };
      const evaluar = (a) => evaluarPlan([a], { plan: { ...otra, ...registro } });
      for (const ruta of rutas) {
        expect(evaluar(M(ruta)).integrable, ruta).toBe(true);
        for (const raro of [
          { estado: "T", modo: "120000" },
          { estado: "T", modo: "100644" },
          { estado: "M", modo: "120000" },
          { estado: "A", modo: "120000" },
          { estado: "A", modo: "160000" },
          { estado: "M", modo: undefined },
          { estado: "X", modo: "100644" },
          { estado: "U", modo: "100644" },
        ])
          expect(evaluar({ ruta, ...raro }).requiereHumano.join(), `${ruta} ${JSON.stringify(raro)}`).toMatch(
            /archivo de texto común/,
          );
      }
      // También el archivo de la propia tarea, en cualquier PR.
      const propia = pr({ archivos: [{ ...M(db.archivo), modo: "120000" }] });
      expect(evaluarPR(propia, db, textos).requiereHumano.join()).toMatch(/archivo de texto común/);
    });

    it("un alta de revision-final.md vale solo si no existía", () => {
      const ruta = "plan/revision-final.md";
      const alta = (base, revisionFinal) =>
        evaluarPlan([A(ruta)], {
          plan: { [ruta]: { base, cabeza: `${REGISTRO.replace("ok, Lorenzo", "")}` } },
          revisionFinal,
          textoCabeza: texto.replace(/Tema:.*/, "Tema:** 1. Actas"),
        });
      expect(alta(undefined, undefined)).toMatchObject({ integrable: true, requiereHumano: [] });
      expect(alta(undefined, REGISTRO).requiereHumano.join()).toMatch(/ya existía/);
      expect(alta(REGISTRO.replace("ok, Lorenzo", ""), undefined).requiereHumano.join()).toMatch(/ya existía/);
    });

    it("decisiones y handoff son sensibles por la ruta", () => {
      for (const ruta of ["plan/decisiones.md", "plan/handoff-cierre.md"])
        expect(evaluarPlan([M(ruta)]).sensible.join(), ruta).toContain(`partes sensibles: ${ruta}`);
    });

    it("un archivo que se confunde con un registro frena: otras mayúsculas, otra carpeta u otro separador", () => {
      for (const ruta of [
        "plan/Decisiones.md",
        "plan/HANDOFF-CIERRE.md",
        "plan/Revision-Final.md",
        "Plan/revision-final.md",
        "plan/revisión_final.md",
        "plan/tareas/decisiones.md",
        "docs/revision-final.md",
      ])
        expect(evaluarPlan([A(ruta)]).requiereHumano.join(), ruta).toMatch(/se confunde con un registro/);
      const enSuModulo = con(A("plataforma/db/docs/decisiones.md"));
      expect(evaluarPR(enSuModulo, db, textos).requiereHumano.join()).toMatch(/se confunde con un registro/);
      expect(evaluarPR(con(A("plataforma/db/src/decisiones.ts")), db, textos).integrable).toBe(true);
    });

    it("una fila nueva puede llevar <algo> entre backticks bien cerrados", () => {
      const agrega = (fila) => cambiosDeRevisionFinal(REGISTRO, `${REGISTRO}${fila}\n`);
      expect(agrega("| 5. STC | Contesta «apta `<sha>`» | |")).toEqual([]);
      for (const fila of ["| STC | <b>x</b> | |", "| STC | `<b> | |", "| STC | \\`<b>\\` | |"])
        expect(agrega(fila).length, fila).toBeGreaterThan(0);
    });

    it("uno con «reemplazos» se decide por delegación; uno que habla de los controles frena", () => {
      const ruta = "docs/adr/0025-x.md";
      const decidir = (frase) => {
        const base = `# X\n\nEstado: Propuesta\n\n${frase}\n`;
        return evaluarPlan([M(ruta), M("plan/decisiones.md")], {
          textoBase: fm({ ...campos, estado: "lista" }),
          adrs: { [ruta]: { base, cabeza: base.replace("Propuesta", "Aceptada") } },
        });
      };
      for (const frase of ["Se corre `herramientas/limites.mjs`.", "Un agente integra sin la compuerta."]) {
        expect(decidir(frase).integrable, frase).toBe(false);
        expect(decidir(frase).requiereHumano.join(), frase).toMatch(/decide .*0025.*habla de los controles/);
        expect(decidir(frase).avisos.join(), frase).toMatch(/habla de los controles.*0025/);
      }
      for (const frase of ["Los reemplazos de rieles van aparte.", "Reemplaza el formulario en papel."])
        expect(decidir(frase), frase).toMatchObject({ integrable: true, requiereHumano: [] });
      for (const frase of ["Reemplaza la decisión del ADR de permisos.", "El 0014 queda reemplazado."])
        expect(decidir(frase).requiereHumano.join(), frase).toMatch(/reemplaza a otro/);
      for (const frase of [
        "Anula el ADR 0011.",
        "El ADR 0015 no se modifica: se deroga.",
        "Reemplaza lo decidido en ADR-11.",
        "Reemplaza a 0004.",
        "Reemplaza a la 0004.",
        "Reemplaza a los 0003 y 0004.",
        "Reemplaza: [0004](0004-identidad-oidc-keycloak.md)",
        "Sustituye 0004-identidad-oidc-keycloak.md",
      ])
        expect(decidir(frase).requiereHumano.join(), frase).toMatch(/reemplaza a otro/);
      // La lista de palabras es una ayuda: lo que no detecta es sensible y lo mira la sesión de revisión.
      for (const frase of ["El ADR 0015 se modifica.", "El ADR 0011 ya no rige.", "Revierte el ADR 0011."]) {
        expect(decidir(frase).requiereHumano, frase).toEqual([]);
        expect(decidir(frase).sensible.join(), frase).toMatch(/agrega o cambia ADR: .*0025/);
      }
      for (const frase of [
        "Como en el ADR 0011, usa un rol propio en lugar de uno compartido.",
        "Un acta anulada (ADR 0017).",
        "La tabla de la migración 0030 no se modifica ni se anula.",
        "La migración 0030 modifica la tabla de actas.",
        "Reemplaza la tabla de la migración 0030.",
        "Lo ya emitido en el ADR 0015 no se modifica.",
        "Decide la sesión de revisión, por delegación de Lorenzo; revisar al cierre.",
      ])
        expect(decidir(frase), frase).toMatchObject({ integrable: true, requiereHumano: [] });
    });

    describe("el módulo de una tarea nueva", () => {
      const nueva = "plan/tareas/T1-91-x.md";
      const PLAN_RAIZ = "| REG | Regulatorio | `modulos/regulatorio` | 3 |\n";
      // Los que ya usan las tareas de desarrollo: de ahí tampoco valen los del plan ni los de control.
      const EN_USO = ["plan/tareas", "plan/requisitos/REG.md", "herramientas", "docs", "infra", "scripts", ".github"];
      const nace = (modulo, { cuerpo = "", enUso = EN_USO, otra } = {}) =>
        evaluarPlan([A(nueva), ...(otra ? [A("plan/tareas/T1-92-y.md")] : [])], {
          modulos: modulosConocidos(PLAN_RAIZ, ["apps/api"], enUso),
          plan: {
            [nueva]: { cabeza: fm({ id: "T1-91", modulo }) + cuerpo },
            "plan/tareas/T1-92-y.md": { cabeza: otra },
          },
        });
      const CREA = "- Paquete nuevo `@crm/datos-de-prueba` en `apps/datos-de-prueba`.\n";

      it.each([
        "docs",
        "plan",
        "plan/tareas",
        "plan/requisitos/REG.md",
        "herramientas",
        "infra",
        "scripts",
        ".github",
        ".claude",
        "CLAUDE.md",
        "package.json",
        "apps/api/package.json",
        "apps/inventada",
      ])("no puede ser %s", (modulo) => {
        expect(nace(modulo).requiereHumano.join()).toMatch(/módulo que el plan no conoce/);
      });

      it.each(["apps/api", "modulos/regulatorio"])("puede ser %s", (modulo) => {
        expect(nace(modulo)).toMatchObject({ integrable: true, requiereHumano: [] });
      });

      it("no se inventa en el texto de la PR: vale si ya lo usa una tarea de desarrollo", () => {
        const modulo = "apps/datos-de-prueba";
        expect(nace(modulo, { cuerpo: CREA }).integrable, "ella").toBe(false);
        expect(nace(modulo, { otra: fm({ id: "T1-92", modulo }) + CREA }).integrable, "otra de la PR").toBe(false);
        expect(nace(modulo, { cuerpo: "Suma datos a `apps/datos-de-prueba`.\n" }).integrable, "nadie").toBe(false);
        expect(nace("modulos/x", { cuerpo: "Paquete nuevo en `modulos/x`.\n" }).integrable, "no es de apps").toBe(
          false,
        );
        expect(nace(modulo, { enUso: [modulo] }).integrable, "de desarrollo").toBe(true);
      });
    });

    it("no cambia ni borra la nota para la revisión final de otra tarea", () => {
      const otra = "plan/tareas/T1-91-x.md";
      const t = fm({ id: "T1-91" });
      const cambia = (base, cabeza) => evaluarPlan([M(otra)], { plan: { [otra]: { base, cabeza } } });
      for (const cabeza of [
        t,
        `${t}${NOTA.replace("Jefe de UP", "Jefe de Línea")}`,
        `${t}${NOTA.replace("## ", "### ")}`,
      ])
        expect(cambia(`${t}${NOTA}`, cabeza).requiereHumano.join()).toMatch(/cambia o borra «Para la revisión final»/);
      expect(cambia(`${t}${NOTA}`, `${t}\nOtra nota.\n${NOTA}\n## Notas\n\nMás.\n`).integrable).toBe(true);
      // Si no la tenía, se puede agregar, pero la nota de esta PR dice en qué tarea.
      expect(cambia(t, `${t}${NOTA}`)).toMatchObject({
        requiereHumano: [],
        bloqueante: [expect.stringMatching(/qué otra tarea cambia: T1-91$/)],
      });
      const nombrada = evaluarPlan([M(otra)], {
        textoCabeza: texto.replace("Jefe de UP.", "Jefe de UP. Anota T1-91."),
        plan: { [otra]: { base: t, cabeza: `${t}${NOTA}` } },
      });
      expect(nombrada).toMatchObject({ integrable: true, bloqueante: [] });
    });
  });

  it("los temas del registro son los numerados de sus tablas", () => {
    expect(temasDelRegistro(REVISION_FINAL)).toEqual(TEMAS_DEL_REGISTRO);
    expect(temasDelRegistro("1. Suelto\n\n| Actas | x |\n")).toEqual([]);
    expect(temasDelRegistro(undefined)).toEqual([]);
  });

  describe("la nota tiene un formato fijo", () => {
    it("rechaza lo que no es un campo ni su continuación, los campos repetidos y los desordenados", () => {
      const antesDe = (texto) => NOTA.replace("- **Qué mirar:**", `${texto}\n- **Qué mirar:**`);
      for (const [nota, motivo] of [
        [antesDe("Un párrafo suelto."), /solo los campos/],
        [antesDe("### Un título"), /solo los campos/],
        [antesDe("- Un ítem sin campo"), /solo los campos/],
        [antesDe("   Con tres espacios"), /solo los campos/],
        [antesDe("  ```\n  código\n  ```"), /solo los campos/],
        [antesDe("  ~~~"), /solo los campos/],
        [antesDe("  [x]: https://x.ar"), /solo los campos/],
        [antesDe("[^1]: al pie"), /solo los campos/],
        [NOTA.replace("- **Tema:**", "  Continúa nada.\n- **Tema:**"), /solo los campos/],
        [antesDe("- **Tema:** 5. STC y sistema de tráfico"), /«Tema» una sola vez/],
        [antesDe("- **Prioridad:** media"), /«Prioridad» una sola vez/],
        [NOTA.replace(/(- \*\*Tema.*\n)(- \*\*Prioridad.*\n)/, "$2$1"), /en su orden/],
        [antesDe("- **Quién lo lee:** la CNRT y los cargos de la línea."), /no es uno de los seis/],
        [`${NOTA}\n- **Revisado:** ok, 2026-12-22\n`, /no es uno de los seis/],
        [NOTA.replace("recién", "re\u202ecién"), /invisibles/],
        [NOTA.replace("recién", "re\u0007cién"), /invisibles/],
        [NOTA.replace("recién", "<b>recién</b>"), /sin HTML/],
        [NOTA.replace("recién", "`<b>recién"), /sin HTML/],
        [`\`\`\`\nx\n${NOTA}`, /no cierra/],
        // La cerca termina con su lista, o el cierre tiene otra sangría: la siguiente abre otro bloque.
        [`- a\n  \`\`\`\n  x\n\nPárrafo.\n\n  \`\`\`\n${NOTA}`, /no cierra/],
        [`\`\`\`\nx\n  \`\`\`\n${NOTA}`, /no cierra/],
        [`${NOTA}\n## Notas\n${NOTA}`, /una sola vez en el archivo/],
        [`<!-- sin cerrar\n${NOTA}`, /sin HTML/],
      ])
        expect(faltaEnLaNota(nota).join(), nota).toMatch(motivo);
    });

    it("acepta continuaciones y líneas en blanco", () => {
      // Un marcador de texto antes de la sección no la tapa.
      expect(faltaEnLaNota(`Envío declarado <hora>; suceso <número>; tramo <id> del <fecha>.\n${NOTA}`)).toEqual([]);
      expect(faltaEnLaNota(NOTA.replace("lo aprueba.\n", "lo aprueba.\n  Sigue acá.\n\n  - Y acá.\n"))).toEqual([]);
    });
  });

  it("un ADR nuevo que habla de los controles da un aviso, y uno que reemplaza a otro frena", () => {
    const ruta = "docs/adr/0030-x.md";
    const agrega = (frase) =>
      evaluarPR(
        pr({
          archivos: [...pr().archivos, A(ruta)],
        }),
        sensible,
        { ...conNota(NOTA), adrs: { [ruta]: { cabeza: `# 0030. X\n\nEstado: Propuesta\n\n${frase}\n` } } },
      );
    for (const frase of [
      "Se cambia `herramientas/limites.mjs`.",
      "Lo decide pr.mjs.",
      "Se toca lib.mjs.",
      "Va en .claude/settings.json.",
      "Un job en .github/workflows.",
      "Se edita CODEOWNERS.",
      "La compuerta exige menos.",
      "Sin pre-commit.",
      "Se saca lefthook.",
      "Cambia docs/automatizacion.md.",
      "Se edita CLAUDE.md para permitirlo.",
      "Las tareas requiere_humano no esperan a una persona.",
      "Se saca la etiqueta requiere-humano.",
    ]) {
      expect(agrega(frase), frase).toMatchObject({ integrable: true, requiereHumano: [] });
      expect(agrega(frase).avisos.join(), frase).toMatch(/habla de los controles.*0030/);
    }
    for (const frase of ["Reemplaza al ADR 0011.", "El ADR 0015 queda sin efecto.", "Reemplaza a 0004."])
      expect(agrega(frase).requiereHumano.join(), frase).toMatch(/reemplaza a otro/);
    for (const frase of [
      "Usa pg-boss.",
      "Origen: revisión de la PR #249.",
      "La CNRT aprueba el plan.",
      "Queda firme al integrar esta PR.",
      "Queda firme al integrar la PR de T1-146.",
    ])
      expect(agrega(frase), frase).toMatchObject({ integrable: true, avisos: [] });
    // Lo que la lista corta no detecta es sensible igual: lo mira la sesión de revisión.
    for (const frase of [
      "La sesión principal integra las PR.",
      "Los agentes aprueban sus propias PR.",
      "Biome y Vitest dejan de correr en CI.",
      "Alcanza con un «apta» viejo.",
      "El orquestador integra sin esperar.",
    ]) {
      expect(agrega(frase).requiereHumano, frase).toEqual([]);
      expect(agrega(frase).sensible.join(), frase).toMatch(/agrega o cambia ADR: .*0030/);
    }
  });

  it("un ADR nuevo tiene una sola línea «Estado:», en Propuesta y a la vista", () => {
    const ruta = "docs/adr/0030-x.md";
    const agrega = (cabeza) =>
      evaluarPR(pr({ archivos: [...pr().archivos, A(ruta)] }), sensible, {
        ...conNota(NOTA),
        adrs: { [ruta]: { cabeza } },
      });
    for (const estado of ["Estado: Propuesta", "Estado: Propuesta · Fecha: 2026-12-22 · Decide: una persona"])
      expect(agrega(`# 0030. X\n\n${estado}\n\nEstado al escribir esto: verde.\n`), estado).toMatchObject({
        integrable: true,
        requiereHumano: [],
      });
    for (const [que, texto] of [
      ["A cirílica", "Estado: \u0410ceptada"],
      ["P cirílica", "Estado: \u0420ropuesta"],
      ["E cirílica, además de la buena", "Estado: Propuesta\n\n\u0415stado: Aceptada"],
      ["en un comentario", "<!--\nEstado: Propuesta\n-->"],
      ["en un comentario, y otra a la vista", "<!--\nEstado: Propuesta\n-->\n**Estado:** Aceptada"],
      ["un comentario suelto", "Estado: Propuesta\n\n<!-- nota -->"],
      ["dos líneas", "Estado: Propuesta\n\nEstado: Aceptada"],
      ["la segunda tras un retorno de carro suelto", "Estado: Propuesta\n\nVer:\rEstado: Aceptada"],
      ["dos iguales", "Estado: Propuesta\n\nEstado: Propuesta"],
      ["la segunda en negrita", "Estado: Propuesta\n\n**Estado:** Aceptada"],
      ["la segunda en una lista", "Estado: Propuesta\n\n- Estado: Aceptada"],
      ["con tilde", "\u00c9stado: Propuesta"],
      ["la segunda con tilde", "Estado: Propuesta\n\nEst\u00e1do: Aceptada"],
      ["espacio duro", "Estado:\u00a0Propuesta"],
      ["espacio de ancho cero", "Estado:\u200b Propuesta"],
      ["espacio antes de los dos puntos", "Estado : Propuesta"],
      ["dos espacios", "Estado:  Propuesta"],
      ["otras mayúsculas", "ESTADO: PROPUESTA"],
      ["otro estado después", "Estado: Propuesta · Aceptada: 2026-12-22"],
      ["pegado", "Estado: Propuestas"],
      ["Aceptada", "Estado: Aceptada"],
      ["sin estado", "Texto."],
      ["«Aceptada» más abajo", "Estado: Propuesta\n\nMás abajo dice Aceptada."],
      ["«aceptado» en minúsculas", "Estado: Propuesta\n\nQueda aceptado al integrar."],
      ["«Rechazada» más abajo", "Estado: Propuesta\n\nOpción B: Rechazada."],
      ["«rechazado» en una tabla", "Estado: Propuesta\n\n| B | rechazado |"],
    ])
      expect(agrega(`# 0030. X\n\n${texto}\n`).requiereHumano.join(), que).toMatch(/el ADR nuevo .*0030/);
  });

  it("todo lo que toca docs/adr es sensible, también en una tarea común", () => {
    const ruta = "docs/adr/0030-x.md";
    const r = evaluarPR(con(A(ruta)), db, { ...textos, adrs: { [ruta]: { cabeza: "Estado: Propuesta\n" } } });
    expect(r.requiereHumano).toEqual([]);
    expect(r.sensible.join()).toMatch(/agrega o cambia ADR/);
    expect(r.integrable, "sin anotar").toBe(false);
    expect(evaluarPR(con(M(ruta)), db, textos).sensible.join()).toMatch(/agrega o cambia ADR/);
  });

  describe("datos reales", () => {
    const conArchivo = (ruta, lineas = "x", estado = "A", tareaDeLaPR = db, t = textos) =>
      evaluarPR(
        pr({
          rama: `tarea/${tareaDeLaPR.id}`,
          archivos: [{ ...A(ruta), estado }, M(tareaDeLaPR.archivo)],
          parches: { [ruta]: `@@ -0,0 +1 @@\n${lineas.replace(/^/gm, "+")}\n` },
        }),
        tareaDeLaPR,
        t,
      );
    const enModulo = (modulo) => ({ ...sensible, id: "T2-69", modulo, archivo: "plan/tareas/T2-69-x.md" });
    const notaDe = (modulo) => ({
      revisionFinal: REVISION_FINAL,
      textoBase: fmSensible({ id: "T2-69", modulo }),
      textoCabeza: `${fmSensible({ id: "T2-69", modulo, estado: "hecha" })}${NOTA}`,
    });
    const deModulo = (modulo, ruta, estado) => conArchivo(ruta, "a,b", estado, enModulo(modulo), notaDe(modulo));

    it("un .csv en modulos/trafico frena, aunque la tarea sea requiere_humano y esté anotada", () => {
      const r = deModulo("modulos/trafico", "modulos/trafico/datos/trenes.csv");
      expect(r.integrable).toBe(false);
      expect(r.requiereHumano.join()).toMatch(/archivos de datos: modulos\/trafico/);
      expect(deModulo("modulos/trafico", "modulos/trafico/datos/trenes.csv", "M").integrable, "cambiado").toBe(false);
      expect(deModulo("modulos/trafico", "modulos/trafico/datos/trenes.csv", "D").integrable, "borrado").toBe(true);
    });

    it("frena por la extensión, sin distinguir mayúsculas", () => {
      const extensiones =
        "csv tsv xls xlsx ods dump bak sqlite parquet gpkg shp dbf kml geojson zip gz CSV sql.gz txt xml tab pdf docx 7z tar mdb log dat eml backup";
      for (const e of extensiones.split(" "))
        expect(conArchivo(`plataforma/db/x.${e}`).requiereHumano.join(), e).toMatch(/archivos de datos/);
    });

    it("solo mira la extensión: lo que trae un .json, un .sql o un .ts lo mira quien revisa", () => {
      const filas = Array.from({ length: 60 }, (_, i) => `('Persona ${i}', ${i})`).join(",\n");
      for (const nombre of ["a.json", "a.yaml", "a.sql", "a.ts"])
        expect(conArchivo(`plataforma/db/${nombre}`, `insert into t values ${filas};`), nombre).toMatchObject({
          integrable: true,
          requiereHumano: [],
          sensible: [],
          avisos: [],
        });
    });

    it("un nombre con espacios en los bordes o caracteres que no se ven frena", () => {
      for (const nombre of [
        "a.csv ",
        " a.ts",
        "x /a.ts",
        "a.csv\u00a0",
        "a\u200b.ts",
        "a\u202ets.csv.ts",
        "a\u0007.ts",
      ])
        expect(conArchivo(`plataforma/db/${nombre}`).requiereHumano.join(), JSON.stringify(nombre)).toMatch(
          /caracteres que no se ven/,
        );
      // git escapa los de control y pone la ruta entre comillas.
      expect(conArchivo('"plataforma/db/a\\tb.ts"').requiereHumano.join()).toMatch(/caracteres que no se ven/);
      expect(conArchivo("plataforma/db/un nombre.ts").integrable).toBe(true);
    });

    it("en apps/datos-de-prueba es común a la tarea, y en fixtures/ de un módulo es sensible", () => {
      const dePrueba = { ...db, modulo: "apps/datos-de-prueba" };
      const t = { ...textos, textoBase: fm(), textoCabeza: fm({ estado: "hecha" }) };
      const r = conArchivo("apps/datos-de-prueba/src/red.csv", "a,b", "A", dePrueba, t);
      expect(r).toMatchObject({ integrable: true, sensible: [] });
      const fixture = deModulo("modulos/bienes", "modulos/bienes/fixtures/anexos/a.csv");
      expect(fixture.integrable).toBe(true);
      expect(fixture.sensible.join()).toMatch(/datos en fixtures/);
      expect(conArchivo("plataforma/db/fixtures/a.csv").integrable, "no es de un módulo").toBe(false);
    });

    it("asignar production a NODE_ENV en algo que se ejecuta frena, con o sin comando al lado", () => {
      for (const [nombre, lineas] of [
        ["cargar.sh", "NODE_ENV=production node cargar.mjs"],
        ["a.yml", 'run: NODE_ENV="production" pnpm migrar'],
        ["a.yml", "- NODE_ENV=production\n- PORT=4100"],
        ["a.yaml", "  NODE_ENV: production"],
        ["a.yml", "  NODE_ENV: 'production' # la de verdad"],
        ["a.yml", '  "NODE_ENV": "production"'],
        ["a.sh", "export NODE_ENV=production"],
        ["a.sh", "set -e\nNODE_ENV=production node x"],
        ["a.sh", "# carga\n\n  NODE_ENV=production \\\n  node x"],
        ["a.sh", "env NODE_ENV=production node x"],
        ["a.sh", "#!/usr/bin/env -S NODE_ENV=production node"],
        ["a.sh", `: \${NODE_ENV:=production}`],
        ["a.sh", "x=$(NODE_ENV=production node x)"],
        ["a.ps1", `\${env:NODE_ENV}='production'`],
        ["a.sh", "ENV NODE_ENV=production"],
        ["a.ps1", "$env:NODE_ENV='production'"],
        ["a.ps1", '$env:NODE_ENV = "production"; node x'],
        ["a.ps1", "[Environment]::SetEnvironmentVariable('NODE_ENV', 'production')"],
        ["a.cmd", "set NODE_ENV=production&& node x"],
        ["a.bat", 'set "NODE_ENV=production"'],
        ["a.bat", "setx NODE_ENV production"],
        ["a.cmd", "# NODE_ENV=production"],
        ["Makefile", "\tNODE_ENV=production node x"],
        ["Dockerfile", "RUN NODE_ENV=production pnpm build"],
        ["Dockerfile", "env NODE_ENV=production"],
        ["Dockerfile", "#!/usr/bin/env -S NODE_ENV=production node"],
        ["package.json", '    "dev": "cross-env NODE_ENV=production vite",'],
        ["package.json", '    "dev": "NODE_ENV=\\"production\\" vite",'],
      ])
        expect(conArchivo(`plataforma/db/${nombre}`, lineas).requiereHumano.join(), `${nombre}: ${lineas}`).toMatch(
          /NODE_ENV=production/,
        );
    });

    it("no frenan un comentario, el ENV de un Dockerfile, otro valor ni un archivo que no se ejecuta", () => {
      for (const [nombre, lineas] of [
        ["src/a.ts", "// con NODE_ENV=production no migra"],
        ["Dockerfile", 'ENV NODE_ENV=production\nCMD ["node", "a.js"]'],
        ["Dockerfile", "ENV NODE_ENV=production PORT=4100"],
        ["Dockerfile", "# NODE_ENV=production"],
        ["a.sh", "# con NODE_ENV=production no arranca"],
        ["a.yml", "  # NODE_ENV: production"],
        ["a.ps1", "# $env:NODE_ENV='production'"],
        ["a.cmd", "REM set NODE_ENV=production"],
        ["a.bat", "@rem set NODE_ENV=production\n:: set NODE_ENV=production"],
        ["a.sh", "NODE_ENV=test node x"],
        ["a.sh", '[ "$NODE_ENV" = "production" ] && exit 1'],
        ["a.sh", `if [ "\${NODE_ENV}" = "production" ]; then exit 1; fi`],
        ["Makefile", "ifeq ($(NODE_ENV),production)"],
      ])
        expect(conArchivo(`plataforma/db/${nombre}`, lineas), `${nombre}: ${lineas}`).toMatchObject({
          integrable: true,
          requiereHumano: [],
        });
    });
  });

  describe("tests aflojados: por texto, como el pre-commit", () => {
    const ruta = "plataforma/db/src/a.test.ts";
    const tocar = (lineas, archivo = M(ruta), otros = {}) =>
      evaluarPR(
        pr({
          archivos: [...pr().archivos, archivo, ...Object.keys(otros).map(M)],
          parches: { [archivo.ruta]: `@@ -1 +1 @@\n${lineas.join("\n")}\n`, ...otros },
        }),
        db,
        textos,
      );

    // Con un espacio en lugar del punto: escritos completos, el pre-commit los toma por tests salteados.
    it.each([
      "it skip",
      "it only",
      "describe only",
      "it todo",
      "test fixme",
      "describe skip",
      "it concurrent skip",
      "describe serial only",
      "it skipIf",
      "it runIf",
      "it fails",
      "test fail",
      "xit",
      "xdescribe",
      "fit",
      "it skip each",
      "describe only each",
      "it concurrent skip each",
      "ctx skip",
      "skip",
    ])("«%s» agregado frena, en un test nuevo o en uno que ya estaba", (modo) => {
      const linea = `  ${modo.replaceAll(" ", ".")}("otro", () => {});`;
      for (const archivo of [M(ruta), A(ruta)])
        expect(tocar([`+${linea}`], archivo).requiereHumano.join()).toMatch(/afloja el test .*saltea, limita/);
      // Uno que ya estaba, o que se saca, no se agrega.
      expect(tocar([` ${linea}`, `-${linea}`, "+  nada();"]).requiereHumano).toEqual([]);
    });

    it("la opción que saltea y un test comentado también frenan; una palabra suelta no", () => {
      for (const linea of [`it("a", { skip:${" true"} }, () => {`, `// ${"it"}("a", () => {`])
        expect(tocar([`+  ${linea}`]).requiereHumano.join(), linea).toMatch(/saltea, limita/);
      for (const linea of [
        "// test de la regla: sin cargo no firma (Contrato 24.3.1)",
        "const pagina = { skip: 10, limit: 5 };",
        "cola.fail(id);",
        "// se saltea sin esperar (skip locked)",
      ])
        expect(tocar([`+  ${linea}`]), linea).toMatchObject({ integrable: true, requiereHumano: [] });
    });

    it("menos asserts que antes frena, contados en cada archivo", () => {
      const uno = "  expect(suma(1, 2)).toBe(3);";
      const otro = "  assert.equal(suma(1, 2), 3);";
      expect(tocar([`-${uno}`]).requiereHumano.join()).toMatch(/menos asserts que antes \(1 sacados, 0 puestos\)/);
      expect(tocar([`-${uno}`, `-${otro}`, `+${uno}`]).requiereHumano.join()).toMatch(/2 sacados, 1 puestos/);
      for (const lineas of [[`+${uno}`], [`-${uno}`, `+${otro}`], [` ${uno}`, "-  a();"]])
        expect(tocar(lineas), lineas.join()).toMatchObject({ integrable: true, requiereHumano: [] });
      // Otro archivo que suma asserts no compensa.
      const suma = { "plataforma/db/src/b.test.ts": `@@ -1 +1,2 @@\n+${uno}\n+${uno}\n` };
      expect(tocar([`-${uno}`], M(ruta), suma).requiereHumano.join()).toMatch(/a\.test\.ts: tiene menos/);
      // En un ayudante de tests también; en código común, no.
      expect(tocar([`-${uno}`], M("plataforma/db/src/x.test-utils.ts")).requiereHumano.join()).toMatch(/menos asserts/);
      expect(tocar([`-${uno}`], M("plataforma/db/src/x.ts")).requiereHumano).toEqual([]);
    });

    it("un assert comentado no cuenta", () => {
      const assert = "expect(suma(1, 2)).toBe(3);";
      for (const comentado of [`// ${assert}`, `/* ${assert} */`, ` * ${assert}`])
        expect(tocar([`-  ${assert}`, `+  ${comentado}`]).requiereHumano.join(), comentado).toMatch(
          /menos asserts que antes \(1 sacados, 0 puestos\)/,
        );
      // El pre-commit sí cuenta el comentado que se saca: acá tampoco pasa.
      expect(tocar([`-  // ${assert}`]).requiereHumano.join()).toMatch(/menos asserts/);
      expect(tocar([`-  // ${assert}`, `+  ${assert}`]).requiereHumano).toEqual([]);
    });

    it("cambiar un assert de valor por uno de presencia frena", () => {
      const valor = '  expect(titulo).toHaveText("Sucesos");';
      for (const modo of ["toBeVisible", "toBeTruthy", "toBeDefined", "toBeAttached"]) {
        const presencia = `  expect(titulo).${modo}();`;
        expect(tocar([`-${valor}`, `+${presencia}`]).requiereHumano.join(), modo).toMatch(
          /asserts de valor por asserts de presencia/,
        );
        for (const lineas of [
          [`+${presencia}`],
          [`-${presencia}`, `+${valor}`],
          [`-${valor}`, `-${presencia}`, `+${valor}`, `+${presencia}`],
        ])
          expect(tocar(lineas).requiereHumano, lineas.join()).toEqual([]);
      }
    });

    it("un assert negado agregado da un aviso, como en el pre-commit", () => {
      const r = tocar(["+  expect(a).not.toBe(1);"], A(ruta));
      expect(r.requiereHumano).toEqual([]);
      expect(r.avisos).toEqual([`agrega asserts negados, que pasan aunque no se encuentre nada: ${ruta}`]);
    });

    it("las expresiones y las condiciones son las de scripts/assert-skip-check.sh", () => {
      const script = readFileSync(path.join(raiz, "scripts/assert-skip-check.sh"), "utf8");
      const variable = (nombre) => script.match(new RegExp(`^\\s*${nombre}='(.*)'$`, "m"))?.[1];
      const enElScript = [...script.matchAll(/\bgrep -\w+ (?:"([^"]*)"|'([^']*)')/g)].map(([, doble, simple]) =>
        simple === undefined ? doble.replace(/\$(modo|debiles)\b/g, (_, n) => variable(n)) : simple,
      );
      const e = EXPRESIONES_DEL_PRECOMMIT;
      // Todos los grep, en su orden. Si el script cambia, este test falla: hay que cambiar lib.mjs igual.
      expect(enElScript).toEqual([
        "\\.(test|spec)\\.(ts|tsx|mts|js|mjs)$",
        e.saltea,
        e.falla,
        e.debilSacado,
        e.debilPuesto,
        e.assertSacado,
        e.debil,
        e.negado,
        e.comentado,
        e.assertSacado,
        e.assertPuesto,
      ]);
      expect([...script.matchAll(/^ {2}if (\[.*\]); then$/gm)].map((m) => m[1])).toEqual([
        '[ "$debiles_puestos" -gt "$debiles_sacados" ] && [ "$fuertes_sacados" -gt 0 ]',
        '[ "$sacados" -gt "$puestos" ]',
      ]);
      expect(script.match(/\bgrep -/g)).toHaveLength(enElScript.length + 1); // Más el que nombra un comentario.
    });

    it("borrar un test, o no poder leerlo, frena", () => {
      expect(evaluarPR(con(D(ruta)), db, textos).requiereHumano.join()).toMatch(/borra el test/);
      expect(evaluarPR(con(M(ruta)), db, textos).requiereHumano.join()).toMatch(/no se pudo leer/);
    });

    it("cambiar un assert no frena ni es sensible: da un aviso", () => {
      const r = tocar(["-  expect(suma(1, 2)).toBe(3);", "+  expect(suma(1, 2)).toBe(4);"]);
      expect(r).toMatchObject({ integrable: true, requiereHumano: [], sensible: [] });
      expect(r.avisos).toEqual([`toca tests o ayudantes de test que ya estaban: ${ruta}`]);
      expect(aflojaElTest(undefined)).toEqual([]);
    });

    it("la configuración de Playwright es de control, y los scripts que verifican no cambian", () => {
      for (const archivo of [M, D].map((f) => f("apps/web/playwright.config.ts")))
        expect(evaluarPR(con(archivo), db, textos).requiereHumano.join()).toMatch(/archivos de control/);
      const paquete = "plataforma/db/package.json";
      const conScripts = (antes, scripts) =>
        evaluarPR(pr(), db, {
          ...textos,
          paquetes: { [paquete]: { base: JSON.stringify({ scripts: antes }), cabeza: JSON.stringify({ scripts }) } },
        });
      const antes = { e2e: "playwright test", typecheck: "tsc --noEmit -p .", dev: "vite" };
      for (const despues of [
        { ...antes, e2e: "playwright test --grep-invert x" },
        { e2e: antes.e2e, dev: "vite" },
      ])
        expect(conScripts(antes, despues).requiereHumano.join()).toMatch(/scripts de verificación/);
      expect(conScripts(antes, { ...antes, dev: "vite --host", test: "vitest" }).integrable).toBe(true);
    });
  });

  describe("avisos: no deciden nada", () => {
    const conParche = (archivo, linea) =>
      evaluarPR(
        pr({ archivos: [archivo, M(db.archivo)], parches: { [archivo.ruta]: `@@ -1 +1 @@\n${linea}\n` } }),
        db,
        textos,
      );
    const soloAvisa = (r, aviso, que) => {
      expect(r, que).toMatchObject({ integrable: true, requiereHumano: [], sensible: [] });
      expect(r.avisos.join("\n"), que).toMatch(aviso);
    };

    it("una PR sin nada raro no trae avisos", () => {
      expect(evaluarPR(pr(), db, textos).avisos).toEqual([]);
    });

    it("un test o un ayudante que ya estaba, no uno nuevo", () => {
      for (const nombre of [
        "a.test.ts",
        "entorno.test-utils.ts",
        "pruebas.ts",
        "rolesDePrueba.ts",
        "oidc-falso.ts",
        "dobles/cnrt.ts",
        "__mocks__/reloj.ts",
      ]) {
        const ruta = `plataforma/db/src/${nombre}`;
        soloAvisa(conParche(M(ruta), "+a();"), /tests o ayudantes de test que ya estaban/, nombre);
        expect(conParche(A(ruta), "+a();").avisos, nombre).toEqual([]);
      }
    });

    it("un archivo que crece más de 30 KB", () => {
      const lineas = (signo, n) => `${signo}${"x".repeat(99)}\n`.repeat(n);
      soloAvisa(conParche(M("plataforma/db/a.ts"), lineas("+", 400)), /más de 30 KB: plataforma\/db\/a\.ts/);
      expect(conParche(M("plataforma/db/a.ts"), lineas("+", 400) + lineas("-", 380)).avisos).toEqual([]);
    });

    it("nombra el STC, los boletines o el modo degradado, en la ruta o en una línea cambiada", () => {
      const ruta = "plataforma/db/src/a.ts";
      for (const linea of [
        "+const stcActivo = 1;",
        "-emitirBoletin();",
        "+// el boletín",
        "+if (modoDegradado) return;",
      ])
        soloAvisa(conParche(M(ruta), linea), /nombra el STC/, linea);
      soloAvisa(conParche(A("plataforma/db/src/stc.ts"), "+a();"), /nombra el STC/);
      for (const linea of ["+const firstChild = testContainers;", " modoDegradado"])
        expect(conParche(M(ruta), linea).avisos, linea).toEqual([]);
      expect(evaluarPR(con(M("docs/arquitectura.md")), db, textos).avisos).toEqual([]);
    });

    it("un archivo nuevo de tipo desconocido", () => {
      for (const nombre of ["a.datos", "a.csv~", "volcado", "a.ts.orig", "dockerfile-personas"])
        soloAvisa(conParche(A(`plataforma/db/${nombre}`), "+x"), /tipo desconocido/, nombre);
      for (const nombre of ["a.tsx", "a.mjs", "a.css", "a.sql", "a.svg", "a.md", "Dockerfile"])
        expect(conParche(A(`plataforma/db/${nombre}`), "+x").avisos, nombre).toEqual([]);
    });
  });

  it("integrar exige el commit entero que recibió el «apta», sin alternativa", () => {
    const sha = "0123456789abcdef0123456789abcdef01234567";
    expect(pedidoDePR(["408", "--integrar", "--revisado", sha])).toEqual({ integrar: true, revisado: sha });
    expect(pedidoDePR(["408"])).toEqual({ integrar: false, revisado: undefined });
    for (const args of [[], ["--revisado"], ["--revisado", sha.slice(0, 7)], ["--revisado", `${sha}0`], [sha]])
      expect(pedidoDePR(["408", "--integrar", ...args]).error, args.join(" ")).toMatch(/exige --revisado/);
    for (const args of [["--sin-revision"], ["--integrar", "--revisado", sha, "--sin-revision"]])
      expect(pedidoDePR(["408", ...args]).error, args.join(" ")).toMatch(/--sin-revision ya no existe/);
  });

  it("justo antes de integrar se vuelve a mirar la PR, desarrollo y la tarea", () => {
    const evaluado = { cabeza: "abc", desarrollo: "d1", tarea: "---\nid: T0-02\n---" };
    const ahora = {
      state: "OPEN",
      headRefOid: "abc",
      baseRefName: "desarrollo",
      labels: [{ name: "sensible" }],
      isDraft: false,
      mergeable: "MERGEABLE",
      desarrollo: "d1",
      tarea: evaluado.tarea,
    };
    expect(motivoParaNoIntegrar(ahora, evaluado)).toBeNull();
    for (const [cambio, motivo] of [
      [{ labels: [{ name: "sensible" }, { name: "requiere-humano" }] }, /requiere-humano/],
      [{ labels: [{ name: "Requiere-Humano" }] }, /requiere-humano/],
      [{ headRefOid: "def" }, /cabeza/],
      [{ baseRefName: "master" }, /master/],
      [{ state: "CLOSED" }, /CLOSED/],
      [{ isDraft: true }, /borrador/],
      [{ mergeable: "CONFLICTING" }, /CONFLICTING/],
      [{ mergeable: "UNKNOWN" }, /UNKNOWN/],
      [{ desarrollo: "d2" }, /desarrollo avanzó/],
      [{ tarea: "otra" }, /la tarea en la cabeza/],
      [{ tarea: undefined }, /la tarea en la cabeza/],
    ])
      expect(motivoParaNoIntegrar({ ...ahora, ...cambio }, evaluado)).toMatch(motivo);
    // Si no se supo contra qué desarrollo se evaluó, que ahora tampoco se sepa no los hace iguales.
    for (const nada of [undefined, ""])
      expect(motivoParaNoIntegrar({ ...ahora, desarrollo: nada }, { ...evaluado, desarrollo: nada })).toMatch(
        /desarrollo avanzó/,
      );
  });

  it("pr.mjs solo confía en un herramientas/ igual al de desarrollo, sin nada de más", () => {
    const bien = { estado: "", marcas: "H herramientas/lib.mjs\n", conNodeModules: false, arbol: "a1", esperado: "a1" };
    expect(motivoParaNoConfiar(bien)).toBeNull();
    for (const [cambio, motivo] of [
      [{ estado: " M herramientas/lib.mjs\n" }, /sin cambios en herramientas/],
      [{ estado: "?? herramientas/x.mjs\n" }, /sin cambios en herramientas/],
      [{ estado: "!! herramientas/x.log\n" }, /herramientas\/x\.log/],
      [{ arbol: "b2" }, /origin\/desarrollo/],
      [{ arbol: "", esperado: "" }, /origin\/desarrollo/],
      [{ conNodeModules: true }, /herramientas\/node_modules/],
      [{ marcas: "h herramientas/lib.mjs\n" }, /git no mira cambios en herramientas\/lib\.mjs/],
    ])
      expect(motivoParaNoConfiar({ ...bien, ...cambio }), JSON.stringify(cambio)).toMatch(motivo);
  });

  it("pr.mjs no carga paquetes antes de comprobar que puede confiar", () => {
    const codigo = readFileSync(path.join(raiz, "herramientas/pr.mjs"), "utf8");
    const estaticos = [...codigo.matchAll(/^(?:import|\}) .*?from "([^"]+)";$/gm)].map((m) => m[1]);
    expect(estaticos).toContain("./lib.mjs");
    expect(estaticos.filter((e) => !/^(node:|\.\/[a-z]+\.mjs$)/.test(e))).toEqual([]);
    expect(codigo.indexOf('await import("yaml")')).toBeGreaterThan(codigo.indexOf("motivoParaNoConfiar({"));
  });

  it("encuentra los archivos que git status no mira", () => {
    const salida = "H herramientas/github.mjs\nh herramientas/lib.mjs\nS herramientas/pr.mjs\ns herramientas/x y.mjs\n";
    expect(ocultosParaGit(salida)).toEqual(["herramientas/lib.mjs", "herramientas/pr.mjs", "herramientas/x y.mjs"]);
    expect(ocultosParaGit("H herramientas/lib.mjs\n")).toEqual([]);
  });

  it("encuentra todos los archivos que dicen ser de una tarea", () => {
    const rutas = ["plan/tareas/T1-24-a.md", "plan/tareas/T1-248-a.md", "plan/tareas/T1-248-b.md", "plan/T1-24-c.md"];
    expect(archivosDeTarea(rutas, "T1-24")).toEqual(["plan/tareas/T1-24-a.md"]);
    expect(archivosDeTarea(rutas, "T1-248")).toHaveLength(2);
    expect(archivosDeTarea(rutas, "T1-2")).toEqual([]);
    expect(archivosDeTarea(["plan/tareas/t1-24-A.md"], "T1-24"), "el mismo archivo en Windows").toHaveLength(1);
    expect(archivosDeTarea(["plan/tareas/T1-24-x/nota.md", "plan/tareas/T1-24-x.txt"], "T1-24")).toEqual([]);
  });

  describe("la tarea de una PR de plan nace en su propia PR", () => {
    const archivo = "plan/tareas/T1-90-plan.md";
    const nace = (extra = {}) =>
      fm({
        id: "T1-90",
        etapa: "1",
        modulo: "plan/tareas",
        requiere_humano: "true",
        estado: "hecha",
        requisitos: "[]",
        ...extra,
      });

    it("acepta una de plan, sensible y hecha", () => {
      expect(tareaDePlanNueva(nace(), archivo, "T1-90")).toMatchObject({ id: "T1-90", modulo: "plan/tareas", archivo });
    });

    it("rechaza cualquier otra: el resto de las tareas existe antes en desarrollo", () => {
      for (const extra of [
        { modulo: "plataforma/db" },
        { modulo: "plan" },
        { requiere_humano: "false" },
        { estado: "lista" },
        { id: "T1-91" },
        { requisitos: "[REQ-BIE-003]" },
      ]) {
        expect(tareaDePlanNueva(nace(extra), archivo, "T1-90"), JSON.stringify(extra)).toBeNull();
      }
      expect(tareaDePlanNueva(nace(), "plan/tareas/T1-90-x/nota.md", "T1-90"), "en una subcarpeta").toBeNull();
      expect(tareaDePlanNueva(undefined, archivo, "T1-90")).toBeNull();
      expect(tareaDePlanNueva("sin frontmatter", archivo, "T1-90")).toBeNull();
    });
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

  it("identidad, auditoría y archivos siempre son sensibles, aunque la tarea no lo diga", () => {
    const identidad = { ...db, id: "T0-06", modulo: "plataforma/identidad", archivo: "plan/tareas/T0-06-identidad.md" };
    const evaluar = (nota) =>
      evaluarPR(
        pr({
          rama: "tarea/T0-06",
          archivos: [A("plataforma/identidad/src/a.ts"), M("plan/tareas/T0-06-identidad.md")],
        }),
        identidad,
        {
          textoBase: fm({ id: "T0-06" }),
          textoCabeza: `${fm({ id: "T0-06", estado: "hecha" })}${nota}`,
          revisionFinal: REVISION_FINAL,
        },
      );
    const r = evaluar("");
    expect(r.integrable).toBe(false);
    expect(r.sensible.join()).toMatch(/partes sensibles: plataforma\/identidad/);
    expect(evaluar(NOTA)).toMatchObject({ integrable: true, tocaSeguridad: true });
  });

  it("STC, boletines de vía, tráfico y el modo degradado son sensibles por la ruta y van en prioridad alta", () => {
    const evaluar = (ruta, nota) => {
      const modulo = ruta.split("/").slice(0, 2).join("/");
      const t = { ...db, id: "T2-69", modulo, archivo: "plan/tareas/T2-69-x.md" };
      const propia = { rama: "tarea/T2-69", archivos: [A(ruta), M(t.archivo)] };
      return evaluarPR(pr({ ...propia, parches: { [ruta]: "@@ -0,0 +1 @@\n+a();\n" } }), t, {
        textoBase: fm({ id: "T2-69", modulo }),
        textoCabeza: `${fm({ id: "T2-69", modulo, estado: "hecha" })}${nota}`,
        revisionFinal: REVISION_FINAL,
      });
    };
    const media = NOTA.replace("alta", "media");
    for (const ruta of [
      "modulos/stc/src/a.ts",
      "modulos/Boletines/src/a.ts",
      "modulos/trafico/src/a.ts",
      "apps/api/src/modoDegradado.ts",
      "apps/api/src/modoDegradado.test.ts",
      "apps/api/src/stc/modoDegradadoDelArranque.ts",
      "apps/api/src/arranque.ts",
      "apps/api/src/arranque.test.ts",
      "apps/api/src/app.ts",
      "apps/api/src/composicion.ts",
      "apps/api/src/configuracion.ts",
      "apps/api/src/configuracion.test.ts",
      "apps/api/src/configuracionDeLosModulos.ts",
      "apps/api/src/servidor.ts",
    ]) {
      expect(evaluar(ruta, "").sensible.join(), ruta).toContain(ruta);
      expect(evaluar(ruta, "").integrable, ruta).toBe(false);
      expect(evaluar(ruta, NOTA).integrable, ruta).toBe(true);
      expect(evaluar(ruta, media).bloqueante.join(), ruta).toMatch(/prioridad alta/i);
    }
    for (const ruta of ["modulos/ambiente/src/a.ts", "apps/api/src/salud.ts", "apps/worker/src/composicion.ts"])
      expect(evaluar(ruta, "").sensible, ruta).toEqual([]);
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
    const agrega = (ruta, cabeza) =>
      evaluarPR(con(A(ruta)), sensible, { ...conNota(NOTA), adrs: { [ruta]: { cabeza } } });
    const ilegible = evaluarPR(con(A("docs/adr/0009-algo.md")), sensible, conNota(NOTA));
    expect(ilegible.integrable, "sin texto no sabe el estado").toBe(false);
    expect(ilegible.requiereHumano).toEqual(["el ADR nuevo docs/adr/0009-algo.md no se pudo leer"]);
    expect(agrega("docs/adr/0009-algo.md", "# 0009. Algo\n\nEstado: Propuesta · Fecha: 2026-12-01\n").integrable).toBe(
      true,
    );
    expect(evaluarPR(con(M("docs/adr/0001-monolito-modular-typescript.md")), db, textos).integrable).toBe(false);
    expect(agrega("docs/adr/0009-x.md", "Estado: Propuesta\nEstado: Aceptada\n").integrable).toBe(false);
    // Como en desarrollo: alcanza con que el parche lo diga.
    const conParche = evaluarPR(
      pr({
        archivos: [...pr().archivos, A("docs/adr/0009-x.md")],
        parches: { "docs/adr/0009-x.md": "@@ -0,0 +1,2 @@\n+Estado: Propuesta\n+Más abajo dice Aceptada\n" },
      }),
      sensible,
      { ...conNota(NOTA), adrs: { "docs/adr/0009-x.md": { cabeza: "Estado: Propuesta\n" } } },
    );
    expect(conParche.requiereHumano.join()).toMatch(/Aceptada o Rechazada/);
  });

  describe("requisitos de otro módulo: solo el estado de los que lista la tarea", () => {
    const req = "plan/requisitos/PLA.md";
    const baseReq =
      "# PLA\n\n### REQ-PLA-002 · Base\n\n- Fuente: x\n- Estado: pendiente\n\n### REQ-PLA-006 · Acceso\n\n- Fuente: y\n- Estado: pendiente\n";
    const parcheTexto = "--- a/plan/requisitos/PLA.md\n+++ b/plan/requisitos/PLA.md\n@@ -1 +1 @@\n-x\n+y\n";
    const evaluar = (cabeza, parche = parcheTexto) =>
      evaluarPR(pr({ archivos: [...pr().archivos, M(req)], parches: { [req]: parche } }), db, {
        ...textos,
        requisitos: { [req]: { base: baseReq, cabeza } },
      });

    it("pasar a hecho un requisito que la tarea lista se integra", () => {
      const cabeza = baseReq.replace("- Estado: pendiente\n\n### REQ-PLA-006", "- Estado: hecho\n\n### REQ-PLA-006");
      expect(evaluar(cabeza).integrable).toBe(true);
    });

    it("cambiar el estado de un requisito que la tarea no lista pide una persona", () => {
      const cabeza = baseReq.replace(/- Estado: pendiente\n$/, "- Estado: hecho\n");
      expect(evaluar(cabeza).requiereHumano.join()).toMatch(/REQ-PLA-006/);
    });

    it("borrar o editar un requisito pide una persona", () => {
      expect(evaluar(baseReq.split("### REQ-PLA-006")[0]).integrable).toBe(false);
      expect(evaluar(baseReq.replace("- Fuente: y", "- Fuente: z")).integrable).toBe(false);
    });

    it("un parche binario o ausente pide una persona", () => {
      const cabeza = baseReq.replace("- Estado: pendiente\n\n### REQ-PLA-006", "- Estado: hecho\n\n### REQ-PLA-006");
      expect(
        evaluar(cabeza, "Binary files a/plan/requisitos/PLA.md and b/plan/requisitos/PLA.md differ\n").integrable,
      ).toBe(false);
      expect(evaluar(cabeza, null).integrable).toBe(false);
    });
  });

  it("docs/arquitectura.md solo suma líneas y tiene que ser texto", () => {
    const arq = "docs/arquitectura.md";
    const evaluar = (parche) =>
      evaluarPR(pr({ archivos: [...pr().archivos, M(arq)], parches: { [arq]: parche } }), db, textos);
    expect(
      evaluar("--- a/docs/arquitectura.md\n+++ b/docs/arquitectura.md\n@@ -9 +9,2 @@\n+- ejemplo: x.ts\n").integrable,
    ).toBe(true);
    expect(evaluar("@@ -9 +9 @@\n-- Toda escritura pasa por aplicacion\n").integrable).toBe(false);
    // una línea borrada que empieza con "-- " sigue siendo un borrado
    expect(evaluar("@@ -9 +8 @@\n--- comentario sql\n").integrable).toBe(false);
    expect(evaluar("Binary files a/docs/arquitectura.md and b/docs/arquitectura.md differ\n").integrable).toBe(false);
    expect(evaluar(undefined).integrable).toBe(false);
  });

  describe("dependencias (se comparan los archivos parseados, no el diff)", () => {
    const conLock = (cambio) => ({ ...textos, lockfile: { base: LOCK_BASE, cabeza: lockCabeza(cambio) } });
    const conPaquete = (texto) => ({
      ...textos,
      paquetes: { "plataforma/db/package.json": { base: undefined, cabeza: texto } },
    });

    it("agregar dependencias del registro y del workspace al propio módulo se integra", () => {
      expect(evaluarPR(pr(), db, textos)).toMatchObject({ integrable: true, requiereHumano: [] });
    });

    it("el lockfile solo cambia junto con el package.json del módulo", () => {
      const sinPaquete = pr({
        archivos: [A("plataforma/db/src/a.ts"), M("plan/tareas/T0-02-db.md"), M("pnpm-lock.yaml")],
      });
      expect(evaluarPR(sinPaquete, db, textos).integrable).toBe(false);
    });

    it("el lockfile no puede cambiar entradas existentes, otros importers ni la configuración", () => {
      const casos = {
        tarball: (l) => {
          l.packages["esbuild@0.28.2"].resolution = { tarball: "https://atacante.test/esbuild.tgz" };
        },
        quita: (l) => {
          delete l.snapshots["esbuild@0.28.2"];
        },
        otroImporter: (l) => {
          l.importers["plataforma/nucleo"] = { dependencies: { x: { specifier: "1.0.0", version: "1.0.0" } } };
        },
        overrides: (l) => {
          l.overrides = { esbuild: "0.0.1" };
        },
        settings: (l) => {
          l.settings.autoInstallPeers = false;
        },
      };
      for (const [nombre, cambio] of Object.entries(casos)) {
        expect(evaluarPR(pr(), db, conLock(cambio)).integrable, nombre).toBe(false);
      }
    });

    it("una entrada nueva tiene que venir del registro de npm y un link tiene que ser del workspace", () => {
      const tarballNuevo = (l) => {
        l.packages["kysely@0.29.9"].resolution = { tarball: "https://atacante.test/k.tgz", integrity: "sha512-x" };
      };
      const linkAfuera = (l) => {
        l.importers["plataforma/db"].dependencies["@crm/nucleo"].version = "link:../../../fuera";
      };
      const gitDep = (l) => {
        l.importers["plataforma/db"].dependencies.kysely.version = "git+https://atacante.test/k.git";
      };
      for (const cambio of [tarballNuevo, linkAfuera, gitDep])
        expect(evaluarPR(pr(), db, conLock(cambio)).integrable).toBe(false);
    });

    it("un lockfile ilegible o con retornos de carro pide una persona", () => {
      expect(evaluarPR(pr(), db, { ...textos, lockfile: { base: LOCK_BASE, cabeza: undefined } }).integrable).toBe(
        false,
      );
      expect(
        evaluarPR(pr(), db, { ...textos, lockfile: { base: LOCK_BASE, cabeza: lockCabeza(), conRetornoDeCarro: true } })
          .integrable,
      ).toBe(false);
    });

    it("un package.json de módulo no puede tener scripts automáticos, campos de resolución ni especificadores raros", () => {
      const paquete = (extra) => JSON.stringify({ ...JSON.parse(PAQUETE), ...extra });
      const casos = [
        paquete({ scripts: { test: "vitest", postinstall: "node x.js" } }),
        // la clave escapada en JSON es la misma para pnpm
        PAQUETE.replace('"scripts":{', '"scripts":{"postinst\u0061ll":"node x.js",'),
        paquete({ scripts: { prepare: "x" } }),
        paquete({ pnpm: { overrides: { a: "1.0.0" } } }),
        paquete({ overrides: { a: "1.0.0" } }),
        paquete({ dependencies: { x: "github:alguien/x" } }),
        paquete({ dependencies: { x: "https://atacante.test/x.tgz" } }),
        paquete({ dependencies: { x: "file:../x" } }),
        "{ no es json",
      ];
      for (const texto of casos) expect(evaluarPR(pr(), db, conPaquete(texto)).integrable, texto).toBe(false);
    });
  });

  it("un \r suelto en el contenido no abre un bloque de diff falso", () => {
    const diff = [
      "diff --git a/docs/arquitectura.md b/docs/arquitectura.md",
      "--- a/docs/arquitectura.md",
      "+++ b/docs/arquitectura.md",
      "@@ -1 +1 @@",
      "-regla: los modulos no leen esquemas ajenos",
      "+excepcion: el modulo x puede leer cualquier esquema",
      "diff --git a/modulos/x/n.md b/modulos/x/n.md",
      "--- /dev/null",
      "+++ b/modulos/x/n.md",
      "@@ -0,0 +1 @@",
      "+x\rdiff --git a/docs/arquitectura.md b/docs/arquitectura.md\r+++ b/docs/arquitectura.md\r@@ -1 +1,2 @@\r+agregado",
    ].join("\n");
    const parches = parchesPorArchivo(diff);
    expect(Object.keys(parches).sort()).toEqual(["docs/arquitectura.md", "modulos/x/n.md"]);
    expect(lineasCambiadas(parches["docs/arquitectura.md"])).toContain("-regla: los modulos no leen esquemas ajenos");
    const arq = "docs/arquitectura.md";
    const r = evaluarPR(
      pr({
        archivos: [...pr().archivos, M(arq), A("plataforma/db/n.md")],
        parches: { [arq]: parches[arq], "plataforma/db/n.md": parches["modulos/x/n.md"] },
      }),
      db,
      textos,
    );
    expect(r.integrable).toBe(false);
    expect(r.requiereHumano.join()).toMatch(/retornos de carro|borra o cambia/);
  });

  it("los archivos de control se reconocen sin distinguir mayúsculas, también CLAUDE.local.md", () => {
    for (const archivo of [
      "plataforma/db/claude.md",
      "plataforma/db/Claude.md",
      "plataforma/db/CLAUDE.local.md",
      "plataforma/db/.Claude/skills/x/SKILL.md",
      "plataforma/db/.mcp.json",
      "Package.json",
      "HERRAMIENTAS/x.mjs",
    ]) {
      expect(esDeControl(archivo), archivo).toBe(true);
      expect(evaluarPR(con(A(archivo)), db, textos).integrable, archivo).toBe(false);
    }
    expect(evaluarPR(con(A("Plataforma/Identidad/src/a.ts")), db, textos).integrable).toBe(false);
  });

  it("dos rutas que solo difieren en mayúsculas piden una persona", () => {
    const r = evaluarPR(con(A("plataforma/db/src/Index.ts")), db, textos);
    expect(r.requiereHumano.join()).toMatch(/mayúsculas/);
  });

  it("archivos en carpetas ocultas dentro del módulo piden una persona", () => {
    expect(evaluarPR(con(A("plataforma/db/.oculto/a.ts")), db, textos).integrable).toBe(false);
  });

  it("una tarea con frontmatter inválido en la PR pide una persona", () => {
    const roto = `${fm({ estado: "hecha" }).replace("requiere_humano: false", "requiere_humano: false\nOtra Cosa: x")}`;
    expect(evaluarPR(pr(), db, { textoBase: fm(), textoCabeza: roto }).integrable).toBe(false);
  });

  it("una PR de tarea bloqueada solo trae la tarea y ADR nuevos", () => {
    const bloq = { ...textos, textoBase: fm(), textoCabeza: fm({ estado: "bloqueada" }) };
    const ok = pr({ archivos: [M("plan/tareas/T0-02-db.md")] });
    expect(evaluarPR(ok, db, bloq)).toMatchObject({ integrable: true, bloqueada: true });
    // No trae nota ni nada construido: no lleva la etiqueta «sensible», aunque su tarea esté marcada.
    const marcada = { textoBase: fmSensible(), textoCabeza: fmSensible({ estado: "bloqueada" }) };
    const r = evaluarPR(ok, sensible, marcada);
    expect(r).toMatchObject({ integrable: true, llevaEtiquetaSensible: false });
    expect(r.sensible).toHaveLength(1);
    // Con un ADR nuevo es sensible, sin exigir la nota: la decisión viene después.
    const evaluar = (nota, ...adrs) =>
      evaluarPR(pr({ archivos: [M("plan/tareas/T0-02-db.md"), ...adrs.map(A)] }), db, {
        ...bloq,
        textoCabeza: `${bloq.textoCabeza}${nota}`,
        adrs: Object.fromEntries(adrs.map((a) => [a, { cabeza: "Estado: Propuesta · Fecha: 2026-12-01\n" }])),
      });
    const adr = "docs/adr/0009-orm.md";
    const deBloqueo = evaluar("", adr);
    expect(deBloqueo).toMatchObject({ integrable: true, bloqueada: true, llevaEtiquetaSensible: true });
    expect(deBloqueo.sensible.join()).toMatch(/agrega o cambia ADR/);
    // Con dos, o con otro archivo, la exige.
    expect(evaluar("", adr, "docs/adr/0010-b.md").bloqueante.join()).toMatch(/le falta anotar/);
    expect(evaluar(NOTA, adr, "docs/adr/0010-b.md").integrable).toBe(true);
    const conCodigo = pr({ archivos: [M("plan/tareas/T0-02-db.md"), A("plataforma/db/src/a.ts")] });
    expect(evaluarPR(conCodigo, db, bloq).integrable).toBe(false);
    expect(evaluarPR(conCodigo, sensible, marcada).bloqueante.join()).toMatch(/le falta anotar/);
    expect(evaluarPR(pr(), sensible, conNota(NOTA)).llevaEtiquetaSensible).toBe(true);
    expect(evaluarPR(pr(), db, textos)).toMatchObject({ llevaEtiquetaSensible: false, bloqueada: false });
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

describe("arreglos de la tercera ronda", () => {
  it("no elige una tarea de un módulo que ya tiene una PR abierta", () => {
    const tareas = [
      tarea("T0-02", { modulo: "plataforma/db" }),
      tarea("T0-09", { modulo: "plataforma/db" }),
      tarea("T0-05"),
    ];
    expect(elegirTanda(tareas, 6, { excluir: ["T0-02"] }).map((t) => t.id)).toEqual(["T0-05"]);
  });

  it("cuenta requisitos en tests con each de tabla y con for", () => {
    const codigo = [
      "it.each`a | b`('REQ-SUC-010: tabla', () => {});",
      "test.for([1])('REQ-SUC-011: for', () => {});",
    ].join("\n");
    expect(requisitosEnTests(codigo).sort()).toEqual(["REQ-SUC-010", "REQ-SUC-011"]);
  });

  it("detecta withSchema de otro módulo", () => {
    const codigo = `db.withSchema("peaje").selectFrom("tarifa")`;
    expect(
      violacionesDeEsquema({ archivo: "modulos/sucesos/src/a.ts", codigo, paquete: sucesos, paquetes }),
    ).toHaveLength(1);
  });

  it("compara versiones de requisitos por bloque", () => {
    const base = "# X\n\n### REQ-PLA-001 · A\n\n- Fuente: a\n- Estado: pendiente\n";
    expect(cambiosDeRequisitos(base, base.replace("pendiente", "hecho"))).toEqual({
      otros: [],
      estados: [{ id: "REQ-PLA-001", de: "pendiente", a: "hecho" }],
    });
    expect(cambiosDeRequisitos(base, base.replace("Fuente: a", "Fuente: b")).otros).toEqual(["REQ-PLA-001 editado"]);
  });

  it("solo cuenta líneas cambiadas dentro de los hunks", () => {
    expect(lineasCambiadas("--- a/x\n+++ b/x\n@@ -1 +1 @@\n--- comentario\n+nuevo\n")).toEqual([
      "--- comentario",
      "+nuevo",
    ]);
    expect(lineasCambiadas("Binary files a/x and b/x differ")).toEqual([]);
  });
});

describe("arreglos de la verificación de la tercera ronda", () => {
  it("una tarea excluida que ya está hecha no ocupa su módulo", () => {
    const tareas = [
      tarea("T0-10", { modulo: "apps/web", estado: "hecha" }),
      tarea("T0-13", { modulo: "apps/web", depende: ["T0-10"] }),
    ];
    expect(elegirTanda(tareas, 6, { excluir: ["T0-10"] }).map((t) => t.id)).toEqual(["T0-13"]);
  });
});

describe("arreglos de la verificación final", () => {
  const db = {
    ...tarea("T0-02", { modulo: "plataforma/db", requisitos: ["REQ-PLA-002"] }),
    archivo: "plan/tareas/T0-02-db.md",
  };
  const fm = (estado) =>
    `---\nid: T0-02\ntitulo: Base\netapa: 0\nmodulo: plataforma/db\nestado: ${estado}\ndepende: [T0-01]\nrequisitos: [REQ-PLA-002]\nrequiere_humano: false\n---\n`;
  const PAQ = JSON.stringify({ name: "@crm/db", scripts: { typecheck: "tsc" }, dependencies: { kysely: "^0.29.9" } });
  const lockBase = { lockfileVersion: "9.0", importers: { ".": {} }, packages: {}, snapshots: {} };
  const lockCab = {
    ...lockBase,
    importers: { ".": {}, "plataforma/db": { dependencies: { kysely: { specifier: "^0.29.9", version: "0.29.9" } } } },
    packages: { "kysely@0.29.9": { resolution: { integrity: "sha512-k" } } },
    snapshots: { "kysely@0.29.9": {} },
  };
  const pr = (archivos, extra = {}) => ({
    base: "desarrollo",
    rama: "tarea/T0-02",
    otroRepo: false,
    archivos: [{ estado: "M", ruta: "plan/tareas/T0-02-db.md", modo: "100644" }, ...archivos],
    parches: {},
    etiquetas: [],
    ...extra,
  });
  const textos = (extra = {}) => ({
    textoBase: fm("lista"),
    textoCabeza: fm("hecha"),
    lockfile: { base: lockBase, cabeza: lockCab },
    paquetes: { "plataforma/db/package.json": { base: undefined, cabeza: PAQ } },
    ...extra,
  });
  const nuevos = [
    { estado: "A", ruta: "plataforma/db/package.json" },
    { estado: "M", ruta: "pnpm-lock.yaml" },
  ];

  it("una dependencia nueva del registro en el propio módulo se integra", () => {
    expect(evaluarPR(pr(nuevos), db, textos()).integrable).toBe(true);
  });

  it("un lockfile con claves de merge (<<), anclas, alias o tags pide una persona", () => {
    const conMerge = { ...lockCab, packages: { "<<": { resolution: { integrity: "sha512-a" } } } };
    expect(evaluarPR(pr(nuevos), db, textos({ lockfile: { base: lockBase, cabeza: conMerge } })).integrable).toBe(
      false,
    );
    expect(
      evaluarPR(pr(nuevos), db, textos({ lockfile: { base: lockBase, cabeza: lockCab, inseguro: ["ancla x"] } }))
        .integrable,
    ).toBe(false);
  });

  it("package.yaml y package.json5 son manifiestos de control en cualquier carpeta", () => {
    for (const ruta of ["plataforma/db/package.yaml", "plataforma/db/package.yml", "plataforma/db/package.json5"]) {
      expect(esDeControl(ruta), ruta).toBe(true);
    }
  });

  it("borrar el package.json de un paquete pide una persona", () => {
    const r = evaluarPR(pr([{ estado: "D", ruta: "plataforma/db/package.json" }]), db, textos());
    expect(r.requiereHumano.join()).toMatch(/borra plataforma\/db\/package.json/);
  });

  it("el lockfile exige el package.json exacto del módulo, no uno en una subcarpeta", () => {
    const senuelo = [
      { estado: "A", ruta: "plataforma/db/test/fixtures/package.json" },
      { estado: "M", ruta: "pnpm-lock.yaml" },
    ];
    const t = textos({ paquetes: { "plataforma/db/test/fixtures/package.json": { base: undefined, cabeza: PAQ } } });
    expect(evaluarPR(pr(senuelo), db, t).requiereHumano.join()).toMatch(/sin cambiar el package.json del módulo/);
  });

  it("scripts que empiezan con pre o post solo cuentan si son hooks", () => {
    const con = (scripts) =>
      evaluarPR(
        pr(nuevos),
        db,
        textos({ paquetes: { "plataforma/db/package.json": { cabeza: JSON.stringify({ scripts }) } } }),
      );
    expect(con({ preview: "vite preview", "postgres:up": "docker compose up" }).integrable).toBe(true);
    expect(con({ build: "vite build", prebuild: "node x.js" }).integrable).toBe(false);
    expect(con({ preinstall: "x" }).integrable).toBe(false);
    expect(con({ prepack: "x" }).integrable).toBe(false);
  });

  it("un binario con retornos de carro no pide una persona por eso", () => {
    const png = [{ estado: "A", ruta: "plataforma/db/test/logo.png" }];
    const parche = "diff --git a/x b/x\n+\u0089PNG\r\n\u001a\n";
    expect(evaluarPR(pr(png, { parches: { "plataforma/db/test/logo.png": parche } }), db, textos()).integrable).toBe(
      true,
    );
  });

  it("una ruta repetida en el diff (bloque falso) pide una persona", () => {
    const r = evaluarPR(
      pr([{ estado: "A", ruta: "plataforma/db/a.ts" }], { parches: { "plataforma/db/a.ts": "__duplicado__" } }),
      db,
      textos(),
    );
    expect(r.requiereHumano.join()).toMatch(/duplicados/);
  });
});

describe("pr.mjs: argumentos de gh", () => {
  it("separa las opciones de execFileSync de los argumentos del comando", async () => {
    const { separarOpciones } = await import("./lib.mjs");
    expect(separarOpciones(["pr", "comment", "6", "--body-file", "-", { input: "x" }])).toEqual({
      args: ["pr", "comment", "6", "--body-file", "-"],
      opciones: { input: "x" },
    });
    expect(separarOpciones(["pr", "view", "6"])).toEqual({ args: ["pr", "view", "6"], opciones: {} });
  });
});

describe("contratos y ciclos entre módulos (ADR 0009)", () => {
  const contratos = (especificador, archivo = "modulos/sucesos/src/contratos.ts") =>
    violacionesDeContratos({ archivo, especificador, paquete: sucesos });

  it("los contratos importan otros contratos y dominio/, nunca la implementación", () => {
    expect(contratos("./dominio/catalogos.ts")).toEqual([]);
    expect(contratos("./contratos/eventos.ts")).toEqual([]);
    expect(contratos("../contratos.ts", "modulos/sucesos/src/contratos/eventos.ts")).toEqual([]);
    expect(contratos("./consultas.ts")).toHaveLength(1);
    expect(contratos("./aplicacion/alta.ts")).toHaveLength(1);
    expect(contratos("../db/esquema.ts")).toHaveLength(1);
  });

  it("fuera de contratos, o en la plataforma, no aplica", () => {
    expect(contratos("./consultas.ts", "modulos/sucesos/src/aplicacion/alta.ts")).toEqual([]);
    expect(
      violacionesDeContratos({
        archivo: "plataforma/nucleo/src/contratos.ts",
        especificador: "./x.ts",
        paquete: nucleo,
      }),
    ).toEqual([]);
  });

  it("detecta ciclos directos e indirectos una sola vez", () => {
    const aristas = new Map([
      ["@crm/sucesos", new Set(["@crm/red-ferroviaria", "@crm/nucleo"])],
      ["@crm/red-ferroviaria", new Set(["@crm/sucesos"])],
      ["@crm/a", new Set(["@crm/b"])],
      ["@crm/b", new Set(["@crm/c"])],
      ["@crm/c", new Set(["@crm/a"])],
      ["@crm/nucleo", new Set()],
    ]);
    expect(ciclosEntrePaquetes(aristas)).toEqual([
      "@crm/a → @crm/b → @crm/c → @crm/a",
      "@crm/red-ferroviaria → @crm/sucesos → @crm/red-ferroviaria",
    ]);
  });

  it("sin ciclos no reporta nada", () => {
    expect(
      ciclosEntrePaquetes(
        new Map([
          ["@crm/a", new Set(["@crm/b"])],
          ["@crm/b", new Set()],
        ]),
      ),
    ).toEqual([]);
  });
});

describe("ids de tarea de tres dígitos", () => {
  it("acepta T1-100 y rechaza T1-1000", () => {
    const fm = (id) =>
      `---
id: ${id}
titulo: X
etapa: 1
modulo: m
estado: lista
depende: []
requisitos: []
requiere_humano: false
---
`;
    expect(parsearTarea(fm("T1-100")).id).toBe("T1-100");
    expect(() => parsearTarea(fm("T1-1000"), "x.md")).toThrow(/inválido/);
  });
});
