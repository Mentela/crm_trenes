import type { Page, Route } from "@playwright/test";

// API de la línea de base ambiental de prueba para los e2e (T1-69): atiende `/api/ambiente/linea-de-base/*` dentro
// del navegador de Playwright (page.route), como la de bienes (api-bienes-falsa.ts). En los e2e no corre la API (los
// tokens del Keycloak de prueba no tienen firma válida): las rutas se prueban contra la base en
// `modulos/ambiente/src/http/lineaDeBase.test.ts`. Lo que importa acá es el lado de la web: que la app de campo
// capture sin conexión, muestre lo pendiente y lo mande una vez al volver la señal, con el token y la clave de
// idempotencia, y que después lo vea relevado.
//
// Las respuestas tienen la forma de los esquemas de la API (`modulos/ambiente/src/http/esquemas.ts`), con datos
// sintéticos. La API real todavía no deduplica por Idempotency-Key: esta guarda cada alta que llega, así el test
// comprueba que la web la manda una sola vez y con su clave.

type Posicion = { lat: number; lon: number };

export type FotoEnviada = { tipo: string; contenido: string; dispositivo: { tomadaEn?: string; posicion?: Posicion } };

export type AltaDePunto = {
  linea: string;
  ramal: string;
  km: number;
  descripcion: string;
  relevadoEl: string;
  fotos: FotoEnviada[];
};

export type AltaDePasivo = {
  linea: string;
  ramal: string;
  kmInicio: number;
  kmFin: number;
  tipo: string;
  descripcion: string | null;
  extensionEstimadaM: number;
  relevadoEl: string;
  fotos: FotoEnviada[];
};

export type PuntoFalso = {
  id: string;
  empresaId: string;
  linea: string;
  ramal: string;
  km: number;
  descripcion: string;
  relevadoEl: string;
  conservarHasta: string;
  version: number;
  cantidadDeFotos: number;
};

export type Pedido = {
  metodo: string;
  ruta: string;
  autorizacion: string | null;
  claveDeIdempotencia: string | null;
  cuerpo: unknown;
};

export class ApiDeAmbienteFalsa {
  /** Cada pedido que llegó, para comprobar el token, la clave de idempotencia y lo que mandó la captura. */
  readonly pedidos: Pedido[] = [];
  readonly puntos: PuntoFalso[] = [];
  /** Si se fija, el próximo alta se rechaza con este estado y mensaje (problem+json), como un 422 de la API real. */
  rechazarElProximo: { estado: number; detalle: string } | null = null;

  constructor(
    private readonly page: Page,
    /** El access token de la sesión: la API de prueba rechaza con 401 lo que llegue sin él, como la real. */
    private readonly token: string,
  ) {}

  async instalar(): Promise<this> {
    await this.page.route("**/api/ambiente/**", (route) => this.atender(route));
    return this;
  }

  /** Las altas de puntos que llegaron (las que la cola envió al volver la señal). */
  altasDePuntos(): Pedido[] {
    return this.pedidos.filter((p) => p.metodo === "POST" && p.ruta === "/ambiente/linea-de-base/puntos");
  }

  /** Las altas de pasivos que llegaron, aceptadas o no. */
  altasDePasivos(): Pedido[] {
    return this.pedidos.filter((p) => p.metodo === "POST" && p.ruta === "/ambiente/linea-de-base/pasivos");
  }

  private async atender(route: Route) {
    const pedido = route.request();
    const url = new URL(pedido.url());
    const ruta = url.pathname.replace(/^\/api/, "");
    const encabezados = pedido.headers();
    const autorizacion = encabezados.authorization ?? null;
    this.pedidos.push({
      metodo: pedido.method(),
      ruta,
      autorizacion,
      claveDeIdempotencia: encabezados["idempotency-key"] ?? null,
      cuerpo: pedido.method() === "GET" ? null : pedido.postDataJSON(),
    });
    if (autorizacion !== `Bearer ${this.token}`) return problema(route, 401, "No autenticado");

    if (pedido.method() === "GET" && ruta === "/ambiente/linea-de-base/puntos") {
      return route.fulfill({ json: { puntos: this.puntos, siguiente: null } });
    }
    if (pedido.method() === "GET" && ruta === "/ambiente/linea-de-base/pasivos") {
      return route.fulfill({ json: { pasivos: [], siguiente: null } });
    }
    if (pedido.method() === "POST" && ruta === "/ambiente/linea-de-base/puntos") return this.altaDePunto(route);
    if (pedido.method() === "POST" && ruta === "/ambiente/linea-de-base/pasivos") return this.altaDePasivo(route);
    return problema(route, 404, "No existe en la API de ambiente de prueba");
  }

  /** El rechazo pedido por el test, una sola vez. */
  private rechazo(route: Route) {
    if (!this.rechazarElProximo) return null;
    const { estado, detalle } = this.rechazarElProximo;
    this.rechazarElProximo = null;
    return problema(route, estado, "Datos inválidos", detalle);
  }

  private altaDePasivo(route: Route) {
    const cuerpo = route.request().postDataJSON() as AltaDePasivo;
    return (
      this.rechazo(route) ?? route.fulfill({ status: 201, json: { ...cuerpo, id: "pas_1", version: 1, fotos: [] } })
    );
  }

  private altaDePunto(route: Route) {
    const rechazo = this.rechazo(route);
    if (rechazo) return rechazo;
    const cuerpo = route.request().postDataJSON() as AltaDePunto;
    const punto: PuntoFalso = {
      id: `pun_${this.puntos.length + 1}`,
      empresaId: "concesionaria",
      linea: cuerpo.linea,
      ramal: cuerpo.ramal,
      km: cuerpo.km,
      descripcion: cuerpo.descripcion,
      relevadoEl: cuerpo.relevadoEl,
      conservarHasta: "2046-12-31",
      version: 1,
      cantidadDeFotos: cuerpo.fotos.length,
    };
    this.puntos.push(punto);
    return route.fulfill({ status: 201, json: { ...punto, fotos: [], coordenadas: null } });
  }
}

function problema(route: Route, estado: number, titulo: string, detalle?: string) {
  return route.fulfill({
    status: estado,
    contentType: "application/problem+json",
    body: JSON.stringify({
      type: "about:blank",
      title: titulo,
      status: estado,
      ...(detalle ? { detail: detalle } : {}),
    }),
  });
}
