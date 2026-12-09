import type { Page, Route } from "@playwright/test";

// API de red ferroviaria de prueba para los e2e: atiende `/api/red/*` dentro del navegador de Playwright (page.route),
// como las de bienes y ambiente. En los e2e no corre la API (los tokens no tienen firma válida): las rutas se prueban
// contra la base en `modulos/red-ferroviaria/src/http/`. Lo que importa acá es el lado de la web: que el selector de
// alcance y las páginas de la red pidan lo que corresponde, con el token, y muestren lo que responde.
//
// También atiende la situación de los tramos de un ramal (`GET /red/situaciones`, T1-101 y T1-170), la capa de la
// concesión, las importaciones con su informe y los listados para relevar del mapa y del informe de carga (T1-64),
// filtrados por las líneas del token y por la línea pedida.
//
// Como la API real, `GET /red/ramales` filtra por los claims `lineas` y `ramales` del token, comparando el id tal cual
// (`condicionDeAlcance` de @crm/db). Las respuestas tienen la forma de los esquemas de
// `modulos/red-ferroviaria/src/http/esquemas.ts`, con datos sintéticos: los ids de ramal en minúsculas, como los exige
// la base (`red.ramales.id`).

const SIN_RESTRICCION = "sin-restriccion";

type Ramal = { id: string; nombre: string };
type Linea = { codigo: string; nombre: string; ramales: Ramal[] };

/** La red sintética: Belgrano con dos ramales y Urquiza con uno. San Martín todavía sin ramales cargados. */
export const RED: readonly Linea[] = [
  {
    codigo: "belgrano",
    nombre: "Belgrano",
    ramales: [
      { id: "c3", nombre: "C3" },
      { id: "f1", nombre: "F1" },
    ],
  },
  { codigo: "urquiza", nombre: "Urquiza", ramales: [{ id: "u1", nombre: "U1" }] },
];

/** Hasta dónde llega cada ramal sintético: un solo tramo concesionado desde el km 0. */
const LARGO_KM: Record<string, number> = { c3: 40, f1: 25, u1: 30 };

const VIGENCIA = "2020-01-01";

/**
 * El ramal C6 de Belgrano, de prueba (T1-170), solo con `conRamalDeTramosCortos()`: dos tramos de menos de 100 m entre
 * dos largos y un hueco sin tramo concesionado del km 8,140 al 10,000, para probar que la tira no se pisa ni se sale.
 * Cada tramo con la situación que le da GET /red/situaciones; el último no tiene situación registrada (`null`).
 */
const RAMAL_DE_TRAMOS_CORTOS: Ramal = { id: "c6", nombre: "C6" };
const TRAMOS_DE_C6: readonly { sufijo: string; kmDesde: number; kmHasta: number; situacion: string | null }[] = [
  { sufijo: "t1", kmDesde: 0, kmHasta: 8, situacion: "en-operacion" },
  { sufijo: "t2", kmDesde: 8, kmHasta: 8.06, situacion: "a-la-demanda" },
  { sufijo: "t3", kmDesde: 8.06, kmHasta: 8.14, situacion: "sin-operacion" },
  { sufijo: "t4", kmDesde: 10, kmHasta: 20, situacion: null },
];

/** Los claims del token (sin verificar la firma: eso lo hace la API real). */
function claimsDe(autorizacion: string | null): { lineas: string[] | string; ramales: string[] | string } | null {
  const token = autorizacion?.replace(/^Bearer /, "");
  const carga = token?.split(".")[1];
  if (!carga) return null;
  const claims = JSON.parse(Buffer.from(carga, "base64url").toString("utf8")) as Record<string, unknown>;
  const ambito = (v: unknown) => (Array.isArray(v) ? (v.includes("*") ? SIN_RESTRICCION : (v as string[])) : []);
  return { lineas: ambito(claims.lineas), ramales: ambito(claims.ramales) };
}

