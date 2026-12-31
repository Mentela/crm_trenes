// Lo común de los tests de la fiscalización (REQ-ACC-020 y REQ-ACC-021): pedidos por ruta como cada usuario, operadores y
// evidencias, y lo que quedó publicado, auditado y guardado, que se mira con la dueña de la base.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { expect } from "vitest";
import { CONDICIONES_DEL_OPERADOR } from "./dominio/fiscalizacion.ts";
import { type Entorno, USUARIOS } from "./entorno.test-utils.ts";

const { concesionarioA } = USUARIOS;

/** Datos de una persona: no pueden salir en la auditoría, los eventos, el log ni los errores. */
export const RESPONSABLE = "Marta Reservada, jefa de conductores";
export const MOTIVO = "La licencia de Julio Reservado no es la suya";

export const CONDICIONES = Object.keys(CONDICIONES_DEL_OPERADOR);

let semilla = 0;
/** Un PDF mínimo distinto cada vez. */
export const pdf = () => new TextEncoder().encode(`%PDF-1.4\n% evidencia ${++semilla}\n%%EOF\n`);
export const archivo = (contenido: Uint8Array = pdf(), tipo = "application/pdf") => ({
  tipo,
  contenido: Buffer.from(contenido).toString("base64"),
});

export const evidencia = (condicion: string, cambios: object = {}) => ({
  condicion,
  venceEl: "2027-06-10",
  responsable: RESPONSABLE,
  archivo: archivo(),
  ...cambios,
});

export const pedirEn =
  (entorno: () => Entorno) =>
  async (usuario: Usuario, metodo: "GET" | "POST" | "DELETE", url: string, cuerpo?: object) =>
    entorno().app.inject({
      method: metodo,
      url,
      headers: { authorization: `Bearer ${await entorno().token(usuario)}` },
      ...(cuerpo ? { payload: cuerpo } : {}),
    });

export function ayudas(entorno: () => Entorno) {
  const pedir = pedirEn(entorno);
  const hacer = async (usuario: Usuario, url: string, cuerpo: object) => {
    const respuesta = await pedir(usuario, "POST", url, cuerpo);
    expect([200, 201], respuesta.body).toContain(respuesta.statusCode);
    return respuesta.json();
  };
  const operador = async (empresa: string, linea = "belgrano"): Promise<string> => {
    const propia = empresa === "concesionaria";
    const alta = await hacer(concesionarioA, "/acceso/operadores", {
      operadorEmpresaId: empresa,
      razonSocial: `${empresa} SA`,
      linea,
      inscripcion: { numero: "RNOF-1", inscriptoEl: "2026-05-10", constancia: "Disposición 1" },
      vinculacion: {
        vinculado: propia,
        causa: propia ? "concesionario" : null,
        vigenteDesde: "2026-05-10",
        fundamento: "Declaración jurada",
      },
    });
    return alta.id;
  };
  /** Presenta y acepta una evidencia; devuelve su id. */
  const acreditar = async (recurso: string, condicion: string, cambios: object = {}): Promise<string> => {
    const { id } = await hacer(concesionarioA, `${recurso}/evidencias`, evidencia(condicion, cambios));
    await hacer(concesionarioA, `/acceso/evidencias/${id}/resolucion`, { resultado: "aceptada" });
    return id;
  };
  const acreditarTodo = async (operadorId: string, cambios: object = {}) => {
    const ids: Record<string, string> = {};
    for (const condicion of CONDICIONES) {
      ids[condicion] = await acreditar(`/acceso/operadores/${operadorId}`, condicion, cambios);
    }
    return ids;
  };
  const eventos = async (tipo: string): Promise<Record<string, unknown>[]> => {
    const { rows } = await sql<{ datos: Record<string, unknown> }>`
      select datos from eventos.outbox where tipo = ${tipo} order by seq`.execute(entorno().dbDuena);
    return rows.map((r) => r.datos);
  };
  /** Todo lo que salió del módulo hacia la auditoría, los eventos y el log, en un texto. */
  const loQueSalio = async () => {
    const { rows } = await sql<{ fila: string }>`
      select r::text as fila from auditoria.registro r union all select o::text from eventos.outbox o`.execute(
      entorno().dbDuena,
    );
    return [...rows.map((r) => r.fila), ...entorno().log].join("\n");
  };
  /** Cuántas filas hay en cada tabla de la fiscalización, en la auditoría y en el outbox. */
  const guardado = async () => {
    const { rows } = await sql<Record<string, number>>`
      select (select count(*)::int from acceso.cargas_de_evidencias) as cargas,
             (select count(*)::int from acceso.evidencias) as evidencias,
             (select count(*)::int from acceso.aptitudes) as aptitudes,
             (select count(*)::int from acceso.avisos_de_vencimiento) as avisos,
             (select count(*)::int from acceso.unidades) as unidades,
             (select count(*)::int from acceso.mediciones_de_rueda) as mediciones,
             (select count(*)::int from acceso.diametros_minimos) as minimos,
             (select count(*)::int from acceso.acreditaciones) as acreditaciones,
             (select count(*)::int from auditoria.registro) as registros,
             (select count(*)::int from eventos.outbox) as eventos`.execute(entorno().dbDuena);
    return rows[0] as Record<string, number>;
  };
  /** Otra conexión tiene tomada la cabeza de la auditoría durante todo el pedido. */
  const conLaAuditoriaOcupada = async <R>(accion: () => Promise<R>): Promise<R> => {
    const otra = await entorno().base.pool.connect();
    try {
      await otra.query("begin");
      await otra.query("select secuencia from auditoria.tomar_cabeza()");
      return await accion();
    } finally {
      await otra.query("rollback");
      otra.release();
    }
  };
  return { pedir, hacer, operador, acreditar, acreditarTodo, eventos, loQueSalio, guardado, conLaAuditoriaOcupada };
}
