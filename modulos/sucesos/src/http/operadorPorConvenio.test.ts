// Un convenio de pasajeros cuenta como operador al presentar el expediente y al cerrar el suceso (T1-405; REQ-SUC-012 y
// REQ-SUC-028; técnico 8.3.6; SO-001 IV.4.5): por la API y como `crm_app` (ADR 0011), contra PostgreSQL real (ADR 0006).
// La investigación, el tablero y el filtro están en `situacionDeInvestigacion.test.ts`.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { conCargos } from "@crm/identidad/pruebas";
import { relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, expect, it } from "vitest";
import { concesionarioDe, type Entorno, operadorDe, prepararEntorno } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo("2027-07-08T12:00:00-03:00") });
  entorno.dependencias.db = entorno.base.dbApp;
}, 120_000);

afterAll(() => entorno?.cerrar());

const OPERADOR = conCargos(operadorDe("op-convenio"), { cargo: "responsable_operador" });
const DEL_OPERADOR = ["acta_conjunta", "informe_conjunto_final"];

const concesionario = (empresa: string) =>
  conCargos(concesionarioDe(empresa), { cargo: "referente_so" }, { cargo: "responsable_concesionario" });

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

/** El 422 con el código pedido: qué documentos faltan y cómo lo dice. */
async function rechazo(respuesta: Promise<LightMyRequestResponse>, codigo: string) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(422);
  const { codigo: recibido, errores } = r.json() as { codigo: string; errores: { campo: string; mensaje: string }[] };
  expect(recibido).toBe(codigo);
  return { campos: errores.map((e) => e.campo), mensajes: errores.map((e) => e.mensaje) };
}

/** Un incidente normalizado, con su informe interno firmado y el expediente «sin operador» completo, sin presentar. */
async function suceso(usuario: Usuario): Promise<string> {
  const { id } = await ok(
    pedir(usuario, "POST", "/sucesos", {
      linea: "belgrano",
      ramal: "c3",
      km: 210.5,
      horaSuceso: "2027-07-06T10:00:00-03:00",
      horaConocimiento: "2027-07-06T10:10:00-03:00",
      clase: "incidente",
      gravedad: "incidente",
      victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
      conTerceros: false,
      interrumpe: false,
      afectaViaPrincipal: true,
      marcas: { incendio: false, derrame: false, danoAmbiental: false },
      tren: "Tren 2045",
      locomotora: "GT22 9015",
      conductor: { legajo: "L-1234" },
      jefeTren: { legajo: "L-5678" },
      origen: "Tucumán",
      destino: "Rosario",
      magnitud: { vagones: [], detalle: "Señal transpuesta" },
      danosViaM: 0,
      clima: "Despejado",
      accesoVehicular: true,
      otrosDatos: "Sin pérdida de carga",
    }),
    201,
  );
  const { version } = await ok(pedir(usuario, "POST", `/sucesos/${id}/informar`, { version: 1 }));
  await ok(
    pedir(usuario, "POST", `/sucesos/${id}/normalizacion`, { normalizadoEn: "2027-07-06T11:00:00-03:00", version }),
    201,
  );
  const informe = await ok(
    pedir(usuario, "POST", `/sucesos/${id}/investigacion`, {
      causas: ["Lámpara quemada"],
      fundamentoSinMedidas: "La lámpara ya se reemplazó",
    }),
    201,
  );
  await ok(pedir(usuario, "POST", `/sucesos/investigaciones/${informe.id}/firma`, { version: 1 }));
  await ok(
    pedir(usuario, "POST", `/sucesos/${id}/expediente`, { conOperador: false, conDanos: false, pasoANivel: null }),
    201,
  );
  await documento(usuario, id, "informe_incidente", {}, [[usuario, "referente_so"]]);
  return id;
}

async function documento(
  usuario: Usuario,
  id: string,
  tipo: string,
  contenido: Record<string, string>,
  firmas: [Usuario, string][],
) {
  const { id: documentoId } = await ok(
    pedir(usuario, "POST", `/sucesos/${id}/expediente/documentos`, { tipo, contenido }),
    201,
  );
  for (const [quien, firmante] of firmas) {
    await ok(pedir(quien, "POST", `/sucesos/documentos/${documentoId}/firmas`, { firmante, version: 1 }), 201);
  }
}

const vincular = (usuario: Usuario, id: string) =>
  ok(
    pedir(usuario, "POST", `/sucesos/${id}/convenio-de-pasajeros`, {
      convenio: "acuerdo-marco-sofse-2014",
      tren: "Tren 301",
    }),
    201,
  );

