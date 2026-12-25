// Expediente del suceso con pedidos simultáneos (T1-89) contra PostgreSQL real (ADR 0006): ediciones del suceso y del
// expediente, documentos, firmas y presentación toman sus bloqueos en el mismo orden (primero el suceso, después el
// expediente, después los documentos), así que no se traban ni se pisan. Para fijar el orden en que llegan, el test
// bloquea la fila del suceso desde otra conexión, encola los pedidos uno detrás del otro y después la suelta.
// También la separación de funciones de la presentación y la lectura de la firma propia del operador.
import type { Usuario } from "@crm/identidad";
import { conCargos } from "@crm/identidad/pruebas";
import { relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { concesionarioDe, type Entorno, operadorDe, prepararEntorno, subcontratistaDe } from "../entorno.test-utils.ts";

let entorno: Entorno;

// Jueves 8 de julio de 2027, mediodía.
const HOY = "2027-07-08T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);

/** Otra persona del concesionario, que ocupa el cargo de Referente de SO (ADR 0013, T1-91). */
const referenteDe = (usuario: Usuario): Usuario =>
  conCargos({ ...usuario, id: `${usuario.id}-referente` }, { cargo: "referente_so" });

const incidente = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: "2027-07-06T10:00:00-03:00",
  horaConocimiento: "2027-07-06T10:10:00-03:00",
  clase: "incidente",
  gravedad: "incidente",
  interrumpe: false,
  ...cambios,
});

/** Una colisión entre trenes sin terceros ni operador: el expediente no exige ningún documento. */
const colisionEntreTrenes = () =>
  incidente({ clase: "accidente", categoria: "colision", subtipo: "entre_trenes", gravedad: "accidente_leve" });

async function suceso(usuario: Usuario, cuerpo: Record<string, unknown>, datos: Record<string, unknown> = {}) {
  const alta = await pedir(usuario, "POST", "/sucesos", cuerpo);
  expect(alta.statusCode, alta.body).toBe(201);
  const id = alta.json().id as string;
  const abierto = await pedir(usuario, "POST", `/sucesos/${id}/expediente`, {
    conOperador: false,
    conDanos: false,
    pasoANivel: null,
    ...datos,
  });
  expect(abierto.statusCode, abierto.body).toBe(201);
  return id;
}

async function documento(usuario: Usuario, sucesoId: string, tipo: string, contenido: Record<string, string> = {}) {
  const r = await pedir(usuario, "POST", `/sucesos/${sucesoId}/expediente/documentos`, { tipo, contenido });
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}

const versionDelSuceso = async (usuario: Usuario, id: string) =>
  (await pedir(usuario, "GET", `/sucesos/${id}`)).json().version as number;

/** Cuántas sesiones esperan, directa o indirectamente, a la sesión `pid` (en la base efímera de este archivo). */
async function encolados(pid: number): Promise<number> {
  const { rows } = await entorno.base.pool.query<{ n: number }>(
    `with recursive cola(pid) as (
       select a.pid from pg_stat_activity a where $1::int = any(pg_blocking_pids(a.pid))
       union
       select a.pid from pg_stat_activity a join cola c on c.pid = any(pg_blocking_pids(a.pid))
     )
     select count(*)::int as n from cola`,
    [pid],
  );
  return rows[0]?.n ?? 0;
}

/**
 * Bloquea el suceso desde otra conexión y lanza los pedidos de a uno: cada uno arranca recién cuando el anterior quedó
 * esperando, así que llegan al suceso en ese orden. Al soltar el bloqueo, devuelve las respuestas en el mismo orden.
 * Si un pedido no espera (no bloquea el suceso), el test falla: el orden de llegada no quedaría fijado.
 */
