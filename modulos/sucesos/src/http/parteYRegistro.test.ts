// Contenido del parte diario y del registro semestral, alerta de día sin parte y reloj de remisión (T1-36; REQ-SUC-018
// y REQ-SUC-014) contra PostgreSQL real (ADR 0006) con `fastify.inject`, y las tareas del worker tal como las llama el
// worker, con la hora fija. El alcance (empresa, línea y ramal) se filtra en la consulta: un usuario de otra empresa o
// un subcontratista de otro ramal no ve sucesos ajenos en el contenido. Cada escenario usa su propia empresa. El envío
// con constancia (T1-72) se prueba en documentosALaCnrt.test.ts: acá se registra con SQL.
import { randomBytes } from "node:crypto";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { nuevoId, relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DatosAlertaDeRemision } from "../contratos.ts";
import { documentoDePrueba } from "../db/documentosALaCnrt.test-utils.ts";
import {
  CNRT,
  CONCESION,
  concesionarioDe,
  type Entorno,
  prepararEntorno,
  subcontratistaDe,
} from "../entorno.test-utils.ts";
import {
  crearTareaDePartesSinEnviar,
  crearTareaDeRemisionDelRegistro,
  PARTES_SIN_ENVIAR,
  REMISION_DEL_REGISTRO,
} from "../worker.ts";

let entorno: Entorno;

// Viernes 10 de septiembre de 2027, mediodía: el primer semestre de la concesión (TdP 1/3/2027) cerró el 31/8.
const HOY = "2027-09-10T12:00:00-03:00";
const reloj = relojFijo(HOY);

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj, conAlmacen: true });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const iso = (fecha: string) => new Date(fecha).toISOString();

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

/** Un incidente en Belgrano C3 que no interrumpe, con los once datos del aviso completos. */
const incidente = (dia: string, cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: `${dia}T10:00:00-03:00`,
  horaConocimiento: `${dia}T10:10:00-03:00`,
  clase: "incidente",
  gravedad: "incidente",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
  conTerceros: false,
  interrumpe: false,
  afectaViaPrincipal: true,
  marcas: { incendio: false, derrame: false, danoAmbiental: false },
  tren: "Tren 2045",
  locomotora: "GT22 9015",
  conductor: { legajo: "L-1234" },
  jefeTren: { legajo: "L-5678" },
  origen: "Tucumán",
  destino: "Rosario",
  magnitud: { vagones: [], detalle: "Señal transpuesta" },
  danosViaM: 0,
  clima: "Despejado",
  accesoVehicular: true,
  otrosDatos: "Sin pérdida de carga",
  ...cambios,
});

/** Un descarrilamiento que interrumpe la circulación. */
const descarrilamiento = (dia: string, cambios: Record<string, unknown> = {}) =>
  incidente(dia, {
    clase: "accidente",
    categoria: "descarrilamiento",
    subtipo: "falla_tecnica",
    gravedad: "accidente_leve",
    interrumpe: true,
    victimas: { fatales: 0, heridosGraves: 1, heridosLeves: 0 },
    magnitud: { vagones: [{ numero: "V-1", posicion: 3, estado: "descarrilado" }], detalle: "" },
    danosViaM: 0,
    ...cambios,
  });

async function alta(usuario: Usuario, cuerpo: Record<string, unknown>) {
  return (await ok(pedir(usuario, "POST", "/sucesos", cuerpo), 201)) as { id: string; numero: string };
}

/** Alta e informe del suceso: devuelve el id, el número y la versión informada. */
async function informado(usuario: Usuario, cuerpo: Record<string, unknown>) {
  const { id, numero } = await alta(usuario, cuerpo);
  const r = await ok(pedir(usuario, "POST", `/sucesos/${id}/informar`, { version: 1 }));
  return { id, numero, version: r.version as number };
}

/** Lo cierra como lo dejaría el cierre de T1-30 (normalizado, investigado y presentado), sin recorrer todo el expediente. */
async function cerrar(id: string, cerradoEn: string) {
  await sql`update sucesos.sucesos set estado = 'cerrado', cerrado_en = ${new Date(cerradoEn)}, cerrado_por = 'usuario:prueba'
    where id = ${id}`.execute(entorno.db);
}

/** Un envío ya registrado, de un documento emitido con SQL (el envío con constancia se prueba en documentosALaCnrt.test.ts). */
async function enviar(empresa: string, tipo: "parte_diario" | "registro_semestral", periodo: string, en: string) {
  const documento = await documentoDePrueba(entorno.db, { empresa, linea: "belgrano", tipo, periodo, emitidoEn: en });
  await entorno.db
    .insertInto("sucesos.envios_a_la_cnrt")
    .values({
      id: nuevoId("env"),
      empresa_id: empresa,
      linea: "belgrano",
      tipo,
      periodo,
      ...documento,
      enviado_en: new Date(en),
      registrado_por: "usuario:prueba",
      conservar_hasta: "2087-02-28",
    })
    .execute();
}

const ids = (lista: { sucesoId: string }[]) => lista.map((s) => s.sucesoId);

