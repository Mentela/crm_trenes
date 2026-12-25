// La auditoría de una exportación hecha con los datos reservados y la de un registro semestral llevan un compromiso
// con sal en vez de las huellas (T1-501; REQ-PLA-003, REQ-SUC-014, REQ-SUC-016 y REQ-SUC-017; contrato 7.6.4.2; Ley
// 25.326, art. 4), contra PostgreSQL y S3 reales (ADR 0006). La API atiende como crm_app.
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { auditar } from "@crm/auditoria";
import { crearDb, crearPool, enTransaccion, exportarEsquemaCompleto, sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { compruebaElCompromiso } from "../dominio/compromisoDeHuellas.ts";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";

const HOY = "2027-09-10T12:00:00-03:00";
const BASE = concesionarioDe("emp-hau");
const A: Usuario = { ...BASE, alcance: { ...BASE.alcance, empresas: SIN_RESTRICCION } };
const A_RESERVADOS: Usuario = { ...A, id: "u-hau-res", roles: ["concesionario", "datos_reservados"] };
const LEGAJO = "LEG-501";
const ES_UNA_HUELLA = /(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/g;
const GENERAL = "sucesos.exportacion";
const TABLA = "huellas_de_la_auditoria";

let entorno: Entorno;
let suceso: string;

type Archivo = { archivo: string; contenido: string; codificacion: "utf8" | "base64" };
type Exportacion = {
  manifiesto: {
    archivos: { archivo: string; huella: string }[];
    tablas: { tabla: string; filas: number; huella: string }[];
    excluidos: { tablas: string[] };
  };
  archivos: Archivo[];
};
type Guardadas = { id: string; recurso: string; sal: string; huellas: Record<string, string>; conservar: string };
type Auditado = Record<string, unknown> & { huellasGuardadas?: { id: string; compromiso: string } };

const sha256 = (dato: string | Uint8Array) => createHash("sha256").update(dato).digest("hex");

async function pedir(usuario: Usuario, metodo: "GET" | "POST", url: string, cuerpo?: unknown, estado = 200) {
  const r = await entorno.pedir(usuario, metodo, url, cuerpo);
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}
const expediente = (usuario: Usuario, incluirReservados: boolean): Promise<Exportacion> =>
  pedir(usuario, "POST", `/sucesos/${suceso}/exportacion`, {
    autoridad: "JST",
    motivo: "Nota JST 2027-501",
    formato: "json",
    incluirReservados,
  });
const general = (usuario: Usuario): Promise<Exportacion> => pedir(usuario, "GET", "/sucesos/exportacion?formato=json");
const emitir = (tipo: "registro_semestral" | "parte_diario", periodo: string) =>
  pedir(
    A,
    "POST",
    "/sucesos/documentos-a-la-cnrt",
    { tipo, linea: "belgrano", periodo, corte: "2027-09-10T11:00:00-03:00" },
    201,
  );

/** El último registro auditado de un recurso. */
async function auditado(recurso: string): Promise<Auditado> {
  const { rows } = await sql<{ despues: Auditado }>`
    select despues from auditoria.registro where recurso = ${recurso} order by secuencia desc limit 1`.execute(
    entorno.db,
  );
  return rows[0]?.despues ?? {};
}

const todas = async () =>
  (
    await sql<Guardadas>`select id, recurso, sal, huellas, conservar_hasta::text as conservar
      from sucesos.huellas_de_la_auditoria order by registrado_en, id`.execute(entorno.db)
  ).rows;

/** La fila que nombra el registro, comprobada con su compromiso, y que en el registro no quede ninguna otra huella. */
async function guardadasDe(registro: Auditado, recurso: string): Promise<Guardadas> {
  const { id = "", compromiso = "" } = registro.huellasGuardadas ?? {};
  expect(id).toMatch(/^hau_/);
  const fila = (await todas()).find((f) => f.id === id) as Guardadas;
  expect(fila).toMatchObject({ recurso, conservar: "2087-02-28", sal: expect.stringMatching(/^[0-9a-f]{64}$/) });
  expect(compruebaElCompromiso(fila, compromiso)).toBe(true);
  // Ley 25.326: ni la sal ni una huella en claro. El que prueba un valor no tiene contra qué comparar.
  for (const oculta of [fila.sal, ...Object.values(fila.huellas)]) {
    expect(JSON.stringify(registro)).not.toContain(oculta);
  }
  return fila;
}

const porNombre = (exportacion: Exportacion) =>
  Object.fromEntries(exportacion.manifiesto.archivos.map(({ archivo, huella }) => [archivo, huella]));

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY), conAlmacen: true, empresaConcesionaria: A.empresa });
  entorno.dependencias.db = entorno.base.dbApp;
  const cargado = await pedir(
    A,
    "POST",
    "/sucesos",
    {
      linea: "belgrano",
      ramal: "c3",
      km: 210.5,
      horaSuceso: "2027-07-08T06:00:00-03:00",
      horaConocimiento: "2027-07-08T06:10:00-03:00",
      clase: "incidente",
      gravedad: "incidente",
      victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
      conTerceros: false,
      interrumpe: false,
      afectaViaPrincipal: true,
      marcas: { incendio: false, derrame: false, danoAmbiental: false },
      tren: "Tren 2045",
      locomotora: "GT22 9015",
      conductor: { legajo: LEGAJO },
      jefeTren: { legajo: "LEG-502" },
      origen: "Tucumán",
      destino: "Rosario",
      magnitud: { vagones: [], detalle: "Señal transpuesta" },
      danosViaM: 0,
      clima: "Despejado",
      accesoVehicular: true,
      otrosDatos: "Sin pérdida de carga",
    },
    201,
  );
  suceso = cargado.id;
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 5, 0, 1]).toString("base64");
  await pedir(
    A,
    "POST",
    `/sucesos/${suceso}/evidencias`,
    {
      archivo: { nombre: "foto.png", tipo: "image/png", contenido: png },
      autor: "usuario:u-emp-hau",
      capturadaEn: "2027-07-08T07:00:00-03:00",
      descripcion: "La señal",
    },
    201,
  );
}, 120_000);

