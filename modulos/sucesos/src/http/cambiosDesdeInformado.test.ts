// El expediente dice qué cambió desde que se informó el suceso (T1-496; REQ-SUC-008 y REQ-SUC-017; contrato 7.6.4.2 y 24.3.3;
// Ley 25.326): por la API y como `crm_app` (ADR 0011), contra PostgreSQL real (ADR 0006). Los nombres son inventados.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "@crm/db";
import type { Cargo, Usuario } from "@crm/identidad";
import { conCargos } from "@crm/identidad/pruebas";
import { relojFijo } from "@crm/nucleo";
import type { TramoDeLaUbicacion } from "@crm/red-ferroviaria/contratos";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";
import { crearRedEnMemoria, tramo } from "../redEnMemoria.test-utils.ts";

const TABLA = "cambios_del_suceso_informado";
/** La única empresa cuyos usuarios pueden tener el rol de datos reservados. */
const CONCESIONARIA = "emp-cambios-concesionaria";
const C3 = tramo("c3", 0, 600);
const C14 = tramo("c14", 0, 300);

const tramos: TramoDeLaUbicacion[] = [];
let entorno: Entorno;
let numero = 0;
let A: Usuario;

beforeAll(async () => {
  entorno = await prepararEntorno({
    reloj: relojFijo("2027-07-08T12:00:00-03:00"),
    red: crearRedEnMemoria(tramos),
    empresaConcesionaria: CONCESIONARIA,
  });
  // La API atiende con la credencial de la aplicación; las inspecciones van con la dueña (`entorno.db`).
  entorno.dependencias.db = entorno.base.dbApp;
}, 120_000);

afterAll(() => entorno?.cerrar());

beforeEach(() => {
  A = concesionarioDe(`emp-cambios-${++numero}`);
  tramos.splice(0, tramos.length, C3, C14);
});

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

type Suceso = { id: string; version: number; conservarHasta: string };

const aviso = {
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: "2027-07-08T06:00:00-03:00",
  horaConocimiento: "2027-07-08T06:10:00-03:00",
  clase: "accidente",
  categoria: "descarrilamiento",
  gravedad: "accidente_leve",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
  conTerceros: false,
  interrumpe: false,
  afectaViaPrincipal: false,
  marcas: { incendio: false, derrame: false, danoAmbiental: false },
  tren: "Tren de Anselmo Viejotren",
  locomotora: "GT22 de Bruna Viejaloco",
  conductor: { nombre: "Casimiro Viejoconductor", legajo: "L-1234" },
  jefeTren: { legajo: "L-5678" },
  origen: "Desvío de Delfina Viejorigen",
  destino: "Campo de Eusebio Viejodestino",
  magnitud: {
    vagones: [{ numero: "V-101", posicion: 3, estado: "Lo vio Fidela Viejovagon" }],
    detalle: "Viejodetalle",
  },
  danosViaM: 0,
  clima: "Niebla, dijo Gervasio Viejoclima",
  accesoVehicular: true,
  otrosDatos: "Avisó Higinia Viejosdatos",
};

const alta = (cambios: object = {}, usuario = A): Promise<Suceso> =>
  ok(entorno.pedir(usuario, "POST", "/sucesos", { ...aviso, ...cambios }), 201);
const informar = ({ id, version }: Suceso, usuario = A): Promise<Suceso> =>
  ok(entorno.pedir(usuario, "POST", `/sucesos/${id}/informar`, { version }));
const editar = ({ id, version }: Suceso, cambios: object, usuario = A): Promise<Suceso> =>
  ok(entorno.pedir(usuario, "PATCH", `/sucesos/${id}`, { version, ...cambios }));
const informado = async (cambios: object = {}, usuario = A) => informar(await alta(cambios, usuario), usuario);

type Paquete = { archivos: { archivo: string; contenido: string }[]; manifiesto: { notas?: string[] } };
type Fila = Record<string, string | null>;
const expediente = (id: string, usuario = A, incluirReservados = false): Promise<Paquete> =>
  ok(
    entorno.pedir(usuario, "POST", `/sucesos/${id}/exportacion`, {
      autoridad: "Junta de Seguridad en el Transporte",
      motivo: "Nota 496",
      formato: "json",
      incluirReservados,
    }),
  );
const contenidoDe = (paquete: Paquete, tabla = TABLA) =>
  paquete.archivos.find((a) => a.archivo === `${tabla}.json`)?.contenido ?? "null";
const filasDe = (paquete: Paquete, tabla = TABLA): Fila[] => JSON.parse(contenidoDe(paquete, tabla));

