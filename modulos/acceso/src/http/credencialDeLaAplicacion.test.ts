// Las rutas que escriben, de punta a punta con la credencial de la aplicación (ADR 0011, T1-232): la API atiende como
// crm_app, no como la dueña de la base, así que un privilegio que falte (en `acceso`, `red`, `auditoria` o `eventos`)
// solo se ve si el plugin corre con esa conexión. Cada test pide por HTTP y, con la credencial dueña (la única que lee
// `eventos.outbox`), comprueba la fila del módulo, su auditoría y su evento, escritos en una sola transacción: las tres
// filas llevan el mismo `xmin` (REQ-PLA-004, ADR 0003). Los pasos siguen un orden: cada uno usa lo que dejó el anterior.
import { sql } from "@crm/db";
import { ROLES } from "@crm/db/pruebas";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
});

afterAll(() => entorno?.cerrar());

const OPERADORES = "/acceso/operadores";
const SOLICITUDES = "/acceso/solicitudes";
const CONVENIOS = "/acceso/convenios";
const DOCUMENTOS = {
  procedimiento: { ruta: "/acceso/procedimiento/versiones", recurso: "acceso.procedimiento" },
  convenio_modelo: { ruta: "/acceso/convenio-modelo/versiones", recurso: "acceso.convenio-modelo" },
} as const;

const { concesionarioA, concesionarioB, operadorNorte } = USUARIOS;

const fijar = (dia: string) => entorno.reloj.fijar(`${dia}T10:00:00-03:00`);

async function pedir(usuario: Usuario, url: string, cuerpo?: object) {
  return entorno.app.inject({
    method: "POST",
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo }),
  });
}

type Tabla = "operadores" | "solicitudes" | "convenios" | "adendas" | "versiones";

/**
 * Comprueba, con la credencial dueña, lo que escribió la ruta: la fila del módulo, el último registro de auditoría del
 * recurso con su acción y su actor, y el evento del outbox (que crm_app no lee) con el id; las tres con el mismo `xmin`.
 */
async function escritoEnUnaTransaccion(esperado: {
  tabla: Tabla;
  id: string;
  recurso: string;
  accion: string;
  actor: Usuario;
  evento: string;
  clave: string;
  idDelEvento?: string;
}) {
  const duena = entorno.dbDuena;
  const { rows: filas } = await sql<{ xmin: string }>`
    select xmin::text as xmin from ${sql.table(`acceso.${esperado.tabla}`)} where id = ${esperado.id}`.execute(duena);
  expect(filas).toHaveLength(1);
  const xmin = filas[0]?.xmin;
  const { rows: auditoria } = await sql<{ xmin: string; accion: string; actor: string }>`
    select xmin::text as xmin, accion, actor from auditoria.registro where recurso = ${esperado.recurso}
     order by secuencia desc limit 1`.execute(duena);
  expect(auditoria[0]).toEqual({ xmin, accion: esperado.accion, actor: `usuario:${esperado.actor.id}` });
  const { rows: eventos } = await sql<{ xmin: string }>`
    select xmin::text as xmin from eventos.outbox
     where tipo = ${esperado.evento} and datos->>${esperado.clave} = ${esperado.idDelEvento ?? esperado.id}
     order by seq`.execute(duena);
  expect(eventos).toEqual([{ xmin }]);
}

const nuevoOperador = (operadorEmpresaId: string, vinculacion: object) => ({
  operadorEmpresaId,
  razonSocial: `Operador ${operadorEmpresaId} SA`,
  linea: "belgrano",
  inscripcion: { numero: `RNOF-${operadorEmpresaId}`, inscriptoEl: "2026-05-10", constancia: "Disposición 12/2026" },
  vinculacion,
});

const NO_VINCULADO = { vinculado: false, causa: null, vigenteDesde: "2026-05-10", fundamento: "Declaración jurada" };