afterAll(() => entorno?.cerrar());

it("REQ-PLA-003: la API de estos tests atiende como crm_app", async () => {
  const { rows } = await sql`select current_user as usuario`.execute(entorno.dependencias.db);
  expect(rows).toEqual([{ usuario: "crm_app" }]);
});

describe("exportaciones hechas con los datos reservados", () => {
  it("REQ-SUC-017: la auditoría del expediente lleva el compromiso y no las huellas; la tabla, la de cada archivo que se entregó", async () => {
    const entregado = await expediente(A_RESERVADOS, true);
    const recurso = `sucesos.suceso/${suceso}`;
    const registro = await auditado(recurso);
    const { huellas } = await guardadasDe(registro, recurso);

    expect(huellas).toEqual(porNombre(entregado));
    // Las de lo que recibió la autoridad, no otras: se recalculan con cada archivo.
    expect(Object.keys(huellas).some((n) => n.endsWith(".png"))).toBe(true);
    expect(Object.keys(huellas)).toEqual(
      expect.arrayContaining(["personas_del_suceso.json", "contenidos_de_documentos.json"]),
    );
    for (const { archivo, contenido, codificacion } of entregado.archivos) {
      if (archivo !== "manifiesto.json") expect(huellas[archivo]).toBe(sha256(Buffer.from(contenido, codificacion)));
    }
    // Lo demás que decía sigue en claro: qué salió, cuántas filas y qué archivos.
    expect(registro).toMatchObject({
      incluyeReservados: true,
      formato: "json",
      tablas: expect.arrayContaining([{ tabla: "personas_del_suceso", filas: 2 }]),
      contenidos: { archivo: "contenidos_de_documentos.json", versiones: 0 },
    });
    expect(registro.archivos).toEqual(entregado.manifiesto.archivos.map(({ archivo }) => ({ archivo })));
    expect(JSON.stringify(registro).match(ES_UNA_HUELLA)).toEqual([registro.huellasGuardadas?.compromiso]);
  });

  it("REQ-PLA-003: si cambia una huella guardada, el compromiso de la auditoría deja de comprobarse", async () => {
    await expediente(A_RESERVADOS, true);
    const recurso = `sucesos.suceso/${suceso}`;
    const registro = await auditado(recurso);
    const fila = await guardadasDe(registro, recurso);
    const compromiso = registro.huellasGuardadas?.compromiso ?? "";
    for (const nombre of Object.keys(fila.huellas)) {
      const cambiada = { ...fila, huellas: { ...fila.huellas, [nombre]: sha256("otro contenido") } };
      expect(compruebaElCompromiso(cambiada, compromiso), nombre).toBe(false);
    }
  });

  it("REQ-SUC-016: la exportación general hecha con el rol de datos reservados, también", async () => {
    const entregado = await general(A_RESERVADOS);
    const registro = await auditado(GENERAL);
    const { huellas } = await guardadasDe(registro, GENERAL);
    expect(huellas).toEqual(porNombre(entregado));
    expect(registro).toMatchObject({ textosLibres: "completos", incluyeReservados: false });
    expect(JSON.stringify(registro).match(ES_UNA_HUELLA)).toEqual([registro.huellasGuardadas?.compromiso]);
  });

  it("REQ-PLA-003: dos entregas llevan sales distintas: el compromiso no dice si se entregó lo mismo", async () => {
    const recurso = `sucesos.suceso/${suceso}`;
    await expediente(A_RESERVADOS, true);
    const uno = await auditado(recurso);
    await expediente(A_RESERVADOS, true);
    const otro = await auditado(recurso);
    const [a, b] = [await guardadasDe(uno, recurso), await guardadasDe(otro, recurso)];
    expect(a.id).not.toBe(b.id);
    expect(a.sal).not.toBe(b.sal);
    // La misma huella en las dos filas (la foto no cambia), y nada en la auditoría que lo muestre.
    const foto = Object.keys(a.huellas).find((n) => n.endsWith(".png")) ?? "";
    expect(b.huellas[foto]).toBe(a.huellas[foto]);
    expect(uno.huellasGuardadas?.compromiso).not.toBe(otro.huellasGuardadas?.compromiso);
  });

  it("REQ-PLA-003: si la auditoría falla, tampoco queda la fila con las huellas", async () => {
    const antes = await todas();
    await sql`create function auditoria.fallar_para_la_prueba() returns trigger language plpgsql as
      $$ begin raise exception 'falla provocada'; end $$`.execute(entorno.db);
    await sql`create trigger fallar_para_la_prueba before insert on auditoria.registro
      for each row execute function auditoria.fallar_para_la_prueba()`.execute(entorno.db);
    try {
      await pedir(A_RESERVADOS, "GET", "/sucesos/exportacion?formato=json", undefined, 500);
    } finally {
      await sql`drop trigger fallar_para_la_prueba on auditoria.registro`.execute(entorno.db);
      await sql`drop function auditoria.fallar_para_la_prueba()`.execute(entorno.db);
    }
    expect(await todas()).toEqual(antes);
  });
});

