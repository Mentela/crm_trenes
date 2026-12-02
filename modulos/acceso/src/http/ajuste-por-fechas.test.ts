// Convenios «a ajustar» según las fechas, convenio con un modelo vigente a la firma y corrección de fecha que no borra
// un silencio con convenios (técnico 5.4.2.3), contra PostgreSQL real (ADR 0006) con `fastify.inject`. El convenio
// modelo es único de la concesión, así que cada bloque usa su propia base.
import type { Usuario } from "@crm/identidad";
import { sumarDias } from "@crm/plazos";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { vencimientoDelSilencio } from "../dominio/versiones.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

const MODELO = "/acceso/convenio-modelo/versiones";
const SOLICITUDES = "/acceso/solicitudes";
const CONVENIOS = "/acceso/convenios";

const { concesionarioA, concesionarioB, operadorNorte } = USUARIOS;

/** Las 15 h del día, hora argentina. */
const a = (dia: string) => `${dia}T15:00:00-03:00`;

const campos = (respuesta: { json(): { errores?: { campo: string }[] } }) =>
  (respuesta.json().errores ?? []).map((e) => e.campo);

function crearAyudas(obtener: () => Entorno) {
  async function pedir(usuario: Usuario, metodo: "GET" | "POST", url: string, cuerpo?: unknown) {
    return obtener().app.inject({
      method: metodo,
      url,
      headers: { authorization: `Bearer ${await obtener().token(usuario)}` },
      ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
    });
  }
  const esperar = async (respuesta: ReturnType<typeof pedir>, estado: number) => {
    const r = await respuesta;
    expect(r.statusCode, r.body).toBe(estado);
    return r.json();
  };
  return {
    pedir,
    fijar: (dia: string) => obtener().reloj.fijar(a(dia)),
    async preparar() {
      obtener().reloj.fijar(a("2026-06-10"));
      await esperar(
        pedir(concesionarioA, "POST", "/acceso/operadores", {
          operadorEmpresaId: "cargas-norte",
          razonSocial: "Cargas del Norte SA",
          linea: "belgrano",
          inscripcion: { numero: "RNOF-1", inscriptoEl: "2026-05-10", constancia: "Disposición 12/2026" },
          vinculacion: { vinculado: false, causa: null, vigenteDesde: "2026-05-10", fundamento: "Declaración jurada" },
        }),
        201,
      );
    },
    crear: (titulo: string, cambios: string | null = null) =>
      esperar(
        pedir(concesionarioA, "POST", MODELO, {
          titulo,
          referencia: `EX-2026-${titulo}`,
          ...(cambios === null ? {} : { cambios }),
        }),
        201,
      ),
    presentar: (id: string, presentadaEl: string, extra: Record<string, unknown> = {}) =>
      esperar(
        pedir(concesionarioA, "POST", `${MODELO}/${id}/presentacion`, {
          presentadaEl,
          constancia: `Nota de presentación del ${presentadaEl}`,
          ...extra,
        }),
        200,
      ),
    aprobar: (id: string, aprobadaEl: string) =>
      esperar(
        pedir(concesionarioB, "POST", `${MODELO}/${id}/aprobacion`, {
          aprobadaEl,
          acto: `Resolución AR del ${aprobadaEl}`,
        }),
        200,
      ),
    responder: (id: string, resultado: "observada" | "rechazada", respondidaEl: string) =>
      esperar(
        pedir(concesionarioB, "POST", `${MODELO}/${id}/respuesta`, {
          resultado,
          respondidaEl,
          constancia: `Nota AR del ${respondidaEl}`,
        }),
        200,
      ),
    async solicitudAprobada(): Promise<string> {
      const solicitud = await esperar(
        pedir(operadorNorte, "POST", SOLICITUDES, { linea: "belgrano", descripcion: "Granos" }),
        201,
      );
      await esperar(pedir(concesionarioA, "POST", `${SOLICITUDES}/${solicitud.id}/aprobacion`), 200);
      return solicitud.id;
    },
    convenio: (solicitudId: string, modeloVersionId: string, firmadoEl: string) =>
      pedir(concesionarioA, "POST", CONVENIOS, {
        solicitudId,
        firmadoPorOperadorEl: firmadoEl,
        firmadoPorConcesionarioEl: firmadoEl,
        clausulas: {
          acceso: "Cláusula 3",
          seguridadYMantenimiento: "Cláusula 5",
          peaje: "Cláusula 7",
          resolucionDeConflictos: "Cláusula 12",
        },
        modeloVersionId,
      }),
    async aAjustar(): Promise<string[]> {
      const lista = (await pedir(concesionarioA, "GET", `${CONVENIOS}?aAjustar=true`)).json().convenios;
      return lista.map((c: { id: string }) => c.id);
    },
  };
}

