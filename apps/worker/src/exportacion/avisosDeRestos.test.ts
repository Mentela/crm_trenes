// Los avisos a quien opera por un resto en claro que no se puede borrar (T1-427; REQ-PLA-011; ADR 0024; técnico 9.2.6;
// Ley 25.326, art. 9), con el worker real en modo producción y como `crm_worker` contra PostgreSQL. Cada disco es una
// carpeta con la de restos y la del id adentro, como un volumen. La hora y las vueltas las avanza cada test.
import { randomUUID } from "node:crypto";
import {
  chmod,
  chown,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { crearDb, crearPool } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { relojFijo } from "@crm/nucleo";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Temporizador } from "../mantenimiento.ts";
import { marcarBase } from "../pruebas.test-utils.ts";
import type { TrabajoADemanda } from "../trabajos.ts";
import { crearWorker, RAIZ_DEL_MONOREPO, type Worker } from "../worker.ts";
import { crearAvisosDeRestos } from "./avisosDeRestos.ts";
import { crearTrabajoDeExportacionCompleta, type DependenciasDeExportacionCompleta } from "./exportacionCompleta.ts";
import { logDePrueba } from "./pruebas.test-utils.ts";
import type { FallaDeLimpieza } from "./restos.ts";

const INICIO = new Date("2027-05-10T12:00:00Z");
const HORA = 60 * 60_000;
const VIEJO = new Date(INICIO.getTime() - 7 * HORA);
const RESTO = "crm-exportacion-resto1";
const OTRO = "crm-exportacion-resto2";
const DE_UN_RESTO = "resto-de-exportacion-sin-borrar";
const DE_LA_CARPETA = "carpeta-de-exportacion-ilegible";
/** Lo que hay en un resto y en el mensaje de un error: no puede estar en ningún aviso. */
const CONTENIDO = "Juana Inventada";
const SIN_ID_SEGURO = "sin un id seguro de este disco";

let base: BaseDePrueba;
let raiz: string;
const workers: Worker[] = [];

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ_DEL_MONOREPO);
  await marcarBase(base);
}, 120_000);

beforeEach(async () => {
  raiz = await realpath(await mkdtemp(path.join(tmpdir(), "crm-t1-427-")));
});

afterEach(async () => {
  for (const w of workers.splice(0)) await w.detener();
  await base.pool.query("delete from pgboss.job where name like 'exportacion.%'");
  await rm(raiz, { recursive: true, force: true });
});

afterAll(() => base?.cerrar());

/** Un volumen con la carpeta de restos y, al lado, la del id. La del id la crea el worker. */
async function crearDisco(nombre: string) {
  const volumen = path.join(raiz, nombre);
  const disco = { volumen, temporales: path.join(volumen, "restos"), carpeta: path.join(volumen, "id") };
  await mkdir(disco.temporales, { recursive: true });
  return disco;
}
type Disco = Awaited<ReturnType<typeof crearDisco>>;

/** El volumen se desmonta: en su lugar quedan las carpetas donde estaba montado, vacías. Devuelve cómo montarlo otra vez. */
async function desmontar({ volumen, temporales, carpeta }: Disco) {
  const afuera = `${volumen}-desmontado`;
  await rename(volumen, afuera);
  await mkdir(temporales, { recursive: true });
  await mkdir(carpeta, { mode: 0o700 });
  return async () => {
    await rm(volumen, { recursive: true });
    await rename(afuera, volumen);
  };
}

/** La carpeta de un intento cortado hace 7 h. */
async function dejarResto({ temporales }: Disco, nombre = RESTO) {
  const carpeta = path.join(temporales, nombre);
  await mkdir(carpeta);
  await writeFile(path.join(carpeta, "reclamos.csv"), `reclamante\n${CONTENIDO}\n`);
  await utimes(carpeta, VIEJO, VIEJO);
  return carpeta;
}

const trabado = async () => {
  throw Object.assign(new Error(`EACCES: ${CONTENIDO}.pdf`), { code: "EACCES" });
};

type OpcionesDeArranque = Pick<DependenciasDeExportacionCompleta, "borrarResto"> & { maquina?: string };

