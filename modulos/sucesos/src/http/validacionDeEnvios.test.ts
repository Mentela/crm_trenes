// Un envío retroactivo «a validar» lo aprueba o lo rechaza otro usuario con el cargo de Jefe de UP, y solo entonces
// cumple el reloj (T1-358; REQ-SUC-006; contrato 24.3.1; anexo IV 5.5), contra PostgreSQL y el almacén de prueba reales
// (ADR 0006), con `fastify.inject`. Con la hora real, como `constanciaAlCorte.test.ts`: los cortes caen entre dos cargas
// de verdad. Cada escenario usa su propia empresa.
import { createHash, randomBytes } from "node:crypto";
import { sql } from "@crm/db";
import { type CargoOcupado, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { validarEnvio } from "../aplicacion/comunicaciones.ts";
import {
  CNRT,
  concesionarioDe,
  type Entorno,
  operadorDe,
  prepararEntorno,
  subcontratistaDe,
} from "../entorno.test-utils.ts";
import { crearRedEnMemoria, tramo } from "../redEnMemoria.test-utils.ts";

let entorno: Entorno;

/** La empresa del concesionario: la única cuyos usuarios pueden tener el rol `datos_reservados` (T1-86). */
const EMPRESA_CONCESIONARIA = "emp-vde-lectura";

beforeAll(async () => {
  entorno = await prepararEntorno({
    reloj: { ahora: () => new Date() },
    conAlmacen: true,
    empresaConcesionaria: EMPRESA_CONCESIONARIA,
    concesion: { tomaDePosesion: new Date("2020-01-01T00:00:00-03:00"), finDeConcesion: "2070-12-31" },
    red: crearRedEnMemoria([tramo("c3", 0, 600, { vigenteDesde: "2020-01-01" })]),
  });
});

afterAll(() => entorno?.cerrar());

const HORA_MS = 3_600_000;
const haceHoras = (horas: number) => new Date(Date.now() - horas * HORA_MS).toISOString();
const pasaUnMomento = () => new Promise((listo) => setTimeout(listo, 20));

/** Un instante entre dos cargas: nada se carga en él ni 20 ms a cada lado. */
async function corteAhora() {
  await pasaUnMomento();
  const corte = new Date().toISOString();
  await pasaUnMomento();
  return corte;
}

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);

const JEFE_UP_DE_BELGRANO: CargoOcupado = { cargo: "jefe_up", linea: "belgrano" };

const usuarioDe = (empresa: string, id: string, cargos: CargoOcupado[] = []): Usuario => ({
  ...concesionarioDe(empresa),
  id,
  ...(cargos.length ? { cargos } : {}),
});

/** Un suceso con un herido leve (hecho relevante) conocido hace casi 30 h: su reloj de 24 h ya venció. */
const suceso = () => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: haceHoras(30),
  horaConocimiento: haceHoras(29.9),
  clase: "accidente",
  categoria: "otros",
  subtipo: "vandalismo_hurto",
  gravedad: "accidente_leve",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 1 },
  conTerceros: true,
  interrumpe: false,
  afectaViaPrincipal: true,
  marcas: { incendio: false, derrame: false, danoAmbiental: false },
  tren: "Tren 2045",
  locomotora: "GT22 9015",
  conductor: { nombre: "Ramiro Sosa", legajo: "L-1234" },
  jefeTren: { legajo: "L-5678" },
  origen: "Tucumán",
  destino: "Rosario",
  magnitud: { vagones: [], detalle: "Pedrada al parabrisas" },
  danosViaM: 0,
  clima: "Despejado",
  accesoVehicular: true,
  otrosDatos: "Sin pérdida de carga",
});

async function evidencia(usuario: Usuario, sucesoId: string): Promise<string> {
  const contenido = Buffer.concat([new TextEncoder().encode("%PDF-1.7\n"), randomBytes(64)]);
  const cargada = await ok(
    pedir(usuario, "POST", `/sucesos/${sucesoId}/evidencias`, {
      archivo: { tipo: "application/pdf", contenido: contenido.toString("base64") },
      capturadaEn: haceHoras(27),
      nombreDeArchivo: "acuse.pdf",
    }),
    201,
  );
  return cargada.id;
}

type Envio = { id: string; destino: string; registradoEn: string };

/** El envío del hecho relevante a los dos destinos, declarado a `enviadaEn`, con esas evidencias. */
async function enviar(
  usuario: Usuario,
  sucesoId: string,
  enviadaEn: string,
  evidencias: { concedente?: string; cnrt?: string } = {},
) {
  const { comunicaciones } = await ok(pedir(usuario, "GET", `/sucesos/${sucesoId}/comunicaciones`));
  const { huella } = comunicaciones.find((c: { tipo: string }) => c.tipo === "hecho_relevante");
  const enviada = await ok(
    pedir(usuario, "POST", `/sucesos/${sucesoId}/comunicaciones`, {
      tipo: "hecho_relevante",
      huella,
      canal: "correo_electronico",
      enviadaEn,
      envios: (["concedente", "cnrt"] as const).map((destino) => ({
        destino,
        destinatario: `mesa@${destino}.gob.ar`,
        ...(evidencias[destino] ? { evidenciaId: evidencias[destino] } : {}),
      })),
    }),
    201,
  );
  const de = (destino: string) => enviada.envios.find((e: Envio) => e.destino === destino) as Envio;
  return { enviada, concedente: de("concedente"), cnrt: de("cnrt"), registradoEn: de("cnrt").registradoEn };
}

const FUNDAMENTO = "El acuse trae la hora del servidor de correo del destinatario, dentro del plazo.";

const validar = (usuario: Usuario, comunicacionId: string, decision = "aprobada", fundamento = FUNDAMENTO) =>
  pedir(usuario, "POST", `/sucesos/comunicaciones/${comunicacionId}/validacion`, { decision, fundamento });

