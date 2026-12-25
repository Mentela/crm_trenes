// El contenido de los documentos del expediente en las exportaciones del módulo (REQ-SUC-016 y REQ-SUC-017; técnico
// 8.4.1.1 y 8.4.2; contrato 7.6.4.2 y 7.6.5.2), en `contenidos_de_documentos.json` con su huella: el de los documentos no
// reservados sale con sus claves y los valores como «[reservado]», y completo con `incluirReservados` en el expediente o
// con el rol de datos reservados en la general (T1-455); el de los reservados (Ley 25.326), solo con `incluirReservados`.
// Sin almacén de archivos: los documentos se cargan sin archivo escaneado.
import { createHash } from "node:crypto";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";

let entorno: Entorno;

const HOY = "2027-07-08T12:00:00-03:00";
const COMISARIA = "Comisaría 5ta de Rosario, sumario 9902";
const HECHO = "Colisión con un vehículo de carga en el paso a nivel";
const RESERVADO = "[reservado]";
const MECANICA = "El camión quedó detenido sobre la vía";

const A = concesionarioDe("exp-doc-a");
const A_RESERVADOS: Usuario = { ...A, id: "u-exp-doc-a-res", roles: ["concesionario", "datos_reservados"] };
const B = concesionarioDe("exp-doc-b");

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const sha256 = (dato: string) => createHash("sha256").update(dato, "utf8").digest("hex");

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

const datosDelSuceso = (km: number) => ({
  linea: "belgrano",
  ramal: "c3",
  km,
  horaSuceso: "2027-07-08T06:00:00-03:00",
  horaConocimiento: "2027-07-08T06:10:00-03:00",
  clase: "accidente",
  categoria: "otros",
  subtipo: "vandalismo_hurto",
  gravedad: "accidente_leve",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 1 },
  conTerceros: true,
  interrumpe: false,
  afectaViaPrincipal: true,
  marcas: { incendio: false, derrame: false, danoAmbiental: false },
  tren: "Tren 2047",
  locomotora: "GT22 9016",
  conductor: { nombre: "Conductor de prueba", legajo: "L-0001" },
  origen: "Tucumán",
  destino: "Rosario",
  magnitud: { vagones: [], detalle: "Colisión" },
  danosViaM: 0,
  clima: "Despejado",
  accesoVehicular: true,
  otrosDatos: "",
});

type Cargado = { id: string; acta: string; denuncia: string };

/** Un suceso con su expediente, un acta conjunta (no reservada) y una denuncia (reservada). */
async function cargar(usuario: Usuario, km: number, hecho: string): Promise<Cargado> {
  const { id } = await ok(pedir(usuario, "POST", "/sucesos", datosDelSuceso(km)), 201);
  await ok(
    pedir(usuario, "POST", `/sucesos/${id}/expediente`, { conOperador: true, conDanos: false, pasoANivel: null }),
    201,
  );
  const acta = await ok(
    pedir(usuario, "POST", `/sucesos/${id}/expediente/documentos`, {
      tipo: "acta_conjunta",
      contenido: { hecho, mecanica: MECANICA, causas: "En investigación" },
    }),
    201,
  );
  const denuncia = await ok(
    pedir(usuario, "POST", `/sucesos/${id}/expediente/documentos`, {
      tipo: "denuncia",
      contenido: { comisaria: COMISARIA, fecha: "2027-07-08", numero: "9902" },
    }),
    201,
  );
  return { id, acta: acta.id, denuncia: denuncia.id };
}

type Contenidos = { archivo: string; versiones: number; huella: string };
type Respuesta = { contenidos?: Contenidos; archivos: { archivo: string; contenido: string }[] };
type VersionExportada = { versionId: string; documentoId: string; numero: number; contenido: Record<string, string> };

/** Las versiones de `contenidos_de_documentos.json`, después de comprobar su huella con la de la respuesta. */
function contenidosDe(respuesta: Respuesta): VersionExportada[] {
  expect(respuesta.contenidos?.archivo).toBe("contenidos_de_documentos.json");
  const archivo = respuesta.archivos.find((a) => a.archivo === respuesta.contenidos?.archivo);
  expect(archivo).toBeDefined();
  expect(respuesta.contenidos?.huella).toBe(sha256(archivo?.contenido ?? ""));
  const versiones = JSON.parse(archivo?.contenido ?? "[]") as VersionExportada[];
  expect(respuesta.contenidos?.versiones).toBe(versiones.length);
  return versiones;
}