describe("contenido del parte diario", () => {
  const empresa = "emp-parte";
  const usuario = concesionarioDe(empresa);
  const dia = "2027-09-08";
  const escenario: Record<string, string> = {};

  beforeAll(async () => {
    escenario.delDia = (await alta(usuario, incidente(dia))).id;
    const cortado = await informado(usuario, descarrilamiento("2027-09-06"));
    escenario.cortado = cortado.id;
    await ok(
      pedir(usuario, "POST", `/sucesos/${cortado.id}/inicio-de-trabajos`, {
        inicioTrabajos: "2027-09-08T08:00:00-03:00",
        version: cortado.version,
      }),
    );
    escenario.cerradoAntes = (await alta(usuario, incidente("2027-09-01"))).id;
    await cerrar(escenario.cerradoAntes, "2027-09-05T10:00:00-03:00");
    escenario.posterior = (await alta(usuario, incidente("2027-09-09"))).id;
    escenario.otroRamal = (await alta(usuario, incidente(dia, { ramal: "c14", km: 40 }))).id;
    escenario.ajeno = (await alta(concesionarioDe("emp-parte-otra"), incidente(dia))).id;
    escenario.sgso = (
      await alta(usuario, incidente(dia, { noConformidad: "deficiencia_seguridad", subtipo: "infraestructura" }))
    ).id;
  });

  it("REQ-SUC-018: el parte del día D incluye los sucesos de D, los anteriores abiertos, sus ampliaciones y los cortes de vía vigentes", async () => {
    const parte = await ok(pedir(usuario, "GET", `/sucesos/parte-diario?dia=${dia}&linea=belgrano`));
    expect(parte).toMatchObject({
      dia,
      corte: iso(`${dia}T23:59:59.999-03:00`),
      completo: true,
      filtro: { linea: "belgrano" },
    });
    // Ni el posterior, ni el cerrado antes del día, ni la no conformidad (va al SGSO), ni el de otra empresa.
    expect(ids(parte.novedadesDelDia).sort()).toEqual([escenario.delDia, escenario.otroRamal].sort());
    expect(ids(parte.novedadesAnteriores)).toEqual([escenario.cortado]);
    expect(parte.novedadesAnteriores[0]).toMatchObject({
      clase: "accidente",
      categoria: "descarrilamiento",
      interrumpe: true,
      victimas: { fatales: 0, heridosGraves: 1, heridosLeves: 0 },
      normalizadoEn: null,
      cerradoEn: null,
    });
    expect(parte.ampliaciones).toEqual([
      {
        sucesoId: escenario.cortado,
        numero: expect.any(String),
        tipo: "inicio_de_trabajos",
        en: iso("2027-09-08T08:00:00-03:00"),
      },
    ]);
    expect(parte.cortesDeVia).toEqual([
      expect.objectContaining({
        sucesoId: escenario.cortado,
        desde: iso("2027-09-06T10:00:00-03:00"),
        minutos: 2 * 24 * 60 + 14 * 60 - 1,
      }),
    ]);
  });

  it("REQ-SUC-018: el parte se arma solo con los sucesos del alcance de quien lo pide", async () => {
    const otra = await ok(pedir(concesionarioDe("emp-parte-otra"), "GET", `/sucesos/parte-diario?dia=${dia}`));
    expect(ids(otra.novedadesDelDia)).toEqual([escenario.ajeno]);
    expect([...otra.novedadesAnteriores, ...otra.cortesDeVia, ...otra.ampliaciones]).toEqual([]);

    // Un subcontratista de C14 ve solo lo de su ramal.
    const sub = await ok(pedir(subcontratistaDe(empresa, ["c14"]), "GET", `/sucesos/parte-diario?dia=${dia}`));
    expect(ids(sub.novedadesDelDia)).toEqual([escenario.otroRamal]);
    expect(sub.cortesDeVia).toEqual([]);

    // La CNRT ve los de todas las empresas.
    const cnrt = await ok(pedir(CNRT, "GET", `/sucesos/parte-diario?dia=${dia}`));
    expect(ids(cnrt.novedadesDelDia)).toEqual(
      expect.arrayContaining([escenario.delDia, escenario.otroRamal, escenario.ajeno]),
    );
  });

  it("REQ-SUC-018: el parte de hoy llega hasta ahora; un día futuro o inválido se rechaza", async () => {
    const hoy = await ok(pedir(usuario, "GET", "/sucesos/parte-diario?dia=2027-09-10"));
    expect(hoy).toMatchObject({ corte: iso(HOY), completo: false, novedadesDelDia: [] });
    // El corte sigue vigente y, ya abierto, el de antes del día sigue en el parte.
    expect(ids(hoy.cortesDeVia)).toEqual([escenario.cortado]);
    expect(ids(hoy.novedadesAnteriores)).toEqual(
      expect.arrayContaining([escenario.cortado, escenario.delDia, escenario.posterior]),
    );

    const futuro = await pedir(usuario, "GET", "/sucesos/parte-diario?dia=2027-09-11");
    expect(futuro.statusCode).toBe(422);
    expect(futuro.json().codigo).toBe("dia-futuro");
    expect((await pedir(usuario, "GET", "/sucesos/parte-diario?dia=2027-13-01")).statusCode).toBe(422);
    expect((await pedir(usuario, "GET", "/sucesos/parte-diario")).statusCode).toBe(400);
  });
});

