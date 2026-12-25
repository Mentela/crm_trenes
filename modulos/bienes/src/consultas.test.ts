// La lectura que bienes le da a otro módulo (ADR 0009 §2): con qué acta se congeló el inventario inicial de una línea
// (REQ-BIE-006; PBCG 2.1.1.1; contrato 5.4.2). Contra PostgreSQL real y con `crm_app`, la credencial de la API (ADR
// 0011): cada inventario se congela con los casos de uso del módulo.
import { enTransaccion, sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import type { LeerActaDeBienes } from "@crm/red-ferroviaria/contratos";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cerrarInformeConjunto,
  congelarInventarioInicial,
  type DependenciasDeBienes,
  registrarBien,
  registrarRelevamiento,
} from "./aplicacion/index.ts";
import { leerActaDelInventarioInicial } from "./consultas.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "./entorno.test-utils.ts";

/** El puerto que declara la red (T1-421): si la forma dejara de encajar sin conversiones, `typecheck` falla acá. */
const leerActa: LeerActaDeBienes = leerActaDelInventarioInicial;

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno("2027-03-10T12:00:00-03:00");
});

afterAll(() => entorno?.cerrar());

const RAMALES = { belgrano: { ramal: "c3", km: 20 }, urquiza: { ramal: "u1", km: 10 } } as const;
type Linea = keyof typeof RAMALES;

/** Deja el informe conjunto de la línea cerrado, con un bien relevado: lo que hace falta para congelar. */
async function cerrarElInforme(usuario: Usuario, linea: Linea) {
  const deps = entorno.dependencias;
  const bien = await registrarBien(deps, usuario, {
    clase: "transferido",
    linea,
    tipo: "estacion",
    descripcion: `Estación de ${linea}`,
    ...RAMALES[linea],
  });
  await registrarRelevamiento(deps, usuario, {
    bienId: bien.id,
    existencia: "verificada",
    estadoFisico: "Regular",
    estadoJuridico: "Dominio del Estado nacional",
    fecha: "2027-03-05",
    responsable: "Ana Pérez (CNRT)",
  });
  await cerrarInformeConjunto(deps, usuario, { linea, motivo: "Cierre del informe inicial (contrato 6.1)" });
}

const congelar = (
  usuario: Usuario,
  linea: Linea,
  fechaDelActa: string,
  referenciaDelActa: string,
  db: DependenciasDeBienes["db"] = entorno.db,
) => congelarInventarioInicial({ ...entorno.dependencias, db }, usuario, { linea, fechaDelActa, referenciaDelActa });

const PROPIA = USUARIOS.reservado;
const AJENA = USUARIOS.reservadoOtraEmpresa;
const belgrano = { empresa: PROPIA.empresa, linea: "belgrano" };

describe("con qué acta se congeló el inventario inicial de una línea", () => {
  beforeAll(async () => {
    await cerrarElInforme(PROPIA, "belgrano");
    await cerrarElInforme(PROPIA, "urquiza");
    await cerrarElInforme(AJENA, "belgrano");
  });

  it("REQ-BIE-006: con el informe conjunto cerrado y sin congelar no hay acta (null), leído como crm_app", async () => {
    const { rows } = await sql<{ rol: string }>`select current_user as rol`.execute(entorno.db);
    expect(rows).toEqual([{ rol: "crm_app" }]);
    expect(await leerActa(entorno.db, belgrano)).toBeNull();
  });

  it("REQ-BIE-006: lee con la transacción de quien llama, sin abrir otra: ve lo que todavía no se confirmó", async () => {
    const cancelada = new Error("se cancela");
    await expect(
      enTransaccion(entorno.db, async (trx) => {
        await congelar(PROPIA, "belgrano", "2027-03-01", "Acta cancelada", trx);
        expect(await leerActa(trx, belgrano)).toEqual({
          fechaDelActa: "2027-03-01",
          referenciaDelActa: "Acta cancelada",
        });
        // Otra conexión no la ve: si la lectura abriera la suya, adentro de la transacción daría null.
        expect(await leerActa(entorno.db, belgrano)).toBeNull();
        throw cancelada;
      }),
    ).rejects.toBe(cancelada);
    expect(await leerActa(entorno.db, belgrano)).toBeNull();
  });

  it("REQ-BIE-006: da la fecha y la referencia tal como quedaron congeladas, y nada más", async () => {
    // La referencia se guarda sin los espacios de los bordes (`validarActa`): vale la guardada, no la escrita.
    const inventario = await congelar(PROPIA, "belgrano", "2027-03-10", "  Acta de TdP Belgrano N.º 1 ");
    const acta = await leerActa(entorno.db, belgrano);
    expect(acta).toEqual({ fechaDelActa: "2027-03-10", referenciaDelActa: "Acta de TdP Belgrano N.º 1" });
    expect(acta).toEqual({
      fechaDelActa: inventario.contenido.fechaDelActa,
      referenciaDelActa: inventario.contenido.referenciaDelActa,
    });
  });

  it("REQ-BIE-006: no mezcla empresas ni líneas", async () => {
    const ajenaBelgrano = { empresa: AJENA.empresa, linea: "belgrano" };
    const propiaUrquiza = { empresa: PROPIA.empresa, linea: "urquiza" };
    // Con solo Belgrano de la concesionaria congelado, ni la otra empresa ni la otra línea tienen acta.
    expect(await leerActa(entorno.db, belgrano)).not.toBeNull();
    expect(await leerActa(entorno.db, ajenaBelgrano)).toBeNull();
    expect(await leerActa(entorno.db, propiaUrquiza)).toBeNull();

    // Con las tres congeladas, cada una da la suya.
    await congelar(AJENA, "belgrano", "2027-03-08", "Acta de la otra empresa");
    await congelar(PROPIA, "urquiza", "2027-03-09", "Acta de TdP Urquiza N.º 1");
    expect(await leerActa(entorno.db, belgrano)).toEqual({
      fechaDelActa: "2027-03-10",
      referenciaDelActa: "Acta de TdP Belgrano N.º 1",
    });
    expect(await leerActa(entorno.db, ajenaBelgrano)).toEqual({
      fechaDelActa: "2027-03-08",
      referenciaDelActa: "Acta de la otra empresa",
    });
    expect(await leerActa(entorno.db, propiaUrquiza)).toEqual({
      fechaDelActa: "2027-03-09",
      referenciaDelActa: "Acta de TdP Urquiza N.º 1",
    });
    expect(await leerActa(entorno.db, { empresa: AJENA.empresa, linea: "urquiza" })).toBeNull();
  });

  it("REQ-BIE-006: si no se puede leer da error, nunca null", async () => {
    await expect(
      enTransaccion(entorno.db, async (trx) => {
        await sql`select 1 / 0`.execute(trx).catch(() => {});
        // La transacción quedó abortada: la lectura no puede contestar «no hay inventario congelado».
        return leerActa(trx, belgrano);
      }),
    ).rejects.toMatchObject({ code: "25P02" });
  });
});
