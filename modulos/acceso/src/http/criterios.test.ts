// Los criterios de asignación de ventanas por sus rutas (REQ-ACC-009, 018 y 019; contrato 7.2.3.3, 7.2.10.1 y 7.2.10.2), contra
// PostgreSQL real (ADR 0006) y con `crm_app`: publicación en un solo instante con su constancia, el borrador que lee solo
// el concesionario de la concesionaria, y la auditoría de cada lectura y de cada rechazo, buscada con la conexión dueña.
import { sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criteriosDePrueba, type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

const RUTA = "/acceso/criterios-de-asignacion";
const RECURSO = "acceso.criterios-de-asignacion";
const { concesionarioA, concesionarioB, operadorNorte, operadorSur, concesionarioDelOperador, subcontratista, cnrt } =
  USUARIOS;

/** De la concesionaria, pero sin la concesionaria en su alcance, o solo en una línea: los criterios son de todas. */
const sinLaEmpresa: Usuario = {
  ...concesionarioA,
  id: "u-sin-empresa",
  alcance: { empresas: ["otra"], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
};
const deUnaLinea: Usuario = {
  ...concesionarioA,
  id: "u-de-una-linea",
  alcance: { empresas: ["concesionaria"], lineas: ["belgrano"], ramales: SIN_RESTRICCION },
};
/** Con la concesionaria en el alcance y rol concesionario, pero empleado de otra empresa. */
const deOtraEmpresa: Usuario = {
  ...concesionarioDelOperador,
  id: "u-otra-empresa",
  empresa: "otra-concesion",
  alcance: { empresas: ["concesionaria"], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
};

const NO_LEEN: [string, Usuario][] = [
  ["un operador", operadorNorte],
  ["un subcontratista", subcontratista],
  ["la CNRT", cnrt],
  ["un concesionario de la empresa de un operador", concesionarioDelOperador],
  ["un concesionario de otra empresa con la concesionaria en su alcance", deOtraEmpresa],
  ["un concesionario sin la concesionaria en su alcance", sinLaEmpresa],
  ["un concesionario de una sola línea", deUnaLinea],
];

let entorno: Entorno;

async function pedir(usuario: Usuario | null, metodo: "GET" | "POST" | "HEAD", url: string, cuerpo?: object) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: usuario ? { authorization: `Bearer ${await entorno.token(usuario)}` } : {},
    ...(cuerpo ? { payload: cuerpo } : {}),
  });
}

async function crear(cambios: object = {}) {
  const respuesta = await pedir(concesionarioA, "POST", RUTA, { ...criteriosDePrueba(), ...cambios });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json() as { id: string; numero: number };
}

async function publicar(id: string, en: string) {
  entorno.reloj.fijar(en);
  const respuesta = await pedir(concesionarioB, "POST", `${RUTA}/${id}/publicacion`);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json();
}

type Registro = { secuencia: string; actor: string; accion: string; recurso: string; despues: Record<string, unknown> };

async function ultimaSecuencia() {
  const { rows } = await sql<{ n: string }>`select coalesce(max(secuencia), 0) as n from auditoria.registro`.execute(
    entorno.dbDuena,
  );
  return rows[0]?.n ?? "0";
}

/** Lo que quedó confirmado en la auditoría desde `desde`, leído con otra conexión que la de la aplicación. */
async function auditadoDesde(desde: string) {
  const { rows } = await sql<Registro>`
    select actor, accion, recurso, despues from auditoria.registro where secuencia > ${desde} order by secuencia`.execute(
    entorno.dbDuena,
  );
  return rows;
}

async function eventos(id: string) {
  const { rows } = await sql<{ tipo: string; version: number; datos: Record<string, unknown> }>`
    select tipo, version, datos from eventos.outbox where datos->>'criteriosId' = ${id} order by seq`.execute(
    entorno.dbDuena,
  );
  return rows;
}

const consulta = (version: number | null, resultado: "permitida" | "rechazada") => ({
  empresa: "concesionaria",
  linea: null,
  tipoDeDato: "criterios-de-asignacion",
  periodo: null,
  version,
  estabaPublicado: false,
  resultado,
});