/** Un suceso de la empresa con su envío retroactivo a validar, declarado hace 28 h (en plazo), y quien lo puede validar. */
async function aValidar(empresa: string) {
  const registra = usuarioDe(empresa, `u-registra-${empresa}`);
  const jefe = usuarioDe(empresa, `u-jefe-${empresa}`, [JEFE_UP_DE_BELGRANO]);
  const { id, numero } = await ok(pedir(registra, "POST", "/sucesos", suceso()), 201);
  const acuse = await evidencia(registra, id);
  const enviadaEn = haceHoras(28);
  const envio = await enviar(registra, id, enviadaEn, { concedente: acuse, cnrt: acuse });
  expect(envio.enviada).toMatchObject({ aValidarEn: enviadaEn, cumplidoEn: null });
  return { registra, jefe, id: id as string, numero: numero as string, acuse, enviadaEn, ...envio };
}

type Reloj = { clave: string; estado: string; cumplidoEn: string | null; aValidarEn?: string | null };

const enElTablero = async (usuario: Usuario, id: string): Promise<Reloj | undefined> => {
  const { sucesos } = await ok(pedir(usuario, "GET", "/sucesos/tablero"));
  return sucesos.find((s: { id: string }) => s.id === id)?.relojes.find((r: Reloj) => r.clave === "hecho_relevante");
};

const alCorte = async (usuario: Usuario, numero: string, corte: string): Promise<Reloj | undefined> => {
  const { sucesos } = await ok(
    pedir(usuario, "GET", `/sucesos/estado-de-situacion?linea=belgrano&corte=${encodeURIComponent(corte)}`),
  );
  return sucesos
    .find((s: { numero: string }) => s.numero === numero)
    ?.relojes.find((r: Reloj) => r.clave === "hecho_relevante");
};

const enElDetalle = async (usuario: Usuario, id: string): Promise<Reloj | undefined> =>
  (await ok(pedir(usuario, "GET", `/sucesos/${id}`))).relojes.find((r: Reloj) => r.clave === "hecho_relevante");

const motivos = async (id: string) =>
  (
    await sql<{ motivo: string; cumplido_en: Date; registrado_por: string }>`
      select motivo, cumplido_en, registrado_por from sucesos.cumplimientos_de_reloj
       where suceso_id = ${id} order by secuencia`.execute(entorno.db)
  ).rows.map((r) => [r.motivo, r.cumplido_en.toISOString(), r.registrado_por]);

const decisiones = async (id: string) =>
  (
    await sql<{ n: number }>`
      select count(*)::int as n from sucesos.validaciones_de_comunicacion where suceso_id = ${id}`.execute(entorno.db)
  ).rows[0]?.n;

const auditoriaDelReloj = async (id: string) =>
  (
    await sql<{ accion: string; actor: string; antes: unknown; despues: unknown }>`
      select accion, actor, antes, despues from auditoria.registro
       where recurso like 'sucesos.reloj/%' and despues->>'sucesoId' = ${id} order by secuencia`.execute(entorno.db)
  ).rows;

/** Nada escrito, auditado ni publicado por una validación, y el reloj sigue a validar. */
async function sinDecidir(caso: { registra: Usuario; id: string; enviadaEn: string; cnrt: Envio; concedente: Envio }) {
  expect(await decisiones(caso.id)).toBe(0);
  expect(await enElTablero(caso.registra, caso.id)).toMatchObject({ estado: "a_validar", aValidarEn: caso.enviadaEn });
  for (const { id } of [caso.concedente, caso.cnrt]) {
    expect((await entorno.auditados(`sucesos.comunicacion/${id}`)).map((a) => a.accion)).not.toContain("validar");
  }
  expect(await entorno.eventos("sucesos.comunicacion-validada", "sucesoId", caso.id)).toEqual([]);
}

