import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CODIGO_ROL_RESERVADO_NO_HABILITADO, crearClienteHttp, type Pedir } from "../http.ts";
import type { UsuarioWeb } from "../sesion/usuario.ts";
import {
  type ColaSinConexion,
  crearColaSinConexion,
  type DescriptorDeEscritura,
  ErrorDeCola,
  NOMBRE_DE_LA_BASE,
} from "./cola.ts";

const cuadrilla: UsuarioWeb = {
  id: "sub-cuadrilla",
  nombre: "Cuadrilla C3",
  empresa: "concesionaria",
  roles: ["concesionario"],
};
const otraCuadrilla: UsuarioWeb = {
  id: "sub-otra",
  nombre: "Cuadrilla C14",
  empresa: "concesionaria",
  roles: ["concesionario"],
};
/** Mismo `sub` en otra empresa (otro realm o un subcontratista con el mismo id): tampoco es quien capturó. */
const mismoSubOtraEmpresa: UsuarioWeb = { ...cuadrilla, empresa: "subcontratista-c3" };

const punto = (n: number, extra: Partial<DescriptorDeEscritura> = {}): DescriptorDeEscritura => ({
  ruta: "/api/ambiente/puntos",
  metodo: "POST",
  cuerpo: { ramal: "C3", km: 12 + n / 10, nota: `punto ${n}` },
  descripcion: `Punto ${n}`,
  sinConexion: true,
  ...extra,
});

type Llamada = { ruta: string; metodo: string; cuerpo: string | null; encabezados: Record<string, string> };

/** Un `pedir` de prueba: responde según el cuerpo y anota cada llamada con sus encabezados. */
function api(responder: (cuerpo: string | null, n: number) => Response | Error) {
  const llamadas: Llamada[] = [];
  const pedir: Pedir = async (ruta, init) => {
    const cuerpo = (init?.body as string | undefined) ?? null;
    llamadas.push({
      ruta,
      metodo: init?.method ?? "GET",
      cuerpo,
      encabezados: Object.fromEntries(new Headers(init?.headers).entries()),
    });
    const respuesta = responder(cuerpo, llamadas.length);
    if (respuesta instanceof Error) throw respuesta;
    return respuesta;
  };
  return { pedir, llamadas };
}

const ok = () => new Response(null, { status: 201 });
const sinRed = () => new TypeError("Failed to fetch");

let colas: ColaSinConexion[] = [];
function nuevaCola(fabrica = new IDBFactory()) {
  const cola = crearColaSinConexion({ indexedDB: fabrica });
  colas.push(cola);
  return { cola, fabrica };
}
afterEach(() => {
  for (const cola of colas) cola.cerrar();
  colas = [];
});

/** Lo que quedó escrito en IndexedDB, leído por fuera de la cola: lo que vería quien abra el almacenamiento. */
async function leerCrudo(fabrica: IDBFactory): Promise<unknown[]> {
  const base = await new Promise<IDBDatabase>((resolver, rechazar) => {
    const pedido = fabrica.open(NOMBRE_DE_LA_BASE);
    pedido.onsuccess = () => resolver(pedido.result);
    pedido.onerror = () => rechazar(pedido.error);
  });
  try {
    const almacenes = [...base.objectStoreNames];
    const filas: unknown[] = [];
    for (const nombre of almacenes) {
      const todas = await new Promise<unknown[]>((resolver, rechazar) => {
        const pedido = base.transaction(nombre, "readonly").objectStore(nombre).getAll();
        pedido.onsuccess = () => resolver(pedido.result);
        pedido.onerror = () => rechazar(pedido.error);
      });
      filas.push(...todas);
    }
    return filas;
  } finally {
    base.close();
  }
}

