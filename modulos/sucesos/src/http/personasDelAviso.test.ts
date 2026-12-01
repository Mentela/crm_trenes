// El conductor y el jefe de tren del aviso (T1-173): la pantalla del aviso nuevo manda `null` cuando el campo queda
// vacío, y la API lo acepta igual que si no viniera. Contra PostgreSQL real (ADR 0006) con `fastify.inject`; cada
// escenario usa su propia empresa.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";
import { cuerpoDelAviso, formularioInicial } from "../web/modelo.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo("2027-06-15T12:00:00-03:00") });
});

afterAll(() => entorno?.cerrar());

const SUCESOS = "/sucesos";
const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);

/** Un aviso con los once datos completos salvo el conductor y el jefe de tren, que se agregan en cada escenario. */
const aviso = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 138.42,
  horaSuceso: "2027-04-10T08:15:00-03:00",
  horaConocimiento: "2027-04-10T08:20:00-03:00",
  clase: "incidente",
  gravedad: "incidente",
  interrumpe: false,
  afectaViaPrincipal: true,
  tren: "Tren 2045",
  locomotora: "GT22 9015",
  origen: "Tucumán",
  destino: "Rosario",
  magnitud: { vagones: [], detalle: "Sin vagones afectados" },
  danosViaM: 0,
  clima: "Despejado",
  accesoVehicular: true,
  otrosDatos: "Sin pérdida de carga",
  ...cambios,
});

async function personasDe(sucesoId: string) {
  const { rows } = await sql<{ rol: string }>`
    select rol from sucesos.personas_del_suceso where suceso_id = ${sucesoId} order by rol`.execute(entorno.db);
  return rows.map((r) => r.rol);
}