async function enCola(sucesoId: string, pedidos: (() => Promise<LightMyRequestResponse>)[]) {
  const cliente = await entorno.base.pool.connect();
  try {
    await cliente.query("begin");
    await cliente.query("select id from sucesos.sucesos where id = $1 for update", [sucesoId]);
    const pid = (await cliente.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0]?.pid as number;
    const enCurso: Promise<LightMyRequestResponse>[] = [];
    for (const [i, pedido] of pedidos.entries()) {
      enCurso.push(pedido());
      const limite = Date.now() + 3000;
      while ((await encolados(pid)) < i + 1 && Date.now() < limite) {
        await new Promise((r) => setTimeout(r, 20));
      }
      // Si no quedó esperando, el pedido no bloquea el suceso: el orden de llegada no está fijado.
      expect(await encolados(pid), `el pedido ${i + 1} no espera al suceso bloqueado`).toBe(i + 1);
    }
    await cliente.query("commit");
    return await Promise.all(enCurso);
  } finally {
    cliente.release();
  }
}

describe("orden de los bloqueos", () => {
  it("REQ-SUC-008: editar el suceso y cargar un documento a la vez no termina en deadlock ni en 500", async () => {
    const usuario = concesionarioDe("emp-conc-deadlock");
    const id = await suceso(usuario, incidente());

    // Primero la edición del suceso (suceso y después expediente) y detrás el alta del documento: el alta no toma el
    // expediente antes que el suceso, así que espera a la edición en lugar de cruzarse con ella.
    const version = await versionDelSuceso(usuario, id);
    const [edicion, alta] = await enCola(id, [
      () => pedir(usuario, "PATCH", `/sucesos/${id}`, { version, km: 211 }),
      () =>
        pedir(usuario, "POST", `/sucesos/${id}/expediente/documentos`, {
          tipo: "informe_incidente",
          contenido: { descripcion: "Señal transpuesta" },
        }),
    ]);
    expect(edicion?.statusCode, edicion?.body).toBe(200);
    expect(alta?.statusCode, alta?.body).toBe(201);

    // Y sin orden fijado, repetido: nunca un 40P01 ni un 500.
    for (let vuelta = 0; vuelta < 8; vuelta++) {
      const actual = await versionDelSuceso(usuario, id);
      const [editado, cargado] = await Promise.all([
        pedir(usuario, "PATCH", `/sucesos/${id}`, { version: actual, km: 212 + vuelta }),
        pedir(usuario, "POST", `/sucesos/${id}/expediente/documentos`, {
          tipo: "informe_incidente",
          contenido: { descripcion: `Vuelta ${vuelta}` },
        }),
      ]);
      expect(editado.statusCode, editado.body).toBe(200);
      expect(cargado.statusCode, cargado.body).toBe(201);
    }
  });

  it("REQ-SUC-013: registrar una medida de investigación toma primero el suceso y después el informe, como el cierre: a la vez no se traban", async () => {
    const usuario = concesionarioDe("emp-conc-medida-cierre");
    const id = await suceso(usuario, incidente());
    const informe = await pedir(usuario, "POST", `/sucesos/${id}/investigacion`, { causas: ["Lámpara quemada"] });
    expect(informe.statusCode, informe.body).toBe(201);

    // El orden de `cerrarSuceso`: el suceso y después el informe, con el registro de la medida esperando en el medio.
    const cierre = await entorno.base.pool.connect();
    let enCurso: Promise<LightMyRequestResponse> | undefined;
    try {
      await cierre.query("begin");
      // Si se cruzan, PostgreSQL corta esta conexión y no la del pedido: el test falla con `deadlock detected`.
      await cierre.query("set local deadlock_timeout = '10ms'");
      await cierre.query("select 1 from sucesos.sucesos where id = $1 for update", [id]);
      const pid = (await cierre.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0]?.pid as number;
      enCurso = pedir(usuario, "POST", `/sucesos/${id}/medidas`, {
        origen: "investigacion",
        descripcion: "Reemplazar la lámpara de la señal 14",
        responsable: "Jefe de Vía y Obras",
        vence: "2027-08-31",
      });
      await expect.poll(() => encolados(pid), { timeout: 5000, interval: 20 }).toBe(1);
      await cierre.query("select 1 from sucesos.informes_de_investigacion where suceso_id = $1 for share", [id]);
      await cierre.query("commit");
    } finally {
      await cierre.query("rollback");
      cierre.release();
      await enCurso;
    }
    const medida = await enCurso;
    expect(medida.statusCode, medida.body).toBe(201);
    expect(medida.json()).toMatchObject({ sucesoId: id, informeId: informe.json().id, estado: "pendiente" });
  });

  it("REQ-SUC-008: una reclasificación simultánea no deja presentar un expediente al que le falta lo que la nueva clase exige", async () => {
    const usuario = concesionarioDe("emp-conc-reclasifica");
    const id = await suceso(usuario, colisionEntreTrenes());
    const antes = (await pedir(usuario, "GET", `/sucesos/${id}/expediente`)).json();
    expect(antes).toMatchObject({ completo: true, requisitos: [] });

    // La reclasificación llega primero: un descarrilamiento exige el informe /02 y la planilla /04.
    const version = await versionDelSuceso(usuario, id);
    const [reclasificado, presentado] = await enCola(id, [
      () =>
        pedir(usuario, "PATCH", `/sucesos/${id}`, { version, categoria: "descarrilamiento", subtipo: "falla_tecnica" }),
      () => pedir(usuario, "POST", `/sucesos/${id}/expediente/presentar`, { version: antes.version }),
    ]);
    expect(reclasificado?.statusCode, reclasificado?.body).toBe(200);
    expect(presentado?.statusCode, presentado?.body).toBe(422);
    expect((presentado?.json().errores ?? []).map((e: { campo: string }) => e.campo)).toEqual([
      "informe_descarrilamiento",
      "planilla_recursos",
    ]);
    const despues = (await pedir(usuario, "GET", `/sucesos/${id}/expediente`)).json();
    expect(despues).toMatchObject({ presentadoEn: null, completo: false });
  });

  it("REQ-SUC-008: editar el expediente y presentarlo a la vez no se pisan: la presentación ve el dato nuevo", async () => {
    const usuario = concesionarioDe("emp-conc-edita-presenta");
    const id = await suceso(usuario, colisionEntreTrenes());

    // Marcar el operador suma el acta conjunta: la presentación que llega detrás ya no está completa.
    const [editado, presentado] = await enCola(id, [
      () => pedir(usuario, "PATCH", `/sucesos/${id}/expediente`, { version: 1, conOperador: true }),
      () => pedir(usuario, "POST", `/sucesos/${id}/expediente/presentar`, { version: 1 }),
    ]);
    expect(editado?.statusCode, editado?.body).toBe(200);
    expect(presentado?.statusCode, presentado?.body).toBe(409);
    expect((await pedir(usuario, "GET", `/sucesos/${id}/expediente`)).json().presentadoEn).toBeNull();
  });

  it("REQ-SUC-011: la firma del operador que una edición simultánea del expediente dejó sin efecto responde 409", async () => {
    const usuario = concesionarioDe("emp-conc-firma-edita");
    // Ocupa el cargo de responsable del operador (ADR 0013, T1-91): lo que decide acá es la concurrencia.
    const operador = conCargos(operadorDe("emp-conc-firma-edita-op"), { cargo: "responsable_operador" });
    const otraOperadora = "emp-conc-firma-edita-otra";
    const id = await suceso(usuario, incidente(), { conOperador: true, empresaOperadora: operador.empresa });
    const acta = await documento(usuario, id, "acta_conjunta", { hecho: "h", mecanica: "m", causas: "c" });

    // La edición cambia la empresa operadora mientras el operador firma: la firma ya no es de la empresa del acta.
    const [editado, firmado] = await enCola(id, [
      () => pedir(usuario, "PATCH", `/sucesos/${id}/expediente`, { version: 1, empresaOperadora: otraOperadora }),
      () => pedir(operador, "POST", `/sucesos/documentos/${acta.id}/firmas`, { firmante: "operador", version: 1 }),
    ]);
    expect(editado?.statusCode, editado?.body).toBe(200);
    expect(firmado?.statusCode, firmado?.body).toBe(409);
    const leida = (await pedir(usuario, "GET", `/sucesos/documentos/${acta.id}`)).json();
    expect(leida.firmas).toEqual([]);

    // Al revés, con la firma primero, la edición es la que responde 409 (el operador ya firmó).
    const id2 = await suceso(usuario, incidente(), { conOperador: true, empresaOperadora: operador.empresa });
    const acta2 = await documento(usuario, id2, "acta_conjunta", { hecho: "h", mecanica: "m", causas: "c" });
    const [firmado2, editado2] = await enCola(id2, [
      () => pedir(operador, "POST", `/sucesos/documentos/${acta2.id}/firmas`, { firmante: "operador", version: 1 }),
      () => pedir(usuario, "PATCH", `/sucesos/${id2}/expediente`, { version: 1, empresaOperadora: otraOperadora }),
    ]);
    expect(firmado2?.statusCode, firmado2?.body).toBe(201);
    expect(editado2?.statusCode, editado2?.body).toBe(409);
  });

  it("REQ-SUC-008: la firma de una versión que una corrección simultánea reemplazó responde 409", async () => {
    const usuario = concesionarioDe("emp-conc-firma-corrige");
    const id = await suceso(usuario, incidente());
    const informe = await documento(usuario, id, "informe_incidente", { descripcion: "Señal transpuesta" });

    const [corregido, firmado] = await enCola(id, [
      () =>
        pedir(usuario, "POST", `/sucesos/documentos/${informe.id}/versiones`, {
          contenido: { descripcion: "Señal 14 transpuesta" },
          motivo: "Número de señal",
        }),
      () =>
        pedir(referenteDe(usuario), "POST", `/sucesos/documentos/${informe.id}/firmas`, {
          firmante: "referente_so",
          version: 1,
        }),
    ]);
    expect(corregido?.statusCode, corregido?.body).toBe(201);
    expect(firmado?.statusCode, firmado?.body).toBe(409);
  });

  it("REQ-SUC-010: la firma que espera detrás de un cambio del expediente que no toca a quién firma (con daños) firma igual", async () => {
    const usuario = concesionarioDe("emp-conc-firma-danos");
    const id = await suceso(usuario, incidente());
    const informe = await documento(usuario, id, "informe_incidente", { descripcion: "Señal transpuesta" });

    const [editado, firmado] = await enCola(id, [
      () => pedir(usuario, "PATCH", `/sucesos/${id}/expediente`, { version: 1, conDanos: true }),
      () =>
        pedir(referenteDe(usuario), "POST", `/sucesos/documentos/${informe.id}/firmas`, {
          firmante: "referente_so",
          version: 1,
        }),
    ]);
    expect(editado?.statusCode, editado?.body).toBe(200);
    expect(firmado?.statusCode, firmado?.body).toBe(201);
  });
});