/** Lo que el expediente sin reservados dice de los cambios, por versión y campo: `[anterior, nuevo]`, o «sin valores». */
async function cambiosDe(id: string) {
  const porVersion: Record<string, Record<string, unknown>> = {};
  for (const f of filasDe(await expediente(id))) {
    if (f.con_valores !== "true") expect([f.valor_anterior, f.valor_nuevo], `${f.campo}`).toEqual([null, null]);
    porVersion[`${f.version}`] = {
      ...porVersion[`${f.version}`],
      [`${f.campo}`]: f.con_valores === "true" ? [f.valor_anterior, f.valor_nuevo] : "sin valores",
    };
  }
  return porVersion;
}

it("REQ-SUC-017: la API de estos tests atiende como crm_app", async () => {
  const { rows } = await sql`select current_user as usuario`.execute(entorno.dependencias.db);
  expect(rows).toEqual([{ usuario: "crm_app" }]);
});

describe("la edición de un suceso informado", () => {
  it("REQ-SUC-017: el expediente sin reservados lista cada dato que cambió, con el valor anterior, el nuevo y la fecha, y sin quién ni por qué", async () => {
    const suceso = await informado();
    expect(await cambiosDe(suceso.id)).toEqual({});
    await editar(suceso, { ramal: "c14", km: 12.25, horaSuceso: "2027-07-08T05:30:00-03:00" });
    const paquete = await expediente(suceso.id);
    const filas = filasDe(paquete);
    const { rows } = await sql<{ en: Date }>`
      select actualizado_en as en from sucesos.sucesos where id = ${suceso.id}`.execute(entorno.db);
    for (const fila of filas) {
      // Todas las columnas: ni quién ni el motivo.
      expect(Object.keys(fila)).toEqual([
        "id",
        "suceso_id",
        "version",
        "campo",
        "con_valores",
        "valor_anterior",
        "valor_nuevo",
        "cambiado_en",
        "conservar_hasta",
      ]);
      expect(fila).toMatchObject({ suceso_id: suceso.id, version: "3", conservar_hasta: suceso.conservarHasta });
      expect(new Date(fila.cambiado_en ?? "")).toEqual(rows[0]?.en);
    }
    expect(contenidoDe(paquete)).not.toContain(A.id);
    const cambios = Object.fromEntries(filas.map((f) => [f.campo, [f.valor_anterior, f.valor_nuevo]]));
    const { hora_suceso: hora, ...resto } = cambios;
    expect(resto).toEqual({
      ramal: ["c3", "c14"],
      km: ["210.5", "12.25"],
      tramo_id: [C3.tramoId, C14.tramoId],
    });
    expect(hora?.map((h: string | null) => new Date(h ?? "").toISOString())).toEqual([
      "2027-07-08T09:00:00.000Z",
      "2027-07-08T08:30:00.000Z",
    ]);
  });

  it("REQ-SUC-017: los demás datos públicos también salen con sus valores: la línea, la clasificación, los heridos, las marcas y lo que se deduce de ellos", async () => {
    const suceso = await informado();
    await editar(suceso, {
      linea: "urquiza",
      ramal: "u1",
      horaConocimiento: "2027-07-08T06:20:00-03:00",
      categoria: "otros",
      subtipo: "vandalismo_hurto",
      gravedad: "accidente_grave",
      victimas: { fatales: 1, heridosGraves: 2, heridosLeves: 3 },
      conTerceros: true,
      interrumpe: true,
      afectaViaPrincipal: true,
      marcas: { incendio: true, derrame: true, danoAmbiental: true },
      danosViaM: 15.5,
      accesoVehicular: false,
    });
    const { 3: cambios } = await cambiosDe(suceso.id);
    expect(cambios).toEqual({
      linea: ["belgrano", "urquiza"],
      ramal: ["c3", "u1"],
      fuera_de_la_concesion: ["false", "true"],
      tramo_id: [C3.tramoId, null],
      hora_conocimiento: [expect.any(String), expect.any(String)],
      categoria: ["descarrilamiento", "otros"],
      subtipo: [null, "vandalismo_hurto"],
      gravedad: ["accidente_leve", "accidente_grave"],
      victimas_fatales: ["0", "1"],
      heridos_graves: ["0", "2"],
      heridos_leves: ["0", "3"],
      con_terceros: ["false", "true"],
      interrumpe: ["false", "true"],
      afecta_via_principal: ["false", "true"],
      incendio: ["false", "true"],
      derrame: ["false", "true"],
      dano_ambiental: ["false", "true"],
      danos_via_m: ["0", "15.5"],
      acceso_vehicular: ["true", "false"],
      motivos_de_hecho_relevante: [expect.stringMatching(/^\[/), expect.stringMatching(/^\[".+"\]$/)],
    });
    const { version } = await ok(entorno.pedir(A, "GET", `/sucesos/${suceso.id}`));
    // Un accidente que pasa a ser una no conformidad: cambia también a qué registro va.
    await editar(
      { ...suceso, version },
      {
        clase: "incidente",
        categoria: null,
        subtipo: null,
        gravedad: "incidente",
        victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
        noConformidad: "no_conformidad",
      },
    );
    expect((await cambiosDe(suceso.id))["4"]).toMatchObject({
      clase: ["accidente", "incidente"],
      registro: ["accidentes", "sgso"],
      no_conformidad: [null, "no_conformidad"],
    });
  });

  it("REQ-SUC-017: un texto reservado o escrito a mano figura como cambiado sin ninguno de los dos valores, y ninguno aparece en la tabla, tampoco con los reservados ni en la exportación general", async () => {
    A = concesionarioDe(CONCESIONARIA);
    const reservados: Usuario = { ...A, id: `${A.id}-res`, roles: ["concesionario", "datos_reservados"] };
    const suceso = await informado();
    await editar(suceso, {
      tren: "Tren de Nuevotren",
      locomotora: "Nuevaloco",
      conductor: { nombre: "Nuevoconductor" },
      jefeTren: { nombre: "Nuevojefe" },
      origen: "Nuevorigen",
      destino: "Nuevodestino",
      magnitud: { vagones: [{ numero: "V-101", posicion: 3, estado: "Nuevovagon" }], detalle: "Nuevodetalle" },
      clima: null,
      otrosDatos: "Nuevosdatos",
      noAplica: [{ dato: "clima", fundamento: "Nuevofundamento" }],
    });
    expect(await cambiosDe(suceso.id)).toEqual({
      3: {
        tren: "sin valores",
        locomotora: "sin valores",
        conductor: "sin valores",
        jefe_tren: "sin valores",
        origen: "sin valores",
        destino: "sin valores",
        magnitud: "sin valores",
        clima: "sin valores",
        otros_datos: "sin valores",
        "no_aplica[].dato": ["[]", '["clima"]'],
        "no_aplica[].fundamento": "sin valores",
      },
    });
    const general = (usuario: Usuario): Promise<Paquete> =>
      ok(entorno.pedir(usuario, "GET", "/sucesos/exportacion?formato=json"));
    for (const paquete of [
      await expediente(suceso.id),
      await expediente(suceso.id, reservados, true),
      await general(A),
      await general(reservados),
    ]) {
      expect(filasDe(paquete).filter((f) => f.suceso_id === suceso.id)).toHaveLength(11);
      expect(contenidoDe(paquete)).not.toMatch(/viej|nuev[oa][a-z]|V-101|L-1234|L-5678/i);
    }
    // Sin los reservados, lo que decía antes un texto tampoco está en ningún otro archivo.
    expect(JSON.stringify(await expediente(suceso.id))).not.toMatch(/Viej/);
    const { rows } = await sql<{ fila: string }>`
      select to_jsonb(c)::text as fila from sucesos.cambios_del_suceso_informado c`.execute(entorno.db);
    expect(JSON.stringify(rows)).not.toMatch(/viej|nuev[oa][a-z]/i);
  });

  it("REQ-SUC-017: lo editado antes de informar y el informe mismo no son cambios; un PATCH que no cambia nada no deja fila; cambiar y volver atrás deja las dos", async () => {
    const registrado = await alta();
    const editado = await editar(registrado, { km: 100, clima: "Sol" });
    const suceso = await informar(editado);
    expect(await cambiosDe(suceso.id)).toEqual({});
    const igual = await editar(suceso, { km: 100, clima: " Sol ", horaSuceso: aviso.horaSuceso });
    expect(igual.version).toBe(suceso.version);
    expect(await cambiosDe(suceso.id)).toEqual({});
    const otro = await editar(suceso, { km: 101 });
    await editar(otro, { km: 100 });
    expect(await cambiosDe(suceso.id)).toEqual({ 4: { km: ["100", "101"] }, 5: { km: ["101", "100"] } });
  });

  // Ley 25.326, arts. 9 y 10 (T1-485): si un legajo igual al guardado no dejara fila, el expediente sin reservados lo confirmaría.
  it("REQ-SUC-017: volver a cargar el conductor deja la misma fila sea o no el dato guardado: el expediente no lo confirma", async () => {
    const cambios = [];
    for (const legajo of ["L-1234", "L-9999"]) {
      const suceso = await informado();
      await editar(suceso, { conductor: { legajo } });
      cambios.push(await cambiosDe(suceso.id));
    }
    expect(cambios).toEqual([{ 3: { conductor: "sin valores" } }, { 3: { conductor: "sin valores" } }]);
  });

  it("REQ-SUC-017: el cambio y su fila van en una sola transacción: si falla la fila, la auditoría o el evento, no queda ninguno", async () => {
    const suceso = await informado();
    const foto = async () =>
      (
        await sql`select to_jsonb(s) as suceso,
          (select count(*)::int from sucesos.cambios_del_suceso_informado) as cambios,
          (select count(*)::int from auditoria.registro) as auditados,
          (select count(*)::int from eventos.outbox) as eventos
        from sucesos.sucesos s where id = ${suceso.id}`.execute(entorno.db)
      ).rows;
    const antes = await foto();
    await sql`create function sucesos.falla_t496() returns trigger language plpgsql as
      $$ begin raise exception 'falla a propósito'; end $$`.execute(entorno.db);
    try {
      for (const tabla of [`sucesos.${TABLA}`, "auditoria.registro", "eventos.outbox"]) {
        await sql`create trigger falla_t496 before insert on ${sql.table(tabla)}
          for each row execute function sucesos.falla_t496()`.execute(entorno.db);
        const r = await entorno.pedir(A, "PATCH", `/sucesos/${suceso.id}`, { version: suceso.version, km: 5 });
        await sql`drop trigger falla_t496 on ${sql.table(tabla)}`.execute(entorno.db);
        expect(r.statusCode, tabla).toBe(500);
        expect(await foto(), tabla).toEqual(antes);
      }
    } finally {
      await sql`drop function sucesos.falla_t496() cascade`.execute(entorno.db);
    }
  });
});

describe("las demás escrituras del suceso informado", () => {
  it("REQ-SUC-017: la corrección de ubicaciones de T1-442 deja su fila también en esta lista, y la de uno sin informar no", async () => {
    tramos.length = 0;
    const sucesos = [await informado(), await alta()];
    tramos.push(C3);
    const visto = ({ id, version }: Suceso) => ({ id, version, tramoId: C3.tramoId });
    await ok(
      entorno.pedir(A, "POST", "/sucesos/revision-de-ubicaciones", {
        motivo: "La red se cargó después; lo avisó Hermenegilda Motivos",
        sucesos: sucesos.map(visto),
      }),
    );
    const [deInformado, deRegistrado] = sucesos as [Suceso, Suceso];
    expect(await cambiosDe(deInformado.id)).toEqual({
      3: { fuera_de_la_concesion: ["true", "false"], tramo_id: [null, C3.tramoId] },
    });
    expect(await cambiosDe(deRegistrado.id)).toEqual({});
    for (const { id } of sucesos) {
      expect(filasDe(await expediente(id), "correcciones_de_ubicacion")).toHaveLength(1);
    }
  });

  it("REQ-SUC-017: el descarte del hecho relevante, el inicio de los trabajos, la normalización y el cierre también figuran; el fundamento, sin valores", async () => {
    const suceso = await informado({
      clase: "accidente",
      gravedad: "accidente_grave",
      victimas: { fatales: 1, heridosGraves: 0, heridosLeves: 0 },
      interrumpe: true,
      categoria: "otros",
    });
    const url = `/sucesos/${suceso.id}`;
    const crear = (ruta: string, cuerpo: object, quien = A) => ok(entorno.pedir(quien, "POST", ruta, cuerpo), 201);
    await ok(
      entorno.pedir(A, "POST", `${url}/hecho-relevante/descarte`, {
        fundamento: "Lo pidió Ildefonso Fundamentos",
        version: 2,
      }),
    );
    await ok(
      entorno.pedir(A, "POST", `${url}/inicio-de-trabajos`, {
        inicioTrabajos: "2027-07-08T07:00:00-03:00",
        version: 3,
      }),
    );
    await crear(`${url}/normalizacion`, { normalizadoEn: "2027-07-08T08:00:00-03:00", version: 4 });
    const abierto = await crear(`${url}/expediente`, { conOperador: false, conDanos: false, pasoANivel: null });
    for (const { tipo, firmas } of abierto.requisitos as { tipo: string; firmas: Cargo[] }[]) {
      const documento = await crear(`${url}/expediente/documentos`, { tipo, contenido: { hecho: "Hecho" } });
      for (const cargo of firmas) {
        const quien = { ...conCargos(A, { cargo }), id: `${A.id}-${cargo}` };
        await crear(`/sucesos/documentos/${documento.id}/firmas`, { firmante: cargo, version: 1 }, quien);
      }
    }
    const { version } = await ok(entorno.pedir(A, "GET", `${url}/expediente`));
    await ok(entorno.pedir(A, "POST", `${url}/expediente/presentar`, { version }));
    const informe = await crear(`${url}/investigacion`, {
      causas: ["Descuido de Jacinta Causas"],
      fundamentoSinMedidas: "Hecho de un tercero",
    });
    await ok(entorno.pedir(A, "POST", `/sucesos/investigaciones/${informe.id}/firma`, { version: 1 }));
    await ok(entorno.pedir(A, "POST", `${url}/cierre`, { version: 5 }));
    const cambios = await cambiosDe(suceso.id);
    expect(cambios).toEqual({
      3: { descarte_de_hecho_relevante: "sin valores" },
      4: { inicio_trabajos: [null, expect.any(String)] },
      5: { estado: ["informado", "normalizado"], normalizado_en: [null, expect.any(String)] },
      6: { estado: ["normalizado", "cerrado"], cerrado_en: [null, expect.any(String)] },
    });
    // Ni el fundamento, ni una causa de la investigación (que se puede reservar a mano, T1-494), ni quién cerró.
    expect(contenidoDe(await expediente(suceso.id))).not.toMatch(/Ildefonso|Jacinta|usuario:/);
  });

  it("REQ-SUC-017: todo caso de uso que escribe la fila del suceso registra sus cambios", async () => {
    const carpeta = path.resolve(import.meta.dirname, "../aplicacion");
    const escriben: string[] = [];
    for (const archivo of (await readdir(carpeta)).filter((a) => !a.endsWith(".test.ts"))) {
      const codigo = await readFile(path.join(carpeta, archivo), "utf8");
      if (!/updateTable\("sucesos\.sucesos"\)|update sucesos\.sucesos\b/.test(codigo)) continue;
      escriben.push(archivo);
      expect(codigo, archivo).toContain("await registrarCambiosDelInformado(");
    }
    expect(escriben.sort()).toEqual([
      "hechoRelevante.ts",
      "investigacion.ts",
      "normalizacion.ts",
      "revisionDeUbicaciones.ts",
      "sucesos.ts",
    ]);
  });
});

describe("lo que el expediente no afirma y quién lo ve", () => {
  it("REQ-SUC-017: el manifiesto dice que una lista vacía no prueba que no hubo cambios, y qué quiere decir una fila sin valores", async () => {
    const { id } = await informado();
    const paquete = await expediente(id);
    expect(filasDe(paquete)).toEqual([]);
    const { notas } = JSON.parse(paquete.archivos.find((a) => a.archivo === "manifiesto.json")?.contenido ?? "{}");
    expect(notas).toEqual([expect.stringContaining("no prueba que no haya habido cambios")]);
    expect(notas[0]).toContain(TABLA);
    expect(notas[0]).toContain("con_valores");
    // También en la respuesta, y el contrato la declara.
    expect(paquete.manifiesto.notas).toEqual(notas);
  });

  it("REQ-SUC-016: la exportación general los lleva con el alcance del suceso: otra empresa no los recibe", async () => {
    const suceso = await informado();
    await editar(suceso, { km: 5 });
    const ajeno = concesionarioDe(`${A.empresa}-ajena`);
    const delAjeno = await informado({}, ajeno);
    await editar(delAjeno, { km: 6 }, ajeno);
    const general = async (usuario: Usuario) =>
      filasDe(await ok(entorno.pedir(usuario, "GET", "/sucesos/exportacion?formato=json"))).map((f) => f.suceso_id);
    expect(await general(A)).toEqual([suceso.id]);
    expect(await general(ajeno)).toEqual([delAjeno.id]);
  });
});

it("REQ-SUC-009: el rechazo de un suceso cerrado no cita el técnico 8.3: que no cambie más es una decisión nuestra", async () => {
  const { id } = await alta();
  await sql`update sucesos.sucesos set estado = 'cerrado', cerrado_en = now(), cerrado_por = 'usuario:so' where id = ${id}`.execute(
    entorno.db,
  );
  const r = await entorno.pedir(A, "POST", `/sucesos/${id}/investigacion`, {});
  expect(r.statusCode, r.body).toBe(409);
  expect(r.json().detail).toBe("Un suceso cerrado no cambia más");
});