describe("parte diario por páginas", () => {
  // Una página de dos sucesos, para probar con pocos lo que en producción pasa con más de mil (T1-142).
  const POR_PAGINA = 2;
  const empresa = "emp-parte-paginas";
  const usuario = concesionarioDe(empresa);
  const dia = "2027-09-08";

  type Parte = {
    corte: string;
    completo: boolean;
    novedadesDelDia: { sucesoId: string }[];
    novedadesAnteriores: { sucesoId: string }[];
    ampliaciones: { sucesoId: string; tipo: string; en: string }[];
    cortesDeVia: { sucesoId: string }[];
    siguiente: string | null;
  };

  const parte = (u: Usuario, consulta: string) =>
    ok(pedir(u, "GET", `/sucesos/parte-diario?${consulta}`)) as Promise<Parte>;

  /** Las páginas del parte desde `desde` (o desde el principio) hasta la última, siguiendo `siguiente`. */
  async function paginas(u: Usuario, consulta: string, desde: string | null = null) {
    const lista: Parte[] = [];
    let cursor = desde;
    do {
      const p = await parte(u, cursor ? `${consulta}&despuesDe=${encodeURIComponent(cursor)}` : consulta);
      lista.push(p);
      cursor = p.siguiente;
    } while (cursor);
    return lista;
  }

  const unir = (lista: Parte[]) => ({
    novedadesDelDia: lista.flatMap((p) => ids(p.novedadesDelDia)),
    novedadesAnteriores: lista.flatMap((p) => ids(p.novedadesAnteriores)),
    ampliaciones: lista
      .flatMap((p) => p.ampliaciones)
      .map((a) => [a.sucesoId, a.tipo])
      .sort(),
    cortesDeVia: lista.flatMap((p) => ids(p.cortesDeVia)),
  });

  const conPaginas =
    <T>(f: () => Promise<T>) =>
    async () => {
      entorno.dependencias.limitesDeLectura = { sucesosPorPaginaDelParte: POR_PAGINA };
      try {
        return await f();
      } finally {
        delete entorno.dependencias.limitesDeLectura;
      }
    };

  beforeAll(async () => {
    // Tres abiertos de días anteriores (uno corta la vía y empieza los trabajos en D) y tres del día.
    const cortado = await informado(usuario, descarrilamiento("2027-09-03"));
    await ok(
      pedir(usuario, "POST", `/sucesos/${cortado.id}/inicio-de-trabajos`, {
        inicioTrabajos: `${dia}T07:00:00-03:00`,
        version: cortado.version,
      }),
    );
    await alta(usuario, incidente("2027-09-04"));
    const cerradoEnD = (await alta(usuario, incidente("2027-09-05"))).id;
    await cerrar(cerradoEnD, `${dia}T09:00:00-03:00`);
    for (const hora of ["08:00", "09:00", "10:00"]) {
      await alta(usuario, incidente(dia, { horaSuceso: `${dia}T${hora}:00-03:00` }));
    }
  });

  it(
    "REQ-SUC-018: con más sucesos abiertos que el tope de una página, el parte se pide por páginas y llega completo",
    conPaginas(async () => {
      const lista = await paginas(usuario, `dia=${dia}`);
      expect(lista.map((p) => p.novedadesDelDia.length + p.novedadesAnteriores.length)).toEqual([2, 2, 2]);
      expect(lista.at(-1)?.siguiente).toBeNull();
      expect(new Set(lista.map((p) => p.corte))).toEqual(new Set([iso(`${dia}T23:59:59.999-03:00`)]));
      expect(lista.every((p) => p.completo)).toBe(true);

      // Unidas, las páginas son el parte entero: el mismo que sin tope.
      delete entorno.dependencias.limitesDeLectura;
      const entero = await parte(usuario, `dia=${dia}`);
      expect(entero.siguiente).toBeNull();
      expect(unir(lista)).toEqual(unir([entero]));
      expect(entero.novedadesAnteriores).toHaveLength(3);
      expect(entero.novedadesDelDia).toHaveLength(3);
      expect(entero.ampliaciones.map((a) => a.tipo).sort()).toEqual(["cierre", "inicio_de_trabajos"]);
      expect(entero.cortesDeVia).toHaveLength(1);
    }),
  );

  it(
    "REQ-SUC-018: el parte de hoy por páginas sigue con el corte de la primera, aunque después se cargue otro suceso",
    conPaginas(async () => {
      const hoy = "2027-09-10";
      const primera = await parte(usuario, `dia=${hoy}`);
      expect(primera).toMatchObject({ corte: iso(HOY), completo: false });
      expect(primera.siguiente).not.toBeNull();

      // Una hora después se carga un suceso de las 12.30: no entra en las páginas siguientes del mismo parte.
      const reloj = entorno.dependencias.reloj;
      entorno.dependencias.reloj = relojFijo("2027-09-10T13:00:00-03:00");
      try {
        const nuevo = (
          await alta(
            usuario,
            incidente(hoy, { horaSuceso: `${hoy}T12:30:00-03:00`, horaConocimiento: `${hoy}T12:40:00-03:00` }),
          )
        ).id;
        const resto = await paginas(usuario, `dia=${hoy}`, primera.siguiente);
        expect(resto.every((p) => p.corte === iso(HOY))).toBe(true);
        expect(unir([primera, ...resto]).novedadesDelDia).toEqual([]);
        // Los cinco abiertos de antes (el cerrado el 8 ya no está).
        expect(unir([primera, ...resto]).novedadesAnteriores).toHaveLength(5);
        // Pedido de nuevo, sin cursor, el parte de hoy ya lo trae.
        expect(unir(await paginas(usuario, `dia=${hoy}`)).novedadesDelDia).toEqual([nuevo]);
      } finally {
        entorno.dependencias.reloj = reloj;
      }
    }),
  );

  it(
    "REQ-SUC-018: un cursor mal formado o de otro día se rechaza",
    conPaginas(async () => {
      const primera = await parte(usuario, `dia=${dia}`);
      const otroDia = await pedir(
        usuario,
        "GET",
        `/sucesos/parte-diario?dia=2027-09-07&despuesDe=${encodeURIComponent(primera.siguiente ?? "")}`,
      );
      expect(otroDia.statusCode).toBe(400);
      expect(otroDia.json().codigo).toBe("cursor-invalido");
      const roto = await pedir(usuario, "GET", `/sucesos/parte-diario?dia=${dia}&despuesDe=no-es-un-cursor`);
      expect(roto.statusCode).toBe(400);
      expect(roto.json().codigo).toBe("cursor-invalido");
    }),
  );
});