describe("efecto en el reloj", () => {
  it("REQ-SUC-006: aprobar el envío a cada destino mueve el cumplimiento a la hora declarada; con uno solo aprobado el reloj no cumple; queda la auditoría, el evento y el historial", async () => {
    const caso = await aValidar("emp-vde-aprobar");
    const { jefe, registra, id, enviadaEn, registradoEn, concedente, cnrt } = caso;
    const jefeActor = `usuario:${jefe.id}`;

    // Aprobado el del Concedente, falta el de la CNRT: el reloj sigue a validar.
    const primera = await ok(validar(jefe, concedente.id), 201);
    expect(primera.comunicacion).toMatchObject({
      id: concedente.id,
      validacion: {
        decision: "aprobada",
        fundamento: FUNDAMENTO,
        cargoOcupado: "jefe_up@belgrano",
        decididaPor: jefeActor,
      },
    });
    expect(primera.reloj).toMatchObject({ cumplidoEn: null, enPlazo: null, aValidarEn: enviadaEn });
    expect(await enElTablero(registra, id)).toMatchObject({ estado: "a_validar", cumplidoEn: null });
    expect(await motivos(id)).toHaveLength(1);

    const segunda = await ok(validar(jefe, cnrt.id), 201);
    expect(segunda.reloj).toMatchObject({ cumplidoEn: enviadaEn, enPlazo: true, aValidarEn: null });
    expect(await enElTablero(registra, id)).toMatchObject({
      estado: "cumplido",
      cumplidoEn: enviadaEn,
      aValidarEn: null,
    });
    const detalle = await enElDetalle(registra, id);
    expect(detalle).toMatchObject({ cumplidoEn: enviadaEn });
    expect(detalle).not.toHaveProperty("aValidarEn");

    // El «a validar» anterior queda en el historial.
    expect(await motivos(id)).toEqual([
      ["envio_retroactivo_a_validar", registradoEn, `usuario:${registra.id}`],
      ["validacion_aprobada", enviadaEn, jefeActor],
    ]);
    expect(await entorno.auditados(`sucesos.comunicacion/${cnrt.id}`)).toEqual([
      { accion: "enviar", actor: `usuario:${registra.id}` },
      { accion: "validar", actor: jefeActor },
    ]);
    const { rows } = await sql<{ despues: unknown }>`
      select despues from auditoria.registro
       where recurso = ${`sucesos.comunicacion/${cnrt.id}`} and accion = 'validar'`.execute(entorno.db);
    expect(rows).toEqual([
      {
        despues: expect.objectContaining({
          sucesoId: id,
          destino: "cnrt",
          enviadaEn,
          // Ni el texto, ni quién decidió, ni su cargo: el id lleva a la tabla (Ley 25.326, art. 4).
          validacion: { id: expect.stringMatching(/^vdc_/), decision: "aprobada" },
        }),
      },
    ]);
    // Lo que la auditoría ya no repite está en la tabla, por el id que guarda.
    const auditada = rows[0]?.despues as { validacion: { id: string } };
    const { rows: enLaTabla } = await sql`
      select fundamento, cargo_ocupado, decidida_por, decidida_en from sucesos.validaciones_de_comunicacion
       where id = ${auditada.validacion.id}`.execute(entorno.db);
    expect(enLaTabla).toEqual([
      {
        fundamento: FUNDAMENTO,
        cargo_ocupado: "jefe_up@belgrano",
        decidida_por: jefeActor,
        decidida_en: expect.any(Date),
      },
    ]);
    expect(await auditoriaDelReloj(id)).toEqual([
      {
        accion: "validar",
        actor: jefeActor,
        antes: expect.objectContaining({ cumplidoEn: registradoEn, aValidarEn: enviadaEn }),
        despues: expect.objectContaining({ cumplidoEn: enviadaEn, aValidarEn: null, motivo: "validacion_aprobada" }),
      },
    ]);
    const eventos = await entorno.eventos("sucesos.comunicacion-validada", "sucesoId", id);
    expect(eventos).toEqual([
      expect.objectContaining({ destino: "concedente", decision: "aprobada", cumplidoEn: null, aValidarEn: enviadaEn }),
      expect.objectContaining({
        comunicacionId: cnrt.id,
        destino: "cnrt",
        decision: "aprobada",
        cumplidoEn: enviadaEn,
        enPlazo: true,
        aValidarEn: null,
      }),
    ]);
    // Ni el fundamento (texto libre) ni quién decidió van en el evento.
    expect(JSON.stringify(eventos)).not.toContain(FUNDAMENTO);
    expect(JSON.stringify(eventos)).not.toContain(jefe.id);
    // La lectura trae la decisión de cada envío.
    const { enviadas } = await ok(pedir(registra, "GET", `/sucesos/${id}/comunicaciones`));
    expect(enviadas.map((e: { validacion: { decision: string } }) => e.validacion.decision)).toEqual([
      "aprobada",
      "aprobada",
    ]);
  });

  it("REQ-SUC-006: rechazar un envío lo deja a la hora del registro, vencido como estaba, aunque el otro destino se apruebe", async () => {
    const { jefe, registra, id, registradoEn, concedente, cnrt } = await aValidar("emp-vde-rechazar");
    await ok(validar(jefe, concedente.id, "rechazada", "El acuse no trae la hora en que llegó el correo."), 201);
    const { reloj } = await ok(validar(jefe, cnrt.id), 201);
    expect(reloj).toMatchObject({ cumplidoEn: registradoEn, enPlazo: false, aValidarEn: null });
    expect(await enElTablero(registra, id)).toMatchObject({
      estado: "cumplido_tarde",
      cumplidoEn: registradoEn,
      aValidarEn: null,
    });
    expect((await motivos(id)).at(-1)).toEqual(["validacion_rechazada", registradoEn, `usuario:${jefe.id}`]);

    // Lo rechazado no se reabre con otra evidencia.
    const otra = await evidencia(registra, id);
    const r = await pedir(registra, "POST", `/sucesos/comunicaciones/${concedente.id}/constancias`, {
      evidenciaId: otra,
    });
    expect(r.statusCode, r.body).toBe(409);
    expect(await enElTablero(registra, id)).toMatchObject({ estado: "cumplido_tarde" });
  });

  it.each([
    ["aprobada", "concedente"],
    ["rechazada", "cnrt"],
  ] as const)(
    "REQ-SUC-006: rechazado un destino, el reloj queda fuera de plazo sin esperar al otro; decidirlo después (%s) se registra y no cambia el resultado",
    async (decision, primero) => {
      const caso = await aValidar(`emp-vde-un-rechazo-${decision}`);
      const { jefe, registra, id, registradoEn } = caso;
      const [rechazado, pendiente] =
        primero === "concedente" ? [caso.concedente, caso.cnrt] : [caso.cnrt, caso.concedente];
      const fueraDePlazo = { cumplidoEn: registradoEn, enPlazo: false, aValidarEn: null };

      const primera = await ok(validar(jefe, rechazado.id, "rechazada"), 201);
      expect(primera.reloj).toMatchObject(fueraDePlazo);
      expect(await enElTablero(registra, id)).toMatchObject({
        estado: "cumplido_tarde",
        cumplidoEn: registradoEn,
        aValidarEn: null,
      });
      const historial = [
        ["envio_retroactivo_a_validar", registradoEn, `usuario:${registra.id}`],
        ["validacion_rechazada", registradoEn, `usuario:${jefe.id}`],
      ];
      expect(await motivos(id)).toEqual(historial);

      // Otra evidencia del envío sin decidir no reabre el reloj.
      const asociada = await ok(
        pedir(registra, "POST", `/sucesos/comunicaciones/${pendiente.id}/constancias`, {
          evidenciaId: await evidencia(registra, id),
        }),
        201,
      );
      expect(asociada.reloj).toMatchObject(fueraDePlazo);

      const segunda = await ok(validar(jefe, pendiente.id, decision), 201);
      expect(segunda.comunicacion.validacion).toMatchObject({ decision });
      expect(segunda.reloj).toMatchObject(fueraDePlazo);
      expect(await decisiones(id)).toBe(2);
      expect(await motivos(id)).toEqual(historial);
      expect((await auditoriaDelReloj(id)).map((a) => a.accion)).toEqual(["validar"]);
      expect(await entorno.auditados(`sucesos.comunicacion/${pendiente.id}`)).toContainEqual({
        accion: "validar",
        actor: `usuario:${jefe.id}`,
      });
      expect(await entorno.eventos("sucesos.comunicacion-validada", "sucesoId", id)).toEqual([
        expect.objectContaining({ comunicacionId: rechazado.id, decision: "rechazada", ...fueraDePlazo }),
        expect.objectContaining({ comunicacionId: pendiente.id, decision, ...fueraDePlazo }),
      ]);
    },
  );

  it("REQ-SUC-006: a un corte anterior a la validación el envío sigue a validar; después, el tablero, el estado de situación y la exportación dan lo validado", async () => {
    const { jefe, registra, numero, enviadaEn, concedente, cnrt } = await aValidar("emp-vde-corte");
    const antes = await corteAhora();
    const situacionAntes = await alCorte(registra, numero, antes);
    expect(situacionAntes).toMatchObject({ estado: "a_validar", cumplidoEn: null, aValidarEn: enviadaEn });

    await ok(validar(jefe, concedente.id), 201);
    const entreMedio = await corteAhora();
    await ok(validar(jefe, cnrt.id), 201);
    const despues = await corteAhora();

    expect(await alCorte(registra, numero, antes)).toEqual(situacionAntes);
    expect(await alCorte(registra, numero, entreMedio)).toEqual(situacionAntes);
    expect(await alCorte(registra, numero, despues)).toMatchObject({ estado: "cumplido", cumplidoEn: enviadaEn });

    const exportacion = await ok(pedir(registra, "GET", "/sucesos/exportacion?formato=json"));
    const filas = (tabla: string) =>
      JSON.parse(
        exportacion.archivos.find((a: { archivo: string }) => a.archivo === `${tabla}.json`).contenido,
      ) as Record<string, string | null>[];
    const reloj = filas("relojes_del_suceso").find((r) => r.clave === "hecho_relevante");
    expect(reloj?.a_validar_en).toBeNull();
    expect(new Date(reloj?.cumplido_en ?? "").toISOString()).toBe(enviadaEn);
    expect(filas("cumplimientos_de_reloj").map((c) => c.motivo)).toEqual(
      expect.arrayContaining(["envio_retroactivo_a_validar", "validacion_aprobada"]),
    );
    const validaciones = filas("validaciones_de_comunicacion");
    expect(validaciones.map((v) => v.decision)).toEqual(["aprobada", "aprobada"]);
    // El fundamento es texto libre: sin el rol de datos reservados no sale (Ley 25.326).
    for (const v of validaciones) expect(v).not.toHaveProperty("fundamento");
    expect(JSON.stringify(exportacion.archivos)).not.toContain(FUNDAMENTO);
    expect(exportacion.manifiesto.excluidos.columnas).toContain("validaciones_de_comunicacion.fundamento");
    // Quién decidió y con qué cargo son datos de una persona empleada: tampoco salen (Ley 25.326, art. 4).
    for (const columna of ["decidida_por", "cargo_ocupado"]) {
      for (const v of validaciones) expect(v).not.toHaveProperty(columna);
      expect(exportacion.manifiesto.excluidos.columnas).toContain(`validaciones_de_comunicacion.${columna}`);
    }
    expect(exportacion.manifiesto.excluidos.columnas).toContain("cumplimientos_de_reloj.registrado_por");
  });
});

