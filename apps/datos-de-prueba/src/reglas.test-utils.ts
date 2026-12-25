// «Nadie es real» (Ley 25.326, arts. 2 y 4): qué puede llevar cada campo que se envía. Lo usan los tests de la carga.
import { expect } from "vitest";
import { esCuilValido, NOMBRES, PREFIJO } from "./ficticios.ts";
import { LINEAS_DE_LA_RED } from "./lugaresDeLaRed.ts";
import type { Pedido } from "./montaje.ts";

export type Regla = (valor: string) => boolean;

export const con =
  (patron: RegExp): Regla =>
  (valor) =>
    patron.test(valor);
export const libre = con(/^DATO DE PRUEBA: \S/);
export const conSuClave = con(/^DATO DE PRUEBA \[[^\]]+\]: \S/);
export const codigo = con(/^[a-z][a-z0-9_-]*$/);
export const instante = con(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
export const fecha = con(/^\d{4}-\d{2}-\d{2}$/);
export const nombre: Regla = (valor) => (NOMBRES as readonly string[]).includes(valor);
export const pdf: Regla = (valor) => {
  const contenido = Buffer.from(valor, "base64").toString("latin1");
  const textos = [...contenido.matchAll(/^\((.*)\) Tj/gm)].map((m) => m[1]);
  return contenido.startsWith("%PDF-") && textos[0] === PREFIJO;
};
export const foto: Regla = (valor) => {
  const contenido = Buffer.from(valor, "base64").toString("latin1");
  return contenido.slice(1, 4) === "PNG" && contenido.includes(`tEXtComment\0${PREFIJO}: `);
};

/** Cada texto de un cuerpo con la ruta de su campo (sin los índices de las listas). */
function textosDe(valor: unknown, campo = ""): [campo: string, texto: string][] {
  if (typeof valor === "string") return [[campo, valor]];
  if (Array.isArray(valor)) return valor.flatMap((v) => textosDe(v, campo));
  if (valor === null || typeof valor !== "object") return [];
  return Object.entries(valor).flatMap(([clave, v]) => textosDe(v, campo ? `${campo}.${clave}` : clave));
}

export function textosPorCampo(enviados: readonly Pedido[]): Map<string, Set<string>> {
  const textos = new Map<string, Set<string>>();
  for (const { url, cuerpo } of enviados) {
    const ruta = url.replace(/[a-z]{3}_[0-9a-f-]{36}/, ":id");
    for (const [campo, valor] of textosDe(cuerpo)) {
      const clave = `${ruta} ${campo}`;
      textos.set(clave, (textos.get(clave) ?? new Set()).add(valor));
    }
  }
  return textos;
}

/** Los archivos en base64 (`contenido`) y las huellas no son textos: los controla la regla de su campo. Las planillas, sí. */
export function exigirSinDatosDePersonas(textos: Map<string, Set<string>>): void {
  for (const [campo, valores] of textos) {
    if (campo.endsWith("huella") || (/[. ]contenido$/.test(campo) && !campo.startsWith("/red/"))) continue;
    for (const valor of valores) {
      for (const [cuil] of valor.matchAll(/\b\d{2}-?\d{8}-?\d\b/g)) expect(esCuilValido(cuil), campo).toBe(false);
      expect(valor, campo).not.toMatch(/\bDNI\b|\b\d{1,2}\.\d{3}\.\d{3}\b/);
      expect(valor.replaceAll("@example.org", ""), campo).not.toContain("@");
      expect(valor, campo).not.toMatch(/\b([A-Z]{3} ?\d{3}|[A-Z]{2} ?\d{3} ?[A-Z]{2})\b/);
    }
  }
}

const pdfDeclarado = con(/^application\/pdf$/);
const fotoDeclarada = con(/^image\/png$/);
const idDe = (prefijo: string) => con(new RegExp(`^${prefijo}_[0-9a-f-]{36}$`));
const tomada = con(/^\d{4}-\d{2}-\d{2}T12:00:00-03:00$/);
/** Lo que se lee en una lista: el nombre y al final la marca. */
const conLaMarca = con(/^\S.* \(DATO DE PRUEBA(, código inventado)?\)$/);
/** Una estación lleva su nombre limpio, porque el anexo 2 la busca por él: la marca va en su fuente. */
const estacion: Regla = (valor) =>
  Object.values(LINEAS_DE_LA_RED).some((l) => l.ramales.some((r) => r.estaciones.some((e) => e.nombre === valor)));
/** Dice que no es del pliego, y cada fila que nombra algo lleva la marca o es una estación. */
const planilla: Regla = (valor) => {
  const [aviso, columnas, ...filas] = valor.trimEnd().split("\n") as [string, string, ...string[]];
  return (
    /^# DATO DE PRUEBA: \S/.test(aviso) &&
    filas.length > 0 &&
    filas.every((f) => (columnas.includes(";nombre;") ? estacion(f.split(";")[2] ?? "") : f.includes("DATO DE PRUEBA")))
  );
};

/** Una regla por campo de cada ruta. Un campo sin regla hace fallar el test: hay que decidir qué puede llevar. */
export const REGLAS: Record<string, Regla> = {
  "/red/carga-inicial/lineas codigo": codigo,
  "/red/carga-inicial/lineas nombre": conLaMarca,
  "/red/carga-inicial/ramales id": codigo,
  "/red/carga-inicial/ramales linea": codigo,
  "/red/carga-inicial/ramales nombre": conLaMarca,
  "/red/carga-inicial/limites ramal": codigo,
  "/red/carga-inicial/limites tipo": codigo,
  "/red/carga-inicial/limites fuente": libre,
  "/red/carga-inicial/limites descripcion": libre,
  "/red/carga-inicial/limites vigenteDesde": fecha,
  "/red/carga-inicial/estaciones linea": codigo,
  "/red/carga-inicial/estaciones estaciones.tipo": codigo,
  "/red/carga-inicial/estaciones estaciones.nombre": estacion,
  "/red/carga-inicial/estaciones estaciones.ramal": codigo,
  "/red/carga-inicial/estaciones estaciones.fuente": libre,
  "/red/carga-inicial/estaciones estaciones.vigenteDesde": fecha,
  "/red/carga-inicial/listados-de-ramales linea": codigo,
  "/red/carga-inicial/listados-de-ramales archivo": libre,
  "/red/carga-inicial/listados-de-ramales contenido": planilla,
  "/red/carga-inicial/listados-de-ramales vigenteDesde": fecha,
  "/red/carga-inicial/coordenadas-de-estaciones linea": codigo,
  "/red/carga-inicial/coordenadas-de-estaciones archivo": libre,
  "/red/carga-inicial/coordenadas-de-estaciones contenido": planilla,
  "/red/carga-inicial/coordenadas-de-estaciones vigenteDesde": fecha,
  "/red/carga-inicial/pasos-a-nivel linea": codigo,
  "/red/carga-inicial/pasos-a-nivel archivo": libre,
  "/red/carga-inicial/pasos-a-nivel contenido": planilla,
  "/red/carga-inicial/pasos-a-nivel vigenteDesde": fecha,
  "/red/carga-inicial/obras-de-arte linea": codigo,
  "/red/carga-inicial/obras-de-arte archivo": libre,
  "/red/carga-inicial/obras-de-arte contenido": planilla,
  "/red/carga-inicial/obras-de-arte vigenteDesde": fecha,
  "/red/carga-inicial/ejes ramal": codigo,
  "/red/carga-inicial/ejes vigenteDesde": fecha,
  "/red/carga-inicial/ejes fundamento": libre,
  "/red/carga-inicial/situaciones tramoId": con(/^\d+$/),
  "/red/carga-inicial/situaciones situacion": codigo,
  "/red/carga-inicial/situaciones causa": libre,
  "/red/carga-inicial/situaciones acto": libre,
  "/red/carga-inicial/situaciones actoFecha": fecha,
  "/red/carga-inicial/situaciones fundamento": libre,
  "/red/carga-inicial/responsables ramal": codigo,
  "/red/carga-inicial/responsables empresa": con(/^via-norte$/),
  "/red/carga-inicial/responsables funcion": codigo,
  "/red/carga-inicial/responsables tipo": codigo,
  "/red/carga-inicial/responsables acto": libre,
  "/red/carga-inicial/responsables actoFecha": fecha,
  "/red/carga-inicial/responsables vigenteDesde": fecha,
  "/red/carga-inicial/responsables fundamento": libre,
  "/red/carga-inicial/responsables autorizacion.acto": libre,
  "/red/carga-inicial/responsables autorizacion.fecha": fecha,
  "/sucesos linea": codigo,
  "/sucesos ramal": codigo,
  "/sucesos horaSuceso": instante,
  "/sucesos horaConocimiento": instante,
  "/sucesos clase": codigo,
  "/sucesos categoria": codigo,
  "/sucesos subtipo": codigo,
  "/sucesos gravedad": codigo,
  "/sucesos noConformidad": codigo,
  "/sucesos tren": libre,
  "/sucesos locomotora": libre,
  "/sucesos conductor.nombre": nombre,
  "/sucesos conductor.legajo": con(/^PRUEBA-L\d{4}$/),
  "/sucesos jefeTren.nombre": nombre,
  "/sucesos jefeTren.legajo": con(/^PRUEBA-L\d{4}$/),
  "/sucesos origen": libre,
  "/sucesos destino": libre,
  "/sucesos magnitud.vagones.numero": con(/^PRUEBA-V\d{4}$/),
  "/sucesos magnitud.vagones.estado": libre,
  "/sucesos magnitud.detalle": libre,
  "/sucesos clima": libre,
  // La entidad raíz: cada suceso se reconoce como dato de prueba en el listado.
  "/sucesos otrosDatos": conSuClave,
  "/sucesos/:id/inicio-de-trabajos inicioTrabajos": instante,
  "/sucesos/:id/normalizacion normalizadoEn": instante,
  "/sucesos/:id/normalizacion boletinDePrecaucion": con(/^PRUEBA-BP-\d{3}$/),
  "/sucesos/:id/hecho-relevante/descarte fundamento": libre,
  "/sucesos/:id/comunicaciones tipo": codigo,
  "/sucesos/:id/comunicaciones huella": con(/^[0-9a-f]{64}$/),
  "/sucesos/:id/comunicaciones canal": codigo,
  "/sucesos/:id/comunicaciones enviadaEn": instante,
  "/sucesos/:id/comunicaciones envios.destino": codigo,
  "/sucesos/:id/comunicaciones envios.destinatario": con(/^[a-z-]+@example\.org$/),
  "/sucesos/:id/comunicaciones envios.constancia": libre,
  "/sucesos/:id/personas rol": codigo,
  "/sucesos/:id/personas nombre": nombre,
  "/sucesos/:id/personas documento": (valor) =>
    /^CUIL 20-00000\d{3}-\d \(FICTICIO\)$/.test(valor) && !esCuilValido(valor),
  "/sucesos/:id/personas domicilio": libre,
  "/sucesos/:id/personas contacto": con(/^\(000\) 000-\d{4}$/),
  "/sucesos/:id/personas lesiones": libre,
  "/sucesos/:id/evidencias archivo.tipo": con(/^application\/pdf$/),
  "/sucesos/:id/evidencias archivo.contenido": pdf,
  "/sucesos/:id/evidencias capturadaEn": instante,
  "/sucesos/:id/evidencias origenDeCaptura": codigo,
  "/sucesos/:id/evidencias nombreDeArchivo": con(/^DATO DE PRUEBA .+\.pdf$/),
  "/sucesos/:id/evidencias descripcion": libre,
  "/sucesos/:id/expediente pasoANivel": codigo,
  "/sucesos/:id/expediente empresaOperadora": con(/^operador-ejemplo$/),
  "/sucesos/:id/expediente/documentos tipo": codigo,
  "/sucesos/:id/expediente/documentos contenido.descripcion": libre,
  "/sucesos/:id/expediente/documentos contenido.recursos": libre,
  "/sucesos/:id/expediente/documentos contenido.hecho": libre,
  "/sucesos/:id/expediente/documentos contenido.mecanica": libre,
  "/sucesos/:id/expediente/documentos contenido.causas": libre,
  "/sucesos/:id/expediente/documentos contenido.escribano": libre,
  "/sucesos/:id/expediente/documentos contenido.comisaria": libre,
  "/sucesos/:id/expediente/documentos contenido.fecha": fecha,
  "/sucesos/:id/expediente/documentos contenido.numero": con(/^PRUEBA-D\d+$/),
  "/sucesos/documentos/:id/firmas firmante": codigo,
  "/sucesos/:id/paso-a-nivel/cierre cerradoEn": instante,
  "/sucesos/:id/investigacion causas": libre,
  "/sucesos/:id/investigacion conclusiones": libre,
  "/sucesos/:id/medidas origen": codigo,
  "/sucesos/:id/medidas descripcion": libre,
  "/sucesos/:id/medidas responsable": libre,
  "/sucesos/:id/medidas vence": fecha,
  "/ambiente/sgas/versiones vigenteDesde": fecha,
  "/ambiente/sgas/versiones responsable": conSuClave,
  "/ambiente/sgas/versiones normasDeReferencia": con(/^(Ley 25\.675|Normas de desempeño de la IFC)$/),
  "/ambiente/sgas/versiones documento.tipo": con(/^application\/pdf$/),
  "/ambiente/sgas/versiones documento.contenido": pdf,
  "/ambiente/sgas/versiones/:id/presentacion presentadaEn": instante,
  "/ambiente/sgas/versiones/:id/presentacion medio": codigo,
  "/ambiente/sgas/versiones/:id/presentacion referencia": libre,
  "/ambiente/pedidos-de-informacion recibidoEn": instante,
  "/ambiente/pedidos-de-informacion requirente": conSuClave,
  "/ambiente/pedidos-de-informacion referencia": libre,
  "/ambiente/pedidos-de-informacion asunto": conSuClave,
  "/ambiente/pedidos-de-informacion plazo.unidad": codigo,
  "/ambiente/pedidos-de-informacion/:id/documentos origen": codigo,
  "/ambiente/pedidos-de-informacion/:id/documentos clase": codigo,
  "/ambiente/pedidos-de-informacion/:id/documentos descripcion": libre,
  "/ambiente/pedidos-de-informacion/:id/documentos documento.tipo": con(/^application\/pdf$/),
  "/ambiente/pedidos-de-informacion/:id/documentos documento.contenido": pdf,
  "/ambiente/pedidos-de-informacion/:id/respuesta texto": libre,
  "/ambiente/pedidos-de-informacion/:id/respuesta enviadaEn": instante,
  "/ambiente/pedidos-de-informacion/:id/respuesta medio": codigo,
  "/ambiente/pedidos-de-informacion/:id/respuesta referencia": libre,
  "/acceso/procedimiento/versiones titulo": conSuClave,
  "/acceso/procedimiento/versiones referencia": libre,
  "/acceso/procedimiento/versiones cambios": libre,
  "/acceso/procedimiento/versiones/:id/presentacion presentadaEl": fecha,
  "/acceso/procedimiento/versiones/:id/presentacion constancia": libre,
  "/acceso/procedimiento/versiones/:id/aprobacion aprobadaEl": fecha,
  "/acceso/procedimiento/versiones/:id/aprobacion acto": libre,
  "/acceso/procedimiento/versiones/:id/respuesta resultado": codigo,
  "/acceso/procedimiento/versiones/:id/respuesta respondidaEl": fecha,
  "/acceso/procedimiento/versiones/:id/respuesta constancia": libre,
  "/acceso/convenio-modelo/versiones titulo": conSuClave,
  "/acceso/convenio-modelo/versiones referencia": libre,
  "/acceso/convenio-modelo/versiones cambios": libre,
  "/acceso/convenio-modelo/versiones/:id/presentacion presentadaEl": fecha,
  "/acceso/convenio-modelo/versiones/:id/presentacion constancia": libre,
  "/acceso/convenio-modelo/versiones/:id/aprobacion aprobadaEl": fecha,
  "/acceso/convenio-modelo/versiones/:id/aprobacion acto": libre,
  "/acceso/convenio-modelo/versiones/:id/respuesta resultado": codigo,
  "/acceso/convenio-modelo/versiones/:id/respuesta respondidaEl": fecha,
  "/acceso/convenio-modelo/versiones/:id/respuesta constancia": libre,
  "/peaje/peaje-maximo linea": codigo,
  "/peaje/peaje-maximo causa": codigo,
  "/peaje/peaje-maximo valor": con(/^0\.\d{5}$/),
  "/peaje/peaje-maximo componenteRecomposicion": con(/^0\.\d{5}$/),
  "/peaje/peaje-maximo acto.descripcion": conSuClave,
  "/peaje/peaje-maximo acto.fecha": fecha,
  "/peaje/peaje-maximo vigenteDesde": fecha,
  "/trafico/decisiones-de-sistema linea": codigo,
  "/trafico/decisiones-de-sistema firmaDelContrato": fecha,
  "/trafico/decisiones-de-sistema tomaDePosesion": fecha,
  "/trafico/decisiones-de-sistema decision": codigo,
  "/trafico/decisiones-de-sistema decididaEl": fecha,
  "/trafico/decisiones-de-sistema sistema": libre,
  "/trafico/decisiones-de-sistema fundamento": libre,
  "/trafico/decisiones-de-sistema/:id/comunicaciones comunicadaEl": fecha,
  "/trafico/decisiones-de-sistema/:id/comunicaciones referencia": libre,
  "/trafico/decisiones-de-sistema/:id/comunicaciones constancia.tipo": con(/^application\/pdf$/),
  "/trafico/decisiones-de-sistema/:id/comunicaciones constancia.contenido": pdf,
  "/stc/sistemas-conectados linea": codigo,
  // Nunca un sistema de control de trenes real.
  "/stc/sistemas-conectados tipo": con(/^simulador$/),
  "/stc/sistemas-conectados nombre": libre,
  "/stc/sistemas-conectados rigeDesde": fecha,
  "/bienes/inventario clase": codigo,
  "/bienes/inventario linea": codigo,
  "/bienes/inventario tipo": codigo,
  "/bienes/inventario descripcion": conSuClave,
  "/bienes/inventario ramal": codigo,
  "/bienes/inventario estado": codigo,
  "/bienes/inventario actoDeAfectacion.referencia": libre,
  "/bienes/inventario actoDeAfectacion.fecha": fecha,
  "/bienes/relevamientos bienId": idDe("bie"),
  "/bienes/relevamientos fecha": fecha,
  "/bienes/relevamientos responsable": libre,
  "/bienes/relevamientos existencia": codigo,
  "/bienes/relevamientos estadoFisico": libre,
  "/bienes/relevamientos estadoJuridico": libre,
  "/bienes/relevamientos contratosYGravamenes.tipo": codigo,
  "/bienes/relevamientos contratosYGravamenes.descripcion": libre,
  "/bienes/relevamientos contratosYGravamenes.referencia": libre,
  "/bienes/observaciones bienId": idDe("bie"),
  "/bienes/observaciones texto": conSuClave,
  "/bienes/observaciones datoDelAnexo.campo": codigo,
  "/bienes/observaciones datoDelAnexo.valor": libre,
  "/bienes/observaciones/:id/fotos fotos.contenido": foto,
  "/bienes/observaciones/:id/fotos fotos.tipo": fotoDeclarada,
  "/bienes/observaciones/:id/fotos fotos.nombre": con(/^DATO DE PRUEBA OBSERVACION-[a-z-]+-\d\.png$/),
  "/bienes/observaciones/:id/fotos fotos.autor": nombre,
  "/bienes/observaciones/:id/fotos fotos.capturadaEn": instante,
  "/bienes/ocupaciones bienId": idDe("bie"),
  "/bienes/ocupaciones zona.tramo.ramal": codigo,
  "/bienes/ocupaciones caracter": codigo,
  "/bienes/ocupaciones detalle": libre,
  "/bienes/ocupaciones desde": fecha,
  "/bienes/ocupaciones liberadaEl": fecha,
  "/bienes/ocupaciones ocupante": nombre,
  "/bienes/reclamos bienId": idDe("bie"),
  "/bienes/reclamos fecha": fecha,
  "/bienes/reclamos referencia": conSuClave,
  "/bienes/reclamos descripcion": conSuClave,
  "/bienes/reclamos estadoConstatado": codigo,
  "/bienes/reclamos/:id/constatacion estadoConstatado": codigo,
  "/bienes/reclamos/:id/constatacion constatadaPor.nombre": nombre,
  "/bienes/reclamos/:id/constatacion constatadaPor.cargo": libre,
  "/bienes/reclamos/:id/constatacion fechaDeConstatacion": fecha,
  "/bienes/reclamos/:id/constatacion archivo.tipo": pdfDeclarado,
  "/bienes/reclamos/:id/constatacion archivo.contenido": pdf,
  "/bienes/reclamos/:id/constatacion/comunicaciones medio": codigo,
  "/bienes/reclamos/:id/constatacion/comunicaciones destinatarios": codigo,
  "/bienes/reclamos/:id/constatacion/comunicaciones fechaDeEnvio": fecha,
  "/bienes/reclamos/:id/constatacion/comunicaciones constanciaDeEnvio.tipo": pdfDeclarado,
  "/bienes/reclamos/:id/constatacion/comunicaciones constanciaDeEnvio.contenido": pdf,
  "/ambiente/linea-de-base/puntos linea": codigo,
  "/ambiente/linea-de-base/puntos ramal": codigo,
  "/ambiente/linea-de-base/puntos descripcion": conSuClave,
  "/ambiente/linea-de-base/puntos relevadoEl": fecha,
  "/ambiente/linea-de-base/puntos fotos.tipo": fotoDeclarada,
  "/ambiente/linea-de-base/puntos fotos.contenido": foto,
  "/ambiente/linea-de-base/puntos fotos.dispositivo.tomadaEn": tomada,
  "/ambiente/linea-de-base/pasivos linea": codigo,
  "/ambiente/linea-de-base/pasivos ramal": codigo,
  "/ambiente/linea-de-base/pasivos descripcion": conSuClave,
  "/ambiente/linea-de-base/pasivos relevadoEl": fecha,
  "/ambiente/linea-de-base/pasivos fotos.tipo": fotoDeclarada,
  "/ambiente/linea-de-base/pasivos fotos.contenido": foto,
  "/ambiente/linea-de-base/pasivos fotos.dispositivo.tomadaEn": tomada,
  "/ambiente/linea-de-base/pasivos tipo": codigo,
  "/ambiente/linea-de-base/versiones linea": codigo,
  "/ambiente/linea-de-base/versiones/:id/presentacion presentadaEn": instante,
  "/ambiente/linea-de-base/versiones/:id/presentacion medio": codigo,
  "/ambiente/linea-de-base/versiones/:id/presentacion referencia": libre,
  "/ambiente/pasivos-detectados linea": codigo,
  "/ambiente/pasivos-detectados ramal": codigo,
  "/ambiente/pasivos-detectados tipo": codigo,
  "/ambiente/pasivos-detectados descripcion": conSuClave,
  "/ambiente/pasivos-detectados detectadoEn": instante,
  "/ambiente/pasivos-detectados/:id/clasificacion clasificacion": codigo,
  "/ambiente/pasivos-detectados/:id/clasificacion fundamento": libre,
  "/ambiente/pasivos-detectados/:id/comunicacion texto": libre,
  "/ambiente/pasivos-detectados/:id/comunicacion enviadaEn": instante,
  "/ambiente/pasivos-detectados/:id/comunicacion medio": codigo,
  "/ambiente/pasivos-detectados/:id/comunicacion referencia": libre,
  "/acceso/operadores operadorEmpresaId": con(/^(operador-ejemplo|concesionaria)$/),
  "/acceso/operadores razonSocial": libre,
  "/acceso/operadores linea": codigo,
  "/acceso/operadores inscripcion.numero": con(/^PRUEBA-RNOF-\d{3}$/),
  "/acceso/operadores inscripcion.inscriptoEl": fecha,
  "/acceso/operadores inscripcion.constancia": libre,
  "/acceso/operadores vinculacion.causa": codigo,
  "/acceso/operadores vinculacion.vigenteDesde": fecha,
  "/acceso/operadores vinculacion.fundamento": libre,
  "/acceso/operadores/:id/vinculacion causa": codigo,
  "/acceso/operadores/:id/vinculacion vigenteDesde": fecha,
  "/acceso/operadores/:id/vinculacion fundamento": libre,
  "/acceso/solicitudes linea": codigo,
  "/acceso/solicitudes descripcion": conSuClave,
  "/acceso/solicitudes/:id/rechazo fundamento": libre,
  "/acceso/convenios solicitudId": idDe("sol"),
  "/acceso/convenios firmadoPorOperadorEl": fecha,
  "/acceso/convenios firmadoPorConcesionarioEl": fecha,
  "/acceso/convenios clausulas.acceso": libre,
  "/acceso/convenios clausulas.seguridadYMantenimiento": libre,
  "/acceso/convenios clausulas.peaje": libre,
  "/acceso/convenios clausulas.resolucionDeConflictos": libre,
  "/acceso/convenios modeloVersionId": idDe("ver"),
  "/peaje/peaje-maximo vigenteHasta": fecha,
  "/peaje/peaje-maximo tramo.ramal": codigo,
  "/bienes/informes-conjuntos linea": codigo,
  "/bienes/informes-conjuntos motivo": libre,
  "/bienes/pedidos-de-congelamiento linea": codigo,
  "/bienes/pedidos-de-congelamiento fechaDelActa": fecha,
  "/bienes/pedidos-de-congelamiento referenciaDelActa": libre,
  "/bienes/inventarios-iniciales/:id/acta archivo.tipo": pdfDeclarado,
  "/bienes/inventarios-iniciales/:id/acta archivo.contenido": pdf,
  "/bienes/inventarios-iniciales/:id/acta constancias.parte": codigo,
  "/bienes/inventarios-iniciales/:id/acta constancias.representante": nombre,
  "/bienes/inventarios-iniciales/:id/acta constancias.cargo": libre,
  "/bienes/inventarios-iniciales/:id/acta constancias.fecha": fecha,
  "/bienes/inventarios-iniciales/:id/comunicaciones medio": codigo,
  "/bienes/inventarios-iniciales/:id/comunicaciones destinatarios": codigo,
  "/bienes/inventarios-iniciales/:id/comunicaciones fechaDeEnvio": fecha,
  "/bienes/inventarios-iniciales/:id/comunicaciones constanciaDeEnvio.tipo": pdfDeclarado,
  "/bienes/inventarios-iniciales/:id/comunicaciones constanciaDeEnvio.contenido": pdf,
};
