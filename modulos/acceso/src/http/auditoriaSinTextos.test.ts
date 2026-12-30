// La auditoría y los eventos sin los textos que pueden nombrar a una persona (T1-502; REQ-PLA-003; Ley 25.326, arts. 4, 9
// y 10; técnico 9.2.6), por HTTP, contra PostgreSQL real (ADR 0006) y con `crm_app`, la credencial de la API. Un solo
// recorrido carga cada texto escrito a mano del módulo por su ruta, y después se busca su valor en toda la auditoría y en
// todo el outbox. Los fundamentos, los motivos y el resumen de cambios quedan en claro, como dice `plan/decisiones.md`.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

const RESERVADO = "[reservado]";
const PROCEDIMIENTO = "/acceso/procedimiento/versiones";
const MODELO = "/acceso/convenio-modelo/versiones";
const { concesionarioA, concesionarioB, operadorNorte } = USUARIOS;

let entorno: Entorno;

const fijar = (dia: string) => entorno.reloj.fijar(`${dia}T10:00:00-03:00`);

async function enviar(usuario: Usuario, url: string, cuerpo?: object) {
  const respuesta = await entorno.app.inject({
    method: "POST",
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo ? { payload: cuerpo } : {}),
  });
  expect([200, 201], `${url}: ${respuesta.body}`).toContain(respuesta.statusCode);
  return respuesta.json();
}

type Lado = Record<string, unknown> & { textosGuardados?: { campo: string; id: string }[] };
type Registro = { accion: string; recurso: string; antes: Lado | null; despues: Lado };

const auditoria = async (recurso = "%") =>
  (
    await sql<Registro>`select accion, recurso, antes, despues from auditoria.registro
                         where recurso like ${recurso} order by secuencia`.execute(entorno.dbDuena)
  ).rows;

/** Todo lo que quedó en la cadena de auditoría y en el outbox, como texto. */
const todoLoGuardado = async () => {
  const { rows } = await sql<{ t: string }>`
    select r::text as t from auditoria.registro r union all select o::text from eventos.outbox o`.execute(
    entorno.dbDuena,
  );
  return rows.map((r) => r.t).join("\n");
};

const textos = async () =>
  (
    await sql<{ id: string; recurso: string; campo: string; texto: string; empresa_id: string }>`
      select id, recurso, campo, texto, empresa_id from acceso.textos_de_la_auditoria`.execute(entorno.db)
  ).rows;

/** Lo que decía cada texto reservado de un lado, buscado por el id que lleva la auditoría. */
async function reconstruido(lado: Lado | null | undefined) {
  const filas = await textos();
  return Object.fromEntries(
    (lado?.textosGuardados ?? []).map(({ campo, id }) => [campo, filas.find((f) => f.id === id)?.texto]),
  );
}

/** Cada texto que se carga y no puede estar en la auditoría ni en los eventos, con el campo con el que se guarda. */
const RESERVADOS: [campo: string, texto: string][] = [
  ["razonSocial", "Rosa Razón"],
  ["inscripcion.numero", "RNOF de Nora Número"],
  ["inscripcion.constancia", "Constancia a nombre de Celia Constancia"],
  ["descripcion", "Trenes de granos para Delia Descripción"],
  ["descripcion", "Contenedores de Darío Descripción"],
  ["clausulas.acceso", "Acceso: contacto Ana Acceso"],
  ["clausulas.seguridadYMantenimiento", "Seguridad: responsable Saúl Seguridad"],
  ["clausulas.peaje", "Peaje: paga Pedro Peaje"],
  ["clausulas.resolucionDeConflictos", "Conflictos: árbitro Raúl Resolución"],
  ["adendas[].referencia", "Adenda que firmó Aldo Adenda"],
  ["titulo", "Procedimiento de Tito Título"],
  ["referencia", "Expediente de Rita Referencia"],
  ["presentacion.constancia", "Nota recibida por Paula Presentación"],
  ["aprobacion.acto", "Resolución firmada por Abel Acto"],
  ["respuesta.constancia", "Nota observada por Romina Respuesta"],
];

/** Los que quedan en claro: fundamentos, motivos y observaciones técnicas (`plan/decisiones.md`, 2026-12-25). */
const EN_CLARO = [
  "Declaración jurada de no vinculación",
  "Pasó a integrar el mismo grupo",
  "Sin capacidad en la franja pedida",
  "Suma el plazo de respuesta",
  "Se cargó la fecha equivocada",
];