describe("cola sin conexión: guardar", () => {
  it("guarda el pedido en IndexedDB con una clave de idempotencia, quién lo capturó y en qué orden", async () => {
    const { cola, fabrica } = nuevaCola();
    const primera = await cola.encolar(punto(1), cuadrilla);
    const segunda = await cola.encolar(punto(2), cuadrilla);

    expect(primera.clave).toMatch(/^[0-9a-f-]{36}$/);
    expect(segunda.clave).not.toBe(primera.clave);
    expect(segunda.orden).toBeGreaterThan(primera.orden);
    expect(primera).toMatchObject({
      ruta: "/api/ambiente/puntos",
      metodo: "POST",
      cuerpo: JSON.stringify({ ramal: "C3", km: 12.1, nota: "punto 1" }),
      descripcion: "Punto 1",
      sub: "sub-cuadrilla",
      empresa: "concesionaria",
      estado: "pendiente",
      intentos: 0,
      rechazo: null,
    });
    // Sobrevive a la pestaña: otra instancia de la cola sobre la misma base la ve.
    const { cola: reabierta } = nuevaCola(fabrica);
    expect((await reabierta.entradasDe(cuadrilla)).map((e) => e.descripcion)).toEqual(["Punto 1", "Punto 2"]);
  });

  it("la cola es opt-in: un pedido cuyo descriptor no declara sinConexion: true no se encola", async () => {
    const { cola, fabrica } = nuevaCola();
    const { sinConexion: _, ...sinMarca } = punto(1);
    await expect(cola.encolar(sinMarca, cuadrilla)).rejects.toBeInstanceOf(ErrorDeCola);
    // Un `true` que no es booleano (un formulario que copió su estado) tampoco cuenta.
    await expect(cola.encolar({ ...sinMarca, sinConexion: "true" as unknown as boolean }, cuadrilla)).rejects.toThrow(
      /sinConexion: true/,
    );
    await expect(cola.encolar({ ...sinMarca, sinConexion: false }, cuadrilla)).rejects.toThrow(ErrorDeCola);
    expect(await cola.entradasDe(cuadrilla)).toEqual([]);
    expect(await leerCrudo(fabrica)).toEqual([]);
  });

  it("nunca guarda el token: lo guardado no tiene encabezados ni el token, y encolar no lo pide", async () => {
    const { cola, fabrica } = nuevaCola();
    const token = vi.fn(() => "eyJ-token-secreto");
    const pedir = crearClienteHttp({ token, renovar: async () => false, alVencer: () => {}, fetch: async () => ok() });
    await cola.encolar(punto(1), cuadrilla);
    // Ni siquiera un descriptor que trae encabezados de más los lleva a la cola.
    await cola.encolar({ ...punto(2), encabezados: { authorization: "Bearer eyJ-token-secreto" } } as never, cuadrilla);
    expect(token).not.toHaveBeenCalled();

    const crudo = await leerCrudo(fabrica);
    expect(crudo).toHaveLength(2);
    const texto = JSON.stringify(crudo);
    expect(texto).not.toContain("eyJ-token-secreto");
    expect(texto.toLowerCase()).not.toMatch(/authorization|bearer|"token"|encabezados|headers/);

    // El token se pide recién al enviar.
    await cola.enviarPendientes({ usuario: () => cuadrilla, pedir });
    expect(token).toHaveBeenCalled();
  });

  it("sin sesión no captura, y solo acepta escrituras a la API de este sitio", async () => {
    const { cola } = nuevaCola();
    await expect(cola.encolar(punto(1), null)).rejects.toThrow(/sin sesión/i);
    for (const ruta of ["https://otro.example/api/x", "//otro.example/api/x", "/apis/x", "api/x", "/api/../x"]) {
      await expect(cola.encolar(punto(1, { ruta }), cuadrilla), ruta).rejects.toThrow(ErrorDeCola);
    }
    await expect(cola.encolar(punto(1, { metodo: "GET" as never }), cuadrilla)).rejects.toThrow(/método/);
    await expect(cola.encolar(punto(1, { descripcion: "  " }), cuadrilla)).rejects.toThrow(/descripción/);
    // Un cuerpo que no se puede pasar a JSON no se guarda a medias.
    const circular: Record<string, unknown> = {};
    circular.yo = circular;
    await expect(cola.encolar(punto(1, { cuerpo: circular }), cuadrilla)).rejects.toThrow();
    expect(await cola.entradasDe(cuadrilla)).toEqual([]);
  });

  it("acepta una clave de idempotencia propia (la de un envío que se cortó) y un pedido sin cuerpo", async () => {
    const { cola } = nuevaCola();
    const entrada = await cola.encolar(
      { ruta: "/api/ambiente/puntos/7", metodo: "DELETE", descripcion: "Baja del punto 7", sinConexion: true },
      cuadrilla,
      { clave: "clave-del-envio-cortado" },
    );
    expect(entrada).toMatchObject({ clave: "clave-del-envio-cortado", cuerpo: null });
    // La misma clave dos veces es el mismo pedido: no se guarda dos veces.
    await expect(cola.encolar(punto(1), cuadrilla, { clave: "clave-del-envio-cortado" })).rejects.toThrow();
    expect(await cola.entradasDe(cuadrilla)).toHaveLength(1);
  });
});

