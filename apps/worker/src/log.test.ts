// La red del log del worker (T1-582; REQ-PLA-003; Ley 25.326, arts. 4 y 9): lo que escriben los módulos y las librerías
// con ese log tampoco lleva un error entero. El error es de PostgreSQL y cita un nombre inventado.
import { crearDb, crearPool, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import type { Logger } from "pino";
import { afterAll, beforeAll, expect, it } from "vitest";
import { crearLog } from "./log.ts";

const NOMBRE = "Juana Inventada";
let base: BaseDePrueba;
let error: Error;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.pool.query("create table public.personas (nombre text constraint personas_nombre_unico unique)");
  await base.pool.query("grant select, insert on public.personas to crm_app");
  const pool = crearPool({ url: base.urlApp, max: 1 });
  const insertar = sql`insert into public.personas values (${NOMBRE})`;
  await insertar.execute(crearDb<object>(pool));
  error = await insertar.execute(crearDb<object>(pool)).then(
    () => expect.unreachable("la restricción no frenó el nombre repetido"),
    (falla: Error) => falla,
  );
  await pool.end();
});
afterAll(() => base?.cerrar());

const QUEDA = {
  clase: "DatabaseError",
  codigo: "23505",
  restriccion: "personas_nombre_unico",
  tabla: "personas",
};

it.each<[string, string, (log: Logger) => void]>([
  ["en err", "falla", (log) => log.error({ err: error, foto: "f1" }, "no se pudo")],
  ["solo", "falla", (log) => log.error(error)],
  ["en otra clave", "motivo", (log) => log.warn({ motivo: error }, error.message)],
  ["en un log hijo", "falla", (log) => log.child({ modulo: "bienes" }).error({ err: error }, "no se pudo")],
  // Los datos fijos de un hijo no pasan por la red: los resume el serializador de `err`.
  ["en los datos de un log hijo", "err", (log) => log.child({ err: error }).error("no se pudo")],
])(
  "REQ-PLA-003: un error de la base que alguien pasa entero, %s, deja su resumen y no el nombre",
  (_, clave, escribir) => {
    expect(JSON.stringify([error.message, error])).toContain(NOMBRE);
    const lineas: string[] = [];
    escribir(crearLog("info", { write: (linea) => void lineas.push(linea) }));
    expect(lineas).toHaveLength(1);
    expect(lineas[0]).not.toContain(NOMBRE);
    expect(JSON.parse(lineas[0] ?? "{}")).toMatchObject({ proceso: "worker", [clave]: QUEDA });
  },
);
