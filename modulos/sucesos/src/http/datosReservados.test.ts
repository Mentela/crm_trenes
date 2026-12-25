// Lectura auditada de los datos reservados del suceso (T1-87; REQ-SUC-007 y REQ-SUC-024; Ley 25.326) contra
// PostgreSQL real (ADR 0006) con `fastify.inject`: testigos, víctimas, lesiones, la denuncia, el informe /03, los
// pedidos de informe (/06) y los descargos (/07) solo salen con el rol `datos_reservados` (T1-86), dentro del alcance
// del suceso y con un motivo, y cada lectura queda en la auditoría con el usuario, el suceso, los campos leídos y el
// id de la fila que guarda el motivo (T1-473), nunca con los valores.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CNRT,
  concesionarioDe,
  type Entorno,
  operadorDe,
  prepararEntorno,
  subcontratistaDe,
} from "../entorno.test-utils.ts";

let entorno: Entorno;

// Jueves 8 de julio de 2027, mediodía.
const HOY = "2027-07-08T12:00:00-03:00";
const EMPRESA = "emp-reservados";
const MOTIVO = "Pedido de la Junta de Seguridad en el Transporte";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY), empresaConcesionaria: EMPRESA });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const lectura = (id: string) => `/sucesos/${id}/datos-reservados/lecturas`;
const iso = (fecha: string) => new Date(fecha).toISOString();

const CONCESIONARIO = concesionarioDe(EMPRESA);
const RESERVADO: Usuario = { ...CONCESIONARIO, id: "u-reservados", roles: ["concesionario", "datos_reservados"] };
/** Con el rol, pero solo en el ramal C14 de Belgrano. */
const RESERVADO_C14: Usuario = {
  ...RESERVADO,
  id: "u-reservados-c14",
  alcance: { empresas: [EMPRESA], lineas: ["belgrano"], ramales: ["c14"] },
};

const TESTIGO = {
  nombre: "María Testigo",
  documento: "DNI 30111222",
  domicilio: "Mitre 123",
  contacto: "341 555-0101",
};
const VICTIMA = { nombre: "Jorge Herido", lesiones: "Fractura de tibia" };
const AGENTE = { nombre: "Ramón Esteban Quiroga", legajo: "LEG-77123" };
const PREGUNTA = "Describa la maniobra previa a la colisión";
const RESPUESTA = "Toqué bocina y frené al ver el vehículo en la vía";

/** Colisión con un vehículo en zona de vía (con terceros), con su expediente abierto. */
async function suceso(usuario: Usuario, ramal = "c3") {
  const alta = await pedir(usuario, "POST", "/sucesos", {
    linea: "belgrano",
    ramal,
    km: 210.5,
    horaSuceso: "2027-07-06T10:00:00-03:00",
    horaConocimiento: "2027-07-06T10:10:00-03:00",
    clase: "accidente",
    categoria: "colision",
    subtipo: "zona_via",
    gravedad: "accidente_leve",
    interrumpe: false,
  });
  expect(alta.statusCode, alta.body).toBe(201);
  const id = alta.json().id as string;
  const abierto = await pedir(usuario, "POST", `/sucesos/${id}/expediente`, {
    conOperador: false,
    conDanos: false,
    pasoANivel: null,
  });
  expect(abierto.statusCode, abierto.body).toBe(201);
  return id;
}

async function crear(usuario: Usuario, url: string, cuerpo: unknown) {
  const r = await pedir(usuario, "POST", url, cuerpo);
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}

