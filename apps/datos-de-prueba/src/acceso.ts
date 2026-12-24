// El acceso abierto (contrato 7.2): las versiones del procedimiento y del convenio modelo, una en cada estado, y los
// operadores con sus solicitudes y sus convenios. Resuelve siempre otra persona: la solicitud es del operador y la
// aprueba el concesionario; el alta de la concesionaria como operador la confirma un segundo usuario.
import {
  type CargaDeModulo,
  type Contexto,
  conLaClave,
  contar,
  diaDeHace,
  fechaCivil,
  LINEAS,
  listar,
} from "./contexto.ts";
import { claveDelTexto, PREFIJO, texto, textoConClave } from "./ficticios.ts";
import { USUARIOS } from "./montaje.ts";
import type { Cliente } from "./sucesos.ts";
import type { Linea } from "./ubicaciones.ts";

const OPERADOR = USUARIOS.operador.empresa;
const CONCESIONARIA = USUARIOS.concesionario.empresa;

type Version = {
  id: string;
  titulo: string;
  estado: string;
  presentacion: object | null;
  aprobacion: object | null;
  respuesta: object | null;
};
type CasoDeVersion = {
  clave: string;
  /** Hace cuántos días se presentó ante la AR; sin esto queda en borrador. */
  presentada?: number;
  aprobada?: number;
  respuesta?: { resultado: "observada" | "rechazada"; hace: number };
};
type Documento = "procedimiento" | "convenio-modelo";

const VERSIONES: Record<Documento, readonly CasoDeVersion[]> = {
  procedimiento: [
    { clave: "PROCEDIMIENTO-APROBADO", presentada: 200, aprobada: 180 },
    { clave: "PROCEDIMIENTO-RECHAZADO", presentada: 120, respuesta: { resultado: "rechazada", hace: 100 } },
    { clave: "PROCEDIMIENTO-BORRADOR" },
  ],
  "convenio-modelo": [
    { clave: "MODELO-APROBADO", presentada: 200, aprobada: 190 },
    { clave: "MODELO-REEMPLAZADO", presentada: 80 },
    { clave: "MODELO-OBSERVADO", presentada: 75, respuesta: { resultado: "observada", hace: 65 } },
    { clave: "MODELO-PRESENTADO", presentada: 2 },
  ],
};

async function cargarVersiones(cliente: Cliente, { referencia }: Contexto, documento: Documento, pendientes: string[]) {
  const ruta = `/acceso/${documento}/versiones`;
  const existentes = await listar<Version>(cliente, ruta, "versiones");
  // Las fechas de una versión dependen de las anteriores: donde ya hay de una persona, estas no entran.
  if (existentes.some((v) => claveDelTexto(v.titulo) === null)) {
    pendientes.push(`Acceso, ${documento}: ya tiene versiones que cargó una persona`);
    return;
  }
  for (const { clave, presentada, aprobada, respuesta } of VERSIONES[documento]) {
    const version =
      conLaClave(existentes, clave, (v) => [v.titulo]) ??
      (await cliente.hacer<Version>("concesionario", ruta, {
        titulo: textoConClave(clave, `${documento} inventado`),
        referencia: texto("expediente inventado"),
        cambios: texto("cambios inventados respecto de la versión anterior"),
      }));
    const url = `${ruta}/${version.id}`;
    if (presentada !== undefined && !version.presentacion) {
      await cliente.hacer("concesionario", `${url}/presentacion`, {
        presentadaEl: diaDeHace(referencia, presentada),
        constancia: texto("cargo inventado de la presentación ante la AR"),
      });
    }
    if (aprobada !== undefined && !version.aprobacion) {
      await cliente.hacer("concesionario", `${url}/aprobacion`, {
        aprobadaEl: diaDeHace(referencia, aprobada),
        acto: texto("resolución inventada de la AR"),
      });
    }
    if (respuesta && !version.respuesta) {
      await cliente.hacer("concesionario", `${url}/respuesta`, {
        resultado: respuesta.resultado,
        respondidaEl: diaDeHace(referencia, respuesta.hace),
        constancia: texto("nota inventada de la AR"),
      });
    }
  }
}

