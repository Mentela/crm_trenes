// Montaje del módulo: la fábrica del plugin, que `apps/api` registra una sola vez, y las listas del worker.
import type { Almacen } from "@crm/archivos";
import type { Kysely } from "@crm/db";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import type { TablasDeAmbiente } from "../db/esquema.ts";
import { suscriptores, tareas } from "../worker.ts";
import { crearPluginDeAmbiente, type DependenciasDeAmbiente } from "./index.ts";

// El montaje no toca la base ni el almacén: solo registra las rutas.
const dependencias: DependenciasDeAmbiente = {
  db: {} as Kysely<TablasDeAmbiente>,
  almacen: {} as Almacen,
  concesion: { tomaDePosesion: new Date("2027-03-01T03:00:00Z"), finDeConcesion: "2077-02-28" },
};

describe("montaje del módulo", () => {
  it("la fábrica devuelve un plugin de Fastify con las rutas del módulo, cada una con su permiso", async () => {
    const app = Fastify();
    const rutas: string[] = [];
    app.addHook("onRoute", (ruta) => {
      if (ruta.method !== "HEAD") rutas.push(`${ruta.method} ${ruta.url} ${JSON.stringify(ruta.config?.permiso)}`);
    });
    await app.register(crearPluginDeAmbiente(dependencias));
    await app.ready();
    const permiso = (accion: string, recurso: string) => JSON.stringify({ accion, recurso });
    const puntos = "ambiente.punto-linea-base";
    const pasivos = "ambiente.pasivo-linea-base";
    const versiones = "ambiente.version-linea-base";
    const sgas = "ambiente.sgas";
    const licencias = "ambiente.licencia";
    const legajos = "ambiente.legajo";
    const detectados = "ambiente.pasivo-detectado";
    const remediaciones = "ambiente.remediacion";
    const inspecciones = "ambiente.inspeccion";
    const desvios = "ambiente.desvio";
    const acciones = "ambiente.accion-correctiva";
    const incidentes = "ambiente.incidente";
    const retiros = "ambiente.retiro-residuo";
    const registros = "ambiente.registro-social";
    const reclamos = "ambiente.reclamo";
    const pedidos = "ambiente.pedido-informacion";
    expect(rutas).toEqual([
      `GET /ambiente/linea-de-base/puntos ${permiso("leer", puntos)}`,
      `POST /ambiente/linea-de-base/puntos ${permiso("escribir", puntos)}`,
      `GET /ambiente/linea-de-base/puntos/:id ${permiso("leer", puntos)}`,
      `PATCH /ambiente/linea-de-base/puntos/:id ${permiso("escribir", puntos)}`,
      `GET /ambiente/linea-de-base/pasivos ${permiso("leer", pasivos)}`,
      `POST /ambiente/linea-de-base/pasivos ${permiso("escribir", pasivos)}`,
      `GET /ambiente/linea-de-base/pasivos/:id ${permiso("leer", pasivos)}`,
      `PATCH /ambiente/linea-de-base/pasivos/:id ${permiso("escribir", pasivos)}`,
      `GET /ambiente/linea-de-base/pasivos/exportacion ${permiso("leer", pasivos)}`,
      `GET /ambiente/linea-de-base/versiones ${permiso("leer", versiones)}`,
      `POST /ambiente/linea-de-base/versiones ${permiso("escribir", versiones)}`,
      `GET /ambiente/linea-de-base/versiones/:id ${permiso("leer", versiones)}`,
      `POST /ambiente/linea-de-base/versiones/:id/acto-de-la-ac ${permiso("escribir", versiones)}`,
      `GET /ambiente/sgas/versiones ${permiso("leer", sgas)}`,
      `POST /ambiente/sgas/versiones ${permiso("escribir", sgas)}`,
      `GET /ambiente/sgas/versiones/vigente ${permiso("leer", sgas)}`,
      `GET /ambiente/sgas/versiones/:id ${permiso("leer", sgas)}`,
      `GET /ambiente/licencias ${permiso("leer", licencias)}`,
      `POST /ambiente/licencias ${permiso("escribir", licencias)}`,
      `GET /ambiente/licencias/tablero ${permiso("leer", licencias)}`,
      `GET /ambiente/licencias/:id ${permiso("leer", licencias)}`,
      `PATCH /ambiente/licencias/:id ${permiso("escribir", licencias)}`,
      `GET /ambiente/legajos ${permiso("leer", legajos)}`,
      `POST /ambiente/legajos ${permiso("escribir", legajos)}`,
      `GET /ambiente/legajos/:id ${permiso("leer", legajos)}`,
      `PATCH /ambiente/legajos/:id ${permiso("escribir", legajos)}`,
      `POST /ambiente/legajos/:id/documentos ${permiso("escribir", legajos)}`,
      `POST /ambiente/legajos/:id/asignaciones ${permiso("escribir", legajos)}`,
      `GET /ambiente/pasivos-detectados ${permiso("leer", detectados)}`,
      `POST /ambiente/pasivos-detectados ${permiso("escribir", detectados)}`,
      `GET /ambiente/pasivos-detectados/:id ${permiso("leer", detectados)}`,
      `PATCH /ambiente/pasivos-detectados/:id ${permiso("escribir", detectados)}`,
      `POST /ambiente/pasivos-detectados/:id/clasificacion ${permiso("escribir", detectados)}`,
      `POST /ambiente/pasivos-detectados/:id/comunicacion ${permiso("escribir", detectados)}`,
      `GET /ambiente/remediaciones ${permiso("leer", remediaciones)}`,
      `POST /ambiente/remediaciones ${permiso("escribir", remediaciones)}`,
      `GET /ambiente/remediaciones/pasivos-abiertos ${permiso("leer", remediaciones)}`,
      `GET /ambiente/remediaciones/:id ${permiso("leer", remediaciones)}`,
      `PATCH /ambiente/remediaciones/:id ${permiso("escribir", remediaciones)}`,
      `POST /ambiente/remediaciones/:id/cierre ${permiso("escribir", remediaciones)}`,
      `GET /ambiente/inspecciones ${permiso("leer", inspecciones)}`,
      `POST /ambiente/inspecciones ${permiso("escribir", inspecciones)}`,
      `GET /ambiente/inspecciones/aspectos ${permiso("leer", inspecciones)}`,
      `GET /ambiente/inspecciones/:id ${permiso("leer", inspecciones)}`,
      `PATCH /ambiente/inspecciones/:id ${permiso("escribir", inspecciones)}`,
      `GET /ambiente/desvios ${permiso("leer", desvios)}`,
      `GET /ambiente/desvios/:id ${permiso("leer", desvios)}`,
      `GET /ambiente/acciones-correctivas ${permiso("leer", acciones)}`,
      `POST /ambiente/acciones-correctivas ${permiso("escribir", acciones)}`,
      `GET /ambiente/acciones-correctivas/:id ${permiso("leer", acciones)}`,
      `PATCH /ambiente/acciones-correctivas/:id ${permiso("escribir", acciones)}`,
      `POST /ambiente/acciones-correctivas/:id/implementacion ${permiso("escribir", acciones)}`,
      `POST /ambiente/acciones-correctivas/:id/verificacion ${permiso("escribir", acciones)}`,
      `GET /ambiente/incidentes ${permiso("leer", incidentes)}`,
      `GET /ambiente/incidentes/:id ${permiso("leer", incidentes)}`,
      `POST /ambiente/incidentes/:id/evaluacion ${permiso("escribir", incidentes)}`,
      `POST /ambiente/incidentes/:id/medidas ${permiso("escribir", incidentes)}`,
      `POST /ambiente/incidentes/:id/aviso-a-seguridad ${permiso("escribir", incidentes)}`,
      `POST /ambiente/incidentes/:id/cierre ${permiso("escribir", incidentes)}`,
      `GET /ambiente/residuos/tipos ${permiso("leer", retiros)}`,
      `GET /ambiente/residuos/totales ${permiso("leer", retiros)}`,
      `GET /ambiente/residuos/retiros ${permiso("leer", retiros)}`,
      `POST /ambiente/residuos/retiros ${permiso("escribir", retiros)}`,
      `GET /ambiente/residuos/retiros/:id ${permiso("leer", retiros)}`,
      `PATCH /ambiente/residuos/retiros/:id ${permiso("escribir", retiros)}`,
      `POST /ambiente/residuos/retiros/:id/cierre ${permiso("escribir", retiros)}`,
      `GET /ambiente/gestion-social/registros ${permiso("leer", registros)}`,
      `POST /ambiente/gestion-social/registros ${permiso("escribir", registros)}`,
      `GET /ambiente/gestion-social/registros/:id ${permiso("leer", registros)}`,
      `PATCH /ambiente/gestion-social/registros/:id ${permiso("escribir", registros)}`,
      `GET /ambiente/gestion-social/reclamos ${permiso("leer", reclamos)}`,
      `POST /ambiente/gestion-social/reclamos ${permiso("escribir", reclamos)}`,
      `GET /ambiente/gestion-social/reclamos/:id ${permiso("leer", reclamos)}`,
      `PATCH /ambiente/gestion-social/reclamos/:id ${permiso("escribir", reclamos)}`,
      `POST /ambiente/gestion-social/reclamos/:id/respuesta ${permiso("escribir", reclamos)}`,
      `GET /ambiente/pedidos-de-informacion ${permiso("leer", pedidos)}`,
      `POST /ambiente/pedidos-de-informacion ${permiso("escribir", pedidos)}`,
      `GET /ambiente/pedidos-de-informacion/:id ${permiso("leer", pedidos)}`,
      `PATCH /ambiente/pedidos-de-informacion/:id ${permiso("escribir", pedidos)}`,
      `POST /ambiente/pedidos-de-informacion/:id/documentos ${permiso("escribir", pedidos)}`,
      `POST /ambiente/pedidos-de-informacion/:id/respuesta ${permiso("escribir", pedidos)}`,
      `GET /ambiente/exportacion ${permiso("leer", "ambiente.exportacion")}`,
      `POST /ambiente/linea-de-base/versiones/:id/presentacion ${permiso("escribir", versiones)}`,
      `POST /ambiente/sgas/versiones/:id/presentacion ${permiso("escribir", sgas)}`,
    ]);
    await app.close();
  });

  it("cada llamada a la fábrica da un plugin nuevo, para montarlo con sus dependencias", () => {
    expect(crearPluginDeAmbiente(dependencias)).not.toBe(crearPluginDeAmbiente(dependencias));
  });

  it("el worker recibe las listas de suscriptores y tareas del módulo, vacías por ahora", () => {
    expect(suscriptores).toEqual([]);
    expect(tareas).toEqual([]);
  });
});
