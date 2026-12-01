import { createHash } from "node:crypto";
import type { Page, Route } from "@playwright/test";

// API de sucesos de prueba para los e2e: atiende `/api/sucesos*` dentro del navegador de Playwright (page.route), como
// las de red, bienes y ambiente. En los e2e no corre la API (los tokens no tienen firma válida): las rutas se prueban
// contra la base en `modulos/sucesos/src/http/`. Lo que importa acá es el lado de la web: que las pantallas montadas
// manden lo que corresponde con el token y muestren lo que responde. Guarda estado: un suceso registrado se puede
// informar, aparece en el tablero y en el parte, y lo que le pasa después (el inicio de los trabajos, la normalización,
// los documentos y las evidencias del expediente) lo carga el test con los métodos de la clase, como lo harían otras
// pantallas o la app de campo, que la web todavía no monta.
//
// Como la API real (T1-22): el alta exige la hora, el ramal y el km (422 con cada campo), rechaza con 403 al rol de solo
// lectura y devuelve el suceso con los datos de los once que faltan para informarlo (SO-PE-001 V.1.1.1); el paso a
// «informado» responde 422 si falta alguno sin su «no aplica». Las respuestas tienen la forma de los esquemas de
// `modulos/sucesos/src/http/` (solo lo que usan las pantallas), con datos sintéticos. Los plazos de los relojes son los
// del dominio (`dominio/relojes.ts`), fijos para el escenario del e2e: no se cuentan feriados ni días hábiles acá.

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
  estado: "registrado" | "informado" | "normalizado";
  version: number;
  fueraDeLaConcesion: boolean;
  datosFaltantes: string[];
};

/** Un documento del expediente cargado por el test (`documentar`), con su versión vigente y sus firmas. */
export type DocumentoFalso = {
  id: string;
  tipo: string;
  nombre: string;
  formulario: string;
  contenido: Record<string, string>;
  firmas: string[];
  registradoEn: string;
};

/** Una evidencia preservada cargada por el test (`documentar`): la huella es la SHA-256 de su contenido. */
export type EvidenciaFalsa = {
  id: string;
  nombreDeArchivo: string;
  descripcion: string;
  tipo: string;
  contenido: string;
  capturadaEn: string;
};

type Normalizacion = { en: string; boletinDePrecaucion: string | null; fundamentoSinPrecaucion: string | null };

type Estado = SucesoFalso & {
  alta: AltaDeSuceso;
  /** La hora del suceso y la de conocimiento, en ISO UTC (como las devuelve la API). */
  horaSuceso: string;
  horaConocimiento: string;
  inicioTrabajos: string | null;
  normalizacion: Normalizacion | null;
  documentos: DocumentoFalso[];
  evidencias: EvidenciaFalsa[];
};

const HORA_MS = 60 * 60 * 1000;
const MINUTO_MS = 60 * 1000;
const enIso = (ms: number) => new Date(ms).toISOString();
const huellaDe = (texto: string) => createHash("sha256").update(texto).digest("hex");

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

/** El día `AAAA-MM-DD` de un instante en la hora oficial (UTC−3 todo el año). */
const diaOficial = (ms: number) => new Date(ms - 3 * HORA_MS).toISOString().slice(0, 10);
const finDelDia = (dia: string) => Date.parse(`${dia}T23:59:59.999-03:00`);

/** El fin del quinto día hábil siguiente (sin feriados: alcanza para el escenario del e2e). */
function finDeCincoDiasHabiles(desde: number): number {
  let dia = diaOficial(desde);
  for (let habiles = 0; habiles < 5; ) {
    dia = new Date(Date.parse(`${dia}T12:00:00Z`) + 24 * HORA_MS).toISOString().slice(0, 10);
    const semana = new Date(`${dia}T12:00:00Z`).getUTCDay();
    if (semana !== 0 && semana !== 6) habiles++;
  }
  return Date.parse(`${dia}T23:59:59.000-03:00`);
}

type Reloj = {
  clave: string;
  tipo: string;
  nombre: string;
  inicio: string;
  vence: string;
  avisoDesde: string;
  cumplidoEn: string | null;
};