let operador: { id: string; razonSocial: string };
let concesionaria: { id: string };
let solicitud: { id: string };
let rechazada: { id: string };
let convenio: { id: string };
let procedimiento: { id: string };
let observada: { id: string };

const crearVersion = (ruta: string, cambios: object = {}) =>
  enviar(concesionarioA, ruta, { titulo: "Versión", referencia: "EX-2026-0001", ...cambios });
const presentar = (ruta: string, id: string, presentadaEl: string, cambios: object = {}) =>
  enviar(concesionarioA, `${ruta}/${id}/presentacion`, { presentadaEl, constancia: "Nota 1/2026", ...cambios });
const aprobarVersion = (ruta: string, id: string, aprobadaEl: string, acto = "Resolución 1/2026") =>
  enviar(concesionarioB, `${ruta}/${id}/aprobacion`, { aprobadaEl, acto });

beforeAll(async () => {
  entorno = await prepararEntorno();
  fijar("2026-06-10");
  operador = await enviar(concesionarioA, "/acceso/operadores", {
    operadorEmpresaId: "cargas-norte",
    razonSocial: "Rosa Razón",
    linea: "belgrano",
    inscripcion: {
      numero: "RNOF de Nora Número",
      inscriptoEl: "2026-05-10",
      constancia: "Constancia a nombre de Celia Constancia",
    },
    vinculacion: {
      vinculado: false,
      vigenteDesde: "2026-05-10",
      fundamento: "Declaración jurada de no vinculación",
    },
  });
  await enviar(concesionarioB, `/acceso/operadores/${operador.id}/vinculacion`, {
    vinculado: true,
    causa: "mismo_grupo",
    vigenteDesde: "2026-06-01",
    fundamento: "Pasó a integrar el mismo grupo",
  });
  concesionaria = await enviar(concesionarioA, "/acceso/operadores", {
    operadorEmpresaId: "concesionaria",
    razonSocial: "Rosa Razón",
    linea: "belgrano",
    inscripcion: { numero: "RNOF-2", inscriptoEl: "2026-05-10", constancia: "Disposición 2/2026" },
    vinculacion: { vinculado: true, causa: "concesionario", vigenteDesde: "2026-05-10", fundamento: "Circular 4" },
  });
  await enviar(concesionarioB, `/acceso/operadores/${concesionaria.id}/confirmacion`);

  // El procedimiento pasa por todos sus estados: la segunda versión reemplaza a la primera al aprobarse.
  procedimiento = await crearVersion(PROCEDIMIENTO, {
    titulo: "Procedimiento de Tito Título",
    referencia: "Expediente de Rita Referencia",
    cambios: "Suma el plazo de respuesta",
  });
  await presentar(PROCEDIMIENTO, procedimiento.id, "2026-06-10", {
    constancia: "Nota recibida por Paula Presentación",
  });
  await aprobarVersion(PROCEDIMIENTO, procedimiento.id, "2026-06-10", "Resolución firmada por Abel Acto");
  const segunda = await crearVersion(PROCEDIMIENTO);
  await presentar(PROCEDIMIENTO, segunda.id, "2026-06-10");
  await aprobarVersion(PROCEDIMIENTO, segunda.id, "2026-06-10");

  // La fecha del modelo se cargó mal: se corrige con otra versión igual, con su motivo.
  const malCargada = await crearVersion(MODELO);
  await presentar(MODELO, malCargada.id, "2026-06-01");
  const modelo = await crearVersion(MODELO);
  await presentar(MODELO, modelo.id, "2026-06-10", { correccion: "Se cargó la fecha equivocada" });

  solicitud = await enviar(operadorNorte, "/acceso/solicitudes", {
    linea: "belgrano",
    descripcion: "Trenes de granos para Delia Descripción",
  });
  await enviar(concesionarioA, `/acceso/solicitudes/${solicitud.id}/aprobacion`);
  rechazada = await enviar(operadorNorte, "/acceso/solicitudes", {
    linea: "belgrano",
    descripcion: "Contenedores de Darío Descripción",
  });
  await enviar(concesionarioA, `/acceso/solicitudes/${rechazada.id}/rechazo`, {
    fundamento: "Sin capacidad en la franja pedida",
  });

  // El modelo es utilizable por silencio desde el 3 de julio; al aprobarse otro, el convenio lleva su adenda.
  fijar("2026-07-10");
  convenio = await enviar(concesionarioA, "/acceso/convenios", {
    solicitudId: solicitud.id,
    firmadoPorOperadorEl: "2026-07-05",
    firmadoPorConcesionarioEl: "2026-07-05",
    clausulas: {
      acceso: "Acceso: contacto Ana Acceso",
      seguridadYMantenimiento: "Seguridad: responsable Saúl Seguridad",
      peaje: "Peaje: paga Pedro Peaje",
      resolucionDeConflictos: "Conflictos: árbitro Raúl Resolución",
    },
    modeloVersionId: modelo.id,
  });
  const aprobado = await crearVersion(MODELO);
  await presentar(MODELO, aprobado.id, "2026-07-10");
  await aprobarVersion(MODELO, aprobado.id, "2026-07-10");
  await enviar(concesionarioA, `/acceso/convenios/${convenio.id}/adendas`, {
    modeloVersionId: aprobado.id,
    firmadaEl: "2026-07-10",
    referencia: "Adenda que firmó Aldo Adenda",
  });
  observada = await crearVersion(MODELO);
  await presentar(MODELO, observada.id, "2026-07-10");
  await enviar(concesionarioB, `${MODELO}/${observada.id}/respuesta`, {
    resultado: "observada",
    respondidaEl: "2026-07-10",
    constancia: "Nota observada por Romina Respuesta",
  });
});

