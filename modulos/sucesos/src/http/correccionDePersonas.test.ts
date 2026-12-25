// Corregir el conductor o el jefe de tren conserva lo que decía (T1-485; REQ-SUC-016, REQ-SUC-017 y REQ-PLA-003; Ley 25.326,
// art. 4; contrato 24.3.3): por la API y como `crm_app` (ADR 0011), contra PostgreSQL real (ADR 0006). Los nombres y los
// legajos son inventados.
import { createHash } from "node:crypto";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";

const RESERVADO = "[reservado]";
const A = concesionarioDe("emp-corrige-personas");
const A_RESERVADOS: Usuario = { ...A, id: "u-corrige-res", roles: ["concesionario", "datos_reservados"] };

const CAMPOS = ["conductor", "jefeTren"] as const;
type Campo = (typeof CAMPOS)[number];
const rolDe = (campo: Campo) => (campo === "conductor" ? "conductor" : "jefe_tren");

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno({
    reloj: relojFijo("2027-07-08T12:00:00-03:00"),
    empresaConcesionaria: A.empresa,
    conAlmacen: true,
  });
  // La API atiende con la credencial de la aplicación; las inspecciones van con la dueña (`entorno.db`).
  entorno.dependencias.db = entorno.base.dbApp;
}, 120_000);

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

const alta = (cambios: Record<string, unknown>) =>
  ok(
    pedir(A, "POST", "/sucesos", {
      linea: "belgrano",
      ramal: "c3",
      km: 210.5,
      horaSuceso: "2027-07-08T06:00:00-03:00",
      horaConocimiento: "2027-07-08T06:10:00-03:00",
      clase: "accidente",
      categoria: "otros",
      subtipo: "vandalismo_hurto",
      gravedad: "accidente_leve",
      interrumpe: false,
      ...cambios,
    }),
    201,
  );

const corregir = (id: string, version: number, cambios: Record<string, unknown>) =>
  pedir(A, "PATCH", `/sucesos/${id}`, { version, ...cambios });

type Persona = { id: string; nombre: string | null; legajo: string | null };

/** La persona de ese rol, leída con la credencial dueña. */
async function personaDe(sucesoId: string, campo: Campo): Promise<Persona> {
  const { rows } = await sql<Persona>`
    select id, nombre, legajo from sucesos.personas_del_suceso
    where suceso_id = ${sucesoId} and rol = ${rolDe(campo)}`.execute(entorno.db);
  expect(rows).toHaveLength(1);
  return rows[0] as Persona;
}

type Registro = { accion: string; actor: string; antes: Record<string, unknown>; despues: Record<string, unknown> };
const auditadosDe = async (recurso: string) =>
  (
    await sql<Registro>`
      select accion, actor, antes, despues from auditoria.registro where recurso = ${recurso}
      order by secuencia`.execute(entorno.db)
  ).rows;
const correcciones = async (persona: Persona) => auditadosDe(`sucesos.persona/${persona.id}`);

/** Lo que cambia con cualquier escritura del suceso: si algo se guardó a medias, se ve acá. */
async function fotoDe(sucesoId: string) {
  const { rows } = await sql`
    select s.version, s.clima, s.actualizado_en,
      (select jsonb_agg(to_jsonb(p) order by p.id) from sucesos.personas_del_suceso p where p.suceso_id = s.id) as personas,
      (select count(*)::int from sucesos.textos_de_la_auditoria t where t.suceso_id = s.id) as textos,
      (select count(*)::int from auditoria.registro) as auditados,
      (select count(*)::int from eventos.outbox) as eventos
    from sucesos.sucesos s where s.id = ${sucesoId}`.execute(entorno.db);
  return rows[0];
}

/** Ni el valor ni su huella: la de un legajo se adivina. */
async function sinRastro(...valores: string[]) {
  const { rows } = await sql<{ fila: string }>`
    select row_to_json(r)::text as fila from auditoria.registro r
    union all select row_to_json(o)::text from eventos.outbox o`.execute(entorno.db);
  expect(rows.length).toBeGreaterThan(0);
  for (const valor of valores) {
    const huella = createHash("sha256").update(valor).digest("hex");
    expect(rows.filter(({ fila }) => fila.includes(valor) || fila.includes(huella))).toEqual([]);
  }
}

it("REQ-SUC-016: la API de estos tests atiende como crm_app", async () => {
  const { rows } = await sql`select current_user as usuario`.execute(entorno.dependencias.db);
  expect(rows).toEqual([{ usuario: "crm_app" }]);
});

