// La máquina y la ruta quedan afuera de la entrega final, con y sin los datos reservados (ADR 0024, punto 8; técnico
// 9.2.6; Ley 25.326, art. 9; T1-570). Se exporta con crm_exportacion, como el worker, y se busca en todos los archivos.
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { crearDb, crearPool, exportarEsquemaCompleto, type Manifiesto } from "@crm/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cerrarAMano, crearEntorno, dejar, type EntornoDeOperacion, resolver } from "./entorno.test-utils.ts";

const ESQUEMAS = ["auditoria", "eventos", "operacion"];

let entorno: EntornoDeOperacion;
let carpeta: string;
beforeAll(async () => {
  entorno = await crearEntorno();
  carpeta = await mkdtemp(path.join(tmpdir(), "crm-operacion-"));
  await dejar(entorno.worker, { disco: "disco-exportado-1" });
  await resolver(entorno.worker, { disco: "disco-exportado-1" });
  const { id } = await dejar(entorno.worker, { disco: "disco-exportado-2" });
  await cerrarAMano(entorno.app, { id });
  await dejar(entorno.worker, { disco: "disco-exportado-3" });
});
afterAll(async () => {
  await entorno?.cerrar();
  if (carpeta) await rm(carpeta, { recursive: true, force: true });
});

async function exportar(incluirReservados: boolean) {
  const db = crearDb<object>(crearPool({ url: entorno.base.urlExportacion, max: 1 }));
  const destino = path.join(carpeta, String(incluirReservados));
  const manifiestos = new Map<string, Manifiesto>();
  const contenidos = new Map<string, string>();
  try {
    for (const esquema of ESQUEMAS) {
      const deEsquema = path.join(destino, esquema);
      manifiestos.set(esquema, await exportarEsquemaCompleto(db, { esquema, destino: deEsquema, incluirReservados }));
      for (const archivo of await readdir(deEsquema)) {
        contenidos.set(`${esquema}/${archivo}`, await readFile(path.join(deEsquema, archivo), "utf8"));
      }
    }
  } finally {
    await db.destroy();
  }
  return { manifiesto: manifiestos.get("operacion"), contenidos };
}

describe("los avisos en la entrega final", () => {
  it.each([
    ["con", true],
    ["sin", false],
  ])(
    "REQ-PLA-011: %s los reservados salen los avisos sin la máquina ni la ruta, que tampoco están en la auditoría ni en los eventos",
    async (_caso, incluirReservados) => {
      const { manifiesto, contenidos } = await exportar(incluirReservados);

      const avisos = contenidos.get("operacion/avisos.csv") ?? "";
      expect(avisos).toContain("disco-exportado-1");
      expect(avisos.split("\n")[0]).toBe(
        "id,tipo,disco,codigo,desde,ultima_revision,resuelto_en,resolucion,cerrado_por",
      );
      expect(manifiesto?.tablas).toMatchObject([{ tabla: "avisos", filas: 3 }]);
      expect(manifiesto?.excluidos.credenciales).toEqual(["avisos.maquina", "avisos.ruta"]);
      expect(manifiesto?.excluidos.tablasSinPermiso).toEqual([]);

      // La auditoría sale siempre entera: están los cinco registros y ninguno nombra la máquina ni la ruta.
      expect(contenidos.get("auditoria/registro.csv")?.match(/operacion\.aviso\//g)).toHaveLength(5);
      for (const [archivo, contenido] of contenidos) {
        expect(contenido, archivo).not.toContain("maquina-secreta");
        expect(contenido, archivo).not.toContain("ruta-secreta");
      }
    },
  );

  it("no se publica ningún evento: no puede salir por un webhook", async () => {
    expect((await entorno.base.pool.query("select id from eventos.outbox")).rows).toEqual([]);
  });
});