/** Arranca un worker sobre un disco; `vuelta` corre la siguiente a su hora. */
async function arrancar(
  { temporales, carpeta }: Disco,
  { maquina = "worker-1", borrarResto = trabado }: OpcionesDeArranque = {},
) {
  const reloj = relojFijo(INICIO);
  let proxima: { correr: () => Promise<void>; ms: number } | undefined;
  const temporizador: Temporizador = (correr, ms) => {
    proxima = { correr, ms };
    return () => {
      proxima = undefined;
    };
  };
  const { log, lineas } = logDePrueba();
  const nunca = async () => {
    throw new Error("este test no exporta");
  };
  const trabajo = crearTrabajoDeExportacionCompleta({
    databaseUrlExportacion: base.urlExportacion,
    almacen: { subir: nunca, borrar: nunca },
    vencimientoDias: 7,
    carpetaTemporal: temporales,
    disco: { maquina, carpeta },
    reloj,
    borrarResto,
  });
  const worker = crearWorker({
    configuracion: {
      produccion: true,
      databaseUrl: base.urlWorker,
      despachoCadaMs: 100,
      sondeoSegundos: 0.5,
      cronSegundos: 1,
      apagadoMaxMs: 10_000,
      nivelDeLog: "silent",
    },
    trabajos: [trabajo as TrabajoADemanda],
    log,
    temporizador,
  });
  workers.push(worker);
  await worker.iniciar();
  async function vuelta() {
    if (!proxima) throw new Error("no hay una vuelta programada");
    reloj.avanzar(proxima.ms);
    await proxima.correr();
  }
  return { worker, vuelta, lineas };
}

/** Los avisos de este test, por su ruta: los demás tests usan la misma base. */
async function avisos() {
  const { rows } = await base.pool.query<{
    id: string;
    tipo: string;
    disco: string;
    maquina: string;
    ruta: string;
    codigo: string;
    resolucion: string | null;
    cerrado_por: string | null;
    revisado: boolean;
  }>(
    `select id, tipo, disco, maquina, ruta, codigo, resolucion, cerrado_por, ultima_revision > desde as revisado
       from operacion.avisos where starts_with(ruta, $1) order by ruta, desde, id`,
    [raiz],
  );
  return rows;
}
const estados = async () => (await avisos()).map((a) => [path.basename(a.ruta), a.resolucion]);

const fallidos = async () =>
  (
    await base.pool.query<{ state: string; mensaje: string }>(
      "select state, output->>'message' as mensaje from pgboss.job where name = 'exportacion.completa.limpiar-restos' order by created_on",
    )
  ).rows;

const inseguros = (lineas: { msg?: unknown }[]) => lineas.filter((l) => String(l.msg).includes(SIN_ID_SEGURO));

