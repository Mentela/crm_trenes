// Montaje del módulo: la fábrica del plugin y las listas del worker, que las apps registran una sola vez (T2-83 y T2-84); y
// los textos libres, que piden no nombrar personas (Ley 25.326, art. 4).
import type { Kysely } from "@crm/db";
import swagger from "@fastify/swagger";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import type { TablasDeBoletines } from "../db/esquema.ts";
import { crearSuscriptoresDeBoletines, suscriptores, tareas } from "../worker.ts";
import { validarSinConvertirTipos } from "./esquemas.ts";
import { crearPluginDeBoletines, type DependenciasDeBoletines } from "./index.ts";

// El montaje no toca la base: solo registra las rutas.
const deps: DependenciasDeBoletines = {
  db: {} as Kysely<TablasDeBoletines>,
  concesion: { empresa: "concesionaria" },
};

type Esquema = { type?: unknown; description?: string; enum?: unknown; pattern?: string; properties?: Esquemas };
type Esquemas = Record<string, Esquema>;

describe("montaje del módulo", () => {
  it("REQ-BOL-001: la fábrica devuelve un plugin con las rutas de los boletines y las designaciones, cada una con su permiso", async () => {
    const app = Fastify();
    const rutas: string[] = [];
    app.addHook("onRoute", ({ method, url, config }) => {
      const permiso = config?.permiso as { accion: string; recurso: string } | undefined;
      if (method !== "HEAD") rutas.push(`${method} ${url} ${permiso?.accion} ${permiso?.recurso}`);
    });
    await app.register(swagger, { openapi: { openapi: "3.1.0", info: { title: "pruebas", version: "0" } } });
    await app.register(crearPluginDeBoletines(deps));
    await app.ready();
    expect(rutas).toEqual([
      "GET /boletines/novedades leer boletines.novedad",
      // No hay ruta que edite, anule ni borre un boletín emitido.
      "POST /boletines/novedades escribir boletines.novedad",
      "GET /boletines/novedades/:id leer boletines.novedad",
      "GET /boletines/designaciones leer boletines.designacion",
      "POST /boletines/designaciones escribir boletines.designacion",
      "GET /boletines/designaciones/:id leer boletines.designacion",
      "PATCH /boletines/designaciones/:id escribir boletines.designacion",
      "POST /boletines/designaciones/:id/revocacion escribir boletines.designacion",
    ]);

    // Un campo de texto libre nuevo sin clasificar hace fallar este test.
    const { paths } = app.swagger() as unknown as {
      paths: Record<string, Record<string, { requestBody?: { content: Record<string, { schema: Esquema }> } }>>;
    };
    const libres = Object.entries(paths).flatMap(([ruta, metodos]) =>
      Object.values(metodos).flatMap(({ requestBody }) =>
        Object.values(requestBody?.content ?? {}).flatMap(({ schema }) =>
          Object.entries(schema.properties ?? {})
            .filter(([, e]) => [e.type].flat().includes("string") && !e.enum && !e.pattern)
            .map(([campo, e]) => [
              `${ruta} ${campo}`,
              /no escribas nombres ni datos de personas/i.test(e.description ?? ""),
            ]),
        ),
      ),
    );
    expect(libres).toEqual([["/boletines/novedades texto", true]]);
    await app.close();
  });

  it("REQ-BOL-001: ningún cuerpo convierte tipos; una ruta nueva que se olvide hace fallar este test", async () => {
    const app = Fastify();
    const conCuerpo: [string, boolean][] = [];
    app.addHook("onRoute", ({ url, schema, validatorCompiler }) => {
      if (schema?.body) conCuerpo.push([url, validatorCompiler === validarSinConvertirTipos]);
    });
    await app.register(crearPluginDeBoletines(deps));
    await app.ready();
    expect(conCuerpo).toHaveLength(4);
    expect(conCuerpo.filter(([, sinConvertir]) => !sinConvertir)).toEqual([]);
    await app.close();
  });

  it("REQ-BOL-001: el worker recibe el suscriptor del alta de sucesos y ninguna tarea todavía", () => {
    expect(suscriptores.map(({ nombre, tipos }) => ({ nombre, tipos }))).toEqual([
      { nombre: "boletines.incidentes-desde-sucesos", tipos: ["sucesos.suceso-registrado"] },
    ]);
    expect(crearSuscriptoresDeBoletines()).toHaveLength(1);
    expect(tareas).toEqual([]);
  });
});
