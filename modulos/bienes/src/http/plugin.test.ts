// Montaje del módulo: la fábrica del plugin, que `apps/api` registra una sola vez con sus puertos, y las listas del
// worker que `apps/worker` registra.
import type { Kysely } from "@crm/db";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import type { TablasDeBienes } from "../db/esquema.ts";
import { consultasDeRedEnMemoria } from "../entorno.test-utils.ts";
import { paginas } from "../web/index.ts";
import { suscriptores, tareas } from "../worker.ts";
import { crearPluginDeBienes, type DependenciasDelModuloDeBienes } from "./index.ts";

// El montaje no toca la base: solo registra las rutas.
const dependencias: DependenciasDelModuloDeBienes = {
  db: {} as Kysely<TablasDeBienes>,
  consultasDeRed: consultasDeRedEnMemoria().implementacion,
};

describe("montaje del módulo", () => {
  it("REQ-BIE-001: la fábrica recibe { consultasDeRed } y devuelve el plugin con las rutas del maestro y de la importación de los anexos, cada una con su permiso", async () => {
    const app = Fastify();
    const rutas: string[] = [];
    app.addHook("onRoute", (ruta) => {
      if (ruta.method !== "HEAD") rutas.push(`${ruta.method} ${ruta.url} ${JSON.stringify(ruta.config?.permiso)}`);
    });
    await app.register(crearPluginDeBienes(dependencias));
    await app.ready();
    const permisoDe = (accion: string, recurso: string) => JSON.stringify({ accion, recurso });
    const permiso = (accion: string) => permisoDe(accion, "bienes.bien");
    expect(rutas).toEqual([
      `GET /bienes/inventario ${permiso("leer")}`,
      `POST /bienes/inventario ${permiso("escribir")}`,
      `GET /bienes/inventario/:id ${permiso("leer")}`,
      `GET /bienes/inventario/:id/versiones ${permiso("leer")}`,
      `PATCH /bienes/inventario/:id ${permiso("escribir")}`,
      // T1-45: la capa geográfica de bienes (REQ-BIE-008).
      `GET /bienes/capa ${permiso("leer")}`,
      `POST /bienes/importaciones ${permiso("escribir")}`,
      // T1-44: relevamiento para el informe conjunto (REQ-BIE-003) y ocupación de los inmuebles (REQ-BIE-004).
      `GET /bienes/relevamientos ${permisoDe("leer", "bienes.relevamiento")}`,
      `POST /bienes/relevamientos ${permisoDe("escribir", "bienes.relevamiento")}`,
      `GET /bienes/relevamientos/:id ${permisoDe("leer", "bienes.relevamiento")}`,
      `PATCH /bienes/relevamientos/:id ${permisoDe("escribir", "bienes.relevamiento")}`,
      `GET /bienes/ocupaciones ${permisoDe("leer", "bienes.ocupacion")}`,
      `POST /bienes/ocupaciones ${permisoDe("escribir", "bienes.ocupacion")}`,
      `GET /bienes/ocupaciones/:id ${permisoDe("leer", "bienes.ocupacion")}`,
      `PATCH /bienes/ocupaciones/:id ${permisoDe("escribir", "bienes.ocupacion")}`,
      `GET /bienes/inventario/:id/ocupacion ${permisoDe("leer", "bienes.ocupacion")}`,
      // T1-88: lectura auditada de la identidad del ocupante, solo con el rol de datos reservados (REQ-BIE-004).
      `POST /bienes/ocupaciones/:id/ocupante/lecturas ${JSON.stringify({ rol: "datos_reservados", accion: "leer", recurso: "bienes.ocupante" })}`,
      // T1-76: observaciones y discrepancias (REQ-BIE-005) y cierre del informe conjunto (REQ-BIE-003), que lee la
      // identidad de los ocupantes por T1-88 con el rol de datos reservados.
      `GET /bienes/observaciones ${permisoDe("leer", "bienes.observacion")}`,
      `POST /bienes/observaciones ${permisoDe("escribir", "bienes.observacion")}`,
      `GET /bienes/observaciones/:id ${permisoDe("leer", "bienes.observacion")}`,
      `POST /bienes/observaciones/:id/fotos ${permisoDe("escribir", "bienes.observacion")}`,
      // T1-398: el cierre manual de las fotos perdidas (REQ-BIE-005).
      `GET /bienes/fotos-sin-conciliar ${permisoDe("leer", "bienes.observacion")}`,
      // T1-423: las guardadas que ya no están en el almacén.
      `GET /bienes/fotos-guardadas-perdidas ${permisoDe("leer", "bienes.observacion")}`,
      `GET /bienes/cierres-de-fotos ${permisoDe("leer", "bienes.observacion")}`,
      `POST /bienes/cierres-de-fotos ${permisoDe("escribir", "bienes.observacion")}`,
      `GET /bienes/cierres-de-fotos/:id ${permisoDe("leer", "bienes.observacion")}`,
      `POST /bienes/cierres-de-fotos/:id/confirmacion ${permisoDe("escribir", "bienes.observacion")}`,
      `POST /bienes/cierres-de-fotos/:id/rechazo ${permisoDe("escribir", "bienes.observacion")}`,
      `POST /bienes/cierres-de-fotos/:id/retiro ${permisoDe("escribir", "bienes.observacion")}`,
      `GET /bienes/informes-conjuntos ${permisoDe("leer", "bienes.informe-conjunto")}`,
      `POST /bienes/informes-conjuntos ${JSON.stringify({ rol: "datos_reservados", accion: "escribir", recurso: "bienes.informe-conjunto" })}`,
      `GET /bienes/informes-conjuntos/:id ${permisoDe("leer", "bienes.informe-conjunto")}`,
      `POST /bienes/informes-conjuntos/:id/documento ${JSON.stringify({ rol: "datos_reservados", accion: "leer", recurso: "bienes.informe-conjunto" })}`,
      // T1-77: inventario inicial firmado en el Acta de TdP (REQ-BIE-006) y línea de base de los dos primeros años
      // con los reclamos de la AC (REQ-BIE-007).
      `GET /bienes/inventarios-iniciales ${permisoDe("leer", "bienes.inventario-inicial")}`,
      `GET /bienes/inventarios-iniciales/:id ${permisoDe("leer", "bienes.inventario-inicial")}`,
      `POST /bienes/inventarios-iniciales/:id/verificacion ${permisoDe("leer", "bienes.inventario-inicial")}`,
      // T1-167 (ADR 0017): el acta firmada fuera del sistema y la comunicación fehaciente de su huella.
      `POST /bienes/inventarios-iniciales/:id/acta ${permisoDe("escribir", "bienes.inventario-inicial")}`,
      `POST /bienes/inventarios-iniciales/:id/comunicaciones ${permisoDe("escribir", "bienes.inventario-inicial")}`,
      // T1-381: el enlace de descarga de cada PDF del inventario y del reclamo.
      `GET /bienes/inventarios-iniciales/:id/acta/pdf ${permisoDe("leer", "bienes.inventario-inicial")}`,
      `GET /bienes/inventarios-iniciales/:id/comunicaciones/:comunicacionId/pdf ${permisoDe("leer", "bienes.inventario-inicial")}`,
      `GET /bienes/reclamos/:id/constatacion/pdf ${permisoDe("leer", "bienes.reclamo")}`,
      `GET /bienes/reclamos/:id/constatacion/comunicaciones/:comunicacionId/pdf ${permisoDe("leer", "bienes.reclamo")}`,
      // T1-476: lo pide congelar una persona y lo confirma otra. Es la única forma: no hay ruta de un solo paso (T1-478).
      `GET /bienes/pedidos-de-congelamiento ${permisoDe("leer", "bienes.inventario-inicial")}`,
      `POST /bienes/pedidos-de-congelamiento ${permisoDe("escribir", "bienes.inventario-inicial")}`,
      `GET /bienes/pedidos-de-congelamiento/:id ${permisoDe("leer", "bienes.inventario-inicial")}`,
      `POST /bienes/pedidos-de-congelamiento/:id/confirmacion ${permisoDe("escribir", "bienes.inventario-inicial")}`,
      `POST /bienes/pedidos-de-congelamiento/:id/rechazo ${permisoDe("escribir", "bienes.inventario-inicial")}`,
      `POST /bienes/pedidos-de-congelamiento/:id/retiro ${permisoDe("escribir", "bienes.inventario-inicial")}`,
      // T1-534: el cierre manual de los PDF del acta y de sus comunicaciones que quedaron pendientes.
      `GET /bienes/pdfs-sin-conciliar ${permisoDe("leer", "bienes.inventario-inicial")}`,
      `GET /bienes/pdfs-asentados-perdidos ${permisoDe("leer", "bienes.inventario-inicial")}`,
      `GET /bienes/cierres-de-pdf ${permisoDe("leer", "bienes.inventario-inicial")}`,
      `POST /bienes/cierres-de-pdf ${permisoDe("escribir", "bienes.inventario-inicial")}`,
      `GET /bienes/cierres-de-pdf/:id ${permisoDe("leer", "bienes.inventario-inicial")}`,
      `POST /bienes/cierres-de-pdf/:id/confirmacion ${permisoDe("escribir", "bienes.inventario-inicial")}`,
      `POST /bienes/cierres-de-pdf/:id/rechazo ${permisoDe("escribir", "bienes.inventario-inicial")}`,
      `POST /bienes/cierres-de-pdf/:id/retiro ${permisoDe("escribir", "bienes.inventario-inicial")}`,
      `GET /bienes/inventario/:id/linea-de-base ${permiso("leer")}`,
      `GET /bienes/reclamos ${permisoDe("leer", "bienes.reclamo")}`,
      `POST /bienes/reclamos ${permisoDe("escribir", "bienes.reclamo")}`,
      `GET /bienes/reclamos/:id ${permisoDe("leer", "bienes.reclamo")}`,
      `PATCH /bienes/reclamos/:id ${permisoDe("escribir", "bienes.reclamo")}`,
      // T1-175 (ADR 0017, A + D): el acta de constatación de la AC en el reclamo, que no se cambia ni se borra, su
      // confirmación por otra persona, la comunicación de su huella y la verificación (REQ-BIE-007).
      `POST /bienes/reclamos/:id/constatacion ${permisoDe("escribir", "bienes.reclamo")}`,
      `PATCH /bienes/reclamos/:id/constatacion ${permisoDe("escribir", "bienes.reclamo")}`,
      `DELETE /bienes/reclamos/:id/constatacion ${permisoDe("escribir", "bienes.reclamo")}`,
      `POST /bienes/reclamos/:id/constatacion/confirmacion ${permisoDe("escribir", "bienes.reclamo")}`,
      `POST /bienes/reclamos/:id/constatacion/comunicaciones ${permisoDe("escribir", "bienes.reclamo")}`,
      `POST /bienes/reclamos/:id/verificacion ${permisoDe("leer", "bienes.reclamo")}`,
    ]);
    await app.close();
  });

  it("cada llamada a la fábrica da un plugin nuevo, para montarlo con sus dependencias", () => {
    expect(crearPluginDeBienes(dependencias)).not.toBe(crearPluginDeBienes(dependencias));
  });

  it("el worker recibe las listas de suscriptores y tareas del módulo, vacías por ahora, y la web sus páginas (T1-45)", () => {
    expect(suscriptores).toEqual([]);
    expect(tareas).toEqual([]);
    expect(paginas.map((p) => p.ruta)).toEqual(["/", "/relevamiento", "/capa"]);
  });
});
