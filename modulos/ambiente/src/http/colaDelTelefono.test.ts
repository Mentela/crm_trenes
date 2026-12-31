// La cola real del teléfono (`plataforma/ui/src/sinConexion/cola.ts`, sin tocarla) contra las rutas reales (T1-683;
// REQ-PLA-003): un número que no entra en su columna daba 500, la cola lo tomaba como una falla pasajera y no salía nada de
// lo cargado después. Con la API como crm_app, PostgreSQL y el almacén de verdad.
import { randomUUID } from "node:crypto";
import { huellaSha256 } from "@crm/archivos";
import { sql } from "@crm/db";
import { crearColaSinConexion, type Pedir, type UsuarioWeb } from "@crm/ui";
import { IDBFactory } from "fake-indexeddb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { marcaDelEnvio } from "../dominio/envios.ts";
import { EXTENSION_ESTIMADA, KM } from "../dominio/numeros.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { enBase64, jpegConExif } from "../pruebas.test-utils.ts";

let entorno: Entorno;
let semilla = 0;

beforeAll(async () => {
  entorno = await prepararEntorno();
});
afterAll(() => entorno?.cerrar());

const PUNTOS = "/api/ambiente/linea-de-base/puntos";
const PASIVOS = "/api/ambiente/linea-de-base/pasivos";
const CUADRILLA: UsuarioWeb = {
  id: USUARIOS.concesionario.id,
  nombre: "Cuadrilla",
  empresa: "concesionaria",
  roles: ["concesionario"],
};

const foto = () => ({
  tipo: "image/jpeg",
  contenido: enBase64(
    jpegConExif({
      fechaHora: "2027:01:10 10:30:00",
      desfase: "-03:00",
      posicion: { lat: -26.75, lon: -65.2 },
      relleno: ++semilla,
    }),
  ),
});
const pasivo = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  kmInicio: 2,
  kmFin: 2.4,
  tipo: "basural",
  descripcion: null,
  extensionEstimadaM: 400,
  relevadoEl: "2027-01-10",
  fotos: [foto()],
  ...cambios,
});
const punto = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 5.25,
  descripcion: "Residuos junto a la vía",
  relevadoEl: "2027-01-10",
  fotos: [foto()],
  ...cambios,
});

/** El `pedir` de la cola, con la app de verdad del otro lado (la web saca el prefijo `/api`). */
const pedir: Pedir = async (ruta, init) => {
  const respuesta = await entorno.app.inject({
    method: (init?.method ?? "GET") as "POST",
    url: ruta.replace(/^\/api/, ""),
    headers: {
      ...Object.fromEntries(new Headers(init?.headers)),
      authorization: `Bearer ${await entorno.token(USUARIOS.concesionario)}`,
    },
    payload: String(init?.body),
  });
  const { statusCode: status } = respuesta;
  return new Response(status === 204 ? null : respuesta.body, { status });
};

/** Encola los envíos en orden y los manda. */
async function mandar(envios: { ruta: string; cuerpo: unknown; clave?: string }[]) {
  const cola = crearColaSinConexion({ indexedDB: new IDBFactory() });
  for (const [i, { ruta, cuerpo, clave }] of envios.entries()) {
    const descriptor = { ruta, metodo: "POST", cuerpo, descripcion: `envío ${i + 1}`, sinConexion: true } as const;
    await cola.encolar(descriptor, CUADRILLA, clave ? { clave } : {});
  }
  const resultado = await cola.enviarPendientes({ usuario: () => CUADRILLA, pedir });
  const quedan = await cola.entradasDe(CUADRILLA);
  cola.cerrar();
  return { resultado, quedan };
}

const cuantos = async () =>
  (
    await sql<{ registros: number; envios: number }>`
      select ((select count(*) from ambiente.puntos_linea_base) + (select count(*) from ambiente.pasivos_linea_base))::int
               as registros,
             (select count(*) from ambiente.envios_con_archivos)::int as envios`.execute(entorno.dbDuena)
  ).rows[0] as { registros: number; envios: number };