describe("rutas que escriben, con la credencial de la aplicación", () => {
  let operador: { id: string };
  let concesionaria: { id: string };
  let solicitud: { id: string };
  let modeloV1: { id: string };
  let modeloV2: { id: string };
  let convenio: { id: string };

  it("REQ-PLA-004: el plugin y los casos de uso atienden como crm_app, no como la dueña de la base", async () => {
    const { rows } = await sql<{ usuario: string }>`select current_user as usuario`.execute(entorno.dependencias.db);
    expect(rows[0]?.usuario).toBe(ROLES.app);
    // Y crm_app no lee el outbox: por eso las inspecciones van con la credencial dueña.
    await expect(sql`select 1 from eventos.outbox`.execute(entorno.dependencias.db)).rejects.toMatchObject({
      code: "42501",
    });
  });

  it("REQ-PLA-004: POST /acceso/operadores como crm_app da de alta al operador, lo audita y publica acceso.operador-registrado en una sola transacción", async () => {
    fijar("2026-06-10");
    const respuesta = await pedir(concesionarioA, OPERADORES, nuevoOperador("cargas-norte", NO_VINCULADO));
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    operador = respuesta.json();
    await escritoEnUnaTransaccion({
      tabla: "operadores",
      id: operador.id,
      recurso: `acceso.operador/${operador.id}`,
      accion: "crear",
      actor: concesionarioA,
      evento: "acceso.operador-registrado",
      clave: "operadorId",
    });
  });

  it("REQ-PLA-004: POST /acceso/operadores/:id/vinculacion como crm_app cambia la marca, la audita y publica acceso.vinculacion-cambiada en una sola transacción", async () => {
    const respuesta = await pedir(concesionarioB, `${OPERADORES}/${operador.id}/vinculacion`, {
      vinculado: true,
      causa: "controlada",
      vigenteDesde: "2026-06-01",
      fundamento: "Acta de directorio 3/2026",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    await escritoEnUnaTransaccion({
      tabla: "operadores",
      id: operador.id,
      recurso: `acceso.operador/${operador.id}`,
      accion: "cambiar-vinculacion",
      actor: concesionarioB,
      evento: "acceso.vinculacion-cambiada",
      clave: "operadorId",
    });
  });

  it("REQ-PLA-004: POST /acceso/operadores/:id/confirmacion como crm_app confirma el alta de la concesionaria, la audita y publica acceso.alta-de-operador-confirmada en una sola transacción", async () => {
    const alta = await pedir(
      concesionarioA,
      OPERADORES,
      nuevoOperador("concesionaria", {
        vinculado: true,
        causa: "concesionario",
        vigenteDesde: "2026-05-10",
        fundamento: "Circular 4, modificación 1: la sociedad del contrato opera trenes",
      }),
    );
    expect(alta.statusCode, alta.body).toBe(201);
    concesionaria = alta.json();
    const respuesta = await pedir(concesionarioB, `${OPERADORES}/${concesionaria.id}/confirmacion`);
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    await escritoEnUnaTransaccion({
      tabla: "operadores",
      id: concesionaria.id,
      recurso: `acceso.operador/${concesionaria.id}`,
      accion: "confirmar-alta",
      actor: concesionarioB,
      evento: "acceso.alta-de-operador-confirmada",
      clave: "operadorId",
    });
  });

  for (const [documento, { ruta, recurso }] of Object.entries(DOCUMENTOS)) {
    it(`REQ-PLA-004: POST ${ruta}, …/:id/presentacion y …/:id/aprobacion como crm_app crean, presentan y aprueban la versión, cada paso auditado y publicado en una sola transacción`, async () => {
      fijar("2026-06-10");
      const creada = await pedir(concesionarioA, ruta, { titulo: `${documento}-1`, referencia: "EX-2026-0001" });
      expect(creada.statusCode, creada.body).toBe(201);
      const { id } = creada.json();
      const comun = { tabla: "versiones" as const, id, recurso: `${recurso}/${id}`, clave: "versionId" };
      await escritoEnUnaTransaccion({
        ...comun,
        accion: "crear",
        actor: concesionarioA,
        evento: "acceso.version-creada",
      });

      const presentada = await pedir(concesionarioA, `${ruta}/${id}/presentacion`, {
        presentadaEl: "2026-06-10",
        constancia: "Nota de presentación",
      });
      expect(presentada.statusCode, presentada.body).toBe(200);
      await escritoEnUnaTransaccion({
        ...comun,
        accion: "presentar",
        actor: concesionarioA,
        evento: "acceso.version-presentada",
      });
      if (documento === "convenio_modelo") {
        // El modelo presentado no se aprueba todavía: el convenio se firma con él, utilizable por silencio, y queda
        // «a ajustar» cuando se aprueba otra versión (técnico 5.4.2.3). La aprobación del modelo va con la adenda.
        modeloV1 = { id };
        return;
      }

      const aprobada = await pedir(concesionarioB, `${ruta}/${id}/aprobacion`, {
        aprobadaEl: "2026-06-10",
        acto: "Resolución AR 1/2026",
      });
      expect(aprobada.statusCode, aprobada.body).toBe(200);
      await escritoEnUnaTransaccion({
        ...comun,
        accion: "aprobar",
        actor: concesionarioB,
        evento: "acceso.version-aprobada",
      });
    });
  }

  it("REQ-PLA-004: POST /acceso/solicitudes y …/:id/aprobacion como crm_app reciben y aprueban la solicitud, cada paso auditado y publicado en una sola transacción", async () => {
    fijar("2026-06-10");
    const recibida = await pedir(operadorNorte, SOLICITUDES, { linea: "belgrano", descripcion: "Granos" });
    expect(recibida.statusCode, recibida.body).toBe(201);
    solicitud = recibida.json();
    const comun = {
      tabla: "solicitudes" as const,
      id: solicitud.id,
      recurso: `acceso.solicitud/${solicitud.id}`,
      clave: "solicitudId",
    };
    await escritoEnUnaTransaccion({
      ...comun,
      accion: "crear",
      actor: operadorNorte,
      evento: "acceso.solicitud-recibida",
    });

    const aprobada = await pedir(concesionarioA, `${SOLICITUDES}/${solicitud.id}/aprobacion`);
    expect(aprobada.statusCode, aprobada.body).toBe(200);
    await escritoEnUnaTransaccion({
      ...comun,
      accion: "aprobar",
      actor: concesionarioA,
      evento: "acceso.solicitud-aprobada",
    });
  });

  it("REQ-PLA-004: POST /acceso/solicitudes/:id/rechazo como crm_app rechaza la solicitud, lo audita y publica acceso.solicitud-rechazada en una sola transacción", async () => {
    const recibida = await pedir(operadorNorte, SOLICITUDES, { linea: "belgrano", descripcion: "Contenedores" });
    expect(recibida.statusCode, recibida.body).toBe(201);
    const { id } = recibida.json();
    const respuesta = await pedir(concesionarioA, `${SOLICITUDES}/${id}/rechazo`, {
      fundamento: "Sin capacidad en la franja pedida",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    await escritoEnUnaTransaccion({
      tabla: "solicitudes",
      id,
      recurso: `acceso.solicitud/${id}`,
      accion: "rechazar",
      actor: concesionarioA,
      evento: "acceso.solicitud-rechazada",
      clave: "solicitudId",
    });
  });

  it("REQ-PLA-004: POST /acceso/convenios como crm_app registra el convenio, lo audita y publica acceso.convenio-registrado en una sola transacción", async () => {
    // El modelo presentado el 10 de junio es utilizable por silencio desde el 3 de julio.
    fijar("2026-07-10");
    const respuesta = await pedir(concesionarioA, CONVENIOS, {
      solicitudId: solicitud.id,
      firmadoPorOperadorEl: "2026-07-05",
      firmadoPorConcesionarioEl: "2026-07-05",
      clausulas: {
        acceso: "Cláusula 3",
        seguridadYMantenimiento: "Cláusula 5",
        peaje: "Cláusula 7",
        resolucionDeConflictos: "Cláusula 12",
      },
      modeloVersionId: modeloV1.id,
    });
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    convenio = respuesta.json();
    await escritoEnUnaTransaccion({
      tabla: "convenios",
      id: convenio.id,
      recurso: `acceso.convenio/${convenio.id}`,
      accion: "crear",
      actor: concesionarioA,
      evento: "acceso.convenio-registrado",
      clave: "convenioId",
    });
  });

  it("REQ-PLA-004: POST /acceso/convenio-modelo/versiones/:id/aprobacion y /acceso/convenios/:id/adendas como crm_app aprueban otro modelo y registran la adenda, cada paso auditado y publicado en una sola transacción", async () => {
    const { ruta, recurso } = DOCUMENTOS.convenio_modelo;
    fijar("2026-07-10");
    const creada = await pedir(concesionarioA, ruta, { titulo: "modelo-2", referencia: "EX-2026-0002" });
    expect(creada.statusCode, creada.body).toBe(201);
    modeloV2 = creada.json();
    const presentada = await pedir(concesionarioA, `${ruta}/${modeloV2.id}/presentacion`, {
      presentadaEl: "2026-07-10",
      constancia: "Nota de presentación 2",
    });
    expect(presentada.statusCode, presentada.body).toBe(200);

    fijar("2026-07-25");
    const aprobada = await pedir(concesionarioB, `${ruta}/${modeloV2.id}/aprobacion`, {
      aprobadaEl: "2026-07-20",
      acto: "Resolución AR 2/2026",
    });
    expect(aprobada.statusCode, aprobada.body).toBe(200);
    await escritoEnUnaTransaccion({
      tabla: "versiones",
      id: modeloV2.id,
      recurso: `${recurso}/${modeloV2.id}`,
      accion: "aprobar",
      actor: concesionarioB,
      evento: "acceso.version-aprobada",
      clave: "versionId",
    });

    const adenda = await pedir(concesionarioA, `${CONVENIOS}/${convenio.id}/adendas`, {
      modeloVersionId: modeloV2.id,
      firmadaEl: "2026-07-22",
      referencia: "Adenda 1",
    });
    expect(adenda.statusCode, adenda.body).toBe(201);
    const [{ id: adendaId }] = adenda.json().adendas;
    await escritoEnUnaTransaccion({
      tabla: "adendas",
      id: adendaId,
      recurso: `acceso.convenio/${convenio.id}`,
      accion: "ajustar",
      actor: concesionarioA,
      evento: "acceso.adenda-registrada",
      clave: "adendaId",
    });
  });

  for (const [documento, { ruta, recurso }] of Object.entries(DOCUMENTOS)) {
    it(`REQ-PLA-004: POST ${ruta}/:id/respuesta como crm_app registra la respuesta de la AR, la audita y publica acceso.version-respondida en una sola transacción`, async () => {
      fijar("2026-07-25");
      const creada = await pedir(concesionarioA, ruta, { titulo: `${documento}-observado`, referencia: "EX-2026-9" });
      expect(creada.statusCode, creada.body).toBe(201);
      const { id } = creada.json();
      const presentada = await pedir(concesionarioA, `${ruta}/${id}/presentacion`, {
        presentadaEl: "2026-07-24",
        constancia: "Nota de presentación",
      });
      expect(presentada.statusCode, presentada.body).toBe(200);
      const respondida = await pedir(concesionarioB, `${ruta}/${id}/respuesta`, {
        resultado: "observada",
        respondidaEl: "2026-07-25",
        constancia: "Nota AR 9/2026",
      });
      expect(respondida.statusCode, respondida.body).toBe(200);
      await escritoEnUnaTransaccion({
        tabla: "versiones",
        id,
        recurso: `${recurso}/${id}`,
        accion: "responder",
        actor: concesionarioB,
        evento: "acceso.version-respondida",
        clave: "versionId",
      });
    });
  }
});