/** Los relojes del suceso (`dominio/relojes.ts`), con el hito que cumple cada uno. */
function relojesDe(s: Estado): Reloj[] {
  const inicio = Date.parse(s.horaSuceso);
  const ultimoCuarto = (vence: number) => enIso(inicio + 0.75 * (vence - inicio));
  const relojes: Reloj[] = [];
  if (s.alta.interrumpe) {
    // Técnico 8.3.1: iniciar la restitución en 24 h, con aviso 6 h antes. Contrato 7.6.4.1: restablecer en 24 h.
    const vence = inicio + 24 * HORA_MS;
    relojes.push({
      clave: "restitucion",
      tipo: "restitucion",
      nombre: "Iniciar la restitución",
      inicio: s.horaSuceso,
      vence: enIso(vence),
      avisoDesde: enIso(vence - 6 * HORA_MS),
      cumplidoEn: s.inicioTrabajos,
    });
    relojes.push({
      clave: "restablecimiento",
      tipo: "restablecimiento",
      nombre: "Restablecer la circulación",
      inicio: s.horaSuceso,
      vence: enIso(vence),
      avisoDesde: ultimoCuarto(vence),
      cumplidoEn: s.normalizacion?.en ?? null,
    });
  }
  // Técnico 8.3.2 y 8.3.3: el expediente completo dentro de los 5 días hábiles de ocurrido.
  const venceExpediente = finDeCincoDiasHabiles(inicio);
  relojes.push({
    clave: "expediente",
    tipo: "expediente",
    nombre: "Presentar el expediente",
    inicio: s.horaSuceso,
    vence: enIso(venceExpediente),
    avisoDesde: ultimoCuarto(venceExpediente),
    cumplidoEn: null,
  });
  return relojes;
}

/** El estado de un reloj a una hora, con la regla de `evaluarReloj` de @crm/plazos. */
function estadoDelReloj(r: Reloj, ahora: number) {
  const vence = Date.parse(r.vence);
  if (r.cumplidoEn) return Date.parse(r.cumplidoEn) <= vence ? "cumplido" : "cumplido_tarde";
  if (ahora > vence) return "vencido";
  return ahora >= Date.parse(r.avisoDesde) ? "por_vencer" : "en_curso";
}

const NOMBRES_DE_CLASE: Record<string, string> = { accidente: "Accidente", incidente: "Incidente" };
const NOMBRES_DE_GRAVEDAD: Record<string, string> = {
  accidente_grave: "Accidente grave",
  accidente_leve: "Accidente leve",
  incidente: "Incidente",
};

/** Lo que exige el expediente de un descarrilamiento (SO-PE-001 V.1.6 a V.1.10), como lo devuelve T1-24. */
const INFORME_SECTORIAL = {
  tipo: "informe_descarrilamiento",
  nombre: "Informe sectorial de descarrilamiento",
  formulario: "SO-PE-001/02",
  norma: "SO-PE-001 V.1.6 a V.1.10",
  motivo: "Descarrilamiento",
  firmas: ["jefe_via_y_obras", "jefe_transporte", "jefe_mecanica", "jefe_up"],
};

export class ApiDeSucesosFalsa {
  /** Cada pedido que llegó, para comprobar lo que manda la pantalla y el token que adjunta. */
  readonly pedidos: Pedido[] = [];
  readonly sucesos = new Map<string, Estado>();
  /**
   * La hora del servidor: la del tablero, el corte del parte y la verificación. El test la fija igual que el reloj del
   * navegador (`page.clock.setFixedTime`) para que lo que calcula la API y lo que muestra la pantalla coincidan.
   */
  ahora: () => number = () => Date.now();

  constructor(
    private readonly page: Page,
    /** El access token de la sesión: la API de prueba rechaza con 401 lo que llegue sin él, como la real. */
    private readonly token: string,
  ) {}

  async instalar(): Promise<this> {
    await this.page.route(/\/api\/sucesos(\/|$|\?)/, (route) => this.atender(route));
    return this;
  }

  /** Los pedidos que cambian datos (las altas y los pasos a informado); verificar las huellas no cambia nada. */
  get escrituras() {
    return this.pedidos.filter((p) => p.metodo === "POST" && !p.ruta.endsWith("/expediente/verificacion"));
  }

  // --- Lo que carga el test (otras pantallas o la app de campo, que la web todavía no monta) ---------------------

