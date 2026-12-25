// La red de las tres líneas (T1-380) por las rutas de la carga inicial (T1-379), antes que los sucesos: un suceso guarda
// si pasó dentro de la concesión al registrarse. Las estaciones van antes que el anexo 2, que las busca por nombre.
//
// Antes de cada paso mira qué hay. No hay lectura de una línea sin ramales ni de los límites: esos dos se vuelven a
// pedir si la carga se cortó ahí, y la ruta contesta 409 si ya están. No se registra el Acta de TdP de la red, que cierra
// la carga inicial (contrato 5.4.2): una persona la registra y otra la confirma por la API.
import { type CargaDeModulo, diaDeHace, fechaCivil, LINEAS } from "./contexto.ts";
import { PREFIJO, texto } from "./ficticios.ts";
import {
  type EstacionDePrueba,
  INVENTADA,
  LINEAS_DE_LA_RED,
  OBRAS_DE_LAS_FUENTES,
  PASOS_DE_LAS_FUENTES,
  type RamalDePrueba,
  type TramoDePrueba,
} from "./lugaresDeLaRed.ts";
import { type Cliente, ErrorDeCarga } from "./sucesos.ts";
import type { Linea } from "./ubicaciones.ts";

const CARGA = "/red/carga-inicial";
const QUIEN = "concesionario";
/** Antes del suceso más viejo, que es de hace casi un año. */
const VIGENCIA = 700;

const idDe = ({ codigo }: Pick<RamalDePrueba, "codigo">) => codigo.toLowerCase();
/** En el nombre va al final: en las listas y los filtros se lee primero la línea o el ramal. */
const marcado = (nombre: string, aclaracion = "") => `${nombre} (${PREFIJO}${aclaracion})`;
const esDePrueba = (valor: string) => valor.includes(PREFIJO);
/** `976,203`, como lo imprime el pliego. */
const kmDelPliego = (km: number) => km.toFixed(3).replace(".", ",");
const alMetro = (km: number) => Math.round(km * 1000) / 1000;

/** Grados, minutos y segundos, como el anexo 2. */
function enGrados(decimal: number, hemisferio: "S" | "O"): string {
  const segundos = Math.round(Math.abs(decimal) * 3600);
  const dos = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(segundos / 3600)}°${dos(Math.floor(segundos / 60) % 60)}'${dos(segundos % 60)}" ${hemisferio}`;
}

type Listado = "ramales" | "anexo-2" | "pasos-a-nivel" | "obras-de-arte";
const archivoDe = (linea: Linea, listado: Listado) => `${PREFIJO}: ${linea}, ${listado}`;

/** La planilla que piden las rutas de importación, con la página y la fila del listado del que saldría. */
function planilla(columnas: string, filas: readonly (readonly string[])[]): string {
  const numeradas = filas.map((celdas, i) => ["1", String(i + 1), ...celdas].join(";"));
  return [`# ${texto("no es un listado del pliego")}`, `pagina;fila;${columnas}`, ...numeradas, ""].join("\n");
}

const conTramos = (linea: Linea) =>
  LINEAS_DE_LA_RED[linea].ramales.flatMap((ramal) => ramal.tramos.map((tramo) => ({ ramal, tramo })));

const enElTramo = ({ desde, hasta }: TramoDePrueba, parte: number) =>
  kmDelPliego(alMetro(desde + (hasta - desde) * parte));

const PROTECCIONES = ["Señalización pasiva", "Barrera manual", "Barrera automática", "Fonoluminosa"];
const OBRAS = [
  { tipo: "Puente metálico", tablero: "Abierto", material: "Acero", estados: ["B", "R", "B", "R"] },
  { tipo: "Alcantarilla", tablero: "", material: "Hormigón", estados: ["B", "B", "B", "B"] },
  { tipo: "Puente de hormigón", tablero: "Cerrado", material: "Hormigón", estados: ["M", "M", "R", "M"] },
];