describe("un resto que no se puede borrar le llega a quien opera", () => {
  it("REQ-PLA-011: deja un aviso por resto y no uno por vuelta, con la máquina, la ruta y el código", async () => {
    const disco = await crearDisco("a");
    const [uno, dos] = [await dejarResto(disco), await dejarResto(disco, OTRO)];
    const { vuelta, lineas } = await arrancar(disco);

    await vuelta();
    await vuelta();

    const comun = { tipo: DE_UN_RESTO, maquina: "worker-1", codigo: "EACCES", resolucion: null, revisado: true };
    expect(await avisos()).toMatchObject([
      { ...comun, ruta: uno },
      { ...comun, ruta: dos },
    ]);
    expect(inseguros(lineas)).toEqual([]);
    // Lo de siempre sigue: un trabajo failed por vuelta, con las rutas, y la línea del log.
    const mensaje = expect.stringMatching(
      /^quedaron restos en claro sin borrar: .*resto1 \(EACCES\), .*resto2 \(EACCES\)$/,
    );
    expect(await fallidos()).toEqual(Array(3).fill({ state: "failed", mensaje }));
    expect(lineas.filter((l) => String(l.msg).startsWith("no se pudo borrar un resto"))).toHaveLength(6);
  });

  it("REQ-PLA-011: cuando el resto ya no está, da el aviso por resuelto y deja abierto el otro", async () => {
    const disco = await crearDisco("a");
    const borrado = await dejarResto(disco);
    await dejarResto(disco, OTRO);
    const { vuelta } = await arrancar(disco);

    await rm(borrado, { recursive: true });
    await vuelta();

    expect(await estados()).toEqual([
      [RESTO, "ya-no-esta"],
      [OTRO, null],
    ]);
  });

  it("REQ-PLA-011: lo da por resuelto en la vuelta en que el worker logra borrarlo", async () => {
    const disco = await crearDisco("a");
    await dejarResto(disco);
    let sePuede = false;
    const { vuelta } = await arrancar(disco, {
      borrarResto: (carpeta) => (sePuede ? rm(carpeta, { recursive: true }) : trabado()),
    });
    expect(await estados()).toEqual([[RESTO, null]]);

    sePuede = true;
    await vuelta();

    expect(await estados()).toEqual([[RESTO, "ya-no-esta"]]);
  });

  it("REQ-PLA-011: un resto que sigue pero cambió de fecha queda abierto", async () => {
    const disco = await crearDisco("a");
    const carpeta = await dejarResto(disco);
    const { vuelta } = await arrancar(disco);

    await utimes(carpeta, INICIO, INICIO);
    await vuelta();

    expect(await estados()).toEqual([[RESTO, null]]);
  });

  it("REQ-PLA-011: reiniciar el worker no repite el aviso, y el que arranca después lo cierra", async () => {
    const disco = await crearDisco("a");
    const carpeta = await dejarResto(disco);
    const primero = await arrancar(disco);
    await primero.worker.detener();

    const segundo = await arrancar(disco);
    await segundo.vuelta();
    const abiertos = await avisos();
    expect(abiertos).toHaveLength(1);
    await segundo.worker.detener();

    await rm(carpeta, { recursive: true });
    await arrancar(disco);
    expect(await avisos()).toMatchObject([{ id: abiertos[0]?.id, resolucion: "ya-no-esta" }]);
  });

  it("REQ-PLA-011: dos discos con el mismo nombre de máquina no se dan por resuelto el aviso entre sí", async () => {
    const [a, b] = [await crearDisco("a"), await crearDisco("b")];
    await dejarResto(a);
    await arrancar(a, { maquina: "worker" });

    // En el otro disco no está el resto, y ese worker se llama igual. La ruta también puede ser la misma: acá se mira la
    // del primero, que se deja de ver como si fuera otra máquina.
    const otro = await arrancar(b, { maquina: "worker" });
    await rename(a.volumen, `${a.volumen}-en-otra-maquina`);
    await mkdir(a.temporales, { recursive: true });
    await otro.vuelta();

    expect(await estados()).toEqual([[RESTO, null]]);
    expect(inseguros(otro.lineas)).toEqual([]);
  });

  it("REQ-PLA-011: ni el aviso, ni la auditoría, ni el log llevan el contenido ni el mensaje del error", async () => {
    const disco = await crearDisco("a");
    const carpeta = await dejarResto(disco);
    const { vuelta, lineas } = await arrancar(disco);
    await rm(carpeta, { recursive: true });
    await vuelta();

    const [aviso] = await avisos();
    const { rows } = await base.pool.query<{ actor: string; accion: string }>(
      "select actor, accion, antes, despues, recurso from auditoria.registro where recurso = $1 order by secuencia",
      [`operacion.aviso/${aviso?.id}`],
    );
    expect(rows.map((r) => [r.actor, r.accion])).toEqual([
      ["sistema:operacion", "abrir"],
      ["sistema:operacion", "resolver"],
    ]);
    expect(JSON.stringify([aviso, lineas, await fallidos()])).not.toContain("Juana");
    for (const texto of ["Juana", raiz, "worker-1"]) expect(JSON.stringify(rows)).not.toContain(texto);
  });
});