  private suceso(id: string): Estado {
    const s = this.sucesos.get(id);
    if (!s) throw new Error(`La API de sucesos de prueba no tiene el suceso ${id}`);
    return s;
  }

  /**
   * Como `POST /sucesos/:id/inicio-de-trabajos` (T1-28; técnico 8.3.1): cumple el reloj de la restitución. Con las
   * mismas condiciones que `registrarInicioDeTrabajos`: solo si interrumpe, una vez y antes de normalizar.
   */
  iniciarTrabajos(id: string, en: string) {
    const s = this.suceso(id);
    if (!s.alta.interrumpe) throw new Error("El suceso no interrumpe la circulación");
    if (s.inicioTrabajos) throw new Error("El inicio de los trabajos ya está registrado");
    if (s.normalizacion) throw new Error("El suceso ya está normalizado");
    s.inicioTrabajos = new Date(en).toISOString();
    s.version += 1;
  }

  /**
   * Como `POST /sucesos/:id/normalizacion` (T1-28; contrato 7.6.4.1): cumple el restablecimiento y cierra el corte. Como
   * `normalizarSuceso`, solo normaliza un suceso informado, y con daños en la vía exige la precaución de velocidad
   * (anexo IV 5.2).
   */
  normalizar(id: string, en: string, boletinDePrecaucion: string | null) {
    const s = this.suceso(id);
    if (s.estado !== "informado") throw new Error("Solo se normaliza un suceso informado");
    if (this.conDanosEnLaVia(s) && !boletinDePrecaucion) {
      throw new Error("Un suceso con daños en la vía no se normaliza sin resolver la precaución de velocidad");
    }
    s.normalizacion = {
      en: new Date(en).toISOString(),
      boletinDePrecaucion,
      fundamentoSinPrecaucion: boletinDePrecaucion ? null : "Sin daños en la vía",
    };
    s.estado = "normalizado";
    s.version += 1;
  }

  private conDanosEnLaVia(s: Estado) {
    return s.alta.danosViaM !== null && s.alta.danosViaM > 0;
  }

  /** Abre el expediente con un documento y una evidencia (T1-24 y T1-30; SO-PE-001 V.1.6 a V.1.11). */
  documentar(id: string, documento: DocumentoFalso, evidencia: EvidenciaFalsa) {
    const s = this.suceso(id);
    s.documentos.push(documento);
    s.evidencias.push(evidencia);
  }

  // --- Las rutas ------------------------------------------------------------------------------------------------