const operadorNuevo = (operadorEmpresaId: string, vinculacion: object = {}) => ({
  operadorEmpresaId,
  razonSocial: `Operador ${operadorEmpresaId} SA`,
  linea: "belgrano",
  inscripcion: { numero: "RNOF-1", inscriptoEl: "2026-05-10", constancia: "Disposición 1" },
  vinculacion: { vinculado: false, vigenteDesde: "2026-05-10", fundamento: "Declaración jurada", ...vinculacion },
});

let borrador: { id: string; numero: number };

beforeAll(async () => {
  entorno = await prepararEntorno();
  for (const operador of [
    operadorNuevo("cargas-norte"),
    operadorNuevo("cargas-sur"),
    // Queda pendiente de confirmación: todavía no es un operador registrado.
    operadorNuevo("concesionaria", { vinculado: true, causa: "concesionario" }),
  ]) {
    const alta = await pedir(concesionarioA, "POST", "/acceso/operadores", operador);
    expect(alta.statusCode, alta.body).toBe(201);
  }
  borrador = await crear();
});

afterAll(() => entorno?.cerrar());

describe("un borrador de los criterios de asignación", () => {
  it("REQ-ACC-009: el alta toma la empresa del usuario y queda en borrador, auditada y con su evento sin factores ni pesos", async () => {
    const leido = (await pedir(concesionarioA, "GET", `${RUTA}/${borrador.id}`)).json();
    expect(leido).toMatchObject({
      id: borrador.id,
      empresaId: "concesionaria",
      numero: 1,
      estado: "borrador",
      ...criteriosDePrueba(),
      publicadaEn: null,
      publicadaPor: null,
      constancias: [],
      conservarHasta: "2087-02-28",
      registradoPor: "usuario:u-conc-a",
    });
    expect(await eventos(borrador.id)).toEqual([
      {
        tipo: "acceso.criterios-creados",
        version: 1,
        datos: { criteriosId: borrador.id, empresaId: "concesionaria", numero: 1, conservarHasta: "2087-02-28" },
      },
    ]);
    const alta = (await auditadoDesde("0")).filter((r) => r.recurso === `${RECURSO}/${borrador.id}`)[0];
    expect(alta).toMatchObject({ accion: "crear", actor: "usuario:u-conc-a", despues: { numero: 1 } });
    // Los textos escritos a mano no se copian a la cadena (T1-502); los pesos sí.
    expect(JSON.stringify(alta)).not.toContain(criteriosDePrueba().factores.eficiencia.medicion);
    expect(alta?.despues.factores).toMatchObject({ eficiencia: { peso: 20, medicion: "[reservado]" } });
  });

  it.each(NO_LEEN)(
    "REQ-ACC-009 y REQ-ACC-019: %s recibe 404 al leerlo, igual que con uno que no existe, y el rechazo queda confirmado en la auditoría",
    async (_quien, usuario) => {
      const desde = await ultimaSecuencia();
      const respuesta = await pedir(usuario, "GET", `${RUTA}/${borrador.id}`);
      expect(respuesta.statusCode, respuesta.body).toBe(404);
      expect(await auditadoDesde(desde)).toEqual([
        {
          actor: `${usuario === cnrt ? "cnrt" : "usuario"}:${usuario.id}`,
          accion: "consulta",
          recurso: `${RECURSO}/${borrador.id}`,
          despues: consulta(1, "rechazada"),
        },
      ]);
      const inexistente = await pedir(usuario, "GET", `${RUTA}/cri_no-existe`);
      const sinId = (r: typeof respuesta) =>
        r.body.replaceAll(borrador.id, "ID").replaceAll("cri_no-existe", "ID").replaceAll("\\", "");
      expect(sinId(inexistente)).toBe(sinId(respuesta));
    },
  );

  it.each(NO_LEEN)(
    "REQ-ACC-009 y REQ-ACC-019: %s no lo ve en el listado, y si pide los borradores el intento queda auditado",
    async (_quien, usuario) => {
      const desde = await ultimaSecuencia();
      const todos = await pedir(usuario, "GET", RUTA);
      expect(todos.json()).toEqual({ criterios: [], siguiente: null });
      expect(await auditadoDesde(desde)).toEqual([]);
      const borradores = await pedir(usuario, "GET", `${RUTA}?estado=borrador`);
      expect(borradores.json()).toEqual({ criterios: [], siguiente: null });
      expect(await auditadoDesde(desde)).toMatchObject([
        { accion: "consulta", recurso: RECURSO, despues: consulta(null, "rechazada") },
      ]);
    },
  );

  it("REQ-ACC-009 y REQ-ACC-019: cada lectura permitida queda auditada antes de responder, por id, por HEAD y en el listado", async () => {
    const otro = await crear({ cambios: "Otra propuesta" });
    const permitida = (de: { id: string; numero: number }) => ({
      actor: "usuario:u-conc-b",
      accion: "consulta",
      recurso: `${RECURSO}/${de.id}`,
      despues: consulta(de.numero, "permitida"),
    });
    for (const metodo of ["GET", "HEAD"] as const) {
      const desde = await ultimaSecuencia();
      expect((await pedir(concesionarioB, metodo, `${RUTA}/${borrador.id}`)).statusCode).toBe(200);
      expect(await auditadoDesde(desde)).toEqual([permitida(borrador)]);
    }
    const desde = await ultimaSecuencia();
    const lista = await pedir(concesionarioB, "GET", RUTA);
    expect(lista.json().criterios).toHaveLength(2);
    const registros = await auditadoDesde(desde);
    expect(registros).toHaveLength(2);
    expect(registros).toEqual(expect.arrayContaining([permitida(borrador), permitida(otro)]));
  });

  it("REQ-ACC-009: si la auditoría falla, el borrador no se muestra", async () => {
    await sql`revoke execute on function auditoria.tomar_cabeza() from crm_app`.execute(entorno.dbDuena);
    try {
      for (const url of [`${RUTA}/${borrador.id}`, RUTA]) {
        const respuesta = await pedir(concesionarioA, "GET", url);
        expect(respuesta.statusCode).toBe(500);
        expect(respuesta.body).not.toContain("Toneladas");
      }
      expect((await pedir(operadorNorte, "GET", `${RUTA}/${borrador.id}`)).statusCode).toBe(500);
    } finally {
      await sql`grant execute on function auditoria.tomar_cabeza() to crm_app`.execute(entorno.dbDuena);
    }
    expect((await pedir(concesionarioA, "GET", `${RUTA}/${borrador.id}`)).statusCode).toBe(200);
  });
});

