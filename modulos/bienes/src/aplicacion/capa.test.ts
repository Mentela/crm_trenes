// Ubicador de la capa (T1-190): un km resuelto por un tramo ya conocido no hereda los campos propios de otro km. RED se
// reemplaza por su puerto (`consultasDeRed.tramo`), que devuelve por cada km sus campos propios; no hay base en juego.
import { FUERA_DE_LA_CONCESION, type UbicacionEnLaRed } from "@crm/red-ferroviaria/contratos";
import { describe, expect, it } from "vitest";
import { crearUbicador } from "./capa.ts";

const FECHA = "2027-03-01";

/** Una RED de prueba: un tramo [50, 100) en el C-3 y, por cada km, campos que dependen del km (progresiva, zona). */
function redDePrueba() {
  const preguntados: number[] = [];
  const consultar = async (ramal: string, km: number): Promise<UbicacionEnLaRed> => {
    preguntados.push(km);
    if (km < 50 || km >= 100) {
      return { ramal, km, fecha: FECHA, dentro: false, situacion: FUERA_DE_LA_CONCESION } as UbicacionEnLaRed;
    }
    // Lo justo para la capa más campos propios del km; el resto de `UbicacionEnLaRed` no hace falta acá.
    return {
      ramal,
      km,
      fecha: FECHA,
      dentro: true,
      tramo: { tramoId: "trm_c3", linea: "belgrano", ramal, kmDesde: 50, kmHasta: 100, versionId: "v1" },
      situacion: { tramoId: "trm_c3", situacion: "en-operacion" },
      zona: { zonaId: `zona-del-km-${km}` },
    } as unknown as UbicacionEnLaRed;
  };
  return { preguntados, ubicar: crearUbicador(consultar) };
}

describe("ubicador de la capa de bienes", () => {
  it("REQ-BIE-008: dos km del mismo tramo comparten el tramo y su situación, no los campos propios de cada km", async () => {
    const { preguntados, ubicar } = redDePrueba();
    const primero = await ubicar("c3", 60);
    const segundo = await ubicar("c3", 70);

    // Una consulta por tramo (T1-102): el km 70 cae por dentro del tramo que ya resolvió el km 60.
    expect(preguntados).toEqual([60]);
    const esperado = {
      dentro: true,
      tramo: { tramoId: "trm_c3", kmDesde: 50, kmHasta: 100 },
      situacion: "en-operacion",
    };
    expect(primero).toEqual(esperado);
    expect(segundo).toEqual(esperado);
    // Ni la progresiva ni la zona del km 60 llegan al km 70 (ni al 60: la capa no las usa).
    for (const ubicacion of [primero, segundo]) {
      expect(Object.keys(ubicacion).sort()).toEqual(["dentro", "situacion", "tramo"]);
    }
  });

  it("REQ-BIE-008: fuera de la concesión y en el extremo de un tramo se sigue preguntando a RED, km por km", async () => {
    const { preguntados, ubicar } = redDePrueba();
    await ubicar("c3", 60);
    expect(await ubicar("c3", 100)).toEqual({ dentro: false, tramo: null, situacion: null });
    expect(await ubicar("c3", 10)).toEqual({ dentro: false, tramo: null, situacion: null });
    await ubicar("c3", 10);
    // Otro ramal no reusa el tramo del C-3.
    await ubicar("c14", 60);
    expect(preguntados).toEqual([60, 100, 10, 60]);
  });
});