  private async atender(route: Route) {
    const pedido = route.request();
    const url = new URL(pedido.url());
    const ruta = url.pathname.replace(/^\/api/, "");
    const autorizacion = pedido.headers().authorization ?? null;
    const metodo = pedido.method();
    const cuerpo = metodo === "POST" ? (pedido.postDataJSON() ?? null) : null;
    this.pedidos.push({ metodo, ruta, autorizacion, cuerpo });
    if (autorizacion !== `Bearer ${this.token}`) return problema(route, 401, "No autenticado");
    // REQ-SUC-010: verificar las huellas no cambia nada, así que la CNRT también puede pedirlo.
    const verificacion = ruta.match(/^\/sucesos\/([^/]+)\/expediente\/verificacion$/);
    if (metodo === "POST" && verificacion) return this.verificar(route, decodeURIComponent(verificacion[1] ?? ""));
    // Técnico 10.2: la CNRT controla, no carga. Ningún rol de solo lectura escribe.
    if (metodo === "POST" && rolesDe(autorizacion).includes("cnrt")) {
      return problema(route, 403, "Ningún rol permite escribir");
    }

    if (metodo === "POST" && ruta === "/sucesos") return this.registrar(route, cuerpo as AltaDeSuceso);
    const informar = ruta.match(/^\/sucesos\/([^/]+)\/informar$/);
    if (metodo === "POST" && informar) return this.informar(route, decodeURIComponent(informar[1] ?? ""));
    if (metodo !== "GET") return problema(route, 404, "No existe en la API de sucesos de prueba");

    const consulta = url.searchParams;
    if (ruta === "/sucesos/tablero") return route.fulfill({ json: this.tablero(consulta) });
    if (ruta === "/sucesos/escenarios-de-peaje") return route.fulfill({ json: ESCENARIOS });
    if (ruta === "/sucesos/indicadores") return route.fulfill({ json: this.indicadores(consulta) });
    if (ruta === "/sucesos/parte-diario") return route.fulfill({ json: this.parte(consulta) });
    const documento = ruta.match(/^\/sucesos\/documentos\/([^/]+)$/);
    if (documento) return this.versiones(route, decodeURIComponent(documento[1] ?? ""));

    const delSuceso = ruta.match(/^\/sucesos\/([^/]+)(\/.*)?$/);
    const s = this.sucesos.get(decodeURIComponent(delSuceso?.[1] ?? ""));
    if (!s) return problema(route, 404, "No existe el suceso");
    switch (delSuceso?.[2] ?? "") {
      case "":
        return route.fulfill({ json: this.detalle(s) });
      case "/avisos":
        return route.fulfill({ json: { sucesoId: s.id, avisos: [], enviados: [] } });
      case "/normalizacion":
        return s.normalizacion
          ? route.fulfill({ json: this.normalizacionDe(s, s.normalizacion) })
          : problema(route, 404, "El suceso todavía no se normalizó");
      case "/convenio-de-pasajeros":
        return problema(route, 404, "El suceso no tiene convenio de pasajeros");
      case "/personas/cantidad":
        return route.fulfill({ json: { testigos: 0, victimas: 0, lesiones: 0 } });
      case "/pedidos-de-informe/cantidad":
        return route.fulfill({ json: { pedidos: 0, descargos: 0 } });
      case "/pedidos-de-informe":
        return route.fulfill({ json: { sucesoId: s.id, pedidos: [] } });
      case "/expediente":
        return s.documentos.length > 0
          ? route.fulfill({ json: this.expediente(s) })
          : problema(route, 404, "El expediente todavía no se abrió");
      case "/evidencias":
        return route.fulfill({ json: { sucesoId: s.id, evidencias: s.evidencias.map((e) => this.evidencia(s, e)) } });
      case "/investigacion":
        return problema(route, 404, "Todavía no hay informe de investigación");
      case "/medidas":
        return route.fulfill({ json: { sucesoId: s.id, medidas: [] } });
      case "/dano":
        return problema(route, 404, "El suceso no tiene daños por terceros");
      case "/recurrencia":
        return route.fulfill({ json: { recurrente: false, kilometro: s.km, pasoANivel: null, antecedentes: [] } });
      default:
        return problema(route, 404, "No existe en la API de sucesos de prueba");
    }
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
    const horaSuceso = new Date(alta.horaSuceso ?? "").toISOString();
    const suceso: Estado = {
      id: `suc_e2e_${correlativo}`,
      numero: `${alta.linea.slice(0, 3).toUpperCase()}-${anio}-${String(correlativo).padStart(4, "0")}`,
      linea: alta.linea,
      ramal: alta.ramal ?? "",
      km: alta.km ?? 0,
      estado: "registrado",
      version: 1,
      fueraDeLaConcesion: false,
      datosFaltantes: faltantesDe(alta),
      alta,
      horaSuceso,
      horaConocimiento: alta.horaConocimiento ? new Date(alta.horaConocimiento).toISOString() : horaSuceso,
      inicioTrabajos: null,
      normalizacion: null,
      documentos: [],
      evidencias: [],
    };
    this.sucesos.set(suceso.id, suceso);
    return route.fulfill({ status: 201, json: this.registrado(suceso) });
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
    return route.fulfill({ json: this.registrado(suceso) });
  }

  /** Lo que responden el alta y el paso a informado (`SucesoRegistrado` de la pantalla del aviso). */
  private registrado(s: Estado): SucesoFalso {
    const { id, numero, linea, ramal, km, estado, version, fueraDeLaConcesion, datosFaltantes } = s;
    return { id, numero, linea, ramal, km, estado, version, fueraDeLaConcesion, datosFaltantes };
  }