const LISTADOS: Record<Listado, { ruta: string; contenido(linea: Linea): string }> = {
  ramales: {
    ruta: "listados-de-ramales",
    contenido: (linea) =>
      planilla(
        "ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion",
        conTramos(linea).map(({ ramal, tramo: { desde, hasta, entre, longitud, fuentes } }) => [
          ramal.codigo,
          marcado(entre, fuentes.includes(INVENTADA) ? ", progresivas inventadas" : ""),
          kmDelPliego(desde),
          kmDelPliego(hasta),
          longitud ?? kmDelPliego(Math.abs(hasta - desde)),
          "",
          "",
          "en operación",
        ]),
      ),
  },
  "anexo-2": {
    ruta: "coordenadas-de-estaciones",
    contenido: (linea) =>
      planilla(
        "nombre;ramal;latitud;longitud",
        LINEAS_DE_LA_RED[linea].ramales.flatMap(({ codigo, estaciones }) =>
          estaciones.map(({ nombre, posicion: [lon, lat] }) => [
            nombre,
            codigo,
            enGrados(lat, "S"),
            enGrados(lon, "O"),
          ]),
        ),
      ),
  },
  "pasos-a-nivel": {
    ruta: "pasos-a-nivel",
    contenido: (linea) =>
      planilla("ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3", [
        ...PASOS_DE_LAS_FUENTES[linea].map(([ramal, km, nombre, provincia, proteccion]) => [
          ...[ramal, kmDelPliego(km), marcado(nombre), provincia, "Vehicular", "Público"],
          ...[proteccion, "Sí", "Sí", "Sí"],
        ]),
        ...conTramos(linea).flatMap(({ ramal, tramo }, i) =>
          [0.25, 0.7].map((parte, j) => {
            const n = i * 2 + j;
            return [
              ...[ramal.codigo, enElTramo(tramo, parte), texto(`camino inventado ${n + 1}`), tramo.provincia],
              ...[n % 5 === 4 ? "Peatonal" : "Vehicular", n % 4 === 3 ? "Particular" : "Público"],
              ...[
                PROTECCIONES[n % PROTECCIONES.length] as string,
                n % 3 ? "No" : "Sí",
                "Sí",
                n % 6 === 5 ? "No" : "Sí",
              ],
            ];
          }),
        ),
      ]),
  },
  "obras-de-arte": {
    ruta: "obras-de-arte",
    contenido: (linea) =>
      planilla(
        "ramal;km;tipo;tablero;longitud;luz;material;provincia;estado_tramo;estado_pilares;estado_alas;estado_general;observaciones",
        [
          ...OBRAS_DE_LAS_FUENTES[linea].map(([ramal, km, tipo, provincia, detalle]) => [
            ...[ramal, kmDelPliego(km), tipo, "", "", "", "", provincia, "", "", "", "", texto(detalle)],
          ]),
          ...conTramos(linea).map(({ ramal, tramo }, i) => {
            const { tipo, tablero, material, estados } = OBRAS[i % OBRAS.length] as (typeof OBRAS)[number];
            const luz = `${8 + i * 3},00`;
            return [
              ...[ramal.codigo, enElTramo(tramo, 0.45), tipo, tablero, luz, luz, material, tramo.provincia],
              ...[...estados, texto("obra inventada")],
            ];
          }),
        ],
      ),
  },
};

type Importacion = { linea: string; archivo: string; listado: Listado; filas: Record<string, number> };