const leer = (usuario: Usuario, id: string) => ok(pedir(usuario, "GET", `/sucesos/${id}`));

const presentar = async (usuario: Usuario, id: string) => {
  const { version } = await ok(pedir(usuario, "GET", `/sucesos/${id}/expediente`));
  return pedir(usuario, "POST", `/sucesos/${id}/expediente/presentar`, { version });
};

const cerrar = async (usuario: Usuario, id: string) =>
  pedir(usuario, "POST", `/sucesos/${id}/cierre`, { version: (await leer(usuario, id)).version });

it("REQ-SUC-012: la API de estos tests atiende como crm_app", async () => {
  const { rows } = await sql`select current_user as usuario`.execute(entorno.dependencias.db);
  expect(rows).toEqual([{ usuario: "crm_app" }]);
});

it("REQ-SUC-012, REQ-SUC-028: un suceso vinculado a un convenio, con el expediente «sin operador», no se cierra sin el informe conjunto", async () => {
  const usuario = concesionario("emp-cvo-cierre");
  const id = await suceso(usuario);
  await ok(presentar(usuario, id));
  await vincular(usuario, id);

  const { campos, mensajes } = await rechazo(cerrar(usuario, id), "suceso-no-se-cierra");
  expect(campos).toEqual(DEL_OPERADOR);
  for (const mensaje of mensajes) expect(mensaje).toMatch(/vinculado a un convenio de pasajeros$/);
  expect((await leer(usuario, id)).estado).toBe("normalizado");
});

it("REQ-SUC-009: sin convenio y con el expediente «sin operador», el suceso se cierra como antes", async () => {
  const usuario = concesionario("emp-cvo-sin");
  const id = await suceso(usuario);
  await ok(presentar(usuario, id));
  await ok(cerrar(usuario, id));
  expect(await leer(usuario, id)).toMatchObject({ estado: "cerrado", investigacion: "concluida" });
});

it("REQ-SUC-011, REQ-SUC-012, REQ-SUC-028: el expediente «sin operador» de un suceso vinculado no se presenta; con el operador y los dos documentos conjuntos, se presenta y se cierra", async () => {
  const usuario = concesionario("emp-cvo-camino");
  const id = await suceso(usuario);
  expect((await ok(pedir(usuario, "GET", `/sucesos/${id}/expediente`))).completo).toBe(true);
  await vincular(usuario, id);

  // Lo presentado no cambia: presentado «sin operador», nadie podría firmar por el operador y no se cerraría más.
  const expediente = await ok(pedir(usuario, "GET", `/sucesos/${id}/expediente`));
  expect(expediente).toMatchObject({ conOperador: false, completo: false });
  expect((await rechazo(presentar(usuario, id), "expediente-incompleto")).campos).toEqual(["acta_conjunta"]);

  await ok(
    pedir(usuario, "PATCH", `/sucesos/${id}/expediente`, {
      version: expediente.version,
      conOperador: true,
      empresaOperadora: OPERADOR.empresa,
    }),
  );
  const partes: [Usuario, string][] = [
    [usuario, "concesionario"],
    [OPERADOR, "operador"],
  ];
  const causas = "Lámpara quemada";
  await documento(usuario, id, "acta_conjunta", { hecho: "Señal transpuesta", mecanica: "Frenado", causas }, partes);
  await ok(presentar(usuario, id));

  expect((await rechazo(cerrar(usuario, id), "suceso-no-se-cierra")).campos).toEqual(["informe_conjunto_final"]);
  const conjunto = { causas, responsables: "Vía y Obras", medidas: "Reemplazo" };
  await documento(usuario, id, "informe_conjunto_final", conjunto, partes);
  await ok(cerrar(usuario, id));
  // El cierre no exige haberlo presentado a la CNRT (decisión del 2026-12-24): la investigación sigue en curso.
  expect(await leer(usuario, id)).toMatchObject({ estado: "cerrado", investigacion: "en_curso" });
});

it("REQ-SUC-012, REQ-SUC-028: un suceso ya cerrado que tiene un convenio sigue cerrado, sin cambios, y muestra la investigación en curso", async () => {
  const usuario = concesionario("emp-cvo-cerrado");
  const id = await suceso(usuario);
  await ok(presentar(usuario, id));
  await ok(cerrar(usuario, id));
  const antes = await leer(usuario, id);
  await vincular(usuario, id);
  expect(await leer(usuario, id)).toEqual({ ...antes, investigacion: "en_curso" });
  const { sucesos } = await ok(pedir(usuario, "GET", "/sucesos?estado=cerrado&investigacion=en_curso"));
  expect(sucesos.map((s: { id: string }) => s.id)).toEqual([id]);
});
