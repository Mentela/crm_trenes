// Los textos escritos a mano que llegan a la auditoría y a los eventos (T1-503; REQ-PLA-003 y REQ-PLA-011; Ley 25.326,
// arts. 4, 9 y 10; técnico 9.2.6): son tres, quedan en claro y la ayuda de cada campo pide no escribir datos de
// personas. Por HTTP, contra PostgreSQL y S3 reales (ADR 0006), con la credencial de la API (`crm_app`, ADR 0011); la
// auditoría y el outbox se leen con la dueña. Un campo de texto nuevo sin clasificar hace fallar estos tests.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { avisarComunicacionesPendientes } from "../aplicacion/index.ts";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";

const DECISIONES = "/trafico/decisiones-de-sistema";
const NOMBRE = "Ana Prueba Nombrada";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
});

afterAll(() => entorno?.cerrar());

async function pedir(usuario: Usuario, method: "POST" | "PATCH", url: string, payload: object) {
  const respuesta = await entorno.app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    payload,
  });
  expect(respuesta.statusCode, `${method} ${url}: ${respuesta.body}`).toBeLessThan(300);
  return respuesta.json();
}

type Esquema = {
  type?: string | string[];
  description?: string;
  enum?: unknown[];
  pattern?: string;
  properties?: Record<string, Esquema>;
  items?: Esquema;
};

/** Los campos de un cuerpo en los que se puede escribir cualquier texto: sin lista cerrada ni patrón. */
function textosLibres(esquema: Esquema, camino = ""): [string, Esquema][] {
  if (esquema.properties) {
    return Object.entries(esquema.properties).flatMap(([campo, hijo]) =>
      textosLibres(hijo, camino ? `${camino}.${campo}` : campo),
    );
  }
  if (esquema.items) return textosLibres(esquema.items, `${camino}[]`);
  const esTexto = [esquema.type].flat().includes("string");
  return esTexto && !esquema.enum && !esquema.pattern ? [[camino, esquema]] : [];
}

/** Dónde aparece un texto dentro de un valor: `antes.comunicaciones[].sistema`. */
function lugaresDe(texto: string, valor: unknown, camino = ""): string[] {
  if (typeof valor === "string") return valor.includes(texto) ? [camino] : [];
  if (Array.isArray(valor)) return valor.flatMap((v) => lugaresDe(texto, v, `${camino}[]`));
  if (valor === null || typeof valor !== "object") return [];
  return Object.entries(valor).flatMap(([campo, v]) => lugaresDe(texto, v, camino ? `${camino}.${campo}` : campo));
}

