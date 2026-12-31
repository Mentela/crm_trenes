// Punto de composición del worker (ADR 0009 §2): registra los suscriptores y las tareas de los módulos de la etapa 1
// con sus puertos. Los casos de arranque corren el worker real contra una base efímera de `pnpm infra` y pg-boss.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { suscriptores as suscriptoresDeBienes } from "@crm/bienes/worker";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import type { Suscriptor } from "@crm/eventos";
import { tareas as tareasDePeaje } from "@crm/peaje/worker";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import pino from "pino";
import { afterEach, describe, expect, it } from "vitest";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracionDeExportacion } from "./configuracionDeExportacion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { type ModuloDelWorker, modulos, type Puertos } from "./registro.ts";
import { REINTENTOS_DE_UNA_VEZ_POR_DIA, type TareaProgramada } from "./tareas.ts";
import { crearWorker, type Worker } from "./worker.ts";

/**
 * Los módulos de la etapa 1 que no requieren a una persona (T1-62), en el orden en que se registran, y exportación
 * (T1-126), que sí la requiere: su vencimiento de pedidos (T1-149) y su exportación completa. STC y tráfico (T1-85)
 * también la requieren: los avisos de licencia y de la comunicación del sistema de tráfico a la AC.
 */
const ESPERADOS = [
  "red-ferroviaria",
  "sucesos",
  "bienes",
  "ambiente",
  "peaje",
  "acceso",
  "exportacion",
  "stc",
  "trafico",
];

/** Las tareas programadas que hoy registran los módulos (las que dependen de la concesión salen de sus fábricas). */
const TAREAS_DE_LA_ETAPA_1 = [
  "sucesos.relojes-del-plan-de-respuesta",
  "sucesos.relojes-del-suceso",
  "sucesos.medidas-vencidas",
  "sucesos.partes-diarios-sin-enviar",
  "sucesos.remision-del-registro-semestral",
  "bienes.reloj-del-informe-conjunto",
  "bienes.conciliar-fotos",
  "bienes.conciliar-pdfs-del-acta",
  "ambiente.reloj-de-la-linea-de-base",
  "ambiente.reloj-del-sgas",
  "ambiente.vencimiento-de-documentos",
  "ambiente.remediacion-vencida",
  "ambiente.accion-correctiva-vencida",
  "exportacion.vencer-pedidos",
  "stc.avisos-de-licencia",
  "trafico.avisos-de-comunicacion",
];

const configuracion = leerConfiguracionDeLosModulos({});
const tarea = (nombre: string): TareaProgramada => ({ nombre, cron: "0 3 * * *", async manejar() {} });
const suscriptor = (nombre: string): Suscriptor => ({ nombre, tipos: ["*"], async manejar() {} });