type Operador = {
  id: string;
  linea: string;
  operadorEmpresaId: string;
  razonSocial: string;
  altaConfirmada: boolean;
};
type CasoDeOperador = { linea: Linea; empresa: string; causa: string | null; confirmar?: true; cambiaA?: string };

const OPERADORES: readonly CasoDeOperador[] = [
  { linea: "belgrano", empresa: OPERADOR, causa: null },
  // Empieza sin vinculación y después pasa a tenerla (contrato 7.2.3.4).
  { linea: "urquiza", empresa: OPERADOR, causa: null, cambiaA: "mismo_grupo" },
  { linea: "belgrano", empresa: CONCESIONARIA, causa: "concesionario", confirmar: true },
  // Solo Belgrano tiene un segundo usuario del concesionario: esta alta queda sin confirmar.
  { linea: "san-martin", empresa: CONCESIONARIA, causa: "concesionario" },
];

async function cargarOperadores(cliente: Cliente, { referencia }: Contexto, lineas: readonly Linea[]) {
  const existentes = await listar<Operador>(cliente, "/acceso/operadores", "operadores");
  const vinculacion = (causa: string | null, hace: number) => ({
    vinculado: causa !== null,
    causa,
    vigenteDesde: diaDeHace(referencia, hace),
    fundamento: texto("declaración inventada del operador"),
  });
  for (const { linea, empresa, causa, confirmar, cambiaA } of OPERADORES) {
    if (!lineas.includes(linea)) continue;
    const operador =
      existentes.find((o) => o.linea === linea && o.operadorEmpresaId === empresa) ??
      (await cliente.hacer<Operador>("concesionario", "/acceso/operadores", {
        operadorEmpresaId: empresa,
        razonSocial: texto(empresa === OPERADOR ? "operador de cargas inventado" : "concesionaria inventada"),
        linea,
        inscripcion: {
          numero: "PRUEBA-RNOF-001",
          inscriptoEl: diaDeHace(referencia, 400),
          constancia: texto("constancia inventada del RNOF"),
          venceEl: null,
        },
        vinculacion: vinculacion(causa, 400),
      }));
    // Lo que dio de alta una persona no se confirma ni se cambia por ella.
    if (!operador.razonSocial.startsWith(PREFIJO)) continue;
    const url = `/acceso/operadores/${operador.id}`;
    if (confirmar && !operador.altaConfirmada) await cliente.hacer("jefe-via-belgrano", `${url}/confirmacion`, {});
    if (!cambiaA) continue;
    // El cambio se hace una sola vez: si después una persona lo revirtió, vale lo de ella.
    const { historialDeVinculacion } = await cliente.leer<{ historialDeVinculacion: unknown[] }>("concesionario", url);
    if (historialDeVinculacion.length === 1) {
      await cliente.hacer("concesionario", `${url}/vinculacion`, vinculacion(cambiaA, 20));
    }
  }
}

type Solicitud = {
  id: string;
  descripcion: string;
  estado: string;
  resueltaEn: string | null;
  convenioId: string | null;
};
type CasoDeSolicitud = { clave: string; linea: Linea; resolver?: "aprobacion" | "rechazo"; convenio?: true };

const SOLICITUDES: readonly CasoDeSolicitud[] = [
  { clave: "SOLICITUD-RECIBIDA", linea: "urquiza" },
  { clave: "SOLICITUD-RECHAZADA", linea: "urquiza", resolver: "rechazo" },
  { clave: "SOLICITUD-APROBADA", linea: "belgrano", resolver: "aprobacion" },
  { clave: "SOLICITUD-CON-CONVENIO", linea: "belgrano", resolver: "aprobacion", convenio: true },
];

