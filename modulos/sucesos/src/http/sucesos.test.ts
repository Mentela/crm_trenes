// Alta, edición, consulta y listado del suceso (T1-22) contra PostgreSQL real (ADR 0006) con `fastify.inject`. La red
// ferroviaria es la implementación en memoria del puerto `ConsultasDeRed` (ADR 0009 §2). Cada escenario usa su propia
// empresa para no depender de lo que registran los demás.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CNRT, concesionarioDe, type Entorno, prepararEntorno, subcontratistaDe } from "../entorno.test-utils.ts";

let entorno: Entorno;

const HOY = "2027-06-15T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const SUCESOS = "/sucesos";
const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);

/** Un descarrilamiento en Belgrano C3 con los once datos del aviso completos. */
const avisoCompleto = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 138.42,
  horaSuceso: "2027-04-10T08:15:00-03:00",
  horaConocimiento: "2027-04-10T08:20:00-03:00",
  clase: "accidente",
  categoria: "descarrilamiento",
  subtipo: "falla_tecnica",
  gravedad: "accidente_leve",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
  conTerceros: false,
  interrumpe: true,
  afectaViaPrincipal: true,
  marcas: { incendio: false, derrame: false, danoAmbiental: false },
  tren: "Tren 2045",
  locomotora: "GT22 9015",
  conductor: { nombre: "Juan Pérez", legajo: "L-1234" },
  jefeTren: { nombre: "Ana Gómez", legajo: "L-5678" },
  origen: "Tucumán",
  destino: "Rosario",
  magnitud: { vagones: [{ numero: "V-1", posicion: 3, estado: "descarrilado" }], detalle: "" },
  danosViaM: 40,
  clima: "Despejado",
  accesoVehicular: true,
  otrosDatos: "Sin pérdida de carga",
  ...cambios,
});

/** Lo mínimo para el alta: hora del suceso y de conocimiento, ramal y km, y la clasificación. */
const avisoMinimo = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: "2027-05-02T14:00:00-03:00",
  horaConocimiento: "2027-05-02T14:10:00-03:00",
  clase: "incidente",
  gravedad: "incidente",
  interrumpe: false,
  ...cambios,
});