describe("registro del worker (ADR 0009 §2)", () => {
  it("registro.ts registra los nueve módulos de la etapa 1", () => {
    expect(modulos.map((m) => m.nombre)).toEqual(ESPERADOS);
  });

  it("cada módulo registra sus listas: los suscriptores y las tareas de sus fábricas quedan compuestos", () => {
    const { suscriptores, tareas } = componerModulos({ configuracion });
    expect(tareas.map((t) => t.nombre)).toEqual(TAREAS_DE_LA_ETAPA_1);
    expect(suscriptores.map((s) => s.nombre)).toEqual([
      "red-ferroviaria.baja-por-cierre-de-cruce",
      "ambiente.incidentes-desde-sucesos",
    ]);
    for (const { nombre } of [...tareas, ...suscriptores]) {
      expect(ESPERADOS, nombre).toContain(nombre.split(".")[0]);
    }
  });

  it("REQ-BIE-003: bienes registra el reloj del informe conjunto con la firma del contrato de la configuración", () => {
    const { tareas } = componerModulos({ configuracion });
    const reloj = tareas.find((t) => t.nombre === "bienes.reloj-del-informe-conjunto");
    // Contrato 5.2.1 inc. 1 y PBCG 3.2.2.2: corre cada hora en el minuto 23, en la zona de la concesión.
    expect(reloj).toMatchObject({ cron: "23 * * * *", zonaHoraria: "America/Argentina/Buenos_Aires" });
    // La firma que llega a la fábrica de bienes es la de la configuración: una que no es fecha no deja componer.
    const conFirmaInvalida = {
      ...configuracion,
      concesion: { ...configuracion.concesion, firmaDelContrato: "2026-02-30" },
    };
    expect(() => componerModulos({ configuracion: conFirmaInvalida })).toThrow(
      "Fecha de firma del contrato inválida: 2026-02-30",
    );
  });

  it("REQ-STC-002 y REQ-TRA-002: STC y tráfico conservan el nombre y el horario de su tarea, una sola cada uno", () => {
    const { tareas } = componerModulos({ configuracion });
    const deLosDos = tareas.filter((t) => /^(stc|trafico)\./.test(t.nombre));
    expect(deLosDos.map(({ nombre, cron, zonaHoraria }) => ({ nombre, cron, zonaHoraria }))).toEqual([
      { nombre: "stc.avisos-de-licencia", cron: "17 6 * * *", zonaHoraria: "America/Argentina/Buenos_Aires" },
      { nombre: "trafico.avisos-de-comunicacion", cron: "23 6 * * *", zonaHoraria: "America/Argentina/Buenos_Aires" },
    ]);
  });

  it("REQ-STC-002 y REQ-TRA-002: toda tarea que corre una vez por día reintenta con espera, y ninguna otra", () => {
    // T1-667: la corrida siguiente es al otro día, así que tres intentos seguidos podían perder el aviso del día.
    const { tareas } = componerModulos({ configuracion });
    const deUnaVezPorDia = tareas.filter((t) => /^\d+ \d+ \* \* \*$/.test(t.cron)).map((t) => t.nombre);
    expect(deUnaVezPorDia).toEqual([
      "sucesos.relojes-del-plan-de-respuesta",
      "sucesos.remision-del-registro-semestral",
      "exportacion.vencer-pedidos",
      "stc.avisos-de-licencia",
      "trafico.avisos-de-comunicacion",
    ]);
    expect(tareas.filter((t) => t.espera).map((t) => t.nombre)).toEqual(deUnaVezPorDia);
    for (const t of tareas.filter((t) => t.espera)) expect(t, t.nombre).toMatchObject(REINTENTOS_DE_UNA_VEZ_POR_DIA);
  });

  it("REQ-PLA-004: toda tarea que corre una vez por día recupera la corrida que se perdió con el worker apagado, y ninguna otra", () => {
    // T1-688: las demás vuelven a correr el mismo día.
    const { tareas } = componerModulos({ configuracion });
    for (const t of tareas) {
      expect(t.recuperaLaPerdida === true, t.nombre).toBe(/^\d+ \d+ \* \* \*$/.test(t.cron));
    }
  });

  it("los reintentos de una tarea de una vez por día esperan al menos una hora y terminan antes de la corrida siguiente", () => {
    const { reintentos, espera } = REINTENTOS_DE_UNA_VEZ_POR_DIA;
    // La espera de pg-boss (`failJobsBody`): al azar entre la mínima y el doble, con tope.
    const sumar = (factor: number) =>
      Array.from({ length: reintentos }, (_, i) =>
        Math.min(espera.maximaSegundos, espera.inicialSegundos * 2 ** i * factor),
      ).reduce((a, b) => a + b, 0);
    expect(sumar(1)).toBeGreaterThanOrEqual(3600);
    // Cada intento vence a los 15 minutos (`expireInSeconds` por omisión).
    expect(sumar(2) + (reintentos + 1) * 15 * 60).toBeLessThan(12 * 3600);
  });

  it("REQ-TRA-002: sin una TdP posterior a la firma en hora argentina, o con otra línea, el worker no se compone y dice por qué", () => {
    const con = (entorno: Record<string, string>) => () =>
      componerModulos({ configuracion: leerConfiguracionDeLosModulos(entorno) });
    // Contrato 5.2.1: la transición va de la firma a la TdP. A la 1 de la mañana UTC del 1 de marzo, acá es 28.
    const delMismoDia = {
      CONCESION_TOMA_DE_POSESION: "2027-03-01T01:00:00Z",
      CONCESION_FIRMA_DEL_CONTRATO: "2027-02-28",
    };
    expect(con(delMismoDia)).toThrow("tomaDePosesion: tiene que ser posterior a la firma del contrato");
    expect(con({ CONCESION_LINEAS: "belgrano,mitre" })).toThrow("lineas: mitre no es de la concesión");
  });

  it("REQ-BIE-005: bienes registra la conciliación de las fotos pendientes, sin reintentos", () => {
    const { tareas } = componerModulos({ configuracion });
    // Contrato 6.3.5: corre cada hora en el minuto 23; la corrida siguiente es el reintento.
    expect(tareas.find((t) => t.nombre === "bienes.conciliar-fotos")).toMatchObject({
      cron: "23 * * * *",
      zonaHoraria: "America/Argentina/Buenos_Aires",
      reintentos: 0,
    });
  });

  it("REQ-BIE-006: bienes registra la conciliación de los PDF del acta del inventario inicial, sin reintentos", () => {
    const { tareas } = componerModulos({ configuracion });
    // Contrato 5.4.2: corre cada hora en el minuto 37; la corrida siguiente es el reintento.
    expect(tareas.find((t) => t.nombre === "bienes.conciliar-pdfs-del-acta")).toMatchObject({
      cron: "37 * * * *",
      zonaHoraria: "America/Argentina/Buenos_Aires",
      reintentos: 0,
    });
  });

  it("REQ-BIE-005: composicion.ts arma un solo almacén de evidencias, el de la configuración, para todas las fábricas", () => {
    const recibidos: Puertos["almacen"][] = [];
    const quePide = (nombre: string): ModuloDelWorker => ({
      nombre,
      tareas: ({ almacen }) => {
        recibidos.push(almacen);
        return [];
      },
    });
    componerModulos({ configuracion, modulos: [quePide("sucesos"), quePide("bienes")] });
    const [deSucesos, deBienes] = recibidos;
    // `consultar` es lo que usa el worker: opcional en el puerto, `crearAlmacen` siempre lo trae.
    expect(typeof deBienes?.consultar).toBe("function");
    expect(deBienes).toBe(deSucesos);
  });

  it("REQ-PLA-011: exportación registra su vencimiento de pedidos siempre y su trabajo solo con su configuración", () => {
    const sinExportacion = componerModulos({ configuracion });
    expect(sinExportacion.tareas.map((t) => t.nombre)).toContain("exportacion.vencer-pedidos");
    expect(sinExportacion.trabajos).toEqual([]);

    const { exportacion } = leerConfiguracionDeExportacion({
      DATABASE_URL_EXPORTACION: "postgres://crm_exportacion:clave@localhost:5432/crm",
      ARCHIVOS_S3_BUCKET: "crm-archivos",
    });
    const conExportacion = componerModulos({
      configuracion,
      exportacion: exportacion && { ...exportacion, disco: { maquina: "worker-1", carpeta: "/datos/worker/id" } },
    });
    expect(conExportacion.trabajos.map((t) => t.nombre)).toEqual(["exportacion.completa"]);
    expect(conExportacion.trabajos[0]?.encoladoPor).toEqual({
      suscriptor: "exportacion.encolar-exportacion-completa",
      tipo: "exportacion.pedido-aprobado",
      version: 1,
    });
    expect(conExportacion.trabajos[0]?.cola).toMatchObject({ politica: "exclusive", vencimientoSegundos: 21_600 });
    expect(conExportacion.tareas.map((t) => t.nombre)).toEqual(sinExportacion.tareas.map((t) => t.nombre));
  });

  it("un trabajo con el nombre de otro módulo o el de una tarea no se registra", () => {
    const trabajo = (nombre: string) => ({
      nombre,
      validar: (payload: unknown) => payload,
      cola: { politica: "exclusive", vencimientoSegundos: 60, reintentos: 0, esperaSegundos: 0 },
      async manejar() {},
    });
    expect(() =>
      componerModulos({ configuracion, modulos: [{ nombre: "peaje", trabajos: () => [trabajo("bienes.x")] }] }),
    ).toThrow("El trabajo bienes.x del módulo peaje tiene que llamarse peaje.<proposito>");
    expect(() =>
      componerModulos({
        configuracion,
        modulos: [{ nombre: "peaje", tareas: () => [tarea("peaje.x")], trabajos: () => [trabajo("peaje.x")] }],
      }),
    ).toThrow("Trabajo repetido: peaje.x");
  });

  it("composicion.ts arma crearConsultasDeRed() una vez y lo pasa a las fábricas que lo piden", () => {
    const recibidos: Puertos[] = [];
    const quePide = (nombre: string): ModuloDelWorker => ({
      nombre,
      suscriptores: (puertos) => {
        recibidos.push(puertos);
        return [];
      },
      tareas: ({ consultasDeRed }) => {
        expect(typeof consultasDeRed.tramo).toBe("function");
        return [];
      },
    });
    componerModulos({ configuracion, modulos: [quePide("sucesos"), quePide("bienes")] });

    expect(recibidos).toHaveLength(2);
    const [deSucesos, deBienes] = recibidos;
    expect(typeof deSucesos?.consultasDeRed.tramo).toBe("function");
    expect(typeof deSucesos?.consultasDeRed.jurisdiccion).toBe("function");
    expect(deBienes?.consultasDeRed).toBe(deSucesos?.consultasDeRed);
    expect(deSucesos?.concesion).toEqual(configuracion.concesion);
  });

  it("los nombres de tarea son únicos entre módulos (validarTareas) y los de suscriptor también", () => {
    expect(() =>
      componerModulos({
        configuracion,
        modulos: [
          { nombre: "peaje", tareas: () => [tarea("peaje.liquidacion")] },
          { nombre: "peaje", tareas: () => [tarea("peaje.liquidacion")] },
        ],
      }),
    ).toThrow("Tarea repetida: peaje.liquidacion");
    expect(() =>
      componerModulos({
        configuracion,
        modulos: [
          { nombre: "bienes", suscriptores: () => [suscriptor("bienes.aviso")] },
          { nombre: "bienes", suscriptores: () => [suscriptor("bienes.aviso")] },
        ],
      }),
    ).toThrow("Suscriptor repetido: bienes.aviso");
  });

  it("una tarea o un suscriptor con el nombre de otro módulo no se registra", () => {
    expect(() =>
      componerModulos({ configuracion, modulos: [{ nombre: "peaje", tareas: () => [tarea("bienes.inventario")] }] }),
    ).toThrow("La tarea bienes.inventario del módulo peaje tiene que llamarse peaje.<proposito>");
    expect(() =>
      componerModulos({ configuracion, modulos: [{ nombre: "bienes", suscriptores: () => [suscriptor("peaje.x")] }] }),
    ).toThrow("El suscriptor peaje.x del módulo bienes tiene que llamarse bienes.<proposito>");
  });

  it("una tarea o un suscriptor que el módulo agregue después a su lista queda registrado sin tocar el worker", () => {
    // Las listas del módulo son las que exporta su `./worker`: se les suma uno como lo haría una tarea siguiente.
    const nuevaTarea = tarea("peaje.liquidacion-mensual");
    const nuevoSuscriptor = suscriptor("bienes.inventario-desde-sucesos");
    const deTareas = tareasDePeaje as TareaProgramada[];
    const deSuscriptores = suscriptoresDeBienes as Suscriptor[];
    deTareas.push(nuevaTarea);
    deSuscriptores.push(nuevoSuscriptor);
    try {
      const { suscriptores, tareas } = componerModulos({ configuracion });
      expect(tareas).toContain(nuevaTarea);
      expect(suscriptores).toContain(nuevoSuscriptor);
    } finally {
      deTareas.splice(deTareas.indexOf(nuevaTarea), 1);
      deSuscriptores.splice(deSuscriptores.indexOf(nuevoSuscriptor), 1);
    }
  });
});

