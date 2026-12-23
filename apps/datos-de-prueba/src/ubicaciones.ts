// Dónde pasan los sucesos: ramales y progresivas de docs/fuentes/hallazgos (cada uno con su cita). La red todavía no
// se puede cargar (README, «Lo que falta»): estos lugares no tienen tramo y el sistema los marca fuera de la concesión.
//
// Los ramales `prueba-…` son inventados: para San Martín las fuentes dan las progresivas por división, sin el código
// del ramal. El resto son códigos del pliego.

export type Linea = "belgrano" | "san-martin" | "urquiza";

export type Ubicacion = { ramal: string; desde: number; hasta: number; entre: readonly [string, string] };

export const UBICACIONES: Record<Linea, readonly Ubicacion[]> = {
  belgrano: [
    // 10_PBCP_LB.md, obras LGB 1 y 2.
    { ramal: "cc", desde: 537.5, hasta: 600, entre: ["San Francisco", "Río Primero"] },
    // 10_PBCP_LB.md, obra LGB 3.
    { ramal: "cc", desde: 906, hasta: 920, entre: ["Deán Funes", "Recreo"] },
    // 09_PETG_p501-608.md, LGB 6.
    { ramal: "c", desde: 976.203, hasta: 1057.2, entre: ["Metán", "General Güemes"] },
    // 09_PETG_p501-608.md, LGB 7.
    { ramal: "c", desde: 0, hasta: 38.5, entre: ["Santa Fe", "San Justo"] },
    // 18_OCR_PBCP_LB_p171-245.md: del empalme de los ramales C3 y S1 a Barranqueras.
    { ramal: "c3", desde: 964, hasta: 986.4, entre: ["Empalme C3/S1", "Barranqueras"] },
  ],
  "san-martin": [
    // 09_PETG_p501-608.md, LSM 1, 2, 4 y 11: la progresiva es de la división; el código del ramal, inventado.
    { ramal: "prueba-div31", desde: 112.5, hasta: 223.023, entre: ["Cabred", "Membrillar"] },
    { ramal: "prueba-div32", desde: 310, hasta: 367.012, entre: ["Membrillar", "Rufino"] },
    { ramal: "prueba-div35", desde: 831.2, hasta: 852, entre: ["Beazley", "Alto Verde"] },
    { ramal: "prueba-div66", desde: 0, hasta: 83.5, entre: ["Rufino", "Empalme Venado Tuerto"] },
  ],
  urquiza: [
    // 13_PBCP_LU.md, obras LGU 2 y 3.
    { ramal: "uc", desde: 22.1, hasta: 76.4, entre: ["Concordia", "Paso de los Libres"] },
    // 19_OCR_PBCP_LSM_LU.md: Paso de los Libres en el km 251,412 y Garupá en el 581,555.
    { ramal: "uc", desde: 251.412, hasta: 581.555, entre: ["Paso de los Libres", "Garupá"] },
    // 19_OCR_PBCP_LSM_LU.md.
    { ramal: "ua", desde: 46.5, hasta: 97.4, entre: ["Pilar", "Zárate"] },
  ],
};
