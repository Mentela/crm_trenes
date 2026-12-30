// Lo que sale de los criterios de asignación en la exportación completa sin los datos reservados (REQ-ACC-019; contrato
// 7.2.10.2; Ley 25.326; técnico 9.2.6), cargados por HTTP con `crm_app` contra PostgreSQL real (ADR 0006). La auditoría
// sale siempre entera: un peso de un borrador copiado ahí saldría aunque la versión nunca se publique. Por eso lleva un
// compromiso con sal, que acá se vuelve a calcular sin el código del módulo, como lo haría un tercero.
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { exportarEsquemaCompleto, sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

const RUTA = "/acceso/criterios-de-asignacion";
const { concesionarioA, concesionarioB, operadorNorte } = USUARIOS;

/** Todos distintos, y los del borrador más grandes que cualquier número de versión o de secuencia de este recorrido. */
const PESOS_DEL_BORRADOR = [38, 17, 16, 15, 14];
const PESOS_DE_LA_PUBLICADA = [36, 19, 18, 21, 6];
const FACTORES = ["seguridadOperacional", "eficiencia", "continuidad", "minimoConflicto", "usoEfectivoHistorico"];

const version = (de: string, pesos: number[]) => ({
  factores: Object.fromEntries(FACTORES.map((f, i) => [f, { peso: pesos[i], medicion: `Medición ${de} de ${f}` }])),
  cambios: `Resumen ${de}: ${pesos[0]} para la seguridad`,
});

let entorno: Entorno;
let destino: string;
let borrador: string;
let publicada: string;

async function pedir(usuario: Usuario, method: "GET" | "POST", url: string, estado: number, payload?: object) {
  const respuesta = await entorno.app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(payload ? { payload } : {}),
  });
  expect(respuesta.statusCode, respuesta.body).toBe(estado);
  return respuesta.json();
}

/** Todos los archivos de la exportación, por su ruta, con la credencial dueña como la del trabajo de exportación. */
async function exportar(nombre: string, incluirReservados: boolean) {
  const archivos = new Map<string, string>();
  for (const esquema of ["acceso", "auditoria", "eventos"]) {
    const carpeta = path.join(destino, nombre, esquema);
    await exportarEsquemaCompleto(entorno.dbDuena as never, {
      esquema,
      destino: carpeta,
      formato: "json",
      incluirReservados,
      ...(esquema === "eventos" ? { credenciales: ["suscripciones.secreto"] } : {}),
    });
    for (const archivo of await readdir(carpeta, { recursive: true, withFileTypes: true })) {
      if (!archivo.isFile()) continue;
      archivos.set(`${esquema}/${archivo.name}`, await readFile(path.join(archivo.parentPath, archivo.name), "utf8"));
    }
  }
  return archivos;
}

/** Cada peso escrito en un archivo, también dentro de un JSON guardado como texto. */
const pesosEn = (archivos: Map<string, string>) =>
  [...archivos].flatMap(([archivo, texto]) =>
    [...texto.matchAll(/peso\W+(\d+)/g)].map((hallado) => ({ archivo, peso: Number(hallado[1]) })),
  );