describe("lo que se exporta sin los datos reservados", () => {
  it("REQ-SUC-017: la auditoría sigue llevando la huella de cada archivo, que no tiene datos reservados, y no guarda ninguna fila", async () => {
    const antes = await todas();
    for (const [entregado, recurso] of [
      [await expediente(A, false), `sucesos.suceso/${suceso}`],
      [await general(A), GENERAL],
    ] as const) {
      const registro = await auditado(recurso);
      expect(registro).not.toHaveProperty("huellasGuardadas");
      expect(registro.archivos).toEqual(
        entregado.manifiesto.archivos.map(({ archivo, huella }) => ({ archivo, huella })),
      );
    }
    expect(await todas()).toEqual(antes);
  });

  it("REQ-PLA-003: ni la sal ni las huellas de una entrega con los reservados salen por las exportaciones del módulo, y sin los reservados la tabla tampoco", async () => {
    await expediente(A_RESERVADOS, true);
    const recurso = `sucesos.suceso/${suceso}`;
    const { sal, huellas } = await guardadasDe(await auditado(recurso), recurso);
    // Las que están solo por los reservados: las de lo que no cambia sin ellos no dicen nada.
    const sinReservados = await expediente(A, false);
    const publicas = new Set(Object.values(porNombre(sinReservados)));
    const reservadas = Object.values(huellas).filter((h) => !publicas.has(h));
    expect(reservadas.length).toBeGreaterThan(0);

    for (const exportacion of [sinReservados, await expediente(A_RESERVADOS, false), await general(A)]) {
      const todo = JSON.stringify(exportacion);
      for (const oculta of [sal, ...reservadas]) expect(todo).not.toContain(oculta);
      expect(exportacion.archivos.map((a) => a.archivo)).not.toContain(`${TABLA}.json`);
      expect(exportacion.manifiesto.excluidos.tablas).toContain(TABLA);
    }
    // Con los reservados tampoco: qué se le entregó a otra autoridad no es del expediente.
    for (const exportacion of [await expediente(A_RESERVADOS, true), await general(A_RESERVADOS)]) {
      expect(JSON.stringify(exportacion)).not.toContain(sal);
      const tabla = exportacion.manifiesto.tablas.find((t) => t.tabla === TABLA);
      expect(tabla?.filas ?? 0).toBe(0);
    }
  });
});