describe.each(CAMPOS)("corregir %s", (campo) => {
  it("REQ-SUC-016, REQ-PLA-003: corregir solo el nombre y después solo el legajo conserva el otro, guarda cada valor pisado y la auditoría dice qué dato cambió, de quién y el id, sin el valor", async () => {
    const { id } = await alta({ [campo]: { nombre: "Nemesio Antes", legajo: "LEG-10001" } });
    const persona = await personaDe(id, campo);
    // La conservación de la persona se extendió: la de sus valores anteriores es la misma (contrato 24.3.3).
    await sql`update sucesos.personas_del_suceso set conservar_hasta = '2099-12-31' where id = ${persona.id}`.execute(
      entorno.db,
    );

    const conOtroNombre = await ok(corregir(id, 1, { [campo]: { nombre: " Nemesio Medio " } }));
    expect(conOtroNombre.version).toBe(2);
    expect(await personaDe(id, campo)).toEqual({ id: persona.id, nombre: "Nemesio Medio", legajo: "LEG-10001" });
    await ok(corregir(id, 2, { [campo]: { legajo: "LEG-10002" } }));
    expect(await personaDe(id, campo)).toEqual({ id: persona.id, nombre: "Nemesio Medio", legajo: "LEG-10002" });
    await ok(corregir(id, 3, { [campo]: { nombre: "Nemesio Final", legajo: "LEG-10003" } }));
    expect(await personaDe(id, campo)).toEqual({ id: persona.id, nombre: "Nemesio Final", legajo: "LEG-10003" });

    const registros = await correcciones(persona);
    const reservada = { id: persona.id, sucesoId: id, rol: rolDe(campo), nombre: RESERVADO, legajo: RESERVADO };
    const guardado = (campoGuardado: string) => ({ campo: campoGuardado, id: expect.stringMatching(/^tau_/) });
    const registro = (...campos: string[]) => ({
      accion: "modificar",
      actor: `usuario:${A.id}`,
      antes: { ...reservada, textosGuardados: campos.map(guardado) },
      despues: reservada,
    });
    expect(registros).toEqual([registro("nombre"), registro("legajo"), registro("nombre", "legajo")]);
    expect(await Promise.all(registros.map((r) => entorno.textosGuardados(r.antes)))).toEqual([
      { nombre: "Nemesio Antes" },
      { legajo: "LEG-10001" },
      { nombre: "Nemesio Medio", legajo: "LEG-10002" },
    ]);
    const { rows } = await sql`
      select distinct tipo, recurso, suceso_id, conservar_hasta::text from sucesos.textos_de_la_auditoria
      where suceso_id = ${id}`.execute(entorno.db);
    expect(rows).toEqual([
      {
        tipo: "valor_anterior",
        recurso: `sucesos.persona/${persona.id}`,
        suceso_id: id,
        conservar_hasta: "2099-12-31",
      },
    ]);

    // El evento dice qué cambió, solo por el nombre del campo.
    const eventos = await entorno.eventos("sucesos.suceso-actualizado", "sucesoId", id);
    expect(eventos.map((e) => e.cambios)).toEqual([[campo], [campo], [campo]]);
    await sinRastro("Nemesio Antes", "Nemesio Medio", "Nemesio Final", "LEG-10001", "LEG-10002", "LEG-10003");
  });

  it.each([
    ["nombre", null],
    ["nombre", "  "],
    ["legajo", null],
    ["legajo", ""],
  ] as const)(
    "REQ-SUC-016: %s en %j lo borra, lo borrado queda en la tabla y el otro dato se conserva",
    async (dato, vacio) => {
      const datos = { nombre: "Rufina Borrada", legajo: "LEG-20001" };
      const { id } = await alta({ [campo]: datos });
      const editado = await ok(corregir(id, 1, { [campo]: { [dato]: vacio } }));
      const persona = await personaDe(id, campo);
      expect(persona).toEqual({ id: persona.id, ...datos, [dato]: null });
      expect(editado.version).toBe(2);
      const registros = await correcciones(persona);
      expect(registros).toHaveLength(1);
      expect(registros[0]).toMatchObject({ antes: { [dato]: RESERVADO }, despues: { [dato]: null } });
      expect(await entorno.textosGuardados(registros[0]?.antes)).toEqual({ [dato]: datos[dato] });

      // Volver a cargarlo no pisa nada: la auditoría dice que antes no estaba.
      await ok(corregir(id, 2, { [campo]: { [dato]: "Rufina-2" } }));
      const [, segunda] = await correcciones(persona);
      expect(segunda).toMatchObject({ antes: { [dato]: null }, despues: { [dato]: RESERVADO } });
      expect(segunda?.antes).not.toHaveProperty("textosGuardados");
      await sinRastro("Rufina Borrada", "LEG-20001", "Rufina-2");
    },
  );

  it("REQ-SUC-016: no pedir ningún dato no agrega nada", async () => {
    const { id } = await alta({ [campo]: { nombre: "Casilda Igual", legajo: "LEG-30001" } });
    const inicial = await fotoDe(id);
    for (const pedido of [{}, null]) {
      const r = await ok(corregir(id, 1, { [campo]: pedido }));
      expect(r.version, JSON.stringify(pedido)).toBe(1);
      expect(await fotoDe(id), JSON.stringify(pedido)).toEqual(inicial);
    }
    // Con otro dato del suceso en el mismo pedido, cambia ese y nada más.
    await ok(corregir(id, 1, { [campo]: {}, clima: "Lluvia" }));
    const [evento] = await entorno.eventos("sucesos.suceso-actualizado", "sucesoId", id);
    expect(evento?.cambios).toEqual(["clima", "datosFaltantes"]);
    expect(await correcciones(await personaDe(id, campo))).toEqual([]);
  });

  // Ley 25.326, arts. 9 y 10: un dato reservado no se confirma fuera de su lectura auditada.
  it.each([
    ["el nombre", { nombre: " Casilda Igual " }, { nombre: "Casilda Otra" }],
    ["el legajo", { legajo: "LEG-30001" }, { legajo: "LEG-30002" }],
    ["los dos", { nombre: "Casilda Igual", legajo: "LEG-30001" }, { nombre: "Casilda Otra", legajo: "LEG-30002" }],
  ])(
    "REQ-SUC-016: mandar %s que ya estaba responde y publica lo mismo que mandar otro, y queda auditado sin valor pisado",
    async (_, acierta, yerra) => {
      const probar = async (pedido: object) => {
        const { id } = await alta({ [campo]: { nombre: "Casilda Igual", legajo: "LEG-30001" } });
        const r = await corregir(id, 1, { [campo]: pedido });
        expect(r.statusCode, r.body).toBe(200);
        // Lo propio de cada suceso: el id, el número y las horas en que se guardó.
        const sinLoPropio = (o: object) =>
          JSON.parse(
            JSON.stringify(o, (clave, valor) =>
              ["numero", "registradoEn", "actualizadoEn", "ocurridoEn"].includes(clave) ? undefined : valor,
            ).replaceAll(id, "suc_x"),
          );
        const registros = await correcciones(await personaDe(id, campo));
        const eventos = await entorno.eventos("sucesos.suceso-actualizado", "sucesoId", id);
        return { respuesta: sinLoPropio(r.json()), eventos: eventos.map(sinLoPropio), registros };
      };
      const acierto = await probar(acierta);
      const error = await probar(yerra);
      expect(acierto.respuesta).toEqual(error.respuesta);
      expect(acierto.respuesta.version).toBe(2);
      expect(acierto.eventos).toEqual(error.eventos);
      expect(acierto.eventos.map((e: { cambios: string[] }) => e.cambios)).toEqual([[campo]]);
      expect(acierto.registros).toHaveLength(1);
      expect(acierto.registros[0]).toMatchObject({ accion: "modificar", actor: `usuario:${A.id}` });
      expect(acierto.registros[0]?.antes).not.toHaveProperty("textosGuardados");
      expect(error.registros[0]?.antes).toHaveProperty("textosGuardados");
      await sinRastro("Casilda Igual", "Casilda Otra", "LEG-30001", "LEG-30002");
    },
  );

  it.each([
    ["los dos en null", { nombre: "Ovidio Unico", legajo: "LEG-40001" }, { nombre: null, legajo: null }],
    ["el nombre en null, sin legajo cargado", { nombre: "Ovidio Unico" }, { nombre: null }],
    ["el legajo vacío, sin nombre cargado", { legajo: "LEG-40001" }, { legajo: "" }],
  ])("REQ-SUC-016: si al borrar no queda ningún dato responde 422 y no guarda nada: %s", async (_, datos, pedido) => {
    const { id } = await alta({ [campo]: datos });
    const inicial = await fotoDe(id);
    const r = await corregir(id, 1, { [campo]: pedido, clima: "Lluvia" });
    expect(r.statusCode, r.body).toBe(422);
    expect(r.json()).toMatchObject({ codigo: "validacion", errores: [{ campo }] });
    expect(r.body).not.toMatch(/Ovidio|LEG-40001/);
    expect(await fotoDe(id)).toEqual(inicial);
  });

  it("REQ-SUC-016: cargar en la edición la persona que faltaba queda en la auditoría sin sus datos; vacía, no se carga ni es un error", async () => {
    const { id } = await alta({});
    const inicial = await fotoDe(id);
    await ok(corregir(id, 1, { [campo]: { nombre: null, legajo: " " } }));
    expect(await fotoDe(id)).toEqual(inicial);
    await ok(corregir(id, 1, { [campo]: { nombre: "Tomasa Nueva" } }));
    const persona = await personaDe(id, campo);
    expect(await correcciones(persona)).toEqual([
      {
        accion: "crear",
        actor: `usuario:${A.id}`,
        antes: null,
        despues: { id: persona.id, sucesoId: id, rol: rolDe(campo), nombre: RESERVADO, legajo: null },
      },
    ]);
    await sinRastro("Tomasa Nueva");
  });

  it("REQ-PLA-003: con dos correcciones a la vez entra una, la otra responde 409 y al repetirla no se pierde ningún valor", async () => {
    const { id } = await alta({ [campo]: { nombre: "Lázaro Original", legajo: "LEG-50001" } });
    // Las dos llegan con el suceso tomado por otra conexión: ninguna puede leer lo que dejó la otra antes de esperarla.
    let ambas: Promise<LightMyRequestResponse[]> | undefined;
    await entorno.db.transaction().execute(async (trx) => {
      await sql`select 1 from sucesos.sucesos where id = ${id} for update`.execute(trx);
      ambas = Promise.all([
        corregir(id, 1, { [campo]: { nombre: "Lázaro Primero" } }),
        corregir(id, 1, { [campo]: { nombre: "Lázaro Segundo" } }),
      ]);
      await expect
        .poll(async () => {
          const { rows } = await sql`select distinct pid from pg_locks l join pg_stat_activity a using (pid)
            where not l.granted and a.datname = current_database()`.execute(entorno.db);
          return rows.length;
        })
        .toBe(2);
    });
    const respuestas = (await ambas) ?? [];
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const [entro, perdio] =
      respuestas[0]?.statusCode === 200 ? ["Lázaro Primero", "Lázaro Segundo"] : ["Lázaro Segundo", "Lázaro Primero"];
    await ok(corregir(id, 2, { [campo]: { nombre: perdio } }));
    const persona = await personaDe(id, campo);
    expect(persona).toEqual({ id: persona.id, nombre: perdio, legajo: "LEG-50001" });
    expect(await Promise.all((await correcciones(persona)).map((r) => entorno.textosGuardados(r.antes)))).toEqual([
      { nombre: "Lázaro Original" },
      { nombre: entro },
    ]);
    await sinRastro("Lázaro Original", "Lázaro Primero", "Lázaro Segundo");
  });
});

