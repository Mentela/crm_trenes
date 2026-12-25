// Los textos del plan de respuesta que pueden nombrar a una persona (T1-456; REQ-SUC-016; Ley 25.326, arts. 4 y 10; técnico
// 9.2.6): por la API y como `crm_app` (ADR 0011), contra PostgreSQL real (ADR 0006). Cada campo lleva un valor propio, y casi
// todos se editan: ni el de antes ni el de ahora están en la auditoría ni en el outbox, el de antes queda en
// `textos_de_la_auditoria`, y la exportación general lo reserva o no según su clasificación.
import { createHash } from "node:crypto";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";

const HOY = "2027-07-08T12:00:00-03:00";
const RESERVADO = "[reservado]";
const PLAN = "/sucesos/plan-de-respuesta";
const CONTACTOS = "/sucesos/contactos-de-emergencia";
const RECURSOS = "/sucesos/recursos-de-auxilio";
const A = concesionarioDe("emp-plan-textos");
const A_RESERVADOS: Usuario = { ...A, id: "u-plan-textos-res", roles: ["concesionario", "datos_reservados"] };

let entorno: Entorno;

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}
const crear = (url: string, cuerpo: unknown, usuario = A) => ok(pedir(usuario, "POST", url, cuerpo), 201);
const editar = (url: string, cuerpo: unknown, usuario = A) => ok(pedir(usuario, "PATCH", url, cuerpo));

/** El valor de un campo antes y después de editarlo: distintos entre sí y de los de cualquier otro campo. */
const antes = (campo: string) => `Ramona Vieja (${campo})`;
const ahora = (campo: string) => `Dr. Omar Nuevo (${campo})`;
/** Todos los campos de `nombres` con el mismo tiempo. */
const con = (de: (campo: string) => string, registro: string, nombres: string[]) =>
  Object.fromEntries(nombres.map((nombre) => [nombre, de(`${registro}.${nombre}`)]));

const simulacroCon = (de: (campo: string) => string) => ({
  ...con(de, "simulacro", ["escenario", "resultados"]),
  participantes: [{ tipo: "organismo", nombre: de("simulacro.participante") }],
  acciones: [
    {
      descripcion: de("simulacro.accion"),
      responsable: de("simulacro.responsable"),
      vence: "2027-08-01",
      estado: "cumplida",
      evidencia: { referencia: de("simulacro.evidencia"), huella: "c".repeat(64) },
    },
  ],
});

type Campo = {
  /** Su nombre en los valores del escenario. */
  campo: string;
  tabla: string;
  /** Cómo se llega al valor desde la columna exportada. */
  columna: string;
  ruta?: (columna: never) => unknown;
  /** Si la exportación general lo reserva sin el rol. */
  reservado: boolean;
  /** Dónde queda en `textosGuardados` el valor que pisó la edición; sin ella, no se edita. */
  pisado?: string;
};

type Accion = { descripcion: string; responsable: string; evidencia: { referencia: string } };
const accion = (de: (a: Accion) => unknown) => (acciones: Accion[]) => de(acciones[0] as Accion);