describe("cursor del parte diario con su propia cota", () => {
  // T1-349: el cursor lleva la cota (hora con microsegundos, id y número) y la consulta no lee la fila del suceso.
  const dia = "2027-09-08";
  type Parte = { novedadesDelDia: { sucesoId: string }[]; siguiente: string | null };
  const token = (campos: string[]) => Buffer.from(campos.join("|")).toString("base64url");
  const camposDe = (cursor: string | null) =>
    Buffer.from(cursor ?? "", "base64url")
      .toString("utf8")
      .split("|");
  const pedirParte = (u: Usuario, despuesDe?: string | null) =>
    pedir(
      u,
      "GET",
      `/sucesos/parte-diario?dia=${dia}${despuesDe ? `&despuesDe=${encodeURIComponent(despuesDe)}` : ""}`,
    );
  const parte = (u: Usuario, despuesDe?: string | null) => ok(pedirParte(u, despuesDe)) as Promise<Parte>;
  const altaALas = async (u: Usuario, hora: string, cambios: Record<string, unknown> = {}) =>
    (
      await alta(
        u,
        incidente(dia, { horaSuceso: `${dia}T${hora}-03:00`, horaConocimiento: `${dia}T23:00:00-03:00`, ...cambios }),
      )
    ).id;

  async function conPaginasDe<T>(sucesosPorPaginaDelParte: number, f: () => Promise<T>) {
    entorno.dependencias.limitesDeLectura = { sucesosPorPaginaDelParte };
    try {
      return await f();
    } finally {
      delete entorno.dependencias.limitesDeLectura;
    }
  }

  it("REQ-SUC-018: un cursor con el id de un suceso fuera del alcance responde lo mismo que uno con un id inexistente", async () => {
    const empresa = "emp-cursor-alcance";
    const usuario = concesionarioDe(empresa);
    const sub = subcontratistaDe(empresa, ["c14"]);
    const enC14 = { ramal: "c14", km: 40 };
    const propios: string[] = [];
    for (const hora of ["08:00:00", "10:00:00", "12:00:00"]) propios.push(await altaALas(usuario, hora, enC14));
    const otroRamal = await altaALas(usuario, "09:00:00");
    const otraEmpresa = await altaALas(concesionarioDe("emp-cursor-alcance-otra"), "09:00:00");

    await conPaginasDe(1, async () => {
      const primera = await parte(sub);
      expect(ids(primera.novedadesDelDia)).toEqual([propios[0]]);
      const [corte = "", , , numero = ""] = camposDe(primera.siguiente);
      const conId = (id: string) => pedirParte(sub, token([corte, `${dia}T12:00:00.000000Z`, id, numero]));

      const inexistente = await conId(nuevoId("suc"));
      expect(inexistente.statusCode, inexistente.body).toBe(200);
      // La página de la cota (las 9.00): lo que sigue, dentro del alcance.
      expect(ids(inexistente.json().novedadesDelDia)).toEqual([propios[1]]);
      for (const ajeno of [otroRamal, otraEmpresa]) {
        const respuesta = await conId(ajeno);
        expect(respuesta.statusCode).toBe(inexistente.statusCode);
        expect(respuesta.body).toBe(inexistente.body);
      }
    });
  });

  it.each([
    ["más tarde", "11:00:00"],
    ["más temprano", "07:00:00"],
  ])(
    "REQ-SUC-018: editar la hora del suceso del cursor a %s entre dos páginas no repite ni omite sucesos",
    async (caso, hora) => {
      const usuario = concesionarioDe(`emp-cursor-edicion-${caso.replace(/\W/g, "")}`);
      const cargados: string[] = [];
      for (const h of ["08:00:00", "09:00:00", "10:00:00", "12:00:00"]) cargados.push(await altaALas(usuario, h));
      await conPaginasDe(2, async () => {
        const primera = await parte(usuario);
        expect(ids(primera.novedadesDelDia)).toEqual(cargados.slice(0, 2));
        await ok(
          pedir(usuario, "PATCH", `/sucesos/${cargados[1]}`, { version: 1, horaSuceso: `${dia}T${hora}-03:00` }),
        );
        const segunda = await parte(usuario, primera.siguiente);
        expect(ids([...primera.novedadesDelDia, ...segunda.novedadesDelDia])).toEqual(cargados);
        expect(segunda.siguiente).toBeNull();
      });
    },
  );

  it("REQ-SUC-018: dos sucesos del mismo milisegundo y distinto microsegundo no se repiten ni se omiten", async () => {
    const usuario = concesionarioDe("emp-cursor-microsegundos");
    const cargados: string[] = [];
    // Una cota redondeada al milisegundo repetiría el primero (hacia abajo) u omitiría el segundo (hacia arriba).
    for (const h of ["08:00:00.123400", "08:00:00.123900", "08:00:00.124000"]) {
      cargados.push(await altaALas(usuario, h));
    }
    const { rows } = await sql<{ us: string }>`select to_char(hora_suceso, 'US') as us from sucesos.sucesos
      where id = any(${cargados}) order by hora_suceso`.execute(entorno.db);
    expect(rows.map((r) => r.us)).toEqual(["123400", "123900", "124000"]);

    await conPaginasDe(1, async () => {
      const vistos: string[] = [];
      let siguiente: string | null = null;
      for (let i = 0; i < cargados.length; i++) {
        const pagina: Parte = await parte(usuario, siguiente);
        vistos.push(...ids(pagina.novedadesDelDia));
        siguiente = pagina.siguiente;
      }
      expect(vistos).toEqual(cargados);
      expect(siguiente).toBeNull();
    });
  });

  it("REQ-SUC-018: un cursor que no se decodifica, del formato anterior o con un campo inválido responde 400", async () => {
    const usuario = concesionarioDe("emp-cursor-formato");
    for (const h of ["08:00:00", "09:00:00"]) await altaALas(usuario, h);
    const bueno = await conPaginasDe(1, async () => (await parte(usuario)).siguiente ?? "");
    const [corte = "", hora = "", id = "", numero = ""] = camposDe(bueno);
    expect((await pedirParte(usuario, bueno)).statusCode).toBe(200);

    const malos = {
      "no se decodifica": "%%%",
      "con un signo de más": `${bueno}!`,
      "formato anterior (corte e id)": token([corte, id]),
      "sin número": token([corte, hora, id]),
      "número vacío": token([corte, hora, id, ""]),
      "número con un carácter nulo": token([corte, hora, id, "BEL\0"]),
      "número más largo que los del módulo": token([corte, hora, id, "x".repeat(41)]),
      "hora con milisegundos": token([corte, `${dia}T11:00:00.000Z`, id, numero]),
      "hora que no es hora": token([corte, "infinity", id, numero]),
      "día inexistente": token([corte, "2027-02-31T11:00:00.000000Z", id, numero]),
      "mes inexistente": token([corte, "2027-13-01T11:00:00.000000Z", id, numero]),
      "hora 24": token([corte, `${dia}T24:00:00.000000Z`, id, numero]),
      "año cero": token([corte, "0000-01-01T11:00:00.000000Z", id, numero]),
      "id de otro tipo": token([corte, hora, nuevoId("evi"), numero]),
      "id sin forma de id": token([corte, hora, "suc_1", numero]),
      "id con un salto de línea": token([corte, hora, `${id}\n`, numero]),
      "corte inválido": token(["ayer", hora, id, numero]),
    };
    for (const [caso, malo] of Object.entries(malos)) {
      const r = await pedirParte(usuario, malo);
      expect(r.statusCode, `${caso}: ${r.body}`).toBe(400);
      expect(r.json().codigo, caso).toBe("cursor-invalido");
    }
  });
});

