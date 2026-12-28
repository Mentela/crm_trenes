// Avisos derivados del suceso, difusión validada y descarte del hecho relevante (T1-27; REQ-SUC-003, REQ-SUC-006 y
// REQ-SUC-025) contra PostgreSQL real (ADR 0006) con `fastify.inject`. La jurisdicción del ramal y km la responde la
// red en memoria (ADR 0009 §2). Cada escenario usa su propia empresa.
import { createHash } from "node:crypto";
import { type Kysely, sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CNRT,
  concesionarioDe,
  type Entorno,
  prepararEntorno,
  RED_DEL_ESCENARIO,
  subcontratistaDe,
} from "../entorno.test-utils.ts";
import { crearRedEnMemoria } from "../redEnMemoria.test-utils.ts";
import { crearTareaDeRelojesDelSuceso, RELOJES_DEL_SUCESO } from "../worker.ts";

let entorno: Entorno;

// Martes 6 de julio de 2027, mediodía.
const HOY = "2027-07-06T12:00:00-03:00";
const HORA_DEL_SUCESO = "2027-07-06T10:00:00-03:00";
const CONOCIMIENTO = "2027-07-06T10:10:00-03:00";

beforeAll(async () => {
  const red = crearRedEnMemoria(RED_DEL_ESCENARIO, [
    {
      ramal: "c3",
      kmDesde: 150,
      kmHasta: 250,
      provincia: { codigo: "AR-B", nombre: "Buenos Aires" },
      departamento: "Pergamino",
      municipio: "Pergamino",
    },
  ]);
  entorno = await prepararEntorno({ reloj: relojFijo(HOY), red });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const sha256 = (texto: string) => createHash("sha256").update(texto, "utf8").digest("hex");
const iso = (fecha: string) => new Date(fecha).toISOString();

const CONDUCTOR = { nombre: "Ramón Esteban Quiroga", legajo: "LEG-77123" };

/** Descarrilamiento con un herido y con terceros, que interrumpe la circulación en C3 km 210,5. */
const descarrilamiento = {
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: HORA_DEL_SUCESO,
  horaConocimiento: CONOCIMIENTO,
  clase: "accidente",
  categoria: "descarrilamiento",
  subtipo: "falla_tecnica",
  gravedad: "accidente_leve",
  conTerceros: true,
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 1 },
  interrumpe: true,
  conductor: CONDUCTOR,
};

async function suceso(usuario: Usuario, cambios: Record<string, unknown> = {}) {
  const alta = await pedir(usuario, "POST", "/sucesos", { ...descarrilamiento, ...cambios });
  expect(alta.statusCode, alta.body).toBe(201);
  return alta.json() as { id: string; version: number; motivosDeHechoRelevante: string[] };
}

async function contacto(usuario: Usuario, cuerpo: Record<string, unknown>) {
  const r = await pedir(usuario, "POST", "/sucesos/contactos-de-emergencia", {
    linea: "belgrano",
    ramal: "c3",
    telefono: "0800-000",
    ...cuerpo,
  });
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}

const avisoA = (cambios: Record<string, unknown> = {}) => ({
  tipo: "derivacion",
  destino: "policia",
  destinatario: "Comisaría 1ra de Pergamino",
  canal: "telefono",
  enviadoEn: "2027-07-06T10:20:00-03:00",
  texto: "Descarrilamiento en C3 km 210,500 con un herido leve. Se solicita presencia policial.",
  ...cambios,
});

async function eventosDelSuceso(sucesoId: string) {
  const { rows } = await sql<{ tipo: string; datos: Record<string, unknown> }>`
    select tipo, datos from eventos.outbox where datos->>'sucesoId' = ${sucesoId} order by seq`.execute(entorno.db);
  return rows;
}

describe("derivación de los avisos", () => {
  it("REQ-SUC-003: la derivación sale del suceso y de su jurisdicción, con los contactos de emergencia que corresponden", async () => {
    const usuario = concesionarioDe("emp-avi-der");
    const comisaria = await contacto(usuario, {
      tipo: "policia",
      nombre: "Comisaría 1ra de Pergamino",
      provincia: "AR-B",
      departamento: "Pergamino",
    });
    await contacto(usuario, { tipo: "policia", nombre: "Policía de Santa Fe", provincia: "AR-S" });
    const guardia = await contacto(usuario, { tipo: "guardia_legal", nombre: "Guardia Pasiva Legal 24 h" });
    const { id } = await suceso(usuario);

    const r = await pedir(usuario, "GET", `/sucesos/${id}/avisos`);
    expect(r.statusCode, r.body).toBe(200);
    const derivacion = r.json();
    expect(derivacion.jurisdiccion).toEqual({ provincia: "AR-B", departamento: "Pergamino", municipio: "Pergamino" });
    const destinos = derivacion.avisos.map((a: { tipo: string; destino: string }) => `${a.tipo}:${a.destino}`);
    expect(destinos).toEqual(
      expect.arrayContaining([
        "derivacion:jefe_up",
        "derivacion:policia",
        "derivacion:gpl",
        "derivacion:emergencias_medicas",
        "interrupcion:cnrt",
        "interrupcion:operadores_ramal",
        "hecho_relevante:concedente",
      ]),
    );
    // Lo que el suceso no dice, no se deriva: sin personal herido no hay aviso a RR. HH.
    expect(destinos).not.toContain("derivacion:rrhh_art");
    const policia = derivacion.avisos.find((a: { destino: string }) => a.destino === "policia");
    expect(policia).toMatchObject({
      ambito: "emergencias",
      jurisdiccion: "Pergamino, Pergamino, Buenos Aires",
      exigeValidacion: false,
      registrable: true,
      enviados: [],
    });
    expect(policia.contactos.map((c: { id: string }) => c.id)).toEqual([comisaria.id]);
    const gpl = derivacion.avisos.find((a: { destino: string }) => a.destino === "gpl");
    expect(gpl.contactos.map((c: { id: string }) => c.id)).toEqual([guardia.id]);
    expect(derivacion.avisos.find((a: { destino: string }) => a.destino === "operadores_ramal")).toMatchObject({
      exigeValidacion: true,
    });
    expect(derivacion.avisos.find((a: { destino: string }) => a.destino === "concedente")).toMatchObject({
      registrable: false,
    });

    const conPersonal = await pedir(usuario, "GET", `/sucesos/${id}/avisos?personalHerido=true`);
    expect(conPersonal.json().avisos.map((a: { destino: string }) => a.destino)).toContain("rrhh_art");
  });

  it("REQ-SUC-003: cada aviso queda con destinatario, hora, canal y la huella del texto, y publica el evento del boletín", async () => {
    const usuario = concesionarioDe("emp-avi-reg");
    const { id } = await suceso(usuario);
    const cuerpo = avisoA();

    const r = await pedir(usuario, "POST", `/sucesos/${id}/avisos`, cuerpo);
    expect(r.statusCode, r.body).toBe(201);
    const aviso = r.json();
    expect(aviso).toEqual({
      id: expect.stringMatching(/^avi_/),
      sucesoId: id,
      tipo: "derivacion",
      destino: "policia",
      ambito: "emergencias",
      motivo: "Denuncia policial: en todos los casos, aun sin daños",
      norma: "SO-PE-001 V.2.1 y V.3.3",
      obligatorio: true,
      jurisdiccion: "Pergamino, Pergamino, Buenos Aires",
      destinatario: "Comisaría 1ra de Pergamino",
      canal: "telefono",
      enviadoEn: iso(cuerpo.enviadoEn),
      huella: sha256(cuerpo.texto),
      validacionId: null,
      registradoPor: `usuario:${usuario.id}`,
      registradoEn: expect.any(String),
    });
    expect(r.headers.location).toBe(`/sucesos/avisos/${aviso.id}`);

    const leido = await pedir(usuario, "GET", `/sucesos/avisos/${aviso.id}`);
    expect(leido.statusCode, leido.body).toBe(200);
    expect(leido.json()).toEqual(aviso);

    const derivacion = (await pedir(usuario, "GET", `/sucesos/${id}/avisos`)).json();
    expect(derivacion.enviados).toEqual([aviso]);
    expect(derivacion.avisos.find((a: { destino: string }) => a.destino === "policia").enviados).toEqual([aviso.id]);

    const listado = (await pedir(usuario, "GET", "/sucesos/avisos")).json();
    expect(listado.avisos.map((a: { id: string }) => a.id)).toEqual([aviso.id]);
    expect(listado.avisos[0]).toMatchObject({
      numero: expect.stringMatching(/^BEL-2027-/),
      linea: "belgrano",
      ramal: "c3",
    });

    const [evento] = await entorno.eventos("sucesos.aviso-registrado", "avisoId", aviso.id);
    expect(evento).toEqual({
      sucesoId: id,
      numero: expect.stringMatching(/^BEL-2027-/),
      empresaId: "emp-avi-reg",
      linea: "belgrano",
      ramal: "c3",
      km: 210.5,
      avisoId: aviso.id,
      tipo: "derivacion",
      destino: "policia",
      ambito: "emergencias",
      canal: "telefono",
      enviadoEn: aviso.enviadoEn,
      obligatorio: true,
      validado: false,
    });
    expect(await entorno.auditados(`sucesos.aviso/${aviso.id}`)).toEqual([
      { accion: "crear", actor: `usuario:${usuario.id}` },
    ]);
  });

  it("REQ-SUC-003: rechaza un aviso que el suceso no deriva, el del hecho relevante y uno con datos inválidos", async () => {
    const usuario = concesionarioDe("emp-avi-422");
    const { id } = await suceso(usuario);

    const noDerivado = await pedir(usuario, "POST", `/sucesos/${id}/avisos`, avisoA({ destino: "comercial" }));
    expect(noDerivado.statusCode, noDerivado.body).toBe(422);
    expect(noDerivado.json().codigo).toBe("aviso-no-derivado");

    const hecho = await pedir(
      usuario,
      "POST",
      `/sucesos/${id}/avisos`,
      avisoA({ tipo: "hecho_relevante", destino: "concedente" }),
    );
    expect(hecho.statusCode, hecho.body).toBe(422);
    expect(hecho.json().codigo).toBe("aviso-no-registrable");

    const antes = await pedir(
      usuario,
      "POST",
      `/sucesos/${id}/avisos`,
      avisoA({ enviadoEn: "2027-07-06T09:00:00-03:00" }),
    );
    expect(antes.statusCode, antes.body).toBe(422);
    expect(antes.json().errores).toEqual([{ campo: "enviadoEn", mensaje: "El aviso no puede ser anterior al suceso" }]);

    const conCarga = await pedir(
      usuario,
      "POST",
      `/sucesos/${id}/avisos`,
      avisoA({ destino: "comercial", destinatario: "Comercial", circunstancias: { perdidaCarga: true } }),
    );
    expect(conCarga.statusCode, conCarga.body).toBe(201);
  });
});

describe("difusión validada y datos reservados", () => {
  it("REQ-SUC-025: un aviso a un operador exige la validación previa de Seguridad Operacional del mismo texto, auditada", async () => {
    const usuario = concesionarioDe("emp-avi-dif");
    const { id } = await suceso(usuario);
    const texto = "Interrupción del ramal C3 entre km 200 y 220 hasta nuevo aviso.";
    const alOperador = avisoA({
      tipo: "interrupcion",
      destino: "operadores_ramal",
      destinatario: "Operadores del ramal C3",
      canal: "correo_electronico",
      texto,
    });

    const sinValidar = await pedir(usuario, "POST", `/sucesos/${id}/avisos`, alOperador);
    expect(sinValidar.statusCode, sinValidar.body).toBe(422);
    expect(sinValidar.json().codigo).toBe("difusion-sin-validar");

    // Solo valida la concesionaria del suceso: un subcontratista de la misma empresa, no.
    const delSub = await pedir(
      subcontratistaDe("emp-avi-dif", ["c3"]),
      "POST",
      `/sucesos/${id}/validaciones-de-difusion`,
      {
        destino: "operadores_ramal",
        texto,
      },
    );
    expect(delSub.statusCode, delSub.body).toBe(403);

    const innecesaria = await pedir(usuario, "POST", `/sucesos/${id}/validaciones-de-difusion`, {
      destino: "policia",
      texto,
    });
    expect(innecesaria.statusCode, innecesaria.body).toBe(422);

    const v = await pedir(usuario, "POST", `/sucesos/${id}/validaciones-de-difusion`, {
      destino: "operadores_ramal",
      texto,
    });
    expect(v.statusCode, v.body).toBe(201);
    const validacion = v.json();
    expect(validacion).toEqual({
      id: expect.stringMatching(/^vdi_/),
      sucesoId: id,
      destino: "operadores_ramal",
      huella: sha256(texto),
      validadoPor: `usuario:${usuario.id}`,
      validadoEn: iso(HOY),
    });
    expect(await entorno.auditados(`sucesos.validacion-de-difusion/${validacion.id}`)).toEqual([
      { accion: "validar", actor: `usuario:${usuario.id}` },
    ]);

    const otroTexto = await pedir(usuario, "POST", `/sucesos/${id}/avisos`, {
      ...alOperador,
      texto: `${texto} Cambio de último momento.`,
      validacionId: validacion.id,
    });
    expect(otroTexto.statusCode, otroTexto.body).toBe(422);
    expect(otroTexto.json().errores).toEqual([{ campo: "validacionId", mensaje: "El texto no es el que se validó" }]);

    const otroDestino = await pedir(usuario, "POST", `/sucesos/${id}/avisos`, {
      ...alOperador,
      tipo: "seguro",
      destino: "seguros",
      validacionId: validacion.id,
    });
    expect(otroDestino.statusCode, otroDestino.body).toBe(422);

    const ok = await pedir(usuario, "POST", `/sucesos/${id}/avisos`, { ...alOperador, validacionId: validacion.id });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json()).toMatchObject({ validacionId: validacion.id, huella: sha256(texto), ambito: "operador" });
    const [evento] = await entorno.eventos("sucesos.aviso-registrado", "avisoId", ok.json().id);
    expect(evento).toMatchObject({ destino: "operadores_ramal", validado: true });
  });

  it("REQ-SUC-025: ni la validación ni un envío a terceros aceptan datos personales reservados, y ningún evento los lleva", async () => {
    const usuario = concesionarioDe("emp-avi-res");
    const { id } = await suceso(usuario);
    const texto = `Interrupción en C3: el conductor ${CONDUCTOR.nombre.toUpperCase()} resultó ileso.`;

    const validacion = await pedir(usuario, "POST", `/sucesos/${id}/validaciones-de-difusion`, {
      destino: "operadores_ramal",
      texto,
    });
    expect(validacion.statusCode, validacion.body).toBe(422);
    expect(validacion.json().codigo).toBe("datos-reservados");
    // El 422 no repite el dato reservado.
    expect(validacion.body).not.toContain("Quiroga");

    const conLegajo = await pedir(usuario, "POST", `/sucesos/${id}/avisos`, {
      ...avisoA({ tipo: "interrupcion", destino: "operadores_ramal", destinatario: "Operadores" }),
      texto: `Conductor legajo ${CONDUCTOR.legajo}`,
      validacionId: null,
    });
    expect(conLegajo.statusCode, conLegajo.body).toBe(422);
    expect(conLegajo.json().codigo).toBe("datos-reservados");

    // A la policía (funcionarios públicos) el texto puede identificar al conductor; el aviso guarda solo su huella.
    const policia = await pedir(usuario, "POST", `/sucesos/${id}/avisos`, avisoA({ texto }));
    expect(policia.statusCode, policia.body).toBe(201);
    expect(policia.body).not.toContain("Quiroga");

    // Nada de lo publicado para el suceso lleva el nombre, el legajo, el texto ni el destinatario de un aviso.
    const publicados = JSON.stringify(await eventosDelSuceso(id));
    for (const dato of [
      CONDUCTOR.nombre,
      "Quiroga",
      "QUIROGA",
      CONDUCTOR.legajo,
      texto,
      "Comisaría 1ra",
      sha256(texto),
    ]) {
      expect(publicados).not.toContain(dato);
    }
  });
});

