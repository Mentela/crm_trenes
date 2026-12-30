import { createHash } from "node:crypto";
import type { Page, Route } from "@playwright/test";

// API de prueba de los documentos para la CNRT (T1-72, T1-452 y T1-474) y del registro semestral, para los e2e de su
// pantalla (T1-451). Atiende sus rutas dentro del navegador de Playwright, por encima de `ApiDeSucesosFalsa`. Las
// reglas de verdad se prueban contra la base en `modulos/sucesos/src/http/`; acá está lo que la pantalla necesita para
// un recorrido: emitir, registrar un envío, decidir sobre uno cargado tarde y anularlo, con las formas de
// `esquemasDeDocumentosALaCnrt.ts` y datos sintéticos.

type Envio = Record<string, unknown> & {
  id: string;
  enviadoEn: string;
  registradoEn: string;
  registradoPor: string;
  archivo: { huella: string; tipo: string } | null;
  aValidar: boolean;
  puedeValidar?: boolean;
  validacion: { id: string; decision: string; decididaEn: string; fundamento: string } | null;
  anulacion: Record<string, unknown> | null;
};
export type DocumentoFalsoALaCnrt = {
  id: string;
  tipo: string;
  linea: string;
  periodo: string;
  corte: string;
  huella: string;
  sucesos: number;
  textosReservados: { numero: string; campo: string }[];
  emitidoEn: string;
  vence: string;
  envios: Envio[];
};
type Escritura = { ruta: string; cuerpo: Record<string, unknown> };

const HUELLA = createHash("sha256").update("documento de prueba").digest("hex");
const problema = (route: Route, status: number, title: string, detail?: string) =>
  route.fulfill({
    status,
    contentType: "application/problem+json",
    body: JSON.stringify({ title, status, ...(detail ? { detail } : {}) }),
  });

/** Lo que dice el token (sin verificar la firma: eso lo hace la API real). */
const claimsDe = (token: string) =>
  JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as {
    sub: string;
    preferred_username: string;
    empresas: string[];
    ramales: string[];
    realm_access: { roles: string[] };
  };

export class ApiDeDocumentosFalsa {
  readonly documentos: DocumentoFalsoALaCnrt[] = [];
  /** Los envíos anulados cuyo documento la CNRT no ve (T1-633): la regla se prueba contra la base, acá los pone el test. */
  readonly anulados: { tipo: string; linea: string; periodo: string; [dato: string]: string }[] = [];
  /** Los POST que llegaron, en orden. */
  readonly escrituras: Escritura[] = [];
  ahora: () => number = () => Date.now();
  private siguiente = 1;

  constructor(
    private readonly page: Page,
    private readonly token: string,
  ) {}

  async instalar(): Promise<this> {
    await this.page.route(
      /\/api\/sucesos\/(documentos-a-la-cnrt|envios-a-la-cnrt|registro-semestral)(\/|$|\?)/,
      (route) => this.atender(route),
    );
    return this;
  }

  /** Un documento ya emitido por otra pantalla o en otro momento. */
  emitido(datos: Pick<DocumentoFalsoALaCnrt, "tipo" | "linea" | "periodo" | "vence"> & Partial<DocumentoFalsoALaCnrt>) {
    const documento: DocumentoFalsoALaCnrt = {
      id: `inf_${this.siguiente++}`,
      corte: new Date(this.ahora()).toISOString(),
      huella: HUELLA,
      sucesos: 0,
      textosReservados: [],
      emitidoEn: new Date(this.ahora()).toISOString(),
      envios: [],
      ...datos,
    };
    this.documentos.unshift(documento);
    return documento;
  }