describe("cola sin conexión: enviar al volver la conexión", () => {
  it("envía en orden con la clave de idempotencia y el token del momento, y vacía lo enviado", async () => {
    const { cola } = nuevaCola();
    const a = await cola.encolar(punto(1), cuadrilla);
    const b = await cola.encolar(punto(2), cuadrilla);
    const c = await cola.encolar(punto(3, { metodo: "PATCH", ruta: "/api/ambiente/puntos/9" }), cuadrilla);
    // El token es el de la sesión al momento de enviar (renovado desde que se capturó).
    const tokenVigente = "token-al-enviar";
    const llamadas: { autorizacion: string | null; clave: string | null; tipo: string | null; cuerpo: unknown }[] = [];
    const pedir = crearClienteHttp({
      token: () => tokenVigente,
      renovar: async () => false,
      alVencer: () => {},
      fetch: async (_ruta, init) => {
        const h = new Headers(init?.headers);
        llamadas.push({
          autorizacion: h.get("authorization"),
          clave: h.get("idempotency-key"),
          tipo: h.get("content-type"),
          cuerpo: init?.body ?? null,
        });
        return ok();
      },
    });

    const resultado = await cola.enviarPendientes({ usuario: () => cuadrilla, pedir });

    expect(resultado).toEqual({ enviados: 3, rechazados: 0, pendientes: 0, detenido: null });
    expect(llamadas.map((l) => l.clave)).toEqual([a.clave, b.clave, c.clave]);
    expect(llamadas.every((l) => l.autorizacion === "Bearer token-al-enviar")).toBe(true);
    expect(llamadas[0]).toMatchObject({ tipo: "application/json", cuerpo: a.cuerpo });
    expect(await cola.entradasDe(cuadrilla)).toEqual([]);
  });

  it("sin red se detiene, conserva todo en orden y cuenta el intento; al volver envía desde el primero", async () => {
    const { cola } = nuevaCola();
    await cola.encolar(punto(1), cuadrilla);
    await cola.encolar(punto(2), cuadrilla);

    const caida = api(() => sinRed());
    expect(await cola.enviarPendientes({ usuario: () => cuadrilla, pedir: caida.pedir })).toEqual({
      enviados: 0,
      rechazados: 0,
      pendientes: 2,
      detenido: "sin-conexion",
    });
    expect(caida.llamadas).toHaveLength(1);
    const [primera] = await cola.entradasDe(cuadrilla);
    expect(primera?.intentos).toBe(1);
    expect(primera?.ultimoIntentoEn).not.toBeNull();

    const vuelta = api(() => ok());
    await cola.enviarPendientes({ usuario: () => cuadrilla, pedir: vuelta.pedir });
    expect(vuelta.llamadas.map((l) => JSON.parse(l.cuerpo ?? "{}").nota)).toEqual(["punto 1", "punto 2"]);
  });

  it("un rechazo definitivo queda visible con su motivo y no bloquea al resto", async () => {
    const { cola } = nuevaCola();
    await cola.encolar(punto(1), cuadrilla);
    await cola.encolar(punto(2), cuadrilla);
    await cola.encolar(punto(3), cuadrilla);
    const { pedir, llamadas } = api((cuerpo) =>
      cuerpo?.includes("punto 2")
        ? Response.json(
            {
              type: "about:blank",
              title: "Datos inválidos",
              status: 422,
              detail: "El km 12,2 está fuera del ramal C3",
            },
            { status: 422, headers: { "content-type": "application/problem+json" } },
          )
        : ok(),
    );

    const resultado = await cola.enviarPendientes({ usuario: () => cuadrilla, pedir });

    expect(resultado).toEqual({ enviados: 2, rechazados: 1, pendientes: 0, detenido: null });
    expect(llamadas).toHaveLength(3);
    const quedan = await cola.entradasDe(cuadrilla);
    expect(quedan).toHaveLength(1);
    expect(quedan[0]).toMatchObject({
      descripcion: "Punto 2",
      estado: "rechazado",
      rechazo: { estado: 422, mensaje: "El km 12,2 está fuera del ramal C3" },
    });

    // Un rechazado no se reintenta solo: espera a que quien lo capturó lo vea y lo descarte.
    const otra = api(() => ok());
    expect(await cola.enviarPendientes({ usuario: () => cuadrilla, pedir: otra.pedir })).toMatchObject({ enviados: 0 });
    expect(otra.llamadas).toEqual([]);
  });

  it("el motivo del rechazo sale del problem+json; si no hay, uno con el código", async () => {
    const { cola } = nuevaCola();
    await cola.encolar(punto(1), cuadrilla);
    await cola.encolar(punto(2), cuadrilla);
    await cola.encolar(punto(3), cuadrilla);
    const respuestas = [
      Response.json({ title: "Prohibido" }, { status: 403 }),
      new Response("<html>no</html>", { status: 404 }),
      new Response("x".repeat(2000), { status: 400, headers: { "content-type": "text/plain" } }),
    ];
    const { pedir } = api((_c, n) => respuestas[n - 1] ?? ok());
    await cola.enviarPendientes({ usuario: () => cuadrilla, pedir });
    expect((await cola.entradasDe(cuadrilla)).map((e) => e.rechazo)).toEqual([
      { estado: 403, mensaje: "Prohibido" },
      { estado: 404, mensaje: "La API rechazó el pedido (404)" },
      { estado: 400, mensaje: "La API rechazó el pedido (400)" },
    ]);
  });

  it("un error pasajero del servidor (5xx, 429, 408) no es un rechazo: se detiene y lo reintenta después en orden", async () => {
    for (const estado of [500, 503, 429, 408]) {
      const { cola } = nuevaCola();
      await cola.encolar(punto(1), cuadrilla);
      await cola.encolar(punto(2), cuadrilla);
      const { pedir, llamadas } = api(() => new Response(null, { status: estado }));
      expect(await cola.enviarPendientes({ usuario: () => cuadrilla, pedir }), String(estado)).toEqual({
        enviados: 0,
        rechazados: 0,
        pendientes: 2,
        detenido: "servidor",
      });
      expect(llamadas, String(estado)).toHaveLength(1);
      expect((await cola.entradasDe(cuadrilla)).map((e) => e.estado)).toEqual(["pendiente", "pendiente"]);
    }
  });

  it("con la sesión vencida (401 después de intentar renovar) se detiene y no rechaza nada", async () => {
    const { cola } = nuevaCola();
    await cola.encolar(punto(1), cuadrilla);
    const { pedir } = api(() => new Response(null, { status: 401 }));
    expect(await cola.enviarPendientes({ usuario: () => cuadrilla, pedir })).toEqual({
      enviados: 0,
      rechazados: 0,
      pendientes: 1,
      detenido: "sesion-vencida",
    });
    expect((await cola.entradasDe(cuadrilla))[0]?.estado).toBe("pendiente");
  });

  it("con un rol reservado no habilitado (403 rol-reservado-no-habilitado) se detiene y retiene todo pendiente", async () => {
    const { cola } = nuevaCola();
    await cola.encolar(punto(1), cuadrilla);
    await cola.encolar(punto(2), cuadrilla);
    const { pedir, llamadas } = api(
      () =>
        new Response(JSON.stringify({ status: 403, codigo: CODIGO_ROL_RESERVADO_NO_HABILITADO }), {
          status: 403,
          headers: { "content-type": "application/problem+json" },
        }),
    );
    expect(await cola.enviarPendientes({ usuario: () => cuadrilla, pedir })).toEqual({
      enviados: 0,
      rechazados: 0,
      pendientes: 2,
      detenido: "rol-reservado-no-habilitado",
    });
    expect(llamadas).toHaveLength(1);
    const entradas = await cola.entradasDe(cuadrilla);
    expect(entradas.map((e) => [e.estado, e.rechazo, e.intentos])).toEqual([
      ["pendiente", null, 1],
      ["pendiente", null, 0],
    ]);

    // Cuando corrigen la asignación de roles, lo retenido sale en orden.
    const vuelta = api(() => ok());
    expect(await cola.enviarPendientes({ usuario: () => cuadrilla, pedir: vuelta.pedir })).toMatchObject({
      enviados: 2,
      pendientes: 0,
      detenido: null,
    });
  });

  it("un 403 con otro código sí es un rechazo definitivo y no frena al resto", async () => {
    const { cola } = nuevaCola();
    await cola.encolar(punto(1), cuadrilla);
    await cola.encolar(punto(2), cuadrilla);
    const { pedir } = api((_, n) =>
      n === 1
        ? new Response(JSON.stringify({ status: 403, codigo: "sin-permiso", detail: "No podés cargar en C3" }), {
            status: 403,
          })
        : ok(),
    );
    expect(await cola.enviarPendientes({ usuario: () => cuadrilla, pedir })).toEqual({
      enviados: 1,
      rechazados: 1,
      pendientes: 0,
      detenido: null,
    });
    const [rechazada] = await cola.entradasDe(cuadrilla);
    expect(rechazada).toMatchObject({
      estado: "rechazado",
      rechazo: { estado: 403, mensaje: "No podés cargar en C3" },
    });
  });

  it("dos envíos a la vez no mandan dos veces el mismo pedido", async () => {
    const { cola } = nuevaCola();
    await cola.encolar(punto(1), cuadrilla);
    await cola.encolar(punto(2), cuadrilla);
    const { pedir, llamadas } = api(() => ok());
    const [uno, dos] = await Promise.all([
      cola.enviarPendientes({ usuario: () => cuadrilla, pedir }),
      cola.enviarPendientes({ usuario: () => cuadrilla, pedir }),
    ]);
    expect(llamadas).toHaveLength(2);
    expect(uno.enviados + dos.enviados).toBe(2);
  });

  it("sin sesión no envía nada", async () => {
    const { cola } = nuevaCola();
    await cola.encolar(punto(1), cuadrilla);
    const { pedir, llamadas } = api(() => ok());
    expect(await cola.enviarPendientes({ usuario: () => null, pedir })).toEqual({
      enviados: 0,
      rechazados: 0,
      pendientes: 0,
      detenido: null,
    });
    expect(llamadas).toEqual([]);
  });
});

