// El ciclo de una versión de la línea de base contra una base efímera real (ADR 0006), aunque se escriba por fuera del
// código (T1-95; contrato 19.4.1): congelada → presentada → aprobada u observada, sin volver atrás; la AC no resuelve
// una versión que no se le presentó por el CRM (decisión de dominio del 2026-11-28), ni antes de la presentación.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");
let secuencia = 0;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = (await descubrirFuentes(raiz)).filter((f) => ["red", "ambiente"].includes(f.esquema));
  await base.migrar(fuentes);
});

afterAll(() => base?.cerrar());

const uuid = () => `00000000-0000-4000-8000-${String(++secuencia).padStart(12, "0")}`;

/** Una versión congelada nueva de la línea Belgrano (cada una de otra empresa, para no chocar en el número). */
async function congelada(estado?: string): Promise<string> {
  const id = `vlb_${uuid()}`;
  await base.pool.query(
    `insert into ambiente.versiones_linea_base
       (id, empresa_id, linea, numero, huella, contenido, cantidad_de_puntos, cantidad_de_pasivos, cantidad_de_fotos,
        congelada_por, conservar_hasta${estado ? ", estado" : ""})
     values ($1, $2, 'belgrano', 1, repeat('a', 64), '{"puntos":[]}', 1, 0, 1, 'usuario:u', '2087-02-28'
       ${estado ? ", $3" : ""})`,
    estado ? [id, `empresa-${id}`, estado] : [id, `empresa-${id}`],
  );
  return id;
}

const PRESENTADA_EN = "2027-02-08T10:00:00-03:00";

async function presentar(version: string, presentadaEn = PRESENTADA_EN) {
  await base.pool.query(
    `insert into ambiente.presentaciones_ac
       (id, empresa_id, objeto, linea, version_linea_base_id, numero, huella, presentada_en, medio, referencia,
        registrada_por, conservar_hasta)
     values ($1, $2, 'linea_de_base', 'belgrano', $3, 1, repeat('a', 64), $4, 'mesa_de_entradas', 'Nota 1/27',
       'usuario:u', '2087-02-28')`,
    [`pre_${uuid()}`, `empresa-${version}`, version, presentadaEn],
  );
  await base.pool.query(
    "update ambiente.versiones_linea_base set estado = 'presentada', presentada_en = $2 where id = $1",
    [version, presentadaEn],
  );
}

const resolver = (version: string, resultado: "aprobada" | "observada", fecha = "2027-02-10") =>
  base.pool.query(
    `insert into ambiente.actos_ac_linea_base
       (id, empresa_id, linea, version_id, resultado, fecha, referencia, registrado_por, conservar_hasta)
     values ($1, $2, 'belgrano', $3, $4, $5, 'Nota CNRT 1/27', 'usuario:u', '2087-02-28')`,
    [`aac_${uuid()}`, `empresa-${version}`, version, resultado, fecha],
  );

const cambiarEstado = (version: string, estado: string) =>
  base.pool.query("update ambiente.versiones_linea_base set estado = $2 where id = $1", [version, estado]);

const estadoDe = async (version: string) =>
  (await base.pool.query("select estado from ambiente.versiones_linea_base where id = $1", [version])).rows[0]?.estado;