async function importaciones(cliente: Cliente): Promise<Importacion[]> {
  const todas: Importacion[] = [];
  let cursor: string | null = null;
  do {
    const pagina: { importaciones: Importacion[]; siguiente: string | null } = await cliente.leer(
      QUIEN,
      `/red/importaciones?limite=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    todas.push(...pagina.importaciones);
    cursor = pagina.siguiente;
  } while (cursor);
  return todas;
}

/** Lo que no se puede leer antes de cargarlo: si la carga se cortó ahí, ya está y la ruta contesta 409. */
async function hacerUnaVez(cliente: Cliente, ruta: string, cuerpo: object): Promise<void> {
  await cliente.hacer(QUIEN, `${CARGA}/${ruta}`, cuerpo).catch((error: unknown) => {
    if (!(error instanceof ErrorDeCarga && error.estado === 409)) throw error;
  });
}

type LineaDeLaRed = { codigo: string; nombre: string; ramales: { id: string; nombre: string }[] };
const lineasDeLaRed = async (cliente: Cliente) =>
  (await cliente.leer<{ lineas: LineaDeLaRed[] }>(QUIEN, "/red/ramales")).lineas;

async function cargarLinea(
  cliente: Cliente,
  linea: Linea,
  existente: LineaDeLaRed | undefined,
  hechas: readonly Importacion[],
  vigenteDesde: string,
): Promise<void> {
  const { nombre, ramales } = LINEAS_DE_LA_RED[linea];
  const importado = (listado: Listado) =>
    hechas.some((i) => i.linea === linea && i.archivo === archivoDe(linea, listado));
  const importar = async (listado: Listado) => {
    if (importado(listado)) return;
    const { ruta, contenido } = LISTADOS[listado];
    const archivo = archivoDe(linea, listado);
    await cliente.hacer(QUIEN, `${CARGA}/${ruta}`, { linea, archivo, contenido: contenido(linea), vigenteDesde });
  };

  if (!existente) await hacerUnaVez(cliente, "lineas", { codigo: linea, nombre: marcado(nombre) });
  for (const ramal of ramales) {
    if (existente?.ramales.some((r) => r.id === idDe(ramal))) continue;
    await cliente.hacer(QUIEN, `${CARGA}/ramales`, {
      id: idDe(ramal),
      linea,
      nombre: marcado(`Ramal ${ramal.codigo}`, ramal.codigoInventado ? ", código inventado" : ""),
    });
  }
  // REQ-RED-007: el límite va antes que el listado, que marca lo que lo pasa como fuera de la concesión.
  if (!importado("ramales")) {
    for (const ramal of ramales) {
      if (!ramal.limite) continue;
      const { km, fuente, descripcion } = ramal.limite;
      await hacerUnaVez(cliente, "limites", {
        ramal: idDe(ramal),
        km,
        tipo: "fin-de-concesion",
        fuente: texto(fuente),
        descripcion: texto(descripcion),
        vigenteDesde,
      });
    }
  }
  await importar("ramales");
  if (!importado("anexo-2")) await cargarEstaciones(cliente, linea, vigenteDesde);
  for (const listado of ["anexo-2", "pasos-a-nivel", "obras-de-arte"] as const) await importar(listado);

  // El eje da la posición de cada km: sin él no hay mapa ni bien ni pasivo que se ubique.
  const { features } = await cliente.leer<{ features: { properties: { ramal: string } }[] }>(
    QUIEN,
    `/red/capa?fecha=${vigenteDesde}&linea=${linea}`,
  );
  for (const ramal of ramales) {
    if (features.some((f) => f.properties.ramal === idDe(ramal))) continue;
    await cliente.hacer(QUIEN, `${CARGA}/ejes`, {
      ramal: idDe(ramal),
      ...ramal.eje,
      vigenteDesde,
      fundamento: texto("trazado aproximado, en línea recta entre localidades"),
    });
  }
}

/** Las de la línea van en un solo pedido, que entra entero o no entra: alcanza con buscar la primera. */
async function cargarEstaciones(cliente: Cliente, linea: Linea, vigenteDesde: string): Promise<void> {
  const deRamal = LINEAS_DE_LA_RED[linea].ramales.flatMap((ramal) =>
    ramal.estaciones.map((estacion: EstacionDePrueba) => ({ ramal: idDe(ramal), ...estacion })),
  );
  const [primera] = deRamal;
  if (!primera) return;
  const { estaciones } = await cliente.leer<{ estaciones: { nombre: string }[] }>(
    QUIEN,
    `/red/ficha?fecha=${vigenteDesde}&ramal=${primera.ramal}&km=${primera.km}`,
  );
  if (estaciones.some((e) => e.nombre === primera.nombre)) return;
  await cliente.hacer(QUIEN, `${CARGA}/estaciones`, {
    linea,
    estaciones: deRamal.map(({ nombre, ramal, km, fuente, tipo }) => ({
      tipo: tipo ?? "estacion",
      nombre,
      ramal,
      km,
      fuente: texto(fuente),
      vigenteDesde,
      ...(tipo === "patio" ? { limitesDePatio: { kmInicio: km - 1, kmFin: km + 1 } } : {}),
    })),
  });
}

/** REQ-RED-005: la situación de un tramo que no es la del listado, inventada. */
async function cargarSituacion(cliente: Cliente, referencia: Date): Promise<void> {
  const ramal = "c14";
  const desde = diaDeHace(referencia, VIGENCIA - 10);
  const { situaciones } = await cliente.leer<{ situaciones: { tramoId: string; vigenteDesde: string }[] }>(
    QUIEN,
    `/red/situaciones?fecha=${desde}&ramal=${ramal}`,
  );
  if (situaciones.some((s) => s.vigenteDesde === desde)) return;
  const { tramos } = await cliente.leer<{ tramos: { tramoId: string }[] }>(
    QUIEN,
    `/red/tramos?fecha=${desde}&ramal=${ramal}`,
  );
  await cliente.hacer(QUIEN, `${CARGA}/situaciones`, {
    tramoId: tramos[0]?.tramoId,
    situacion: "a-la-demanda",
    causa: texto("sin tráfico regular"),
    acto: texto("acto inventado"),
    actoFecha: desde,
    fundamento: texto("lo que rige al cargar la red"),
  });
}

/** El tramo del ramal C3 que mantiene el subcontratista del realm. Fuera de ahí, ese usuario no ve nada (REQ-RED-006). */
export const TRAMO_DEL_SUBCONTRATISTA = { ramal: "c3", kmDesde: 964, kmHasta: 986.4, empresa: "via-norte" };

/** Contrato 21.1.1: con la autorización del Concedente, que es de antes. */
async function cargarResponsable(cliente: Cliente, referencia: Date): Promise<void> {
  const vigenteDesde = diaDeHace(referencia, VIGENCIA);
  const { ramal, kmDesde, empresa } = TRAMO_DEL_SUBCONTRATISTA;
  // A la fecha en que empieza: si después una persona le dio otro responsable, vale lo de ella.
  const { responsables } = await cliente.leer<{ responsables: Record<string, { empresa: string }> | null }>(
    QUIEN,
    `/red/ficha?fecha=${vigenteDesde}&ramal=${ramal}&km=${kmDesde + 1}`,
  );
  if (responsables?.mantenimiento?.empresa === empresa) return;
  await cliente.hacer(QUIEN, `${CARGA}/responsables`, {
    ...TRAMO_DEL_SUBCONTRATISTA,
    funcion: "mantenimiento",
    tipo: "subcontratista",
    acto: texto("subcontrato inventado"),
    actoFecha: vigenteDesde,
    vigenteDesde,
    fundamento: texto("lo que rige al cargar la red"),
    autorizacion: { acto: texto("autorización inventada del Concedente"), fecha: diaDeHace(referencia, VIGENCIA + 10) },
  });
}

export async function cargarRed(cliente: Cliente, referencia: Date): Promise<CargaDeModulo> {
  const pendientes: string[] = [];
  const vigenteDesde = diaDeHace(referencia, VIGENCIA);
  const existentes = await lineasDeLaRed(cliente);
  const hechas = await importaciones(cliente);
  for (const linea of LINEAS) {
    const existente = existentes.find((l) => l.codigo === linea);
    // La red de una persona no se mezcla con esta: los tramos se pisarían.
    const suya = existente && !esDePrueba(existente.nombre);
    if (suya && !hechas.some((i) => i.linea === linea && esDePrueba(i.archivo))) {
      pendientes.push(`Red de ${linea}: la línea ya la cargó una persona`);
      continue;
    }
    await cargarLinea(cliente, linea, existente, hechas, vigenteDesde);
    if (linea !== "belgrano") continue;
    await cargarSituacion(cliente, referencia);
    await cargarResponsable(cliente, referencia);
  }
  return { cuenta: await contarRed(cliente), pendientes };
}

async function contarRed(cliente: Cliente): Promise<Record<string, number>> {
  const lineas = await lineasDeLaRed(cliente);
  const cargadas = await importaciones(cliente);
  const filas = (listado: Listado) =>
    cargadas.reduce((total, i) => total + (i.listado === listado ? (i.filas.cargadas ?? 0) : 0), 0);
  const { tramos } = await cliente.leer<{ tramos: unknown[] }>(
    QUIEN,
    `/red/tramos?fecha=${fechaCivil(new Date())}&limite=500`,
  );
  return {
    líneas: lineas.length,
    ramales: lineas.reduce((total, l) => total + l.ramales.length, 0),
    tramos: tramos.length,
    "estaciones con posición": filas("anexo-2"),
    "pasos a nivel": filas("pasos-a-nivel"),
    "obras de arte": filas("obras-de-arte"),
  };
}
