// Orden y paginado de los listados del plan de respuesta (T1-155): los simulacros, las capacitaciones y las versiones
// salen por su fecha, de la más reciente a la más vieja, con un cursor `(fecha, id)` opaco. Contra PostgreSQL real
// (ADR 0006) con `fastify.inject`; cada escenario usa su propia empresa.
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CNRT, concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo("2027-12-20T12:00:00-03:00") });
});

afterAll(() => entorno?.cerrar());

const BASE = "/sucesos/plan-de-respuesta";

async function crear(usuario: Usuario, ruta: string, cuerpo: Record<string, unknown>) {
  const respuesta = await entorno.pedir(usuario, "POST", `${BASE}/${ruta}`, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json() as { id: string };
}

type Registro = { id: string } & Record<string, unknown>;
type Listado = {
  req: string;
  ruta: string;
  prefijo: string;
  /** El campo de la fecha por la que se ordena. */
  fecha: string;
  /** Lo que la empresa necesita antes de la primera alta. */
  preparar?: (usuario: Usuario) => Promise<unknown>;
  alta: (usuario: Usuario, fecha: string) => Promise<{ id: string }>;
};

const LISTADOS: Listado[] = [
  {
    req: "REQ-SUC-019",
    ruta: "versiones",
    prefijo: "pre",
    fecha: "vigenteDesde",
    alta: (usuario, fecha) =>
      crear(usuario, "versiones", {
        linea: "belgrano",
        titulo: "PRE de Belgrano",
        documento: "PRE-BEL",
        revisadaEl: "2027-01-01",
        motivo: "Revisión anual",
        responsable: "Seguridad Operacional",
        vigenteDesde: fecha,
      }),
  },
  {
    req: "REQ-SUC-021",
    ruta: "simulacros",
    prefijo: "sim",
    fecha: "fecha",
    alta: (usuario, fecha) =>
      crear(usuario, "simulacros", {
        linea: "belgrano",
        ramal: "c3",
        km: 10,
        fecha,
        escenario: "Evacuación de formación",
        participantes: [{ tipo: "organismo", nombre: "Bomberos voluntarios" }],
        resultados: "Sin observaciones",
        acciones: [],
      }),
  },
  {
    req: "REQ-SUC-022",
    ruta: "capacitaciones",
    prefijo: "cap",
    fecha: "fecha",
    preparar: (usuario) =>
      crear(usuario, "personal", { linea: "belgrano", legajo: "L-1", nombre: "Ana Díaz", categoria: "operativo" }),
    alta: (usuario, fecha) =>
      crear(usuario, "capacitaciones", {
        linea: "belgrano",
        fecha,
        contenido: "Roles del PRE",
        instructor: "Ing. Gómez",
        asistentes: ["L-1"],
        constancia: "Acta 12/27",
      }),
  },
];

const cursor = (texto: string) => Buffer.from(texto).toString("base64url");

describe.each(LISTADOS)("listado de $ruta (T1-155)", ({ req, ruta, prefijo, fecha, preparar, alta }) => {
  const pagina = async (usuario: Usuario, consulta: string) => {
    const respuesta = await entorno.pedir(usuario, "GET", `${BASE}/${ruta}?${consulta}`);
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    const cuerpo = respuesta.json();
    return { registros: cuerpo[ruta] as Registro[], siguiente: cuerpo.siguiente as string | null };
  };

  /** Todas las páginas, siguiendo `siguiente` desde `desde`. */
  const paginas = async (usuario: Usuario, limite: number, desde: string | null = null) => {
    const lista: Registro[][] = [];
    let despuesDe = desde;
    do {
      const p = await pagina(usuario, `limite=${limite}${despuesDe ? `&despuesDe=${despuesDe}` : ""}`);
      lista.push(p.registros);
      despuesDe = p.siguiente;
    } while (despuesDe);
    return lista;
  };

  const empresa = async (nombre: string) => {
    const usuario = concesionarioDe(`${prefijo}-${nombre}-sa`);
    await preparar?.(usuario);
    return usuario;
  };

  it(`${req}: con dos páginas, la primera trae lo más reciente por su fecha, no por el orden de carga`, async () => {
    const usuario = await empresa("orden");
    for (const f of ["2027-03-10", "2027-09-01", "2027-01-15", "2027-06-20"]) await alta(usuario, f);
    const [primera, segunda, ...resto] = await paginas(usuario, 2);
    expect(primera?.map((r) => r[fecha])).toEqual(["2027-09-01", "2027-06-20"]);
    expect(segunda?.map((r) => r[fecha])).toEqual(["2027-03-10", "2027-01-15"]);
    expect(resto).toEqual([]);
  });

  it(`${req}: los de la misma fecha van por id descendente y no se repiten ni se pierden entre páginas`, async () => {
    const usuario = await empresa("empate");
    const iguales = [];
    for (let i = 0; i < 4; i += 1) iguales.push((await alta(usuario, "2027-05-05")).id);
    const nuevo = await alta(usuario, "2027-05-06");
    const viejo = await alta(usuario, "2027-05-04");
    const lista = await paginas(usuario, 2);
    expect(lista.map((p) => p.length)).toEqual([2, 2, 2]);
    expect(lista.flat().map((r) => r.id)).toEqual([nuevo.id, ...iguales.sort().reverse(), viejo.id]);
  });

  it(`${req}: uno cargado después con una fecha vieja aparece en su lugar por fecha`, async () => {
    const usuario = await empresa("tarde");
    for (const f of ["2027-08-01", "2027-07-01", "2027-04-01"]) await alta(usuario, f);
    const primera = await pagina(usuario, "limite=2");
    // Entre una página y la otra: cae después del cursor, así que la siguiente ya lo trae en su lugar.
    await alta(usuario, "2027-05-01");
    const resto = (await paginas(usuario, 2, primera.siguiente)).flat();
    expect(resto.map((r) => r[fecha])).toEqual(["2027-05-01", "2027-04-01"]);
    expect((await pagina(usuario, "")).registros.map((r) => r[fecha])).toEqual([
      "2027-08-01",
      "2027-07-01",
      "2027-05-01",
      "2027-04-01",
    ]);
  });

  it(`${req}: el cursor de otra empresa no abre sus registros`, async () => {
    const duena = await empresa("cursor-duena");
    await alta(duena, "2027-08-01");
    await alta(duena, "2027-07-01");
    const { siguiente } = await pagina(duena, "limite=1");
    expect(siguiente).not.toBeNull();
    const ajena = await pagina(concesionarioDe(`${prefijo}-cursor-ajena-sa`), `despuesDe=${siguiente}`);
    expect(ajena).toEqual({ registros: [], siguiente: null });
  });

  it(`${req}: un cursor mal formado da 422 con su código`, async () => {
    const id = `${prefijo}_00000000-0000-4000-8000-000000000000`;
    const malos = [
      "", // vacío
      id, // el id solo, como era antes
      cursor(id),
      cursor(`2027-05-05|${id}|x`),
      cursor("2027-05-05|suc_00000000-0000-4000-8000-000000000000"),
      cursor(`2027-02-31|${id}`), // la base no entiende la fecha
      cursor(`0000-01-01|${id}`),
      cursor(`infinity|${id}`),
      `${cursor(`2027-05-05|${id}`)}!`,
    ];
    for (const malo of malos) {
      const respuesta = await entorno.pedir(CNRT, "GET", `${BASE}/${ruta}?despuesDe=${encodeURIComponent(malo)}`);
      expect(respuesta.statusCode, `${malo}: ${respuesta.body}`).toBe(422);
      expect(respuesta.json()).toMatchObject({
        codigo: "cursor-invalido",
        errores: [{ campo: "despuesDe", mensaje: expect.any(String) }],
      });
    }
    expect((await pagina(CNRT, `despuesDe=${cursor(`0001-01-01|${id}`)}`)).registros).toEqual([]);
  });

  it(`${req}: OpenAPI describe el orden, el cursor y el 422`, () => {
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<
        string,
        {
          get: {
            description: string;
            parameters: { name: string; description?: string }[];
            responses: Record<string, unknown>;
          };
        }
      >;
    };
    const lectura = documento.paths[`${BASE}/${ruta}`]?.get;
    expect(lectura?.description).toContain(`\`${fecha}\` descendente`);
    expect(lectura?.parameters.find((p) => p.name === "despuesDe")?.description).toContain("`siguiente`");
    expect(lectura?.responses["422"]).toBeDefined();
  });
});
