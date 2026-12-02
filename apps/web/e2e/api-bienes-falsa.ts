import type { Page, Route } from "@playwright/test";

// API de bienes de prueba para los e2e: atiende `/api/bienes/*` dentro del navegador de Playwright (page.route), como
// el Keycloak de prueba de oidc-falso.ts. En los e2e no corre la API (los tokens no tienen firma válida): las rutas se
// prueban contra la base en `modulos/bienes/src/http/`. Lo que importa acá es el lado de la web: que las pantallas
// montadas pidan lo que corresponde, con el token, y muestren lo que responde. Guarda estado: un relevamiento dado de
// alta (POST /bienes/relevamientos) aparece después en el listado del relevamiento.
//
// Las respuestas tienen la forma de los esquemas de la API (`modulos/bienes/src/http/esquemas*.ts`), con datos
// sintéticos: ni bienes ni personas reales.

type Coordenadas = { lat: number; lon: number };

export type BienFalso = {
  id: string;
  empresaId: string;
  clase: "transferido" | "instrumental" | "material" | "incorporado" | "resultante_de_obra";
  linea: string;
  tipo: string;
  descripcion: string;
  ramal: string | null;
  km: number | null;
  coordenadas: Coordenadas | null;
  actoDeAfectacion: { referencia: string; fecha: string } | null;
  version: number;
  tramoId: string | null;
  autor: string;
  vigenteDesde: string;
  vigenteHasta: string | null;
};

type Carga = { tipo: "contrato" | "gravamen"; descripcion: string; referencia: string | null };

export type RelevamientoFalso = {
  id: string;
  bienId: string;
  empresaId: string;
  existencia: "verificada" | "faltante" | "no_relevada";
  estadoFisico: string | null;
  estadoJuridico: string | null;
  contratosYGravamenes: Carga[];
  fecha: string | null;
  responsable: string | null;
  version: number;
  registradoPor: string;
  registradoEn: string;
  actualizadoPor: string;
  actualizadoEn: string;
};

/** El tramo del anexo I que contiene un km, con su situación en RED (lo que responde `ConsultasDeRed.tramo`). */
export type TramoFalso = {
  tramoId: string;
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  situacion: string | null;
  estado: "en_operacion" | "sin_operacion" | "en_traspaso" | "sin_situacion";
};

const bien = (datos: Partial<BienFalso> & Pick<BienFalso, "id" | "descripcion">): BienFalso => ({
  empresaId: "concesionaria",
  clase: "transferido",
  linea: "belgrano",
  tipo: "obra_de_arte",
  ramal: "c3",
  km: 120.5,
  coordenadas: null,
  actoDeAfectacion: null,
  version: 1,
  tramoId: "c3-100-150",
  autor: "usuario:importacion",
  vigenteDesde: "2026-07-01T03:00:00.000Z",
  vigenteHasta: null,
  ...datos,
});

/** El inventario sintético: bienes transferidos y de otras clases, ubicados por km, por coordenadas o por línea. */
export const BIENES: readonly BienFalso[] = [
  bien({ id: "bie_puente_c3", descripcion: "Puente ferroviario sobre arroyo Las Garzas", km: 120.5 }),
  bien({
    id: "bie_estacion_c3",
    tipo: "estacion",
    descripcion: "Estación Villa Prueba",
    km: 101.25,
    tramoId: "c3-100-150",
  }),
  bien({
    id: "bie_alcantarilla_c3",
    descripcion: "Alcantarilla de hormigón",
    km: 160,
    tramoId: "c3-150-200",
  }),
  // Ubicado por ramal y km, pero el ramal C12 no tiene ningún tramo del anexo I: la capa lo responde fuera de la
  // concesión (REQ-BIE-008; circular 5, consulta 62), sin tramo ni situación, como la API real.
  bien({
    id: "bie_terraplen_c12",
    descripcion: "Terraplén de un desvío fuera del anexo I",
    ramal: "c12",
    km: 45.3,
    tramoId: null,
  }),
  bien({
    id: "bie_galpon",
    tipo: "inmueble",
    descripcion: "Galpón de material rodante",
    ramal: null,
    km: null,
    tramoId: null,
    coordenadas: { lat: -31.41, lon: -64.19 },
  }),
  bien({
    id: "bie_nivel",
    clase: "instrumental",
    tipo: "instrumental",
    descripcion: "Nivel óptico de vía",
    ramal: null,
    km: null,
    tramoId: null,
  }),
];

export const TRAMOS: readonly TramoFalso[] = [
  {
    tramoId: "c3-100-150",
    ramal: "c3",
    kmDesde: 100,
    kmHasta: 150,
    situacion: "en-operacion",
    estado: "en_operacion",
  },
  {
    tramoId: "c3-150-200",
    ramal: "c3",
    kmDesde: 150,
    kmHasta: 200,
    situacion: "sin-operacion",
    estado: "sin_operacion",
  },
];

/** Hoy en la Argentina (UTC−3 todo el año), AAAA-MM-DD: la fecha de la capa sin fecha pedida. */
const hoyArgentina = () => new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);

export type Pedido = { metodo: string; ruta: string; consulta: URLSearchParams; autorizacion: string | null };

export class ApiDeBienesFalsa {
  /** Cada pedido que llegó, para comprobar los filtros que manda cada pantalla y el token que adjunta. */
  readonly pedidos: Pedido[] = [];
  readonly relevamientos = new Map<string, RelevamientoFalso>();