describe("convenio firmado con una versión utilizable por silencio después de aprobada una posterior", () => {
  let entorno: Entorno;
  const ayudas = crearAyudas(() => entorno);
  const { fijar, crear, presentar, aprobar, solicitudAprobada, convenio, aAjustar, pedir } = ayudas;

  beforeAll(async () => {
    entorno = await prepararEntorno();
    await ayudas.preparar();
  });
  afterAll(() => entorno?.cerrar());

  it("REQ-ACC-005: se aprueba v3 y después v2 queda utilizable por silencio: el convenio firmado con v2 no queda «a ajustar» contra v3", async () => {
    fijar("2026-06-10");
    const v1 = await crear("modelo-1");
    const v2 = await crear("modelo-2");
    const v3 = await crear("modelo-3");
    await presentar(v3.id, "2026-06-10");
    fijar("2026-06-15");
    await aprobar(v3.id, "2026-06-12");
    // La versión 2 se presenta después de aprobada la 3: no la reemplaza, y sus 15 DH corren solos.
    await presentar(v2.id, "2026-06-15");
    const solicitud = await solicitudAprobada();

    const utilizableDesde = sumarDias(vencimientoDelSilencio("2026-06-15"), 1);
    const firma = sumarDias(utilizableDesde, 1);
    fijar(firma);
    expect((await pedir(concesionarioA, "GET", `${MODELO}/${v2.id}`)).json()).toMatchObject({
      estado: "presentada",
      silencio: { estado: "utilizable_por_silencio", utilizableDesde },
      vigente: true,
    });
    // Un borrador nunca rigió: con él no se firma.
    const conBorrador = await convenio(solicitud, v1.id, firma);
    expect(conBorrador.statusCode, conBorrador.body).toBe(422);
    expect(campos(conBorrador)).toEqual(["modeloVersionId"]);

    const firmado = await convenio(solicitud, v2.id, firma);
    expect(firmado.statusCode, firmado.body).toBe(201);
    expect(firmado.json()).toMatchObject({ modeloVersion: "v2", ajuste: null });
    // La 3 se aprobó antes de la firma: el convenio se firmó con un modelo que regía y nada cambió después.
    expect(await aAjustar()).toEqual([]);
    expect((await pedir(concesionarioA, "GET", `${CONVENIOS}/${firmado.json().id}`)).json().ajuste).toBeNull();
  });
});