const CAMPOS: Campo[] = [
  { campo: "version.motivo", tabla: "versiones_del_pre", columna: "motivo", reservado: true },
  { campo: "version.responsable", tabla: "versiones_del_pre", columna: "responsable", reservado: true },
  { campo: "version.constancia", tabla: "versiones_del_pre", columna: "constancia_cnrt", reservado: false },
  { campo: "coordinacion.constancia", tabla: "coordinaciones_del_pre", columna: "constancia", reservado: true },
  { campo: "cambio.descripcion", tabla: "cambios_significativos_del_pre", columna: "descripcion", reservado: true },
  {
    campo: "contacto.nombre",
    tabla: "contactos_de_emergencia",
    columna: "denominacion",
    reservado: false,
    pisado: "nombre",
  },
  {
    campo: "contacto.telefono",
    tabla: "contactos_de_emergencia",
    columna: "telefono",
    reservado: true,
    pisado: "telefono",
  },
  {
    campo: "contacto.canalAlternativo",
    tabla: "contactos_de_emergencia",
    columna: "canal_alternativo",
    reservado: true,
    pisado: "canalAlternativo",
  },
  {
    campo: "recurso.descripcion",
    tabla: "recursos_de_auxilio",
    columna: "descripcion",
    reservado: false,
    pisado: "descripcion",
  },
  { campo: "recurso.base", tabla: "recursos_de_auxilio", columna: "base", reservado: false, pisado: "base" },
  {
    campo: "simulacro.escenario",
    tabla: "simulacros_del_pre",
    columna: "escenario",
    reservado: false,
    pisado: "escenario",
  },
  {
    campo: "simulacro.resultados",
    tabla: "simulacros_del_pre",
    columna: "resultados",
    reservado: true,
    pisado: "resultados",
  },
  {
    campo: "simulacro.participante",
    tabla: "simulacros_del_pre",
    columna: "participantes",
    ruta: (participantes: { nombre: string }[]) => participantes[0]?.nombre,
    reservado: true,
    pisado: "participantes[0].nombre",
  },
  {
    campo: "simulacro.accion",
    tabla: "simulacros_del_pre",
    columna: "acciones",
    ruta: accion((a) => a.descripcion),
    reservado: true,
    pisado: "acciones[0].descripcion",
  },
  {
    campo: "simulacro.responsable",
    tabla: "simulacros_del_pre",
    columna: "acciones",
    ruta: accion((a) => a.responsable),
    reservado: true,
    pisado: "acciones[0].responsable",
  },
  {
    campo: "simulacro.evidencia",
    tabla: "simulacros_del_pre",
    columna: "acciones",
    ruta: accion((a) => a.evidencia.referencia),
    reservado: true,
    pisado: "acciones[0].evidencia.referencia",
  },
  {
    campo: "capacitacion.contenido",
    tabla: "capacitaciones_del_pre",
    columna: "contenido",
    reservado: false,
    pisado: "contenido",
  },
  {
    campo: "capacitacion.instructor",
    tabla: "capacitaciones_del_pre",
    columna: "instructor",
    reservado: true,
    pisado: "instructor",
  },
  {
    campo: "capacitacion.constancia",
    tabla: "capacitaciones_del_pre",
    columna: "constancia",
    reservado: true,
    pisado: "constancia",
  },
];

/** El recurso auditado de cada registro del escenario. */
const recursos: Record<string, string> = {};
let sucesoId: string;

