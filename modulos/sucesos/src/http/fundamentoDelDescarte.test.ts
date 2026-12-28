// El fundamento con que se descarta un hecho relevante (T1-532; REQ-SUC-006; contrato 24.3.1 y 24.3.3; Ley 25.326, arts. 4
// y 10), por la API, atendida con `crm_app` y contra PostgreSQL y S3 reales (ADR 0006): queda guardado sin poder cambiarse
// y la auditoría lo referencia, sin copiarlo.
import { createHash } from "node:crypto";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compruebaElCompromiso } from "../dominio/compromisoDeHuellas.ts";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";

const HOY = "2027-07-08T12:00:00-03:00";
const RESERVADO = "[reservado]";
const A = concesionarioDe("emp-fdd");
const A_RESERVADOS: Usuario = { ...A, id: "u-fdd-res", roles: ["concesionario", "datos_reservados"] };
/** Con espacios en los bordes: se guarda sin ellos. */
const ESCRITO =
  '  La herida, Ramona "Mona" Nómbrez, DNI 20.111.222, se atendió en el lugar\ny no afectó el servicio.  ';
const FUNDAMENTO = ESCRITO.trim();
const PARTES = ["Nómbrez", "20.111.222"];
const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");

type Auditado = Record<string, unknown> & {
  textosGuardados: { campo: string; id: string }[];
  huellasGuardadas: { id: string; compromiso: string };
};
type Exportacion = {
  manifiesto: { excluidos: { columnas: string[] } };
  archivos: { archivo: string; contenido: string }[];
};

let entorno: Entorno;
let id: string;
let version: number;
let registro: { antes: unknown; despues: Auditado };
let respuesta: Record<string, unknown>;

async function ok(usuario: Usuario, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown, estado = 200) {
  const r = await entorno.pedir(usuario, metodo, url, cuerpo);
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

const filas = (exportacion: Exportacion, tabla: string): Record<string, string | null>[] =>
  JSON.parse(exportacion.archivos.find((a) => a.archivo === `${tabla}.json`)?.contenido ?? "");
const expediente = (usuario: Usuario, incluirReservados: boolean): Promise<Exportacion> =>
  ok(usuario, "POST", `/sucesos/${id}/exportacion`, {
    autoridad: "JST",
    motivo: "Nota JST 2027-532",
    formato: "json",
    incluirReservados,
  });

/** Toda la auditoría y todo el outbox, como texto. */
async function rastros() {
  const { rows } = await sql<{ fila: string }>`
    select row_to_json(r)::text as fila from auditoria.registro r
    union all select row_to_json(o)::text from eventos.outbox o`.execute(entorno.db);
  expect(rows.length).toBeGreaterThan(3);
  return rows.map((r) => r.fila).join("\n");
}

const registroDe = async (accion: string) => {
  const { rows } = await sql<{ antes: unknown; despues: Auditado }>`
    select antes, despues from auditoria.registro
    where recurso = ${`sucesos.suceso/${id}`} and accion = ${accion} order by secuencia`.execute(entorno.db);
  return rows;
};

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY), conAlmacen: true, empresaConcesionaria: A.empresa });
  entorno.dependencias.db = entorno.base.dbApp;
  const creado = await ok(
    A,
    "POST",
    "/sucesos",
    {
      linea: "belgrano",
      ramal: "c3",
      km: 210.5,
      horaSuceso: "2027-07-08T06:00:00-03:00",
      horaConocimiento: "2027-07-08T06:10:00-03:00",
      clase: "accidente",
      categoria: "otros",
      subtipo: "vandalismo_hurto",
      gravedad: "accidente_leve",
      victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 1 },
      conTerceros: true,
      interrumpe: false,
    },
    201,
  );
  id = creado.id;
  version = creado.version;
  respuesta = await ok(A, "POST", `/sucesos/${id}/hecho-relevante/descarte`, { fundamento: ESCRITO, version });
  registro = (await registroDe("descartar-hecho-relevante"))[0] as typeof registro;
}, 120_000);

afterAll(() => entorno?.cerrar());