describe("alcance antes que los bloqueos", () => {
  /** El pedido con la fila del suceso bloqueada desde otra conexión: si el pedido espera ese bloqueo, no responde. */
  async function conElSucesoBloqueado(sucesoId: string, pedido: () => Promise<LightMyRequestResponse>) {
    const cliente = await entorno.base.pool.connect();
    try {
      await cliente.query("begin");
      await cliente.query("select id from sucesos.sucesos where id = $1 for update", [sucesoId]);
      const enCurso = pedido();
      const respuesta = await Promise.race([
        enCurso,
        new Promise<"esperando">((r) => setTimeout(() => r("esperando"), 2000)),
      ]);
      await cliente.query("commit");
      await enCurso;
      return respuesta;
    } finally {
      cliente.release();
    }
  }

  it("REQ-SUC-010: quien no tiene el suceso en su alcance recibe 404 sin esperar el bloqueo de otra transacción ni tomar uno", async () => {
    const usuario = concesionarioDe("emp-conc-alcance");
    const id = await suceso(usuario, incidente());
    const informe = await documento(usuario, id, "informe_incidente", { descripcion: "Señal transpuesta" });
    const ajeno = concesionarioDe("emp-conc-alcance-otro");

    const pedidos: [string, () => Promise<LightMyRequestResponse>][] = [
      [
        "corregir",
        () =>
          pedir(ajeno, "POST", `/sucesos/documentos/${informe.id}/versiones`, {
            contenido: { descripcion: "x" },
            motivo: "y",
          }),
      ],
      [
        "firmar",
        () =>
          pedir(ajeno, "POST", `/sucesos/documentos/${informe.id}/firmas`, { firmante: "referente_so", version: 1 }),
      ],
      [
        "cargar",
        () =>
          pedir(ajeno, "POST", `/sucesos/${id}/expediente/documentos`, {
            tipo: "informe_incidente",
            contenido: { descripcion: "x" },
          }),
      ],
      ["editar", () => pedir(ajeno, "PATCH", `/sucesos/${id}/expediente`, { version: 1, conDanos: true })],
      ["presentar", () => pedir(ajeno, "POST", `/sucesos/${id}/expediente/presentar`, { version: 1 })],
    ];
    for (const [operacion, pedido] of pedidos) {
      const respuesta = await conElSucesoBloqueado(id, pedido);
      expect(respuesta === "esperando" ? "esperando" : respuesta.statusCode, operacion).toBe(404);
    }
  });

  it("REQ-SUC-010: editar el suceso sin tenerlo en el alcance responde 404 sin esperar el bloqueo ajeno; con alcance, espera y edita", async () => {
    const usuario = concesionarioDe("emp-conc-alcance-edicion");
    const id = await suceso(usuario, incidente());
    const version = await versionDelSuceso(usuario, id);

    // Otra empresa (ley 25.326 art. 9): ni la demora le dice que el suceso existe y que alguien lo está editando.
    const ajeno = concesionarioDe("emp-conc-alcance-edicion-otro");
    const respuesta = await conElSucesoBloqueado(id, () =>
      pedir(ajeno, "PATCH", `/sucesos/${id}`, { version, km: 211 }),
    );
    expect(respuesta === "esperando" ? "esperando" : respuesta.statusCode).toBe(404);

    // Quien lo tiene en su alcance sí espera al bloqueo y, cuando se suelta, edita.
    const [edicion] = await enCola(id, [() => pedir(usuario, "PATCH", `/sucesos/${id}`, { version, km: 211 })]);
    expect(edicion?.statusCode, edicion?.body).toBe(200);
    expect(edicion?.json().km).toBe(211);
    expect(edicion?.json().version).toBe(version + 1);
  });

  /**
   * Otra transacción bloquea el suceso, le aplica `cambio` (SQL sobre `sucesos.sucesos`, con `$1` = id) y, mientras
   * tanto, el pedido queda esperando detrás; al confirmar, el pedido sigue con lo que quedó escrito.
   */
  async function cambiadoMientrasEspera(
    sucesoId: string,
    cambio: string,
    pedido: () => Promise<LightMyRequestResponse>,
  ) {
    const cliente = await entorno.base.pool.connect();
    try {
      await cliente.query("begin");
      await cliente.query("select id from sucesos.sucesos where id = $1 for update", [sucesoId]);
      await cliente.query(cambio, [sucesoId]);
      const pid = (await cliente.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0]?.pid as number;
      const enCurso = pedido();
      const limite = Date.now() + 3000;
      while ((await encolados(pid)) < 1 && Date.now() < limite) {
        await new Promise((r) => setTimeout(r, 20));
      }
      expect(await encolados(pid), "el pedido no espera al suceso bloqueado").toBe(1);
      await cliente.query("commit");
      return await enCurso;
    } finally {
      cliente.release();
    }
  }

  const filaDelSuceso = async (id: string) =>
    (
      await entorno.base.pool.query<{ ramal: string; km: number; clima: string | null; version: number }>(
        "select ramal, km::float8 as km, clima, version from sucesos.sucesos where id = $1",
        [id],
      )
    ).rows[0];

  it("REQ-SUC-010: editar el suceso vuelve a autorizar sobre la fila bloqueada: si otra transacción lo movió fuera del alcance, 404 y no escribe", async () => {
    const usuario = concesionarioDe("emp-conc-reubicado");
    const id = await suceso(usuario, incidente());
    const version = await versionDelSuceso(usuario, id);
    // Contrato 7.2.10.2: el subcontratista ve y escribe solo en su ramal (C3); el suceso empieza ahí.
    const sub = subcontratistaDe("emp-conc-reubicado", ["c3"]);

    const respuesta = await cambiadoMientrasEspera(
      id,
      "update sucesos.sucesos set ramal = 'c14', version = version + 1 where id = $1",
      () => pedir(sub, "PATCH", `/sucesos/${id}`, { version: version + 1, km: 211 }),
    );
    expect(respuesta.statusCode, respuesta.body).toBe(404);
    expect(await filaDelSuceso(id)).toMatchObject({ ramal: "c14", km: 210.5, version: version + 1 });
  });

  it("REQ-SUC-010: editar el suceso compara la versión de la fila bloqueada: con la versión de antes de un cambio simultáneo, 409 y el cambio queda", async () => {
    const usuario = concesionarioDe("emp-conc-version-bloqueada");
    const id = await suceso(usuario, incidente());
    const version = await versionDelSuceso(usuario, id);

    const respuesta = await cambiadoMientrasEspera(
      id,
      "update sucesos.sucesos set clima = 'Niebla', version = version + 1 where id = $1",
      () => pedir(usuario, "PATCH", `/sucesos/${id}`, { version, clima: "Lluvia" }),
    );
    expect(respuesta.statusCode, respuesta.body).toBe(409);
    expect(await filaDelSuceso(id)).toMatchObject({ clima: "Niebla", km: 210.5, version: version + 1 });
  });
});