describe("la carpeta de restos que no se puede leer", () => {
  it("REQ-PLA-011: sin permiso de lectura avisa con el mismo id del disco, no cierra nada y se cierra al volver a leerla", async () => {
    const disco = await crearDisco("a");
    await dejarResto(disco);
    const { vuelta, lineas } = await arrancar(disco);
    // A root no lo frenan los permisos: esa vuelta corre como un usuario sin privilegios, dueño del disco.
    const esRoot = process.getuid?.() === 0;
    const NADIE = 65_534;
    if (esRoot) {
      const [archivo = ""] = await readdir(disco.carpeta);
      for (const ruta of [raiz, disco.volumen, disco.temporales, disco.carpeta, path.join(disco.carpeta, archivo)]) {
        await chown(ruta, NADIE, NADIE);
      }
    }
    const comoUsuario = async (hacer: () => Promise<unknown> = vuelta) => {
      if (esRoot) process.seteuid?.(NADIE);
      try {
        await hacer();
      } finally {
        if (esRoot) process.seteuid?.(0);
      }
    };

    // Si TMPDIR está adentro de una carpeta de root sin paso para otros, ese usuario no llega y lo de abajo no prueba nada.
    await comoUsuario(() =>
      stat(disco.temporales).catch((error: NodeJS.ErrnoException) => {
        throw new Error(
          `El usuario sin privilegios de este test (uid ${process.geteuid?.()}) no llega a ${disco.temporales} (${error.code}). Corré los tests con un TMPDIR por el que pueda pasar cualquier usuario: ${path.dirname(raiz)} o una carpeta de más arriba no lo deja.`,
        );
      }),
    );

    // Sin lectura pero con paso: `lstat` del resto contesta, y no alcanza para cerrar.
    await rename(path.join(disco.temporales, RESTO), path.join(disco.volumen, RESTO));
    await chmod(disco.temporales, 0o300);
    await comoUsuario();
    await comoUsuario();

    const ilegible = await avisos();
    expect(ilegible).toMatchObject([
      { tipo: DE_LA_CARPETA, ruta: disco.temporales, codigo: "EACCES", resolucion: null, revisado: true },
      { tipo: DE_UN_RESTO, resolucion: null },
    ]);
    expect(ilegible[0]?.disco).toBe(ilegible[1]?.disco);
    expect(inseguros(lineas)).toEqual([]);
    expect((await fallidos()).at(-1)?.mensaje).toContain(`${disco.temporales} (EACCES)`);

    // Con lectura y sin paso: se ve la lista, pero de cada resto el sistema contesta `EACCES` y no que no está.
    await chmod(disco.temporales, 0o400);
    await comoUsuario();
    expect(await avisos()).toMatchObject([
      { tipo: DE_LA_CARPETA, resolucion: "ya-no-esta" },
      { tipo: DE_UN_RESTO, resolucion: null },
    ]);

    await chmod(disco.temporales, 0o700);
    await comoUsuario();
    expect(await avisos()).toMatchObject([
      { tipo: DE_LA_CARPETA, resolucion: "ya-no-esta" },
      { tipo: DE_UN_RESTO, resolucion: "ya-no-esta" },
    ]);
  });
});

describe("el volumen que se desmonta", () => {
  it("REQ-PLA-011: si desaparece entre dos vueltas no se cierra nada, tampoco al reiniciar, y al volver sigue el mismo aviso", async () => {
    const disco = await crearDisco("a");
    await dejarResto(disco);
    const { worker, vuelta, lineas } = await arrancar(disco);
    const antes = await avisos();

    const montar = await desmontar(disco);
    await vuelta();
    expect(await estados()).toEqual([[RESTO, null]]);
    expect(inseguros(lineas)).toMatchObject([{ level: 50, carpeta: disco.carpeta }]);
    // Una carpeta vacía no estrena otro id mientras el proceso ya tuvo uno.
    expect(await readdir(disco.carpeta)).toEqual([]);

    await worker.detener();
    const otro = await arrancar(disco);
    expect(await estados()).toEqual([[RESTO, null]]);

    await montar();
    await otro.vuelta();
    expect((await avisos()).map((a) => [a.id, a.resolucion])).toEqual([[antes[0]?.id, null]]);
  });

  it("REQ-PLA-011: si desaparece en medio de una vuelta, esa vuelta no cierra nada", async () => {
    const disco = await crearDisco("a");
    await dejarResto(disco);
    await dejarResto(disco, OTRO);
    let enMedio: (() => Promise<unknown>) | undefined;
    const { vuelta, lineas } = await arrancar(disco, {
      async borrarResto() {
        // Al empezar la vuelta el id era seguro; mientras limpia, el volumen se va.
        await enMedio?.();
        enMedio = undefined;
        await trabado();
      },
    });
    expect(await estados()).toHaveLength(2);

    enMedio = () => desmontar(disco);
    await vuelta();

    expect(await estados()).toEqual([
      [RESTO, null],
      [OTRO, null],
    ]);
    expect(inseguros(lineas)).toHaveLength(1);
  });

  it("REQ-PLA-011: si en medio de una vuelta aparece otro volumen, con otro id, tampoco cierra nada", async () => {
    const disco = await crearDisco("a");
    await dejarResto(disco);
    await dejarResto(disco, OTRO);
    let enMedio: (() => Promise<unknown>) | undefined;
    const { vuelta } = await arrancar(disco, {
      async borrarResto() {
        await enMedio?.();
        enMedio = undefined;
        await trabado();
      },
    });

    enMedio = async () => {
      const [archivo = ""] = await readdir(disco.carpeta);
      const guardado = JSON.parse(await readFile(path.join(disco.carpeta, archivo), "utf8"));
      await desmontar(disco);
      const otro = JSON.stringify({ ...guardado, disco: randomUUID() });
      await writeFile(path.join(disco.carpeta, archivo), otro, { mode: 0o600 });
    };
    await vuelta();

    expect(await estados()).toEqual([
      [RESTO, null],
      [OTRO, null],
    ]);
  });
});

