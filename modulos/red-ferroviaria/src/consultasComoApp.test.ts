// El puerto `ConsultasDeRed` (ADR 0009 §2) leído con la credencial con la que atienden la API y el worker: `crm_app`
// (ADR 0011). Los tests de `consultas.test.ts` leen con la conexión dueña de la base, que puede todo; acá se siembra
// con la dueña y se consulta como `crm_app`, para probar que los grants que otorgan las migraciones del módulo
// (`plataforma.otorgar_a_app` en 0002, 0006, 0007 y 0008) alcanzan para el camino de lectura de `tramo`.
import path from "node:path";
import { type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba, ROLES } from "@crm/db/pruebas";
import { relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registrarSegmentoDeCapa } from "./aplicacion/capas.ts";
import { asignarResponsable } from "./aplicacion/responsables.ts";
import { cambiarSituacion } from "./aplicacion/situacion.ts";
import { registrarTramo } from "./aplicacion/tramos.ts";
import { registrarZona } from "./aplicacion/zonas.ts";
import { crearConsultasDeRed } from "./consultas.ts";
import { FUERA_DE_LA_CONCESION } from "./contratos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../..");
const ACTOR = { actor: "usuario:vyo-1" };
const RELOJ = relojFijo("2027-03-10T15:00:00Z");

let base: BaseDePrueba;
let tramoId: string;
const consultas = crearConsultasDeRed();

/** Las tablas de un consumidor de otro módulo, que no tienen nada que ver con las de la red. */
type TablasDelConsumidor = { "consumidor.sucesos": { id: string } };

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  // Se siembra con la conexión dueña, como en `consultas.test.ts`.
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaRamal(trx, { id: "u-troncal", linea: "urquiza", nombre: "Troncal" });
  });
  // PBCP Urquiza anexo 1, p. 22: la troncal llega hasta Garupá km 582,400.
  ({ tramoId } = await registrarTramo(
    base.db,
    {
      ramal: "u-troncal",
      kmDesde: 300,
      kmHasta: 582.4,
      origen: { tipo: "anexo-i", linea: "urquiza", pagina: 22, fila: 3 },
      vigenteDesde: "2026-01-01",
    },
    ACTOR,
  ));
  // REQ-RED-005: la situación cambia en el tiempo; la consulta tiene que leer la que regía en la fecha.
  const comun = { tramoId, acto: "Nota AC 1/2027", fundamento: "Carga inicial" };
  await cambiarSituacion(
    base.db,
    { ...comun, situacion: "en-operacion", causa: "Anexo I", actoFecha: "2027-01-01" },
    ACTOR,
    RELOJ,
  );
  await cambiarSituacion(
    base.db,
    { ...comun, situacion: "clausurado-transitorio", causa: "Intrusiones", actoFecha: "2027-02-01" },
    ACTOR,
    RELOJ,
  );
  // REQ-RED-006: un subcontratista de mantenimiento en parte de la troncal; la circulación queda por defecto.
  await asignarResponsable(
    base.db,
    {
      ramal: "u-troncal",
      kmDesde: 450,
      kmHasta: 582.4,
      funcion: "mantenimiento",
      empresa: "via-litoral",
      tipo: "subcontratista",
      acto: "Contrato de subcontratación 3/2027",
      actoFecha: "2027-03-10",
      autorizacion: { acto: "Resolución MT 12/2027", fecha: "2027-03-01" },
    },
    ACTOR,
    RELOJ,
  );
  // REQ-RED-008, REQ-RED-009 y REQ-RED-021: capas sembradas en el km consultado, para que no salgan vacías.
  for (const [capa, valor] of [
    ["clase", { recibida: "II", actual: "III", exigida: "IV" }],
    ["velocidad", { kmPorHora: 45 }],
    ["carga-por-eje", { toneladas: 20 }],
  ] as const) {
    await registrarSegmentoDeCapa(
      base.db,
      {
        capa,
        ramal: "u-troncal",
        kmDesde: 450,
        kmHasta: 550,
        valor: valor as never,
        vigenteDesde: "2026-06-01",
        acto: "Técnico anexo III",
        actoFecha: "2026-05-01",
      },
      ACTOR,
      relojFijo("2026-06-01T15:00:00Z"),
    );
  }
  await registrarZona(
    base.db,
    {
      linea: "urquiza",
      codigo: "division-6",
      nombre: "División 6",
      fuente: "PBCP Urquiza, divisiones",
      limites: [{ ramal: "u-troncal", kmDesde: 450, kmHasta: 582.4 }],
      vigenteDesde: "2026-06-01",
    },
    ACTOR,
    relojFijo("2026-06-01T15:00:00Z"),
  );
});