describe("contenido del registro semestral", () => {
  const empresa = "emp-registro";
  const usuario = concesionarioDe(empresa);
  const corte = "2027-09-10T11:00:00-03:00";
  const escenario: Record<string, string> = {};

  beforeAll(async () => {
    // Un descarrilamiento del semestre, normalizado, con una medida de la CNRT cumplida y la investigación abierta.
    const accidente = await informado(usuario, descarrilamiento("2027-05-10"));
    escenario.accidente = accidente.id;
    const inicio = await ok(
      pedir(usuario, "POST", `/sucesos/${accidente.id}/inicio-de-trabajos`, {
        inicioTrabajos: "2027-05-10T12:00:00-03:00",
        version: accidente.version,
      }),
    );
    await ok(
      pedir(usuario, "POST", `/sucesos/${accidente.id}/normalizacion`, {
        normalizadoEn: "2027-05-10T20:00:00-03:00",
        version: inicio.version,
      }),
      201,
    );
    await ok(
      pedir(usuario, "POST", `/sucesos/${accidente.id}/investigacion`, {
        causas: ["Riel fisurado"],
        conclusiones: "Fisura no detectada en la última recorrida",
        fundamentoSinMedidas: "Las medidas las fijó la CNRT",
      }),
      201,
    );
    const medida = await ok(
      pedir(usuario, "POST", `/sucesos/${accidente.id}/medidas`, {
        origen: "cnrt",
        descripcion: "Ultrasonido del tramo",
        responsable: "Jefe de Vía y Obras",
        vence: "2027-09-30",
      }),
      201,
    );
    escenario.medida = medida.id;
    await ok(
      pedir(usuario, "POST", `/sucesos/medidas/${medida.id}/evidencias`, {
        archivo: {
          tipo: "application/pdf",
          contenido: Buffer.concat([new TextEncoder().encode("%PDF-1.7\n"), randomBytes(64)]).toString("base64"),
        },
        capturadaEn: "2027-07-01T09:00:00-03:00",
        descripcion: "Informe del ultrasonido",
      }),
      201,
    );
    await ok(
      pedir(usuario, "POST", `/sucesos/medidas/${medida.id}/cumplimiento`, {
        cumplidaEn: "2027-07-01T10:00:00-03:00",
        version: 1,
      }),
    );
    escenario.incidencia = (await alta(usuario, incidente("2027-07-01"))).id;
    escenario.otroSemestre = (await alta(usuario, incidente("2027-09-02"))).id;
    escenario.sgso = (
      await alta(
        usuario,
        incidente("2027-06-01", { noConformidad: "deficiencia_seguridad", subtipo: "infraestructura" }),
      )
    ).id;
    escenario.ajeno = (await alta(concesionarioDe("emp-registro-otra"), incidente("2027-06-01"))).id;
  });

  const registro = (u: Usuario, consulta = `semestre=1&corte=${encodeURIComponent(corte)}`) =>
    ok(pedir(u, "GET", `/sucesos/registro-semestral?${consulta}`));

  it("REQ-SUC-014: el registro del semestre (contado desde la TdP) incluye los accidentes e incidencias del período con los siete campos", async () => {
    const r = await registro(usuario);
    expect(r).toMatchObject({
      semestre: { numero: 1, desde: "2027-03-01", hasta: "2027-08-31" },
      corte: iso(corte),
      filtro: { linea: null },
      huella: expect.stringMatching(/^[0-9a-f]{64}$/),
      // Fecha de remisión por omisión: 30 días corridos del cierre del semestre, con aviso 10 días antes.
      remision: { vence: iso("2027-09-30T23:59:59.999-03:00"), avisoDesde: iso("2027-09-20T23:59:59.999-03:00") },
    });
    // Ni el del semestre siguiente, ni la no conformidad (SGSO), ni el de otra empresa.
    expect(ids(r.filas)).toEqual([escenario.accidente, escenario.incidencia]);
    expect(r.filas[0]).toEqual({
      sucesoId: escenario.accidente,
      numero: expect.any(String),
      fecha: iso("2027-05-10T10:00:00-03:00"),
      lugar: { linea: "belgrano", ramal: "c3", km: 210.5 },
      tipologia: {
        registro: "accidentes",
        clase: "accidente",
        categoria: "descarrilamiento",
        subtipo: "falla_tecnica",
        gravedad: "accidente_leve",
      },
      // El informe no está firmado al corte: todavía no hay causas presuntas.
      causasPresuntas: null,
      consecuencias: {
        victimas: { fatales: 0, heridosGraves: 1, heridosLeves: 0 },
        conTerceros: false,
        interrumpe: true,
        interrupcionMinutos: 600,
        danosViaM: 0,
        marcas: { incendio: false, derrame: false, danoAmbiental: false },
      },
      medidasAdoptadas: [
        {
          medidaId: escenario.medida,
          origen: "cnrt",
          descripcion: "Ultrasonido del tramo",
          cumplidaEn: iso("2027-07-01T10:00:00-03:00"),
          verificadaEn: null,
        },
      ],
      informeConjunto: null,
    });
    expect(r.filas[1]).toMatchObject({ tipologia: { registro: "incidencias" }, medidasAdoptadas: [] });
  });

  it("REQ-SUC-014: con la misma fecha de corte da el mismo contenido, aunque después cambie algo", async () => {
    const antes = await registro(usuario);
    const informe = await ok(pedir(usuario, "GET", `/sucesos/${escenario.accidente}/investigacion`));
    await ok(pedir(usuario, "POST", `/sucesos/investigaciones/${informe.id}/firma`, { version: informe.version }));

    const despues = await registro(usuario);
    expect(despues).toEqual(antes);

    // Con un corte posterior a la firma, la fila ya tiene las causas presuntas y la huella cambia.
    const conFirma = await registro(usuario, `semestre=1&corte=${encodeURIComponent(HOY)}`);
    expect(conFirma.filas[0].causasPresuntas).toEqual(["Riel fisurado"]);
    expect(conFirma.huella).not.toBe(antes.huella);
  });

  it("REQ-SUC-014: el registro se arma solo con los sucesos del alcance; la fila de un suceso ajeno da 404", async () => {
    const otra = await registro(concesionarioDe("emp-registro-otra"));
    expect(ids(otra.filas)).toEqual([escenario.ajeno]);
    const sub = await registro(subcontratistaDe(empresa, ["c14"]));
    expect(sub.filas).toEqual([]);

    const ruta = `/sucesos/${escenario.accidente}/registro-semestral?corte=${encodeURIComponent(corte)}`;
    const propia = await ok(pedir(usuario, "GET", ruta));
    expect(propia).toMatchObject({ semestre: 1, corte: iso(corte), fila: { sucesoId: escenario.accidente } });
    expect((await pedir(concesionarioDe("emp-registro-otra"), "GET", ruta)).statusCode).toBe(404);
    expect((await pedir(subcontratistaDe(empresa, ["c14"]), "GET", ruta)).statusCode).toBe(404);
    expect((await ok(pedir(CNRT, "GET", ruta))).fila.sucesoId).toBe(escenario.accidente);

    const sgso = await pedir(
      usuario,
      "GET",
      `/sucesos/${escenario.sgso}/registro-semestral?corte=${encodeURIComponent(corte)}`,
    );
    expect(sgso.statusCode).toBe(422);
  });

  it("REQ-SUC-014: la fila de un suceso cargado después del corte no está en el registro a esa fecha", async () => {
    // Ocurrido en el semestre, pero cargado al mediodía de hoy, después del corte de las 11.
    const tardio = (await alta(usuario, incidente("2027-07-15"))).id;
    await sql`update sucesos.sucesos set registrado_en = ${new Date(HOY)} where id = ${tardio}`.execute(entorno.db);
    const ruta = (c: string) => `/sucesos/${tardio}/registro-semestral?corte=${encodeURIComponent(c)}`;

    const antes = await pedir(usuario, "GET", ruta(corte));
    expect(antes.statusCode).toBe(422);
    expect(antes.json().codigo).toBe("fuera-del-registro-al-corte");
    // Como en el contenido del registro con ese corte.
    expect(ids((await registro(usuario)).filas)).toEqual([escenario.accidente, escenario.incidencia]);

    // Con un corte posterior a la carga, está.
    expect(await ok(pedir(usuario, "GET", ruta(HOY)))).toMatchObject({ semestre: 1, fila: { sucesoId: tardio } });
  });

  it("REQ-SUC-014: un corte futuro, sin zona o anterior al semestre, o un semestre inválido, se rechazan", async () => {
    const futuro = await pedir(usuario, "GET", `/sucesos/registro-semestral?semestre=1&corte=2027-09-11T00:00:00Z`);
    expect(futuro.statusCode).toBe(422);
    expect(futuro.json().codigo).toBe("corte-futuro");
    expect(
      (await pedir(usuario, "GET", `/sucesos/registro-semestral?semestre=1&corte=2027-09-01T00:00:00`)).statusCode,
    ).toBe(400);
    const anterior = await pedir(
      usuario,
      "GET",
      `/sucesos/registro-semestral?semestre=2&corte=${encodeURIComponent("2027-08-31T12:00:00-03:00")}`,
    );
    expect(anterior.json().codigo).toBe("corte-anterior-al-semestre");
    expect((await pedir(usuario, "GET", `/sucesos/registro-semestral?semestre=0&corte=${HOY}`)).statusCode).toBe(400);
  });

  it("REQ-SUC-014: los semestres de la concesión hasta hoy, el más reciente primero, para elegir cuál consultar", async () => {
    // TdP 1/3/2027 y hoy 10/9/2027: el primer semestre cerró el 31/8 y el segundo está en curso.
    const semestres = await ok(pedir(usuario, "GET", "/sucesos/registro-semestral/semestres"));
    expect(semestres).toEqual({
      hoy: "2027-09-10",
      semestres: [
        { numero: 2, desde: "2027-09-01", hasta: "2028-02-29", cerrado: false },
        { numero: 1, desde: "2027-03-01", hasta: "2027-08-31", cerrado: true },
      ],
    });
    // La CNRT también consulta el registro (técnico 10.2).
    expect((await pedir(CNRT, "GET", "/sucesos/registro-semestral/semestres")).statusCode).toBe(200);
  });
});