describe("la carpeta de restos que pasa a ser otra, en el mismo volumen", () => {
  /** Dos formas de que la configurada sea otra, vacía, con el resto todavía en el disco. */
  const cambios: [
    string,
    (disco: Disco) => Promise<{ disco: Disco; cambiar(): Promise<void>; deshacer(): Promise<void> }>,
  ][] = [
    [
      "TMPDIR es un enlace y pasa a apuntar a otra carpeta",
      async (disco) => {
        const enlace = path.join(disco.volumen, "tmp");
        const otra = path.join(disco.volumen, "otra");
        await mkdir(otra);
        const apuntar = async (destino: string) => {
          await rm(enlace, { force: true });
          await symlink(destino, enlace);
        };
        await apuntar(disco.temporales);
        return {
          disco: { ...disco, temporales: enlace },
          cambiar: () => apuntar(otra),
          deshacer: () => apuntar(disco.temporales),
        };
      },
    ],
    [
      "la renombran y crean una vacía en su lugar",
      async (disco) => ({
        disco,
        async cambiar() {
          await rename(disco.temporales, `${disco.temporales}-renombrada`);
          await mkdir(disco.temporales);
        },
        async deshacer() {
          await rm(disco.temporales, { recursive: true });
          await rename(`${disco.temporales}-renombrada`, disco.temporales);
        },
      }),
    ],
  ];

  describe.each(cambios)("%s", (_, preparar) => {
    it("REQ-PLA-011: dentro de una vuelta, esa vuelta y las que siguen no cierran nada", async () => {
      const original = await crearDisco("a");
      await dejarResto(original);
      await dejarResto(original, OTRO);
      const { disco, cambiar } = await preparar(original);
      let enMedio: (() => Promise<void>) | undefined;
      const { vuelta } = await arrancar(disco, {
        async borrarResto() {
          await enMedio?.();
          enMedio = undefined;
          await trabado();
        },
      });
      const abiertos = [
        [RESTO, null],
        [OTRO, null],
      ];
      expect(await estados()).toEqual(abiertos);

      enMedio = cambiar;
      await vuelta();
      expect(await estados()).toEqual(abiertos);
      await vuelta();
      expect(await estados()).toEqual(abiertos);
    });

    it("REQ-PLA-011: entre dos vueltas no cierra nada, y al volver la primera sigue el mismo aviso y se cierra", async () => {
      const original = await crearDisco("a");
      const resto = await dejarResto(original);
      const { disco, cambiar, deshacer } = await preparar(original);
      const { vuelta, lineas } = await arrancar(disco);
      const antes = await avisos();
      // La ruta del aviso es la real: por el enlace, después del cambio, sería otra carpeta.
      expect(antes).toMatchObject([{ ruta: resto, resolucion: null }]);

      await cambiar();
      await vuelta();
      await vuelta();
      expect(await estados()).toEqual([[RESTO, null]]);

      await deshacer();
      await vuelta();
      expect((await avisos()).map((a) => [a.id, a.resolucion])).toEqual([[antes[0]?.id, null]]);
      await rm(resto, { recursive: true });
      await vuelta();
      expect((await avisos()).map((a) => [a.id, a.resolucion])).toEqual([[antes[0]?.id, "ya-no-esta"]]);
      expect(inseguros(lineas)).toEqual([]);
    });

    it("REQ-PLA-011: entre dos arranques no cierra nada, los restos de la nueva se avisan y se cierran, y al volver la primera sin el suyo también se cierra", async () => {
      const original = await crearDisco("a");
      const resto = await dejarResto(original);
      const { disco, cambiar, deshacer } = await preparar(original);
      const primero = await arrancar(disco);
      await primero.worker.detener();

      await cambiar();
      const nuevo = await dejarResto({ ...disco, temporales: await realpath(disco.temporales) }, OTRO);
      const { vuelta, lineas } = await arrancar(disco);
      await vuelta();
      const porNombre = async () => Object.fromEntries(await estados());
      expect(await porNombre()).toEqual({ [RESTO]: null, [OTRO]: null });

      await rm(nuevo, { recursive: true });
      await vuelta();
      expect(await porNombre()).toEqual({ [RESTO]: null, [OTRO]: "ya-no-esta" });

      await deshacer();
      await vuelta();
      expect(await porNombre()).toEqual({ [RESTO]: null, [OTRO]: "ya-no-esta" });
      await rm(resto, { recursive: true });
      await vuelta();
      expect(await porNombre()).toEqual({ [RESTO]: "ya-no-esta", [OTRO]: "ya-no-esta" });
      expect(inseguros(lineas)).toEqual([]);
    });
  });
});

