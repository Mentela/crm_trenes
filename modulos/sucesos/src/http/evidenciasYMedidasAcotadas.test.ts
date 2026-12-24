// Evidencias acotadas y alertas de medidas sin carreras (T1-129; REQ-SUC-010 y REQ-SUC-013) contra PostgreSQL y MinIO
// reales (ADR 0006), con `fastify.inject` y, donde hace falta controlar el almacén o la hora, llamando al caso de uso
// con un almacén envoltorio que delega en el real. El escenario inyecta límites bajos (tamaño de archivo, cargas por
// usuario y suceso, archivos y bytes por verificación) para probarlos sin mover megabytes. Cada escenario usa su propia
// empresa.
import { randomBytes, randomUUID } from "node:crypto";
import type { Almacen } from "@crm/archivos";
import { crearDb, crearPool, sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  avisarMedidasVencidas,
  cargasHuerfanas,
  type DependenciasDeSucesos,
  registrarEvidencia,
  verificarExpediente,
} from "../aplicacion/index.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { CNRT, concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";

let entorno: Entorno;

// Jueves 8 de julio de 2027, mediodía.
const HOY = "2027-07-08T12:00:00-03:00";
const ONCE_MINUTOS_DESPUES = "2027-07-08T12:11:00-03:00";
const HORA_DEL_SUCESO = "2027-07-06T10:00:00-03:00";

const TAMANO_MAXIMO = 3000;
/** Cada archivo de los tests: la firma PNG (8 bytes) más 64 al azar. */
const BYTES_POR_ARCHIVO = 72;
const LIMITES = {
  cargasPorVentana: 3,
  ventanaDeCargasMs: 10 * 60 * 1000,
  cargasPorSuceso: 4,
  archivosPorVerificacion: 3,
  bytesPorVerificacion: 3 * BYTES_POR_ARCHIVO,
};