  /** `GET /sucesos/:id` (T1-22): el suceso con sus relojes, sin el conductor ni el jefe de tren (Ley 25.326). */
  private detalle(s: Estado) {
    const a = s.alta;
    return {
      ...this.registrado(s),
      clase: a.clase,
      categoria: a.categoria,
      subtipo: null,
      gravedad: a.gravedad,
      horaSuceso: s.horaSuceso,
      horaConocimiento: s.horaConocimiento,
      conTerceros: false,
      victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
      interrumpe: a.interrumpe,
      afectaViaPrincipal: a.afectaViaPrincipal,
      marcas: { incendio: false, derrame: false, danoAmbiental: false },
      tren: a.tren,
      locomotora: a.locomotora,
      origen: a.origen,
      destino: a.destino,
      magnitud: a.magnitud,
      danosViaM: a.danosViaM,
      clima: a.clima,
      accesoVehicular: a.accesoVehicular,
      otrosDatos: a.otrosDatos,
      noAplica: a.noAplica,
      motivosDeHechoRelevante: [],
      inicioTrabajos: s.inicioTrabajos,
      normalizadoEn: s.normalizacion?.en ?? null,
      relojes: relojesDe(s).map(({ clave, tipo, inicio, vence, cumplidoEn }) => ({
        clave,
        tipo,
        inicio,
        vence,
        cumplidoEn,
        descartadoEn: null,
      })),
    };
  }

  /** `GET /sucesos/:id/normalizacion` (T1-28): la hora, la interrupción y la precaución de velocidad. */
  private normalizacionDe(s: Estado, n: Normalizacion) {
    const minutos = Math.floor((Date.parse(n.en) - Date.parse(s.horaSuceso)) / MINUTO_MS);
    return {
      normalizadoEn: n.en,
      interrupcion: s.alta.interrumpe ? { desde: s.horaSuceso, hasta: n.en, minutos } : null,
      danosEnLaVia: this.conDanosEnLaVia(s),
      boletinDePrecaucion: n.boletinDePrecaucion,
      fundamentoSinPrecaucion: n.fundamentoSinPrecaucion,
    };
  }

  /** `GET /sucesos/:id/expediente` (T1-24): los documentos con su versión vigente y lo que falta. */
  private expediente(s: Estado) {
    const documentos = s.documentos.map((d) => ({
      id: d.id,
      sucesoId: s.id,
      tipo: d.tipo,
      nombre: d.nombre,
      formulario: d.formulario,
      reservado: false,
      versionId: `${d.id}_v1`,
      version: 1,
      contenido: d.contenido,
      huella: huellaDe(JSON.stringify(d.contenido)),
      motivo: null,
      firmas: d.firmas.map((firmante, i) => ({
        id: `${d.id}_firma_${i + 1}`,
        firmante,
        firmadoPor: "u-e2e",
        firmadoEn: d.registradoEn,
      })),
      registradoPor: "u-e2e",
      registradoEn: d.registradoEn,
    }));
    const informe = s.documentos.find((d) => d.tipo === INFORME_SECTORIAL.tipo);
    const firmasQueFaltan = INFORME_SECTORIAL.firmas.filter((f) => !informe?.firmas.includes(f));
    const faltante = (motivo: "falta" | "incompleto", firmas: string[], detalle: string) => ({
      tipo: INFORME_SECTORIAL.tipo,
      nombre: INFORME_SECTORIAL.nombre,
      formulario: INFORME_SECTORIAL.formulario,
      motivo,
      documentoId: informe?.id ?? null,
      firmas,
      campos: [],
      detalle,
    });
    const faltantes = !informe
      ? [faltante("falta", [], `Falta ${INFORME_SECTORIAL.nombre} (${INFORME_SECTORIAL.formulario})`)]
      : firmasQueFaltan.length > 0
        ? [faltante("incompleto", firmasQueFaltan, `Al ${INFORME_SECTORIAL.nombre.toLowerCase()} le faltan firmas`)]
        : [];
    const reloj = relojesDe(s).find((r) => r.tipo === "expediente");
    return {
      id: `exp_${s.id}`,
      sucesoId: s.id,
      numero: s.numero,
      conOperador: false,
      conDanos: false,
      pasoANivel: null,
      empresaOperadora: null,
      version: s.documentos.length,
      presentadoEn: null,
      presentadoPor: null,
      reloj: reloj ? { inicio: reloj.inicio, vence: reloj.vence, cumplidoEn: null } : null,
      completo: faltantes.length === 0,
      requisitos: [INFORME_SECTORIAL],
      faltantes,
      documentos,
      // Técnico 8.3.4: el expediente se conserva treinta años.
      conservarHasta: `${Number(s.horaSuceso.slice(0, 4)) + 30}-12-31`,
      registradoPor: "u-e2e",
      registradoEn: s.documentos[0]?.registradoEn ?? s.horaSuceso,
      actualizadoEn: s.documentos.at(-1)?.registradoEn ?? s.horaSuceso,
    };
  }