afterAll(() => entorno?.cerrar());

describe("los textos escritos a mano del acceso abierto", () => {
  it.each(RESERVADOS)(
    "REQ-PLA-003: %s no aparece en la auditoría ni en los eventos y está en la tabla reservada",
    async (campo, texto) => {
      expect(await todoLoGuardado()).not.toContain(texto);
      expect(await textos()).toContainEqual(expect.objectContaining({ campo, texto }));
    },
  );

  it("REQ-PLA-003: los fundamentos, los motivos y el resumen de cambios quedan en claro en la auditoría", async () => {
    const registros = JSON.stringify(await auditoria());
    for (const texto of EN_CLARO) expect(registros).toContain(texto);
    const guardados = JSON.stringify(await textos());
    for (const texto of EN_CLARO) expect(guardados).not.toContain(texto);
  });

  it("REQ-PLA-003: cada registro lleva «[reservado]», el lugar y el id de cada texto, de su recurso y sin repetir filas", async () => {
    const [alta] = await auditoria(`acceso.operador/${operador.id}`);
    expect(alta?.despues).toMatchObject({
      razonSocial: RESERVADO,
      inscripcion: { numero: RESERVADO, constancia: RESERVADO, inscriptoEl: "2026-05-10", venceEl: null },
      vinculacion: { fundamento: "Declaración jurada de no vinculación" },
      operadorEmpresaId: "cargas-norte",
    });
    expect(await reconstruido(alta?.despues)).toEqual({
      razonSocial: "Rosa Razón",
      "inscripcion.numero": "RNOF de Nora Número",
      "inscripcion.constancia": "Constancia a nombre de Celia Constancia",
    });

    const filas = await textos();
    const claves = filas.map((f) => JSON.stringify([f.recurso, f.campo, f.texto]));
    expect(new Set(claves).size).toBe(claves.length);
    for (const registro of await auditoria("acceso.%")) {
      for (const lado of [registro.antes, registro.despues]) {
        const tapados = JSON.stringify(lado).split(RESERVADO).length - 1;
        expect(lado?.textosGuardados ?? []).toHaveLength(tapados);
        for (const { id } of lado?.textosGuardados ?? []) {
          expect(filas.find((f) => f.id === id)?.recurso).toBe(registro.recurso);
        }
      }
    }
  });

  it("REQ-PLA-003: el antes y el después se reconstruyen con sus ids, también al reemplazar, responder, resolver y ajustar", async () => {
    const confirmacion = (await auditoria(`acceso.operador/${concesionaria.id}`)).at(-1);
    expect(confirmacion?.accion).toBe("confirmar-alta");
    expect(confirmacion?.antes?.textosGuardados).toHaveLength(3);
    expect(confirmacion?.despues.textosGuardados).toEqual(confirmacion?.antes?.textosGuardados);

    const reemplazo = (await auditoria(`acceso.procedimiento/${procedimiento.id}`)).at(-1);
    expect(reemplazo?.accion).toBe("reemplazar");
    const completa = {
      titulo: "Procedimiento de Tito Título",
      referencia: "Expediente de Rita Referencia",
      "presentacion.constancia": "Nota recibida por Paula Presentación",
      "aprobacion.acto": "Resolución firmada por Abel Acto",
    };
    expect(await reconstruido(reemplazo?.antes)).toEqual(completa);
    expect(await reconstruido(reemplazo?.despues)).toEqual(completa);

    const respuesta = (await auditoria(`acceso.convenio-modelo/${observada.id}`)).at(-1);
    expect(await reconstruido(respuesta?.antes)).not.toHaveProperty("respuesta.constancia");
    expect(await reconstruido(respuesta?.despues)).toMatchObject({
      "respuesta.constancia": "Nota observada por Romina Respuesta",
    });

    const rechazo = (await auditoria(`acceso.solicitud/${rechazada.id}`)).at(-1);
    expect(rechazo?.despues).toMatchObject({
      descripcion: RESERVADO,
      rechazo: { motivo: "fundado", fundamento: "Sin capacidad en la franja pedida" },
    });
    expect(await reconstruido(rechazo?.despues)).toEqual({ descripcion: "Contenedores de Darío Descripción" });

    const ajuste = (await auditoria(`acceso.convenio/${convenio.id}`)).at(-1);
    const clausulas = {
      "clausulas.acceso": "Acceso: contacto Ana Acceso",
      "clausulas.seguridadYMantenimiento": "Seguridad: responsable Saúl Seguridad",
      "clausulas.peaje": "Peaje: paga Pedro Peaje",
      "clausulas.resolucionDeConflictos": "Conflictos: árbitro Raúl Resolución",
    };
    expect(await reconstruido(ajuste?.antes)).toEqual(clausulas);
    expect(await reconstruido(ajuste?.despues)).toEqual({
      ...clausulas,
      "adendas[0].referencia": "Adenda que firmó Aldo Adenda",
    });
  });

  it("REQ-PLA-003: el evento del alta de un operador, versión 2, sale sin la razón social ni el número de inscripción", async () => {
    const { rows } = await sql<{ version: number; datos: object }>`
      select version, datos from eventos.outbox
       where tipo = 'acceso.operador-registrado' and datos->>'operadorId' = ${operador.id}`.execute(entorno.dbDuena);
    expect(rows).toEqual([
      {
        version: 2,
        datos: {
          operadorId: operador.id,
          empresaId: "concesionaria",
          operadorEmpresaId: "cargas-norte",
          linea: "belgrano",
          inscripcion: { inscriptoEl: "2026-05-10", venceEl: null },
          vinculacion: {
            vinculado: false,
            causa: null,
            vigenteDesde: "2026-05-10",
            fundamento: "Declaración jurada de no vinculación",
          },
          esLaConcesionaria: false,
          altaConfirmada: true,
          conservarHasta: "2087-02-28",
        },
      },
    ]);
  });

  it("REQ-PLA-003: la API sigue mostrando los textos a quien puede ver el registro", async () => {
    const respuesta = await entorno.app.inject({
      url: `/acceso/operadores/${operador.id}`,
      headers: { authorization: `Bearer ${await entorno.token(operadorNorte)}` },
    });
    expect(respuesta.json()).toMatchObject({
      razonSocial: "Rosa Razón",
      inscripcion: {
        numero: "RNOF de Nora Número",
        constancia: "Constancia a nombre de Celia Constancia",
      },
    });
  });

  it("REQ-PLA-003: al resolver una solicitud cargada antes de la tabla, lo que decía se guarda en ese momento", async () => {
    // Una fila sin sus textos guardados, como las de antes de la migración 0005: la agrega la credencial de la aplicación.
    const id = "sol_00000000-0000-4000-8000-000000000502";
    await sql`
      insert into acceso.solicitudes (id, empresa_id, operador_empresa_id, linea, descripcion, conservar_hasta,
        registrado_por)
      values (${id}, 'cargas-norte', 'cargas-norte', 'belgrano', 'Pedido de Vera Vieja', '2087-02-28',
        'usuario:u-op-norte')`.execute(entorno.db);
    await enviar(concesionarioA, `/acceso/solicitudes/${id}/rechazo`, { fundamento: "Fuera de término" });
    const [rechazo] = await auditoria(`acceso.solicitud/${id}`);
    expect(await reconstruido(rechazo?.antes)).toEqual({ descripcion: "Pedido de Vera Vieja" });
    expect(rechazo?.despues.textosGuardados).toEqual(rechazo?.antes?.textosGuardados);
    expect(await todoLoGuardado()).not.toContain("Vera Vieja");
  });

  it("REQ-PLA-003: la fila de cada texto lleva la empresa y la conservación del registro, y quién hizo el cambio con el que se guardó", async () => {
    const fila = async (recurso: string) =>
      (
        await sql`select campo, texto, empresa_id, conservar_hasta::text, registrado_por
                    from acceso.textos_de_la_auditoria where recurso = ${recurso}`.execute(entorno.db)
      ).rows;
    // La solicitud es de la empresa del operador, no de la concesionaria que la aprueba después.
    expect(await fila(`acceso.solicitud/${solicitud.id}`)).toEqual([
      {
        campo: "descripcion",
        texto: "Trenes de granos para Delia Descripción",
        empresa_id: "cargas-norte",
        conservar_hasta: "2087-02-28",
        registrado_por: `usuario:${operadorNorte.id}`,
      },
    ]);
    // Una anterior a la tabla, con otra conservación: la guarda quien la rechaza, con la empresa y la fecha de la solicitud.
    const id = "sol_00000000-0000-4000-8000-000000000503";
    await sql`
      insert into acceso.solicitudes (id, empresa_id, operador_empresa_id, linea, descripcion, conservar_hasta,
        registrado_por)
      values (${id}, 'cargas-norte', 'cargas-norte', 'belgrano', 'Pedido de Vito Viejo', '2090-05-31',
        'usuario:u-op-norte')`.execute(entorno.db);
    await enviar(concesionarioA, `/acceso/solicitudes/${id}/rechazo`, { fundamento: "Fuera de término" });
    expect(await fila(`acceso.solicitud/${id}`)).toEqual([
      {
        campo: "descripcion",
        texto: "Pedido de Vito Viejo",
        empresa_id: "cargas-norte",
        conservar_hasta: "2090-05-31",
        registrado_por: `usuario:${concesionarioA.id}`,
      },
    ]);
  });

  it("REQ-PLA-003: dos campos con el mismo texto guardan dos filas, cada una con su campo", async () => {
    const igual = "Texto igual de Iris Igual";
    const version = await crearVersion(PROCEDIMIENTO, { titulo: igual, referencia: igual });
    const recurso = `acceso.procedimiento/${version.id}`;
    const filas = (await textos()).filter((f) => f.recurso === recurso);
    expect(filas.map(({ campo, texto }) => [campo, texto]).sort()).toEqual([
      ["referencia", igual],
      ["titulo", igual],
    ]);
    const [alta] = await auditoria(recurso);
    const porCampo = Object.fromEntries((alta?.despues.textosGuardados ?? []).map(({ campo, id }) => [campo, id]));
    expect(porCampo).toEqual(Object.fromEntries(filas.map(({ campo, id }) => [campo, id])));
  });

  it.each(["auditoria.registro", "acceso.textos_de_la_auditoria", "eventos.outbox"])(
    "REQ-PLA-003: el cambio, la fila del texto, la auditoría y el evento van en una sola transacción: si falla %s no queda ninguno",
    async (tabla) => {
      const id = "sol_00000000-0000-4000-8000-000000000504";
      await sql`
        insert into acceso.solicitudes (id, empresa_id, operador_empresa_id, linea, descripcion, conservar_hasta,
          registrado_por)
        values (${id}, 'cargas-norte', 'cargas-norte', 'belgrano', 'Pedido de Tina Todo', '2087-02-28',
          'usuario:u-op-norte') on conflict do nothing`.execute(entorno.db);
      const quedo = async () =>
        (
          await sql`
            select (select jsonb_agg(s order by s.id) from acceso.solicitudes s) as solicitudes,
                   (select count(*)::int from acceso.textos_de_la_auditoria) as textos,
                   (select count(*)::int from auditoria.registro where recurso like 'acceso.%') as auditados,
                   (select count(*)::int from eventos.outbox) as eventos`.execute(entorno.dbDuena)
        ).rows[0];
      const intentar = async (usuario: Usuario, url: string, payload: object) =>
        (
          await entorno.app.inject({
            method: "POST",
            url,
            headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
            payload,
          })
        ).statusCode;
      const antes = await quedo();
      await sql`create or replace function acceso.falla_de_prueba() returns trigger language plpgsql as $$
        begin raise exception 'falla de prueba'; end $$`.execute(entorno.dbDuena);
      await sql`create trigger falla_de_prueba before insert on ${sql.table(tabla)}
        for each row execute function acceso.falla_de_prueba()`.execute(entorno.dbDuena);
      try {
        const alta = { linea: "belgrano", descripcion: "Pedido nuevo de Nadia Nada" };
        expect(await intentar(operadorNorte, "/acceso/solicitudes", alta)).toBe(500);
        expect(
          await intentar(concesionarioA, `/acceso/solicitudes/${id}/rechazo`, { fundamento: "Fuera de término" }),
        ).toBe(500);
      } finally {
        await sql`drop trigger falla_de_prueba on ${sql.table(tabla)}`.execute(entorno.dbDuena);
      }
      expect(await quedo()).toEqual(antes);
    },
  );
});