beforeAll(async () => {
  entorno = await prepararEntorno({
    reloj: relojFijo(HOY),
    conAlmacen: true,
    opciones: { tamanoMaximoDeArchivo: TAMANO_MAXIMO, limitesDeEvidencias: LIMITES },
  });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const iso = (fecha: string) => new Date(fecha).toISOString();
const almacenReal = () => entorno.almacen as Almacen;

const FIRMA_PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const archivo = (extra = 64) => new Uint8Array(Buffer.concat([FIRMA_PNG, randomBytes(extra)]));
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

/** Otro usuario concesionario de la misma empresa (los límites de carga son por usuario). */
const otroDe = (empresa: string, sufijo: string): Usuario => ({
  ...concesionarioDe(empresa),
  id: `u-${empresa}-${sufijo}`,
});

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

async function suceso(usuario: Usuario) {
  const alta = await ok(
    pedir(usuario, "POST", "/sucesos", {
      linea: "belgrano",
      ramal: "c3",
      km: 210.5,
      horaSuceso: HORA_DEL_SUCESO,
      horaConocimiento: "2027-07-06T10:10:00-03:00",
      clase: "accidente",
      categoria: "colision",
      subtipo: "zona_via",
      gravedad: "accidente_leve",
      interrumpe: false,
    }),
    201,
  );
  return alta.id as string;
}

const cuerpoDeEvidencia = (contenido: Uint8Array, cambios: Record<string, unknown> = {}) => ({
  archivo: { tipo: "image/png", contenido: base64(contenido) },
  capturadaEn: "2027-07-06T10:40:00-03:00",
  origenDeCaptura: "dispositivo",
  autor: "dispositivo:camara-12",
  nombreDeArchivo: "frente-del-camion.png",
  descripcion: "Frente del camión contra la locomotora",
  ...cambios,
});

const cargar = (usuario: Usuario, sucesoId: string, cambios: Record<string, unknown> = {}) =>
  pedir(usuario, "POST", `/sucesos/${sucesoId}/evidencias`, cuerpoDeEvidencia(archivo(), cambios));

async function contar(tabla: "cargas_de_evidencia" | "evidencias_del_suceso", sucesoId: string, por?: string) {
  const { rows } = await sql<{ n: number }>`
    select count(*)::int as n from ${sql.table(`sucesos.${tabla}`)}
    where suceso_id = ${sucesoId} and (${por ?? null}::text is null or cargada_por = ${por ?? null})`.execute(
    entorno.db,
  );
  return rows[0]?.n;
}

/** Un almacén que delega en el real y deja en `lecturas` cuántas veces se leyó y el máximo de lecturas simultáneas. */
function almacenQueCuenta(opciones: { compuerta?: Promise<void>; alEntrar?: () => void } = {}) {
  const real = almacenReal();
  const lecturas = { total: 0, enCurso: 0, maximo: 0 };
  const almacen: Almacen = {
    ...real,
    async leer(referencia) {
      lecturas.total++;
      lecturas.enCurso++;
      lecturas.maximo = Math.max(lecturas.maximo, lecturas.enCurso);
      try {
        opciones.alEntrar?.();
        if (opciones.compuerta) await opciones.compuerta;
        return await real.leer(referencia);
      } finally {
        lecturas.enCurso--;
      }
    },
  };
  return { almacen, lecturas };
}

describe("carga de evidencias acotada", () => {
  it("REQ-SUC-010: el cuerpo se acota con el tamaño máximo de archivo del módulo: por encima, 413; por debajo, llega a la aplicación", async () => {
    // base64 ocupa 4/3 de los bytes, más el margen para el resto del cuerpo (64 KiB).
    const limite = Math.ceil(TAMANO_MAXIMO / 3) * 4 + 64 * 1024;
    const cuerpo = (largo: number) => {
      const base = JSON.stringify(
        cuerpoDeEvidencia(new Uint8Array(), { archivo: { tipo: "image/png", contenido: "" } }),
      );
      return base.replace('"contenido":""', `"contenido":"${"A".repeat(largo - Buffer.byteLength(base))}"`);
    };
    const usuario = concesionarioDe("emp-aco-cuerpo");
    const inexistentes = [
      "/sucesos/suc_00000000-0000-4000-8000-000000000000/evidencias",
      "/sucesos/medidas/med_00000000-0000-4000-8000-000000000000/evidencias",
    ];
    const enviar = async (ruta: string, payload: string) =>
      entorno.app.inject({
        method: "POST",
        url: ruta,
        headers: { authorization: `Bearer ${await entorno.token(usuario)}`, "content-type": "application/json" },
        payload,
      });
    for (const ruta of inexistentes) {
      const encima = await enviar(ruta, cuerpo(limite + 1));
      expect(encima.statusCode, `${ruta} ${encima.body}`).toBe(413);
      // Por debajo pasa el límite del cuerpo y la aplicación responde que el suceso o la medida no existen.
      const debajo = await enviar(ruta, cuerpo(limite));
      expect(debajo.statusCode, `${ruta} ${debajo.body}`).toBe(404);
    }

    // Un archivo más grande que el máximo del módulo no se sube ni deja intención de carga.
    const id = await suceso(usuario);
    const grande = await pedir(usuario, "POST", `/sucesos/${id}/evidencias`, cuerpoDeEvidencia(archivo(TAMANO_MAXIMO)));
    expect(grande.statusCode, grande.body).toBe(413);
    expect(grande.json().codigo).toBe("archivo-demasiado-grande");
    expect(await contar("cargas_de_evidencia", id)).toBe(0);
  });

  it("REQ-SUC-010: la carga tiene un límite de frecuencia y de cantidad por usuario y por suceso: pasado, 429 con su código", async () => {
    const empresa = "emp-aco-frecuencia";
    const usuario = concesionarioDe(empresa);
    const id = await suceso(usuario);
    const otroSuceso = await suceso(usuario);

    for (let i = 0; i < LIMITES.cargasPorVentana; i++) await ok(cargar(usuario, id), 201);
    const demasiadas = await cargar(usuario, id);
    expect(demasiadas.statusCode, demasiadas.body).toBe(429);
    expect(demasiadas.json().codigo).toBe("demasiadas-cargas-de-evidencia");
    // El límite es por usuario y por suceso: otro usuario en el mismo suceso, o el mismo en otro suceso, siguen.
    await ok(cargar(otroDe(empresa, "b"), id), 201);
    await ok(cargar(usuario, otroSuceso), 201);
    // El rechazo no subió nada ni dejó intención de carga.
    expect(await contar("cargas_de_evidencia", id, `usuario:${usuario.id}`)).toBe(LIMITES.cargasPorVentana);

    // Pasada la ventana vuelve a poder cargar, hasta el tope de cargas del usuario en el suceso.
    const despues: DependenciasDeSucesos = { ...entorno.dependencias, reloj: relojFijo(ONCE_MINUTOS_DESPUES) };
    const nueva = () =>
      registrarEvidencia(despues, usuario, id, {
        archivo: { tipo: "image/png", contenido: archivo() },
        capturadaEn: "2027-07-06T10:40:00-03:00",
      });
    await expect(nueva()).resolves.toMatchObject({ sucesoId: id });
    await expect(nueva()).rejects.toMatchObject({ estado: 429, codigo: "tope-de-cargas-del-suceso" });
    expect(await contar("cargas_de_evidencia", id, `usuario:${usuario.id}`)).toBe(LIMITES.cargasPorSuceso);
    expect(await contar("evidencias_del_suceso", id)).toBe(LIMITES.cargasPorSuceso + 1);
  });

  it("REQ-SUC-010: el límite de cargas del usuario en el suceso se cuenta en serie: N cargas simultáneas con el límite en N-1 dan exactamente una rechazada", async () => {
    const usuario = concesionarioDe("emp-aco-simultaneas-carga");
    const id = await suceso(usuario);
    const N = LIMITES.cargasPorVentana + 1;
    // Otra transacción frena las inserciones en las intenciones de carga (SHARE no deja insertar pero sí leer): sin un
    // candado que las serialice, las N cuentan antes de que ninguna inserte y pasan todas.
    // Las cargas usan un pool propio, con una conexión para cada una: el del entorno queda para mirar y soltar.
    const pool = crearPool({ url: entorno.base.url, max: N });
    const deps: DependenciasDeSucesos = { ...entorno.dependencias, db: crearDb<TablasDeSucesos>(pool) };
    const cliente = await entorno.base.pool.connect();
    let cargas: PromiseSettledResult<unknown>[] = [];
    try {
      await cliente.query("begin");
      await cliente.query("lock table sucesos.cargas_de_evidencia in share mode");
      const enCurso = Array.from({ length: N }, () =>
        registrarEvidencia(deps, usuario, id, {
          archivo: { tipo: "image/png", contenido: archivo() },
          capturadaEn: "2027-07-06T10:40:00-03:00",
        }),
      );
      for (const c of enCurso) c.catch(() => {});
      // Espera a que las N estén esperando un candado (la tabla o el del usuario en el suceso).
      for (let i = 0; i < 200; i++) {
        const { rows } = await entorno.base.pool.query<{ n: number }>(
          `select count(*)::int as n from pg_stat_activity
           where datname = current_database() and wait_event_type = 'Lock'`,
        );
        if ((rows[0]?.n ?? 0) >= N) break;
        await new Promise((resolver) => setTimeout(resolver, 25));
      }
      await cliente.query("commit");
      cargas = await Promise.allSettled(enCurso);
    } finally {
      await cliente.query("rollback").catch(() => {});
      cliente.release();
      await pool.end();
    }
    const rechazadas = cargas.filter((c) => c.status === "rejected");
    expect(rechazadas).toHaveLength(1);
    expect((rechazadas[0] as PromiseRejectedResult).reason).toMatchObject({
      estado: 429,
      codigo: "demasiadas-cargas-de-evidencia",
    });
    expect(await contar("cargas_de_evidencia", id)).toBe(LIMITES.cargasPorVentana);
  }, 15_000);

  it("REQ-SUC-010: la intención de carga queda registrada antes de subir: si la base falla después, el archivo se detecta como huérfano", async () => {
    const usuario = concesionarioDe("emp-aco-huerfano");
    const id = await suceso(usuario);
    // Una conexión propia que se cae apenas el archivo llegó al almacén.
    const dbQueSeCae = crearDb<TablasDeSucesos>(crearPool({ url: entorno.base.url, max: 2 }));
    const real = almacenReal();
    const subidas: string[] = [];
    const deps: DependenciasDeSucesos = {
      ...entorno.dependencias,
      db: dbQueSeCae,
      almacen: {
        ...real,
        async subir(entrada) {
          // Cuando sube, la intención ya está confirmada en la base.
          const { rows } = await sql<{ n: number }>`
            select count(*)::int as n from sucesos.cargas_de_evidencia where clave = ${entrada.clave}`.execute(
            entorno.db,
          );
          expect(rows[0]?.n).toBe(1);
          const guardado = await real.subir(entrada);
          subidas.push(guardado.clave);
          await dbQueSeCae.destroy();
          return guardado;
        },
      },
    };
    const contenido = archivo();
    await expect(
      registrarEvidencia(deps, usuario, id, {
        archivo: { tipo: "image/png", contenido },
        capturadaEn: "2027-07-06T10:40:00-03:00",
      }),
    ).rejects.toThrow();

    expect(subidas).toHaveLength(1);
    const clave = subidas[0] as string;
    expect(await contar("evidencias_del_suceso", id)).toBe(0);
    // El archivo está en el almacén y la intención lo nombra: es un huérfano que se puede conciliar.
    expect(await real.consultar?.(clave)).toMatchObject({ huella: expect.any(String) });
    const huerfanas = await cargasHuerfanas(entorno.dependencias, { iniciadasAntesDe: new Date(ONCE_MINUTOS_DESPUES) });
    expect(huerfanas.filter((h) => h.sucesoId === id)).toEqual([
      {
        id: expect.stringMatching(/^evi_/),
        sucesoId: id,
        clave,
        tipo: "image/png",
        tamano: contenido.length,
        huella: expect.stringMatching(/^[0-9a-f]{64}$/),
        cargadaPor: `usuario:${usuario.id}`,
        iniciadaEn: iso(HOY),
      },
    ]);
    // Una carga completa no es huérfana, y una reciente (que puede estar subiendo) todavía no se cuenta.
    await ok(cargar(usuario, id), 201);
    expect((await cargasHuerfanas(entorno.dependencias, { iniciadasAntesDe: new Date(HOY) })).length).toBe(0);
    expect(
      (await cargasHuerfanas(entorno.dependencias, { iniciadasAntesDe: new Date(ONCE_MINUTOS_DESPUES) })).filter(
        (h) => h.sucesoId === id,
      ),
    ).toHaveLength(1);
  });

  it("REQ-SUC-010: la auditoría del alta guarda el largo de la descripción y del nombre del archivo, no el texto, y el OpenAPI advierte que no lleven datos personales", async () => {
    const usuario = concesionarioDe("emp-aco-auditoria");
    const id = await suceso(usuario);
    const guardada = await ok(
      cargar(usuario, id, { nombreDeArchivo: "dni-marta-sosa.png", descripcion: "Marta Sosa, DNI 27345678, herida" }),
      201,
    );
    const { rows } = await sql<{ despues: string }>`
      select despues::text from auditoria.registro
      where recurso = ${`sucesos.evidencia/${guardada.id}`} and accion = 'crear'`.execute(entorno.db);
    expect(rows).toHaveLength(1);
    const despues = JSON.parse(rows[0]?.despues ?? "{}");
    expect(despues).toMatchObject({ id: guardada.id, huella: guardada.huella, largoDeNombreDeArchivo: 18 });
    expect(despues.largoDeDescripcion).toBe("Marta Sosa, DNI 27345678, herida".length);
    expect(rows[0]?.despues).not.toContain("Marta");
    expect(rows[0]?.despues).not.toContain("27345678");

    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { requestBody: { content: Record<string, { schema: unknown }> } }>>;
    };
    const esquema = documento.paths["/sucesos/{id}/evidencias"]?.post?.requestBody.content["application/json"]
      ?.schema as { properties: Record<string, { description?: string }> };
    for (const campo of ["descripcion", "nombreDeArchivo"]) {
      expect(esquema.properties[campo]?.description, campo).toMatch(/datos personales/);
    }
  });

  it("REQ-SUC-010: las evidencias del suceso se paginan con limite y despuesDe, por hora de captura", async () => {
    const empresa = "emp-aco-pagina";
    const usuario = concesionarioDe(empresa);
    const id = await suceso(usuario);
    const tercera = await ok(cargar(usuario, id, { capturadaEn: "2027-07-06T10:32:00-03:00" }), 201);
    const primera = await ok(cargar(usuario, id, { capturadaEn: "2027-07-06T10:30:00-03:00" }), 201);
    const segunda = await ok(cargar(otroDe(empresa, "b"), id, { capturadaEn: "2027-07-06T10:31:00-03:00" }), 201);

    const pagina = await ok(pedir(CNRT, "GET", `/sucesos/${id}/evidencias?limite=2`));
    expect(pagina).toEqual({ sucesoId: id, evidencias: [primera, segunda], siguiente: segunda.id });
    const resto = await ok(pedir(CNRT, "GET", `/sucesos/${id}/evidencias?limite=2&despuesDe=${pagina.siguiente}`));
    expect(resto).toEqual({ sucesoId: id, evidencias: [tercera] });
    const mal = await pedir(CNRT, "GET", `/sucesos/${id}/evidencias?limite=0`);
    expect(mal.statusCode).toBe(400);
  });
});

describe("verificación del expediente acotada", () => {
  it("REQ-SUC-010: la verificación tiene un tope de archivos y de bytes, controlado con el tamaño guardado antes de leer: al pasarlo, 422 con su código", async () => {
    const empresa = "emp-aco-tope";
    const usuario = concesionarioDe(empresa);
    const id = await suceso(usuario);
    for (let i = 0; i < LIMITES.archivosPorVerificacion; i++) await ok(cargar(usuario, id), 201);

    // En el tope: lee de a un archivo y verifica todo.
    const enElTope = almacenQueCuenta();
    const verificacion = await verificarExpediente({ ...entorno.dependencias, almacen: enElTope.almacen }, usuario, id);
    expect(verificacion.integro).toBe(true);
    expect(enElTope.lecturas).toMatchObject({ total: LIMITES.archivosPorVerificacion, maximo: 1 });

    // Un archivo más: 422 sin leer ninguno.
    await ok(cargar(otroDe(empresa, "b"), id), 201);
    const porArchivos = almacenQueCuenta();
    await expect(
      verificarExpediente({ ...entorno.dependencias, almacen: porArchivos.almacen }, usuario, id),
    ).rejects.toMatchObject({ estado: 422, codigo: "verificacion-excede-tope" });
    expect(porArchivos.lecturas.total).toBe(0);
    const r = await pedir(usuario, "POST", `/sucesos/${id}/expediente/verificacion`, {});
    expect(r.statusCode, r.body).toBe(422);
    expect(r.json().codigo).toBe("verificacion-excede-tope");

    // Un solo archivo que pasa el tope de bytes: 422 sin leerlo.
    const otro = await suceso(usuario);
    await ok(
      pedir(usuario, "POST", `/sucesos/${otro}/evidencias`, cuerpoDeEvidencia(archivo(LIMITES.bytesPorVerificacion))),
      201,
    );
    const porBytes = almacenQueCuenta();
    await expect(
      verificarExpediente({ ...entorno.dependencias, almacen: porBytes.almacen }, usuario, otro),
    ).rejects.toMatchObject({ estado: 422, codigo: "verificacion-excede-tope" });
    expect(porBytes.lecturas.total).toBe(0);
  });

  it("REQ-SUC-010: una verificación simultánea del mismo suceso se rechaza con 409; la de otro suceso sigue", async () => {
    const usuario = concesionarioDe("emp-aco-candado");
    const id = await suceso(usuario);
    const otro = await suceso(usuario);
    await ok(cargar(usuario, id), 201);
    await ok(cargar(usuario, otro), 201);

    let entro: () => void = () => {};
    const enLectura = new Promise<void>((resolver) => {
      entro = resolver;
    });
    let soltar: () => void = () => {};
    const compuerta = new Promise<void>((resolver) => {
      soltar = resolver;
    });
    const lento = almacenQueCuenta({ compuerta, alEntrar: () => entro() });
    const primera = verificarExpediente({ ...entorno.dependencias, almacen: lento.almacen }, usuario, id);
    await enLectura;

    await expect(verificarExpediente(entorno.dependencias, CNRT, id)).rejects.toMatchObject({
      estado: 409,
      codigo: "verificacion-en-curso",
    });
    const r = await pedir(usuario, "POST", `/sucesos/${id}/expediente/verificacion`, {});
    expect(r.statusCode, r.body).toBe(409);
    expect((await verificarExpediente(entorno.dependencias, usuario, otro)).integro).toBe(true);

    soltar();
    expect((await primera).integro).toBe(true);
    // Terminada la primera, el candado se suelta.
    expect((await verificarExpediente(entorno.dependencias, usuario, id)).integro).toBe(true);
  });
});

describe("verificación del expediente sin retener conexiones", () => {
  /** Una compuerta: una promesa que se abre a mano. */
  function compuerta() {
    let abrir: () => void = () => {};
    const abierta = new Promise<void>((resolver) => {
      abrir = resolver;
    });
    return { abierta, abrir };
  }

  /** Rechaza si la promesa no termina en `ms`: un pool agotado deja la consulta esperando para siempre. */
  const aTiempo = <T>(promesa: Promise<T>, ms: number, que: string) =>
    Promise.race([
      promesa,
      new Promise<never>((_, rechazar) =>
        setTimeout(() => rechazar(new Error(`${que}: no respondió en ${ms} ms`)), ms),
      ),
    ]);

  it("REQ-SUC-010: con verificaciones de más sucesos que conexiones del pool leyendo el almacén, la base sigue respondiendo; el mismo suceso sigue con 409", async () => {
    const POOL = 2;
    const SUCESOS = POOL + 1;
    const usuario = concesionarioDe("emp-aco-pool");
    const ids: string[] = [];
    for (let i = 0; i < SUCESOS; i++) {
      const id = await suceso(usuario);
      await ok(cargar(usuario, id), 201);
      ids.push(id);
    }

    const pool = crearPool({ url: entorno.base.url, max: POOL });
    const db = crearDb<TablasDeSucesos>(pool);
    try {
      const { abierta, abrir } = compuerta();
      let dentro = 0;
      const todasLeyendo = compuerta();
      const bloqueado = almacenQueCuenta({
        compuerta: abierta,
        alEntrar: () => {
          if (++dentro === SUCESOS) todasLeyendo.abrir();
        },
      });
      const deps: DependenciasDeSucesos = {
        ...entorno.dependencias,
        db,
        almacen: bloqueado.almacen,
        // Un solo usuario verifica todos los sucesos: su tope propio no es lo que se prueba acá.
        limitesDeEvidencias: { ...LIMITES, verificacionesSimultaneas: SUCESOS + 1, verificacionesPorUsuario: SUCESOS },
      };
      const verificaciones = ids.map((id) => verificarExpediente(deps, usuario, id));
      for (const v of verificaciones) v.catch(() => {});
      try {
        // Todas llegan a leer el almacén aunque haya menos conexiones que verificaciones.
        await aTiempo(todasLeyendo.abierta, 3000, "las verificaciones");
        // Y otra consulta a la base, por el mismo pool, responde mientras las verificaciones leen.
        const { rows } = await aTiempo(sql<{ uno: number }>`select 1 as uno`.execute(db), 2000, "la consulta");
        expect(rows).toEqual([{ uno: 1 }]);
        // El candado por suceso sigue: una segunda verificación del mismo suceso, 409 sin esperar.
        await expect(
          aTiempo(verificarExpediente({ ...deps, almacen: almacenReal() }, CNRT, ids[0] as string), 2000, "la segunda"),
        ).rejects.toMatchObject({ estado: 409, codigo: "verificacion-en-curso" });
      } finally {
        abrir();
      }
      for (const v of verificaciones) expect((await v).integro).toBe(true);
      // Terminadas, el candado se suelta y la auditoría quedó.
      expect((await verificarExpediente({ ...deps, almacen: almacenReal() }, usuario, ids[0] as string)).integro).toBe(
        true,
      );
      expect(await entorno.auditados(`sucesos.suceso/${ids[1]}`)).toContainEqual(
        expect.objectContaining({ accion: "verificar-integridad" }),
      );
    } finally {
      await pool.end();
    }
  }, 15_000);

  it("REQ-SUC-010: pasado el tope de verificaciones simultáneas del proceso, 429 con su código sin leer el almacén", async () => {
    const usuario = concesionarioDe("emp-aco-simultaneas");
    const uno = await suceso(usuario);
    const dos = await suceso(usuario);
    await ok(cargar(usuario, uno), 201);
    await ok(cargar(usuario, dos), 201);

    const { abierta, abrir } = compuerta();
    const leyendo = compuerta();
    const bloqueado = almacenQueCuenta({ compuerta: abierta, alEntrar: () => leyendo.abrir() });
    const deps: DependenciasDeSucesos = {
      ...entorno.dependencias,
      almacen: bloqueado.almacen,
      limitesDeEvidencias: { ...LIMITES, verificacionesSimultaneas: 1 },
    };
    const primera = verificarExpediente(deps, usuario, uno);
    primera.catch(() => {});
    try {
      await aTiempo(leyendo.abierta, 3000, "la primera");
      await expect(aTiempo(verificarExpediente(deps, usuario, dos), 3000, "la segunda")).rejects.toMatchObject({
        estado: 429,
        codigo: "demasiadas-verificaciones",
      });
      expect(bloqueado.lecturas.total).toBe(1);
    } finally {
      abrir();
    }
    expect((await primera).integro).toBe(true);
    // Terminada la primera, hay lugar otra vez.
    expect((await verificarExpediente(deps, usuario, dos)).integro).toBe(true);
  }, 15_000);

  it("REQ-SUC-010: el candado de una verificación que no terminó (el proceso se cayó) vence solo", async () => {
    const usuario = concesionarioDe("emp-aco-vencido");
    const id = await suceso(usuario);
    await ok(cargar(usuario, id), 201);
    // Una verificación que tomó el candado y nunca lo soltó.
    await sql`
      insert into sucesos.verificaciones_del_expediente (suceso_id, verificacion, tomada_en, vence_en, conservar_hasta)
      values (${id}, 'ver_00000000-0000-0000-0000-000000000000', now() - interval '2 hours', now() + interval '1 hour', '2099-12-31')`.execute(
      entorno.db,
    );
    await expect(verificarExpediente(entorno.dependencias, usuario, id)).rejects.toMatchObject({
      estado: 409,
      codigo: "verificacion-en-curso",
    });
    await sql`
      update sucesos.verificaciones_del_expediente set vence_en = now() - interval '1 second'
      where suceso_id = ${id}`.execute(entorno.db);
    expect((await verificarExpediente(entorno.dependencias, usuario, id)).integro).toBe(true);
  });
});

describe("verificación del expediente: candado, auditoría y topes (revisión profunda de la PR #343)", () => {
  function compuerta() {
    let abrir: () => void = () => {};
    const abierta = new Promise<void>((resolver) => {
      abrir = resolver;
    });
    return { abierta, abrir };
  }

  const aTiempo = <T>(promesa: Promise<T>, ms: number, que: string) =>
    Promise.race([
      promesa,
      new Promise<never>((_, rechazar) =>
        setTimeout(() => rechazar(new Error(`${que}: no respondió en ${ms} ms`)), ms),
      ),
    ]);

  const esperar = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

  /**
   * Espera, consultando la base, a que alguien haya tomado el candado de la verificación del suceso hace más de
   * `desdeHaceMs`, con el reloj de la base (el mismo que decide si venció): `tomada_en` no cambia al renovarlo.
   */
  async function candadoTomado(sucesoId: string, desdeHaceMs = 0) {
    const limite = Date.now() + desdeHaceMs + 15_000;
    while (Date.now() < limite) {
      const { rows } = await sql`
        select 1 from sucesos.verificaciones_del_expediente
        where suceso_id = ${sucesoId} and clock_timestamp() > tomada_en + ${desdeHaceMs} * interval '1 millisecond'`.execute(
        entorno.db,
      );
      if (rows.length > 0) return;
      await esperar(25);
    }
    throw new Error(`nadie tomó el candado de ${sucesoId} hace más de ${desdeHaceMs} ms`);
  }

  const verificacionesAuditadas = async (sucesoId: string) =>
    (await entorno.auditados(`sucesos.suceso/${sucesoId}`)).filter((r) => r.accion === "verificar-integridad");

  it("REQ-SUC-010: si el almacén falla con un error que no es 404, el candado se suelta: otra verificación inmediata del mismo suceso no da 409", async () => {
    const usuario = concesionarioDe("emp-aco-almacen-caido");
    const id = await suceso(usuario);
    await ok(cargar(usuario, id), 201);
    const caido: Almacen = {
      ...almacenReal(),
      async leer() {
        throw new ErrorDeDominio({ codigo: "almacen-caido", titulo: "El almacén no responde", estado: 503 });
      },
    };
    await expect(verificarExpediente({ ...entorno.dependencias, almacen: caido }, usuario, id)).rejects.toMatchObject({
      estado: 503,
      codigo: "almacen-caido",
    });
    expect((await verificarExpediente(entorno.dependencias, usuario, id)).integro).toBe(true);
    expect(await verificacionesAuditadas(id)).toHaveLength(1);
  });

  it("REQ-SUC-010: una verificación cuyo candado venció y retomó otra no audita su resultado (409 verificacion-vencida) ni le suelta el candado a la nueva", async () => {
    const usuario = concesionarioDe("emp-aco-retomado");
    const id = await suceso(usuario);
    await ok(cargar(usuario, id), 201);

    const a = compuerta();
    const aLeyendo = compuerta();
    const lentaA = almacenQueCuenta({ compuerta: a.abierta, alEntrar: () => aLeyendo.abrir() });
    const primera = verificarExpediente(
      {
        ...entorno.dependencias,
        almacen: lentaA.almacen,
        limitesDeEvidencias: { ...LIMITES, vencimientoDeVerificacionMs: 200 },
      },
      usuario,
      id,
    );
    primera.catch(() => {});
    const b = compuerta();
    try {
      await aTiempo(aLeyendo.abierta, 3000, "la primera");
      // El candado de la primera vence mientras lee, y otra verificación lo retoma.
      await esperar(400);
      const bLeyendo = compuerta();
      const lentaB = almacenQueCuenta({ compuerta: b.abierta, alEntrar: () => bLeyendo.abrir() });
      const segunda = verificarExpediente({ ...entorno.dependencias, almacen: lentaB.almacen }, CNRT, id);
      segunda.catch(() => {});
      await aTiempo(bLeyendo.abierta, 3000, "la segunda");

      a.abrir();
      await expect(primera).rejects.toMatchObject({ estado: 409, codigo: "verificacion-vencida" });
      // La primera no le soltó el candado a la segunda, que sigue leyendo.
      await expect(verificarExpediente(entorno.dependencias, usuario, id)).rejects.toMatchObject({
        estado: 409,
        codigo: "verificacion-en-curso",
      });
      b.abrir();
      expect((await segunda).integro).toBe(true);
    } finally {
      a.abrir();
      b.abrir();
    }
    // Solo la segunda, que terminó con el candado, quedó en la auditoría.
    expect(await verificacionesAuditadas(id)).toEqual([
      expect.objectContaining({ actor: expect.stringMatching(/cnrt/i) }),
    ]);
  }, 15_000);

  it("REQ-SUC-010: la verificación renueva el candado mientras lee: una lectura más larga que el vencimiento no lo pierde", async () => {
    const usuario = concesionarioDe("emp-aco-renueva");
    const id = await suceso(usuario);
    for (let i = 0; i < LIMITES.archivosPorVerificacion; i++) await ok(cargar(usuario, id), 201);
    // Las dos primeras lecturas duran algo más de un tercio del vencimiento, así que la segunda y la tercera renuevan
    // el candado; la tercera no termina hasta que el test la suelta, después del vencimiento original. Entre una
    // renovación y la siguiente, y entre la última y la segunda verificación, queda más de medio vencimiento
    // (unos 3 s) para lo que se demore una máquina cargada.
    const VENCIMIENTO = 5000;
    const ultima = compuerta();
    const real = almacenReal();
    let lecturas = 0;
    const lento: Almacen = {
      ...real,
      async leer(referencia) {
        lecturas++;
        await (lecturas < LIMITES.archivosPorVerificacion ? esperar(VENCIMIENTO * 0.35) : ultima.abierta);
        return real.leer(referencia);
      },
    };
    const verificacion = verificarExpediente(
      {
        ...entorno.dependencias,
        almacen: lento,
        limitesDeEvidencias: { ...LIMITES, vencimientoDeVerificacionMs: VENCIMIENTO },
      },
      usuario,
      id,
    );
    verificacion.catch(() => {});
    try {
      await candadoTomado(id);
      // Pasado el vencimiento, la verificación sigue leyendo y el candado sigue siendo suyo.
      await candadoTomado(id, VENCIMIENTO);
      await expect(verificarExpediente(entorno.dependencias, CNRT, id)).rejects.toMatchObject({
        estado: 409,
        codigo: "verificacion-en-curso",
      });
    } finally {
      ultima.abrir();
    }
    expect((await verificacion).integro).toBe(true);
    expect(await verificacionesAuditadas(id)).toHaveLength(1);
  }, 45_000);

  it("REQ-SUC-010: la auditoría de la verificación queda siempre: con más no íntegros de los que entran, resume con conteos y los primeros ids, marcada como truncada", async () => {
    const usuario = concesionarioDe("emp-aco-muchas-faltan");
    const id = await suceso(usuario);
    const FALTANTES = 3000;
    await sql`
      insert into sucesos.evidencias_del_suceso (id, suceso_id, clave, version_archivo, huella, tipo, tamano, autor,
        capturada_en, origen_de_captura, cargada_por, conservar_hasta)
      select 'evi_' || gen_random_uuid(), ${id}, 'sucesos/' || ${id} || '/perdidas/' || g, 'v1', repeat('0', 64),
        'image/png', 1, 'dispositivo:camara-12', now(), 'declarada', ${`usuario:${usuario.id}`}, '2099-12-31'
      from generate_series(1, ${FALTANTES}::int) g`.execute(entorno.db);
    const vacio: Almacen = {
      ...almacenReal(),
      async leer() {
        throw new ErrorDeDominio({ codigo: "archivo-no-encontrado", titulo: "No está", estado: 404 });
      },
    };
    const verificacion = await verificarExpediente(
      {
        ...entorno.dependencias,
        almacen: vacio,
        limitesDeEvidencias: { ...LIMITES, archivosPorVerificacion: FALTANTES, bytesPorVerificacion: FALTANTES },
      },
      usuario,
      id,
    );
    expect(verificacion.integro).toBe(false);
    expect(verificacion.evidencias).toHaveLength(FALTANTES);

    const { rows } = await sql<{ despues: string }>`
      select despues::text from auditoria.registro
      where recurso = ${`sucesos.suceso/${id}`} and accion = 'verificar-integridad'`.execute(entorno.db);
    expect(rows).toHaveLength(1);
    const despues = JSON.parse(rows[0]?.despues ?? "{}");
    expect(despues).toMatchObject({
      integro: false,
      evidencias: FALTANTES,
      versiones: 0,
      cantidadDeNoIntegras: FALTANTES,
      noIntegrasPorEstado: { faltante: FALTANTES },
      noIntegrasTruncada: true,
    });
    expect(despues.noIntegras.length).toBeGreaterThan(0);
    expect(despues.noIntegras.length).toBeLessThan(FALTANTES);
    // Los primeros, en el orden de la verificación.
    expect(despues.noIntegras.slice(0, 3)).toEqual(
      verificacion.evidencias.slice(0, 3).map(({ id: evidenciaId }) => ({ id: evidenciaId, estado: "faltante" })),
    );
  }, 30_000);

  it("REQ-SUC-010: el tope de verificaciones en curso también es por usuario: uno solo no acapara los cupos del proceso (429)", async () => {
    const usuario = concesionarioDe("emp-aco-por-usuario");
    const otraEmpresa = concesionarioDe("emp-aco-por-usuario-otra");
    const uno = await suceso(usuario);
    const dos = await suceso(usuario);
    const tres = await suceso(otraEmpresa);
    for (const [quien, id] of [
      [usuario, uno],
      [usuario, dos],
      [otraEmpresa, tres],
    ] as const) {
      await ok(cargar(quien, id), 201);
    }

    const { abierta, abrir } = compuerta();
    const leyendo = compuerta();
    const bloqueado = almacenQueCuenta({ compuerta: abierta, alEntrar: () => leyendo.abrir() });
    const limites = { ...LIMITES, verificacionesSimultaneas: 3, verificacionesPorUsuario: 1 };
    const deps: DependenciasDeSucesos = {
      ...entorno.dependencias,
      almacen: bloqueado.almacen,
      limitesDeEvidencias: limites,
    };
    const conAlmacenReal: DependenciasDeSucesos = { ...entorno.dependencias, limitesDeEvidencias: limites };
    const primera = verificarExpediente(deps, usuario, uno);
    primera.catch(() => {});
    try {
      await aTiempo(leyendo.abierta, 3000, "la primera");
      await expect(
        aTiempo(verificarExpediente(conAlmacenReal, usuario, dos), 3000, "la segunda"),
      ).rejects.toMatchObject({ estado: 429, codigo: "demasiadas-verificaciones" });
      // Otro usuario, con cupo en el proceso, sigue.
      expect((await aTiempo(verificarExpediente(conAlmacenReal, otraEmpresa, tres), 3000, "la de otro")).integro).toBe(
        true,
      );
    } finally {
      abrir();
    }
    expect((await primera).integro).toBe(true);
    expect((await verificarExpediente(conAlmacenReal, usuario, dos)).integro).toBe(true);
  }, 15_000);

  it("REQ-SUC-010: el tope de bytes cuenta cada versión de documento con archivo con el tamaño máximo de archivo: 422 sin leer", async () => {
    const usuario = concesionarioDe("emp-aco-bytes-documentos");
    const id = await suceso(usuario);
    await ok(cargar(usuario, id), 201);
    const documento = `doc_${randomUUID()}`;
    await sql`
      insert into sucesos.documentos_del_suceso (id, suceso_id, tipo, conservar_hasta, registrado_por)
      values (${documento}, ${id}, 'relevamiento', '2099-12-31', 'usuario:prueba')`.execute(entorno.db);
    await sql`
      insert into sucesos.versiones_de_documento (id, suceso_id, documento_id, numero, huella, archivo_clave,
        archivo_version, conservar_hasta, registrado_por)
      values (${`ver_${randomUUID()}`}, ${id}, ${documento}, 1, repeat('0', 64),
        ${`sucesos/${id}/documentos/${documento}.pdf`}, 'v1', '2099-12-31', 'usuario:prueba')`.execute(entorno.db);

    // Dos archivos (dentro del tope de archivos) y las evidencias suman menos que el tope de bytes, pero la versión no
    // tiene tamaño guardado y cuenta como el máximo de un archivo.
    const contador = almacenQueCuenta();
    await expect(
      verificarExpediente({ ...entorno.dependencias, almacen: contador.almacen }, usuario, id),
    ).rejects.toMatchObject({ estado: 422, codigo: "verificacion-excede-tope" });
    expect(contador.lecturas.total).toBe(0);
  });

  it("REQ-SUC-010: GET /sucesos/:id/evidencias con un despuesDe que no existe o es de otro suceso responde 400 con su código", async () => {
    const usuario = concesionarioDe("emp-aco-cursor");
    const id = await suceso(usuario);
    const otro = await suceso(usuario);
    await ok(cargar(usuario, id), 201);
    const ajena = await ok(cargar(usuario, otro, { capturadaEn: "2027-07-06T10:00:00-03:00" }), 201);

    for (const despuesDe of [ajena.id, "evi_00000000-0000-4000-8000-000000000000"]) {
      const r = await pedir(CNRT, "GET", `/sucesos/${id}/evidencias?limite=2&despuesDe=${despuesDe}`);
      expect(r.statusCode, r.body).toBe(400);
      expect(r.json().codigo).toBe("cursor-invalido");
    }
  });

  /** La fila del candado del suceso: de qué verificación es, su vencimiento tal como lo guarda la base y si ya venció. */
  const candado = async (sucesoId: string) => {
    const { rows } = await sql<{ verificacion: string; vence_en: string; vencido: boolean }>`
      select verificacion, vence_en::text as vence_en, vence_en <= now() as vencido
      from sucesos.verificaciones_del_expediente where suceso_id = ${sucesoId}`.execute(entorno.db);
    return rows[0];
  };

  /** Una verificación de `usuario` con vencimiento corto cuya primera lectura del almacén espera a `compuerta`. */
  function verificacionQueEspera(usuario: Usuario, sucesoId: string, vencimientoDeVerificacionMs: number) {
    const puede = compuerta();
    const leyendo = compuerta();
    const lenta = almacenQueCuenta({ compuerta: puede.abierta, alEntrar: () => leyendo.abrir() });
    const verificacion = verificarExpediente(
      {
        ...entorno.dependencias,
        almacen: lenta.almacen,
        limitesDeEvidencias: { ...LIMITES, vencimientoDeVerificacionMs },
      },
      usuario,
      sucesoId,
    );
    verificacion.catch(() => {});
    return { verificacion, lecturas: lenta.lecturas, leyendo: leyendo.abierta, seguir: puede.abrir };
  }

  it("REQ-SUC-010: una verificación que perdió el candado entre dos lecturas (otra lo retomó) no lo renueva: 409 verificacion-vencida sin leer el archivo siguiente ni tocar el vencimiento de la otra", async () => {
    const usuario = concesionarioDe("emp-aco-renovar-ajeno");
    const id = await suceso(usuario);
    await ok(cargar(usuario, id), 201);
    await ok(cargar(usuario, id), 201);

    const a = verificacionQueEspera(usuario, id, 300);
    const b = compuerta();
    try {
      await aTiempo(a.leyendo, 3000, "la primera");
      // El candado de la primera vence mientras lee el primer archivo, y otra verificación lo retoma.
      await esperar(450);
      const bLeyendo = compuerta();
      const lentaB = almacenQueCuenta({ compuerta: b.abierta, alEntrar: () => bLeyendo.abrir() });
      const segunda = verificarExpediente({ ...entorno.dependencias, almacen: lentaB.almacen }, CNRT, id);
      segunda.catch(() => {});
      await aTiempo(bLeyendo.abierta, 3000, "la segunda");
      const deLaSegunda = await candado(id);
      expect(deLaSegunda?.vencido).toBe(false);

      // La primera termina el primer archivo y, antes del segundo, intenta renovar un candado que ya no es suyo.
      a.seguir();
      await expect(a.verificacion).rejects.toMatchObject({ estado: 409, codigo: "verificacion-vencida" });
      expect(a.lecturas.total).toBe(1);
      expect(await candado(id)).toEqual(deLaSegunda);

      b.abrir();
      expect((await segunda).integro).toBe(true);
    } finally {
      a.seguir();
      b.abrir();
    }
    expect(await verificacionesAuditadas(id)).toEqual([
      expect.objectContaining({ actor: expect.stringMatching(/cnrt/i) }),
    ]);
  }, 15_000);

  it("REQ-SUC-010: una verificación cuyo candado venció sin que nadie lo retome no lo renueva antes del archivo siguiente: 409 verificacion-vencida, sin leerlo ni auditar", async () => {
    const usuario = concesionarioDe("emp-aco-renovar-vencido");
    const id = await suceso(usuario);
    await ok(cargar(usuario, id), 201);
    await ok(cargar(usuario, id), 201);

    const a = verificacionQueEspera(usuario, id, 300);
    try {
      await aTiempo(a.leyendo, 3000, "la verificación");
      await esperar(450);
      expect((await candado(id))?.vencido).toBe(true);
      a.seguir();
      await expect(a.verificacion).rejects.toMatchObject({ estado: 409, codigo: "verificacion-vencida" });
    } finally {
      a.seguir();
    }
    expect(a.lecturas.total).toBe(1);
    expect((await candado(id))?.vencido).toBe(true);
    expect(await verificacionesAuditadas(id)).toHaveLength(0);
  }, 15_000);

  it("REQ-SUC-010: una verificación cuyo candado venció sin que nadie lo retome mientras leía el último archivo no audita: 409 verificacion-vencida", async () => {
    const usuario = concesionarioDe("emp-aco-vencido-al-final");
    const id = await suceso(usuario);
    await ok(cargar(usuario, id), 201);

    const a = verificacionQueEspera(usuario, id, 300);
    try {
      await aTiempo(a.leyendo, 3000, "la verificación");
      await esperar(450);
      a.seguir();
      await expect(a.verificacion).rejects.toMatchObject({ estado: 409, codigo: "verificacion-vencida" });
    } finally {
      a.seguir();
    }
    expect(a.lecturas.total).toBe(1);
    expect((await candado(id))?.vencido).toBe(true);
    expect(await verificacionesAuditadas(id)).toHaveLength(0);
  }, 15_000);
});

describe("medidas sin carreras ni datos de más", () => {
  const medida = async (usuario: Usuario, sucesoId: string, cambios: Record<string, unknown> = {}) =>
    ok(
      pedir(usuario, "POST", `/sucesos/${sucesoId}/medidas`, {
        origen: "jst",
        descripcion: "Reemplazar la lámpara de la señal 14",
        responsable: "jefe_via_y_obras",
        vence: "2027-07-07",
        ...cambios,
      }),
      201,
    );

  it("REQ-SUC-013: una medida cumplida entre la lectura y el aviso no avisa: el aviso la bloquea y vuelve a comprobarla", async () => {
    const usuario = concesionarioDe("emp-aco-carrera");
    const id = await suceso(usuario);
    const vencida = await medida(usuario, id);
    await ok(
      pedir(usuario, "POST", `/sucesos/medidas/${vencida.id}/evidencias`, {
        archivo: { tipo: "image/png", contenido: base64(archivo()) },
        capturadaEn: "2027-07-07T09:00:00-03:00",
      }),
      201,
    );

    // Otra transacción la cumple y todavía no confirmó: el aviso la lee pendiente.
    const cliente = await entorno.base.pool.connect();
    try {
      await cliente.query("begin");
      await cliente.query(
        `update sucesos.medidas_del_suceso set estado = 'cumplida', cumplida_en = $2, version = version + 1
         where id = $1`,
        [vencida.id, "2027-07-07T10:00:00-03:00"],
      );
      const aviso = avisarMedidasVencidas(entorno.dependencias);
      // Espera a que el aviso quede bloqueado en la medida (o un rato, si no la bloquea).
      for (let i = 0; i < 100; i++) {
        const { rows } = await entorno.base.pool.query<{ n: number }>(
          `select count(*)::int as n from pg_stat_activity
           where datname = current_database() and wait_event_type = 'Lock' and query ilike '%for update%'`,
        );
        if ((rows[0]?.n ?? 0) > 0) break;
        await new Promise((resolver) => setTimeout(resolver, 50));
      }
      await cliente.query("commit");
      const avisadas = await aviso;
      expect(avisadas.map((a) => a.medidaId)).not.toContain(vencida.id);
    } finally {
      cliente.release();
    }

    expect(await entorno.eventos("sucesos.alerta-de-medida", "medidaId", vencida.id)).toEqual([]);
    const leida = await ok(pedir(usuario, "GET", `/sucesos/medidas/${vencida.id}`));
    expect(leida).toMatchObject({ estado: "cumplida", alertadaEn: null });
  });

  it("REQ-SUC-013: GET /sucesos/medidas?vencidas=false devuelve solo las que no están vencidas sin cumplir", async () => {
    const usuario = concesionarioDe("emp-aco-no-vencidas");
    const id = await suceso(usuario);
    const vencida = await medida(usuario, id, { vence: "2027-07-07" });
    const alDia = await medida(usuario, id, { vence: "2027-07-08" });
    const futura = await medida(usuario, id, { vence: "2027-09-01" });

    const noVencidas = await ok(pedir(usuario, "GET", "/sucesos/medidas?vencidas=false"));
    expect(noVencidas.medidas.map((m: { id: string }) => m.id).sort()).toEqual([alDia.id, futura.id].sort());
    const vencidas = await ok(pedir(usuario, "GET", "/sucesos/medidas?vencidas=true"));
    expect(vencidas.medidas.map((m: { id: string }) => m.id)).toEqual([vencida.id]);
    const todas = await ok(pedir(usuario, "GET", "/sucesos/medidas"));
    expect(todas.medidas).toHaveLength(3);
  });

  it("REQ-SUC-013: el responsable sale en los eventos de medidas solo si es un cargo del catálogo, nunca un nombre", async () => {
    const usuario = concesionarioDe("emp-aco-responsable");
    const id = await suceso(usuario);
    const conNombre = await medida(usuario, id, { responsable: "Ing. Marta Sosa" });
    const conCargo = await medida(usuario, id, { responsable: "jefe_via_y_obras" });
    expect(conNombre.responsable).toBe("Ing. Marta Sosa");

    const [registradaConNombre] = await entorno.eventos("sucesos.medida-registrada", "medidaId", conNombre.id);
    expect(registradaConNombre).toBeDefined();
    expect(registradaConNombre).not.toHaveProperty("responsable");
    expect(await entorno.eventos("sucesos.medida-registrada", "medidaId", conCargo.id)).toEqual([
      expect.objectContaining({ medidaId: conCargo.id, responsable: "jefe_via_y_obras" }),
    ]);

    await avisarMedidasVencidas(entorno.dependencias);
    const [alertaConNombre] = await entorno.eventos("sucesos.alerta-de-medida", "medidaId", conNombre.id);
    expect(alertaConNombre).toMatchObject({ medidaId: conNombre.id, vence: "2027-07-07" });
    expect(alertaConNombre).not.toHaveProperty("responsable");
    expect(await entorno.eventos("sucesos.alerta-de-medida", "medidaId", conCargo.id)).toEqual([
      expect.objectContaining({ responsable: "jefe_via_y_obras" }),
    ]);
    // Ni el evento ni la auditoría de la alerta llevan el nombre.
    const { rows } = await sql<{ fila: string }>`
      select row_to_json(r)::text as fila from auditoria.registro r
      where recurso like 'sucesos.alerta-de-medida/%' and despues->>'medidaId' = ${conNombre.id}`.execute(entorno.db);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.fila).not.toContain("Marta Sosa");
    const { rows: eventos } = await sql<{ datos: string }>`
      select datos::text from eventos.outbox where datos->>'medidaId' = ${conNombre.id}`.execute(entorno.db);
    for (const { datos } of eventos) expect(datos).not.toContain("Marta Sosa");
  });
});