describe("cola sin conexión: atada a quien capturó (teléfono de campo compartido)", () => {
  it("con la cola llena se cambia de usuario y no se envía nada ajeno: queda retenido y solo lo ve quien lo capturó", async () => {
    const { cola } = nuevaCola();
    await cola.encolar(punto(1), cuadrilla);
    await cola.encolar(punto(2), cuadrilla);
    await cola.encolar(punto(3), otraCuadrilla);

    for (const usuario of [otraCuadrilla, mismoSubOtraEmpresa]) {
      const { pedir, llamadas } = api(() => ok());
      await cola.enviarPendientes({ usuario: () => usuario, pedir });
      expect(llamadas.every((l) => !l.cuerpo?.includes("punto 1") && !l.cuerpo?.includes("punto 2"))).toBe(true);
    }
    // Ni la otra cuadrilla ni el mismo sub de otra empresa ven lo de la primera.
    expect(await cola.entradasDe(otraCuadrilla)).toEqual([]);
    expect(await cola.entradasDe(mismoSubOtraEmpresa)).toEqual([]);
    expect((await cola.entradasDe(cuadrilla)).map((e) => e.descripcion)).toEqual(["Punto 1", "Punto 2"]);

    // Cuando vuelve quien capturó, se envía lo suyo.
    const { pedir, llamadas } = api(() => ok());
    await cola.enviarPendientes({ usuario: () => cuadrilla, pedir });
    expect(llamadas).toHaveLength(2);
  });

  it("si la sesión cambia en medio del envío, se detiene antes del primer pedido ajeno", async () => {
    const { cola } = nuevaCola();
    await cola.encolar(punto(1), cuadrilla);
    await cola.encolar(punto(2), cuadrilla);
    let actual: UsuarioWeb | null = cuadrilla;
    const { pedir, llamadas } = api(() => {
      actual = otraCuadrilla;
      return ok();
    });
    const resultado = await cola.enviarPendientes({ usuario: () => actual, pedir });
    expect(llamadas).toHaveLength(1);
    expect(resultado).toMatchObject({ enviados: 1, detenido: "cambio-de-sesion" });
    expect((await cola.entradasDe(cuadrilla)).map((e) => e.descripcion)).toEqual(["Punto 2"]);
  });

  it("descartar: solo quien capturó descarta lo suyo, de a uno o todo", async () => {
    const { cola } = nuevaCola();
    const uno = await cola.encolar(punto(1), cuadrilla);
    await cola.encolar(punto(2), cuadrilla);
    const ajeno = await cola.encolar(punto(3), otraCuadrilla);

    expect(await cola.descartar(ajeno.clave, cuadrilla)).toBe(false);
    expect(await cola.descartar("no-existe", cuadrilla)).toBe(false);
    expect(await cola.descartar(uno.clave, null)).toBe(false);
    expect(await cola.descartar(uno.clave, cuadrilla)).toBe(true);
    expect((await cola.entradasDe(cuadrilla)).map((e) => e.descripcion)).toEqual(["Punto 2"]);

    expect(await cola.descartarDe(null)).toBe(0);
    expect(await cola.descartarDe(cuadrilla)).toBe(1);
    expect(await cola.entradasDe(cuadrilla)).toEqual([]);
    expect((await cola.entradasDe(otraCuadrilla)).map((e) => e.descripcion)).toEqual(["Punto 3"]);
  });
});