describe("quién valida", () => {
  it("REQ-SUC-006: quien registró el envío, quien cargó la evidencia y quien la asoció reciben 403 aunque ocupen el cargo, y no queda nada escrito", async () => {
    const empresa = "emp-vde-separacion";
    const conCargo = (rol: string) => usuarioDe(empresa, `u-${rol}-${empresa}`, [JEFE_UP_DE_BELGRANO]);
    const [registra, carga, asocia, jefe] = [
      conCargo("registra"),
      conCargo("carga"),
      conCargo("asocia"),
      conCargo("jefe"),
    ] as const;
    const { id } = await ok(pedir(registra, "POST", "/sucesos", suceso()), 201);
    const enviadaEn = haceHoras(28);
    const envio = await enviar(registra, id, enviadaEn);
    const acuse = await evidencia(carga, id);
    for (const { id: comunicacionId } of [envio.concedente, envio.cnrt]) {
      await ok(
        pedir(asocia, "POST", `/sucesos/comunicaciones/${comunicacionId}/constancias`, { evidenciaId: acuse }),
        201,
      );
    }
    for (const usuario of [registra, carga, asocia]) {
      const r = await validar(usuario, envio.cnrt.id);
      expect(r.statusCode, `${usuario.id}: ${r.body}`).toBe(403);
    }
    await sinDecidir({ registra, id, enviadaEn, ...envio });
    await ok(validar(jefe, envio.cnrt.id), 201);
  });

  it("REQ-SUC-006: sin el cargo jefe_up en la línea y el ramal del suceso, o sin el rol de concesionario, 403 sin escribir; con el cargo en el ramal, valida", async () => {
    const empresa = "emp-vde-cargo";
    const caso = await aValidar(empresa);
    const sinPermiso: Usuario[] = [
      usuarioDe(empresa, "u-vde-sin-cargo"),
      usuarioDe(empresa, "u-vde-via", [{ cargo: "jefe_via_y_obras", linea: "belgrano" }]),
      usuarioDe(empresa, "u-vde-sm", [{ cargo: "jefe_up", linea: "san-martin" }]),
      usuarioDe(empresa, "u-vde-c14", [{ cargo: "jefe_up", linea: "belgrano", ramal: "c14" }]),
      { ...usuarioDe(empresa, "u-vde-sub", [JEFE_UP_DE_BELGRANO]), roles: ["subcontratista"] },
      { ...CNRT, cargos: [JEFE_UP_DE_BELGRANO] },
    ];
    for (const usuario of sinPermiso) {
      const r = await validar(usuario, caso.cnrt.id);
      expect(r.statusCode, `${usuario.id}: ${r.body}`).toBe(403);
    }
    // Por HTTP lo rechaza antes el verificador de tokens; un usuario armado por otro camino llega al caso de uso.
    await expect(
      validarEnvio(entorno.dependencias, { ...caso.jefe, roles: ["concesionario", "operador"] }, caso.cnrt.id, {
        decision: "aprobada",
        fundamento: FUNDAMENTO,
      }),
    ).rejects.toMatchObject({ estado: 403 });
    await sinDecidir(caso);

    const delRamal = usuarioDe(empresa, "u-vde-c3", [{ cargo: "jefe_up", linea: "belgrano", ramal: "c3" }]);
    const { comunicacion } = await ok(validar(delRamal, caso.cnrt.id), 201);
    expect(comunicacion.validacion.cargoOcupado).toBe("jefe_up@belgrano/c3");
  });

  it("REQ-SUC-006: un usuario de otra empresa recibe 404, aunque ocupe el cargo y tenga el suceso en su alcance", async () => {
    const caso = await aValidar("emp-vde-duena");
    const ajeno = usuarioDe("emp-vde-ajena", "u-vde-ajeno", [JEFE_UP_DE_BELGRANO]);
    const ajenoConAlcance: Usuario = {
      ...ajeno,
      id: "u-vde-ajeno-ve",
      alcance: { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
    };
    for (const usuario of [ajeno, ajenoConAlcance]) {
      const r = await validar(usuario, caso.cnrt.id);
      expect(r.statusCode, r.body).toBe(404);
      expect(r.body).not.toContain(caso.id);
    }
    const inexistente = await validar(caso.jefe, "com_00000000-0000-4000-8000-000000000000");
    expect(inexistente.statusCode).toBe(404);
    await sinDecidir(caso);
  });
});

describe("una sola decisión, sobre lo que se puede validar", () => {
  it("REQ-SUC-006: validar otra vez el mismo envío da 409 y no cambia la decisión", async () => {
    const { jefe, id, cnrt } = await aValidar("emp-vde-doble");
    await ok(validar(jefe, cnrt.id), 201);
    expect((await validar(jefe, cnrt.id, "rechazada")).statusCode).toBe(409);
    const otroJefe = usuarioDe("emp-vde-doble", "u-vde-doble-otro", [JEFE_UP_DE_BELGRANO]);
    expect((await validar(otroJefe, cnrt.id, "rechazada")).statusCode).toBe(409);
    expect(await decisiones(id)).toBe(1);
    const leida = await ok(pedir(jefe, "GET", `/sucesos/comunicaciones/${cnrt.id}`));
    expect(leida.validacion).toMatchObject({ decision: "aprobada", decididaPor: `usuario:${jefe.id}` });
  });

  it("REQ-SUC-006: dos validaciones a la vez del mismo envío dan una sola decisión y un 409; a la vez de cada destino, el reloj cumple una vez", async () => {
    const empresa = "emp-vde-paralelo";
    const { jefe, id, enviadaEn, registra, concedente, cnrt } = await aValidar(empresa);
    const otroJefe = usuarioDe(empresa, "u-vde-paralelo-otro", [JEFE_UP_DE_BELGRANO]);
    const juntas = await Promise.all([
      validar(jefe, concedente.id, "aprobada"),
      validar(otroJefe, concedente.id, "aprobada"),
    ]);
    expect(juntas.map((r) => r.statusCode).sort(), juntas.map((r) => r.body).join("\n")).toEqual([201, 409]);
    expect(await decisiones(id)).toBe(1);
    expect(await entorno.eventos("sucesos.comunicacion-validada", "sucesoId", id)).toHaveLength(1);
    await ok(validar(jefe, cnrt.id), 201);
    expect(await enElTablero(registra, id)).toMatchObject({ estado: "cumplido", cumplidoEn: enviadaEn });

    const otro = await aValidar(`${empresa}-destinos`);
    const segundo = usuarioDe(`${empresa}-destinos`, "u-vde-paralelo-dos", [JEFE_UP_DE_BELGRANO]);
    const cadaDestino = await Promise.all([validar(otro.jefe, otro.concedente.id), validar(segundo, otro.cnrt.id)]);
    expect(cadaDestino.map((r) => r.statusCode)).toEqual([201, 201]);
    expect(await enElTablero(otro.registra, otro.id)).toMatchObject({ estado: "cumplido", cumplidoEn: otro.enviadaEn });
    expect((await motivos(otro.id)).map(([motivo]) => motivo)).toEqual([
      "envio_retroactivo_a_validar",
      "validacion_aprobada",
    ]);
  });

  it("REQ-SUC-006: un envío no retroactivo o sin evidencia da 422, y uno cuyo reloj no está a validar, 409", async () => {
    const empresa = "emp-vde-no-validable";
    const registra = usuarioDe(empresa, `u-registra-${empresa}`);
    const jefe = usuarioDe(empresa, `u-jefe-${empresa}`, [JEFE_UP_DE_BELGRANO]);
    const alta = async () => (await ok(pedir(registra, "POST", "/sucesos", suceso()), 201)).id as string;

    const aTiempo = await alta();
    const acuse = await evidencia(registra, aTiempo);
    const noRetroactivo = await enviar(registra, aTiempo, new Date().toISOString(), { concedente: acuse, cnrt: acuse });
    const sinEvidencia = await enviar(registra, await alta(), haceHoras(28));
    for (const { cnrt } of [noRetroactivo, sinEvidencia]) {
      const r = await validar(jefe, cnrt.id);
      expect(r.statusCode, r.body).toBe(422);
      expect(r.json().codigo).toBe("envio-no-validable");
    }

    // Con la evidencia de un solo destino el reloj cumplió a la hora del registro: no hay nada a validar.
    const incompleto = await alta();
    const unDestino = await enviar(registra, incompleto, haceHoras(28), {
      cnrt: await evidencia(registra, incompleto),
    });
    const r = await validar(jefe, unDestino.cnrt.id);
    expect(r.statusCode, r.body).toBe(409);
    for (const id of [aTiempo, incompleto]) expect(await decisiones(id)).toBe(0);
  });

  it("REQ-SUC-006: exige un fundamento escrito y sin los datos reservados del suceso (422), y una decisión conocida (400)", async () => {
    const caso = await aValidar("emp-vde-fundamento");
    for (const fundamento of ["   ", "ok", "El conductor Ramiro Sosa confirmó que lo mandó en hora."]) {
      const r = await validar(caso.jefe, caso.cnrt.id, "aprobada", fundamento);
      expect(r.statusCode, r.body).toBe(422);
      expect(r.json().errores).toEqual([expect.objectContaining({ campo: "fundamento" })]);
      expect(r.body).not.toContain("Ramiro");
    }
    expect((await validar(caso.jefe, caso.cnrt.id, "quizas")).statusCode).toBe(400);
    expect((await pedir(caso.jefe, "POST", `/sucesos/comunicaciones/${caso.cnrt.id}/validacion`, {})).statusCode).toBe(
      400,
    );
    await sinDecidir(caso);
  });
});

// Decisión de la sesión de revisión del 2026-12-22 (contrato 24.3.1).
describe("quién ve el fundamento de la validación", () => {
  const EMPRESA = EMPRESA_CONCESIONARIA;
  let caso: Awaited<ReturnType<typeof aValidar>>;
  let respuestaDeLaValidacion: { comunicacion: { validacion: unknown } };

  beforeAll(async () => {
    caso = await aValidar(EMPRESA);
    respuestaDeLaValidacion = await ok(validar(caso.jefe, caso.cnrt.id, "rechazada"), 201);
  });

  type Leida = { id: string; validacion: Record<string, unknown> | null };

  /** La validación del envío a la CNRT en las tres lecturas de la API, y el cuerpo entero de cada una. */
  async function enCadaLectura(usuario: Usuario) {
    const una = await ok(pedir(usuario, "GET", `/sucesos/comunicaciones/${caso.cnrt.id}`));
    const delSuceso = await ok(pedir(usuario, "GET", `/sucesos/${caso.id}/comunicaciones`));
    const listado = await ok(pedir(usuario, "GET", "/sucesos/comunicaciones?limite=200"));
    const de = (lista: Leida[]) => lista.find((c) => c.id === caso.cnrt.id)?.validacion;
    // El envío al Concedente no se decidió: sin validación no hay fundamento que reservar.
    expect(delSuceso.enviadas.find((c: Leida) => c.id === caso.concedente.id)?.validacion).toBeNull();
    return {
      validaciones: [una.validacion, de(delSuceso.enviadas), de(listado.comunicaciones)],
      cuerpo: JSON.stringify([una, delSuceso, listado]),
    };
  }

  async function loVe(usuario: Usuario) {
    const { validaciones } = await enCadaLectura(usuario);
    for (const validacion of validaciones) {
      expect(validacion).toMatchObject({
        decision: "rechazada",
        fundamento: FUNDAMENTO,
        fundamentoReservado: false,
        decididaEn: expect.any(String),
      });
    }
  }

  /** Ve la decisión y la fecha, y que hay un fundamento que no se le muestra; el texto no sale por ninguna ruta. */
  async function noLoVe(usuario: Usuario) {
    const { validaciones, cuerpo } = await enCadaLectura(usuario);
    for (const validacion of validaciones) {
      expect(validacion).toMatchObject({
        decision: "rechazada",
        fundamento: null,
        fundamentoReservado: true,
        decididaEn: expect.any(String),
      });
    }
    expect(cuerpo).not.toContain(FUNDAMENTO);
    for (const url of [`/sucesos/${caso.id}`, "/sucesos", "/sucesos/tablero", "/sucesos/exportacion?formato=json"]) {
      const r = await pedir(usuario, "GET", url);
      expect(r.statusCode, `${url}: ${r.body}`).toBe(200);
      expect(r.body, url).not.toContain(FUNDAMENTO);
    }
    // El estado de situación es de la línea entera: quien ve un solo ramal, o es de otra empresa, recibe 404.
    const corte = encodeURIComponent(new Date().toISOString());
    const situacion = await pedir(usuario, "GET", `/sucesos/estado-de-situacion?linea=belgrano&corte=${corte}`);
    expect(situacion.statusCode, situacion.body).toBe(usuario.empresa === EMPRESA ? 200 : 404);
    expect(situacion.body).not.toContain(FUNDAMENTO);
  }

  const JEFE_DE_VIA = "jefe_via_y_obras" as const;

  it("REQ-SUC-006: lo ve quien validó, en la respuesta de la validación y después, aunque ya no ocupe el cargo", async () => {
    expect(respuestaDeLaValidacion.comunicacion.validacion).toMatchObject({
      fundamento: FUNDAMENTO,
      fundamentoReservado: false,
    });
    await loVe(caso.jefe);
    await loVe({ ...caso.jefe, cargos: [] });
  });

  it("REQ-SUC-006: lo ve un usuario del concesionario con un cargo en la línea y el ramal del suceso", async () => {
    await loVe(usuarioDe(EMPRESA, "u-vde-via-c3", [{ cargo: JEFE_DE_VIA, linea: "belgrano", ramal: "c3" }]));
    await loVe(usuarioDe(EMPRESA, "u-vde-via-belgrano", [{ cargo: JEFE_DE_VIA, linea: "belgrano" }]));
  });

  it("REQ-SUC-006: no lo ve un usuario del concesionario con cargo en otro ramal", async () => {
    await noLoVe(usuarioDe(EMPRESA, "u-vde-via-c14", [{ cargo: JEFE_DE_VIA, linea: "belgrano", ramal: "c14" }]));
  });

  it("REQ-SUC-006: no lo ve un usuario del concesionario con cargo en otra línea", async () => {
    await noLoVe(usuarioDe(EMPRESA, "u-vde-via-sm", [{ cargo: JEFE_DE_VIA, linea: "san-martin" }]));
  });

  it("REQ-SUC-006: no lo ve un usuario del concesionario sin cargo, ni quien registró el envío", async () => {
    await noLoVe(usuarioDe(EMPRESA, "u-vde-sin-cargo-lee"));
    await noLoVe(caso.registra);
    // El expediente para la autoridad sin los reservados tampoco lo lleva, y el manifiesto dice que se excluyó.
    const expediente = await ok(
      pedir(caso.registra, "POST", `/sucesos/${caso.id}/exportacion`, {
        autoridad: "JST",
        motivo: "Nota NO-2026-1",
        formato: "json",
      }),
    );
    expect(JSON.stringify(expediente.archivos)).not.toContain(FUNDAMENTO);
    expect(expediente.manifiesto.excluidos.columnas).toContain("validaciones_de_comunicacion.fundamento");
  });

  /** El expediente para la autoridad con los datos reservados: sus validaciones, el cuerpo entero y su auditoría. */
  async function enElExpedienteConReservados(usuario: Usuario, formato: "json" | "csv" = "json") {
    const conRol: Usuario = { ...usuario, roles: ["concesionario", "datos_reservados"] };
    const r = await pedir(conRol, "POST", `/sucesos/${caso.id}/exportacion`, {
      autoridad: "JST",
      motivo: "Nota NO-2026-2",
      incluirReservados: true,
      formato,
    });
    expect(r.statusCode, r.body).toBe(200);
    const { manifiesto, archivos } = r.json();
    expect(manifiesto.incluyeReservados).toBe(true);
    const nombre = `validaciones_de_comunicacion.${formato}`;
    const { contenido } = archivos.find((a: { archivo: string }) => a.archivo === nombre);
    // La huella del manifiesto es la del archivo que se entrega, ya reservado.
    const huella = createHash("sha256").update(contenido).digest("hex");
    for (const lista of [manifiesto.tablas, manifiesto.archivos]) {
      expect(lista.find((t: { archivo: string }) => t.archivo === nombre).huella).toBe(huella);
    }
    const { rows } = await sql<{ despues: Record<string, unknown> }>`
      select despues from auditoria.registro where recurso = ${`sucesos.suceso/${caso.id}`} and accion = 'exportar'
       order by secuencia desc limit 1`.execute(entorno.db);
    return { contenido: contenido as string, cuerpo: r.body, auditado: rows[0]?.despues };
  }

  it("REQ-SUC-006: el rol de datos reservados sin cargo en la línea y el ramal no lo ve, tampoco en el expediente para la autoridad", async () => {
    for (const cargos of [
      [],
      [{ cargo: JEFE_DE_VIA, linea: "belgrano", ramal: "c14" }],
      [{ cargo: JEFE_DE_VIA, linea: "san-martin" }],
    ]) {
      const usuario = usuarioDe(EMPRESA, "u-vde-reservados", cargos);
      await noLoVe({ ...usuario, roles: ["concesionario", "datos_reservados"] });
      const { contenido, cuerpo, auditado } = await enElExpedienteConReservados(usuario);
      const [validacion, ...otras] = JSON.parse(contenido);
      expect(otras).toEqual([]);
      expect(validacion).toMatchObject({
        decision: "rechazada",
        fundamento: "[reservado]",
        decidida_por: "[reservado]",
        cargo_ocupado: "[reservado]",
      });
      expect(validacion.decidida_en).toEqual(expect.any(String));
      expect(cuerpo).not.toContain(FUNDAMENTO);
      // Ni quién decidió, en ninguna tabla: tampoco en el cumplimiento del reloj.
      expect(cuerpo).not.toContain(caso.jefe.id);
      expect(auditado).toMatchObject({ incluyeReservados: true, fundamentosReservados: [validacion.id] });

      const enCsv = await enElExpedienteConReservados(usuario, "csv");
      expect(enCsv.contenido).toContain("[reservado]");
      expect(enCsv.cuerpo).not.toContain(FUNDAMENTO);
    }
  });

  it("REQ-SUC-006: en el expediente con los datos reservados lo ven quien validó y un cargo de la línea y el ramal", async () => {
    for (const usuario of [
      { ...caso.jefe, cargos: [] },
      usuarioDe(EMPRESA, "u-vde-via-reservados", [{ cargo: JEFE_DE_VIA, linea: "belgrano", ramal: "c3" }]),
    ]) {
      const { contenido, auditado } = await enElExpedienteConReservados(usuario);
      expect(JSON.parse(contenido)).toEqual([
        expect.objectContaining({
          fundamento: FUNDAMENTO,
          decidida_por: expect.stringContaining(caso.jefe.id),
          cargo_ocupado: expect.stringMatching(/^jefe_up@/),
        }),
      ]);
      expect(auditado).not.toHaveProperty("fundamentosReservados");
    }
  });

  it("REQ-SUC-006: no lo ve un subcontratista con el suceso en su alcance, ni aunque su token traiga un cargo", async () => {
    const contratista: Usuario = {
      ...subcontratistaDe("emp-vde-contratista", ["c3"]),
      alcance: { empresas: ["emp-vde-contratista", EMPRESA], lineas: ["belgrano"], ramales: ["c3"] },
    };
    await noLoVe(contratista);
    await noLoVe({ ...contratista, cargos: [JEFE_UP_DE_BELGRANO] });
  });

  it("REQ-SUC-006: no lo ve un operador con el suceso en su alcance", async () => {
    await noLoVe({
      ...operadorDe("emp-vde-operador"),
      alcance: { empresas: [EMPRESA], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
      cargos: [{ cargo: "responsable_operador" }],
    });
  });

  it("REQ-SUC-006: lo ve la CNRT, la autoridad a la que se informa el hecho relevante (rol cnrt)", async () => {
    await loVe(CNRT);
  });

  it("REQ-SUC-006: la respuesta exacta por rol: quien no ve el fundamento recibe solo la decisión y la fecha, sin quién validó ni con qué cargo", async () => {
    const decididaEn = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/);
    const completa = {
      decision: "rechazada",
      fundamento: FUNDAMENTO,
      fundamentoReservado: false,
      cargoOcupado: "jefe_up@belgrano",
      decididaPor: `usuario:${caso.jefe.id}`,
      decididaEn,
    };
    const reservada = {
      decision: "rechazada",
      fundamento: null,
      fundamentoReservado: true,
      cargoOcupado: null,
      decididaPor: null,
      decididaEn,
    };
    const delContratista: Usuario["alcance"] = {
      empresas: ["emp-vde-contratista", EMPRESA],
      lineas: ["belgrano"],
      ramales: ["c3"],
    };
    const delOperador: Usuario["alcance"] = { empresas: [EMPRESA], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION };
    const casos: [string, Usuario, object][] = [
      ["quien validó", caso.jefe, completa],
      [
        "cargo en el ramal",
        usuarioDe(EMPRESA, "u-1", [{ cargo: JEFE_DE_VIA, linea: "belgrano", ramal: "c3" }]),
        completa,
      ],
      ["CNRT", CNRT, completa],
      [
        "cargo en otro ramal",
        usuarioDe(EMPRESA, "u-2", [{ cargo: JEFE_DE_VIA, linea: "belgrano", ramal: "c14" }]),
        reservada,
      ],
      ["cargo en otra línea", usuarioDe(EMPRESA, "u-3", [{ cargo: JEFE_DE_VIA, linea: "san-martin" }]), reservada],
      ["sin cargo", usuarioDe(EMPRESA, "u-4"), reservada],
      ["subcontratista", { ...subcontratistaDe("emp-vde-contratista", ["c3"]), alcance: delContratista }, reservada],
      ["operador", { ...operadorDe("emp-vde-operador"), alcance: delOperador }, reservada],
    ];
    for (const [rol, usuario, esperada] of casos) {
      const { validaciones, cuerpo } = await enCadaLectura(usuario);
      for (const validacion of validaciones) expect(validacion, rol).toEqual(esperada);
      if (esperada === reservada) expect(cuerpo, rol).not.toContain(caso.jefe.id);
    }
    expect(respuestaDeLaValidacion.comunicacion.validacion).toEqual(completa);
  });

  it("REQ-SUC-006: fuera de alcance el suceso sigue sin verse, aunque el usuario ocupe un cargo o sea la CNRT", async () => {
    const deOtraEmpresa = usuarioDe("emp-vde-lectura-ajena", "u-vde-lectura-ajeno", [JEFE_UP_DE_BELGRANO]);
    const cnrtDeOtraLinea: Usuario = { ...CNRT, id: "u-cnrt-sm", alcance: { ...CNRT.alcance, lineas: ["san-martin"] } };
    for (const usuario of [deOtraEmpresa, cnrtDeOtraLinea]) {
      for (const url of [`/sucesos/comunicaciones/${caso.cnrt.id}`, `/sucesos/${caso.id}/comunicaciones`]) {
        const r = await pedir(usuario, "GET", url);
        expect(r.statusCode, r.body).toBe(404);
        expect(r.body).not.toContain(FUNDAMENTO);
      }
      const { comunicaciones } = await ok(pedir(usuario, "GET", "/sucesos/comunicaciones?limite=200"));
      expect(comunicaciones.map((c: Leida) => c.id)).not.toContain(caso.cnrt.id);
    }
  });
});

describe("el fundamento fuera de la auditoría y de los eventos", () => {
  // La exportación completa sin reservados (ADR 0015) lleva `auditoria.registro` entera: ahí no puede estar el texto.
  it("REQ-SUC-006: tras validar y exportar, el fundamento no está en ninguna columna de ningún registro de auditoría ni del outbox; está en la tabla de validaciones", async () => {
    // Un texto propio de este test, sin nada que JSON escape: se busca tal cual en cada fila.
    const fundamento = "Texto reservado de prueba xq7719 sobre el acuse del servidor del destinatario";
    const caso = await aValidar(EMPRESA_CONCESIONARIA);
    for (const envio of [caso.concedente, caso.cnrt]) {
      await ok(validar(caso.jefe, envio.id, "aprobada", fundamento), 201);
    }
    // Repetida (409), y los dos expedientes con reservados: el que lo lleva entero y el que lo reserva.
    await ok(validar(caso.jefe, caso.cnrt.id, "aprobada", fundamento), 409);
    for (const usuario of [caso.jefe, caso.registra]) {
      const conRol: Usuario = { ...usuario, roles: ["concesionario", "datos_reservados"] };
      await ok(
        pedir(conRol, "POST", `/sucesos/${caso.id}/exportacion`, {
          autoridad: "JST",
          motivo: "Nota NO-2026-3",
          incluirReservados: true,
          formato: "json",
        }),
      );
    }

    // `entorno.db` es la credencial dueña: ve todas las filas y columnas, sin filtro.
    const { rows: registros } = await sql<{ recurso: string; accion: string; fila: string }>`
      select recurso, accion, to_jsonb(r)::text as fila from auditoria.registro r order by secuencia`.execute(
      entorno.db,
    );
    const { rows: publicados } = await sql<{ fila: string }>`
      select to_jsonb(o)::text as fila from eventos.outbox o where datos->>'sucesoId' = ${caso.id}`.execute(entorno.db);
    const acciones = (recurso: string) => registros.filter((r) => r.recurso === recurso).map((r) => r.accion);
    // Están los registros que se revisan: la decisión de cada envío, la del reloj y las dos exportaciones.
    for (const { id } of [caso.concedente, caso.cnrt]) {
      expect(acciones(`sucesos.comunicacion/${id}`)).toEqual(["enviar", "validar"]);
    }
    expect((await auditoriaDelReloj(caso.id)).map((a) => a.accion)).toEqual(["validar"]);
    expect(acciones(`sucesos.suceso/${caso.id}`).filter((a) => a === "exportar")).toHaveLength(2);
    expect(publicados.length).toBeGreaterThan(0);
    // Ni el texto ni su huella simple, como en `aplicacion/personas.ts`.
    const huella = createHash("sha256").update(fundamento).digest("hex");
    for (const { fila } of [...registros, ...publicados]) {
      expect(fila).not.toContain("xq7719");
      expect(fila).not.toContain(huella);
    }

    // El registro alcanza para encontrarlo donde está.
    const { rows } = await sql<{ fundamento: string }>`
      select v.fundamento from sucesos.validaciones_de_comunicacion v
        join auditoria.registro r on r.despues->'validacion'->>'id' = v.id
       where r.recurso = ${`sucesos.comunicacion/${caso.cnrt.id}`} and r.accion = 'validar'`.execute(entorno.db);
    expect(rows).toEqual([{ fundamento }]);
  });
});