it("REQ-SUC-016: la corrección, el valor anterior, la auditoría y el evento van en una sola transacción, y el error no lleva el dato", async () => {
  const { id } = await alta({ conductor: { nombre: "Benita Primera" } });
  const inicial = await fotoDe(id);
  await sql`create function sucesos.falla_t485() returns trigger language plpgsql as
    $$ begin raise exception 'falla a propósito'; end $$`.execute(entorno.db);
  try {
    for (const tabla of ["eventos.outbox", "auditoria.registro", "sucesos.textos_de_la_auditoria"]) {
      await sql`create trigger falla_t485 before insert on ${sql.table(tabla)}
        for each row execute function sucesos.falla_t485()`.execute(entorno.db);
      const r = await corregir(id, 1, { conductor: { nombre: "Benita Segunda" } });
      await sql`drop trigger falla_t485 on ${sql.table(tabla)}`.execute(entorno.db);
      expect(r.statusCode, tabla).toBe(500);
      expect(r.body).not.toContain("Benita");
      expect(await fotoDe(id), tabla).toEqual(inicial);
    }
  } finally {
    await sql`drop function sucesos.falla_t485() cascade`.execute(entorno.db);
  }
  await ok(corregir(id, 1, { conductor: { nombre: "Benita Segunda" } }));
});

