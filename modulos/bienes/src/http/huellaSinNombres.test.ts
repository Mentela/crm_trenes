// La huella del inventario inicial no deja probar nombres (T1-564; REQ-BIE-005 y REQ-PLA-003; Ley 25.326, arts. 4 y 9;
// contrato 5.4.2 y 9.6.7; ADR 0017), por HTTP, contra PostgreSQL real y con `crm_app`, la credencial de la API (ADR 0011).
// Se busca el valor al azar en toda la base, en el log, en las respuestas y en lo que se exporta; y se prueba que sin él no
// se llega a la huella ni sabiendo todo lo demás.
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { exportarEsquemaCompleto, sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cerrarInformeConjunto, registrarBien, registrarRelevamiento } from "../aplicacion/index.ts";
import { huellaDeContenido } from "../dominio/huella.ts";
import {
  congelarComoAntes,
  type Entorno,
  fuentesDelEntorno,
  pedirComoAntes,
  prepararEntorno,
  USUARIOS,
} from "../entorno.test-utils.ts";

const PEDIDOS = "/bienes/pedidos-de-congelamiento";
const INVENTARIOS = "/bienes/inventarios-iniciales";
const ACTA = { fechaDelActa: "2027-03-10", referenciaDelActa: "Acta de TdP N.º 1" };
const QUIEN_PIDE = USUARIOS.concesionario;
const OTRA_PERSONA = USUARIOS.colega;
const RESPONSABLE = "Ana Relevadora";
const RAMALES = { belgrano: "c3", urquiza: "u1" } as const;
type Linea = keyof typeof RAMALES;
type Contenido = { sal?: string; bienes: unknown[] } & Record<string, unknown>;

let entorno: Entorno;
/** Todo lo que escribió el log de la app, con el error completo como en `apps/api`. */
let log: string[] = [];

const levantar = async (bienesHasta?: string) => {
  log = [];
  entorno = await prepararEntorno("2027-03-12T12:00:00-03:00", {
    ...(bienesHasta ? { bienesHasta } : {}),
    logger: { level: "trace", stream: { write: (linea: string) => void log.push(linea) } },
    alFallar: (error, delPedido) => delPedido.error({ err: error }, "error no controlado"),
  });
};

const http = async (usuario: Usuario, method: "GET" | "POST", url: string, payload?: object) =>
  entorno.app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(payload ? { payload } : {}),
  });
async function ok(usuario: Usuario, method: "GET" | "POST", url: string, payload?: object) {
  const r = await http(usuario, method, url, payload);
  expect([200, 201], `${method} ${url}: ${r.body}`).toContain(r.statusCode);
  return r.json();
}
const codigo = (r: { statusCode: number; json: () => { codigo?: string } }) => [r.statusCode, r.json().codigo];
const pedir = (linea: Linea) => ok(QUIEN_PIDE, "POST", PEDIDOS, { linea, ...ACTA });

/** Un bien relevado, con el nombre de quien relevó, y el informe conjunto de la línea cerrado. */
async function prepararLinea(linea: Linea) {
  const bien = await registrarBien(entorno.dependencias, USUARIOS.reservado, {
    clase: "transferido",
    linea,
    tipo: "estacion",
    descripcion: `Estación de ${linea}`,
    ramal: RAMALES[linea],
    km: 20,
    estado: "bueno",
  });
  await registrarRelevamiento(entorno.dependencias, USUARIOS.reservado, {
    bienId: bien.id,
    existencia: "verificada",
    estadoFisico: "Regular",
    estadoJuridico: "Dominio del Estado nacional",
    fecha: "2027-03-05",
    responsable: RESPONSABLE,
  });
  await cerrarInformeConjunto(entorno.dependencias, USUARIOS.reservado, { linea, motivo: "Cierre del informe" });
}

const salGuardada = async (id: string) =>
  (
    await sql<{ sal: string | null }>`select sal from bienes.pedidos_de_congelamiento where id = ${id}`.execute(
      entorno.db,
    )
  ).rows[0]?.sal;

/** El valor, como podría aparecer escrito: en hexadecimal, en base 64 o cortado como lo cita PostgreSQL. */
const formasDe = (sal: string) => {
  const bytes = Buffer.from(sal, "hex");
  return [
    sal.slice(0, 24),
    sal.slice(-24),
    bytes.toString("base64").slice(0, 24),
    bytes.toString("base64url").slice(0, 24),
  ];
};
const lleva = (texto: string, sal: string) =>
  formasDe(sal).some((forma) => texto.includes(forma) || texto.toLowerCase().includes(forma));