const PEDIDO = {
  autoridad: "Junta de Seguridad en el Transporte",
  motivo: "Nota JST 2027-201: investigación del suceso",
  formato: "json",
};

let a1: Cargado;
let a2: Cargado;
let b1: Cargado;

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY), empresaConcesionaria: A.empresa });
  a1 = await cargar(A, 210.5, HECHO);
  a2 = await cargar(A, 215, "Otro hecho de la empresa A");
  b1 = await cargar(B, 220, "Hecho de la empresa B");
}, 120_000);

afterAll(() => entorno?.cerrar());

describe("contenido de los documentos en las exportaciones", () => {
  it("REQ-SUC-017: sin el rol de datos reservados, el expediente lleva las claves del contenido de sus documentos no reservados, con los valores reservados y la huella del archivo, y nada de los reservados", async () => {
    const respuesta = (await ok(pedir(A, "POST", `/sucesos/${a1.id}/exportacion`, PEDIDO))) as Respuesta;
    const versiones = contenidosDe(respuesta);
    expect(versiones).toEqual([
      expect.objectContaining({
        documentoId: a1.acta,
        numero: 1,
        contenido: { hecho: RESERVADO, mecanica: RESERVADO, causas: RESERVADO },
      }),
    ]);
    const todo = respuesta.archivos.map((a) => a.contenido).join("\n");
    expect(todo).not.toContain(HECHO);
    expect(todo).not.toContain(MECANICA);
    expect(todo).not.toContain(COMISARIA);
    expect(todo).not.toContain(a2.acta);
    expect(todo).not.toContain(b1.acta);

    const { rows } = await sql<{ despues: Record<string, unknown> }>`
      select despues from auditoria.registro where recurso = ${`sucesos.suceso/${a1.id}`} and accion = 'exportar'
      order by secuencia`.execute(entorno.db);
    expect(rows.at(-1)?.despues).toMatchObject({ contenidos: { huella: respuesta.contenidos?.huella, versiones: 1 } });
  });

  it("REQ-SUC-017: con el rol de datos reservados, el expediente lleva completo el contenido de sus documentos no reservados y también el de los reservados", async () => {
    const respuesta = (await ok(
      pedir(A_RESERVADOS, "POST", `/sucesos/${a1.id}/exportacion`, { ...PEDIDO, incluirReservados: true }),
    )) as Respuesta;
    const versiones = contenidosDe(respuesta);
    expect(versiones.map((v) => v.documentoId).sort()).toEqual([a1.acta, a1.denuncia].sort());
    expect(versiones.find((v) => v.documentoId === a1.acta)).toMatchObject({
      numero: 1,
      contenido: { hecho: HECHO, mecanica: MECANICA, causas: "En investigación" },
    });
    expect(versiones.find((v) => v.documentoId === a1.denuncia)?.contenido.comisaria).toBe(COMISARIA);
  });

  it("REQ-SUC-016: la exportación del módulo lleva el contenido de los documentos no reservados de su alcance, con su huella: completo con el rol de datos reservados y con los valores reservados sin él", async () => {
    const conRol = (await ok(pedir(A_RESERVADOS, "GET", "/sucesos/exportacion?formato=json"))) as Respuesta;
    const completas = contenidosDe(conRol);
    expect(completas.map((v) => v.documentoId).sort()).toEqual([a1.acta, a2.acta].sort());
    expect(completas.find((v) => v.documentoId === a1.acta)?.contenido.hecho).toBe(HECHO);

    const respuesta = (await ok(pedir(A, "GET", "/sucesos/exportacion?formato=json"))) as Respuesta;
    const versiones = contenidosDe(respuesta);
    expect(versiones.map((v) => v.documentoId).sort()).toEqual([a1.acta, a2.acta].sort());
    for (const v of versiones) {
      expect(v.contenido).toEqual({ hecho: RESERVADO, mecanica: RESERVADO, causas: RESERVADO });
    }
    const todo = respuesta.archivos.map((a) => a.contenido).join("\n");
    expect(todo).not.toContain(HECHO);
    expect(todo).not.toContain(COMISARIA);
    expect(todo).not.toContain(b1.acta);

    const { rows } = await sql<{ despues: Record<string, unknown> }>`
      select despues from auditoria.registro where recurso = 'sucesos.exportacion' and accion = 'exportar'
      order by secuencia`.execute(entorno.db);
    expect(rows.at(-1)?.despues).toMatchObject({ contenidos: { huella: respuesta.contenidos?.huella, versiones: 2 } });
  });
});
