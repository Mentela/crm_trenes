// Avisos para quien opera el sistema (ADR 0024 y sus enmiendas; T1-570), con las credenciales con que atienden el worker
// (crm_worker) y la API (crm_app), y el `auditar` real de @crm/auditoria.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abiertosDelDisco, dejarAviso, listarAvisos } from "./avisos.ts";
import {
  ABIERTO,
  auditado,
  cerrarAMano,
  crearEntorno,
  dejar,
  despues,
  type EntornoDeOperacion,
  filas,
  resolver,
  resto,
} from "./entorno.test-utils.ts";

let entorno: EntornoDeOperacion;
beforeAll(async () => {
  entorno = await crearEntorno();
});
afterAll(() => entorno?.cerrar());

describe("un aviso abierto por problema (ADR 0024, punto 3)", () => {
  it("el primero queda abierto con la máquina, la ruta y el código, y se audita sin la máquina ni la ruta", async () => {
    const disco = "disco-primero";
    const { id, nuevo } = await dejar(entorno.worker, { disco });

    expect(nuevo).toBe(true);
    expect(await filas(entorno, disco)).toEqual([
      {
        id,
        tipo: "resto-de-exportacion-sin-borrar",
        disco,
        maquina: "maquina-secreta-1",
        ruta: "/tmp/ruta-secreta/crm-exportacion-abc",
        codigo: "EACCES",
        desde: ABIERTO,
        ultima_revision: ABIERTO,
        resuelto_en: null,
        resolucion: null,
        cerrado_por: null,
      },
    ]);
    expect(await auditado(entorno, id)).toEqual([
      {
        actor: "sistema:operacion",
        accion: "abrir",
        antes: null,
        despues: { tipo: "resto-de-exportacion-sin-borrar" },
      },
    ]);
  });

  it("verlo otra vez, también después de reiniciar, solo actualiza la última revisión y no se audita", async () => {
    const disco = "disco-otra-vez";
    const primero = await dejar(entorno.worker, { disco });
    // Un worker que reinicia es otra conexión sin memoria: acá, otra llamada que solo sabe lo que ve en el disco.
    const segundo = await dejar(entorno.worker, { disco, ahora: despues(30), codigo: "EBUSY" });

    expect(segundo).toEqual({ id: primero.id, nuevo: false });
    const todas = await filas(entorno, disco);
    expect(todas).toHaveLength(1);
    expect(todas[0]).toMatchObject({ desde: ABIERTO, ultima_revision: despues(30), codigo: "EACCES" });
    expect(await auditado(entorno, primero.id)).toHaveLength(1);
  });

  it("la última revisión no retrocede si el reloj de la máquina se atrasa", async () => {
    const disco = "disco-reloj";
    await dejar(entorno.worker, { disco, ahora: despues(30) });
    await dejar(entorno.worker, { disco, ahora: ABIERTO });
    expect((await filas(entorno, disco))[0]).toMatchObject({ ultima_revision: despues(30) });
  });

  it("dos vueltas a la vez dejan un solo aviso", async () => {
    const disco = "disco-a-la-vez";
    const dejados = await Promise.all([1, 2, 3, 4].map(() => dejar(entorno.worker, { disco })));
    expect(new Set(dejados.map((d) => d.id)).size).toBe(1);
    expect(dejados.filter((d) => d.nuevo)).toHaveLength(1);
    expect(await filas(entorno, disco)).toHaveLength(1);
  });

  it("otra ruta u otro tipo en el mismo disco son otros problemas", async () => {
    const disco = "disco-varios";
    await dejar(entorno.worker, { disco });
    await dejar(entorno.worker, { disco, ruta: "/tmp/ruta-secreta/crm-exportacion-xyz" });
    await dejar(entorno.worker, { disco, tipo: "carpeta-de-exportacion-ilegible" });
    expect(await filas(entorno, disco)).toHaveLength(3);
  });

  it("un código que no es de sistema no se guarda: podría ser el mensaje del error", async () => {
    const disco = "disco-codigo";
    await dejar(entorno.worker, { disco, codigo: "no se pudo borrar causas de Juan Pérez" });
    expect((await filas(entorno, disco))[0]?.codigo).toBe("SIN_CODIGO");
  });

  it("si la auditoría falla, no queda el aviso", async () => {
    const disco = "disco-sin-auditoria";
    await expect(
      dejarAviso(entorno.worker, resto({ disco }), async () => {
        throw new Error("sin auditoría");
      }),
    ).rejects.toThrow("sin auditoría");
    expect(await filas(entorno, disco)).toEqual([]);
  });
});