async function cargarSolicitudes(cliente: Cliente, lineas: readonly Linea[], pendientes: string[]) {
  const existentes = await listar<Solicitud>(cliente, "/acceso/solicitudes", "solicitudes");
  const modelos = await listar<Version>(cliente, "/acceso/convenio-modelo/versiones?estado=aprobada", "versiones");
  for (const { clave, linea, resolver, convenio } of SOLICITUDES) {
    if (!lineas.includes(linea)) continue;
    let solicitud =
      conLaClave(existentes, clave, (s) => [s.descripcion]) ??
      (await cliente.hacer<Solicitud>("operador", "/acceso/solicitudes", {
        linea,
        descripcion: textoConClave(clave, "servicio de cargas inventado"),
      }));
    if (resolver && solicitud.estado === "recibida") {
      const fundamento = resolver === "rechazo" ? { fundamento: texto("fundamento inventado del rechazo") } : {};
      const url = `/acceso/solicitudes/${solicitud.id}/${resolver}`;
      solicitud = await cliente.hacer<Solicitud>("concesionario", url, fundamento);
    }
    const { estado, resueltaEn, convenioId } = solicitud;
    if (!convenio || convenioId || estado !== "aprobada" || !resueltaEn) continue;
    const [modelo] = modelos;
    if (!modelo) {
      pendientes.push("Acceso, convenio: no hay un convenio modelo aprobado");
      continue;
    }
    // Lo firman las dos partes el día en que se aprobó: antes no se puede (técnico 5.4.2.1).
    const firma = fechaCivil(new Date(resueltaEn));
    await cliente.hacer("concesionario", "/acceso/convenios", {
      solicitudId: solicitud.id,
      firmadoPorOperadorEl: firma,
      firmadoPorConcesionarioEl: firma,
      clausulas: {
        acceso: texto("cláusula inventada de acceso"),
        seguridadYMantenimiento: texto("cláusula inventada de seguridad y mantenimiento"),
        peaje: texto("cláusula inventada de peaje"),
        resolucionDeConflictos: texto("cláusula inventada de resolución de conflictos"),
      },
      modeloVersionId: modelo.id,
    });
  }
}

export async function cargarAcceso(cliente: Cliente, contexto: Contexto): Promise<CargaDeModulo> {
  const pendientes: string[] = [];
  const documentos = Object.keys(VERSIONES) as Documento[];
  for (const documento of documentos) await cargarVersiones(cliente, contexto, documento, pendientes);
  const lineas = LINEAS.filter((l) => contexto.tramos[l].length > 0);
  for (const linea of LINEAS) {
    if (!lineas.includes(linea)) {
      pendientes.push(`Acceso, operadores, solicitudes y convenios de ${linea}: la línea no está en la red`);
    }
  }
  await cargarOperadores(cliente, contexto, lineas);
  await cargarSolicitudes(cliente, lineas, pendientes);
  pendientes.push(
    "Acceso, adenda de un convenio: hace falta un modelo aprobado después de la firma, que es la del día de la carga",
  );

  const versiones = await Promise.all(
    documentos.map((d) => listar<Version>(cliente, `/acceso/${d}/versiones`, "versiones")),
  );
  const solicitudes = await listar<Solicitud>(cliente, "/acceso/solicitudes", "solicitudes");
  const operadores = await listar<Operador>(cliente, "/acceso/operadores", "operadores");
  return {
    cuenta: {
      ...contar(versiones.flat(), (v) => `versión ${v.estado}`),
      ...contar(solicitudes, (s) => `solicitud ${s.estado}`),
      ...contar(solicitudes, (s) => (s.convenioId ? "convenio firmado" : null)),
      ...contar(operadores, (o) => `operador ${o.altaConfirmada ? "confirmado" : "sin confirmar"}`),
    },
    pendientes,
  };
}