/** Las columnas de toda la base (todos los esquemas) donde está el valor. */
async function columnasConElValor(sal: string) {
  const { rows: tablas } = await sql<{ esquema: string; tabla: string }>`
    select table_schema as esquema, table_name as tabla from information_schema.tables
     where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')`.execute(
    entorno.dbAdmin,
  );
  expect(tablas.length).toBeGreaterThan(20);
  const donde = new Set<string>();
  for (const { esquema, tabla } of tablas) {
    const { rows } = await sql<{ fila: Record<string, unknown> }>`
      select to_jsonb(t) as fila from ${sql.table(`${esquema}.${tabla}`)} t`.execute(entorno.dbAdmin);
    for (const { fila } of rows) {
      for (const [columna, valor] of Object.entries(fila)) {
        if (lleva(JSON.stringify(valor), sal)) donde.add(`${esquema}.${tabla}.${columna}`);
      }
    }
  }
  return [...donde].sort();
}

/** Lo que sale en la exportación de los tres esquemas, por archivo. */
async function exportado(incluirReservados: boolean) {
  const destino = await mkdtemp(path.join(tmpdir(), "crm-bienes-huella-"));
  try {
    for (const esquema of ["bienes", "auditoria", "eventos"]) {
      await exportarEsquemaCompleto(entorno.base.db as never, {
        esquema,
        destino: path.join(destino, esquema),
        formato: "json",
        incluirReservados,
      });
    }
    const archivos = new Map<string, string>();
    for (const nombre of await readdir(destino, { recursive: true })) {
      if (nombre.endsWith(".json")) archivos.set(nombre, await readFile(path.join(destino, nombre), "utf8"));
    }
    return archivos;
  } finally {
    await rm(destino, { recursive: true, force: true });
  }
}