/** Un registro de cada clase con sus valores de antes y, en los que se editan, los de ahora. */
async function cargar() {
  const cambio = await crear(`${PLAN}/cambios-significativos`, {
    linea: "belgrano",
    tipo: "infraestructura",
    descripcion: ahora("cambio.descripcion"),
    ocurridoEl: "2027-05-02",
  });
  recursos.cambio = `sucesos.cambio-significativo-del-pre/${cambio.id}`;
  const version = await crear(`${PLAN}/versiones`, {
    linea: "belgrano",
    titulo: "Plan de respuesta de Belgrano",
    documento: "PRE-BEL rev. 1",
    revisadaEl: "2027-06-01",
    ...con(ahora, "version", ["motivo", "responsable"]),
    vigenteDesde: "2027-06-10",
    cambiosAtendidos: [cambio.id],
  });
  recursos.version = `sucesos.version-del-pre/${version.id}`;
  await crear(`${PLAN}/versiones/${version.id}/coordinaciones`, {
    operador: "Operador Norte",
    coordinadaEl: "2027-06-05",
    constancia: ahora("coordinacion.constancia"),
  });
  const comunicada = await pedir(A, "POST", `${PLAN}/versiones/${version.id}/comunicacion`, {
    comunicadaEl: "2027-06-08",
    constancia: ahora("version.constancia"),
    version: 1,
  });
  expect(comunicada.statusCode, comunicada.body).toBeLessThan(300);

  const camposDelContacto = ["nombre", "telefono", "canalAlternativo"];
  const contacto = await crear(CONTACTOS, {
    linea: "belgrano",
    ramal: "c3",
    tipo: "guardia_legal",
    ...con(antes, "contacto", camposDelContacto),
  });
  await editar(`${CONTACTOS}/${contacto.id}`, { version: 1, ...con(ahora, "contacto", camposDelContacto) });
  recursos.contacto = `sucesos.contacto-de-emergencia/${contacto.id}`;

  const auxilio = await crear(RECURSOS, {
    linea: "belgrano",
    ramal: "c3",
    tipo: "brigada",
    baseKm: 120.5,
    estado: "disponible",
    ...con(antes, "recurso", ["descripcion", "base"]),
  });
  await editar(`${RECURSOS}/${auxilio.id}`, { version: 1, ...con(ahora, "recurso", ["descripcion", "base"]) });
  recursos.recurso = `sucesos.recurso-de-auxilio/${auxilio.id}`;

  const simulacro = await crear(`${PLAN}/simulacros`, {
    linea: "belgrano",
    ramal: "c3",
    km: 120.5,
    fecha: "2027-05-10",
    ...simulacroCon(antes),
  });
  await editar(`${PLAN}/simulacros/${simulacro.id}`, { version: 1, ...simulacroCon(ahora) });
  recursos.simulacro = `sucesos.simulacro/${simulacro.id}`;

  await crear(`${PLAN}/personal`, {
    linea: "belgrano",
    legajo: "LEG-456",
    nombre: "Ramona Vieja (padrón)",
    categoria: "operativo",
  });
  const camposDeLaCapacitacion = ["contenido", "instructor", "constancia"];
  const capacitacion = await crear(`${PLAN}/capacitaciones`, {
    linea: "belgrano",
    fecha: "2027-05-02",
    asistentes: ["LEG-456"],
    ...con(antes, "capacitacion", camposDeLaCapacitacion),
  });
  await editar(`${PLAN}/capacitaciones/${capacitacion.id}`, {
    version: 1,
    ...con(ahora, "capacitacion", camposDeLaCapacitacion),
  });
  recursos.capacitacion = `sucesos.capacitacion/${capacitacion.id}`;

  const suceso = await crear("/sucesos", {
    linea: "belgrano",
    ramal: "c3",
    km: 210.5,
    horaSuceso: "2027-07-08T06:00:00-03:00",
    horaConocimiento: "2027-07-08T06:10:00-03:00",
    clase: "accidente",
    categoria: "otros",
    subtipo: "vandalismo_hurto",
    gravedad: "accidente_leve",
    victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 1 },
    conTerceros: true,
    interrumpe: false,
  });
  sucesoId = suceso.id;
  await crear(`/sucesos/${sucesoId}/medidas`, {
    origen: "otra_autoridad",
    autoridad: ahora("medida.autoridad"),
    descripcion: "Alambrar",
    responsable: "Jefe de Vía y Obras",
    vence: "2027-08-31",
  });
}

type Registro = { accion: string; antes: Record<string, unknown> | null; despues: Record<string, unknown> };
const auditadosDe = async (recurso: string) =>
  (
    await sql<Registro>`
      select accion, antes, despues from auditoria.registro where recurso = ${recurso}
      order by secuencia`.execute(entorno.db)
  ).rows;

type Evento = { version: number; datos: Record<string, unknown> };
/** Los eventos de un tipo de la empresa del escenario, leídos como la dueña: `crm_app` no lee el outbox. */
const eventosDe = async (tipo: string, empresa = A.empresa) =>
  (
    await sql<Evento>`
      select version, datos from eventos.outbox
      where tipo = ${tipo} and datos->>'empresaId' = ${empresa} order by seq`.execute(entorno.db)
  ).rows;

async function rastros() {
  const { rows } = await sql<{ de: string; fila: string }>`
    select 'auditoria' as de, row_to_json(r)::text as fila from auditoria.registro r
    union all select 'outbox', row_to_json(o)::text from eventos.outbox o`.execute(entorno.db);
  const de = (cual: string) => rows.filter((r) => r.de === cual).map((r) => r.fila);
  const todos = { auditoria: de("auditoria"), outbox: de("outbox") };
  expect(todos.auditoria.length).toBeGreaterThan(0);
  expect(todos.outbox.length).toBeGreaterThan(0);
  return todos;
}

type Exportacion = { archivos: { archivo: string; contenido: string }[] };
const filas = (exportacion: Exportacion, tabla: string): Record<string, string>[] =>
  JSON.parse(exportacion.archivos.find((a) => a.archivo === `${tabla}.json`)?.contenido ?? "null");