describe("ciclo de una versión de la línea de base en la base", () => {
  it("REQ-AMB-003: la AC no resuelve una versión que no se le presentó por el CRM: la base rechaza el acto", async () => {
    const version = await congelada();
    await expect(resolver(version, "aprobada")).rejects.toMatchObject({
      code: "23514",
      message: expect.stringContaining("no se le presentó"),
    });
    // Tampoco cambiando el estado a mano, sin presentación ni acto.
    await expect(cambiarEstado(version, "aprobada")).rejects.toMatchObject({ code: "23514" });
    await expect(cambiarEstado(version, "observada")).rejects.toMatchObject({ code: "23514" });
    expect(await estadoDe(version)).toBe("congelada");
  });

  it("REQ-AMB-003: una versión no nace presentada ni resuelta", async () => {
    for (const estado of ["presentada", "aprobada", "observada"]) {
      await expect(congelada(estado)).rejects.toMatchObject({
        code: "23514",
        message: expect.stringContaining("nace congelada"),
      });
    }
  });

  it("REQ-AMB-003: «presentada» exige la presentación registrada de esa versión, con la misma fecha", async () => {
    const version = await congelada();
    await expect(
      base.pool.query(
        "update ambiente.versiones_linea_base set estado = 'presentada', presentada_en = $2 where id = $1",
        [version, PRESENTADA_EN],
      ),
    ).rejects.toMatchObject({ code: "23514", message: expect.stringContaining("presentación registrada") });

    const otra = await congelada();
    await base.pool.query(
      `insert into ambiente.presentaciones_ac
         (id, empresa_id, objeto, linea, version_linea_base_id, numero, huella, presentada_en, medio, referencia,
          registrada_por, conservar_hasta)
       values ($1, $2, 'linea_de_base', 'belgrano', $3, 1, repeat('a', 64), $4, 'mesa_de_entradas', 'Nota 1/27',
         'usuario:u', '2087-02-28')`,
      [`pre_${uuid()}`, `empresa-${otra}`, otra, PRESENTADA_EN],
    );
    await expect(
      base.pool.query(
        "update ambiente.versiones_linea_base set estado = 'presentada', presentada_en = $2 where id = $1",
        [otra, "2027-02-09T10:00:00-03:00"],
      ),
    ).rejects.toMatchObject({ code: "23514", message: expect.stringContaining("presentación registrada") });
  });

  it("REQ-AMB-003: el estado no vuelve atrás: una presentada no vuelve a congelada", async () => {
    const version = await congelada();
    await presentar(version);
    await expect(cambiarEstado(version, "congelada")).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no vuelve atrás"),
    });
    expect(await estadoDe(version)).toBe("presentada");
  });

  it("REQ-AMB-003: una resuelta no vuelve a presentada ni a congelada, ni cambia de resultado", async () => {
    const version = await congelada();
    await presentar(version);
    await resolver(version, "observada");
    await cambiarEstado(version, "observada");
    for (const estado of ["presentada", "congelada", "aprobada"]) {
      await expect(cambiarEstado(version, estado)).rejects.toMatchObject({ code: "42501" });
    }
    expect(await estadoDe(version)).toBe("observada");
  });

  it("REQ-AMB-003: el estado resuelto es el del acto de la AC registrado", async () => {
    const version = await congelada();
    await presentar(version);
    await resolver(version, "aprobada");
    await expect(cambiarEstado(version, "observada")).rejects.toMatchObject({
      code: "23514",
      message: expect.stringContaining("acto de la AC"),
    });
    await cambiarEstado(version, "aprobada");
    expect(await estadoDe(version)).toBe("aprobada");
  });

  it("REQ-AMB-003: el acto de la AC no es anterior al día de la presentación (en la hora argentina)", async () => {
    const version = await congelada();
    // 8/2 a las 22:30 en Buenos Aires es 9/2 en UTC: cuenta el día argentino.
    await presentar(version, "2027-02-08T22:30:00-03:00");
    await expect(resolver(version, "aprobada", "2027-02-07")).rejects.toMatchObject({
      code: "23514",
      message: expect.stringContaining("anterior a la presentación"),
    });
    await resolver(version, "aprobada", "2027-02-08");
  });

  /** Registra la presentación de la versión sin pasarla a «presentada» (lo que haría un SQL a mano). */
  const soloLaPresentacion = (version: string, presentadaEn = PRESENTADA_EN) =>
    base.pool.query(
      `insert into ambiente.presentaciones_ac
         (id, empresa_id, objeto, linea, version_linea_base_id, numero, huella, presentada_en, medio, referencia,
          registrada_por, conservar_hasta)
       values ($1, $2, 'linea_de_base', 'belgrano', $3, 1, repeat('a', 64), $4, 'mesa_de_entradas', 'Nota 1/27',
         'usuario:u', '2087-02-28')`,
      [`pre_${uuid()}`, `empresa-${version}`, version, presentadaEn],
    );

  const presentadaEnDe = async (version: string) =>
    (await base.pool.query("select presentada_en from ambiente.versiones_linea_base where id = $1", [version])).rows[0]
      ?.presentada_en;

  it("REQ-AMB-003: el acto de la AC exige la versión «presentada», no solo la presentación registrada (T1-122)", async () => {
    const version = await congelada();
    await soloLaPresentacion(version);
    await expect(resolver(version, "aprobada")).rejects.toMatchObject({
      code: "23514",
      message: expect.stringContaining("no está presentada"),
    });
    expect(await estadoDe(version)).toBe("congelada");
  });

  it("REQ-AMB-003: la fecha de presentación se fija solo al pasar la versión a «presentada» (T1-122)", async () => {
    // Con la presentación registrada pero sin cambiar el estado: la versión seguiría «congelada» con fecha.
    const version = await congelada();
    await soloLaPresentacion(version);
    await expect(
      base.pool.query("update ambiente.versiones_linea_base set presentada_en = $2 where id = $1", [
        version,
        PRESENTADA_EN,
      ]),
    ).rejects.toMatchObject({ code: "23514", message: expect.stringContaining("al presentar la versión") });
    expect(await presentadaEnDe(version)).toBeNull();

    // Tampoco «presentada» sin la fecha.
    await expect(cambiarEstado(version, "presentada")).rejects.toMatchObject({
      code: "23514",
      message: expect.stringContaining("al presentar la versión"),
    });
    expect(await estadoDe(version)).toBe("congelada");
  });

  it("REQ-AMB-003: la fecha de presentación, una vez fijada, no se borra ni cambia (T1-122)", async () => {
    const version = await congelada();
    await presentar(version);
    await expect(
      base.pool.query("update ambiente.versiones_linea_base set presentada_en = null where id = $1", [version]),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("ya se presentó") });
    await resolver(version, "observada");
    await cambiarEstado(version, "observada");
    await expect(
      base.pool.query("update ambiente.versiones_linea_base set presentada_en = null where id = $1", [version]),
    ).rejects.toMatchObject({ code: "42501" });
    expect(await presentadaEnDe(version)).not.toBeNull();
  });
});
