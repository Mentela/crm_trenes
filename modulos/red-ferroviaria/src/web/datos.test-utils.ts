// Respuestas de la API de la red para los tests de las pantallas: los ramales, los tramos y la ficha con la forma que
// devuelven las rutas de T1-15 (`src/http/`), con valores de ejemplo de Belgrano.
import type { FichaDeUbicacion, RamalesPorLinea, TramoDeLaRed } from "./modelo.ts";
import { json, type Responder } from "./pruebas.test-utils.tsx";

export const RAMALES: RamalesPorLinea = {
  lineas: [
    {
      codigo: "belgrano",
      nombre: "Belgrano",
      ramales: [
        { id: "c3", nombre: "C3" },
        { id: "f1", nombre: "F1" },
      ],
    },
    { codigo: "urquiza", nombre: "Urquiza", ramales: [{ id: "u1", nombre: "U1" }] },
  ],
};

export const tramo = (cambios: Partial<TramoDeLaRed>): TramoDeLaRed => ({
  tramoId: "1",
  versionId: "1",
  linea: "belgrano",
  ramal: "c3",
  kmDesde: 0,
  kmHasta: 40,
  origen: { tipo: "anexo-i", linea: "belgrano", pagina: 22, fila: 3 },
  vigenteDesde: "2027-03-01",
  vigenteHasta: null,
  cambio: null,
  ...cambios,
});

/** Una ficha con todo cargado; `cambios` reemplaza lo que el test necesita. */
export const ficha = (cambios: Partial<Record<keyof FichaDeUbicacion, unknown>> = {}): FichaDeUbicacion =>
  ({
    ramal: "c3",
    km: 12.345,
    fecha: "2027-03-01",
    distanciaKm: 1,
    proyeccion: null,
    dentro: true,
    tramo: { ...tramo({}), versionId: "1" },
    situacion: {
      situacionId: "s1",
      tramoId: "1",
      linea: "belgrano",
      ramal: "c3",
      situacion: "en-operacion",
      causa: "Anexo I del PBCP",
      habilitacion: null,
      vigenteDesde: "2027-03-01",
      vigenteHasta: null,
    },
    responsables: {
      mantenimiento: {
        porDefecto: true,
        responsableId: null,
        empresa: "concesionaria",
        tipo: "concesionario",
        instrumento: { acto: "Contrato de concesión", fecha: null },
        autorizacion: null,
        kmDesde: 0,
        kmHasta: 40,
        vigenteDesde: "2027-03-01",
        vigenteHasta: null,
      },
      circulacion: {
        porDefecto: false,
        responsableId: "r1",
        empresa: "Trenes Argentinos Operaciones",
        tipo: "operador-de-pasajeros",
        instrumento: { acto: "Convenio 12/2027", fecha: "2027-02-01" },
        autorizacion: null,
        kmDesde: 10,
        kmHasta: 20,
        vigenteDesde: "2027-03-01",
        vigenteHasta: null,
      },
    },
    clase: [
      {
        segmentoId: "c1",
        via: "unica",
        kmDesde: 10,
        kmHasta: 15,
        valor: { recibida: "II", actual: "III", exigida: "IV" },
        vigenteDesde: "2027-03-01",
        vigenteHasta: null,
        meta: null,
      },
    ],
    velocidad: [
      {
        segmentoId: "v1",
        via: "unica",
        kmDesde: 10,
        kmHasta: 15,
        valor: { kmPorHora: 60 },
        vigenteDesde: "2027-03-01",
        vigenteHasta: null,
      },
    ],
    cargaPorEje: "sin dato",
    jurisdiccion: {
      provincia: { codigo: "AR-T", nombre: "Tucumán" },
      departamento: "Cruz Alta",
      municipio: null,
      segmento: { jurisdiccionId: "j1", kmDesde: 0, kmHasta: 40, fuente: "IGN" },
    },
    zona: {
      zonaId: "z1",
      linea: "belgrano",
      codigo: "NOA-1",
      nombre: "División Tucumán",
      limite: { ramal: "c3", kmDesde: 0, kmHasta: 40 },
      vigenteDesde: "2027-03-01",
      vigenteHasta: null,
    },
    estaciones: [
      {
        estacionId: "e1",
        nombre: "Cevil Pozo",
        ramal: "c3",
        km: 12.5,
        distanciaKm: 0.155,
        tipo: "estacion",
        coordenadas: null,
        vigenteDesde: "2020-01-01",
        vigenteHasta: null,
      },
    ],
    pasosANivel: [
      {
        pasoANivelId: "p1",
        linea: "belgrano",
        ramal: "c3",
        km: 12,
        distanciaKm: 0.345,
        denominacion: "Ruta 9",
        tipo: "vehicular",
        caracter: "publico",
        proteccion: "barrera-automatica",
        zonaUrbana: true,
      },
    ],
    obrasDeArte: [
      {
        obraDeArteId: "o1",
        linea: "belgrano",
        ramal: "c3",
        km: 13,
        distanciaKm: 0.655,
        tipo: "puente-metalico",
        tablero: "abierto",
        alcance: "concesion",
        calificacion: {
          calificacion: "regular",
          valorOriginal: "R",
          fecha: "2026-01-01",
          origen: "inventario-inicial",
        },
      },
    ],
    ...cambios,
  }) as FichaDeUbicacion;

/**
 * Responde como la API de la red: los ramales, los tramos del ramal pedido, la situación de esos tramos en lote
 * (GET /red/situaciones; `situacionEn` dice cuál regía en el km medio de cada tramo, y `null` que no tiene) y la ficha.
 */
export function redDePrueba(opciones: {
  ramales?: RamalesPorLinea;
  tramos?: (ramal: string, fecha: string) => TramoDeLaRed[];
  situacionEn?: (km: number) => string | null;
  cercanos?: Partial<FichaDeUbicacion>;
  ficha?: (url: URL) => FichaDeUbicacion;
}): Responder {
  return (url) => {
    const p = url.searchParams;
    if (url.pathname === "/api/red/ramales") return json(opciones.ramales ?? RAMALES);
    const tramosDe = () => opciones.tramos?.(p.get("ramal") ?? "", p.get("fecha") ?? "") ?? [tramo({})];
    if (url.pathname === "/api/red/tramos") {
      return json({ fecha: p.get("fecha"), tramos: tramosDe(), siguiente: null });
    }
    if (url.pathname === "/api/red/situaciones") {
      const situaciones = tramosDe().flatMap((t) => {
        const situacion = opciones.situacionEn ? opciones.situacionEn((t.kmDesde + t.kmHasta) / 2) : "en-operacion";
        if (situacion === null) return [];
        return [{ ...(ficha().situacion as object), situacionId: `s${t.tramoId}`, tramoId: t.tramoId, situacion }];
      });
      return json({ fecha: p.get("fecha"), ramal: p.get("ramal"), situaciones });
    }
    if (url.pathname === "/api/red/ficha") {
      const km = Number(p.get("km"));
      if (p.get("distanciaKm") === "0") {
        const situacion = opciones.situacionEn?.(km) ?? "en-operacion";
        return json(
          ficha({
            km,
            situacion: situacion === null ? null : { ...(ficha().situacion as object), situacion },
            estaciones: [],
            pasosANivel: [],
            obrasDeArte: [],
          }),
        );
      }
      if (opciones.ficha) return json(opciones.ficha(url));
      return json({ ...ficha({ km, ramal: p.get("ramal") }), ...opciones.cercanos });
    }
    return json({ title: "No existe", status: 404, codigo: "no-encontrado" }, 404);
  };
}