it("REQ-SUC-026: con el arrollamiento registrado se corrige el nombre del conductor, pero todo pedido con su legajo da el mismo 409, sin decir si es el guardado", async () => {
  const { id } = await alta({
    categoria: "colision",
    subtipo: "arrollamiento",
    gravedad: "accidente_grave",
    victimas: { fatales: 1, heridosGraves: 0, heridosLeves: 0 },
    conductor: { nombre: "Dionisio Errado", legajo: "LEG-60001" },
  });
  expect(await entorno.eventos("sucesos.arrollamiento-registrado", "sucesoId", id)).toHaveLength(1);
  const inicial = await fotoDe(id);
  // El guardado, otro, y borrarlo; solo y con el nombre que ya está. Ninguna respuesta se distingue de las demás.
  const respuestas = new Set<string>();
  for (const nombre of [{}, { nombre: "Dionisio Errado" }]) {
    for (const legajo of ["LEG-60001", " LEG-60001 ", "LEG-60002", null, ""]) {
      const r = await corregir(id, 1, { conductor: { ...nombre, legajo } });
      expect(r.statusCode, r.body).toBe(409);
      const { instancia: _i, instance: _j, ...cuerpo } = r.json();
      respuestas.add(JSON.stringify(cuerpo));
      expect(await fotoDe(id)).toEqual(inicial);
    }
  }
  expect([...respuestas]).toHaveLength(1);
  await ok(corregir(id, 1, { conductor: { nombre: "Dionisio Corregido" } }));
  await ok(corregir(id, 2, { conductor: { nombre: null } }));
  const persona = await personaDe(id, "conductor");
  expect(persona).toEqual({ id: persona.id, nombre: null, legajo: "LEG-60001" });
  expect(await entorno.eventos("sucesos.arrollamiento-registrado", "sucesoId", id)).toHaveLength(1);
});