/** Un suceso con todo lo reservado cargado: dos personas, el /03, la denuncia corregida y dos pedidos (uno con descargo). */
async function sucesoConReservados(usuario: Usuario = CONCESIONARIO, ramal = "c3") {
  const id = await suceso(usuario, ramal);
  const testigo = await crear(usuario, `/sucesos/${id}/personas`, { rol: "testigo", ...TESTIGO });
  const victima = await crear(usuario, `/sucesos/${id}/personas`, { rol: "victima", ...VICTIMA });
  const informe = await crear(usuario, `/sucesos/${id}/expediente/documentos`, {
    tipo: "informe_tercero",
    contenido: { testigos: `${TESTIGO.nombre}, ${TESTIGO.documento}` },
  });
  const denuncia = await crear(usuario, `/sucesos/${id}/expediente/documentos`, {
    tipo: "denuncia",
    contenido: { comisaria: "Comisaría 5ta", fecha: "2027-07-06", numero: "D-4455/27" },
  });
  await crear(usuario, `/sucesos/documentos/${denuncia.id}/versiones`, {
    contenido: { comisaria: "Comisaría 5ta", fecha: "2027-07-06", numero: "D-4456/27" },
    motivo: "Número de denuncia mal transcripto",
  });
  const pedido = await crear(usuario, `/sucesos/${id}/pedidos-de-informe`, {
    agente: AGENTE,
    contenido: { preguntas: PREGUNTA },
    notificadoEn: "2027-07-07T09:00:00-03:00",
  });
  const descargo = await crear(usuario, `/sucesos/pedidos-de-informe/${pedido.id}/descargo`, {
    contenido: { respuesta: RESPUESTA },
    firmadoEn: "2027-07-08T08:00:00-03:00",
    recibidoEn: "2027-07-08T09:00:00-03:00",
  });
  const pendiente = await crear(usuario, `/sucesos/${id}/pedidos-de-informe`, {
    agente: { legajo: "LEG-2" },
    contenido: { preguntas: "Indique la velocidad" },
    notificadoEn: "2027-07-07T10:00:00-03:00",
  });
  return { id, testigo, victima, informe, denuncia, pedido, descargo, pendiente };
}

const lecturasAuditadas = async (sucesoId: string) => {
  const { rows } = await sql<{ accion: string; actor: string; despues: unknown; texto: string }>`
    select accion, actor, despues, despues::text as texto from auditoria.registro
    where recurso = ${`sucesos.datos-reservados/${sucesoId}`} order by secuencia`.execute(entorno.db);
  return rows;
};