  private evidencia(s: Estado, e: EvidenciaFalsa) {
    return {
      id: e.id,
      sucesoId: s.id,
      clave: `sucesos/${s.id}/${e.id}`,
      version: "v1",
      huella: huellaDe(e.contenido),
      tipo: e.tipo,
      tamano: Buffer.byteLength(e.contenido),
      nombreDeArchivo: e.nombreDeArchivo,
      descripcion: e.descripcion,
      autor: "dispositivo:camara-e2e",
      capturadaEn: e.capturadaEn,
      origenDeCaptura: "dispositivo",
      cargadaPor: "u-e2e",
      cargadaEn: e.capturadaEn,
    };
  }

  /** `GET /sucesos/documentos/:id`: el documento con todas sus versiones (acá, una sola). */
  private versiones(route: Route, id: string) {
    for (const s of this.sucesos.values()) {
      const documento = this.expediente(s).documentos.find((d) => d.id === id);
      if (!documento) continue;
      const { versionId, version, contenido, huella, motivo, firmas, registradoPor, registradoEn } = documento;
      const unica = { id: versionId, numero: version, contenido, huella, motivo, firmas, registradoPor, registradoEn };
      return route.fulfill({ json: { ...documento, versiones: [unica] } });
    }
    return problema(route, 404, "No existe el documento");
  }

  /** `POST /sucesos/:id/expediente/verificacion` (REQ-SUC-010): recalcula las huellas; nada cambió, todo íntegro. */
  private verificar(route: Route, id: string) {
    const s = this.sucesos.get(id);
    if (!s) return problema(route, 404, "No existe el suceso");
    return route.fulfill({
      json: {
        sucesoId: s.id,
        verificadaEn: new Date(this.ahora()).toISOString(),
        integro: true,
        evidencias: s.evidencias.map((e) => ({ id: e.id, huella: huellaDe(e.contenido), estado: "integra" })),
        documentos: this.expediente(s).documentos.map((d) => ({
          documentoId: d.id,
          tipo: d.tipo,
          version: d.version,
          estado: "integra",
        })),
      },
    });
  }

  private enElAlcance(consulta: URLSearchParams) {
    const linea = consulta.get("linea");
    const ramal = consulta.get("ramal");
    return [...this.sucesos.values()].filter((s) => (!linea || s.linea === linea) && (!ramal || s.ramal === ramal));
  }

  /** `GET /sucesos/tablero` (REQ-SUC-034): los sucesos abiertos con sus relojes, el vencimiento más próximo primero. */
  private tablero(consulta: URLSearchParams) {
    const ahora = this.ahora();
    const sucesos = this.enElAlcance(consulta).map((s) => {
      const relojes = relojesDe(s).map((r) => ({ ...r, estado: estadoDelReloj(r, ahora), exposicion: null }));
      const pendientes = relojes.filter((r) => !r.cumplidoEn).map((r) => r.vence);
      return {
        id: s.id,
        numero: s.numero,
        linea: s.linea,
        ramal: s.ramal,
        km: s.km,
        estado: s.estado,
        clase: s.alta.clase,
        gravedad: s.alta.gravedad,
        horaSuceso: s.horaSuceso,
        proximoVencimiento: pendientes.sort()[0] ?? null,
        relojes,
      };
    });
    sucesos.sort((a, b) => (a.proximoVencimiento ?? "~").localeCompare(b.proximoVencimiento ?? "~"));
    return {
      calculadoEn: new Date(ahora).toISOString(),
      escenario: null,
      advertencia: ESCENARIOS.advertencia,
      sucesos,
      siguiente: null,
    };
  }