let huellas: { auditoria: string[]; outbox: string[] };
let sinRol: Exportacion;
let conRol: Exportacion;
let sinRolEnCsv: Exportacion;

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY), empresaConcesionaria: A.empresa });
  // La API atiende con la credencial de la aplicación; las inspecciones van con la dueña (`entorno.db`).
  entorno.dependencias.db = entorno.base.dbApp;
  await cargar();
  huellas = await rastros();
  sinRol = await ok(pedir(A, "GET", "/sucesos/exportacion?formato=json"));
  sinRolEnCsv = await ok(pedir(A, "GET", "/sucesos/exportacion?formato=csv"));
  conRol = await ok(pedir(A_RESERVADOS, "GET", "/sucesos/exportacion?formato=json"));
}, 120_000);

afterAll(() => entorno?.cerrar());

const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");
const valoresDe = ({ campo, pisado }: Campo) => (pisado ? [antes(campo), ahora(campo)] : [ahora(campo)]);

describe("los textos del plan de respuesta, uno por uno", () => {
  it("REQ-SUC-016: la API de estos tests atiende como crm_app", async () => {
    const { rows } = await sql<{ usuario: string }>`select current_user as usuario`.execute(entorno.dependencias.db);
    expect(rows).toEqual([{ usuario: "crm_app" }]);
  });

  it.each(CAMPOS)("REQ-SUC-016: $campo no queda en la auditoría, ni el valor de antes ni el de ahora", (campo) => {
    for (const valor of valoresDe(campo)) {
      // Ni el valor ni su huella: la de un texto corto se adivina.
      for (const buscado of [valor, sha256(valor)]) {
        expect(huellas.auditoria.filter((fila) => fila.includes(buscado))).toEqual([]);
      }
    }
  });

  it.each([...CAMPOS, { campo: "medida.autoridad", tabla: "", columna: "", reservado: true } as Campo])(
    "REQ-SUC-016: $campo no sale en ningún evento, ni el valor de antes ni el de ahora",
    (campo) => {
      for (const valor of valoresDe(campo)) {
        for (const buscado of [valor, sha256(valor)]) {
          expect(huellas.outbox.filter((fila) => fila.includes(buscado))).toEqual([]);
        }
      }
    },
  );

  it.each(CAMPOS.filter((c) => c.pisado))(
    "REQ-SUC-016: el valor de $campo que pisó la edición queda en la tabla reservada, con su id en la auditoría",
    async ({ campo, pisado }) => {
      const recurso = recursos[campo.split(".")[0] ?? ""] ?? "";
      const edicion = (await auditadosDe(recurso)).find((r) => r.accion === "modificar");
      expect((await entorno.textosGuardados(edicion?.antes))[pisado ?? ""]).toBe(antes(campo));
      const { rows } = await sql<Record<string, unknown>>`
        select tipo, suceso_id, empresa_id, linea, ramal, registrado_por, conservar_hasta::text
        from sucesos.textos_de_la_auditoria where recurso = ${recurso} and texto = ${antes(campo)}`.execute(entorno.db);
      expect(rows).toEqual([
        {
          tipo: "valor_anterior",
          suceso_id: null,
          empresa_id: A.empresa,
          linea: "belgrano",
          // Una capacitación es de toda la línea.
          ramal: campo.startsWith("capacitacion") ? null : "c3",
          registrado_por: `usuario:${A.id}`,
          conservar_hasta: "2087-02-28",
        },
      ]);
    },
  );

  it.each(CAMPOS)(
    "REQ-SUC-016: $campo sale en la exportación general según su clasificación, y completo con el rol",
    (campo) => {
      const { tabla, columna, ruta, reservado } = campo;
      const leido = (exportacion: Exportacion) => {
        const [fila] = filas(exportacion, tabla);
        const valor = fila?.[columna] ?? "";
        return ruta ? ruta(JSON.parse(valor) as never) : valor;
      };
      const vigente = ahora(campo.campo);
      expect(leido(conRol)).toBe(vigente);
      expect(leido(sinRol)).toBe(reservado ? RESERVADO : vigente);
      for (const { archivo, contenido } of [...sinRol.archivos, ...sinRolEnCsv.archivos]) {
        if (reservado) expect(contenido, archivo).not.toContain(vigente);
      }
      // El valor de antes no sale en la general, tampoco con el rol: la columna está marcada en la migración 0033.
      for (const { archivo, contenido } of [...sinRol.archivos, ...sinRolEnCsv.archivos, ...conRol.archivos]) {
        expect(contenido, archivo).not.toContain(antes(campo.campo));
      }
    },
  );

  it("REQ-SUC-016: de un simulacro se reservan solo esas partes: lo demás de los participantes y de las acciones sale", () => {
    const [fila] = filas(sinRol, "simulacros_del_pre");
    expect(JSON.parse(fila?.participantes ?? "")).toEqual([{ tipo: "organismo", nombre: RESERVADO }]);
    expect(JSON.parse(fila?.acciones ?? "")).toEqual([
      {
        descripcion: RESERVADO,
        responsable: RESERVADO,
        vence: "2027-08-01",
        estado: "cumplida",
        evidencia: { referencia: RESERVADO, huella: "c".repeat(64) },
      },
    ]);
    expect(fila).toMatchObject({ fecha: expect.stringContaining("2027-05-10"), ramal: "c3" });
  });
});