describe("con la base al día", () => {
  let rechazado: { id: string; huella: string };
  let pedido: { id: string; huella: string };
  let inventario: { id: string; huella: string; contenido: Contenido };
  let sal: string;

  beforeAll(async () => {
    await levantar();
    await prepararLinea("belgrano");
    rechazado = await pedir("belgrano");
    await ok(OTRA_PERSONA, "POST", `${PEDIDOS}/${rechazado.id}/rechazo`, { motivo: "Se pide de nuevo" });
    pedido = await pedir("belgrano");
    sal = (await salGuardada(pedido.id)) as string;
    const { inventarioId } = await ok(OTRA_PERSONA, "POST", `${PEDIDOS}/${pedido.id}/confirmacion`);
    inventario = await ok(QUIEN_PIDE, "GET", `${INVENTARIOS}/${inventarioId}`);
  });
  afterAll(() => entorno?.cerrar());

  it("REQ-PLA-003: cada pedido lleva su valor al azar; al mirarlo y al confirmarlo se usa el guardado, y quien tiene el contenido comprueba la huella", async () => {
    const delRechazado = (await salGuardada(rechazado.id)) as string;
    for (const valor of [sal, delRechazado]) expect(valor).toMatch(/^[0-9a-f]{64}$/);
    // La misma línea, la misma acta y los mismos bienes: solo cambia el valor.
    expect(delRechazado).not.toBe(sal);
    expect(rechazado.huella).not.toBe(pedido.huella);
    expect(inventario.contenido.sal).toBe(sal);
    expect(inventario.huella).toBe(pedido.huella);
    expect(huellaDeContenido(inventario.contenido)).toBe(inventario.huella);
    expect(huellaDeContenido({ ...inventario.contenido, sal: delRechazado })).toBe(rechazado.huella);
    const verificado = await ok(USUARIOS.cnrt, "POST", `${INVENTARIOS}/${inventario.id}/verificacion`);
    expect(verificado).toMatchObject({ integro: true, huella: pedido.huella, huellaRecalculada: pedido.huella });

    await prepararLinea("urquiza");
    const abierto = await pedir("urquiza");
    for (let vez = 0; vez < 2; vez++) {
      const { seCongela } = await ok(OTRA_PERSONA, "GET", `${PEDIDOS}/${abierto.id}`);
      expect(seCongela).toMatchObject({ huella: abierto.huella, cambio: false });
      expect(seCongela.contenido.sal).toBe(await salGuardada(abierto.id));
      expect(huellaDeContenido(seCongela.contenido)).toBe(abierto.huella);
    }
    await ok(QUIEN_PIDE, "POST", `${PEDIDOS}/${abierto.id}/retiro`, { motivo: "Prueba" });
  });

  it("REQ-PLA-003: el valor está solo en la columna del pedido y dentro del contenido: ni en la auditoría, ni en los eventos, ni en el log", async () => {
    expect(await columnasConElValor(sal)).toEqual([
      "bienes.inventarios_iniciales.contenido",
      "bienes.pedidos_de_congelamiento.sal",
    ]);
    expect(await columnasConElValor((await salGuardada(rechazado.id)) as string)).toEqual([
      "bienes.pedidos_de_congelamiento.sal",
    ]);
    expect(log.length).toBeGreaterThan(0);
    expect(lleva(log.join("\n"), sal)).toBe(false);
  });

  it("REQ-PLA-003, REQ-BIE-005: sale por dos rutas y siempre con los nombres; quien no puede leerlos tampoco lo recibe", async () => {
    // Toda respuesta que lo declara, en el contrato de la API.
    const declara = (esquema: unknown): boolean =>
      typeof esquema === "object" &&
      esquema !== null &&
      (("properties" in esquema && Object.hasOwn(esquema.properties as object, "sal")) ||
        Object.values(esquema).some(declara));
    const { paths = {} } = entorno.app.swagger() as { paths?: Record<string, Record<string, object>> };
    const declaradas = Object.entries(paths).flatMap(([ruta, metodos]) =>
      Object.entries(metodos).flatMap(([metodo, operacion]) => (declara(operacion) ? [`${metodo} ${ruta}`] : [])),
    );
    expect(declaradas.sort()).toEqual([`get ${INVENTARIOS}/{id}`, `get ${PEDIDOS}/{id}`]);

    const DE_UN_RAMAL: Usuario = { ...OTRA_PERSONA, alcance: { ...OTRA_PERSONA.alcance, ramales: ["c3"] } };
    const abierto = await pedir("urquiza");
    const salDelAbierto = (await salGuardada(abierto.id)) as string;
    const rutas = [
      `GET ${INVENTARIOS}`,
      `GET ${INVENTARIOS}/${inventario.id}`,
      `POST ${INVENTARIOS}/${inventario.id}/verificacion`,
      `POST ${INVENTARIOS}/${inventario.id}/acta`,
      `POST ${INVENTARIOS}/${inventario.id}/comunicaciones`,
      `GET ${PEDIDOS}`,
      `GET ${PEDIDOS}/${pedido.id}`,
      `GET ${PEDIDOS}/${abierto.id}`,
      `POST ${PEDIDOS}/${pedido.id}/confirmacion`,
      `POST ${PEDIDOS}/${pedido.id}/rechazo`,
      `POST ${PEDIDOS}/${pedido.id}/retiro`,
      `GET /bienes/inventario/${(inventario.contenido.bienes[0] as { bienId: string }).bienId}/linea-de-base`,
      "GET /bienes/informes-conjuntos",
    ];
    const conElValor: string[] = [];
    for (const [quien, usuario] of Object.entries({
      concesionario: QUIEN_PIDE,
      cnrt: USUARIOS.cnrt,
      operador: USUARIOS.operador,
      subcontratista: USUARIOS.contratista,
      deUnRamal: DE_UN_RAMAL,
      subcontratistaDeUnRamal: USUARIOS.subcontratistaC3,
      deOtraLinea: { ...USUARIOS.soloUrquiza, alcance: { ...USUARIOS.soloUrquiza.alcance, lineas: ["san-martin"] } },
      deOtraEmpresa: USUARIOS.otraEmpresa,
      soloReservado: USUARIOS.soloReservado,
    })) {
      for (const ruta of rutas) {
        const [metodo, url] = ruta.split(" ") as ["GET" | "POST", string];
        const { body } = await http(usuario, metodo, url, metodo === "POST" ? {} : undefined);
        if (!lleva(body, sal) && !lleva(body, salDelAbierto)) continue;
        expect(body, `${quien} ${ruta}`).toContain(RESPONSABLE);
        conElValor.push(`${quien} ${ruta}`);
      }
    }
    expect(conElValor).toEqual([
      `concesionario GET ${INVENTARIOS}/${inventario.id}`,
      `concesionario GET ${PEDIDOS}/${abierto.id}`,
      `cnrt GET ${INVENTARIOS}/${inventario.id}`,
      `operador GET ${INVENTARIOS}/${inventario.id}`,
      `subcontratista GET ${INVENTARIOS}/${inventario.id}`,
    ]);
    await ok(QUIEN_PIDE, "POST", `${PEDIDOS}/${abierto.id}/retiro`, { motivo: "Prueba" });
  });

  it("REQ-PLA-003, REQ-PLA-011: con lo que se exporta sin los reservados y todos los nombres correctos no se llega a la huella; con el valor, sí", async () => {
    const archivos = await exportado(false);
    const todo = [...archivos.values()].join("\n");
    // La huella sale, en la fila, en la auditoría y en los eventos; el valor, los nombres y el contenido, no.
    for (const nombre of [
      "bienes/inventarios_iniciales.json",
      "bienes/pedidos_de_congelamiento.json",
      "auditoria/registro.json",
      "eventos/outbox.json",
    ]) {
      expect(archivos.get(nombre), nombre).toContain(inventario.huella);
    }
    for (const [nombre, texto] of archivos) expect(lleva(texto, sal), nombre).toBe(false);
    expect(todo).not.toContain(RESPONSABLE);

    // Lo más que puede saber quien recibe la exportación: todo el contenido, con los nombres acertados, menos el valor.
    const { sal: _, ...sabido } = inventario.contenido;
    expect(JSON.stringify(sabido)).toContain(RESPONSABLE);
    const publicos = todo.match(/[0-9a-f]{64}/g) ?? [];
    expect(publicos).toContain(inventario.huella);
    const intentos = [sabido, ...["", null, ...new Set(publicos)].map((valor) => ({ ...sabido, sal: valor }))];
    expect(intentos.map(huellaDeContenido)).not.toContain(inventario.huella);
    // Lo único que falta es el valor.
    expect(huellaDeContenido({ ...sabido, sal })).toBe(inventario.huella);
    expect(huellaDeContenido({ ...sabido, sal: huellaDeContenido("otro") })).not.toBe(inventario.huella);

    // Con los reservados, el contenido sale entero y la huella se comprueba por cuenta propia.
    const completos = await exportado(true);
    const [fila] = JSON.parse(completos.get("bienes/inventarios_iniciales.json") as string);
    const contenido = typeof fila.contenido === "string" ? JSON.parse(fila.contenido) : fila.contenido;
    expect(contenido.sal).toBe(sal);
    expect(huellaDeContenido(contenido)).toBe(fila.huella);
    expect(lleva(completos.get("auditoria/registro.json") as string, sal)).toBe(false);
    expect(lleva(completos.get("eventos/outbox.json") as string, sal)).toBe(false);
  });

  it.each([
    { tabla: "pedidos_de_congelamiento", al: "pedir" },
    { tabla: "pedidos_de_congelamiento", al: "rechazar" },
    { tabla: "inventarios_iniciales", al: "confirmar" },
  ])(
    "REQ-PLA-003: si la base rechaza la fila de $tabla al $al, el error no la cita en el log ni en la respuesta",
    async ({ tabla, al }) => {
      const cuerpo = { linea: "urquiza", ...ACTA };
      const abierto = al === "pedir" ? null : await pedir("urquiza");
      const falla = al === "rechazar" ? "estado <> 'rechazado'" : "linea <> 'urquiza'";
      await sql`alter table ${sql.table(`bienes.${tabla}`)} add constraint de_prueba check (${sql.raw(falla)}) not valid`.execute(
        entorno.dbAdmin,
      );
      log.length = 0;
      try {
        const r = abierto
          ? await http(
              OTRA_PERSONA,
              "POST",
              `${PEDIDOS}/${abierto.id}/${al === "rechazar" ? "rechazo" : "confirmacion"}`,
              al === "rechazar" ? { motivo: "No" } : undefined,
            )
          : await http(QUIEN_PIDE, "POST", PEDIDOS, cuerpo);
        expect(r.statusCode).toBe(500);
        const escrito = log.join("\n");
        // Sigue diciendo qué falló.
        expect(escrito).toContain("de_prueba");
        expect(escrito).toContain("23514");
        expect(`${escrito}${r.body}`).not.toMatch(/Failing row|[0-9a-f]{40}/);
        if (abierto) expect(lleva(escrito + r.body, (await salGuardada(abierto.id)) as string)).toBe(false);
      } finally {
        await sql`alter table ${sql.table(`bienes.${tabla}`)} drop constraint de_prueba`.execute(entorno.dbAdmin);
        if (abierto) await http(QUIEN_PIDE, "POST", `${PEDIDOS}/${abierto.id}/retiro`, { motivo: "Prueba" });
      }
    },
  );
});