describe("cola sin conexión: avisos", () => {
  it("avisa a los suscriptos cuando cambia lo guardado y deja de avisar al desuscribirse", async () => {
    const { cola } = nuevaCola();
    const oyente = vi.fn();
    const desuscribir = cola.suscribir(oyente);
    const entrada = await cola.encolar(punto(1), cuadrilla);
    expect(oyente).toHaveBeenCalledTimes(1);
    await cola.enviarPendientes({ usuario: () => cuadrilla, pedir: api(() => sinRed()).pedir });
    expect(oyente).toHaveBeenCalledTimes(2);
    await cola.descartar(entrada.clave, cuadrilla);
    expect(oyente).toHaveBeenCalledTimes(3);
    desuscribir();
    await cola.encolar(punto(2), cuadrilla);
    expect(oyente).toHaveBeenCalledTimes(3);
  });

  it("si la base no abre, falla ese pedido y el siguiente vuelve a intentar abrirla", async () => {
    const fabrica = new IDBFactory();
    // Una versión más nueva de la base (otra pestaña con una app más nueva) hace fallar la apertura.
    await new Promise<void>((resolver) => {
      const pedido = fabrica.open(NOMBRE_DE_LA_BASE, 99);
      pedido.onsuccess = () => {
        pedido.result.close();
        resolver();
      };
    });
    const { cola } = nuevaCola(fabrica);
    await expect(cola.entradasDe(cuadrilla)).rejects.toBeDefined();
    await new Promise<void>((resolver) => {
      fabrica.deleteDatabase(NOMBRE_DE_LA_BASE).onsuccess = () => resolver();
    });
    expect(await cola.entradasDe(cuadrilla)).toEqual([]);
  });

  it("sin IndexedDB en el navegador la cola falla con un error claro, no en silencio", async () => {
    const cola = crearColaSinConexion({ indexedDB: undefined });
    const original = globalThis.indexedDB;
    // @ts-expect-error: node no tiene IndexedDB; se borra por si otro test lo instaló.
    delete globalThis.indexedDB;
    try {
      await expect(cola.encolar(punto(1), cuadrilla)).rejects.toThrow(/IndexedDB/);
    } finally {
      if (original) globalThis.indexedDB = original;
      cola.cerrar();
    }
  });
});
