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

// T1-178: `""`, `0` y `false` en el conductor o el jefe de tren se aceptan como `null` (la coerción de ajv de `apps/api`,
// `coerceTypes: "array"`), con el mismo efecto que `null` o que no mandarlo, en el alta y en la edición. Comportamiento
// elegido y fijado acá; el porqué está en la tarea y en el comentario de `persona` (`esquemasDeSucesos.ts`). Con
// `"array"` ajv también desenvuelve el arreglo de un elemento: `[""]`, `[0]` y `[false]` valen `null` igual.
const VACIOS_QUE_VALEN_NULL = ["", 0, false, [""], [0], [false]] as const;
const CAMPOS_DE_PERSONA = ["conductor", "jefeTren"] as const;

describe("conductor y jefe de tren vacíos, 0 o false", () => {
  it('REQ-SUC-001: en el alta, "", 0 y false en el conductor o el jefe de tren responden 201 como null: no guardan persona y el dato queda faltante', async () => {
    const usuario = concesionarioDe("emp-t1178-alta");
    for (const valor of VACIOS_QUE_VALEN_NULL) {
      for (const campo of CAMPOS_DE_PERSONA) {
        const otro = campo === "conductor" ? "jefeTren" : "conductor";
        const etiqueta = `${campo}: ${JSON.stringify(valor)}`;
        // Solo ese campo vacío y el otro tampoco cargado: el dato 3 de los once falta (contrato 24.3.1).
        const respuesta = await pedir(usuario, "POST", SUCESOS, aviso({ [campo]: valor, [otro]: null }));
        expect(respuesta.statusCode, `${etiqueta} ${respuesta.body}`).toBe(201);
        expect(respuesta.json().datosFaltantes, etiqueta).toEqual(["conductor"]);
        // Ley 25.326: ninguna fila de persona reservada.
        expect(await personasDe(respuesta.json().id), etiqueta).toEqual([]);
      }
    }
    // Los dos a la vez, también como null.
    for (const valor of VACIOS_QUE_VALEN_NULL) {
      const suceso = await alta(usuario, aviso({ conductor: valor, jefeTren: valor }));
      expect(suceso.datosFaltantes).toEqual(["conductor"]);
      expect(await personasDe(suceso.id)).toEqual([]);
    }
  });

  it('REQ-SUC-001: en el alta, "", 0 o false en uno con el otro cargado: se guarda solo el cargado y el dato sigue faltante', async () => {
    const usuario = concesionarioDe("emp-t1178-mixto");
    for (const valor of VACIOS_QUE_VALEN_NULL) {
      const conConductor = await alta(usuario, aviso({ conductor: { nombre: "Juan Pérez" }, jefeTren: valor }));
      // Contrato 24.3.1 (dato 3): hacen falta los dos; el vacío cuenta como no cargado.
      expect(conConductor.datosFaltantes).toEqual(["conductor"]);
      expect(await personasDe(conConductor.id)).toEqual(["conductor"]);

      const conJefe = await alta(usuario, aviso({ conductor: valor, jefeTren: { legajo: "L-5678" } }));
      expect(conJefe.datosFaltantes).toEqual(["conductor"]);
      expect(await personasDe(conJefe.id)).toEqual(["jefe_tren"]);
    }
  });

  it('REQ-SUC-001: en la edición, "", 0 y false valen null: responden 200 y no borran la persona cargada', async () => {
    const usuario = concesionarioDe("emp-t1178-edicion");
    for (const valor of VACIOS_QUE_VALEN_NULL) {
      for (const campo of CAMPOS_DE_PERSONA) {
        const etiqueta = `${campo}: ${JSON.stringify(valor)}`;
        const suceso = await alta(
          usuario,
          aviso({ conductor: { nombre: "Juan Pérez" }, jefeTren: { legajo: "L-5678" } }),
        );
        const editado = await pedir(usuario, "PATCH", `${SUCESOS}/${suceso.id}`, {
          version: 1,
          [campo]: valor,
          clima: "Lluvia",
        });
        expect(editado.statusCode, `${etiqueta} ${editado.body}`).toBe(200);
        expect(editado.json().datosFaltantes, etiqueta).toEqual([]);
        // Ley 25.326: las filas reservadas siguen, con lo que se cargó en el alta.
        const { rows } = await sql<{ rol: string; nombre: string | null; legajo: string | null }>`
          select rol, nombre, legajo from sucesos.personas_del_suceso
          where suceso_id = ${suceso.id} order by rol`.execute(entorno.db);
        expect(rows, etiqueta).toEqual([
          { rol: "conductor", nombre: "Juan Pérez", legajo: null },
          { rol: "jefe_tren", nombre: null, legajo: "L-5678" },
        ]);
      }
    }
  });

  it('REQ-SUC-001: en la edición de un aviso sin persona, "", 0 y false no la cargan: el dato sigue faltante y no se informa', async () => {
    const usuario = concesionarioDe("emp-t1178-faltante");
    for (const valor of VACIOS_QUE_VALEN_NULL) {
      const suceso = await alta(usuario, aviso());
      const editado = await pedir(usuario, "PATCH", `${SUCESOS}/${suceso.id}`, {
        version: 1,
        conductor: valor,
        jefeTren: valor,
      });
      expect(editado.statusCode, `${JSON.stringify(valor)} ${editado.body}`).toBe(200);
      expect(editado.json().datosFaltantes).toEqual(["conductor"]);
      expect(await personasDe(suceso.id)).toEqual([]);
      // Anexo IV 5.2: con el dato faltante y sin «no aplica», no pasa a «informado».
      const informe = await pedir(usuario, "POST", `${SUCESOS}/${suceso.id}/informar`, {
        version: editado.json().version,
      });
      expect(informe.statusCode).toBe(422);
      expect(informe.json().codigo).toBe("datos-faltantes");
    }
  });

  it('REQ-SUC-001: el OpenAPI del alta y de la edición dice que "", 0 y false valen null en el conductor y el jefe de tren', async () => {
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { description?: string }>>;
    };
    for (const [ruta, metodo] of [
      ["/sucesos", "post"],
      ["/sucesos/{id}", "patch"],
    ] as const) {
      const descripcion = documento.paths[ruta]?.[metodo]?.description ?? "";
      expect(descripcion, `${metodo} ${ruta}`).toContain(
        '`""`, `0` y `false` en `conductor` o `jefeTren` valen `null`',
      );
    }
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