describe("documentos para la CNRT", () => {
  const deLosDatos = async (id: string) =>
    (
      await sql<{ huella: string }>`select huella_datos as huella from informes.emitidos where id = ${id}`.execute(
        entorno.db,
      )
    ).rows[0]?.huella ?? "";

  it("REQ-SUC-014: la auditoría del registro semestral lleva un compromiso con la huella de sus datos, y la del PDF que se manda sigue en claro", async () => {
    const documento = await emitir("registro_semestral", "1");
    const recurso = `sucesos.documento-a-la-cnrt/${documento.id}`;
    const registro = await auditado(recurso);
    const huellaDatos = await deLosDatos(documento.id);
    expect(huellaDatos).toMatch(/^[0-9a-f]{64}$/);
    expect((await guardadasDe(registro, recurso)).huellas).toEqual({ datos: huellaDatos });
    expect(registro).not.toHaveProperty("huellaDatos");
    expect(registro).toMatchObject({ huella: documento.huella, textosReservados: 0, sucesos: 1 });
    const [evento] = await entorno.eventos("sucesos.documento-para-la-cnrt-emitido", "documentoId", documento.id);
    expect(evento).toMatchObject({ huella: documento.huella });
    expect(JSON.stringify(evento)).not.toContain(huellaDatos);
  });

  it("REQ-SUC-018: la del parte diario, que no lleva textos escritos a mano, sigue en claro", async () => {
    const antes = await todas();
    const documento = await emitir("parte_diario", "2027-09-09");
    const registro = await auditado(`sucesos.documento-a-la-cnrt/${documento.id}`);
    expect(registro).toMatchObject({ huella: documento.huella, huellaDatos: await deLosDatos(documento.id) });
    expect(await todas()).toEqual(antes);
  });
});

