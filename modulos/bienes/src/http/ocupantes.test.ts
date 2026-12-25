// Lectura auditada de la identidad de los ocupantes (REQ-BIE-004; contrato 6.1.2 iii; Ley 25.326), contra PostgreSQL
// real (ADR 0006) y con `fastify.inject`: solo con el rol `datos_reservados` (T1-86) y dentro del alcance de la
// ocupación (a través de su bien), con un motivo obligatorio, y cada lectura en la auditoría con el usuario, la
// ocupación y el motivo, nunca con el valor leído ni su SHA-256. También la función que usa el informe inicial (T1-76).
import { createHash } from "node:crypto";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { identidadesDeOcupantes } from "../aplicacion/index.ts";
import { type Entorno, idDeTexto, prepararEntorno, textosDelRegistro, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno("2027-03-01T12:00:00-03:00");
});

afterAll(() => entorno?.cerrar());

const INVENTARIO = "/bienes/inventario";
const OCUPACIONES = "/bienes/ocupaciones";
const lectura = (id: string) => `${OCUPACIONES}/${id}/ocupante/lecturas`;

const IDENTIDAD = "Juan Carlos Pereyra, DNI 23456789";
const MOTIVO = "Informe inicial de la línea Belgrano (contrato 6.1.2)";

async function pedir(usuario: Usuario | null, metodo: "GET" | "POST", url: string, cuerpo?: unknown, en = entorno) {
  return en.app.inject({
    method: metodo,
    url,
    headers: usuario ? { authorization: `Bearer ${await en.token(usuario)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

/** Un inmueble ocupado; con `ocupante`, la identidad se guarda reservada. */
async function ocupacion(
  opciones: { usuario?: Usuario; linea?: string; ramal?: string; ocupante?: string | null; en?: Entorno } = {},
): Promise<{ id: string; bienId: string }> {
  const usuario = opciones.usuario ?? USUARIOS.concesionario;
  const en = opciones.en ?? entorno;
  const bien = await pedir(
    usuario,
    "POST",
    INVENTARIO,
    {
      clase: "transferido",
      linea: opciones.linea ?? "belgrano",
      tipo: "inmueble",
      descripcion: "Terreno aledaño a la estación",
      ramal: opciones.ramal ?? "c3",
      km: 25,
    },
    en,
  );
  expect(bien.statusCode, bien.body).toBe(201);
  const creada = await pedir(
    usuario,
    "POST",
    OCUPACIONES,
    {
      bienId: bien.json().id,
      zona: { tramo: { ramal: opciones.ramal ?? "c3", kmDesde: 25, kmHasta: 25.2 } },
      caracter: "usurpacion",
      ocupante: opciones.ocupante === undefined ? IDENTIDAD : opciones.ocupante,
    },
    en,
  );
  expect(creada.statusCode, creada.body).toBe(201);
  return creada.json();
}

async function auditoriaDe(id: string) {
  const { rows } = await sql<{ actor: string; accion: string; antes: unknown; despues: unknown }>`
    select actor, accion, antes, despues from auditoria.registro
     where recurso = ${`bienes.ocupante/${id}`} and accion = 'leer' order by secuencia`.execute(entorno.dbAdmin);
  return rows;
}

describe("lectura de la identidad del ocupante por ruta", () => {
  it("REQ-BIE-004: con el rol datos_reservados devuelve la identidad y audita usuario, ocupación y motivo, sin el valor", async () => {
    const ocupada = await ocupacion();
    const respuesta = await pedir(USUARIOS.reservado, "POST", lectura(ocupada.id), { motivo: `  ${MOTIVO}  ` });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toEqual({ ocupacionId: ocupada.id, bienId: ocupada.bienId, identidad: IDENTIDAD });
    expect(respuesta.headers["cache-control"]).toBe("no-store");

    const registros = await auditoriaDe(ocupada.id);
    expect(registros).toEqual([
      {
        actor: "usuario:u-reservado",
        accion: "leer",
        antes: null,
        despues: {
          ocupacionId: ocupada.id,
          motivo: "[reservado]",
          textosGuardados: [{ campo: "motivo", id: idDeTexto() }],
        },
      },
    ]);
    // T1-499: el motivo puede nombrar a una persona; está en la tabla reservada, con el id que lleva la auditoría.
    expect(await textosDelRegistro(entorno.dbAdmin, registros[0]?.despues)).toEqual({ motivo: MOTIVO });
    const guardado = JSON.stringify(registros);
    const sha256 = createHash("sha256").update(IDENTIDAD).digest("hex");
    expect(guardado).not.toContain("Pereyra");
    expect(guardado).not.toContain("23456789");
    expect(guardado).not.toContain(sha256);

    // Cada lectura queda en la auditoría, también la segunda.
    const otra = await pedir(USUARIOS.reservado, "POST", lectura(ocupada.id), { motivo: "Pedido del Concedente" });
    expect(otra.statusCode, otra.body).toBe(200);
    const motivos = (await auditoriaDe(ocupada.id)).map((r) => textosDelRegistro(entorno.dbAdmin, r.despues));
    expect(await Promise.all(motivos)).toEqual([{ motivo: MOTIVO }, { motivo: "Pedido del Concedente" }]);
  });

  it("REQ-BIE-004: una ocupación sin identidad cargada devuelve null, y la lectura también se audita", async () => {
    const ocupada = await ocupacion({ ocupante: null });
    const respuesta = await pedir(USUARIOS.reservado, "POST", lectura(ocupada.id), { motivo: MOTIVO });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toEqual({ ocupacionId: ocupada.id, bienId: ocupada.bienId, identidad: null });
    expect(await auditoriaDe(ocupada.id)).toHaveLength(1);
  });

  it("REQ-BIE-004: el motivo es obligatorio: sin motivo o en blanco no se lee ni se audita", async () => {
    const ocupada = await ocupacion();
    const sinMotivo = await pedir(USUARIOS.reservado, "POST", lectura(ocupada.id), {});
    expect(sinMotivo.statusCode).toBe(400);
    const enBlanco = await pedir(USUARIOS.reservado, "POST", lectura(ocupada.id), { motivo: "   " });
    expect(enBlanco.statusCode).toBe(422);
    expect(enBlanco.json()).toMatchObject({ codigo: "motivo-obligatorio", errores: [{ campo: "motivo" }] });
    for (const cuerpo of [sinMotivo.body, enBlanco.body]) expect(cuerpo).not.toContain("Pereyra");
    expect(await auditoriaDe(ocupada.id)).toEqual([]);
  });

  it("REQ-BIE-004: un concesionario sin el rol, un subcontratista, un operador y la CNRT reciben 403", async () => {
    const ocupada = await ocupacion();
    const usuarios = [
      USUARIOS.concesionario,
      USUARIOS.subcontratistaC3,
      USUARIOS.operador,
      USUARIOS.cnrt,
      USUARIOS.soloReservado,
    ];
    for (const usuario of usuarios) {
      const respuesta = await pedir(usuario, "POST", lectura(ocupada.id), { motivo: MOTIVO });
      expect(respuesta.statusCode, `${usuario.id}: ${respuesta.body}`).toBe(403);
      expect(respuesta.body).not.toContain("Pereyra");
    }
    expect((await pedir(null, "POST", lectura(ocupada.id), { motivo: MOTIVO })).statusCode).toBe(401);
    expect(await auditoriaDe(ocupada.id)).toEqual([]);
  });

  it("REQ-BIE-004: con el rol pero de otra empresa, o fuera de su línea, 404 (a través del bien), sin auditar una lectura", async () => {
    const ajena = await ocupacion({ usuario: USUARIOS.otraEmpresa });
    const deOtraEmpresa = await pedir(USUARIOS.reservado, "POST", lectura(ajena.id), { motivo: MOTIVO });
    expect(deOtraEmpresa.statusCode, deOtraEmpresa.body).toBe(404);
    expect(deOtraEmpresa.body).not.toContain("Pereyra");
    expect(await auditoriaDe(ajena.id)).toEqual([]);

    const enBelgrano = await ocupacion();
    const fueraDeLinea = await pedir(USUARIOS.reservadoUrquiza, "POST", lectura(enBelgrano.id), { motivo: MOTIVO });
    expect(fueraDeLinea.statusCode, fueraDeLinea.body).toBe(404);
    expect(await auditoriaDe(enBelgrano.id)).toEqual([]);

    const inexistente = await pedir(USUARIOS.reservado, "POST", lectura("ocu_no-existe"), { motivo: MOTIVO });
    expect(inexistente.statusCode).toBe(404);
    // Mismo 404 que una inexistente: no confirma que la ocupación existe en otra empresa.
    expect(deOtraEmpresa.json().codigo).toBe(inexistente.json().codigo);
  });
});

describe("identidad de los ocupantes para el informe inicial (T1-76)", () => {
  it("REQ-BIE-004: devuelve la identidad de los ocupantes visibles de la línea y audita cada una con el motivo", async () => {
    // Una base propia: el informe lee todas las ocupaciones visibles de la línea.
    const informe = await prepararEntorno("2027-03-01T12:00:00-03:00");
    try {
      const conIdentidad = await ocupacion({ en: informe });
      const sinIdentidad = await ocupacion({ ocupante: null, en: informe });
      const enUrquiza = await ocupacion({ linea: "urquiza", ramal: "u1", en: informe });
      const ajena = await ocupacion({ usuario: USUARIOS.otraEmpresa, en: informe });

      // T1-133: el informe pide los ocupantes de su empresa, su línea y sus bienes; acá, los de todos los bienes creados.
      const identidades = await identidadesDeOcupantes(informe.dependencias, USUARIOS.reservado, {
        empresa: "concesionaria",
        linea: "belgrano",
        bienIds: [conIdentidad, sinIdentidad, enUrquiza, ajena].map((o) => o.bienId),
        motivo: MOTIVO,
      });
      // En orden de id (los ids son aleatorios).
      const esperadas = [
        { ocupacionId: conIdentidad.id, bienId: conIdentidad.bienId, identidad: IDENTIDAD },
        { ocupacionId: sinIdentidad.id, bienId: sinIdentidad.bienId, identidad: null },
      ].sort((a, b) => (a.ocupacionId < b.ocupacionId ? -1 : 1));
      expect(identidades).toEqual(esperadas);
      const { rows } = await sql<{ actor: string; recurso: string; despues: unknown }>`
        select actor, recurso, despues from auditoria.registro where accion = 'leer' order by secuencia`.execute(
        informe.dbAdmin,
      );
      expect(rows).toEqual(
        esperadas.map(({ ocupacionId }) => ({
          actor: "usuario:u-reservado",
          recurso: `bienes.ocupante/${ocupacionId}`,
          despues: { ocupacionId, motivo: "[reservado]", textosGuardados: [{ campo: "motivo", id: idDeTexto() }] },
        })),
      );
      for (const { despues } of rows) {
        expect(await textosDelRegistro(informe.dbAdmin, despues)).toEqual({ motivo: MOTIVO });
      }
      expect(JSON.stringify(rows)).not.toContain("Pereyra");
      expect(JSON.stringify(rows)).not.toContain(enUrquiza.id);
      expect(JSON.stringify(rows)).not.toContain(ajena.id);
    } finally {
      await informe.cerrar();
    }
  });

  it("REQ-BIE-004: sin el rol datos_reservados o sin motivo, el informe no obtiene ninguna identidad ni audita", async () => {
    const { bienId } = await ocupacion();
    const delInforme = { empresa: "concesionaria", linea: "belgrano", bienIds: [bienId] };
    const lecturas = async () =>
      (
        await sql<{ n: number }>`
          select count(*)::int as n from auditoria.registro
           where accion = 'leer' and recurso like 'bienes.ocupante/%'`.execute(entorno.dbAdmin)
      ).rows[0]?.n;
    const antes = await lecturas();
    for (const usuario of [USUARIOS.concesionario, USUARIOS.subcontratistaC3, USUARIOS.operador, USUARIOS.cnrt]) {
      await expect(
        identidadesDeOcupantes(entorno.dependencias, usuario, { ...delInforme, motivo: MOTIVO }),
      ).rejects.toMatchObject({ estado: 403 });
    }
    await expect(
      identidadesDeOcupantes(entorno.dependencias, USUARIOS.soloReservado, { ...delInforme, motivo: MOTIVO }),
    ).rejects.toMatchObject({ estado: 403 });
    await expect(
      identidadesDeOcupantes(entorno.dependencias, USUARIOS.reservado, { ...delInforme, motivo: " " }),
    ).rejects.toMatchObject({ estado: 422, codigo: "motivo-obligatorio" });
    expect(await lecturas()).toBe(antes);
  });

  it("REQ-BIE-004: con el rol pero sin alcance sobre el bien (otra línea u otra empresa), devuelve [] y no audita lecturas", async () => {
    // Ley 25.326: el pedido nombra la empresa, la línea y los bienes, pero solo se leen los que el usuario alcanza.
    const enBelgrano = await ocupacion();
    const delInforme = { empresa: "concesionaria", linea: "belgrano", bienIds: [enBelgrano.bienId], motivo: MOTIVO };
    const reservadoDeOtraEmpresa: Usuario = {
      ...USUARIOS.reservado,
      id: "u-reservado-otra",
      empresa: "otra-concesionaria",
      alcance: { ...USUARIOS.reservado.alcance, empresas: ["otra-concesionaria"] },
    };
    for (const usuario of [USUARIOS.reservadoUrquiza, reservadoDeOtraEmpresa]) {
      expect(await identidadesDeOcupantes(entorno.dependencias, usuario, delInforme), usuario.id).toEqual([]);
    }
    expect(await auditoriaDe(enBelgrano.id)).toEqual([]);

    // El mismo pedido, con alcance sobre el bien, sí lee y audita: el [] de arriba lo da el alcance.
    const conAlcance = await identidadesDeOcupantes(entorno.dependencias, USUARIOS.reservado, delInforme);
    expect(conAlcance).toEqual([{ ocupacionId: enBelgrano.id, bienId: enBelgrano.bienId, identidad: IDENTIDAD }]);
    expect(await auditoriaDe(enBelgrano.id)).toHaveLength(1);
  });
});