describe("lo pedido y lo congelado antes de la 0025", () => {
  let congelado: Awaited<ReturnType<typeof congelarComoAntes>>;
  let filaDeAntes: unknown;
  let verificadoAntes: unknown;
  let deAntes: string;

  const fila = async () =>
    (await sql`select to_jsonb(i) as fila from bienes.inventarios_iniciales i`.execute(entorno.db)).rows;
  const verificar = async () => {
    const { comprobaciones, integro, huella, huellaRecalculada } = await ok(
      USUARIOS.cnrt,
      "POST",
      `${INVENTARIOS}/${congelado.id}/verificacion`,
    );
    return { comprobaciones, integro, huella, huellaRecalculada };
  };

  beforeAll(async () => {
    await levantar("0024");
    await prepararLinea("belgrano");
    await prepararLinea("urquiza");
    congelado = await congelarComoAntes(entorno, { linea: "belgrano", ...ACTA });
    deAntes = await pedirComoAntes(entorno, { linea: "urquiza", ...ACTA });
    filaDeAntes = await fila();
    verificadoAntes = await verificar();
    await entorno.base.migrar(await fuentesDelEntorno());
  });
  afterAll(() => entorno?.cerrar());

  it("REQ-BIE-006, REQ-BIE-005: un inventario ya congelado no cambia: la misma fila, la misma huella, sin el valor, y la verificación da lo mismo", async () => {
    expect(await fila()).toEqual(filaDeAntes);
    expect(verificadoAntes).toMatchObject({
      integro: true,
      huella: congelado.huella,
      huellaRecalculada: congelado.huella,
    });
    expect(await verificar()).toEqual(verificadoAntes);
    const leido = await ok(QUIEN_PIDE, "GET", `${INVENTARIOS}/${congelado.id}`);
    expect(leido.huella).toBe(congelado.huella);
    expect(leido.contenido).not.toHaveProperty("sal");
    // El ataque que se cierra: acá, con los nombres correctos, sí se llega a la huella.
    expect(huellaDeContenido(leido.contenido)).toBe(congelado.huella);
  });

  it("REQ-BIE-006, REQ-PLA-003: un pedido abierto de antes no se confirma (409, dice qué hacer); se rechaza y se pide de nuevo", async () => {
    const visto = await ok(OTRA_PERSONA, "GET", `${PEDIDOS}/${deAntes}`);
    expect(visto).toMatchObject({ estado: "abierto", seCongela: { cambio: true } });
    expect(visto.seCongela.contenido).not.toHaveProperty("sal");

    const r = await http(OTRA_PERSONA, "POST", `${PEDIDOS}/${deAntes}/confirmacion`);
    expect(codigo(r)).toEqual([409, "pedido-sin-valor-al-azar"]);
    expect(r.json().detail).toMatch(/^No se congeló nada: .*rechazarlo.*pedirlo de nuevo/);
    expect((await ok(OTRA_PERSONA, "GET", `${PEDIDOS}/${deAntes}`)).estado).toBe("abierto");
    expect(await fila()).toEqual(filaDeAntes);
    expect(codigo(await http(QUIEN_PIDE, "POST", PEDIDOS, { linea: "urquiza", ...ACTA }))).toEqual([
      409,
      "pedido-de-congelamiento-abierto",
    ]);

    await ok(OTRA_PERSONA, "POST", `${PEDIDOS}/${deAntes}/rechazo`, { motivo: "Se pide de nuevo" });
    expect(await salGuardada(deAntes)).toBeNull();
    const nuevo = await pedir("urquiza");
    expect(nuevo.huella).not.toBe(visto.huella);
    const { inventarioId } = await ok(OTRA_PERSONA, "POST", `${PEDIDOS}/${nuevo.id}/confirmacion`);
    const leido = await ok(QUIEN_PIDE, "GET", `${INVENTARIOS}/${inventarioId}`);
    expect(leido).toMatchObject({ huella: nuevo.huella, contenido: { sal: await salGuardada(nuevo.id) } });
  });
});
