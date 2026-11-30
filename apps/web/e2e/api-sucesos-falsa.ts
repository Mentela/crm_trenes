import type { Page, Route } from "@playwright/test";

// API de sucesos de prueba para los e2e: atiende `/api/sucesos*` dentro del navegador de Playwright (page.route), como
// las de red, bienes y ambiente. En los e2e no corre la API (los tokens no tienen firma válida): las rutas se prueban
// contra la base en `modulos/sucesos/src/http/`. Lo que importa acá es el lado de la web: que el aviso nuevo montado
// mande el alta con el token y muestre lo que responde. Guarda estado: un suceso registrado se puede informar después.
//
// Como la API real (T1-22): el alta exige la hora, el ramal y el km (422 con cada campo), rechaza con 403 al rol de solo
// lectura y devuelve el suceso con los datos de los once que faltan para informarlo (SO-PE-001 V.1.1.1); el paso a
// «informado» responde 422 si falta alguno sin su «no aplica». Las respuestas tienen la forma de
// `modulos/sucesos/src/http/esquemasDeSucesos.ts` (solo lo que usa la pantalla), con datos sintéticos.

type Persona = { nombre?: string | null; legajo?: string | null } | null;

/** Lo que manda la pantalla del aviso nuevo (`cuerpoDelAviso` del módulo), con lo que la API de prueba mira. */
export type AltaDeSuceso = {
  linea: string;
  ramal: string | null;
  km: number | null;
  horaSuceso: string | null;
  horaConocimiento: string | null;
  clase: string;
  categoria: string | null;
  gravedad: string;
  interrumpe: boolean;
  afectaViaPrincipal: boolean | null;
  tren: string | null;
  locomotora: string | null;
  conductor: Persona;
  jefeTren: Persona;
  origen: string | null;
  destino: string | null;
  magnitud: { vagones: unknown[]; detalle: string } | null;
  danosViaM: number | null;
  clima: string | null;
  accesoVehicular: boolean | null;
  otrosDatos: string | null;
  noAplica: { dato: string; fundamento: string }[];
};

export type SucesoFalso = {
  id: string;
  numero: string;
  linea: string;
  ramal: string;
  km: number;
  estado: "registrado" | "informado";
  version: number;
  fueraDeLaConcesion: boolean;
  datosFaltantes: string[];
};

const texto = (v: string | null | undefined) => typeof v === "string" && v.trim() !== "";
const persona = (p: Persona) => texto(p?.nombre) || texto(p?.legajo);
const definido = (v: boolean | null) => typeof v === "boolean";

/** SO-PE-001 V.1.1.1: los once datos y cuándo están completos (lo mismo que `dominio/onceDatos.ts` del módulo). */
const ONCE: readonly { id: string; completo: (a: AltaDeSuceso) => boolean }[] = [
  { id: "fecha_hora", completo: (a) => texto(a.horaSuceso) },
  { id: "tren", completo: (a) => texto(a.tren) && texto(a.locomotora) },
  { id: "conductor", completo: (a) => persona(a.conductor) && persona(a.jefeTren) },
  { id: "origen_destino", completo: (a) => texto(a.origen) && texto(a.destino) },
  { id: "lugar", completo: (a) => texto(a.ramal) && typeof a.km === "number" },
  { id: "via_principal", completo: (a) => definido(a.afectaViaPrincipal) },
  { id: "magnitud", completo: (a) => !!a.magnitud && (a.magnitud.vagones.length > 0 || texto(a.magnitud.detalle)) },
  { id: "danos_via", completo: (a) => typeof a.danosViaM === "number" },
  { id: "clima", completo: (a) => texto(a.clima) },
  { id: "acceso_vehicular", completo: (a) => definido(a.accesoVehicular) },
  { id: "otros_datos", completo: (a) => texto(a.otrosDatos) },
];

const faltantesDe = (alta: AltaDeSuceso) =>
  ONCE.filter((d) => !d.completo(alta) && !alta.noAplica.some((n) => n.dato === d.id && texto(n.fundamento))).map(
    (d) => d.id,
  );

/** Los roles de realm del token (sin verificar la firma: eso lo hace la API real). */
function rolesDe(autorizacion: string | null): string[] {
  const carga = autorizacion?.replace(/^Bearer /, "").split(".")[1];
  if (!carga) return [];
  const claims = JSON.parse(Buffer.from(carga, "base64url").toString("utf8")) as {
    realm_access?: { roles?: string[] };
  };
  return claims.realm_access?.roles ?? [];
}