describe("lo que la auditoría sí dice", () => {
  it("REQ-SUC-016: cada registro lleva «[reservado]» en el lugar del texto y lo demás en claro", async () => {
    const [alta, coordinacion, comunicacion] = await auditadosDe(recursos.version ?? "");
    expect(alta?.despues).toMatchObject({
      numero: 1,
      titulo: "Plan de respuesta de Belgrano",
      motivo: RESERVADO,
      responsable: RESERVADO,
      constanciaCnrt: null,
    });
    expect(coordinacion).toMatchObject({
      accion: "coordinar",
      despues: { operador: "Operador Norte", coordinadaEl: "2027-06-05", constancia: RESERVADO },
    });
    // Comunicar no pisa ningún texto: la constancia de cada coordinación y el motivo siguen en su tabla.
    expect(comunicacion).toMatchObject({
      accion: "comunicar",
      antes: { comunicadaEl: null, constanciaCnrt: null, coordinaciones: [{ constancia: RESERVADO }] },
      despues: { comunicadaEl: "2027-06-08", constanciaCnrt: RESERVADO, coordinaciones: [{ constancia: RESERVADO }] },
    });
    expect(comunicacion?.antes).not.toHaveProperty("textosGuardados");
    expect((await auditadosDe(recursos.cambio ?? ""))[0]?.despues).toMatchObject({
      tipo: "infraestructura",
      ocurridoEl: "2027-05-02",
      descripcion: RESERVADO,
    });
    const contacto = { tipo: "guardia_legal", nombre: RESERVADO, telefono: RESERVADO, canalAlternativo: RESERVADO };
    expect(await auditadosDe(recursos.contacto ?? "")).toMatchObject([
      { accion: "crear", despues: contacto },
      { accion: "modificar", antes: { ...contacto, version: 1 }, despues: { ...contacto, version: 2 } },
    ]);
    const auxilio = { tipo: "brigada", baseKm: 120.5, descripcion: RESERVADO, base: RESERVADO };
    expect(await auditadosDe(recursos.recurso ?? "")).toMatchObject([
      { accion: "crear", despues: auxilio },
      { accion: "modificar", antes: { ...auxilio, version: 1 }, despues: { ...auxilio, version: 2 } },
    ]);
    const simulacro = simulacroCon(() => RESERVADO);
    expect(await auditadosDe(recursos.simulacro ?? "")).toMatchObject([
      { accion: "crear", despues: simulacro },
      { accion: "modificar", antes: { ...simulacro, version: 1 }, despues: { ...simulacro, version: 2 } },
    ]);
    const capacitacion = {
      fecha: "2027-05-02",
      contenido: RESERVADO,
      instructor: RESERVADO,
      constancia: RESERVADO,
      asistentes: [RESERVADO],
    };
    expect(await auditadosDe(recursos.capacitacion ?? "")).toMatchObject([
      { accion: "crear", despues: capacitacion },
      { accion: "modificar", antes: { ...capacitacion, version: 1 }, despues: { ...capacitacion, version: 2 } },
    ]);
  });
});