afterAll(() => base?.cerrar());

/** Lo que un consumidor de otro módulo lee como `crm_app`, dentro de su propia transacción. */
function comoApp(ubicacion: { ramal: string; km: number; fecha: string }) {
  const consumidor = base.dbApp as unknown as Kysely<TablasDelConsumidor>;
  return consumidor.transaction().execute(async (trx) => {
    // La lectura corre de verdad como crm_app, no como la dueña de la base.
    const { rows } = await sql<{ usuario: string }>`select current_user as usuario`.execute(trx);
    expect(rows[0]?.usuario).toBe(ROLES.app);
    return consultas.tramo(trx, ubicacion);
  });
}

describe("ConsultasDeRed.tramo como crm_app", () => {
  it("REQ-RED-005 y REQ-RED-006: como crm_app, el tramo del km trae la situación a la fecha, los responsables y las capas, igual que la conexión dueña", async () => {
    const ubicacion = { ramal: "u-troncal", km: 500, fecha: "2027-06-01" };
    const comoDuena = await consultas.tramo(base.db, ubicacion);
    const leido = await comoApp(ubicacion);

    expect(leido).toEqual(comoDuena);
    // Las dos lecturas traen todo lo sembrado: si el puerto devolviera vacío por un permiso, no se compararía nada.
    expect(leido).toMatchObject({
      dentro: true,
      tramo: { tramoId },
      situacion: { situacion: "clausurado-transitorio" },
      responsables: {
        mantenimiento: { porDefecto: false, empresa: "via-litoral", tipo: "subcontratista" },
        circulacion: { porDefecto: true, empresa: "concesionaria" },
      },
      clase: [{ valor: { recibida: "II", actual: "III", exigida: "IV" } }],
      velocidad: [{ valor: { kmPorHora: 45 } }],
      cargaPorEje: [{ valor: { toneladas: 20 } }],
      zona: { codigo: "division-6", nombre: "División 6" },
    });
  });

  it("REQ-RED-005: como crm_app, la situación es la que regía en la fecha consultada", async () => {
    const situacionEl = async (fecha: string) => {
      const lugar = await comoApp({ ramal: "u-troncal", km: 500, fecha });
      return lugar.dentro ? (lugar.situacion?.situacion ?? null) : lugar.situacion;
    };
    expect(await situacionEl("2026-12-31")).toBeNull();
    expect(await situacionEl("2027-01-31")).toBe("en-operacion");
    expect(await situacionEl("2027-02-01")).toBe("clausurado-transitorio");
  });

  it("REQ-RED-005: como crm_app, una ubicación fuera de la concesión llega marcada", async () => {
    // Más allá de Garupá: Posadas km 598,199 (PBCP Urquiza anexo 1, p. 45).
    const ubicacion = { ramal: "u-troncal", km: 598.199, fecha: "2027-06-01" };
    const leido = await comoApp(ubicacion);
    expect(leido).toEqual({ ...ubicacion, dentro: false, situacion: FUERA_DE_LA_CONCESION });
    expect(leido).toEqual(await consultas.tramo(base.db, ubicacion));
  });
});