describe("separación de funciones", () => {
  it.each([
    ["un operador", operadorNorte],
    ["un subcontratista", subcontratista],
  ])(
    "REQ-ACC-009: %s recibe 403 al crear y al publicar, y el intento sobre el borrador queda auditado",
    async (_quien, usuario) => {
      const desde = await ultimaSecuencia();
      expect((await pedir(usuario, "POST", RUTA, criteriosDePrueba())).statusCode).toBe(403);
      expect((await pedir(usuario, "POST", `${RUTA}/cri_no-existe/publicacion`)).statusCode).toBe(403);
      expect(await auditadoDesde(desde)).toEqual([]);
      expect((await pedir(usuario, "POST", `${RUTA}/${borrador.id}/publicacion`)).statusCode).toBe(403);
      expect(await auditadoDesde(desde)).toEqual([
        {
          actor: `usuario:${usuario.id}`,
          accion: "publicar-rechazado",
          recurso: `${RECURSO}/${borrador.id}`,
          despues: consulta(1, "rechazada"),
        },
      ]);
    },
  );

  it.each([
    ["de la empresa de un operador", concesionarioDelOperador, 403],
    ["de otra empresa con la concesionaria en su alcance", deOtraEmpresa, 403],
    ["sin la concesionaria en su alcance", sinLaEmpresa, 404],
    ["de una sola línea", deUnaLinea, 404],
  ])(
    "REQ-ACC-009: un concesionario %s no crea, y al publicar recibe 404 con el intento auditado",
    async (_quien, usuario, alta) => {
      expect((await pedir(usuario, "POST", RUTA, criteriosDePrueba())).statusCode).toBe(alta);
      const desde = await ultimaSecuencia();
      expect((await pedir(usuario, "POST", `${RUTA}/${borrador.id}/publicacion`)).statusCode).toBe(404);
      expect(await auditadoDesde(desde)).toMatchObject([
        { accion: "publicar-rechazado", despues: consulta(1, "rechazada") },
      ]);
    },
  );

  it("REQ-ACC-009: la CNRT no escribe, sin token no se lee nada, y el borrador sigue sin publicarse", async () => {
    expect((await pedir(cnrt, "POST", RUTA, criteriosDePrueba())).statusCode).toBe(403);
    expect((await pedir(cnrt, "POST", `${RUTA}/${borrador.id}/publicacion`)).statusCode).toBe(403);
    expect((await pedir(null, "GET", RUTA)).statusCode).toBe(401);
    expect((await pedir(concesionarioA, "GET", `${RUTA}/${borrador.id}`)).json().estado).toBe("borrador");
  });
});