  /** Un envío ya registrado por otra persona. */
  enviado(documento: DocumentoFalsoALaCnrt, datos: Partial<Envio>) {
    const envio: Envio = {
      id: `env_${this.siguiente++}`,
      documentoId: documento.id,
      huella: documento.huella,
      enviadoEn: new Date(this.ahora()).toISOString(),
      registradoEn: new Date(this.ahora()).toISOString(),
      canal: "correo_electronico",
      destinatario: "partes@cnrt.example",
      constancia: "Acuse 4471",
      registradoPor: "usuario:otra-persona",
      archivo: null,
      aValidar: false,
      validacion: null,
      rechazoAnterior: null,
      anulacion: null,
      ...datos,
    };
    documento.envios.push(envio);
    return envio;
  }

  /** Cumple a la hora declarada; con un rechazo, a la hora en que se cargó (`dominio/remisionALaCnrt.ts`). */
  private remision(d: DocumentoFalsoALaCnrt) {
    const { vence } = d;
    const vigentes = d.envios.filter((e) => !e.anulacion);
    const firme = vigentes.find((e) => !e.aValidar);
    if (firme) {
      const cumplidaEn = firme.validacion?.decision === "rechazada" ? firme.registradoEn : firme.enviadoEn;
      const estado = Date.parse(cumplidaEn) <= Date.parse(vence) ? "cumplida" : "cumplida_tarde";
      return { vence, estado, cumplidaEn, aValidarEn: null };
    }
    const [porValidar] = vigentes;
    if (porValidar) return { vence, estado: "a_validar", cumplidaEn: null, aValidarEn: porValidar.enviadoEn };
    const estado = this.ahora() > Date.parse(vence) ? "vencida" : "pendiente";
    return { vence, estado, cumplidaEn: null, aValidarEn: null };
  }

  private leido(d: DocumentoFalsoALaCnrt) {
    const { vence: _, ...resto } = d;
    return {
      ...resto,
      empresa: "concesionaria",
      version: 1,
      remision: this.remision(d),
      envios: d.envios.map((e) => this.visible(e)),
    };
  }

  /** Ley 25.326, art. 4: a quien no es del concesionario, sin los textos libres ni quién. */
  private visible(e: Envio) {
    const { sub, preferred_username, realm_access } = claimsDe(this.token);
    if (realm_access.roles.includes("concesionario")) {
      const jefeDeUp = preferred_username.startsWith("jefe-up-");
      return { ...e, puedeValidar: e.aValidar && jefeDeUp && e.registradoPor !== `usuario:${sub}` };
    }
    return {
      ...e,
      puedeValidar: false,
      destinatario: null,
      constancia: null,
      registradoPor: null,
      anulacion: e.anulacion && { ...e.anulacion, motivo: null, anuladoPor: null },
    };
  }

  private async atender(route: Route) {
    const pedido = route.request();
    const url = new URL(pedido.url());
    const ruta = url.pathname.replace(/^\/api\/sucesos/, "");
    if (pedido.headers().authorization !== `Bearer ${this.token}`) return problema(route, 401, "No autenticado");
    if (pedido.method() === "POST") {
      const cuerpo = pedido.postDataJSON() as Record<string, unknown>;
      this.escrituras.push({ ruta, cuerpo });
      return this.escribir(route, ruta, cuerpo);
    }
    if (ruta === "/registro-semestral/semestres") {
      return route.fulfill({
        json: {
          hoy: "2026-11-30",
          semestres: [{ numero: 1, desde: "2026-03-15", hasta: "2026-09-14", cerrado: true }],
        },
      });
    }
    if (ruta === "/registro-semestral") {
      return route.fulfill({
        json: {
          semestre: { numero: 1, desde: "2026-03-15", hasta: "2026-09-14" },
          corte: url.searchParams.get("corte"),
          filtro: { linea: url.searchParams.get("linea") },
          filas: [],
          huella: HUELLA,
          remision: { vence: "2026-10-15T02:59:59.999Z", avisoDesde: "2026-10-05T02:59:59.999Z" },
        },
      });
    }
    const es = (d: { tipo: string; linea: string; periodo: string }) =>
      (["tipo", "linea", "periodo"] as const).every((c) => d[c] === url.searchParams.get(c));
    if (ruta === "/envios-a-la-cnrt/anulados") {
      return route.fulfill({ json: { veTodasLasEmpresas: true, envios: this.anulados.filter(es) } });
    }
    if (ruta === "/documentos-a-la-cnrt") {
      // Como la API: con el alcance limitado no ve ninguno, y se le dice que es por eso.
      const { empresas, ramales } = claimsDe(this.token);
      const veTodasLasEmpresas = empresas.includes("*") && ramales.includes("*");
      const documentos = veTodasLasEmpresas ? this.documentos.filter(es).map((d) => this.leido(d)) : [];
      return route.fulfill({ json: { veTodasLasEmpresas, documentos, siguiente: null } });
    }
    const [, id, pdf] = ruta.match(/^\/documentos-a-la-cnrt\/([^/]+)(\/pdf)?$/) ?? [];
    const documento = this.documentos.find((d) => d.id === id);
    if (!documento) return problema(route, 404, "Documento no encontrado");
    if (pdf) return route.fulfill({ contentType: "application/pdf", body: "%PDF-1.7 de prueba" });
    return route.fulfill({ json: this.leido(documento) });
  }