describe("textos escritos a mano en la auditoría y en los eventos", () => {
  it("REQ-PLA-003: cada campo de texto libre que queda en claro pide en OpenAPI no escribir datos de personas", () => {
    const { paths } = entorno.app.swagger() as unknown as {
      paths: Record<
        string,
        Record<string, { requestBody?: { content: Record<string, { schema: Esquema }> } } | undefined>
      >;
    };
    const libres = Object.entries(paths).flatMap(([ruta, metodos]) =>
      Object.entries(metodos).flatMap(([metodo, operacion]) =>
        Object.values(operacion?.requestBody?.content ?? {}).flatMap(({ schema }) =>
          textosLibres(schema).map(([campo, { description }]) => ({
            campo: `${metodo} ${ruta} ${campo}`,
            conAyuda: /no escribas nombres ni datos de personas/i.test(description ?? ""),
          })),
        ),
      ),
    );
    expect(libres.sort((a, b) => a.campo.localeCompare(b.campo, "en"))).toEqual([
      { campo: `patch ${DECISIONES}/{id} fundamento`, conAyuda: true },
      { campo: `patch ${DECISIONES}/{id} sistema`, conAyuda: true },
      { campo: `post ${DECISIONES} fundamento`, conAyuda: true },
      { campo: `post ${DECISIONES} sistema`, conAyuda: true },
      // No es texto libre: `validarConstancia` admite solo tres tipos de archivo (415 con cualquier otro).
      { campo: `post ${DECISIONES}/{id}/comunicaciones constancia.tipo`, conAyuda: false },
      { campo: `post ${DECISIONES}/{id}/comunicaciones referencia`, conAyuda: true },
    ]);
  });

  it("REQ-PLA-003: a la auditoría y a los eventos llegan solo los textos declarados en claro, y nunca el nombre del usuario", async () => {
    const empresa = "textos";
    const usuario: Usuario = { ...concesionarioDe(empresa), nombre: NOMBRE };
    const textos = {
      sistema: "SISTEMA-PRIMERO",
      sistemaNuevo: "SISTEMA-SEGUNDO",
      fundamento: "FUNDAMENTO-PRIMERO",
      fundamentoNuevo: "FUNDAMENTO-SEGUNDO",
      referencia: "REFERENCIA-DE-LA-NOTA",
    };
    const creada = await pedir(usuario, "POST", DECISIONES, {
      linea: "belgrano",
      firmaDelContrato: "2026-11-02",
      tomaDePosesion: "2027-03-01",
      decision: "sistema_alternativo",
      decididaEl: "2026-12-10",
      sistema: textos.sistema,
      fundamento: textos.fundamento,
    });
    // El contenido de la constancia puede nombrar a quien la firma: no sale del almacén.
    const contenido = Buffer.from(`%PDF-1.7\n% ${NOMBRE}\n%%EOF\n`).toString("base64");
    await pedir(usuario, "POST", `${DECISIONES}/${creada.id}/comunicaciones`, {
      version: creada.version,
      comunicadaEl: "2027-01-10",
      referencia: textos.referencia,
      constancia: { tipo: "application/pdf", contenido },
    });
    await pedir(usuario, "PATCH", `${DECISIONES}/${creada.id}`, {
      version: creada.version,
      sistema: textos.sistemaNuevo,
      fundamento: textos.fundamentoNuevo,
    });
    // Con el sistema cambiado hay que comunicar de nuevo: el aviso lo emite el worker, sin ningún texto.
    const avisos = await avisarComunicacionesPendientes(entorno.db, new Date("2027-01-29T06:23:00-03:00"));
    expect(avisos).toHaveLength(1);

    const { rows: auditoria } = await sql<{ accion: string; actor: string; antes: unknown; despues: unknown }>`
      select accion, actor, antes, despues from auditoria.registro
       where recurso in (${`trafico.decision-de-sistema/${creada.id}`}, ${`trafico.aviso-de-comunicacion/${avisos[0]?.avisoId}`})
       order by secuencia`.execute(entorno.dbDuena);
    const { rows: eventos } = await sql<{ tipo: string; datos: unknown }>`
      select tipo, datos from eventos.outbox where datos->>'empresaId' = ${empresa} order by seq`.execute(
      entorno.dbDuena,
    );
    expect(auditoria.map((r) => r.accion)).toEqual(["crear", "comunicar", "modificar", "crear"]);
    expect(eventos).toHaveLength(4);
    expect(JSON.stringify([auditoria, eventos])).not.toContain(NOMBRE);
    expect(JSON.stringify([auditoria, eventos])).not.toContain(contenido);

    const enLaAuditoria = auditoria.map(({ antes, despues }) =>
      Object.values(textos)
        .flatMap((t) => lugaresDe(t, { antes, despues }))
        .sort(),
    );
    expect(enLaAuditoria).toEqual([
      ["despues.fundamento", "despues.sistema"],
      ["despues.comunicacion.referencia", "despues.comunicacion.sistema"],
      [
        "antes.comunicaciones[].referencia",
        "antes.comunicaciones[].sistema",
        "antes.fundamento",
        "antes.sistema",
        "despues.comunicaciones[].referencia",
        "despues.comunicaciones[].sistema",
        "despues.fundamento",
        "despues.sistema",
      ],
      [],
    ]);
    const enLosEventos = eventos.map(({ tipo, datos }) => [
      tipo,
      Object.values(textos)
        .flatMap((t) => lugaresDe(t, datos))
        .sort(),
    ]);
    expect(enLosEventos).toEqual([
      ["trafico.decision-del-sistema-registrada", ["fundamento", "sistema"]],
      ["trafico.sistema-comunicado-a-la-ac", ["referencia", "sistema"]],
      ["trafico.decision-del-sistema-actualizada", ["fundamento", "sistema"]],
      ["trafico.comunicacion-del-sistema-pendiente", []],
    ]);
  });
});
