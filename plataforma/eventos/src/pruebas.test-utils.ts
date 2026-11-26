// Ayudas compartidas por los tests de integración del paquete: base efímera migrada, pg-boss sobre esa base
// y un receptor HTTP local que registra lo que le llega y responde con los códigos que se le pidan.
import { once } from "node:events";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { crearDb, type Kysely, migrar, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { PgBoss } from "pg-boss";
import type { TablasDeEventos } from "./tablas.ts";

export type EsquemaDePrueba = TablasDeEventos & {
  "prueba.efectos": { suscriptor: string; evento_id: string };
};

export type Entorno = {
  base: BaseDePrueba;
  db: Kysely<EsquemaDePrueba>;
  boss: PgBoss;
  cerrar(): Promise<void>;
};

export async function prepararEntorno(): Promise<Entorno> {
  const base = await crearBaseDePrueba();
  await migrar(base.pool, [{ esquema: "eventos", carpeta: path.resolve(import.meta.dirname, "../db/migraciones") }]);
  const db = crearDb<EsquemaDePrueba>(base.pool);
  await sql`create schema prueba; create table prueba.efectos (suscriptor text not null, evento_id text not null)`.execute(
    db,
  );
  const boss = new PgBoss({ connectionString: base.url, max: 4, schedule: false, supervise: false });
  boss.on("error", () => {});
  await boss.start();
  return {
    base,
    db,
    boss,
    async cerrar() {
      await boss.stop({ graceful: false, close: true });
      await base.cerrar();
    },
  };
}

export type Recibido = { metodo: string; headers: IncomingHttpHeaders; cuerpo: string };

/** Receptor de webhooks: responde con los códigos de `respuestas` en orden (200 cuando se acaban). */
export async function crearReceptor() {
  const recibidos: Recibido[] = [];
  const respuestas: number[] = [];
  const servidor = createServer((pedido, respuesta) => {
    const partes: Buffer[] = [];
    pedido.on("data", (parte: Buffer) => partes.push(parte));
    pedido.on("end", () => {
      recibidos.push({
        metodo: String(pedido.method),
        headers: pedido.headers,
        cuerpo: Buffer.concat(partes).toString("utf8"),
      });
      respuesta.statusCode = respuestas.shift() ?? 200;
      respuesta.end("ok");
    });
  });
  servidor.listen(0, "127.0.0.1");
  await once(servidor, "listening");
  const { port } = servidor.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/webhooks/crm`,
    recibidos,
    responder(...codigos: number[]) {
      respuestas.push(...codigos);
    },
    async cerrar() {
      servidor.closeAllConnections();
      servidor.close();
      await once(servidor, "close");
    },
  };
}

/**
 * Opciones de desarrollo del despachador para los tests que entregan al receptor local (http y 127.0.0.1).
 * En producción `crearDespachador` las rechaza.
 */
export const desarrollo = { permitirHttp: true, permitirRedPrivada: true } as const;