describe("convenio firmado con v3 utilizable y aprobación posterior de v2", () => {
  let entorno: Entorno;
  const ayudas = crearAyudas(() => entorno);
  const { fijar, crear, presentar, aprobar, responder, solicitudAprobada, convenio, aAjustar, pedir } = ayudas;
  let solicitud: string;

  beforeAll(async () => {
    entorno = await prepararEntorno();
    await ayudas.preparar();
  });
  afterAll(() => entorno?.cerrar());

  it("REQ-ACC-005: v3 queda utilizable, se firma con v3 y después se aprueba v2: el convenio sí queda «a ajustar»", async () => {
    fijar("2026-06-10");
    await crear("modelo-1");
    const v2 = await crear("modelo-2");
    const v3 = await crear("modelo-3");
    // Miércoles 10 de junio: los 15 DH de la 3 vencen el 2 de julio; es utilizable desde el 3.
    await presentar(v3.id, "2026-06-10");
    solicitud = await solicitudAprobada();

    fijar("2026-07-03");
    const firmado = await convenio(solicitud, v3.id, "2026-07-03");
    expect(firmado.statusCode, firmado.body).toBe(201);
    const id = firmado.json().id;
    expect(firmado.json()).toMatchObject({ modeloVersion: "v3", ajuste: null });

    fijar("2026-07-06");
    await presentar(v2.id, "2026-07-06");
    fijar("2026-07-10");
    await aprobar(v2.id, "2026-07-08");
    // La aprobación de la 2 es posterior a la firma: aunque tenga número menor, el convenio se ajusta a ella.
    expect(await aAjustar()).toEqual([id]);
    expect((await pedir(concesionarioA, "GET", `${CONVENIOS}/${id}`)).json().ajuste).toEqual({
      firmadoCon: { id: v3.id, numero: 3 },
      aprobado: { id: v2.id, numero: 2 },
    });
  });

  it("REQ-ACC-005: el convenio exige una versión del modelo vigente a la firma: no una reemplazada, en curso, observada ni rechazada", async () => {
    fijar("2026-07-10");
    const [v3] = (await pedir(concesionarioA, "GET", `${MODELO}?estado=reemplazada`)).json().versiones;
    const v4 = await crear("modelo-4");
    await presentar(v4.id, "2026-07-10");
    const otra = await solicitudAprobada();
    // La 3 dejó de regir el 6 de julio, cuando la reemplazó la presentación de la 2; la 4 está en curso.
    for (const [version, firma] of [
      [v3.id, "2026-07-10"],
      [v4.id, "2026-07-10"],
    ] as const) {
      const respuesta = await convenio(otra, version, firma);
      expect(respuesta.statusCode, respuesta.body).toBe(422);
      expect(campos(respuesta)).toEqual(["modeloVersionId"]);
    }
    await responder(v4.id, "observada", "2026-07-10");
    const v5 = await crear("modelo-5");
    await presentar(v5.id, "2026-07-10");
    await responder(v5.id, "rechazada", "2026-07-10");
    fijar("2026-08-20");
    for (const version of [v4.id, v5.id]) {
      const respuesta = await convenio(otra, version, "2026-08-20");
      expect(respuesta.statusCode, respuesta.body).toBe(422);
      expect(campos(respuesta)).toEqual(["modeloVersionId"]);
    }
  });
});

describe("corrección de la fecha de una presentación pendiente", () => {
  let entorno: Entorno;
  const ayudas = crearAyudas(() => entorno);
  const { fijar, crear, presentar, solicitudAprobada, convenio, pedir } = ayudas;

  beforeAll(async () => {
    entorno = await prepararEntorno();
    await ayudas.preparar();
  });
  afterAll(() => entorno?.cerrar());

  it("REQ-ACC-003: la versión correctora solo corrige la fecha: mismo título, referencia y cambios; y no borra un silencio vencido que ya tiene convenios (409)", async () => {
    fijar("2026-07-01");
    const solicitud = await solicitudAprobada();
    fijar("2026-07-31");
    const mal = await crear("modelo-1", "Peaje por tonelada");
    expect(await presentar(mal.id, "2026-07-03")).toMatchObject({
      silencio: { estado: "utilizable_por_silencio", utilizableDesde: "2026-07-28" },
    });

    const motivo = "La presentación de la versión 1 se cargó como del 3 de julio: fue el 30";
    for (const [titulo, cambios] of [
      ["modelo-1-bis", "Peaje por tonelada"],
      ["modelo-1", "Peaje por kilómetro"],
    ] as const) {
      const distinta = await crear(titulo, cambios);
      const respuesta = await pedir(concesionarioA, "POST", `${MODELO}/${distinta.id}/presentacion`, {
        presentadaEl: "2026-07-30",
        constancia: "Cargo 30/07",
        correccion: motivo,
      });
      expect(respuesta.statusCode, respuesta.body).toBe(422);
      expect(campos(respuesta)).toEqual(["correccion"]);
    }

    // Con la versión utilizable por silencio se firma un convenio.
    const firmado = await convenio(solicitud, mal.id, "2026-07-29");
    expect(firmado.statusCode, firmado.body).toBe(201);

    const correctora = await crear("modelo-1", "Peaje por tonelada");
    const respuesta = await pedir(concesionarioA, "POST", `${MODELO}/${correctora.id}/presentacion`, {
      presentadaEl: "2026-07-30",
      constancia: "Cargo 30/07",
      correccion: motivo,
    });
    expect(respuesta.statusCode, respuesta.body).toBe(409);
    // La versión con convenios sigue presentada y utilizable; la correctora sigue en borrador.
    expect((await pedir(concesionarioA, "GET", `${MODELO}/${mal.id}`)).json()).toMatchObject({
      estado: "presentada",
      reemplazo: null,
      silencio: { estado: "utilizable_por_silencio", utilizableDesde: "2026-07-28" },
      vigente: true,
    });
    expect((await pedir(concesionarioA, "GET", `${MODELO}/${correctora.id}`)).json().estado).toBe("borrador");
  });
});