describe("arranque del worker con los módulos compuestos", () => {
  let base: BaseDePrueba | undefined;
  let worker: Worker | undefined;

  afterEach(async () => {
    await worker?.detener();
    await base?.cerrar();
    worker = undefined;
    base = undefined;
  });

  it("programa en pg-boss cada tarea de los módulos y despacha con sus suscriptores", async () => {
    base = await crearBaseDePrueba();
    const compuestos = componerModulos({ configuracion });
    const iniciado: unknown[] = [];
    const log = pino({ level: "info" }, { write: (linea: string) => void iniciado.push(JSON.parse(linea)) });
    worker = crearWorker({
      configuracion: {
        produccion: false,
        databaseUrl: base.url,
        despachoCadaMs: 100,
        sondeoSegundos: 0.5,
        cronSegundos: 1,
        apagadoMaxMs: 10_000,
        nivelDeLog: "info",
      },
      ...compuestos,
      log,
    });
    await worker.iniciar();

    const { rows } = await sql<{ name: string }>`select name from pgboss.schedule order by name`.execute(base.db);
    expect(rows.map((r) => r.name)).toEqual([...TAREAS_DE_LA_ETAPA_1].sort());
    expect(iniciado).toContainEqual(
      expect.objectContaining({ msg: "worker iniciado", suscriptores: 2, tareas: TAREAS_DE_LA_ETAPA_1.length }),
    );
    // Toda tarea registrada se puede encolar a mano (la cola existe con su política singleton).
    for (const nombre of TAREAS_DE_LA_ETAPA_1) await expect(worker.ejecutarAhora(nombre)).resolves.toBeTruthy();
  }, 60_000);

  it("el puerto de red que reciben las fábricas es la implementación real y lee la base del consumidor", async () => {
    base = await crearBaseDePrueba();
    let puertos: Puertos | undefined;
    componerModulos({
      configuracion,
      modulos: [
        {
          nombre: "sucesos",
          tareas: (recibidos) => {
            puertos = recibidos;
            return [];
          },
        },
      ],
    });
    worker = crearWorker({
      configuracion: {
        produccion: false,
        databaseUrl: base.url,
        despachoCadaMs: 100,
        sondeoSegundos: 0.5,
        cronSegundos: 1,
        apagadoMaxMs: 10_000,
        nivelDeLog: "silent",
      },
      log: pino({ level: "silent" }),
    });
    // El arranque migra la base con todos los módulos (red ferroviaria incluida).
    await worker.iniciar();
    await base.db.transaction().execute(async (trx) => {
      await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
      await darDeAltaRamal(trx, { id: "c3", linea: "belgrano", nombre: "Ramal C-3" });
    });

    // Un km sin tramo del anexo I queda fuera de la concesión.
    const ubicacion = await puertos?.consultasDeRed.tramo(base.db, { ramal: "c3", km: 5, fecha: "2027-03-01" });
    expect(ubicacion).toMatchObject({ ramal: "c3", km: 5, dentro: false });
  }, 60_000);
});

