// Las rutas de los módulos montadas en el propio paquete (T1-375), como las arma `apps/api` (que nadie puede importar):
// identidad, permisos, alcance, casos de uso y la auditoría que escriben son los reales, y la base entra como crm_app.
// Difiere el registro del uso de una ruta reservada: acá siempre es una consulta, y `apps/api` distingue la escritura.
//
// La identidad sale del emisor de prueba de `@crm/identidad/pruebas`: firma en memoria tokens de los mismos usuarios
// del realm de desarrollo y pasan por el verificador real. No es otro modo de autenticación: ninguna API en marcha
// acepta esos tokens. Por eso este paquete es solo para una base de pruebas (entorno.ts y base.ts).
import { crearPluginDeAcceso } from "@crm/acceso/http";
import { crearPluginDeAmbiente } from "@crm/ambiente/http";
import type { Almacen } from "@crm/archivos";
import { auditarConsulta } from "@crm/auditoria";
import { crearPluginDeBienes } from "@crm/bienes/http";
import { crearDb, type crearPool } from "@crm/db";
import { crearVerificador, identidad, type Usuario } from "@crm/identidad";
import {
  crearEmisorDePrueba,
  USUARIOS_CON_CARGO,
  USUARIOS_CON_DATOS_RESERVADOS,
  USUARIOS_DE_EJEMPLO,
} from "@crm/identidad/pruebas";
import { aProblema, ErrorDeDominio, type Reloj, relojDelSistema } from "@crm/nucleo";
import { crearPluginDePeaje } from "@crm/peaje/http";
import { crearAsignacionesDeRed, crearConsultasDeRed, leerActaConfirmada } from "@crm/red-ferroviaria/consultas";
import { crearPluginDeRedFerroviaria } from "@crm/red-ferroviaria/http";
import { crearPluginDeStc } from "@crm/stc/http";
import { crearPluginDeSucesos } from "@crm/sucesos/http";
import { crearPluginDeTrafico } from "@crm/trafico/http";
import Fastify, { type FastifyError } from "fastify";
import type { NombreDeUsuario } from "./casos.ts";
import type { EntornoDeCarga } from "./entorno.ts";

export const USUARIOS = { ...USUARIOS_DE_EJEMPLO, ...USUARIOS_CON_CARGO, ...USUARIOS_CON_DATOS_RESERVADOS };

export type Pedido = { usuario: NombreDeUsuario; metodo: "GET" | "POST" | "PATCH"; url: string; cuerpo?: object };
export type Respuesta = { estado: number; cuerpo: unknown };
export type Pedir = (pedido: Pedido) => Promise<Respuesta>;

export type Aplicacion = { pedir: Pedir; cerrar(): Promise<void> };

const FECHA_CIVIL = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });

/** Un 4xx de Fastify (validación de entrada) con su detalle, para que el error de carga diga qué campo falló. */
function normalizar(error: unknown): unknown {
  const e = error as Partial<FastifyError>;
  if (error instanceof ErrorDeDominio || !e.validation) return error;
  return new ErrorDeDominio({
    codigo: "validacion",
    titulo: "Solicitud rechazada",
    estado: 400,
    errores: e.validation.map((v) => ({ campo: v.instancePath, mensaje: v.message ?? "valor inválido" })),
  });
}

export async function montarAplicacion(opciones: {
  /** El pool de crm_app. */
  pool: ReturnType<typeof crearPool>;
  almacen: Almacen;
  tamanoMaximoDeArchivo: number;
  concesion: EntornoDeCarga["concesion"];
  /** Otro perfil para un usuario del realm (los tests). */
  usuarios?: Partial<Record<NombreDeUsuario, Usuario>>;
  /** La hora de los módulos (los tests). Por omisión, la real. La que pone la base y la de los tokens son siempre reales. */
  reloj?: Reloj;
}): Promise<Aplicacion> {
  const { pool, almacen, tamanoMaximoDeArchivo, concesion, reloj = relojDelSistema } = opciones;
  const usuarios: Record<NombreDeUsuario, Usuario> = { ...USUARIOS, ...opciones.usuarios };
  const deLaRed = {
    tomaDePosesion: FECHA_CIVIL.format(concesion.tomaDePosesion),
    empresaConcesionaria: concesion.empresa,
  };
  const consultasDeRed = crearConsultasDeRed(deLaRed);
  const asignaciones = crearAsignacionesDeRed({ empresaConcesionaria: concesion.empresa });
  const conexionDeLaRed = crearDb<object>(pool);
  const emisor = await crearEmisorDePrueba();
  const app = Fastify();
  app.setErrorHandler((error, request, reply) => {
    const problema = aProblema(normalizar(error), { instance: request.url.split("?")[0] ?? request.url });
    // Un 500 es un error del código: que se vea la causa.
    if (problema.status >= 500) console.error(error);
    reply.status(problema.status).type("application/problem+json").send(problema);
  });
  await app.register(identidad, {
    verificar: crearVerificador({
      emisor: emisor.emisor,
      audiencia: emisor.audiencia,
      claves: emisor.claves,
      empresaConcesionaria: concesion.empresa,
    }),
    // REQ-RED-006: de los ramales de su token, un subcontratista ve los que la red le asigna ese día.
    asignacionesDeRed: {
      asignaciones: {
        ramalesAsignados: (_conexion, { empresa, fecha }) =>
          asignaciones.ramalesAsignados(conexionDeLaRed, { empresa, fecha: FECHA_CIVIL.format(fecha) }),
      },
      conexion: conexionDeLaRed,
      reloj,
    },
    auditarConsulta: async ({ usuario, metodo, ruta, url, recurso, motivo }) => {
      await auditarConsulta(crearDb(pool), {
        actor: `${usuario.roles.includes("cnrt") ? "cnrt" : "usuario"}:${usuario.id}`,
        recurso,
        parametros: { metodo, ruta, url, motivo },
      });
    },
  });
  await app.register(crearPluginDeRedFerroviaria({ db: crearDb(pool), almacen, reloj, ...deLaRed }));
  await app.register(
    crearPluginDeSucesos({
      db: crearDb(pool),
      almacen,
      tamanoMaximoDeArchivo,
      concesion,
      consultasDeRed,
      reloj,
    }),
  );
  await app.register(
    crearPluginDeBienes({
      db: crearDb(pool),
      almacen,
      tamanoMaximoDeArchivo,
      consultasDeRed,
      // Contrato 5.4.2: si la red de la línea ya confirmó su acta, el inventario inicial se congela solo con esa.
      actaDeLaRed: leerActaConfirmada,
      reloj,
    }),
  );
  await app.register(crearPluginDeAmbiente({ db: crearDb(pool), almacen, concesion, reloj }));
  await app.register(crearPluginDePeaje({ db: crearDb(pool) }));
  await app.register(crearPluginDeAcceso({ db: crearDb(pool), concesion, reloj }));
  await app.register(crearPluginDeStc({ db: crearDb(pool), concesion, reloj }));
  await app.register(crearPluginDeTrafico({ db: crearDb(pool), almacen, reloj }));
  await app.ready();
  return {
    async pedir({ usuario, metodo, url, cuerpo }) {
      const respuesta = await app.inject({
        method: metodo,
        url,
        headers: { authorization: `Bearer ${await emisor.tokenDe(usuarios[usuario])}` },
        ...(cuerpo ? { payload: cuerpo } : {}),
      });
      return { estado: respuesta.statusCode, cuerpo: respuesta.body ? respuesta.json() : null };
    },
    cerrar: () => app.close(),
  };
}