  constructor(
    private readonly page: Page,
    /** El access token de la sesión: la API de prueba rechaza con 401 lo que llegue sin él, como la real. */
    private readonly token: string,
  ) {}

  async instalar(): Promise<this> {
    await this.page.route("**/api/bienes/**", (route) => this.atender(route));
    return this;
  }

  private async atender(route: Route) {
    const pedido = route.request();
    const url = new URL(pedido.url());
    const ruta = url.pathname.replace(/^\/api/, "");
    const autorizacion = pedido.headers().authorization ?? null;
    this.pedidos.push({ metodo: pedido.method(), ruta, consulta: url.searchParams, autorizacion });
    if (autorizacion !== `Bearer ${this.token}`) return problema(route, 401, "No autenticado");

    if (pedido.method() === "GET" && ruta === "/bienes/inventario") return this.inventario(route, url.searchParams);
    if (pedido.method() === "GET" && ruta === "/bienes/relevamientos") return this.informe(route, url.searchParams);
    if (pedido.method() === "POST" && ruta === "/bienes/relevamientos") return this.relevar(route);
    if (pedido.method() === "GET" && ruta === "/bienes/capa") return this.capa(route, url.searchParams);
    return problema(route, 404, "No existe en la API de bienes de prueba");
  }

  private inventario(route: Route, consulta: URLSearchParams) {
    const bienes = BIENES.filter(
      (b) =>
        (!consulta.get("clase") || b.clase === consulta.get("clase")) &&
        (!consulta.get("tipo") || b.tipo === consulta.get("tipo")) &&
        (!consulta.get("linea") || b.linea === consulta.get("linea")) &&
        (!consulta.get("ramal") || b.ramal === consulta.get("ramal")),
    );
    return route.fulfill({ json: { bienes, siguiente: null } });
  }

  /** El borrador del informe conjunto (contrato 6.1.1): cada transferido, con su relevamiento o «no relevada». */
  private informe(route: Route, consulta: URLSearchParams) {
    const bienes = BIENES.filter((b) => b.clase === "transferido")
      .map((b) => {
        const relevamiento = this.relevamientos.get(b.id) ?? null;
        return {
          bienId: b.id,
          linea: b.linea,
          ramal: b.ramal,
          tipo: b.tipo,
          descripcion: b.descripcion,
          existencia: relevamiento?.existencia ?? "no_relevada",
          relevamiento,
        };
      })
      .filter((b) => !consulta.get("existencia") || b.existencia === consulta.get("existencia"));
    return route.fulfill({ json: { bienes, siguiente: null } });
  }

  /** Alta del relevamiento de un bien transferido: uno por bien (el segundo es un 409), como la API real. */
  private relevar(route: Route) {
    const cuerpo = route.request().postDataJSON() as Partial<RelevamientoFalso> & { bienId?: string };
    const objetivo = BIENES.find((b) => b.id === cuerpo.bienId);
    if (objetivo?.clase !== "transferido") return problema(route, 404, "El bien transferido no existe");
    if (this.relevamientos.has(objetivo.id)) return problema(route, 409, "El bien ya tiene su relevamiento");
    const ahora = new Date().toISOString();
    const relevamiento: RelevamientoFalso = {
      id: `rel_${objetivo.id}`,
      bienId: objetivo.id,
      empresaId: objetivo.empresaId,
      existencia: cuerpo.existencia ?? "no_relevada",
      estadoFisico: cuerpo.estadoFisico ?? null,
      estadoJuridico: cuerpo.estadoJuridico ?? null,
      contratosYGravamenes: cuerpo.contratosYGravamenes ?? [],
      fecha: cuerpo.fecha ?? null,
      responsable: cuerpo.responsable ?? null,
      version: 1,
      registradoPor: "usuario:e2e",
      registradoEn: ahora,
      actualizadoPor: "usuario:e2e",
      actualizadoEn: ahora,
    };
    this.relevamientos.set(objetivo.id, relevamiento);
    return route.fulfill({ status: 201, json: relevamiento });
  }

  /** La capa: los bienes ubicados por km, cada uno con el tramo que lo contiene y su estado según RED. */
  private capa(route: Route, consulta: URLSearchParams) {
    const bienes = BIENES.filter((b) => b.ramal !== null && b.km !== null).map((b) => {
      const tramo = TRAMOS.find((t) => t.ramal === b.ramal && (b.km ?? -1) >= t.kmDesde && (b.km ?? -1) <= t.kmHasta);
      return {
        bienId: b.id,
        clase: b.clase,
        tipo: b.tipo,
        descripcion: b.descripcion,
        linea: b.linea,
        actoDeAfectacion: b.actoDeAfectacion,
        ramal: b.ramal,
        km: b.km,
        tramo: tramo ? { tramoId: tramo.tramoId, kmDesde: tramo.kmDesde, kmHasta: tramo.kmHasta } : null,
        situacion: tramo?.situacion ?? null,
        estado: tramo?.estado ?? "fuera_de_la_concesion",
      };
    });
    return route.fulfill({ json: { fecha: consulta.get("fecha") ?? hoyArgentina(), bienes, siguiente: null } });
  }
}

function problema(route: Route, estado: number, titulo: string) {
  return route.fulfill({
    status: estado,
    contentType: "application/problem+json",
    body: JSON.stringify({ type: "about:blank", title: titulo, status: estado }),
  });
}