describe("revisión de imports del punto de composición del worker (ADR 0009 §2)", () => {
  const carpeta = import.meta.dirname;
  const importsDe = async (archivo: string) =>
    [...(await readFile(path.join(carpeta, archivo), "utf8")).matchAll(/from "(@crm\/[^"]+)"/g)].map((m) => m[1]);

  it("solo composicion.ts arma la implementación de un puerto (`@crm/<módulo>/consultas`)", async () => {
    const archivos = (await readdir(carpeta)).filter((a) => a.endsWith(".ts") && !a.endsWith(".test.ts"));
    for (const archivo of archivos) {
      const deConsultas = (await importsDe(archivo)).filter((i) => i?.endsWith("/consultas"));
      if (archivo === "composicion.ts") expect(deConsultas).toEqual(["@crm/red-ferroviaria/consultas"]);
      else expect(deConsultas, archivo).toEqual([]);
    }
  });

  it("registro.ts usa solo el `./worker` de cada módulo y los tipos de sus contratos", async () => {
    const deModulos = (await importsDe("registro.ts")).filter((i) => ESPERADOS.some((m) => i?.startsWith(`@crm/${m}`)));
    expect(deModulos.length).toBeGreaterThan(0);
    for (const especificador of deModulos) expect(especificador).toMatch(/^@crm\/[a-z-]+\/(worker|contratos)$/);
  });
});