describe("hecho relevante", () => {
  it("REQ-SUC-006: un suceso con motivo de hecho relevante abre el reloj de 24 h desde la hora de conocimiento", async () => {
    const usuario = concesionarioDe("emp-hr-reloj");
    const { id, motivosDeHechoRelevante } = await suceso(usuario);
    expect(motivosDeHechoRelevante).toEqual(["Personas heridas"]);
    const relojes = (await pedir(usuario, "GET", `/sucesos/${id}`)).json().relojes;
    expect(relojes.find((r: { clave: string }) => r.clave === "hecho_relevante")).toEqual({
      clave: "hecho_relevante",
      tipo: "hecho_relevante",
      inicio: iso(CONOCIMIENTO),
      vence: iso("2027-07-07T10:10:00-03:00"),
      cumplidoEn: null,
      descartadoEn: null,
    });

    const sinMotivo = await suceso(usuario, {
      victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
      interrumpe: false,
    });
    const sinReloj = (await pedir(usuario, "GET", `/sucesos/${sinMotivo.id}`)).json().relojes;
    expect(sinReloj.map((r: { clave: string }) => r.clave)).not.toContain("hecho_relevante");
  });

  it("REQ-SUC-006: descartarlo exige fundamento, que queda guardado y la auditoría referencia; el reloj deja de correr y la derivación lo quita", async () => {
    const usuario = concesionarioDe("emp-hr-desc");
    const { id, version } = await suceso(usuario);
    const url = `/sucesos/${id}/hecho-relevante/descarte`;
    const fundamento = "El herido es un tercero con lesión leve atendida en el lugar; no afecta el servicio.";

    const sinFundamento = await pedir(usuario, "POST", url, { fundamento: "no aplica", version });
    expect(sinFundamento.statusCode, sinFundamento.body).toBe(422);
    const vieja = await pedir(usuario, "POST", url, { fundamento, version: version + 5 });
    expect(vieja.statusCode, vieja.body).toBe(409);

    const r = await pedir(usuario, "POST", url, { fundamento, version });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toEqual({
      sucesoId: id,
      motivos: ["Personas heridas"],
      fundamento,
      descartadoEn: iso(HOY),
      version: version + 1,
    });

    const leido = (await pedir(usuario, "GET", `/sucesos/${id}`)).json();
    expect(leido.version).toBe(version + 1);
    expect(leido.relojes.find((x: { clave: string }) => x.clave === "hecho_relevante")).toMatchObject({
      descartadoEn: iso(HOY),
      cumplidoEn: null,
    });
    const { rows } = await sql<{ accion: string; despues: { fundamento: string } }>`
      select accion, despues from auditoria.registro where recurso = ${`sucesos.suceso/${id}`}
        and accion = 'descartar-hecho-relevante'`.execute(entorno.db);
    expect(rows).toEqual([
      { accion: "descartar-hecho-relevante", despues: expect.objectContaining({ fundamento: "[reservado]" }) },
    ]);
    expect(await entorno.textosGuardados(rows[0]?.despues)).toEqual({ fundamento });
    expect(JSON.stringify(rows)).not.toContain("tercero con lesión");
    const [evento] = await entorno.eventos("sucesos.hecho-relevante-descartado", "sucesoId", id);
    expect(evento).toMatchObject({ sucesoId: id, descartadoEn: iso(HOY), motivos: ["Personas heridas"] });
    expect(JSON.stringify(evento)).not.toContain("tercero con lesión");

    const otra = await pedir(usuario, "POST", url, { fundamento, version: version + 1 });
    expect(otra.statusCode, otra.body).toBe(409);

    const derivacion = (await pedir(usuario, "GET", `/sucesos/${id}/avisos`)).json();
    expect(derivacion.avisos.map((a: { tipo: string }) => a.tipo)).not.toContain("hecho_relevante");

    // Editar el suceso no reabre el reloj descartado.
    const edicion = await pedir(usuario, "PATCH", `/sucesos/${id}`, { version: version + 1, tren: "T-4021" });
    expect(edicion.statusCode, edicion.body).toBe(200);
    const despues = (await pedir(usuario, "GET", `/sucesos/${id}`)).json().relojes;
    expect(despues.find((x: { clave: string }) => x.clave === "hecho_relevante").descartadoEn).toBe(iso(HOY));
  });

  it("REQ-SUC-006: la tarea programada avisa el reloj a la hora 18 y al vencer, una sola vez por estado", async () => {
    const usuario = concesionarioDe("emp-hr-alerta");
    const { id } = await suceso(usuario);
    const correr = async (hora: string) => {
      const tarea = crearTareaDeRelojesDelSuceso({ concesion: entorno.dependencias.concesion, reloj: relojFijo(hora) });
      expect(tarea).toMatchObject({ nombre: RELOJES_DEL_SUCESO, zonaHoraria: "America/Argentina/Buenos_Aires" });
      await tarea.manejar({
        trabajoId: "prueba",
        db: entorno.db as unknown as Kysely<object>,
        senal: new AbortController().signal,
      });
      return (await entorno.eventos("sucesos.alerta-de-reloj", "sucesoId", id)).filter(
        (e) => e.tipo === "hecho_relevante",
      );
    };

    expect(await correr("2027-07-07T04:00:00-03:00")).toEqual([]);
    const aLas18 = await correr("2027-07-07T04:12:00-03:00");
    expect(aLas18).toEqual([
      expect.objectContaining({
        sucesoId: id,
        tipo: "hecho_relevante",
        estado: "por_vencer",
        vence: iso("2027-07-07T10:10:00-03:00"),
      }),
    ]);
    expect(await correr("2027-07-07T05:00:00-03:00")).toHaveLength(1);
    const vencido = await correr("2027-07-07T10:15:00-03:00");
    expect(vencido.map((e) => e.estado)).toEqual(["por_vencer", "vencido"]);
    expect(await correr("2027-07-07T11:00:00-03:00")).toHaveLength(2);
  });

  it("REQ-SUC-004: la restitución y el restablecimiento ya cumplidos quedan cumplidos y la tarea programada no los avisa", async () => {
    const usuario = concesionarioDe("emp-rel-cumplido");
    const { id, version } = await suceso(usuario);
    // Técnico 8.3.1 y contrato 7.6.4.1: los trabajos empezaron a las 11:00 y el tramo se normalizó a las 11:30. Nadie
    // los carga todavía por la API: se escriben en la fila y la edición del suceso sincroniza sus relojes.
    await sql`update sucesos.sucesos set inicio_trabajos = ${new Date("2027-07-06T11:00:00-03:00")},
      normalizado_en = ${new Date("2027-07-06T11:30:00-03:00")} where id = ${id}`.execute(entorno.db);
    const edicion = await pedir(usuario, "PATCH", `/sucesos/${id}`, { version, tren: "T-4022" });
    expect(edicion.statusCode, edicion.body).toBe(200);

    const relojes = (await pedir(usuario, "GET", `/sucesos/${id}`)).json().relojes as {
      clave: string;
      cumplidoEn: string | null;
    }[];
    expect(relojes.find((r) => r.clave === "restitucion")?.cumplidoEn).toBe(iso("2027-07-06T11:00:00-03:00"));
    expect(relojes.find((r) => r.clave === "restablecimiento")?.cumplidoEn).toBe(iso("2027-07-06T11:30:00-03:00"));

    for (const hora of ["2027-07-07T04:12:00-03:00", "2027-07-07T10:15:00-03:00"]) {
      const tarea = crearTareaDeRelojesDelSuceso({ concesion: entorno.dependencias.concesion, reloj: relojFijo(hora) });
      await tarea.manejar({
        trabajoId: "prueba",
        db: entorno.db as unknown as Kysely<object>,
        senal: new AbortController().signal,
      });
    }
    const alertas = await entorno.eventos("sucesos.alerta-de-reloj", "sucesoId", id);
    // Solo el hecho relevante, que sigue sin comunicarse, avisa.
    expect(alertas.map((e) => [e.tipo, e.estado])).toEqual([
      ["hecho_relevante", "por_vencer"],
      ["hecho_relevante", "vencido"],
    ]);
  });
});

