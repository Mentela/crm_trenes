// Centinela de la conexión con la que atiende el plugin registrado (T1-304; ADR 0011; REQ-PLA-004). El de
// `credencialDeLaAplicacion.test.ts` mira `entorno.dependencias.db`; este mira lo que de verdad pasa por HTTP: un trigger
// de prueba, creado con la credencial dueña solo en la base efímera, guarda el `current_user` de cada fila nueva de
// `bienes.bienes`. Si el entorno le pasara al plugin otra conexión (la dueña), la escritura quedaría a su nombre y el
// test fallaría.
import { ROLES } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
  // Solo en la base efímera del test: una tabla que cualquiera puede llenar y un trigger que la llena con quien
  // escribe. La función es `security invoker` (la de siempre): `current_user` es el rol de la conexión que inserta.
  await entorno.base.pool.query(`
    create table public.quien_escribe (bien_id text not null, usuario text not null);
    grant insert on public.quien_escribe to public;
    create function public.anotar_quien_escribe() returns trigger language plpgsql as $$
    begin
      insert into public.quien_escribe (bien_id, usuario) values (new.id, current_user);
      return new;
    end $$;
    create trigger anotar_quien_escribe after insert on bienes.bienes
      for each row execute function public.anotar_quien_escribe();
  `);
});

afterAll(() => entorno?.cerrar());

describe("la conexión del plugin registrado", () => {
  it("REQ-PLA-004: una escritura pedida por HTTP la hace crm_app, no la dueña de la base", async () => {
    const respuesta = await entorno.app.inject({
      method: "POST",
      url: "/bienes/inventario",
      headers: { authorization: `Bearer ${await entorno.token(USUARIOS.concesionario)}` },
      payload: {
        clase: "transferido",
        linea: "belgrano",
        tipo: "estacion",
        descripcion: "Estación del km 20",
        ramal: "c3",
        km: 20,
      },
    });
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const { id } = respuesta.json<{ id: string }>();

    const { rows } = await entorno.base.pool.query<{ usuario: string }>(
      "select usuario from public.quien_escribe where bien_id = $1",
      [id],
    );
    expect(rows).toEqual([{ usuario: ROLES.app }]);
  });
});