  /** `GET /sucesos/indicadores` (REQ-SUC-035; SO-PE-001 V.1.12): cuántos hubo por clase y por gravedad. */
  private indicadores(consulta: URLSearchParams) {
    const desde = consulta.get("desde") ?? "";
    const hasta = consulta.get("hasta") ?? "";
    const delPeriodo = this.enElAlcance(consulta).filter((s) => {
      const dia = diaOficial(Date.parse(s.horaSuceso));
      return dia >= desde && dia <= hasta;
    });
    const contar = (clave: (s: Estado) => string, nombres: Record<string, string>) => {
      const cuentas = new Map<string, number>();
      for (const s of delPeriodo) cuentas.set(clave(s), (cuentas.get(clave(s)) ?? 0) + 1);
      return [...cuentas].map(([id, cantidad]) => ({ id, nombre: nombres[id] ?? id, cantidad }));
    };
    return {
      periodo: { desde, hasta },
      total: delPeriodo.length,
      porClase: contar((s) => s.alta.clase, NOMBRES_DE_CLASE),
      porGravedad: contar((s) => s.alta.gravedad, NOMBRES_DE_GRAVEDAD),
    };
  }

  /**
   * `GET /sucesos/parte-diario` (REQ-SUC-018; SO-PE-001 V.1.12), con la regla de `dominio/parteYRegistro.ts`: lo
   * ocurrido ese día, lo anterior que sigue abierto, los hitos registrados ese día y los cortes de vía vigentes al corte.
   */
  private parte(consulta: URLSearchParams) {
    const dia = consulta.get("dia") ?? diaOficial(this.ahora());
    const inicio = Date.parse(`${dia}T00:00:00.000-03:00`);
    const corte = Math.min(this.ahora(), finDelDia(dia));
    const hasta = (iso: string | null | undefined) => (iso && Date.parse(iso) <= corte ? iso : null);
    const visibles = this.enElAlcance(consulta).filter((s) => Date.parse(s.horaSuceso) <= corte);
    const novedad = (s: Estado) => ({
      sucesoId: s.id,
      numero: s.numero,
      linea: s.linea,
      ramal: s.ramal,
      km: s.km,
      horaSuceso: s.horaSuceso,
      clase: s.alta.clase,
      categoria: s.alta.categoria,
      subtipo: null,
      gravedad: s.alta.gravedad,
      interrumpe: s.alta.interrumpe,
      victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
      normalizadoEn: hasta(s.normalizacion?.en),
      cerradoEn: null,
    });
    const ampliaciones = visibles
      .flatMap((s) => [
        ...(s.inicioTrabajos ? [{ s, tipo: "inicio_de_trabajos", en: s.inicioTrabajos }] : []),
        ...(s.normalizacion ? [{ s, tipo: "normalizacion", en: s.normalizacion.en }] : []),
      ])
      .filter((h) => Date.parse(h.en) >= inicio && Date.parse(h.en) <= corte)
      .sort((a, b) => a.en.localeCompare(b.en))
      .map((h) => ({ sucesoId: h.s.id, numero: h.s.numero, tipo: h.tipo, en: h.en }));
    return {
      dia,
      corte: new Date(corte).toISOString(),
      completo: corte === finDelDia(dia),
      filtro: { linea: consulta.get("linea") },
      novedadesDelDia: visibles.filter((s) => Date.parse(s.horaSuceso) >= inicio).map(novedad),
      novedadesAnteriores: visibles.filter((s) => Date.parse(s.horaSuceso) < inicio).map(novedad),
      ampliaciones,
      cortesDeVia: visibles
        .filter((s) => s.alta.interrumpe && !hasta(s.normalizacion?.en))
        .map((s) => ({
          sucesoId: s.id,
          numero: s.numero,
          linea: s.linea,
          ramal: s.ramal,
          km: s.km,
          desde: s.horaSuceso,
          minutos: Math.floor((corte - Date.parse(s.horaSuceso)) / MINUTO_MS),
        })),
    };
  }
}

/** `GET /sucesos/escenarios-de-peaje` (REQ-SUC-036): la exposición de referencia, nunca un monto exigible. */
const ESCENARIOS = {
  upPorPeajeMaximo: 100,
  advertencia: "Valores de referencia para la gestión interna; no son montos exigibles",
  escenarios: [
    { id: "tope_belgrano", nombre: "Tope del Belgrano", linea: "belgrano", peajeMaximo: 25.97, norma: "Anexo IV 3" },
  ],
};

function problema(route: Route, estado: number, titulo: string, extra: Record<string, unknown> = {}) {
  return route.fulfill({
    status: estado,
    contentType: "application/problem+json",
    body: JSON.stringify({ type: "about:blank", title: titulo, status: estado, ...extra }),
  });
}