describe("el sistema de archivos que cambia en medio de una vuelta", () => {
  it("REQ-PLA-011: con el mismo id pero en otro sistema de archivos, esa vuelta no cierra nada", async () => {
    const disco = await crearDisco("a");
    // Una copia del volumen montada encima, después de mirar los restos: el id y las carpetas parecen los mismos.
    let dispositivos: number[] = [];
    const avisosDeRestos = crearAvisosDeRestos({
      maquina: "worker-1",
      carpeta: disco.carpeta,
      temporales: disco.temporales,
      dispositivoDe: async () => dispositivos.shift() ?? 1,
    });
    const db = crearDb<object>(crearPool({ url: base.urlWorker, max: 1 }));
    const { log } = logDePrueba();
    const vuelta = async (fallas: FallaDeLimpieza[] = []) =>
      (await avisosDeRestos.empezar({ db, log, ahora: INICIO })).terminar(fallas);
    try {
      await vuelta([{ tipo: DE_UN_RESTO, ruta: path.join(disco.temporales, RESTO), codigo: "EACCES" }]);
      // Las dos carpetas al empezar, la de restos antes y después de buscar el resto, y las dos antes de cerrar.
      dispositivos = [1, 1, 1, 1, 2, 2];
      await vuelta();
      expect(await estados()).toEqual([[RESTO, null]]);
      expect(dispositivos).toEqual([]);

      await vuelta();
      expect(await estados()).toEqual([[RESTO, "ya-no-esta"]]);
    } finally {
      await db.destroy();
    }
  });
});

describe("un aviso de la carpeta de restos anterior", () => {
  it("REQ-PLA-011: queda abierto si esa carpeta deja de estar en el mismo sistema de archivos mientras se busca el resto", async () => {
    const disco = await crearDisco("a");
    const anterior = path.join(raiz, "anterior");
    await mkdir(anterior);
    // Se desmonta entre las dos lecturas: la primera da el de siempre y la segunda, otro.
    let lecturas: number[] = [];
    const avisosDeRestos = crearAvisosDeRestos({
      maquina: "worker-1",
      carpeta: disco.carpeta,
      temporales: disco.temporales,
      dispositivoDe: async (ruta) => (ruta === anterior ? (lecturas.shift() ?? 1) : 1),
    });
    const db = crearDb<object>(crearPool({ url: base.urlWorker, max: 1 }));
    const { log } = logDePrueba();
    const vuelta = async (fallas: FallaDeLimpieza[] = []) =>
      (await avisosDeRestos.empezar({ db, log, ahora: INICIO })).terminar(fallas);
    try {
      await vuelta([{ tipo: DE_UN_RESTO, ruta: path.join(anterior, RESTO), codigo: "EACCES" }]);
      lecturas = [1, 2];
      await vuelta();
      expect(await estados()).toEqual([[RESTO, null]]);
      expect(lecturas).toEqual([]);

      await vuelta();
      expect(await estados()).toEqual([[RESTO, "ya-no-esta"]]);
    } finally {
      await db.destroy();
    }
  });

  it("REQ-PLA-011: se cierra solo si esa carpeta se leyó en esa vuelta y sigue en el mismo sistema de archivos que el id", async () => {
    const disco = await crearDisco("a");
    const anterior = path.join(raiz, "anterior");
    await mkdir(anterior);
    let dispositivoDeLaAnterior = 2;
    const avisosDeRestos = crearAvisosDeRestos({
      maquina: "worker-1",
      carpeta: disco.carpeta,
      temporales: disco.temporales,
      dispositivoDe: async (ruta) => (ruta === anterior ? dispositivoDeLaAnterior : 1),
    });
    const db = crearDb<object>(crearPool({ url: base.urlWorker, max: 1 }));
    const { log } = logDePrueba();
    const vuelta = async (fallas: FallaDeLimpieza[] = []) =>
      (await avisosDeRestos.empezar({ db, log, ahora: INICIO })).terminar(fallas);
    try {
      await vuelta([{ tipo: DE_UN_RESTO, ruta: path.join(anterior, RESTO), codigo: "EACCES" }]);
      await vuelta();
      expect(await estados()).toEqual([[RESTO, null]]);

      // En el mismo, pero la carpeta no está: del resto no se sabe nada.
      dispositivoDeLaAnterior = 1;
      await rm(anterior, { recursive: true });
      await vuelta();
      expect(await estados()).toEqual([[RESTO, null]]);

      // La limpieza no la pudo leer, aunque un instante después sí se pueda.
      await mkdir(anterior);
      await vuelta([{ tipo: DE_LA_CARPETA, ruta: anterior, codigo: "EMFILE" }]);
      expect(await estados()).toEqual([
        ["anterior", null],
        [RESTO, null],
      ]);

      await vuelta();
      expect(await estados()).toEqual([
        ["anterior", "ya-no-esta"],
        [RESTO, "ya-no-esta"],
      ]);
    } finally {
      await db.destroy();
    }
  });
});