describe("tareas programadas de la remisión", () => {
  const contexto = () => ({ trabajoId: "t-1", db: entorno.db as never, senal: new AbortController().signal });

  const alertas = async (empresa: string) => {
    const { rows } = await sql<{ datos: DatosAlertaDeRemision }>`
      select datos from eventos.outbox where tipo = 'sucesos.alerta-de-remision' and datos->>'empresaId' = ${empresa}
      order by seq`.execute(entorno.db);
    return rows.map((r) => r.datos);
  };

  it("REQ-SUC-018: un día sin parte enviado genera una alerta, una sola vez; el día con parte, no", async () => {
    const empresa = "emp-sin-parte";
    // La concesionaria de la línea remite aunque no tenga sucesos.
    const concesion = { ...CONCESION, obligadasAlPlan: [{ empresa, linea: "belgrano" }] };
    await enviar(empresa, "parte_diario", "2027-09-05", "2027-09-06T09:00:00-03:00");
    await enviar(empresa, "parte_diario", "2027-09-08", "2027-09-09T09:00:00-03:00");
    const tarea = crearTareaDePartesSinEnviar({ concesion, reloj });
    expect(tarea).toMatchObject({ nombre: PARTES_SIN_ENVIAR, zonaHoraria: "America/Argentina/Buenos_Aires" });

    await tarea.manejar(contexto());
    const dias = ["2027-09-02", "2027-09-03", "2027-09-04", "2027-09-06", "2027-09-07"];
    expect(await alertas(empresa)).toEqual(
      dias.map((dia) => ({
        empresaId: empresa,
        linea: "belgrano",
        documento: "parte_diario",
        periodo: dia,
        estado: "sin_enviar",
        vence: iso(
          `${new Date(Date.parse(`${dia}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)}T23:59:59.999-03:00`,
        ),
        avisadaEn: iso(HOY),
      })),
    );
    const { rows } = await sql<{ id: string }>`
      select id from sucesos.alertas_de_remision where empresa_id = ${empresa} order by periodo`.execute(entorno.db);
    expect(rows).toHaveLength(5);
    expect(await entorno.auditados(`sucesos.alerta-de-remision/${rows[0]?.id}`)).toEqual([
      { accion: "avisar", actor: "sistema:sucesos.remisiones-a-la-cnrt" },
    ]);

    // Correrla otra vez no repite nada.
    await tarea.manejar(contexto());
    expect(await alertas(empresa)).toHaveLength(5);
    // Quien carga sucesos sin estar obligado a remitir (no es la concesionaria de la línea) no recibe alertas.
    expect(await alertas("emp-parte")).toEqual([]);
  });

  it("REQ-SUC-014: el reloj de remisión avisa antes de la fecha configurada y al vencer, salvo si se remitió", async () => {
    const remite = "emp-remite";
    const noRemite = "emp-no-remite";
    const concesion = {
      ...CONCESION,
      obligadasAlPlan: [
        { empresa: remite, linea: "belgrano" },
        { empresa: noRemite, linea: "belgrano" },
      ],
    };
    await enviar(remite, "registro_semestral", "1", "2027-09-15T10:00:00-03:00");
    const correr = (ahora: string, registroSemestral = {}) =>
      crearTareaDeRemisionDelRegistro({
        concesion: { ...concesion, registroSemestral },
        reloj: relojFijo(ahora),
      }).manejar(contexto());

    // Antes del aviso, nada.
    await correr("2027-09-19T12:00:00-03:00");
    expect(await alertas(noRemite)).toEqual([]);
    // Diez días antes de la fecha de remisión (30 días del cierre), por vencer; después, vencido. Una vez cada uno.
    await correr("2027-09-25T12:00:00-03:00");
    await correr("2027-09-26T12:00:00-03:00");
    await correr("2027-10-01T12:00:00-03:00");
    const vence = iso("2027-09-30T23:59:59.999-03:00");
    expect(await alertas(noRemite)).toEqual([
      expect.objectContaining({ documento: "registro_semestral", periodo: "1", estado: "por_vencer", vence }),
      expect.objectContaining({ documento: "registro_semestral", periodo: "1", estado: "vencido", vence }),
    ]);
    expect((await alertas(remite)).filter((a) => a.documento === "registro_semestral")).toEqual([]);
    expect(crearTareaDeRemisionDelRegistro({ concesion }).nombre).toBe(REMISION_DEL_REGISTRO);
  });

  it("REQ-SUC-014: la fecha de remisión es configurable", async () => {
    const empresa = "emp-remite-antes";
    const concesion = {
      ...CONCESION,
      obligadasAlPlan: [{ empresa, linea: "belgrano" }],
      registroSemestral: { diasParaRemitir: 15, avisoDiasAntes: 5 },
    };
    await crearTareaDeRemisionDelRegistro({ concesion, reloj: relojFijo("2027-09-12T12:00:00-03:00") }).manejar(
      contexto(),
    );
    expect(await alertas(empresa)).toEqual([
      expect.objectContaining({ periodo: "1", estado: "por_vencer", vence: iso("2027-09-15T23:59:59.999-03:00") }),
    ]);
  });
});
