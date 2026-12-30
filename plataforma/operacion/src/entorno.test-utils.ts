// Base de los tests del paquete: migrada como crm_migrador, con la auditoría y el outbox reales, y un pool por rol.
import path from "node:path";
import { auditar } from "@crm/auditoria";
import { crearDb, crearPool, type Kysely } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { type AvisoADejar, cerrarAvisoAMano, darPorResuelto, dejarAviso, type ProblemaDeOperacion } from "./avisos.ts";

type SinTablas = Record<string, never>;

export type EntornoDeOperacion = {
  base: BaseDePrueba<SinTablas>;
  /** crm_worker: abre, actualiza y cierra. */
  worker: Kysely<SinTablas>;
  /** crm_app: lee y cierra a mano. */
  app: Kysely<SinTablas>;
  cerrar(): Promise<void>;
};

const fuente = (esquema: string) => ({
  esquema,
  carpeta: path.resolve(import.meta.dirname, `../../${esquema}/db/migraciones`),
});

export async function crearEntorno(): Promise<EntornoDeOperacion> {
  const base = await crearBaseDePrueba<SinTablas>();
  await base.migrar([fuente("auditoria"), fuente("eventos"), fuente("operacion")]);
  const worker = crearDb<SinTablas>(crearPool({ url: base.urlWorker, max: 4 }));
  return {
    base,
    worker,
    app: base.dbApp,
    async cerrar() {
      // Kysely cierra su pool solo si llegó a usarlo.
      await worker.connection().execute(async () => undefined);
      await worker.destroy();
      await base.cerrar();
    },
  };
}

export const ABIERTO = new Date("2027-03-02T10:00:00.000Z");
export const despues = (minutos: number, desde = ABIERTO) => new Date(desde.getTime() + minutos * 60_000);

/** Un resto que no se pudo borrar. La máquina y la ruta tienen un texto que se puede buscar. */
export const resto = (datos: Partial<AvisoADejar> = {}): AvisoADejar => ({
  tipo: "resto-de-exportacion-sin-borrar",
  disco: "d1b0c5d2-0001",
  maquina: "maquina-secreta-1",
  ruta: "/tmp/ruta-secreta/crm-exportacion-abc",
  codigo: "EACCES",
  ahora: ABIERTO,
  ...datos,
});

export const dejar = (db: Kysely<SinTablas>, datos: Partial<AvisoADejar> = {}) =>
  dejarAviso(db, resto(datos), auditar<SinTablas>);

export const resolver = (db: Kysely<SinTablas>, datos: Partial<ProblemaDeOperacion> & { ahora?: Date } = {}) => {
  const { tipo, disco, ruta } = resto();
  return darPorResuelto(db, { tipo, disco, ruta, ahora: despues(30), ...datos }, auditar<SinTablas>);
};

export const cerrarAMano = (
  db: Kysely<SinTablas>,
  datos: { id: string; motivo?: string; actor?: string; ahora?: Date },
) =>
  cerrarAvisoAMano(
    db,
    { motivo: "volumen-destruido", actor: "usuario:ana", ahora: despues(60), ...datos },
    auditar<SinTablas>,
  );

/** Las filas de la tabla, leídas con la dueña. */
export const filas = async ({ base }: EntornoDeOperacion, disco: string) =>
  (await base.pool.query("select * from operacion.avisos where disco = $1 order by desde, id", [disco])).rows;

/** Lo auditado de un aviso, en orden. */
export const auditado = async ({ base }: EntornoDeOperacion, id: string) =>
  (
    await base.pool.query(
      "select actor, accion, antes, despues from auditoria.registro where recurso = $1 order by secuencia",
      [`operacion.aviso/${id}`],
    )
  ).rows;