describe("dar por resuelto (ADR 0024, punto 4 y enmienda 2)", () => {
  it("lo cierra el worker del mismo disco, una sola vez, y queda auditado sin la máquina ni la ruta", async () => {
    const disco = "disco-resuelto";
    const { id } = await dejar(entorno.worker, { disco });

    expect(await resolver(entorno.worker, { disco })).toBe(true);
    expect(await resolver(entorno.worker, { disco, ahora: despues(90) })).toBe(false);

    expect(await filas(entorno, disco)).toEqual([
      expect.objectContaining({ id, resuelto_en: despues(30), resolucion: "ya-no-esta", cerrado_por: null }),
    ]);
    expect((await auditado(entorno, id)).slice(1)).toEqual([
      {
        actor: "sistema:operacion",
        accion: "resolver",
        antes: null,
        despues: { tipo: "resto-de-exportacion-sin-borrar", resolucion: "ya-no-esta" },
      },
    ]);
  });

  it("un disco no cierra los avisos de otro, aunque los dos tengan el mismo nombre de máquina y la misma ruta", async () => {
    const [uno, otro] = ["disco-mismo-nombre-1", "disco-mismo-nombre-2"];
    await dejar(entorno.worker, { disco: uno, maquina: "worker" });
    await dejar(entorno.worker, { disco: otro, maquina: "worker" });

    // El primero ya no encuentra el resto en su disco. En el del otro sigue.
    expect(await resolver(entorno.worker, { disco: uno })).toBe(true);
    expect(await resolver(entorno.worker, { disco: uno })).toBe(false);

    expect((await filas(entorno, uno))[0]?.resuelto_en).toEqual(despues(30));
    expect((await filas(entorno, otro))[0]?.resuelto_en).toBeNull();
    expect(await abiertosDelDisco(entorno.worker, { disco: uno })).toEqual([]);
    expect(await abiertosDelDisco(entorno.worker, { disco: otro })).toEqual([
      { tipo: "resto-de-exportacion-sin-borrar", ruta: resto().ruta },
    ]);
  });

  it("cierra solo el de esa ruta y ese tipo: los otros avisos del mismo disco siguen abiertos", async () => {
    const disco = "disco-cierra-uno";
    const otraRuta = "/tmp/ruta-secreta/crm-exportacion-xyz";
    const { id } = await dejar(entorno.worker, { disco });
    await dejar(entorno.worker, { disco, ruta: otraRuta, ahora: despues(1) });
    await dejar(entorno.worker, { disco, tipo: "carpeta-de-exportacion-ilegible", ahora: despues(2) });

    expect(await resolver(entorno.worker, { disco })).toBe(true);

    expect((await filas(entorno, disco)).filter((f) => f.resuelto_en !== null).map((f) => f.id)).toEqual([id]);
    expect(await abiertosDelDisco(entorno.worker, { disco })).toEqual([
      { tipo: "resto-de-exportacion-sin-borrar", ruta: otraRuta },
      { tipo: "carpeta-de-exportacion-ilegible", ruta: resto().ruta },
    ]);
  });

  it("si vuelve a aparecer después de resuelto, es otro aviso", async () => {
    const disco = "disco-vuelve";
    const primero = await dejar(entorno.worker, { disco });
    await resolver(entorno.worker, { disco });
    const segundo = await dejar(entorno.worker, { disco, ahora: despues(60) });
    expect(segundo.nuevo).toBe(true);
    expect(segundo.id).not.toBe(primero.id);
    expect(await filas(entorno, disco)).toHaveLength(2);
  });

  it("si la auditoría falla, sigue abierto", async () => {
    const disco = "disco-resolver-sin-auditoria";
    await dejar(entorno.worker, { disco });
    await entorno.base.pool.query("revoke execute on function auditoria.tomar_cabeza() from crm_app");
    try {
      await expect(resolver(entorno.worker, { disco })).rejects.toMatchObject({ code: "42501" });
    } finally {
      await entorno.base.pool.query("grant execute on function auditoria.tomar_cabeza() to crm_app");
    }
    expect((await filas(entorno, disco))[0]?.resuelto_en).toBeNull();
  });
});