describe("lectura de los datos reservados con el rol", () => {
  it("REQ-SUC-024: devuelve testigos, víctimas, lesiones, la denuncia y el informe /03, sin caché", async () => {
    const r = await sucesoConReservados();
    const respuesta = await pedir(RESERVADO, "POST", lectura(r.id), { motivo: `  ${MOTIVO}  ` });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.headers["cache-control"]).toBe("no-store");
    const leido = respuesta.json();
    expect(leido.sucesoId).toBe(r.id);
    // Con la hora fija del test se registran en el mismo instante: el orden entre ellos no está dado.
    expect(leido.personas).toHaveLength(2);
    expect(leido.personas).toEqual(
      expect.arrayContaining([
        {
          id: r.testigo.id,
          rol: "testigo",
          ...TESTIGO,
          legajo: null,
          lesiones: null,
          registradaEn: r.testigo.registradaEn,
        },
        {
          id: r.victima.id,
          rol: "victima",
          ...VICTIMA,
          documento: null,
          legajo: null,
          domicilio: null,
          contacto: null,
          registradaEn: r.victima.registradaEn,
        },
      ]),
    );
    expect(leido.documentos).toHaveLength(2);
    expect(leido.documentos).toEqual(
      expect.arrayContaining([
        {
          id: r.informe.id,
          tipo: "informe_tercero",
          nombre: r.informe.nombre,
          formulario: "SO-PE-001/03",
          versiones: [
            {
              numero: 1,
              contenido: { testigos: `${TESTIGO.nombre}, ${TESTIGO.documento}` },
              huella: expect.stringMatching(/^[0-9a-f]{64}$/),
              motivo: null,
              registradaEn: expect.any(String),
            },
          ],
        },
        {
          id: r.denuncia.id,
          tipo: "denuncia",
          nombre: r.denuncia.nombre,
          formulario: r.denuncia.formulario,
          versiones: [
            expect.objectContaining({ numero: 1, contenido: expect.objectContaining({ numero: "D-4455/27" }) }),
            expect.objectContaining({
              numero: 2,
              contenido: expect.objectContaining({ numero: "D-4456/27" }),
              motivo: "Número de denuncia mal transcripto",
            }),
          ],
        },
      ]),
    );
  });

  it("REQ-SUC-007: devuelve los pedidos de informe con el agente y lo que se le pidió, y cada descargo con lo que respondió", async () => {
    const r = await sucesoConReservados();
    const respuesta = await pedir(RESERVADO, "POST", lectura(r.id), { motivo: MOTIVO });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json().pedidosDeInforme).toEqual([
      {
        id: r.pedido.id,
        notificadoEn: iso("2027-07-07T09:00:00-03:00"),
        agente: AGENTE,
        contenido: { preguntas: PREGUNTA },
        huella: expect.stringMatching(/^[0-9a-f]{64}$/),
        descargo: {
          id: r.descargo.id,
          firmadoEn: iso("2027-07-08T08:00:00-03:00"),
          recibidoEn: iso("2027-07-08T09:00:00-03:00"),
          contenido: { respuesta: RESPUESTA },
          huella: expect.stringMatching(/^[0-9a-f]{64}$/),
        },
      },
      {
        id: r.pendiente.id,
        notificadoEn: iso("2027-07-07T10:00:00-03:00"),
        agente: { nombre: null, legajo: "LEG-2" },
        contenido: { preguntas: "Indique la velocidad" },
        huella: expect.stringMatching(/^[0-9a-f]{64}$/),
        descargo: null,
      },
    ]);
  });

  it("REQ-SUC-024: cada lectura queda auditada con el usuario, el suceso, los campos leídos y el id del motivo, que está completo en su tabla, nunca con los valores", async () => {
    const r = await sucesoConReservados();
    await pedir(RESERVADO, "POST", lectura(r.id), { motivo: `  ${MOTIVO}  ` });
    await pedir(RESERVADO, "POST", lectura(r.id), { motivo: "Reclamo de la aseguradora" });
    const auditadas = await lecturasAuditadas(r.id);
    expect(auditadas.map(({ accion, actor, despues }) => ({ accion, actor, despues }))).toEqual([
      {
        accion: "leer",
        actor: "usuario:u-reservados",
        despues: {
          sucesoId: r.id,
          motivo: "[reservado]",
          textosGuardados: [{ campo: "motivo", id: expect.stringMatching(/^tau_/) }],
          campos: [
            "personas.nombre",
            "personas.documento",
            "personas.domicilio",
            "personas.contacto",
            "personas.lesiones",
            "documentos.informe_tercero",
            "documentos.denuncia",
            "pedidosDeInforme.agente.nombre",
            "pedidosDeInforme.agente.legajo",
            "pedidosDeInforme.contenido",
            "descargos.contenido",
          ],
        },
      },
      expect.objectContaining({ despues: expect.objectContaining({ motivo: "[reservado]" }) }),
    ]);
    const motivos = await Promise.all(auditadas.map(({ despues }) => entorno.textosGuardados(despues)));
    expect(motivos).toEqual([{ motivo: MOTIVO }, { motivo: "Reclamo de la aseguradora" }]);
    const valores = [
      ...Object.values(TESTIGO),
      ...Object.values(VICTIMA),
      ...Object.values(AGENTE),
      PREGUNTA,
      RESPUESTA,
      MOTIVO,
      "Reclamo de la aseguradora",
    ];
    for (const { texto } of auditadas) for (const valor of valores) expect(texto).not.toContain(valor);
  });

  it("REQ-SUC-024: el motivo es obligatorio; sin él no devuelve nada ni audita", async () => {
    const r = await sucesoConReservados();
    for (const cuerpo of [{}, { motivo: "" }, { motivo: "   " }]) {
      const respuesta = await pedir(RESERVADO, "POST", lectura(r.id), cuerpo);
      expect([400, 422], respuesta.body).toContain(respuesta.statusCode);
      expect(respuesta.body).not.toContain(TESTIGO.nombre);
    }
    expect(await lecturasAuditadas(r.id)).toEqual([]);
  });

  it("REQ-SUC-024: un suceso sin datos reservados cargados devuelve listas vacías y audita sin campos", async () => {
    const id = await suceso(CONCESIONARIO);
    const respuesta = await pedir(RESERVADO, "POST", lectura(id), { motivo: MOTIVO });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toEqual({ sucesoId: id, personas: [], documentos: [], pedidosDeInforme: [] });
    const auditadas = await lecturasAuditadas(id);
    expect(auditadas.map((a) => a.despues)).toEqual([
      {
        sucesoId: id,
        motivo: "[reservado]",
        campos: [],
        textosGuardados: [{ campo: "motivo", id: expect.stringMatching(/^tau_/) }],
      },
    ]);
    expect(await entorno.textosGuardados(auditadas[0]?.despues)).toEqual({ motivo: MOTIVO });
  });
});