it("REQ-SUC-017: el expediente con los datos reservados lleva los valores anteriores de las personas; sin ellos, y la exportación general, no", async () => {
  const { id } = await alta({
    conductor: { nombre: "Eleuterio Viejo", legajo: "LEG-70001" },
    jefeTren: { nombre: "Fermina Vieja" },
  });
  await ok(
    corregir(id, 1, { conductor: { nombre: "Eleuterio Nuevo", legajo: null }, jefeTren: { nombre: "Fermina" } }),
  );
  const [conductor, jefe] = [await personaDe(id, "conductor"), await personaDe(id, "jefeTren")];
  const pedido = { autoridad: "Junta de Seguridad en el Transporte", motivo: "Nota 485", formato: "json" };
  type Exportacion = { archivos: { archivo: string; contenido: string }[] };
  const textos = (e: Exportacion): Record<string, string>[] =>
    JSON.parse(e.archivos.find((a) => a.archivo === "textos_de_la_auditoria.json")?.contenido ?? "null").filter(
      (f: Record<string, string>) => f.suceso_id === id,
    );

  const exportar = (cambios: object) =>
    ok(pedir(A_RESERVADOS, "POST", `/sucesos/${id}/exportacion`, { ...pedido, ...cambios }));
  const completo = await exportar({ incluirReservados: true });
  expect(
    textos(completo)
      .map((f) => [f.recurso, f.campo, f.texto])
      .sort(),
  ).toEqual(
    [
      [`sucesos.persona/${conductor.id}`, "legajo", "LEG-70001"],
      [`sucesos.persona/${conductor.id}`, "nombre", "Eleuterio Viejo"],
      [`sucesos.persona/${jefe.id}`, "nombre", "Fermina Vieja"],
    ].sort(),
  );
  for (const sinReservados of [
    await exportar({ incluirReservados: false }),
    await ok(pedir(A, "GET", "/sucesos/exportacion?formato=json")),
    await ok(pedir(A_RESERVADOS, "GET", "/sucesos/exportacion?formato=json")),
  ]) {
    expect(textos(sinReservados)).toHaveLength(3);
    for (const fila of textos(sinReservados)) expect(fila).not.toHaveProperty("texto");
    expect(JSON.stringify(sinReservados)).not.toMatch(/Eleuterio|Fermina|LEG-70001/);
  }
});

it("REQ-SUC-016: el OpenAPI de la edición dice qué pasa con lo que no viene, con null y si no queda ningún dato", () => {
  const { paths } = entorno.app.swagger() as unknown as {
    paths: Record<string, Record<string, { description?: string }>>;
  };
  const descripcion = paths["/sucesos/{id}"]?.patch?.description ?? "";
  expect(descripcion).toContain(
    "Dentro de `conductor` o `jefeTren`, el `nombre` o el `legajo` que no viene se conserva",
  );
  expect(descripcion).toContain("no queda ninguno de los dos, 422");
  expect(paths["/sucesos"]?.post?.description).not.toContain("que no viene se conserva");
});