describe("la ayuda de cada campo en el OpenAPI", () => {
  type Esquema = { description?: string; properties?: Record<string, Esquema> };
  const propiedad = (ruta: string, campo: string): string => {
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, { post: { requestBody: { content: Record<string, { schema: Esquema }> } } }>;
    };
    const cuerpo = documento.paths[ruta]?.post.requestBody.content["application/json"]?.schema;
    return campo.split(".").reduce<Esquema | undefined>((e, c) => e?.properties?.[c], cuerpo)?.description ?? "";
  };

  it.each([
    ["/acceso/operadores", "vinculacion.fundamento"],
    ["/acceso/operadores/{id}/vinculacion", "fundamento"],
    ["/acceso/solicitudes/{id}/rechazo", "fundamento"],
    ["/acceso/procedimiento/versiones", "cambios"],
    ["/acceso/criterios-de-asignacion", "cambios"],
    ["/acceso/convenio-modelo/versiones/{id}/presentacion", "correccion"],
  ])("REQ-PLA-003: en %s, %s pide no escribir nombres ni datos de personas", (ruta, campo) => {
    expect(propiedad(ruta, campo)).toMatch(/No escribas nombres ni datos de personas/);
  });

  it.each([
    ["/acceso/operadores", "razonSocial"],
    ["/acceso/operadores", "inscripcion.numero"],
    ["/acceso/operadores", "inscripcion.constancia"],
    ["/acceso/solicitudes", "descripcion"],
    ["/acceso/convenios", "clausulas.peaje"],
    ["/acceso/convenios/{id}/adendas", "referencia"],
    ["/acceso/criterios-de-asignacion", "factores.eficiencia.medicion"],
    ["/acceso/procedimiento/versiones", "titulo"],
    ["/acceso/procedimiento/versiones", "referencia"],
    ["/acceso/procedimiento/versiones/{id}/presentacion", "constancia"],
    ["/acceso/procedimiento/versiones/{id}/aprobacion", "acto"],
    ["/acceso/procedimiento/versiones/{id}/respuesta", "constancia"],
  ])("REQ-PLA-003: en %s, %s dice que se guarda reservado", (ruta, campo) => {
    expect(propiedad(ruta, campo)).toMatch(/Se guarda reservado/);
  });

  it("REQ-ACC-019: la ayuda de la medición dice quién la ve al publicarse y que no sale en la exportación sin los reservados", () => {
    const ayuda = propiedad("/acceso/criterios-de-asignacion", "factores.eficiencia.medicion");
    expect(ayuda).toMatch(/Al publicar la versión la ve cualquier usuario/);
    expect(ayuda).toMatch(/la auditoría lleva solo un compromiso con sal/);
    expect(ayuda).toMatch(/no sale en una exportación sin los datos reservados, tampoco si está publicada/);
  });
});