describe("publicación de los criterios de asignación", () => {
  const PRIMERA = "2026-06-11T10:00:00.000Z";
  const SEGUNDA = "2026-06-12T10:00:00.000Z";
  let publicada: { id: string };
  let segunda: { id: string };

  it("REQ-ACC-009 y REQ-ACC-018: queda disponible para todos los operadores registrados en el mismo instante, con su constancia", async () => {
    expect((await pedir(operadorNorte, "GET", RUTA)).json().criterios).toEqual([]);
    publicada = await publicar(borrador.id, PRIMERA);
    expect(publicada).toMatchObject({
      estado: "vigente",
      publicadaEn: PRIMERA,
      publicadaPor: "usuario:u-conc-b",
      constancias: [
        { operadorEmpresaId: "cargas-norte", linea: "belgrano", publicadaEn: PRIMERA },
        { operadorEmpresaId: "cargas-sur", linea: "belgrano", publicadaEn: PRIMERA },
      ],
    });
    for (const [usuario, empresa] of [
      [operadorNorte, "cargas-norte"],
      [operadorSur, "cargas-sur"],
    ] as const) {
      expect((await pedir(usuario, "GET", RUTA)).json().criterios).toMatchObject([
        { id: borrador.id, estado: "vigente", publicadaEn: PRIMERA, ...criteriosDePrueba() },
      ]);
      // Cada operador ve su propia constancia, y no quién la cargó ni quién la publicó.
      expect((await pedir(usuario, "GET", `${RUTA}/${borrador.id}`)).json()).toMatchObject({
        publicadaPor: null,
        registradoPor: null,
        constancias: [{ operadorEmpresaId: empresa, linea: "belgrano", publicadaEn: PRIMERA }],
      });
    }
  });

  it("REQ-ACC-018: los operadores reciben lo mismo, sin tener solicitud ni convenio y sin que se les pida un pago", async () => {
    const recibido = [];
    for (const usuario of [operadorNorte, operadorSur]) {
      expect((await pedir(usuario, "GET", "/acceso/solicitudes")).json().solicitudes).toEqual([]);
      expect((await pedir(usuario, "GET", "/acceso/convenios")).json().convenios).toEqual([]);
      const respuesta = await pedir(usuario, "GET", `${RUTA}/${borrador.id}`);
      expect(respuesta.statusCode, respuesta.body).toBe(200);
      const { constancias, ...criterios } = respuesta.json();
      expect(constancias).toHaveLength(1);
      recibido.push(criterios);
    }
    expect(recibido[0]).toEqual(recibido[1]);
    expect(recibido[0]).toMatchObject(criteriosDePrueba());
  });

  it("REQ-ACC-009: la leen también el subcontratista, la CNRT y otra empresa, y leer lo publicado no se audita", async () => {
    const desde = await ultimaSecuencia();
    for (const [, usuario] of NO_LEEN) {
      expect((await pedir(usuario, "GET", `${RUTA}/${borrador.id}`)).statusCode).toBe(200);
      expect((await pedir(usuario, "GET", RUTA)).json().criterios).toHaveLength(1);
    }
    expect(await auditadoDesde(desde)).toEqual([]);
  });

  it("REQ-ACC-009: el evento de la publicación no lleva factores ni pesos, y va con la fila y la auditoría en una transacción", async () => {
    const [, evento, ...mas] = await eventos(borrador.id);
    expect(mas).toEqual([]);
    expect(evento).toEqual({
      tipo: "acceso.criterios-publicados",
      version: 1,
      datos: {
        criteriosId: borrador.id,
        empresaId: "concesionaria",
        numero: 1,
        publicadaEn: PRIMERA,
        reemplazaA: null,
      },
    });
    const { rows } = await sql<{ xmin: string }>`
      select distinct xmin::text from (
        select xmin from acceso.criterios where id = ${borrador.id}
        union all select xmin from acceso.constancias_de_criterios where criterios_id = ${borrador.id}
        union all select xmin from eventos.outbox where tipo = 'acceso.criterios-publicados'
        union all select xmin from auditoria.registro where recurso = ${`${RECURSO}/${borrador.id}`} and accion = 'publicar'
      ) t`.execute(entorno.dbDuena);
    expect(rows).toHaveLength(1);
  });

  it("REQ-ACC-009: publicar otra versión reemplaza a la vigente, que se sigue leyendo sin cambios", async () => {
    segunda = await crear({ cambios: "Sube el peso de la continuidad" });
    await publicar(segunda.id, SEGUNDA);
    expect((await eventos(segunda.id))[1]?.datos).toMatchObject({ reemplazaA: borrador.id });
    const anterior = (await pedir(operadorNorte, "GET", `${RUTA}/${borrador.id}`)).json();
    expect(anterior).toMatchObject({ estado: "reemplazada", publicadaEn: PRIMERA, ...criteriosDePrueba() });
    for (const [estado, id] of [
      ["vigente", segunda.id],
      ["reemplazada", borrador.id],
    ]) {
      const lista = (await pedir(operadorNorte, "GET", `${RUTA}?estado=${estado}`)).json().criterios;
      expect(lista.map((c: { id: string }) => c.id)).toEqual([id]);
    }
  });

  it("REQ-ACC-009: una versión publicada no se vuelve a publicar, ni se publica después un borrador anterior", async () => {
    entorno.reloj.fijar("2026-06-13T10:00:00Z");
    expect((await pedir(concesionarioA, "POST", `${RUTA}/${segunda.id}/publicacion`)).statusCode).toBe(409);
    const lista = (await pedir(concesionarioA, "GET", `${RUTA}?estado=borrador`)).json().criterios;
    expect(lista).toMatchObject([{ numero: 2, cambios: "Otra propuesta" }]);
    const vieja = await pedir(concesionarioA, "POST", `${RUTA}/${lista[0].id}/publicacion`);
    expect(vieja.statusCode, vieja.body).toBe(409);
    // Sobre lo ya publicado, que todos ven, el concesionario de otra empresa recibe 403.
    expect((await pedir(deOtraEmpresa, "POST", `${RUTA}/${segunda.id}/publicacion`)).statusCode).toBe(403);
  });

  it("REQ-ACC-009: dos publicaciones a la vez de la misma versión dejan una sola, con su evento", async () => {
    const nueva = await crear({ cambios: "Concurrente" });
    entorno.reloj.fijar("2026-06-14T10:00:00Z");
    const respuestas = await Promise.all(
      [concesionarioA, concesionarioB].map((u) => pedir(u, "POST", `${RUTA}/${nueva.id}/publicacion`)),
    );
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(await eventos(nueva.id)).toHaveLength(2);
  });

  it("REQ-ACC-009: los criterios que no cumplen con el contrato 7.2.3.3 se rechazan con sus faltas juntas", async () => {
    const { factores } = criteriosDePrueba();
    const { continuidad, ...sinContinuidad } = factores;
    const respuesta = await pedir(concesionarioA, "POST", RUTA, {
      factores: { ...sinContinuidad, eficiencia: { peso: 0, medicion: " " } },
    });
    expect(respuesta.statusCode, respuesta.body).toBe(422);
    expect(respuesta.json().errores.map((e: { campo: string }) => e.campo)).toEqual([
      "factores.eficiencia.peso",
      "factores.eficiencia.medicion",
      "factores.continuidad",
    ]);
    // La empresa no se elige en el cuerpo.
    const conEmpresa = await pedir(concesionarioA, "POST", RUTA, { ...criteriosDePrueba(), empresaId: "otra" });
    expect(conEmpresa.json().empresaId).toBe("concesionaria");
    expect(continuidad.peso).toBe(20);
  });
});