async function alta(usuario: Usuario, cuerpo: Record<string, unknown>) {
  const respuesta = await pedir(usuario, "POST", SUCESOS, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

describe("alta del suceso", () => {
  it("REQ-SUC-001: el alta rechaza un suceso sin hora del suceso, hora de conocimiento, ramal y km", async () => {
    const usuario = concesionarioDe("emp-alta-1");
    const respuesta = await pedir(usuario, "POST", SUCESOS, {
      linea: "belgrano",
      clase: "incidente",
      gravedad: "incidente",
      interrumpe: false,
    });
    expect(respuesta.statusCode).toBe(422);
    expect(respuesta.headers["content-type"]).toContain("application/problem+json");
    const campos = respuesta.json().errores.map((e: { campo: string }) => e.campo);
    expect(campos).toEqual(["horaSuceso", "horaConocimiento", "ramal", "km"]);
    const { rows } = await sql`select count(*)::int as n from sucesos.sucesos where empresa_id = 'emp-alta-1'`.execute(
      entorno.db,
    );
    expect(rows).toEqual([{ n: 0 }]);
  });

  it("REQ-SUC-001: los datos de los once que faltan quedan listados en el suceso registrado", async () => {
    const usuario = concesionarioDe("emp-alta-2");
    const suceso = await alta(usuario, avisoMinimo());
    expect(suceso).toMatchObject({ estado: "registrado", empresaId: "emp-alta-2", linea: "belgrano", ramal: "c3" });
    expect(suceso.datosFaltantes).toEqual([
      "tren",
      "conductor",
      "origen_destino",
      "via_principal",
      "magnitud",
      "danos_via",
      "clima",
      "acceso_vehicular",
      "otros_datos",
    ]);
    expect(suceso.numero).toBe("BEL-2027-0001");
    const otro = await alta(usuario, avisoMinimo());
    expect(otro.numero).toBe("BEL-2027-0002");
  });

  it("REQ-SUC-001: no pasa a «informado» mientras falte un dato sin «no aplica» con fundamento", async () => {
    const usuario = concesionarioDe("emp-informe");
    const suceso = await alta(usuario, avisoMinimo());

    const incompleto = await pedir(usuario, "POST", `${SUCESOS}/${suceso.id}/informar`, { version: 1 });
    expect(incompleto.statusCode).toBe(422);
    expect(incompleto.json().codigo).toBe("datos-faltantes");
    expect(incompleto.json().errores.map((e: { campo: string }) => e.campo)).toContain("tren");

    const sinFundamento = await pedir(usuario, "PATCH", `${SUCESOS}/${suceso.id}`, {
      version: 1,
      noAplica: [{ dato: "tren", fundamento: "  " }],
    });
    expect(sinFundamento.statusCode).toBe(422);

    const completado = await pedir(usuario, "PATCH", `${SUCESOS}/${suceso.id}`, {
      version: 1,
      afectaViaPrincipal: false,
      origen: "Tucumán",
      destino: "Rosario",
      clima: "Lluvia",
      accesoVehicular: true,
      otrosDatos: "Señal 14 en rojo transpuesta",
      noAplica: [
        { dato: "tren", fundamento: "Maniobra en playa sin número de tren" },
        { dato: "conductor", fundamento: "Lo informa el operador en el parte" },
        { dato: "magnitud", fundamento: "Sin vagones afectados" },
        { dato: "danos_via", fundamento: "Sin daños en la vía" },
      ],
    });
    expect(completado.statusCode, completado.body).toBe(200);
    expect(completado.json()).toMatchObject({ estado: "registrado", datosFaltantes: [], version: 2 });

    const informado = await pedir(usuario, "POST", `${SUCESOS}/${suceso.id}/informar`, { version: 2 });
    expect(informado.statusCode, informado.body).toBe(200);
    expect(informado.json()).toMatchObject({ estado: "informado", version: 3 });
    const eventos = await entorno.eventos("sucesos.suceso-actualizado", "sucesoId", suceso.id);
    expect(eventos.at(-1)).toMatchObject({ estado: "informado", cambios: ["estado"] });

    // Ya informado, una edición no puede dejarlo con un dato faltante.
    const borrar = await pedir(usuario, "PATCH", `${SUCESOS}/${suceso.id}`, { version: 3, clima: null });
    expect(borrar.statusCode).toBe(422);
  });

  it("REQ-SUC-001: con los once datos completos se informa directamente", async () => {
    const usuario = concesionarioDe("emp-completo");
    const suceso = await alta(usuario, avisoCompleto());
    expect(suceso.datosFaltantes).toEqual([]);
    const informado = await pedir(usuario, "POST", `${SUCESOS}/${suceso.id}/informar`, { version: 1 });
    expect(informado.statusCode, informado.body).toBe(200);
    expect(informado.json().estado).toBe("informado");
  });

  it("REQ-SUC-002: un accidente sin uno de los siete tipos se rechaza", async () => {
    const usuario = concesionarioDe("emp-clasif");
    const sinTipo = await pedir(usuario, "POST", SUCESOS, avisoCompleto({ categoria: undefined }));
    expect(sinTipo.statusCode).toBe(422);
    expect(sinTipo.json()).toMatchObject({ codigo: "clasificacion-invalida" });
    const conIncidencia = await pedir(usuario, "POST", SUCESOS, avisoCompleto({ categoria: "incidencia" }));
    expect(conIncidencia.statusCode).toBe(422);
  });

  it("REQ-SUC-002: la gravedad usa la escala de SO-001 y el accidente va al registro de accidentes", async () => {
    const usuario = concesionarioDe("emp-gravedad");
    const conFatal = await pedir(
      usuario,
      "POST",
      SUCESOS,
      avisoCompleto({ victimas: { fatales: 1, heridosGraves: 0, heridosLeves: 0 }, gravedad: "accidente_leve" }),
    );
    expect(conFatal.statusCode).toBe(422);
    const suceso = await alta(
      usuario,
      avisoCompleto({ victimas: { fatales: 1, heridosGraves: 0, heridosLeves: 2 }, gravedad: "accidente_grave" }),
    );
    expect(suceso).toMatchObject({
      clase: "accidente",
      categoria: "descarrilamiento",
      gravedad: "accidente_grave",
      registro: "accidentes",
      victimas: { fatales: 1, heridosGraves: 0, heridosLeves: 2 },
    });
    expect(suceso.motivosDeHechoRelevante).toEqual(
      expect.arrayContaining(["Víctimas fatales", "Accidente grave", "Personas heridas"]),
    );
  });

  it("REQ-SUC-002: una no conformidad no entra al registro de incidencias y sale como evento para el SGSO", async () => {
    const usuario = concesionarioDe("emp-nc");
    const suceso = await alta(
      usuario,
      avisoMinimo({ noConformidad: "deficiencia_seguridad", gravedad: "incidente_grave", subtipo: "infraestructura" }),
    );
    expect(suceso).toMatchObject({ registro: "sgso", noConformidad: "deficiencia_seguridad", categoria: "incidencia" });
    const [evento] = await entorno.eventos("sucesos.no-conformidad-registrada", "sucesoId", suceso.id);
    expect(evento).toEqual({
      sucesoId: suceso.id,
      empresaId: "emp-nc",
      linea: "belgrano",
      ramal: "c3",
      km: 210.5,
      tipo: "deficiencia_seguridad",
      gravedad: "incidente_grave",
      categoria: "incidencia",
      subtipo: "infraestructura",
      detectadaEn: new Date("2027-05-02T14:00:00-03:00").toISOString(),
    });
    const accidente = await pedir(usuario, "POST", SUCESOS, avisoCompleto({ noConformidad: "no_conformidad" }));
    expect(accidente.statusCode).toBe(422);
  });

  it("consulta tramo y alcance con la fecha del suceso dentro de la transacción del alta", async () => {
    const usuario = concesionarioDe("emp-red");
    const antes = entorno.red.consultas.length;
    // 23:30 del 10 de abril en Argentina es 11 de abril en UTC: la fecha de vigencia es la del suceso en Argentina.
    const suceso = await alta(
      usuario,
      avisoCompleto({ horaSuceso: "2027-04-10T23:30:00-03:00", horaConocimiento: "2027-04-10T23:40:00-03:00" }),
    );
    expect(entorno.red.consultas.slice(antes)).toEqual([
      { metodo: "tramo", ramal: "c3", km: 138.42, fecha: "2027-04-10", enTransaccion: true },
    ]);
    expect(suceso).toMatchObject({ fueraDeLaConcesion: false, tramoId: "tra-c3-0" });
  });

  it("una ubicación fuera de la concesión se registra igual, marcada en el suceso", async () => {
    const usuario = concesionarioDe("emp-fuera");
    const suceso = await alta(usuario, avisoCompleto({ km: 712.3 }));
    expect(suceso).toMatchObject({ km: 712.3, fueraDeLaConcesion: true, tramoId: null });
    // Antes de la toma de posesión el tramo no regía: también queda fuera.
    const antesDeLaTdp = await alta(
      usuario,
      avisoCompleto({ horaSuceso: "2027-02-20T10:00:00-03:00", horaConocimiento: "2027-02-20T10:05:00-03:00" }),
    );
    expect(antesDeLaTdp.fueraDeLaConcesion).toBe(true);
  });

  it("publica sucesos.suceso-registrado con tipo, gravedad, ubicación y marcas, sin datos personales, y audita", async () => {
    const usuario = concesionarioDe("emp-evento");
    const suceso = await alta(
      usuario,
      avisoCompleto({
        categoria: "incendio_derrame",
        subtipo: "material_rodante",
        marcas: { incendio: true, derrame: true, danoAmbiental: true },
      }),
    );
    const [evento] = await entorno.eventos("sucesos.suceso-registrado", "sucesoId", suceso.id);
    expect(evento).toMatchObject({
      sucesoId: suceso.id,
      numero: suceso.numero,
      empresaId: "emp-evento",
      linea: "belgrano",
      ramal: "c3",
      km: 138.42,
      estado: "registrado",
      clase: "accidente",
      categoria: "incendio_derrame",
      subtipo: "material_rodante",
      gravedad: "accidente_leve",
      registro: "accidentes",
      marcas: { incendio: true, derrame: true, danoAmbiental: true },
      fueraDeLaConcesion: false,
      datosFaltantes: [],
    });
    expect(evento?.motivosDeHechoRelevante).toContain("Incendio o derrame");
    const texto = JSON.stringify(evento);
    for (const personal of ["Juan Pérez", "L-1234", "Ana Gómez", "L-5678"]) expect(texto).not.toContain(personal);
    expect(await entorno.auditados(`sucesos.suceso/${suceso.id}`)).toEqual([
      { accion: "crear", actor: "usuario:u-emp-evento" },
    ]);
    // El conductor y el jefe de tren van a la tabla reservada, nunca al suceso ni a la respuesta.
    expect(JSON.stringify(suceso)).not.toContain("Juan Pérez");
    const { rows } = await sql<{ rol: string }>`
      select rol from sucesos.personas_del_suceso where suceso_id = ${suceso.id} order by rol`.execute(entorno.db);
    expect(rows.map((r) => r.rol)).toEqual(["conductor", "jefe_tren"]);
  });

  it("abre los relojes que corresponden al suceso", async () => {
    const usuario = concesionarioDe("emp-relojes");
    const suceso = await alta(usuario, avisoCompleto());
    const leido = await pedir(usuario, "GET", `${SUCESOS}/${suceso.id}`);
    expect(leido.statusCode).toBe(200);
    const relojes = leido.json().relojes as { tipo: string; inicio: string; vence: string }[];
    // Ordenados por vencimiento y, a igual vencimiento, por clave.
    expect(relojes.map((r) => r.tipo)).toEqual(["hecho_relevante", "restablecimiento", "restitucion", "expediente"]);
    // Técnico 8.3.1: 24 h desde la hora de conocimiento.
    expect(relojes.find((r) => r.tipo === "restitucion")).toMatchObject({
      inicio: new Date("2027-04-10T08:20:00-03:00").toISOString(),
      vence: new Date("2027-04-11T08:20:00-03:00").toISOString(),
    });
    // Un incidente sin interrupción solo abre el del expediente.
    const incidente = await alta(usuario, avisoMinimo());
    const leidoIncidente = await pedir(usuario, "GET", `${SUCESOS}/${incidente.id}`);
    expect(leidoIncidente.json().relojes.map((r: { tipo: string }) => r.tipo)).toEqual(["expediente"]);
  });

  it("la empresa sale del usuario autenticado, nunca del cuerpo", async () => {
    const usuario = concesionarioDe("emp-cuerpo");
    // El esquema no declara la empresa: lo que venga en el cuerpo se descarta antes de llegar al caso de uso.
    const suceso = await alta(usuario, avisoCompleto({ empresaId: "otra" }));
    expect(suceso.empresaId).toBe("emp-cuerpo");
    const { rows } = await sql`select count(*)::int as n from sucesos.sucesos where empresa_id = 'otra'`.execute(
      entorno.db,
    );
    expect(rows).toEqual([{ n: 0 }]);
  });
});

describe("edición del suceso", () => {
  it("cambiar el km vuelve a consultar la red, publica sucesos.suceso-actualizado con los cambios y audita", async () => {
    const usuario = concesionarioDe("emp-edicion");
    const suceso = await alta(usuario, avisoCompleto());
    const antes = entorno.red.consultas.length;
    const editado = await pedir(usuario, "PATCH", `${SUCESOS}/${suceso.id}`, { version: 1, km: 650 });
    expect(editado.statusCode, editado.body).toBe(200);
    expect(editado.json()).toMatchObject({ km: 650, fueraDeLaConcesion: true, version: 2, empresaId: "emp-edicion" });
    expect(entorno.red.consultas.slice(antes)).toEqual([
      { metodo: "tramo", ramal: "c3", km: 650, fecha: "2027-04-10", enTransaccion: true },
    ]);
    const [evento] = await entorno.eventos("sucesos.suceso-actualizado", "sucesoId", suceso.id);
    expect(evento).toMatchObject({
      km: 650,
      fueraDeLaConcesion: true,
      cambios: ["km", "fueraDeLaConcesion", "tramoId"],
    });
    expect(await entorno.auditados(`sucesos.suceso/${suceso.id}`)).toEqual([
      { accion: "crear", actor: "usuario:u-emp-edicion" },
      { accion: "modificar", actor: "usuario:u-emp-edicion" },
    ]);
  });

  it("con una versión vieja responde 409 y no cambia nada", async () => {
    const usuario = concesionarioDe("emp-version");
    const suceso = await alta(usuario, avisoCompleto());
    await pedir(usuario, "PATCH", `${SUCESOS}/${suceso.id}`, { version: 1, clima: "Niebla" });
    const vieja = await pedir(usuario, "PATCH", `${SUCESOS}/${suceso.id}`, { version: 1, clima: "Lluvia" });
    expect(vieja.statusCode).toBe(409);
    const leido = await pedir(usuario, "GET", `${SUCESOS}/${suceso.id}`);
    expect(leido.json()).toMatchObject({ clima: "Niebla", version: 2 });
  });

  it("la edición reclasifica, recalcula los motivos y no admite cambiar la empresa", async () => {
    const usuario = concesionarioDe("emp-reclasif");
    const suceso = await alta(usuario, avisoCompleto());
    const conEmpresa = await pedir(usuario, "PATCH", `${SUCESOS}/${suceso.id}`, { version: 1, empresaId: "otra" });
    expect(conEmpresa.statusCode).toBe(200);
    expect(conEmpresa.json()).toMatchObject({ empresaId: "emp-reclasif", version: 1 });
    const editado = await pedir(usuario, "PATCH", `${SUCESOS}/${suceso.id}`, {
      version: 1,
      categoria: "incendio_derrame",
      subtipo: "infraestructura",
      marcas: { incendio: true, derrame: false, danoAmbiental: false },
    });
    expect(editado.statusCode, editado.body).toBe(200);
    expect(editado.json()).toMatchObject({ categoria: "incendio_derrame", empresaId: "emp-reclasif" });
    expect(editado.json().motivosDeHechoRelevante).toContain("Incendio o derrame");
    const [evento] = await entorno.eventos("sucesos.suceso-actualizado", "sucesoId", suceso.id);
    expect(evento?.cambios).toEqual(["categoria", "subtipo", "marcas", "motivosDeHechoRelevante"]);
  });
});

describe("autorización por recurso", () => {
  it("otra empresa y otro ramal reciben 404 al consultar o editar, y no ven el suceso en el listado", async () => {
    const duenio = concesionarioDe("emp-alcance");
    const enC3 = await alta(duenio, avisoCompleto());
    const ajena = concesionarioDe("emp-ajena");
    const deOtroRamal = subcontratistaDe("emp-alcance", ["c14"]);

    for (const usuario of [ajena, deOtroRamal]) {
      expect((await pedir(usuario, "GET", `${SUCESOS}/${enC3.id}`)).statusCode).toBe(404);
      const edicion = await pedir(usuario, "PATCH", `${SUCESOS}/${enC3.id}`, { version: 1, clima: "Granizo" });
      expect(edicion.statusCode).toBe(404);
      const informe = await pedir(usuario, "POST", `${SUCESOS}/${enC3.id}/informar`, { version: 1 });
      expect(informe.statusCode).toBe(404);
      const listado = await pedir(usuario, "GET", SUCESOS);
      expect(listado.statusCode).toBe(200);
      expect(listado.json().sucesos.map((s: { id: string }) => s.id)).not.toContain(enC3.id);
    }

    const enC14 = await alta(deOtroRamal, avisoCompleto({ ramal: "c14", km: 12 }));
    const listadoDelSub = await pedir(deOtroRamal, "GET", SUCESOS);
    expect(listadoDelSub.json().sucesos.map((s: { id: string }) => s.id)).toEqual([enC14.id]);
    const listadoDelDuenio = await pedir(duenio, "GET", `${SUCESOS}?ramal=c3`);
    expect(listadoDelDuenio.json().sucesos.map((s: { id: string }) => s.id)).toEqual([enC3.id]);
    expect((await pedir(duenio, "GET", `${SUCESOS}/${enC3.id}`)).json().clima).toBe("Despejado");
  });

  it("el alta en un ramal o una línea fuera del alcance de quien lo carga se rechaza", async () => {
    const sub = subcontratistaDe("emp-sub-alta", ["c14"]);
    const otroRamal = await pedir(sub, "POST", SUCESOS, avisoCompleto());
    expect(otroRamal.statusCode).toBe(404);
    const otraLinea = await pedir(sub, "POST", SUCESOS, avisoCompleto({ linea: "urquiza", ramal: "c14" }));
    expect(otraLinea.statusCode).toBe(404);
    const { rows } =
      await sql`select count(*)::int as n from sucesos.sucesos where empresa_id = 'emp-sub-alta'`.execute(entorno.db);
    expect(rows).toEqual([{ n: 0 }]);
  });

  it("mover un suceso a un ramal fuera del alcance se rechaza, y la empresa no cambia", async () => {
    const sub = subcontratistaDe("emp-mover", ["c14"]);
    const suceso = await alta(sub, avisoCompleto({ ramal: "c14", km: 20 }));
    const mover = await pedir(sub, "PATCH", `${SUCESOS}/${suceso.id}`, { version: 1, ramal: "c3" });
    expect(mover.statusCode).toBe(404);
    const leido = await pedir(sub, "GET", `${SUCESOS}/${suceso.id}`);
    expect(leido.json()).toMatchObject({ ramal: "c14", version: 1, empresaId: "emp-mover" });
  });

  it("la CNRT lee todo pero no escribe", async () => {
    const duenio = concesionarioDe("emp-cnrt");
    const suceso = await alta(duenio, avisoCompleto());
    expect((await pedir(CNRT, "GET", `${SUCESOS}/${suceso.id}`)).statusCode).toBe(200);
    expect((await pedir(CNRT, "POST", SUCESOS, avisoCompleto())).statusCode).toBe(403);
    expect((await pedir(CNRT, "PATCH", `${SUCESOS}/${suceso.id}`, { version: 1, clima: "x" })).statusCode).toBe(403);
  });
});

describe("listado", () => {
  it("pagina por id y filtra por línea, ramal y estado", async () => {
    const usuario = concesionarioDe("emp-listado");
    const creados = [];
    for (let i = 0; i < 3; i++) creados.push(await alta(usuario, avisoMinimo()));
    const primera = await pedir(usuario, "GET", `${SUCESOS}?limite=2`);
    expect(primera.statusCode).toBe(200);
    expect(primera.json().sucesos).toHaveLength(2);
    const siguiente = primera.json().siguiente;
    expect(siguiente).toBeTruthy();
    const segunda = await pedir(usuario, "GET", `${SUCESOS}?limite=2&despuesDe=${siguiente}`);
    expect(segunda.json()).toMatchObject({ siguiente: null });
    const ids = [...primera.json().sucesos, ...segunda.json().sucesos].map((s: { id: string }) => s.id);
    expect(ids.sort()).toEqual(creados.map((s) => s.id).sort());
    const informados = await pedir(usuario, "GET", `${SUCESOS}?estado=informado`);
    expect(informados.json().sucesos).toEqual([]);
  });
});

describe("contrato publicado", () => {
  it("cada ruta del suceso tiene su esquema, sus errores RFC 9457 y su permiso en el OpenAPI", async () => {
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, Record<string, unknown>>>;
    };
    const rutas = [
      ["/sucesos", "get"],
      ["/sucesos", "post"],
      ["/sucesos/{id}", "get"],
      ["/sucesos/{id}", "patch"],
      ["/sucesos/{id}/informar", "post"],
    ] as const;
    for (const [ruta, metodo] of rutas) {
      const operacion = documento.paths[ruta]?.[metodo] as { responses: Record<string, unknown>; summary: string };
      expect(operacion, `${metodo} ${ruta}`).toBeDefined();
      expect(operacion.summary).toBeTruthy();
      expect(Object.keys(operacion.responses)).toEqual(expect.arrayContaining(["400", "401", "403", "404"]));
    }
  });
});