  private escribir(route: Route, ruta: string, cuerpo: Record<string, unknown>) {
    const { sub, realm_access } = claimsDe(this.token);
    const yo = `usuario:${sub}`;
    const ahora = new Date(this.ahora()).toISOString();
    if (!realm_access.roles.includes("concesionario")) return problema(route, 403, "Acción no permitida");

    if (ruta === "/documentos-a-la-cnrt") {
      const nuevo = this.emitido({
        tipo: String(cuerpo.tipo),
        linea: String(cuerpo.linea),
        periodo: String(cuerpo.periodo),
        corte: new Date(String(cuerpo.corte)).toISOString(),
        vence: "2026-12-01T02:59:59.999Z",
      });
      return route.fulfill({ status: 201, json: { ...this.leido(nuevo), nuevo: true } });
    }
    const [, idDocumento] = ruta.match(/^\/documentos-a-la-cnrt\/([^/]+)\/envios$/) ?? [];
    const documento = this.documentos.find((d) => d.id === idDocumento);
    if (documento) {
      const { archivo, ...resto } = cuerpo as { archivo: { tipo: string } | null };
      const envio = this.enviado(documento, {
        ...resto,
        enviadoEn: new Date(String(cuerpo.enviadoEn)).toISOString(),
        registradoPor: yo,
        archivo: archivo && { huella: HUELLA, tipo: archivo.tipo },
      });
      return route.fulfill({ status: 201, json: { ...envio, remision: this.remision(documento) } });
    }

    const [, idEnvio, accion] = ruta.match(/^\/envios-a-la-cnrt\/([^/]+)\/(validacion|anulacion)$/) ?? [];
    const suyo = this.documentos.find((d) => d.envios.some((e) => e.id === idEnvio));
    const envio = suyo?.envios.find((e) => e.id === idEnvio);
    if (!suyo || !envio) return problema(route, 404, "Envío no encontrado");
    if (accion === "validacion") {
      if (envio.registradoPor === yo) return problema(route, 403, "Acción no permitida", "Lo valida otra persona");
      if (!envio.aValidar) return problema(route, 409, "El envío ya se validó", "Se decide una sola vez");
      envio.aValidar = false;
      envio.validacion = {
        id: `vec_${this.siguiente++}`,
        decision: String(cuerpo.decision),
        decididaEn: ahora,
        fundamento: String(cuerpo.fundamento),
      };
    } else {
      if ((envio.validacion?.id ?? undefined) !== cuerpo.validacionId) {
        return problema(route, 409, "La decisión sobre el envío no es la que indicaste");
      }
      envio.aValidar = false;
      envio.anulacion = {
        id: `ane_${this.siguiente++}`,
        anuladoEn: ahora,
        causa: cuerpo.causa,
        motivo: cuerpo.motivo,
        anuladoPor: yo,
      };
    }
    return route.fulfill({ status: 201, json: { ...envio, remision: this.remision(suyo) } });
  }
}