it("REQ-PLA-003: la exportación final del esquema, con la credencial del worker, no lleva la sal ni las huellas sin los reservados, y con ellos sí", async () => {
  await expediente(A_RESERVADOS, true);
  const recurso = `sucesos.suceso/${suceso}`;
  const { id, sal, huellas } = await guardadasDe(await auditado(recurso), recurso);
  const deLaTabla = huellas["personas_del_suceso.json"] ?? "";
  expect(deLaTabla).toMatch(/^[0-9a-f]{64}$/);
  const lectura = crearPool({ url: entorno.base.urlExportacion });
  const carpeta = await mkdtemp(path.join(tmpdir(), "crm-hau-"));
  try {
    for (const incluirReservados of [false, true]) {
      let todo = "";
      let registros = "";
      for (const esquema of ["sucesos", "auditoria"]) {
        const destino = path.join(carpeta, `${esquema}-${incluirReservados}`);
        const manifiesto = await exportarEsquemaCompleto(crearDb(lectura), { esquema, destino, incluirReservados });
        for (const { archivo } of manifiesto.tablas) todo += await readFile(path.join(destino, archivo), "utf8");
        if (esquema === "auditoria") registros = await readFile(path.join(destino, "registro.csv"), "utf8");
        else expect(manifiesto.excluidos.tablas.includes(TABLA)).toBe(!incluirReservados);
      }
      expect(todo.includes(sal)).toBe(incluirReservados);
      expect(todo.includes(deLaTabla)).toBe(incluirReservados);
      // La auditoría, que sale entera en las dos, nombra la fila y no la muestra.
      expect(registros).toContain(id);
      expect(registros).not.toContain(sal);
      expect(registros).not.toContain(deLaTabla);
    }
  } finally {
    await lectura.end();
    await rm(carpeta, { recursive: true, force: true });
  }
});

it("REQ-PLA-003: la consulta de SPEC.md comprueba en la base cada registro con compromiso, y los de antes, con las huellas en claro, se siguen leyendo", async () => {
  const spec = await readFile(path.join(import.meta.dirname, "../../SPEC.md"), "utf8");
  const consulta = /## Huellas que la auditoría compromete con sal[\s\S]*?```sql\n([\s\S]*?)```/.exec(spec)?.[1] ?? "";
  const leer = async (recurso: string) => {
    const { rows } = await sql
      .raw<{ huellas: Record<string, string>; coincide: boolean | null }>(
        consulta.replace("sucesos.suceso/suc_…", recurso),
      )
      .execute(entorno.db);
    return rows.map(({ huellas, coincide }) => ({ huellas, coincide }));
  };
  // Como los dejaba el módulo antes de T1-501.
  const huella = "a".repeat(64);
  const deAntes = { incluyeReservados: true, archivos: [{ archivo: "sucesos.csv", huella }] };
  const comun = { actor: "usuario:so", recurso: "sucesos.suceso/de-antes" };
  await enTransaccion(entorno.db, async (trx) => {
    await auditar<TablasDeSucesos>(trx, { ...comun, accion: "exportar", despues: deAntes });
    await auditar<TablasDeSucesos>(trx, { ...comun, accion: "emitir", despues: { huellaDatos: huella } });
  });
  expect(await leer(comun.recurso)).toEqual([
    { huellas: { "sucesos.csv": huella }, coincide: null },
    { huellas: { datos: huella }, coincide: null },
  ]);

  const conReservados = porNombre(await expediente(A_RESERVADOS, true));
  const sinReservados = porNombre(await expediente(A, false));
  expect((await leer(`sucesos.suceso/${suceso}`)).slice(-2)).toEqual([
    { huellas: conReservados, coincide: true },
    { huellas: sinReservados, coincide: null },
  ]);

  // Con compromiso, nulo no vale: si la fila falta, o no es la que se comprometió, la consulta tiene que decirlo.
  await expediente(A_RESERVADOS, true);
  const { huellasGuardadas } = await auditado(`sucesos.suceso/${suceso}`);
  const alterados = { ...comun, recurso: "sucesos.suceso/alterados", accion: "exportar" };
  await enTransaccion(entorno.db, async (trx) => {
    for (const cambio of [{ id: "hau_no-existe" }, { compromiso: huella }, {}]) {
      const despues = { archivos: [{ archivo: "sucesos.csv" }], huellasGuardadas: { ...huellasGuardadas, ...cambio } };
      await auditar<TablasDeSucesos>(trx, { ...alterados, despues });
    }
  });
  expect((await leer(alterados.recurso)).map((r) => r.coincide)).toEqual([false, false, true]);
});
