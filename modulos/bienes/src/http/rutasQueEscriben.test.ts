// La lista de las rutas que escriben no se desactualiza (T1-304): las rutas de método POST, PUT, PATCH o DELETE que
// registra el plugin, leídas del plugin armado con el gancho `onRoute` de Fastify, son exactamente las que cubre
// `credencialDeLaAplicacion.test.ts` (leídas de los títulos de sus tests, «REQ-PLA-004, …: <MÉTODO> <ruta> …») más las
// excluidas acá con su motivo. Una ruta que escribe y no está en ninguna de las dos rompe el test con su método y su
// ruta; una cubierta o excluida que ya no existe, también.
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Kysely } from "@crm/db";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import type { TablasDeBienes } from "../db/esquema.ts";
import { consultasDeRedEnMemoria } from "../entorno.test-utils.ts";
import { crearPluginDeBienes, type DependenciasDelModuloDeBienes } from "./index.ts";

const METODOS_QUE_ESCRIBEN = ["POST", "PUT", "PATCH", "DELETE"];

/**
 * Rutas que escriben y no están en `credencialDeLaAplicacion.test.ts`, con su motivo (Notas de T1-234). Igual corren
 * como crm_app en sus tests de siempre, que usan `prepararEntorno`.
 */
const EXCLUIDAS: Record<string, string> = {
  "POST /bienes/ocupaciones/:id/ocupante/lecturas": "lectura auditada de la identidad del ocupante: no publica",
  "POST /bienes/informes-conjuntos/:id/documento": "lectura auditada del documento del informe: no publica",
  "POST /bienes/inventarios-iniciales/:id/verificacion": "verificación del inventario: lectura auditada, no publica",
  "POST /bienes/reclamos/:id/verificacion": "verificación de la constatación: lectura auditada, no publica",
  "PATCH /bienes/reclamos/:id/constatacion": "el acta de constatación no se cambia: siempre 422",
  "DELETE /bienes/reclamos/:id/constatacion": "el acta de constatación no se borra: siempre 422",
};

/** Las rutas que escriben registradas por el plugin, como `MÉTODO /ruta`. El montaje no toca la base. */
async function rutasQueEscriben() {
  const dependencias: DependenciasDelModuloDeBienes = {
    db: {} as Kysely<TablasDeBienes>,
    consultasDeRed: consultasDeRedEnMemoria().implementacion,
  };
  const app = Fastify();
  const rutas = new Set<string>();
  app.addHook("onRoute", (ruta) => {
    const metodos = Array.isArray(ruta.method) ? ruta.method : [ruta.method];
    for (const metodo of metodos) if (METODOS_QUE_ESCRIBEN.includes(metodo)) rutas.add(`${metodo} ${ruta.url}`);
  });
  await app.register(crearPluginDeBienes(dependencias));
  await app.ready();
  await app.close();
  return rutas;
}

/** Las rutas que cubre `credencialDeLaAplicacion.test.ts`, leídas de los títulos de sus tests. */
async function rutasCubiertas() {
  const fuente = await readFile(path.resolve(import.meta.dirname, "credencialDeLaAplicacion.test.ts"), "utf8");
  const cubiertas = new Set<string>();
  for (const [, metodo, ruta] of fuente.matchAll(/\bit\(\s*"REQ-PLA-004[^":]*: (POST|PUT|PATCH|DELETE) (\/\S+)/g)) {
    cubiertas.add(`${metodo} ${ruta}`);
  }
  return cubiertas;
}

describe("las rutas que escriben y su prueba con la credencial de la aplicación", () => {
  it("REQ-PLA-004: toda ruta que escribe del plugin está cubierta por credencialDeLaAplicacion.test.ts o excluida con su motivo", async () => {
    const registradas = await rutasQueEscriben();
    const cubiertas = await rutasCubiertas();
    // La lectura de los títulos encuentra las 18 rutas de T1-234: si el formato cambiara, no pasaría en silencio.
    expect(cubiertas.size).toBeGreaterThanOrEqual(18);

    const sinCubrir = [...registradas].filter((r) => !cubiertas.has(r) && !(r in EXCLUIDAS));
    expect(
      sinCubrir,
      `rutas que escriben sin test como crm_app ni motivo de exclusión: ${sinCubrir.join(", ")}`,
    ).toEqual([]);
    // Y ninguna cubierta o excluida dejó de existir: la lista no se queda con rutas viejas.
    const inexistentes = [...cubiertas, ...Object.keys(EXCLUIDAS)].filter((r) => !registradas.has(r));
    expect(inexistentes, `rutas cubiertas o excluidas que el plugin no registra: ${inexistentes.join(", ")}`).toEqual(
      [],
    );
    // Una ruta no puede estar cubierta y excluida a la vez.
    expect(Object.keys(EXCLUIDAS).filter((r) => cubiertas.has(r))).toEqual([]);
  });
});