describe("los eventos del plan y de las medidas", () => {
  it("REQ-SUC-016: cada evento lleva exactamente los datos que dice SPEC.md, sin textos escritos a mano, en su versión 2", async () => {
    const id = (registro: string) => recursos[registro]?.split("/")[1];
    const linea = { empresaId: A.empresa, linea: "belgrano" };
    const simulacro = {
      simulacroId: id("simulacro"),
      ...linea,
      ramal: "c3",
      km: 120.5,
      fecha: "2027-05-10",
      participantes: [{ tipo: "organismo" }],
      accionesPendientes: 0,
    };
    const capacitacion = {
      capacitacionId: id("capacitacion"),
      ...linea,
      fecha: "2027-05-02",
      cantidadDeAsistentes: 1,
    };
    const auxilio = {
      recursoId: id("recurso"),
      ...linea,
      ramal: "c3",
      tipo: "brigada",
      baseKm: 120.5,
      estado: "disponible",
    };
    const esperados: Record<string, Record<string, unknown>> = {
      "sucesos.version-del-pre-registrada": {
        versionId: id("version"),
        ...linea,
        numero: 1,
        revisadaEl: "2027-06-01",
        vigenteDesde: "2027-06-10",
        cambiosAtendidos: [id("cambio")],
      },
      "sucesos.simulacro-registrado": { ...simulacro, version: 1 },
      "sucesos.simulacro-actualizado": {
        ...simulacro,
        version: 2,
        cambios: ["escenario", "participantes", "resultados", "acciones"],
      },
      "sucesos.capacitacion-registrada": { ...capacitacion, version: 1 },
      "sucesos.capacitacion-actualizada": {
        ...capacitacion,
        version: 2,
        cambios: ["contenido", "instructor", "constancia"],
      },
      "sucesos.recurso-de-auxilio-registrado": { ...auxilio, version: 1 },
      "sucesos.recurso-de-auxilio-actualizado": { ...auxilio, version: 2, cambios: ["descripcion", "base"] },
    };
    for (const [tipo, datos] of Object.entries(esperados)) {
      expect(await eventosDe(tipo), tipo).toEqual([{ version: 2, datos }]);
    }
    const [medida] = await eventosDe("sucesos.medida-registrada");
    expect(medida).toMatchObject({ version: 2, datos: { sucesoId, origen: "otra_autoridad", vence: "2027-08-31" } });
    expect(medida?.datos).not.toHaveProperty("autoridad");
  });

  it("REQ-SUC-016: el responsable de una versión y el instructor de una capacitación salen solo si son un cargo del catálogo", async () => {
    const usuario = concesionarioDe("emp-plan-cargos");
    await crear(
      `${PLAN}/versiones`,
      {
        linea: "belgrano",
        titulo: "Plan",
        documento: "PRE-1",
        revisadaEl: "2027-06-01",
        motivo: "Revisión anual",
        responsable: " Jefe de UP ",
        vigenteDesde: "2027-06-10",
      },
      usuario,
    );
    await crear(
      `${PLAN}/personal`,
      { linea: "belgrano", legajo: "LEG-1", nombre: "Eva", categoria: "operativo" },
      usuario,
    );
    const alta = {
      linea: "belgrano",
      fecha: "2027-05-02",
      contenido: "PRE",
      asistentes: ["LEG-1"],
      constancia: "Acta",
    };
    const { id } = await crear(`${PLAN}/capacitaciones`, { ...alta, instructor: "referente_so" }, usuario);
    await editar(`${PLAN}/capacitaciones/${id}`, { version: 1, instructor: "Jefe de UP Omar Nuevo" }, usuario);

    const [version] = await eventosDe("sucesos.version-del-pre-registrada", usuario.empresa);
    expect(version?.datos).toMatchObject({ responsable: "Jefe de UP" });
    const [registrada] = await eventosDe("sucesos.capacitacion-registrada", usuario.empresa);
    expect(registrada?.datos).toMatchObject({ instructor: "referente_so" });
    const [actualizada] = await eventosDe("sucesos.capacitacion-actualizada", usuario.empresa);
    expect(actualizada?.datos).toMatchObject({ cambios: ["instructor"] });
    expect(actualizada?.datos).not.toHaveProperty("instructor");
  });
});