describe("la cola del teléfono con un número que no entra", () => {
  it.each([
    [
      "un pasivo de 0,004 m",
      PASIVOS,
      pasivo({ extensionEstimadaM: 0.004 }),
      "extensionEstimadaM",
      EXTENSION_ESTIMADA.decimalesDeMas,
    ],
    [
      "un pasivo de 12345678901 m",
      PASIVOS,
      pasivo({ extensionEstimadaM: 12345678901 }),
      "extensionEstimadaM",
      EXTENSION_ESTIMADA.demasiadoGrande,
    ],
    [
      "un pasivo de 12,345 m, que antes se guardaba redondeado",
      PASIVOS,
      pasivo({ extensionEstimadaM: 12.345 }),
      "extensionEstimadaM",
      EXTENSION_ESTIMADA.decimalesDeMas,
    ],
    ["un pasivo con el km de inicio 2,0004", PASIVOS, pasivo({ kmInicio: 2.0004 }), "kmInicio", KM.decimalesDeMas],
    ["un pasivo con el km de fin 1000000", PASIVOS, pasivo({ kmFin: 1_000_000 }), "kmFin", KM.demasiadoGrande],
    ["un punto en el km 5,2500000001", PUNTOS, punto({ km: 5.2500000001 }), "km", KM.decimalesDeMas],
  ])("REQ-PLA-003: %s queda rechazado, con su motivo, y el siguiente sale", async (_, ruta, malo, campo, motivo) => {
    const antes = await cuantos();
    const { resultado, quedan } = await mandar([
      { ruta, cuerpo: malo },
      { ruta: PUNTOS, cuerpo: punto() },
    ]);
    expect(resultado).toEqual({ enviados: 1, rechazados: 1, pendientes: 0, detenido: null });
    expect(quedan).toHaveLength(1);
    expect(quedan[0]).toMatchObject({
      descripcion: "envío 1",
      estado: "rechazado",
      rechazo: { estado: 422, mensaje: `${campo}: ${motivo}` },
    });
    // Del rechazado no se anotó ni se subió nada: solo está el siguiente.
    expect(await cuantos()).toEqual({ registros: antes.registros + 1, envios: antes.envios + 1 });
  });

  it.each([
    {
      que: "un pasivo de 12,345 m, guardado con 12,35",
      ruta: PASIVOS,
      operacion: "pasivo-linea-base",
      enviado: pasivo({ extensionEstimadaM: 12.345 }),
      guardado: { extensionEstimadaM: 12.35 },
      guardar: (id: string) => sql`
        insert into ambiente.pasivos_linea_base (id, empresa_id, linea, ramal, km_inicio, km_fin, tipo,
                                                 extension_estimada_m, relevado_el, conservar_hasta, registrado_por)
        values (${id}, 'concesionaria', 'belgrano', 'c3', 2, 2.4, 'basural', 12.345, '2027-01-10', '2087-02-28',
                ${`usuario:${CUADRILLA.id}`})`,
    },
    {
      que: "un punto en el km 5,2500000001, guardado con 5,250",
      ruta: PUNTOS,
      operacion: "punto-linea-base",
      enviado: punto({ km: 5.2500000001 }),
      guardado: { km: 5.25 },
      guardar: (id: string) => sql`
        insert into ambiente.puntos_linea_base (id, empresa_id, linea, ramal, km, descripcion, relevado_el,
                                                conservar_hasta, registrado_por)
        values (${id}, 'concesionaria', 'belgrano', 'c3', 5.2500000001, 'Residuos junto a la vía', '2027-01-10',
                '2087-02-28', ${`usuario:${CUADRILLA.id}`})`,
    },
  ])("REQ-PLA-003: el reintento de $que, contesta lo guardado aunque hoy no se aceptaría", async (caso) => {
    // Como quedó antes de T1-683: la base redondeó, el envío está sellado con lo que mandó el teléfono y la respuesta se
    // perdió. Los datos del sello van escritos acá: si cambiara lo que se sella, este reintento daría 422.
    const { ruta, operacion, enviado, guardado } = caso;
    const clave = randomUUID();
    const registroId = `${operacion === "punto-linea-base" ? "pto" : "pas"}_${randomUUID()}`;
    const { fotos, ...datos } = enviado as Record<string, unknown> & { fotos: ReturnType<typeof foto>[] };
    const marca = marcaDelEnvio(clave, {
      operacion,
      datos: { ...datos, dispositivos: [null] },
      archivos: fotos.map((f) => ({ tipo: f.tipo, huella: huellaSha256(Buffer.from(f.contenido, "base64")) })),
    });
    await sql`
      insert into ambiente.envios_con_archivos (id, operacion, registro_id, huella_de_la_clave, sello_del_contenido,
                                                empresa_id, enviado_por, conservar_hasta)
      values (${`env_${randomUUID()}`}, ${operacion}, ${registroId}, ${marca.huellaDeLaClave},
              ${marca.selloDelContenido}, 'concesionaria', ${`usuario:${CUADRILLA.id}`}, '2087-02-28')`.execute(
      entorno.dbDuena,
    );
    await caso.guardar(registroId).execute(entorno.dbDuena);

    const antes = await cuantos();
    const { resultado, quedan } = await mandar([{ ruta, cuerpo: enviado, clave }]);
    expect(resultado).toEqual({ enviados: 1, rechazados: 0, pendientes: 0, detenido: null });
    expect(quedan).toEqual([]);
    expect(await cuantos()).toEqual(antes);
    const respuesta = await pedir(ruta, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": clave },
      body: JSON.stringify(enviado),
    });
    expect(respuesta.status).toBe(201);
    expect(await respuesta.json()).toMatchObject({ id: registroId, version: 1, ...guardado });
  });

  it("REQ-PLA-003: con otra falta además del número, el rechazo las dice todas juntas", async () => {
    const { quedan } = await mandar([{ ruta: PASIVOS, cuerpo: pasivo({ extensionEstimadaM: 0.004, tipo: "otro" }) }]);
    expect(quedan[0]?.rechazo?.mensaje).toContain("descripcion: ");
    expect(quedan[0]?.rechazo?.mensaje).toContain("extensionEstimadaM: ");
  });
});