describe("quién no los lee", () => {
  it("REQ-SUC-024: un concesionario sin el rol, un subcontratista, un operador y la CNRT reciben 403", async () => {
    const r = await sucesoConReservados();
    const sinElRol = [
      CONCESIONARIO,
      subcontratistaDe(EMPRESA, ["c3"]),
      operadorDe(EMPRESA),
      CNRT,
      // Solo el rol reservado: no permite ninguna acción por sí solo (ADR 0004).
      { ...RESERVADO, id: "u-solo-reservados", roles: ["datos_reservados"] } satisfies Usuario,
    ];
    for (const usuario of sinElRol) {
      const respuesta = await pedir(usuario, "POST", lectura(r.id), { motivo: MOTIVO });
      expect(respuesta.statusCode, `${usuario.id}: ${respuesta.body}`).toBe(403);
      expect(respuesta.body).not.toContain(TESTIGO.nombre);
    }
    expect(await lecturasAuditadas(r.id)).toEqual([]);
  });

  it("REQ-SUC-007: con el rol pero de otra empresa o de otro ramal, 404 con el id pedido y sin auditar la lectura", async () => {
    const ajena = await sucesoConReservados(concesionarioDe("emp-reservados-otra"));
    const deOtraEmpresa = await pedir(RESERVADO, "POST", lectura(ajena.id), { motivo: MOTIVO });
    expect(deOtraEmpresa.statusCode).toBe(404);
    expect(deOtraEmpresa.json().detail).toContain(ajena.id);

    const enC3 = await sucesoConReservados();
    const deOtroRamal = await pedir(RESERVADO_C14, "POST", lectura(enC3.id), { motivo: MOTIVO });
    expect(deOtroRamal.statusCode).toBe(404);
    expect(deOtroRamal.body).not.toContain(TESTIGO.nombre);

    const inexistente = await pedir(RESERVADO, "POST", lectura("suc_no-existe"), { motivo: MOTIVO });
    expect(inexistente.statusCode).toBe(404);

    expect(await lecturasAuditadas(ajena.id)).toEqual([]);
    expect(await lecturasAuditadas(enC3.id)).toEqual([]);

    // El mismo usuario de C14 sí lee los de su ramal.
    const enC14 = await sucesoConReservados(CONCESIONARIO, "c14");
    expect((await pedir(RESERVADO_C14, "POST", lectura(enC14.id), { motivo: MOTIVO })).statusCode).toBe(200);
  });
});

describe("contrato publicado", () => {
  it("la ruta exige el rol de datos reservados y declara su esquema y sus errores RFC 9457 en el OpenAPI", async () => {
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { responses: Record<string, unknown>; summary: string }>>;
    };
    const operacion = documento.paths["/sucesos/{id}/datos-reservados/lecturas"]?.post;
    expect(operacion?.summary).toBeTruthy();
    expect(Object.keys(operacion?.responses ?? {})).toEqual(
      expect.arrayContaining(["200", "400", "401", "403", "404", "422"]),
    );
  });
});