describe("sin un id seguro del disco", () => {
  it("REQ-PLA-011: con el archivo roto arranca, lo dice en el log, avisa igual y no cierra ni lo que abrió", async () => {
    const disco = await crearDisco("a");
    const primero = await arrancar(disco);
    await primero.worker.detener();
    const [archivo = ""] = await readdir(disco.carpeta);
    await writeFile(path.join(disco.carpeta, archivo), "");
    const resto = await dejarResto(disco);

    const { vuelta, lineas } = await arrancar(disco);
    await vuelta();
    expect(await avisos()).toMatchObject([{ ruta: resto, resolucion: null, revisado: true }]);

    await rm(resto, { recursive: true });
    await vuelta();
    expect(await estados()).toEqual([[RESTO, null]]);
    expect(inseguros(lineas)).toHaveLength(3);
    expect(inseguros(lineas)[0]).toMatchObject({ level: 50, carpeta: disco.carpeta, motivo: expect.any(String) });
    // Un archivo roto no se reemplaza solo.
    expect(await readFile(path.join(disco.carpeta, archivo), "utf8")).toBe("");
  });
});

describe("el aviso que no se puede guardar", () => {
  it("REQ-PLA-011: no frena la limpieza ni tapa el trabajo failed, y queda en el log sin el mensaje", async () => {
    const disco = await crearDisco("a");
    const trabadoSiempre = await dejarResto(disco);
    await dejarResto(disco, OTRO);
    await base.pool.query("revoke select on operacion.avisos from crm_app, crm_worker");
    let lineas: Awaited<ReturnType<typeof arrancar>>["lineas"];
    let vuelta: () => Promise<void>;
    try {
      ({ lineas, vuelta } = await arrancar(disco, {
        borrarResto: (carpeta) => (carpeta === trabadoSiempre ? trabado() : rm(carpeta, { recursive: true })),
      }));
    } finally {
      await base.pool.query("grant select on operacion.avisos to crm_app");
    }

    expect(await readdir(disco.temporales)).toEqual([RESTO]);
    expect(await avisos()).toEqual([]);
    expect(await fallidos()).toEqual([
      { state: "failed", mensaje: `quedaron restos en claro sin borrar: ${trabadoSiempre} (EACCES)` },
    ]);
    const linea = lineas.filter((l) => l.msg === "no se pudo guardar el aviso para quien opera");
    expect(linea).toMatchObject([{ level: 50, ruta: trabadoSiempre, falla: { codigo: "42501" } }]);
    expect(JSON.stringify(lineas)).not.toContain("Juana");

    // La vuelta siguiente lo deja.
    await vuelta();
    expect(await estados()).toEqual([[RESTO, null]]);
  });
});