async function alta(usuario: Usuario, cuerpo: Record<string, unknown>) {
  const respuesta = await pedir(usuario, "POST", SUCESOS, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

describe("conductor y jefe de tren en el alta", () => {
  it("REQ-SUC-001: con conductor y jefe de tren null responde 201, no guarda personas y el dato queda faltante, igual que si se omiten", async () => {
    const usuario = concesionarioDe("emp-t1173-nulo");
    const conNulos = await alta(usuario, aviso({ conductor: null, jefeTren: null }));
    const sinEllos = await alta(usuario, aviso());

    // Contrato 24.3.1 (dato 3 de los once): el conductor y el jefe de tren faltan, con null o sin el campo.
    expect(conNulos.datosFaltantes).toEqual(["conductor"]);
    expect(sinEllos.datosFaltantes).toEqual(["conductor"]);
    // Ley 25.326: no se guarda ninguna fila de persona reservada.
    expect(await personasDe(conNulos.id)).toEqual([]);
    expect(await personasDe(sinEllos.id)).toEqual([]);
  });

  it("REQ-SUC-001: el aviso con conductor y jefe de tren null no pasa a «informado» mientras falte el dato sin «no aplica»", async () => {
    const usuario = concesionarioDe("emp-t1173-informe");
    const suceso = await alta(usuario, aviso({ conductor: null, jefeTren: null }));

    // Anexo IV 5.2: el faltante tiene multa; no se informa hasta completarlo o marcarlo «no aplica» con fundamento.
    const informe = await pedir(usuario, "POST", `${SUCESOS}/${suceso.id}/informar`, { version: 1 });
    expect(informe.statusCode).toBe(422);
    expect(informe.json().codigo).toBe("datos-faltantes");
    expect(informe.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["conductor"]);

    const conFundamento = await pedir(usuario, "PATCH", `${SUCESOS}/${suceso.id}`, {
      version: 1,
      conductor: null,
      jefeTren: null,
      noAplica: [{ dato: "conductor", fundamento: "Máquina de maniobras sin jefe de tren; conductor por identificar" }],
    });
    expect(conFundamento.statusCode, conFundamento.body).toBe(200);
    expect(conFundamento.json().datosFaltantes).toEqual([]);
    const informado = await pedir(usuario, "POST", `${SUCESOS}/${suceso.id}/informar`, { version: 2 });
    expect(informado.statusCode, informado.body).toBe(200);
    expect(informado.json().estado).toBe("informado");
  });

  it("REQ-SUC-001: con conductor y jefe de tren como objeto los sigue guardando en la tabla reservada", async () => {
    const usuario = concesionarioDe("emp-t1173-objeto");
    const suceso = await alta(
      usuario,
      aviso({ conductor: { nombre: "Juan Pérez", legajo: "L-1234" }, jefeTren: { nombre: "Ana Gómez", legajo: null } }),
    );
    expect(suceso.datosFaltantes).toEqual([]);
    expect(await personasDe(suceso.id)).toEqual(["conductor", "jefe_tren"]);
    expect(JSON.stringify(suceso)).not.toContain("Juan Pérez");
  });

  it("REQ-SUC-001: una persona que no es objeto ni null sigue dando 400", async () => {
    const usuario = concesionarioDe("emp-t1173-tipo");
    for (const persona of ["Juan Pérez", 7, true, ["Juan Pérez"]]) {
      for (const campo of ["conductor", "jefeTren"]) {
        const respuesta = await pedir(usuario, "POST", SUCESOS, aviso({ [campo]: persona }));
        expect(respuesta.statusCode, `${campo}: ${JSON.stringify(persona)}`).toBe(400);
        expect(respuesta.json().errores).toEqual([expect.objectContaining({ campo: `/${campo}` })]);
      }
    }
    const { rows } = await sql`
      select count(*)::int as n from sucesos.sucesos where empresa_id = 'emp-t1173-tipo'`.execute(entorno.db);
    expect(rows).toEqual([{ n: 0 }]);
  });

  it("REQ-SUC-001: el objeto sigue cerrado: una propiedad extra de la persona no llega a guardarse", async () => {
    // Fastify valida con `removeAdditional`: lo que el esquema no declara se descarta antes del caso de uso (como la
    // `empresaId` del cuerpo). `additionalProperties: false` sigue en el objeto, así que el documento no entra.
    const usuario = concesionarioDe("emp-t1173-extra");
    const suceso = await alta(
      usuario,
      aviso({
        conductor: { nombre: "Juan Pérez", documento: "20111222" },
        jefeTren: { legajo: "L-5678", contacto: "x" },
      }),
    );
    const { rows } = await sql<{ rol: string; nombre: string | null; legajo: string | null; documento: string | null }>`
      select rol, nombre, legajo, documento, contacto from sucesos.personas_del_suceso
      where suceso_id = ${suceso.id} order by rol`.execute(entorno.db);
    expect(rows).toEqual([
      { rol: "conductor", nombre: "Juan Pérez", legajo: null, documento: null, contacto: null },
      { rol: "jefe_tren", nombre: null, legajo: "L-5678", documento: null, contacto: null },
    ]);
  });
});

describe("conductor y jefe de tren en la edición", () => {
  it("REQ-SUC-001: null en la edición vale lo mismo que ausente: no borra la persona cargada ni da 400", async () => {
    const usuario = concesionarioDe("emp-t1173-edicion");
    const suceso = await alta(usuario, aviso({ conductor: { nombre: "Juan Pérez" }, jefeTren: { legajo: "L-5678" } }));
    const editado = await pedir(usuario, "PATCH", `${SUCESOS}/${suceso.id}`, {
      version: 1,
      conductor: null,
      jefeTren: null,
      clima: "Lluvia",
    });
    expect(editado.statusCode, editado.body).toBe(200);
    expect(editado.json().datosFaltantes).toEqual([]);
    expect(await personasDe(suceso.id)).toEqual(["conductor", "jefe_tren"]);
  });
});

describe("la pantalla del aviso nuevo y la API no divergen", () => {
  it("REQ-SUC-001: el cuerpo que arma la pantalla con el conductor y el jefe de tren vacíos pasa el esquema del alta", async () => {
    const usuario = concesionarioDe("emp-t1173-pantalla");
    const formulario = {
      ...formularioInicial({ ahora: new Date("2027-04-10T11:20:00Z"), linea: "belgrano", ramal: "c3" }),
      km: "138,420",
      horaSuceso: "2027-04-10T08:15",
      clase: "incidente",
      gravedad: "incidente",
    } as const;
    const cuerpo = cuerpoDelAviso(formulario);
    expect(cuerpo.conductor).toBeNull();
    expect(cuerpo.jefeTren).toBeNull();

    const suceso = await alta(usuario, cuerpo);
    expect(suceso.datosFaltantes).toContain("conductor");
    expect(await personasDe(suceso.id)).toEqual([]);

    const conPersonas = await alta(
      usuario,
      cuerpoDelAviso({ ...formulario, conductor: "Juan Pérez", jefeTren: "Ana" }),
    );
    expect(conPersonas.datosFaltantes).not.toContain("conductor");
    expect(await personasDe(conPersonas.id)).toEqual(["conductor", "jefe_tren"]);
  });
});

describe("contrato publicado", () => {
  it("REQ-SUC-001: el OpenAPI declara el conductor y el jefe de tren como objeto cerrado o null en el alta y la edición", async () => {
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { requestBody: { content: Record<string, { schema: unknown }> } }>>;
    };
    for (const [ruta, metodo] of [
      ["/sucesos", "post"],
      ["/sucesos/{id}", "patch"],
    ] as const) {
      const esquema = documento.paths[ruta]?.[metodo]?.requestBody.content["application/json"]?.schema as {
        properties: Record<string, { type: unknown; additionalProperties: unknown }>;
      };
      for (const campo of ["conductor", "jefeTren"]) {
        expect(esquema.properties[campo]?.type, `${metodo} ${ruta} ${campo}`).toEqual(["object", "null"]);
        expect(esquema.properties[campo]?.additionalProperties).toBe(false);
      }
    }
  });
});