describe("alcance sobre el suceso", () => {
  it("REQ-SUC-003: otra empresa y otro ramal reciben 404 al leer o registrar un aviso o descartar el hecho relevante, y no lo ven en los listados", async () => {
    const duenio = concesionarioDe("emp-avi-alc");
    const { id, version } = await suceso(duenio);
    const aviso = (await pedir(duenio, "POST", `/sucesos/${id}/avisos`, avisoA())).json();

    for (const ajeno of [concesionarioDe("emp-avi-otra"), subcontratistaDe("emp-avi-alc", ["c14"])]) {
      const pedidos = [
        await pedir(ajeno, "GET", `/sucesos/${id}/avisos`),
        await pedir(ajeno, "POST", `/sucesos/${id}/avisos`, avisoA()),
        await pedir(ajeno, "GET", `/sucesos/avisos/${aviso.id}`),
        await pedir(ajeno, "POST", `/sucesos/${id}/hecho-relevante/descarte`, {
          fundamento: "Un fundamento suficientemente largo para pasar",
          version,
        }),
        await pedir(ajeno, "POST", `/sucesos/${id}/validaciones-de-difusion`, { destino: "seguros", texto: "x" }),
      ];
      for (const r of pedidos) expect(r.statusCode, `${ajeno.id}: ${r.body}`).toBe(404);
      const listado = (await pedir(ajeno, "GET", "/sucesos/avisos")).json();
      expect(listado.avisos.map((a: { sucesoId: string }) => a.sucesoId)).not.toContain(id);
    }

    // La CNRT lee (solo lectura) y no escribe.
    expect((await pedir(CNRT, "GET", `/sucesos/avisos/${aviso.id}`)).statusCode).toBe(200);
    expect((await pedir(CNRT, "POST", `/sucesos/${id}/avisos`, avisoA())).statusCode).toBe(403);

    // El suceso sigue con su reloj abierto: ningún intento ajeno lo descartó.
    const relojes = (await pedir(duenio, "GET", `/sucesos/${id}`)).json().relojes;
    expect(relojes.find((r: { clave: string }) => r.clave === "hecho_relevante").descartadoEn).toBeNull();
  });
});