describe("cierre del cruce irregular", () => {
  it("REQ-SUC-032: editar el suceso y cerrar el cruce irregular a la vez no termina en deadlock", async () => {
    const usuario = concesionarioDe("emp-conc-cruce");
    const id = await suceso(
      usuario,
      incidente({
        clase: "accidente",
        categoria: "colision",
        subtipo: "paso_nivel",
        gravedad: "accidente_leve",
        km: 312.75,
      }),
      { pasoANivel: "cruce_irregular" },
    );
    await documento(usuario, id, "constancia_escribano", { escribano: "Reg. 1234" });

    const version = await versionDelSuceso(usuario, id);
    const [editado, cerrado] = await enCola(id, [
      () => pedir(usuario, "PATCH", `/sucesos/${id}`, { version, km: 312.8 }),
      () => pedir(usuario, "POST", `/sucesos/${id}/paso-a-nivel/cierre`, { cerradoEn: "2027-07-08T09:30:00-03:00" }),
    ]);
    expect(editado?.statusCode, editado?.body).toBe(200);
    expect(cerrado?.statusCode, cerrado?.body).toBe(201);
  });
});

describe("separación de funciones", () => {
  it("REQ-SUC-008: presenta el expediente solo el concesionario del suceso; un subcontratista o un operador con el suceso en su alcance reciben 403", async () => {
    const usuario = concesionarioDe("emp-conc-presenta");
    const id = await suceso(usuario, colisionEntreTrenes());
    const subcontratista = subcontratistaDe("emp-conc-presenta", ["c3"]);
    const operadorDelSuceso = operadorDe("emp-conc-presenta");

    for (const quien of [subcontratista, operadorDelSuceso]) {
      // Lo ve: el 403 no es por alcance sino por función.
      expect((await pedir(quien, "GET", `/sucesos/${id}/expediente`)).statusCode, quien.id).toBe(200);
      const intento = await pedir(quien, "POST", `/sucesos/${id}/expediente/presentar`, { version: 1 });
      expect(intento.statusCode, `${quien.id}: ${intento.body}`).toBe(403);
    }
    expect((await pedir(usuario, "GET", `/sucesos/${id}/expediente`)).json().presentadoEn).toBeNull();

    // Otro concesionario no lo ve; el concesionario del suceso lo presenta.
    const ajeno = await pedir(
      concesionarioDe("emp-conc-presenta-otro"),
      "POST",
      `/sucesos/${id}/expediente/presentar`,
      {
        version: 1,
      },
    );
    expect(ajeno.statusCode).toBe(404);
    const presentado = await pedir(usuario, "POST", `/sucesos/${id}/expediente/presentar`, { version: 1 });
    expect(presentado.statusCode, presentado.body).toBe(200);
    expect(presentado.json().presentadoPor).toBe(`usuario:${usuario.id}`);
  });
});