describe("lo que avisa la API", () => {
  type Operacion = {
    description: string;
    requestBody: { content: Record<string, { schema: { properties: Record<string, { description: string }> } }> };
  };
  const operacion = (ruta: string) => {
    const { paths } = entorno.app.swagger() as unknown as { paths: Record<string, { post: Operacion }> };
    return paths[ruta]?.post as Operacion;
  };

  it("REQ-SUC-016: `incluirReservados` avisa que el expediente lleva lo que decía cada texto antes de corregirlo, y el motivo dice dónde queda guardado", async () => {
    const { requestBody } = operacion("/sucesos/{id}/exportacion");
    const { incluirReservados, motivo } = requestBody.content["application/json"]?.schema.properties ?? {};
    expect(incluirReservados?.description).toContain("lo que decía cada texto del suceso antes de cada corrección");
    const lectura = operacion("/sucesos/{id}/datos-reservados/lecturas").description;
    const sinMotivo = await pedir(A_RESERVADOS, "POST", `/sucesos/${sucesoId}/datos-reservados/lecturas`, {
      motivo: " ",
    });
    expect(sinMotivo.statusCode).toBe(422);
    const sinPedido = await pedir(A_RESERVADOS, "POST", `/sucesos/${sucesoId}/exportacion`, {
      autoridad: "CNRT",
      motivo: " ",
    });
    expect(sinPedido.json().errores).toEqual([expect.objectContaining({ campo: "motivo" })]);
    const delPedido = sinPedido.json().errores[0].mensaje;
    for (const texto of [motivo?.description, lectura, sinMotivo.json().detail, delPedido]) {
      expect(texto).toContain("queda guardado con el usuario y no se puede cambiar");
      expect(texto).not.toContain("queda en la auditoría");
    }
  });
});