describe("fundamento del descarte de un hecho relevante", () => {
  it("REQ-SUC-006: la auditoría del descarte lleva «[reservado]», el id del texto y su compromiso con sal, y quien lo descartó lo recibe completo", () => {
    expect(registro.antes).toEqual({ motivos: ["Personas heridas"], descarte: null, version });
    const comun = { sucesoId: id, motivos: ["Personas heridas"], version: version + 1 };
    const descartadoEn = new Date(HOY).toISOString();
    expect(registro.despues).toEqual({
      ...comun,
      descartadoEn,
      fundamento: RESERVADO,
      textosGuardados: [{ campo: "fundamento", id: expect.stringMatching(/^tau_/) }],
      huellasGuardadas: {
        id: expect.stringMatching(/^hau_/),
        compromiso: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
    });
    expect(respuesta).toEqual({ ...comun, descartadoEn, fundamento: FUNDAMENTO });
  });

  it("REQ-SUC-006: la referencia de la auditoría lleva al fundamento, del suceso y con su misma conservación, y el compromiso prueba que es el que se escribió", async () => {
    expect(await entorno.textosGuardados(registro.despues)).toEqual({ fundamento: FUNDAMENTO });
    const { rows } = await sql`
      select t.tipo, t.recurso, t.suceso_id, t.registrado_por, t.conservar_hasta = s.conservar_hasta as misma_conservacion
      from sucesos.textos_de_la_auditoria t join sucesos.sucesos s on s.id = t.suceso_id
      where t.id = ${registro.despues.textosGuardados[0]?.id}`.execute(entorno.db);
    expect(rows).toEqual([
      {
        tipo: "fundamento_de_descarte",
        recurso: `sucesos.suceso/${id}`,
        suceso_id: id,
        registrado_por: `usuario:${A.id}`,
        misma_conservacion: true,
      },
    ]);
    const { id: huellaId, compromiso } = registro.despues.huellasGuardadas;
    const { rows: guardadas } = await sql<{ recurso: string; sal: string; huellas: Record<string, string> }>`
      select recurso, sal, huellas from sucesos.huellas_de_la_auditoria where id = ${huellaId}`.execute(entorno.db);
    const [guardada] = guardadas;
    if (!guardada) throw new Error("La auditoría nombra una fila de huellas que no existe");
    expect(guardada).toMatchObject({
      recurso: `sucesos.suceso/${id}`,
      huellas: { fundamento: sha256(FUNDAMENTO) },
    });
    expect(compruebaElCompromiso(guardada, compromiso)).toBe(true);
    const otro = { ...guardada, huellas: { fundamento: sha256(`${FUNDAMENTO} `) } };
    expect(compruebaElCompromiso(otro, compromiso)).toBe(false);
  });

  it("REQ-SUC-006: ni el fundamento, ni su huella, ni la sal están en la auditoría o en un evento, tampoco después de editar y de exportar", async () => {
    await ok(A, "PATCH", `/sucesos/${id}`, { version: version + 1, tren: "T-4021" });
    await expediente(A_RESERVADOS, true);
    await expediente(A, false);
    const { rows } = await sql<{ sal: string }>`select sal from sucesos.huellas_de_la_auditoria`.execute(entorno.db);
    // La del descarte y la de la exportación con los reservados.
    expect(rows).toHaveLength(2);
    const todo = await rastros();
    for (const oculto of [...PARTES, sha256(FUNDAMENTO), ...rows.map((r) => r.sal)]) expect(todo).not.toContain(oculto);
    const eventos = await entorno.eventos("sucesos.hecho-relevante-descartado", "sucesoId", id);
    expect(eventos).toHaveLength(1);
    expect(eventos[0]).toMatchObject({ motivos: ["Personas heridas"] });
    expect(eventos[0]).not.toHaveProperty("fundamento");
  });

  it("REQ-SUC-006: con la credencial de la aplicación el fundamento guardado no se cambia, no se borra ni se vacía", async () => {
    const guardado = registro.despues.textosGuardados[0]?.id;
    const tabla = sql.table("sucesos.textos_de_la_auditoria");
    for (const cambio of [
      sql`update ${tabla} set texto = 'otro' where id = ${guardado}`,
      sql`update ${tabla} set suceso_id = null, empresa_id = 'otra', linea = 'belgrano' where id = ${guardado}`,
      sql`delete from ${tabla} where id = ${guardado}`,
      sql`truncate ${tabla}`,
    ]) {
      await expect(cambio.execute(entorno.base.dbApp)).rejects.toMatchObject({ code: "42501" });
    }
    expect(await entorno.textosGuardados(registro.despues)).toEqual({ fundamento: FUNDAMENTO });
  });

  it("REQ-SUC-006: el expediente con los reservados lleva el fundamento en el suceso, en el reloj y en la fila que nombra la auditoría; sin ellos, en ninguna parte", async () => {
    const con = await expediente(A_RESERVADOS, true);
    const delReloj = (e: Exportacion) => filas(e, "relojes_del_suceso").find((r) => r.clave === "hecho_relevante");
    const guardado = { id: registro.despues.textosGuardados[0]?.id, tipo: "fundamento_de_descarte" };
    expect(filas(con, "sucesos")[0]?.descarte_de_hecho_relevante).toBe(FUNDAMENTO);
    expect(delReloj(con)?.fundamento_del_descarte).toBe(FUNDAMENTO);
    expect(filas(con, "textos_de_la_auditoria")).toEqual([
      expect.objectContaining({ ...guardado, campo: "fundamento", texto: FUNDAMENTO }),
    ]);

    // Sin pedirlos no sale, tampoco con el rol; con el rol pero sin pedirlos, igual.
    for (const usuario of [A, A_RESERVADOS]) {
      const sin = await expediente(usuario, false);
      const todo = JSON.stringify(sin);
      for (const parte of [...PARTES, sha256(FUNDAMENTO)]) expect(todo).not.toContain(parte);
      expect(filas(sin, "sucesos")[0]).not.toHaveProperty("descarte_de_hecho_relevante");
      expect(delReloj(sin)).toMatchObject({ descartado_en: expect.any(String) });
      expect(delReloj(sin)).not.toHaveProperty("fundamento_del_descarte");
      const [fila] = filas(sin, "textos_de_la_auditoria");
      expect(fila).toMatchObject(guardado);
      expect(fila).not.toHaveProperty("texto");
      expect(sin.manifiesto.excluidos.columnas).toEqual(
        expect.arrayContaining([
          "relojes_del_suceso.fundamento_del_descarte",
          "sucesos.descarte_de_hecho_relevante",
          "textos_de_la_auditoria.texto",
        ]),
      );
    }
    const sinRol = await entorno.pedir(A, "POST", `/sucesos/${id}/exportacion`, {
      autoridad: "JST",
      motivo: "Nota",
      incluirReservados: true,
    });
    expect(sinRol.statusCode, sinRol.body).toBe(403);
  });

  it("REQ-SUC-006: un descarte rechazado no guarda ningún texto ni ninguna huella", async () => {
    const contar = async () =>
      (
        await sql`select (select count(*)::int from sucesos.textos_de_la_auditoria where tipo = 'fundamento_de_descarte')
          as textos, (select count(*)::int from sucesos.huellas_de_la_auditoria where huellas ? 'fundamento') as huellas`.execute(
          entorno.db,
        )
      ).rows[0];
    expect(await contar()).toEqual({ textos: 1, huellas: 1 });
    const leido = await ok(A, "GET", `/sucesos/${id}`);
    for (const [cuerpo, estado] of [
      [{ fundamento: ESCRITO, version: leido.version }, 409],
      [{ fundamento: "corto", version: leido.version }, 422],
    ] as const) {
      const r = await entorno.pedir(A, "POST", `/sucesos/${id}/hecho-relevante/descarte`, cuerpo);
      expect(r.statusCode, r.body).toBe(estado);
    }
    expect(await contar()).toEqual({ textos: 1, huellas: 1 });
    expect(await registroDe("descartar-hecho-relevante")).toHaveLength(1);
  });
});