describe("cierre a mano de una máquina dada de baja (ADR 0024, punto 6)", () => {
  it.each(["carpeta-borrada-a-mano", "volumen-destruido"])(
    "como crm_app, cierra con el motivo %s y queda quién y cuándo",
    async (motivo) => {
      const disco = `disco-${motivo}`;
      const { id } = await dejar(entorno.worker, { disco });

      await cerrarAMano(entorno.app, { id, motivo });

      expect((await filas(entorno, disco))[0]).toMatchObject({
        resuelto_en: despues(60),
        resolucion: motivo,
        cerrado_por: "usuario:ana",
      });
      expect((await auditado(entorno, id)).slice(1)).toEqual([
        {
          actor: "usuario:ana",
          accion: "cerrar-a-mano",
          antes: null,
          despues: { tipo: "resto-de-exportacion-sin-borrar", resolucion: motivo },
        },
      ]);
    },
  );

  it.each(["", "otro", "ya-no-esta", "toString"])(
    "el motivo «%s» no está en la lista: 422 y sigue abierto",
    async (motivo) => {
      const disco = `disco-motivo-${motivo || "vacio"}`;
      const { id } = await dejar(entorno.worker, { disco });
      await expect(cerrarAMano(entorno.app, { id, motivo })).rejects.toMatchObject({
        codigo: "motivo-invalido",
        estado: 422,
      });
      expect((await filas(entorno, disco))[0]?.resuelto_en).toBeNull();
    },
  );

  it("el que ya está resuelto responde 409 y no cambia quién lo cerró; el que no existe, 404", async () => {
    const disco = "disco-dos-cierres";
    const { id } = await dejar(entorno.worker, { disco });
    await cerrarAMano(entorno.app, { id });
    const antes = await filas(entorno, disco);

    await expect(cerrarAMano(entorno.app, { id, actor: "usuario:beto" })).rejects.toMatchObject({ estado: 409 });
    expect(await filas(entorno, disco)).toEqual(antes);
    expect(await auditado(entorno, id)).toHaveLength(2);
    await expect(cerrarAMano(entorno.app, { id: "avi_no-existe" })).rejects.toMatchObject({ estado: 404 });
  });

  it("dos personas a la vez: cierra una sola", async () => {
    const disco = "disco-dos-personas";
    const { id } = await dejar(entorno.worker, { disco });
    const cierres = await Promise.allSettled([
      cerrarAMano(entorno.app, { id, actor: "usuario:ana" }),
      cerrarAMano(entorno.app, { id, actor: "usuario:beto" }),
    ]);
    expect(cierres.map((c) => c.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await auditado(entorno, id)).toHaveLength(2);
  });

  it("con el reloj de la API atrasado, el cierre no queda antes de la apertura", async () => {
    const disco = "disco-cierre-atrasado";
    const { id } = await dejar(entorno.worker, { disco });
    await cerrarAMano(entorno.app, { id, ahora: despues(-5) });
    expect((await filas(entorno, disco))[0]?.resuelto_en).toEqual(ABIERTO);
  });
});

describe("qué se lista", () => {
  it("como crm_app: los abiertos y los resueltos de los últimos 30 días, sin los anteriores", async () => {
    const DIA = 24 * 60;
    const [viejo, reciente, abierto] = ["disco-lista-viejo", "disco-lista-reciente", "disco-lista-abierto"];
    await dejar(entorno.worker, { disco: viejo });
    await resolver(entorno.worker, { disco: viejo, ahora: despues(1 * DIA) });
    await dejar(entorno.worker, { disco: reciente });
    await resolver(entorno.worker, { disco: reciente, ahora: despues(2 * DIA) });
    const { id } = await dejar(entorno.worker, { disco: abierto });

    const avisos = await listarAvisos(entorno.app, { ahora: despues(31 * DIA + 1) });
    const deEstos = avisos.filter((a) => a.disco.startsWith("disco-lista-"));
    expect(deEstos.map((a) => a.disco)).toEqual([abierto, reciente]);
    expect(deEstos[0]).toEqual({
      id,
      tipo: "resto-de-exportacion-sin-borrar",
      disco: abierto,
      maquina: "maquina-secreta-1",
      ruta: resto().ruta,
      codigo: "EACCES",
      desde: ABIERTO,
      ultimaRevision: ABIERTO,
      resueltoEn: null,
      resolucion: null,
      cerradoPor: null,
    });
    // Los abiertos van primero.
    const primerResuelto = avisos.findIndex((a) => a.resueltoEn !== null);
    expect(avisos.slice(primerResuelto).every((a) => a.resueltoEn !== null)).toBe(true);
  });
});