describe("el valor que pisa una edición", () => {
  type Caso = { url: string; alta: Record<string, unknown>; recurso: string; tabla: string; campo: string };
  const contacto = { linea: "belgrano", ramal: "c3", tipo: "centro_de_control", nombre: "Centro de control" };
  const casos: Caso[] = [
    {
      url: CONTACTOS,
      alta: contacto,
      recurso: "sucesos.contacto-de-emergencia",
      tabla: "contactos_de_emergencia",
      campo: "telefono",
    },
    {
      url: RECURSOS,
      alta: {
        linea: "belgrano",
        ramal: "c3",
        tipo: "grua",
        descripcion: "Grúa",
        baseKm: 10,
        estado: "disponible",
      },
      recurso: "sucesos.recurso-de-auxilio",
      tabla: "recursos_de_auxilio",
      campo: "base",
    },
    {
      url: `${PLAN}/simulacros`,
      alta: { linea: "belgrano", ramal: "c3", km: 1, fecha: "2027-05-10", ...simulacroCon(() => "Igual") },
      recurso: "sucesos.simulacro",
      tabla: "simulacros_del_pre",
      campo: "resultados",
    },
    {
      url: `${PLAN}/capacitaciones`,
      alta: {
        linea: "belgrano",
        fecha: "2027-05-02",
        contenido: "PRE",
        asistentes: ["LEG-456"],
        constancia: "Acta",
      },
      recurso: "sucesos.capacitacion",
      tabla: "capacitaciones_del_pre",
      campo: "instructor",
    },
  ];

  it.each(casos)(
    "REQ-SUC-016: con dos correcciones a la vez de $recurso entra una, la otra responde 409 y al repetirla no se pierde ningún valor",
    async ({ url, alta, recurso, tabla, campo }) => {
      const { id } = await crear(url, { ...alta, [campo]: "Lo dijo Ana Original" });
      const corregir = (valor: string, version: number) =>
        pedir(A, "PATCH", `${url}/${id}`, { version, [campo]: valor });
      // Las dos llegan con la fila tomada: ninguna puede leer lo que dejó la otra antes de esperarla.
      let ambas: Promise<LightMyRequestResponse[]> | undefined;
      await entorno.db.transaction().execute(async (trx) => {
        await sql`select 1 from ${sql.table(`sucesos.${tabla}`)} where id = ${id} for update`.execute(trx);
        ambas = Promise.all([corregir("Lo dijo Luis Primero", 1), corregir("Lo dijo Mirta Segunda", 1)]);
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
        respuestas[0]?.statusCode === 200
          ? ["Lo dijo Luis Primero", "Lo dijo Mirta Segunda"]
          : ["Lo dijo Mirta Segunda", "Lo dijo Luis Primero"];
      expect((await corregir(perdio, 2)).statusCode).toBe(200);

      const ediciones = (await auditadosDe(`${recurso}/${id}`)).filter((r) => r.accion === "modificar");
      expect(await Promise.all(ediciones.map((r) => entorno.textosGuardados(r.antes)))).toEqual([
        { [campo]: "Lo dijo Ana Original" },
        { [campo]: entro },
      ]);
      const { rows } = await sql<{ valor: string }>`
        select ${sql.ref(campo)} as valor from ${sql.table(`sucesos.${tabla}`)} where id = ${id}`.execute(entorno.db);
      expect(rows).toEqual([{ valor: perdio }]);
      const { auditoria, outbox } = await rastros();
      expect([...auditoria, ...outbox].filter((fila) => /Lo dijo (Ana|Luis|Mirta)/.test(fila))).toEqual([]);
    },
  );

  it("REQ-SUC-016: el cambio, el valor anterior y la auditoría van en una sola transacción: si algo falla no queda ninguno", async () => {
    const { id } = await crear(CONTACTOS, { ...contacto, telefono: "11-1111" });
    const foto = async () =>
      (
        await sql`
          select (select telefono from sucesos.contactos_de_emergencia where id = ${id}) as telefono,
            (select count(*)::int from sucesos.textos_de_la_auditoria where recurso like ${`%${id}`}) as textos,
            (select count(*)::int from auditoria.registro where recurso like ${`%${id}`}) as auditados`.execute(
          entorno.db,
        )
      ).rows[0];
    const inicial = { telefono: "11-1111", textos: 0, auditados: 1 };
    expect(await foto()).toEqual(inicial);
    await sql`create function sucesos.falla_t456() returns trigger language plpgsql as
      $$ begin raise exception 'falla a propósito'; end $$`.execute(entorno.db);
    try {
      // El outbox es lo último que se escribe; la tabla de los textos va antes que la auditoría.
      for (const tabla of ["eventos.outbox", "sucesos.textos_de_la_auditoria"]) {
        await sql`create trigger falla_t456 before insert on ${sql.table(tabla)}
          for each row execute function sucesos.falla_t456()`.execute(entorno.db);
        const r = await pedir(A, "PATCH", `${CONTACTOS}/${id}`, { version: 1, telefono: "11-2222" });
        await sql`drop trigger falla_t456 on ${sql.table(tabla)}`.execute(entorno.db);
        expect(r.statusCode, tabla).toBe(500);
        expect(await foto(), tabla).toEqual(inicial);
      }
    } finally {
      await sql`drop function sucesos.falla_t456() cascade`.execute(entorno.db);
    }
    await editar(`${CONTACTOS}/${id}`, { version: 1, telefono: "11-2222" });
    expect(await foto()).toEqual({ telefono: "11-2222", textos: 1, auditados: 2 });
  });

  it("REQ-SUC-016: al quitar un participante y una acción de un simulacro, sus textos no se pierden", async () => {
    const accionDe = (quien: string) => ({
      descripcion: `Acción de ${quien}`,
      responsable: quien,
      vence: null,
      estado: "cumplida",
      evidencia: { referencia: `Nota de ${quien}`, huella: null },
    });
    const { id } = await crear(`${PLAN}/simulacros`, {
      linea: "belgrano",
      ramal: "c3",
      km: 1,
      fecha: "2027-05-10",
      escenario: "Derrame",
      resultados: "Bien",
      participantes: [
        { tipo: "operador", nombre: "Eva Queda" },
        { tipo: "organismo", nombre: "Raúl Sale" },
      ],
      acciones: [accionDe("Eva Queda"), accionDe("Raúl Sale")],
    });
    await editar(`${PLAN}/simulacros/${id}`, {
      version: 1,
      participantes: [{ tipo: "operador", nombre: "Eva Queda" }],
      acciones: [accionDe("Eva Queda")],
    });
    const edicion = (await auditadosDe(`sucesos.simulacro/${id}`)).at(-1);
    expect(await entorno.textosGuardados(edicion?.antes)).toEqual({
      "participantes[1].nombre": "Raúl Sale",
      "acciones[1].descripcion": "Acción de Raúl Sale",
      "acciones[1].responsable": "Raúl Sale",
      "acciones[1].evidencia.referencia": "Nota de Raúl Sale",
    });
  });
});