describe("firma del operador", () => {
  it("REQ-SUC-011: el operador que firmó el acta conjunta lee su propia firma, y nada más del suceso", async () => {
    const usuario = concesionarioDe("emp-conc-lee-firma");
    // Cada firma la pone quien ocupa su cargo (ADR 0013, T1-91).
    const operador = conCargos(operadorDe("emp-conc-lee-firma-op"), { cargo: "responsable_operador" });
    const id = await suceso(usuario, incidente(), { conOperador: true, empresaOperadora: operador.empresa });
    const acta = await documento(usuario, id, "acta_conjunta", { hecho: "h", mecanica: "m", causas: "c" });

    const firmaDelOperador = await pedir(operador, "POST", `/sucesos/documentos/${acta.id}/firmas`, {
      firmante: "operador",
      version: 1,
    });
    expect(firmaDelOperador.statusCode, firmaDelOperador.body).toBe(201);
    const responsable = conCargos(usuario, { cargo: "responsable_concesionario" });
    const firmaDelConcesionario = await pedir(responsable, "POST", `/sucesos/documentos/${acta.id}/firmas`, {
      firmante: "concesionario",
      version: 1,
    });
    expect(firmaDelConcesionario.statusCode, firmaDelConcesionario.body).toBe(201);

    const propia = await pedir(operador, "GET", `/sucesos/firmas/${firmaDelOperador.json().id}`);
    expect(propia.statusCode, propia.body).toBe(200);
    expect(propia.json()).toEqual(firmaDelOperador.json());

    // La del concesionario, el suceso y el expediente siguen fuera de su alcance; otro operador no ve la firma.
    for (const ruta of [
      `/sucesos/firmas/${firmaDelConcesionario.json().id}`,
      `/sucesos/${id}`,
      `/sucesos/${id}/expediente`,
    ]) {
      expect((await pedir(operador, "GET", ruta)).statusCode, ruta).toBe(404);
    }
    const otro = operadorDe("emp-conc-lee-firma-otro");
    expect((await pedir(otro, "GET", `/sucesos/firmas/${firmaDelOperador.json().id}`)).statusCode).toBe(404);
    // Otro usuario de la misma operadora no firmó: tampoco la lee.
    const colega = { ...operador, id: `${operador.id}-colega` };
    expect((await pedir(colega, "GET", `/sucesos/firmas/${firmaDelOperador.json().id}`)).statusCode).toBe(404);
  });
});
