// Montaje del módulo: la fábrica del plugin, que `apps/api` registra una sola vez, y las listas del worker.
import type { Kysely } from "@crm/db";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { crearRedEnMemoria } from "../redEnMemoria.test-utils.ts";
import { crearTareasDeSucesos, RELOJES_DEL_PLAN, suscriptores, tareas } from "../worker.ts";
import { crearPluginDeSucesos, type DependenciasDeSucesos } from "./index.ts";

// El montaje no toca la base: solo registra las rutas.
const dependencias: DependenciasDeSucesos = {
  db: {} as Kysely<TablasDeSucesos>,
  concesion: { tomaDePosesion: new Date("2027-03-01T03:00:00Z"), finDeConcesion: "2077-02-28" },
  consultasDeRed: crearRedEnMemoria([]),
};

describe("montaje del módulo", () => {
  it("la fábrica devuelve un plugin de Fastify con las rutas del suceso, el tablero, el estado de situación, los indicadores, la recurrencia, los escenarios de peaje, el parte diario, el registro semestral, el expediente, las evidencias, las personas, la lectura auditada de los datos reservados, la investigación, las medidas, el cierre, los daños de terceros, los arrollamientos, los convenios de pasajeros, las demandas, los pedidos de informe, el paso a nivel, los avisos, los contactos y recursos de emergencia, las comunicaciones con constancia y el plan de respuesta, cada una con su permiso", async () => {
    const app = Fastify();
    const rutas: string[] = [];
    app.addHook("onRoute", (ruta) => {
      if (ruta.method !== "HEAD") rutas.push(`${ruta.method} ${ruta.url} ${JSON.stringify(ruta.config?.permiso)}`);
    });
    await app.register(crearPluginDeSucesos(dependencias));
    await app.ready();
    const permiso = (accion: string, recurso: string) => JSON.stringify({ accion, recurso });
    const plan = "sucesos.plan-de-respuesta";
    const simulacro = "sucesos.simulacro";
    const personal = "sucesos.personal-del-pre";
    const capacitacion = "sucesos.capacitacion";
    const base = "/sucesos/plan-de-respuesta";
    const suceso = "sucesos.suceso";
    const expediente = "sucesos.expediente";
    const evidencia = "sucesos.evidencia";
    const persona = "sucesos.persona";
    const pedido = "sucesos.pedido-de-informe";
    const paso = "sucesos.paso-a-nivel";
    const aviso = "sucesos.aviso";
    const contacto = "sucesos.contacto-de-emergencia";
    const recurso = "sucesos.recurso-de-auxilio";
    const dano = "sucesos.dano-de-terceros";
    const arrollamiento = "sucesos.arrollamiento";
    const convenio = "sucesos.convenio-de-pasajeros";
    const demanda = "sucesos.demanda";
    const normalizacion = "sucesos.normalizacion";
    const situacion = "sucesos.estado-de-situacion";
    const parte = "sucesos.parte-diario";
    const registro = "sucesos.registro-semestral";
    const aLaCnrt = "sucesos.documento-a-la-cnrt";
    const comunicacion = "sucesos.comunicacion";
    expect(rutas).toEqual([
      `GET /sucesos ${permiso("leer", suceso)}`,
      // T1-327: la verificación del alta que no se pudo confirmar pide el permiso de alta.
      `POST /sucesos/altas-propias/verificacion ${permiso("escribir", suceso)}`,
      `POST /sucesos ${permiso("escribir", suceso)}`,
      `GET /sucesos/:id ${permiso("leer", suceso)}`,
      `PATCH /sucesos/:id ${permiso("escribir", suceso)}`,
      `POST /sucesos/:id/informar ${permiso("escribir", suceso)}`,
      // T1-442: la vista previa de la revisión es para quien puede corregir.
      `GET /sucesos/revision-de-ubicaciones ${permiso("escribir", suceso)}`,
      `POST /sucesos/revision-de-ubicaciones ${permiso("escribir", suceso)}`,
      `POST /sucesos/:id/inicio-de-trabajos ${permiso("escribir", suceso)}`,
      `POST /sucesos/:id/normalizacion ${permiso("escribir", normalizacion)}`,
      `GET /sucesos/:id/normalizacion ${permiso("leer", normalizacion)}`,
      `GET /sucesos/normalizaciones ${permiso("leer", normalizacion)}`,
      `GET /sucesos/normalizaciones/:id ${permiso("leer", normalizacion)}`,
      `GET /sucesos/interrupciones-por-ramal ${permiso("leer", normalizacion)}`,
      `GET /sucesos/tablero ${permiso("leer", suceso)}`,
      `GET /sucesos/estado-de-situacion ${permiso("leer", situacion)}`,
      `POST /sucesos/estado-de-situacion ${permiso("escribir", situacion)}`,
      `GET /sucesos/estado-de-situacion/:id ${permiso("leer", situacion)}`,
      `GET /sucesos/estado-de-situacion/:id/pdf ${permiso("leer", situacion)}`,
      `GET /sucesos/indicadores ${permiso("leer", suceso)}`,
      `GET /sucesos/escenarios-de-peaje ${permiso("leer", suceso)}`,
      `GET /sucesos/:id/recurrencia ${permiso("leer", suceso)}`,
      `GET /sucesos/parte-diario ${permiso("leer", parte)}`,
      `GET /sucesos/registro-semestral ${permiso("leer", registro)}`,
      `GET /sucesos/registro-semestral/semestres ${permiso("leer", registro)}`,
      `GET /sucesos/:id/registro-semestral ${permiso("leer", registro)}`,
      // T1-72: el parte y el registro emitidos y su envío a la CNRT.
      `GET /sucesos/documentos-a-la-cnrt ${permiso("leer", aLaCnrt)}`,
      `POST /sucesos/documentos-a-la-cnrt ${permiso("escribir", aLaCnrt)}`,
      `GET /sucesos/documentos-a-la-cnrt/:id ${permiso("leer", aLaCnrt)}`,
      `GET /sucesos/documentos-a-la-cnrt/:id/pdf ${permiso("leer", aLaCnrt)}`,
      `GET /sucesos/documentos-a-la-cnrt/:id/verificacion ${permiso("leer", aLaCnrt)}`,
      `POST /sucesos/documentos-a-la-cnrt/:id/envios ${permiso("escribir", aLaCnrt)}`,
      `POST /sucesos/envios-a-la-cnrt/:id/validacion ${permiso("escribir", aLaCnrt)}`,
      `POST /sucesos/envios-a-la-cnrt/:id/anulacion ${permiso("escribir", aLaCnrt)}`,
      // T1-633: que se anuló un envío, sin el documento.
      `GET /sucesos/envios-a-la-cnrt/anulados ${permiso("leer", aLaCnrt)}`,
      `GET /sucesos/envios-a-la-cnrt/:id/archivo ${permiso("leer", aLaCnrt)}`,
      `GET /sucesos/expedientes ${permiso("leer", expediente)}`,
      `GET /sucesos/:id/expediente ${permiso("leer", expediente)}`,
      `POST /sucesos/:id/expediente ${permiso("escribir", expediente)}`,
      `PATCH /sucesos/:id/expediente ${permiso("escribir", expediente)}`,
      `POST /sucesos/:id/expediente/presentar ${permiso("escribir", expediente)}`,
      `POST /sucesos/:id/expediente/documentos ${permiso("escribir", expediente)}`,
      `GET /sucesos/documentos/:id ${permiso("leer", expediente)}`,
      `POST /sucesos/documentos/:id/versiones ${permiso("escribir", expediente)}`,
      `POST /sucesos/documentos/:id/firmas ${permiso("escribir", expediente)}`,
      `GET /sucesos/firmas/:id ${permiso("leer", expediente)}`,
      `GET /sucesos/evidencias ${permiso("leer", evidencia)}`,
      `GET /sucesos/:id/evidencias ${permiso("leer", evidencia)}`,
      `POST /sucesos/:id/evidencias ${permiso("escribir", evidencia)}`,
      `GET /sucesos/evidencias/:id ${permiso("leer", evidencia)}`,
      `POST /sucesos/:id/expediente/verificacion ${permiso("leer", expediente)}`,
      `POST /sucesos/:id/personas ${permiso("escribir", persona)}`,
      `GET /sucesos/:id/personas/cantidad ${permiso("leer", persona)}`,
      `POST /sucesos/:id/datos-reservados/lecturas ${JSON.stringify({ rol: "datos_reservados", accion: "leer", recurso: "sucesos.datos-reservados" })}`,
      `GET /sucesos/investigaciones ${permiso("leer", "sucesos.investigacion")}`,
      `POST /sucesos/:id/investigacion ${permiso("escribir", "sucesos.investigacion")}`,
      `GET /sucesos/:id/investigacion ${permiso("leer", "sucesos.investigacion")}`,
      `GET /sucesos/investigaciones/:id ${permiso("leer", "sucesos.investigacion")}`,
      `PATCH /sucesos/investigaciones/:id ${permiso("escribir", "sucesos.investigacion")}`,
      `POST /sucesos/investigaciones/:id/firma ${permiso("escribir", "sucesos.investigacion")}`,
      `POST /sucesos/:id/cierre ${permiso("escribir", suceso)}`,
      `GET /sucesos/medidas ${permiso("leer", "sucesos.medida")}`,
      `GET /sucesos/:id/medidas ${permiso("leer", "sucesos.medida")}`,
      `POST /sucesos/:id/medidas ${permiso("escribir", "sucesos.medida")}`,
      `GET /sucesos/medidas/:id ${permiso("leer", "sucesos.medida")}`,
      `POST /sucesos/medidas/:id/evidencias ${permiso("escribir", "sucesos.medida")}`,
      `POST /sucesos/medidas/:id/cumplimiento ${permiso("escribir", "sucesos.medida")}`,
      `POST /sucesos/medidas/:id/verificacion ${permiso("escribir", "sucesos.medida")}`,
      `GET /sucesos/danos ${permiso("leer", dano)}`,
      `POST /sucesos/:id/dano ${permiso("escribir", dano)}`,
      `GET /sucesos/:id/dano ${permiso("leer", dano)}`,
      `GET /sucesos/danos/:id ${permiso("leer", dano)}`,
      `POST /sucesos/danos/:id/bienes ${permiso("escribir", dano)}`,
      `POST /sucesos/danos/:id/costos ${permiso("escribir", dano)}`,
      `POST /sucesos/danos/:id/planilla/firma ${permiso("escribir", dano)}`,
      `POST /sucesos/danos/:id/reconstruccion ${permiso("escribir", dano)}`,
      `GET /sucesos/arrollamientos ${permiso("leer", arrollamiento)}`,
      `POST /sucesos/:id/arrollamiento ${permiso("escribir", arrollamiento)}`,
      `GET /sucesos/:id/arrollamiento ${permiso("leer", arrollamiento)}`,
      `GET /sucesos/arrollamientos/:id ${permiso("leer", arrollamiento)}`,
      `GET /sucesos/convenios-de-pasajeros ${permiso("leer", convenio)}`,
      `GET /sucesos/convenios-de-pasajeros/estadistica ${permiso("leer", convenio)}`,
      `GET /sucesos/convenios-de-pasajeros/vinculos ${permiso("leer", convenio)}`,
      `POST /sucesos/:id/convenio-de-pasajeros ${permiso("escribir", convenio)}`,
      `GET /sucesos/:id/convenio-de-pasajeros ${permiso("leer", convenio)}`,
      `GET /sucesos/demandas ${permiso("leer", demanda)}`,
      `POST /sucesos/:id/demandas ${permiso("escribir", demanda)}`,
      `GET /sucesos/:id/demandas ${permiso("leer", demanda)}`,
      `GET /sucesos/demandas/:id ${permiso("leer", demanda)}`,
      `POST /sucesos/demandas/:id/aviso ${permiso("escribir", demanda)}`,
      `GET /sucesos/pedidos-de-informe ${permiso("leer", pedido)}`,
      `GET /sucesos/:id/pedidos-de-informe ${permiso("leer", pedido)}`,
      `GET /sucesos/:id/pedidos-de-informe/cantidad ${permiso("leer", pedido)}`,
      `POST /sucesos/:id/pedidos-de-informe ${permiso("escribir", pedido)}`,
      `GET /sucesos/pedidos-de-informe/:id ${permiso("leer", pedido)}`,
      `POST /sucesos/pedidos-de-informe/:id/descargo ${permiso("escribir", pedido)}`,
      `GET /sucesos/descargos/:id ${permiso("leer", pedido)}`,
      `GET /sucesos/:id/paso-a-nivel ${permiso("leer", paso)}`,
      `POST /sucesos/:id/paso-a-nivel/cierre ${permiso("escribir", paso)}`,
      `GET /sucesos/avisos ${permiso("leer", aviso)}`,
      `GET /sucesos/:id/avisos ${permiso("leer", aviso)}`,
      `POST /sucesos/:id/avisos ${permiso("escribir", aviso)}`,
      `GET /sucesos/avisos/:id ${permiso("leer", aviso)}`,
      `POST /sucesos/:id/validaciones-de-difusion ${permiso("escribir", "sucesos.difusion")}`,
      `POST /sucesos/:id/hecho-relevante/descarte ${permiso("escribir", "sucesos.hecho-relevante")}`,
      `GET /sucesos/emergencias ${permiso("leer", contacto)}`,
      `GET /sucesos/contactos-de-emergencia ${permiso("leer", contacto)}`,
      `POST /sucesos/contactos-de-emergencia ${permiso("escribir", contacto)}`,
      `PATCH /sucesos/contactos-de-emergencia/:id ${permiso("escribir", contacto)}`,
      `GET /sucesos/recursos-de-auxilio ${permiso("leer", recurso)}`,
      `POST /sucesos/recursos-de-auxilio ${permiso("escribir", recurso)}`,
      `PATCH /sucesos/recursos-de-auxilio/:id ${permiso("escribir", recurso)}`,
      `GET /sucesos/comunicaciones ${permiso("leer", comunicacion)}`,
      `GET /sucesos/:id/comunicaciones ${permiso("leer", comunicacion)}`,
      `POST /sucesos/:id/comunicaciones ${permiso("escribir", comunicacion)}`,
      `POST /sucesos/comunicaciones/:id/constancias ${permiso("escribir", comunicacion)}`,
      `POST /sucesos/comunicaciones/:id/validacion ${permiso("escribir", comunicacion)}`,
      `GET /sucesos/comunicaciones/:id ${permiso("leer", comunicacion)}`,
      `GET /sucesos/exportacion ${permiso("leer", "sucesos.exportacion")}`,
      `POST /sucesos/:id/exportacion ${permiso("leer", suceso)}`,
      `GET ${base}/situacion ${permiso("leer", plan)}`,
      `GET ${base}/versiones ${permiso("leer", plan)}`,
      `POST ${base}/versiones ${permiso("escribir", plan)}`,
      `GET ${base}/versiones/:id ${permiso("leer", plan)}`,
      `POST ${base}/versiones/:id/comunicacion ${permiso("escribir", plan)}`,
      `POST ${base}/versiones/:id/coordinaciones ${permiso("escribir", plan)}`,
      `GET ${base}/cambios-significativos ${permiso("leer", plan)}`,
      `POST ${base}/cambios-significativos ${permiso("escribir", plan)}`,
      `GET ${base}/simulacros ${permiso("leer", simulacro)}`,
      `POST ${base}/simulacros ${permiso("escribir", simulacro)}`,
      `GET ${base}/simulacros/:id ${permiso("leer", simulacro)}`,
      `PATCH ${base}/simulacros/:id ${permiso("escribir", simulacro)}`,
      `GET ${base}/personal ${permiso("leer", personal)}`,
      `POST ${base}/personal ${permiso("escribir", personal)}`,
      `PATCH ${base}/personal/:id ${permiso("escribir", personal)}`,
      `GET ${base}/capacitaciones ${permiso("leer", capacitacion)}`,
      `POST ${base}/capacitaciones ${permiso("escribir", capacitacion)}`,
      `GET ${base}/capacitaciones/faltantes ${permiso("leer", capacitacion)}`,
      `GET ${base}/capacitaciones/exportacion ${permiso("leer", capacitacion)}`,
      `GET ${base}/capacitaciones/:id ${permiso("leer", capacitacion)}`,
      `PATCH ${base}/capacitaciones/:id ${permiso("escribir", capacitacion)}`,
    ]);
    await app.close();
  });

  it("cada llamada a la fábrica da un plugin nuevo, para montarlo con sus dependencias", () => {
    expect(crearPluginDeSucesos(dependencias)).not.toBe(crearPluginDeSucesos(dependencias));
  });

  it("el worker recibe las listas de suscriptores y tareas fijas del módulo, vacías por ahora", () => {
    expect(suscriptores).toEqual([]);
    expect(tareas).toEqual([]);
  });

  it("las tareas con configuración traen los relojes del plan de respuesta, una vez por día", () => {
    const [reloj, ...resto] = crearTareasDeSucesos({ concesion: dependencias.concesion });
    expect(resto).toEqual([]);
    expect(reloj).toMatchObject({
      nombre: RELOJES_DEL_PLAN,
      cron: "13 6 * * *",
      zonaHoraria: "America/Argentina/Buenos_Aires",
    });
  });
});