/** Los números sueltos de un archivo, en cualquier campo: un peso con otro nombre tampoco sale. */
function numerosDe(valor: unknown): number[] {
  if (typeof valor === "number") return [valor];
  if (typeof valor === "string" && /^\s*[[{]/.test(valor)) {
    try {
      return numerosDe(JSON.parse(valor));
    } catch {
      return [];
    }
  }
  if (valor === null || typeof valor !== "object") return [];
  return Object.values(valor).flatMap(numerosDe);
}

/** Los archivos que llevan un texto. */
const con = (archivos: Map<string, string>, buscado: string) =>
  [...archivos].filter(([, texto]) => texto.includes(buscado)).map(([archivo]) => archivo);

type Sales = { sal_del_contenido: string; sal_de_las_mediciones: string };
async function salesDe(id: string): Promise<Sales> {
  const { rows } = await sql<Sales>`
    select sal_del_contenido, sal_de_las_mediciones from acceso.criterios where id = ${id}`.execute(entorno.dbDuena);
  return rows[0] as Sales;
}

const sha256 = (texto: string) => createHash("sha256").update(texto, "utf8").digest("hex");

/** El formato fijo de SPEC.md, «Compromisos de los criterios»: la versión, la sal y cada `nombre=huella` en orden. */
const compromiso = (sal: string, valores: Record<string, string | number>) =>
  sha256(
    [
      "crm-compromiso-de-huellas-v1",
      sal,
      ...Object.keys(valores)
        .sort()
        .map((nombre) => `${nombre}=${sha256(String(valores[nombre]))}`),
      "",
    ].join("\n"),
  );

type Factores = Record<string, { peso: number; medicion: string }>;
const pesosDe = (factores: Factores) =>
  Object.fromEntries(Object.entries(factores).map(([f, { peso }]) => [`${f}.peso`, peso]));

const todasLasSales = async () =>
  (await Promise.all([borrador, publicada].map(salesDe))).flatMap((sales) => Object.values(sales));

beforeAll(async () => {
  entorno = await prepararEntorno();
  destino = await mkdtemp(path.join(tmpdir(), "crm-acceso-exportacion-de-criterios-"));
  publicada = (await pedir(concesionarioA, "POST", RUTA, 201, version("publicada", PESOS_DE_LA_PUBLICADA))).id;
  borrador = (await pedir(concesionarioA, "POST", RUTA, 201, version("borrador", PESOS_DEL_BORRADOR))).id;
  // Las lecturas del borrador y los intentos rechazados también dejan su registro.
  await pedir(concesionarioB, "GET", `${RUTA}/${borrador}`, 200);
  await pedir(concesionarioB, "GET", RUTA, 200);
  await pedir(operadorNorte, "GET", `${RUTA}/${borrador}`, 404);
  await pedir(operadorNorte, "POST", `${RUTA}/${borrador}/publicacion`, 403);
});

afterAll(async () => {
  if (destino) await rm(destino, { recursive: true, force: true });
  await entorno?.cerrar();
});

it("REQ-ACC-019: antes de publicar, la exportación sin los reservados no lleva ni un peso ni una medición de ninguna versión", async () => {
  const archivos = await exportar("antes", false);
  expect(archivos.get("auditoria/registro.json")).toContain(borrador);
  expect(archivos.get("acceso/criterios.json")).toContain(borrador);
  expect(archivos.get("eventos/outbox.json")).toContain(borrador);
  expect(pesosEn(archivos)).toEqual([]);
  for (const buscado of ["Medición", "Resumen", ...(await todasLasSales())]) expect(con(archivos, buscado)).toEqual([]);
});

it("REQ-ACC-019: con una publicada, del borrador no sale nada; de la publicada, los pesos solo por la auditoría y las mediciones por ningún lado", async () => {
  entorno.reloj.fijar("2026-06-11T10:00:00Z");
  await pedir(concesionarioB, "POST", `${RUTA}/${publicada}/publicacion`, 200);

  const archivos = await exportar("despues", false);
  // Un solo registro lleva pesos: el `despues` de la publicación.
  const hallados = pesosEn(archivos);
  expect(new Set(hallados.map((h) => h.archivo))).toEqual(new Set(["auditoria/registro.json"]));
  expect(hallados.map((h) => h.peso).sort()).toEqual([...PESOS_DE_LA_PUBLICADA].sort());
  for (const [archivo, texto] of archivos) {
    if (!archivo.endsWith(".json")) continue;
    const numeros = numerosDe(JSON.parse(texto));
    for (const peso of PESOS_DEL_BORRADOR) expect(numeros, `${archivo}: ${peso}`).not.toContain(peso);
  }
  const salesDelBorrador = Object.values(await salesDe(borrador));
  const deLaPublicada = await salesDe(publicada);
  for (const buscado of ["Medición", "Resumen borrador", ...salesDelBorrador, deLaPublicada.sal_de_las_mediciones]) {
    expect(con(archivos, buscado), buscado).toEqual([]);
  }
  // Ya son públicos: el resumen, y la sal con la que se comprueban los pesos.
  for (const buscado of ["Resumen publicada", deLaPublicada.sal_del_contenido]) {
    expect(con(archivos, buscado), buscado).toEqual(["auditoria/registro.json"]);
  }

  // Con los reservados sí están: la búsqueda encuentra lo que hay, y el peso del borrador sale solo de su tabla.
  const completa = await exportar("completa", true);
  const delBorrador = pesosEn(completa).filter((h) => PESOS_DEL_BORRADOR.includes(h.peso));
  expect(delBorrador.map((h) => h.peso).sort()).toEqual([...PESOS_DEL_BORRADOR].sort());
  expect(new Set(delBorrador.map((h) => h.archivo))).toEqual(new Set(["acceso/criterios.json"]));
  for (const buscado of ["Medición borrador", "Medición publicada", "Resumen borrador", ...salesDelBorrador]) {
    expect(con(completa, buscado), buscado).toEqual(["acceso/criterios.json"]);
  }
});

type Alta = { compromisos: { contenido: string; mediciones: string } };
type Publicada = Alta & { factores: Factores; cambios: string; salDelContenido: string };

async function auditadoDe(id: string) {
  const { rows } = await sql<{ accion: string; antes: Alta | null; despues: Alta }>`
    select accion, antes, despues from auditoria.registro
     where recurso = ${`acceso.criterios-de-asignacion/${id}`} and accion in ('crear', 'publicar')
     order by secuencia`.execute(entorno.dbDuena);
  return rows;
}

it("REQ-ACC-019: con lo que la auditoría lleva al publicar se comprueba el compromiso del alta, y con otro peso no", async () => {
  const [alta, publicacion, ...resto] = await auditadoDe(publicada);
  expect([alta?.accion, publicacion?.accion, resto.length]).toEqual(["crear", "publicar", 0]);
  const comprometido = (alta as { despues: Alta }).despues.compromisos;
  // El `antes` de la publicación es el borrador, igual que en el alta: sin contenido.
  expect(publicacion?.antes).toEqual(alta?.despues);

  const despues = publicacion?.despues as Publicada | undefined;
  if (!despues) throw new Error("falta el registro de la publicación");
  const { factores, cambios, salDelContenido, compromisos } = despues;
  expect(compromisos).toEqual(comprometido);
  expect(FACTORES.map((f) => factores[f])).toEqual(
    PESOS_DE_LA_PUBLICADA.map((peso) => ({ peso, medicion: "[reservado]" })),
  );
  const contenido = { ...pesosDe(factores), cambios };
  expect(compromiso(salDelContenido, contenido)).toBe(comprometido.contenido);
  expect(compromiso(salDelContenido, { ...contenido, "eficiencia.peso": 20 })).not.toBe(comprometido.contenido);
  expect(compromiso(salDelContenido, { ...contenido, cambios: "Otro" })).not.toBe(comprometido.contenido);
});

it("REQ-ACC-019: las mediciones se comprueban con la exportación con los reservados, y con otra medición no", async () => {
  const [alta] = await auditadoDe(borrador);
  const archivos = await exportar("para-comprobar", true);
  const filas = JSON.parse(archivos.get("acceso/criterios.json") ?? "[]") as (Sales & {
    id: string;
    factores: unknown;
  })[];
  const fila = filas.find(({ id }) => id === borrador);
  const factores = (typeof fila?.factores === "string" ? JSON.parse(fila.factores) : fila?.factores) as Factores;
  const mediciones = Object.fromEntries(FACTORES.map((f) => [`${f}.medicion`, factores[f]?.medicion ?? ""]));
  const sal = fila?.sal_de_las_mediciones ?? "";
  expect(compromiso(sal, mediciones)).toBe(alta?.despues.compromisos.mediciones);
  expect(compromiso(sal, { ...mediciones, "eficiencia.medicion": "Otra" })).not.toBe(
    alta?.despues.compromisos.mediciones,
  );
});