const permite = (ambito: string[] | string, valor: string) => ambito === SIN_RESTRICCION || ambito.includes(valor);

/** El F1 sintético no opera (REQ-RED-005): el mapa lo pinta en rojo cortado y la tabla lo dice en palabras. */
const NO_OPERA = new Set(["f1"]);

type TramoSintetico = { tramoId: string; kmDesde: number; kmHasta: number; situacion: string | null };

/** Los tramos de un ramal en el orden de sus km: un solo tramo desde el km 0, salvo el C6 de prueba. */
function tramosSinteticosDe(ramal: string): TramoSintetico[] {
  if (ramal === RAMAL_DE_TRAMOS_CORTOS.id) {
    return TRAMOS_DE_C6.map(({ sufijo, ...t }) => ({ tramoId: `${ramal}-${sufijo}`, ...t }));
  }
  const situacion = NO_OPERA.has(ramal) ? "sin-operacion" : "en-operacion";
  return [{ tramoId: `${ramal}-tramo`, kmDesde: 0, kmHasta: LARGO_KM[ramal] ?? 10, situacion }];
}

/** Un tramo con la forma de `GET /red/tramos`. */
const tramoDe = (linea: string, ramal: string, t: TramoSintetico) => ({
  tramoId: t.tramoId,
  versionId: `${t.tramoId}-v1`,
  linea,
  ramal,
  kmDesde: t.kmDesde,
  kmHasta: t.kmHasta,
  origen: { tipo: "anexo-i", linea, pagina: 22, fila: 3 },
  vigenteDesde: VIGENCIA,
  vigenteHasta: null,
  cambio: null,
});

/** La situación de un tramo con la forma de las de `GET /red/situaciones` (y de la ficha); nula si no tiene. */
const situacionDe = (linea: string, ramal: string, t: TramoSintetico) =>
  t.situacion === null
    ? null
    : {
        situacionId: `${t.tramoId}-s1`,
        tramoId: t.tramoId,
        linea,
        ramal,
        situacion: t.situacion,
        causa: "Anexo I del PBCP",
        habilitacion: null,
        vigenteDesde: VIGENCIA,
        vigenteHasta: null,
      };

/** `GET /red/situaciones`: una por tramo con situación cargada, en el orden de los tramos por km (`situacionesDelRamal`). */
const situacionesDe = (linea: string, ramal: string, fecha: string) => ({
  fecha,
  ramal,
  situaciones: tramosSinteticosDe(ramal).flatMap((t) => situacionDe(linea, ramal, t) ?? []),
});