export type Pedido = { metodo: string; ruta: string; autorizacion: string | null; cuerpo: unknown };

export class ApiDeSucesosFalsa {
  /** Cada pedido que llegó, para comprobar lo que manda la pantalla y el token que adjunta. */
  readonly pedidos: Pedido[] = [];
  readonly sucesos = new Map<string, SucesoFalso & { alta: AltaDeSuceso }>();

  constructor(
    private readonly page: Page,
    /** El access token de la sesión: la API de prueba rechaza con 401 lo que llegue sin él, como la real. */
    private readonly token: string,
  ) {}

  async instalar(): Promise<this> {
    await this.page.route(/\/api\/sucesos(\/|$|\?)/, (route) => this.atender(route));
    return this;
  }

  /** Los pedidos de escritura que llegaron (las altas y los pasos a informado). */
  get escrituras() {
    return this.pedidos.filter((p) => p.metodo === "POST");
  }

  private async atender(route: Route) {
    const pedido = route.request();
    const ruta = new URL(pedido.url()).pathname.replace(/^\/api/, "");
    const autorizacion = pedido.headers().authorization ?? null;
    const cuerpo = pedido.method() === "POST" ? pedido.postDataJSON() : null;
    this.pedidos.push({ metodo: pedido.method(), ruta, autorizacion, cuerpo });
    if (autorizacion !== `Bearer ${this.token}`) return problema(route, 401, "No autenticado");
    // Técnico 10.2: la CNRT controla, no carga. Ningún rol de solo lectura escribe.
    if (pedido.method() === "POST" && rolesDe(autorizacion).includes("cnrt")) {
      return problema(route, 403, "Ningún rol permite escribir");
    }

    if (pedido.method() === "POST" && ruta === "/sucesos") return this.registrar(route, cuerpo as AltaDeSuceso);
    const informar = ruta.match(/^\/sucesos\/([^/]+)\/informar$/);
    if (pedido.method() === "POST" && informar) return this.informar(route, decodeURIComponent(informar[1] ?? ""));
    return problema(route, 404, "No existe en la API de sucesos de prueba");
  }

  /** Alta (REQ-SUC-001): sin la hora, el ramal o el km no hay suceso; con ellos queda «registrado». */
  private registrar(route: Route, alta: AltaDeSuceso) {
    const errores = [
      ...(texto(alta.horaSuceso) ? [] : [{ campo: "horaSuceso", mensaje: "Falta la fecha y hora del suceso" }]),
      ...(texto(alta.ramal) ? [] : [{ campo: "ramal", mensaje: "Falta el ramal" }]),
      ...(typeof alta.km === "number" ? [] : [{ campo: "km", mensaje: "Falta el km" }]),
    ];
    if (errores.length > 0) return problema(route, 422, "Faltan datos para registrar el suceso", { errores });
    const correlativo = this.sucesos.size + 1;
    const anio = (alta.horaSuceso ?? "").slice(0, 4);
    const suceso = {
      id: `suc_e2e_${correlativo}`,
      numero: `${alta.linea.slice(0, 3).toUpperCase()}-${anio}-${String(correlativo).padStart(4, "0")}`,
      linea: alta.linea,
      ramal: alta.ramal ?? "",
      km: alta.km ?? 0,
      estado: "registrado" as const,
      version: 1,
      fueraDeLaConcesion: false,
      datosFaltantes: faltantesDe(alta),
      alta,
    };
    this.sucesos.set(suceso.id, suceso);
    const { alta: _, ...respuesta } = suceso;
    return route.fulfill({ status: 201, json: respuesta });
  }

  private informar(route: Route, id: string) {
    const suceso = this.sucesos.get(id);
    if (!suceso) return problema(route, 404, "No existe el suceso");
    if (suceso.estado === "informado") return problema(route, 409, "El suceso ya fue informado");
    if (suceso.datosFaltantes.length > 0) {
      return problema(route, 422, "Faltan datos de los once para informar", {
        errores: suceso.datosFaltantes.map((campo) => ({ campo, mensaje: "Falta este dato o su «no aplica»" })),
      });
    }
    suceso.estado = "informado";
    suceso.version += 1;
    const { alta: _, ...respuesta } = suceso;
    return route.fulfill({ json: respuesta });
  }
}

function problema(route: Route, estado: number, titulo: string, extra: Record<string, unknown> = {}) {
  return route.fulfill({
    status: estado,
    contentType: "application/problem+json",
    body: JSON.stringify({ type: "about:blank", title: titulo, status: estado, ...extra }),
  });
}