/** La ficha de una ubicación: el tramo, su situación y lo cercano (una estación, un PaN y una OdA del ramal). */
function fichaDe(linea: string, ramal: string, km: number, fecha: string, distanciaKm: number) {
  const sintetico = tramosSinteticosDe(ramal).find((t) => km >= t.kmDesde && km <= t.kmHasta);
  const tramo = sintetico ? tramoDe(linea, ramal, sintetico) : null;
  const cerca = (kmDelElemento: number) => Math.abs(kmDelElemento - km) <= distanciaKm;
  const responsable = tramo && {
    porDefecto: true,
    responsableId: null,
    empresa: "concesionaria",
    tipo: "concesionario",
    instrumento: { acto: "Contrato de concesión", fecha: null },
    autorizacion: null,
    kmDesde: tramo.kmDesde,
    kmHasta: tramo.kmHasta,
    vigenteDesde: VIGENCIA,
    vigenteHasta: null,
  };
  return {
    ramal,
    km,
    fecha,
    distanciaKm,
    proyeccion: null,
    dentro: tramo !== null,
    tramo,
    situacion: sintetico ? situacionDe(linea, ramal, sintetico) : null,
    responsables: responsable ? { mantenimiento: responsable, circulacion: responsable } : null,
    clase: "sin dato",
    velocidad: "sin dato",
    cargaPorEje: "sin dato",
    jurisdiccion: null,
    zona: null,
    estaciones: cerca(12.5)
      ? [
          {
            estacionId: `${ramal}-e1`,
            nombre: "Estación Prueba Norte",
            ramal,
            km: 12.5,
            distanciaKm: Math.abs(12.5 - km),
            tipo: "estacion",
            coordenadas: null,
            vigenteDesde: VIGENCIA,
            vigenteHasta: null,
          },
        ]
      : [],
    pasosANivel: cerca(12)
      ? [
          {
            pasoANivelId: `${ramal}-p1`,
            linea,
            ramal,
            km: 12,
            distanciaKm: Math.abs(12 - km),
            denominacion: "Camino vecinal de prueba",
            tipo: "vehicular",
            caracter: "publico",
            proteccion: "barrera-automatica",
            zonaUrbana: false,
          },
        ]
      : [],
    obrasDeArte: [],
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Mapa e informe de carga (T1-17, T1-64): la capa de la concesión, las importaciones con su informe y los listados
// para relevar, con la forma de `GET /red/capa`, `/red/importaciones` y `/red/relevar/*`.

/** Dónde se dibuja cada ramal: un eje recto sintético (no son coordenadas del pliego). U1 todavía sin eje. */
const EJE: Record<string, [number, number][]> = {
  c3: [
    [-61, -26],
    [-61.1, -26.35],
  ],
  f1: [
    [-60.8, -26.1],
    [-60.6, -26.3],
  ],
};

function capaDe(lineas: readonly Linea[], fecha: string) {
  const tramos = lineas.flatMap((l) =>
    l.ramales.flatMap((r) =>
      tramosSinteticosDe(r.id).map((t) => ({
        tramoId: t.tramoId,
        linea: l.codigo,
        ramal: r.id,
        kmDesde: t.kmDesde,
        kmHasta: t.kmHasta,
        operativo: t.situacion !== "sin-operacion",
      })),
    ),
  );
  return {
    type: "FeatureCollection",
    fecha,
    sistema: { nombre: "wgs84", epsg: 4326 },
    features: tramos
      .filter((t) => EJE[t.ramal])
      .map((t) => ({
        type: "Feature",
        geometry: { type: "LineString", coordinates: EJE[t.ramal] },
        properties: { ...t, longitudM: (t.kmHasta - t.kmDesde) * 1000 },
      })),
    sinGeometria: tramos.filter((t) => !EJE[t.ramal]).map((t) => ({ ...t, motivo: "sin-eje" })),
  };
}

/** Las importaciones sintéticas, de la más nueva a la más vieja: el listado de ramales de Belgrano y los PaN de Urquiza. */
const IMPORTACIONES = [
  {
    importacionId: "12",
    linea: "belgrano",
    listado: "ramales",
    archivo: "Listado de prueba Belgrano, p. 22",
    huella: "a".repeat(64),
    vigenteDesde: "2027-01-01",
    registradoEn: "2027-01-02T15:00:00.000Z",
    filas: { leidas: 10, cargadas: 8, observadas: 1, rechazadas: 1, totales: 2 },
    informe: {
      archivo: "Listado de prueba Belgrano, p. 22",
      filas: { leidas: 10, cargadas: 8, observadas: 1, rechazadas: 1, totales: 2 },
      entradas: [
        {
          archivo: "Listado de prueba Belgrano, p. 22",
          lineaDelArchivo: 3,
          pagina: 22,
          fila: 3,
          texto: ";;0;0",
          estado: "rechazada",
          motivo: "sin-ramal",
          detalle: "La fila no trae el ramal",
        },
        {
          archivo: "Listado de prueba Belgrano, p. 22",
          lineaDelArchivo: 7,
          pagina: 22,
          fila: 7,
          texto: "C3;40;45;6",
          estado: "observada",
          motivo: "longitud-distinta",
          detalle: "Imprime 6 km; de 40 a 45 son 5 km",
        },
      ],
      huecos: [{ ramal: "c3", kmDesde: 40, kmHasta: 45, longitud: 5 }],
      totales: {
        enOperacion: { impreso: 60, calculado: 60, diferencia: 0 },
        kmDeRamal: { impreso: 66, calculado: 65, diferencia: -1 },
      },
    },
  },
  {
    importacionId: "11",
    linea: "urquiza",
    listado: "pasos-a-nivel",
    archivo: "Listado de prueba Urquiza, p. 40",
    huella: "b".repeat(64),
    vigenteDesde: "2027-01-01",
    registradoEn: "2027-01-01T13:00:00.000Z",
    filas: { leidas: 4, cargadas: 4, observadas: 0, rechazadas: 0 },
    informe: { archivo: "Listado de prueba Urquiza, p. 40", filas: { leidas: 4, cargadas: 4 }, entradas: [] },
  },
];

/** Lo que falta relevar en la red sintética: km sin clase de vía en C3 y un PaN de C3 sin protección cargada. */
function huecosDe(lineas: readonly Linea[], fecha: string) {
  const ve = (linea: string) => lineas.some((l) => l.codigo === linea);
  return {
    fecha,
    capas: ve("belgrano")
      ? [
          {
            capa: "clase",
            linea: "belgrano",
            km: 10,
            huecos: [{ tramoId: "c3-tramo", ramal: "c3", kmDesde: 30, kmHasta: 40, longitud: 10 }],
          },
        ]
      : [],
    jurisdiccion: [],
    zonas: [],
  };
}

function sinDatoDe(lineas: readonly Linea[], fecha: string) {
  const ve = (linea: string) => lineas.some((l) => l.codigo === linea);
  return {
    fecha,
    superestructura: [],
    pasosANivel: ve("belgrano")
      ? [
          {
            pasoANivelId: "c3-p1",
            linea: "belgrano",
            ramal: "c3",
            km: 12,
            denominacion: "Camino vecinal de prueba",
            campos: [{ campo: "proteccion", texto: "" }],
          },
        ]
      : [],
    obrasDeArte: [],
  };
}

export type Pedido = { ruta: string; consulta: URLSearchParams; autorizacion: string | null };

export class ApiDeRedFalsa {
  /** Cada pedido que llegó, para comprobar lo que manda la web y el token que adjunta. */
  readonly pedidos: Pedido[] = [];
  /** Mientras es un número, `GET /red/ramales` responde ese estado de error (la red no responde). */
  falla: number | null = null;
  /** Mientras es un número, `GET /red/capa` responde ese estado de error (el mapa no tiene datos). */
  fallaLaCapa: number | null = null;
  /** La red que sirve: la sintética, más el ramal C6 de prueba con `conRamalDeTramosCortos()`. */
  private red: readonly Linea[] = RED;

  constructor(
    private readonly page: Page,
    /** El access token de la sesión: la API de prueba rechaza con 401 lo que llegue sin él, como la real. */
    private readonly token: string,
  ) {}

  /**
   * Suma a Belgrano el ramal C6 de prueba, con tramos de menos de 100 m y un hueco (T1-170). Va aparte para no cambiar
   * lo que ven los demás journeys (las opciones del selector y la capa del mapa).
   */
  conRamalDeTramosCortos(): this {
    this.red = RED.map((l) =>
      l.codigo === "belgrano" ? { ...l, ramales: [...l.ramales, RAMAL_DE_TRAMOS_CORTOS] } : l,
    );
    return this;
  }

  async instalar(): Promise<this> {
    await this.page.route("**/api/red/**", (route) => this.atender(route));
    return this;
  }

  private async atender(route: Route) {
    const pedido = route.request();
    const url = new URL(pedido.url());
    const ruta = url.pathname.replace(/^\/api/, "");
    const autorizacion = pedido.headers().authorization ?? null;
    this.pedidos.push({ ruta, consulta: url.searchParams, autorizacion });
    if (autorizacion !== `Bearer ${this.token}`) return problema(route, 401, "No autenticado");
    const claims = claimsDe(autorizacion);
    if (!claims) return problema(route, 401, "No autenticado");
    // Los ramales que el token deja ver, con su línea.
    const lineas = this.red
      .filter((l) => permite(claims.lineas, l.codigo))
      .map((l) => ({ ...l, ramales: l.ramales.filter((r) => permite(claims.ramales, r.id)) }))
      .filter((l) => l.ramales.length > 0);
    const lineaDe = (ramal: string) => lineas.find((l) => l.ramales.some((r) => r.id === ramal))?.codigo;

    if (pedido.method() !== "GET") return problema(route, 405, "Solo lectura");
    if (ruta === "/red/ramales") {
      if (this.falla) return problema(route, this.falla, "La red no responde");
      return route.fulfill({ json: { lineas } });
    }
    const p = url.searchParams;
    // Mapa e informe de carga: por línea (la del alcance elegido, si la hay), de las líneas que el token deja ver.
    const pedida = p.get("linea");
    if (pedida !== null && !lineas.some((l) => l.codigo === pedida)) {
      return problema(route, 404, "No está en la red, o es de una línea fuera de tu alcance.");
    }
    const deLaLinea = lineas.filter((l) => pedida === null || l.codigo === pedida);
    const fechaPedida = p.get("fecha") ?? "";
    if (ruta === "/red/capa") {
      if (this.fallaLaCapa) return problema(route, this.fallaLaCapa, "La red no responde");
      return route.fulfill({ json: capaDe(deLaLinea, fechaPedida) });
    }
    if (ruta === "/red/importaciones") {
      const importaciones = IMPORTACIONES.filter((i) => deLaLinea.some((l) => l.codigo === i.linea)).map(
        ({ informe: _, ...resumen }) => resumen,
      );
      return route.fulfill({ json: { importaciones, siguiente: null } });
    }
    const importacion = /^\/red\/importaciones\/(\d+)$/.exec(ruta);
    if (importacion) {
      const encontrada = IMPORTACIONES.find(
        (i) => i.importacionId === importacion[1] && lineas.some((l) => l.codigo === i.linea),
      );
      if (!encontrada) return problema(route, 404, "No existe la importación, o es de una línea fuera de tu alcance.");
      return route.fulfill({ json: encontrada });
    }
    if (ruta === "/red/relevar/huecos") return route.fulfill({ json: huecosDe(deLaLinea, fechaPedida) });
    if (ruta === "/red/relevar/sin-dato") return route.fulfill({ json: sinDatoDe(deLaLinea, fechaPedida) });

    const ramal = p.get("ramal") ?? "";
    const linea = lineaDe(ramal);
    // Un ramal fuera del alcance es un 404, como en la API real (no se confirma que exista).
    if (!linea) return problema(route, 404, "No está en la red, o es de un ramal fuera de tu alcance.");
    const fecha = p.get("fecha") ?? "";
    if (ruta === "/red/tramos") {
      const tramos = tramosSinteticosDe(ramal).map((t) => tramoDe(linea, ramal, t));
      return route.fulfill({ json: { fecha, tramos, siguiente: null } });
    }
    if (ruta === "/red/situaciones") return route.fulfill({ json: situacionesDe(linea, ramal, fecha) });
    if (ruta === "/red/ficha") {
      const ficha = fichaDe(linea, ramal, Number(p.get("km")), fecha, Number(p.get("distanciaKm") ?? 1));
      return route.fulfill({ json: ficha });
    }
    return problema(route, 404, "No existe en la API de red de prueba");
  }
}

function problema(route: Route, estado: number, titulo: string) {
  return route.fulfill({
    status: estado,
    contentType: "application/problem+json",
    body: JSON.stringify({ type: "about:blank", title: titulo, status: estado }),
  });
}
