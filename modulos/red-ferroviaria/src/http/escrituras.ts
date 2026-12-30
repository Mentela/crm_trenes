// Rutas que escriben en la red (T1-379): la carga inicial, la corrección de atributos y lo que
// cambia durante la concesión (T1-422). Ninguna borra: no hay `DELETE`, y
// la base también lo rechaza (contrato 24.3.3). El permiso de la ruta solo mira el rol; que sea el concesionario, su
// alcance, el Acta de TdP y el motivo los controla `../aplicacion/`.

import type { Usuario } from "@crm/identidad";
import { usuarioDe } from "@crm/identidad";
import type {} from "@fastify/swagger";
import type { FastifyInstance } from "fastify";
import {
  darDeBajaEstacion,
  darDeBajaObraDeArte,
  darDeBajaPasoMalCargado,
  darDeBajaSegmentoDeCapa,
} from "../aplicacion/bajaDeElementos.ts";
import { darDeBajaLimite } from "../aplicacion/bajaDeLimite.ts";
import {
  anularResponsableMalCargado,
  asignarResponsableDelRamal,
  cambiarSituacionDelTramo,
  darDeBajaResponsableDelRamal,
  registrarAccionLegalDelPaso,
  registrarEjeDelRamal,
} from "../aplicacion/cambiosDeLaRed.ts";
import {
  cargarClaseRecibida,
  cargarSegmentoDeCapa,
  corregirInicioDeImportacion,
  corregirSegmentoDeCapa,
  partirSegmentoDeClase,
} from "../aplicacion/capasDelInventario.ts";
import {
  cargarActivosLineales,
  cargarAnexoIII,
  cargarCoordenadasDeEstaciones,
  cargarEje,
  cargarEstaciones,
  cargarLimite,
  cargarLinea,
  cargarListadoDeRamales,
  cargarObrasDeArte,
  cargarPasosANivel,
  cargarRamal,
  cargarResponsable,
  cargarSituacion,
} from "../aplicacion/cargaInicial.ts";
import {
  completarDatosDePaso,
  corregirAtributosDePaso,
  corregirKmDeEstacion,
  corregirNombreDeLaRed,
  corregirProgresivas,
} from "../aplicacion/correcciones.ts";
import { corregirDatosDeEstacion } from "../aplicacion/correccionesDeEstacion.ts";
import { corregirDatosDeObraDeArte } from "../aplicacion/correccionesDeObra.ts";
import { corregirCondicionLegalDePaso, corregirDatosDePaso } from "../aplicacion/correccionesDePaso.ts";
import type { DependenciasDeEscritura } from "../aplicacion/escrituraDelUsuario.ts";
import { corregirKmMalCargadoDeEstacion } from "../aplicacion/kmMalCargadoDeEstacion.ts";
import { corregirFilaDelListado, darDeBajaTramo, incorporarFila } from "../aplicacion/tramosMalCargados.ts";
import { tramo } from "./esquemas.ts";
import * as esquemas from "./esquemasDeEscritura.ts";

const CORTE =
  "Solo el concesionario, y hasta que la línea tiene su Acta de Toma de Posesión (contrato 5.4.2): después responde " +
  "409, porque lo que se agrega es un cambio de extensión.";
/** El corte de lo que después del acta se registra por otra ruta (T1-420). */
const corteCon = (despues: string) =>
  "Solo el concesionario, y hasta que la línea tiene su Acta de Toma de Posesión (contrato 5.4.2): después responde " +
  `409 y va en \`${despues}\`.`;
const ACTA_PENDIENTE = "Con un acta registrada y sin confirmar también: 409 `acta-de-tdp-pendiente`.";
const CORTE_CON_ACTA_PENDIENTE = `${CORTE} ${ACTA_PENDIENTE}`;
const ENCIMA =
  "Si algo de lo que tiene encima quedaría sin tramo algún día en que regía (un responsable, una estación, un paso a " +
  "nivel, una obra de arte o una capa de la vía) responde 409 `tramo-con-elementos-encima` con la lista, y no guarda nada.";
const CORRECCION =
  "Solo el concesionario, con motivo obligatorio (422 si falta). No cambia la extensión de la concesión ni lo ya " +
  "congelado en el inventario inicial.";
const numeracion = (fecha: string) =>
  `Con km, lleva la \`numeracion\` con que se leyeron si alguna vez se corrió un tramo del ramal, leídos ${fecha}. Si falta, ` +
  "si se leyeron a una fecha con otras progresivas o si después se corrió un tramo del ramal, responde 409 " +
  "`numeracion-concurrente` sin guardar nada y dice a qué fecha leer (técnico 24.1.3).";
const LEIDOS_DESDE = numeracion("a la fecha de `vigenteDesde`");
const LEIDOS_DESDE_EL_ACTO = numeracion("a la fecha desde la que vale: `vigenteDesde` o, si falta, la del acto");
/** Los dos casos de una corrección (`diaDeLosKm`). */
const LEIDOS_SEGUN_EL_CASO = numeracion(
  "a la fecha de `vigenteDesde` con `cambio`, y con `mal-cargado`, hoy o, si lo que se corrige ya terminó, a uno de sus " +
    "últimos días",
);
const LEIDOS_MAL_CARGADO = numeracion("hoy o, si el km que se corrige ya terminó, a uno de sus últimos días");
const LEIDOS_AL_PARTIR = numeracion("hoy o, si la versión ya terminó, a uno de sus últimos días");
const LEIDOS_HOY = numeracion("hoy (en `/red/tramos/:tramoId`, los de la última versión)");
const LISTADO =
  "La planilla lleva la página y la fila del PDF. Nada se corrige en silencio: cada fila rechazada u observada queda en " +
  "el informe con su motivo (contrato 5.2.7). Repetir el mismo archivo da el mismo informe y no duplica (REQ-RED-004).";

const AVISO =
  "Lo que queda en un km que no es de ningún tramo se carga igual, como viene en el anexo, y sale en `fueraDeTramo`.";

const FUERA_DE_ALCANCE =
  "Con un alcance restringido, lo que está fuera de él y lo que no existe responden el mismo 403 (contrato 7.2.10.2).";
const KM_DEL_RESPONSABLE =
  "Los km sin asignación son del concesionario. Todos tienen que ser de algún tramo todos los días en que rige la asignación: " +
  "si no, 422 `responsable-fuera-de-la-concesion` con el primer día en que una parte queda afuera. Si en el medio se corrió un " +
  "tramo y esos km pasan a ser otra vía, 422 `responsable-cambia-de-via` con las asignaciones en que hay que cargarla, una " +
  "hasta ese día y otra desde ahí (técnico 24.1.3). No guarda nada.";

type Ruta<E> = {
  url: string;
  summary: string;
  description: string;
  body: object;
  respuesta: object;
  ejecutar: (deps: DependenciasDeEscritura, usuario: Usuario, entrada: E) => Promise<unknown>;
};

export function montarEscrituras(app: FastifyInstance, deps: DependenciasDeEscritura): void {
  const montar =
    (tag: string) =>
    <E>({ url, summary, description, body, respuesta, ejecutar }: Ruta<E>) => {
      app.post<{ Body: E }>(
        url,
        {
          config: { permiso: { accion: "escribir", recurso: "red-ferroviaria.red" } },
          validatorCompiler: esquemas.validarSinConvertirTipos,
          schema: {
            summary,
            description,
            tags: [tag],
            body,
            response: { 201: respuesta, ...esquemas.erroresDeEscritura },
          },
        },
        async (request, reply) => reply.status(201).send(await ejecutar(deps, usuarioDe(request), request.body as E)),
      );
    };
  const cargar = montar("Red ferroviaria · carga inicial");
  const corregir = montar("Red ferroviaria · corrección de atributos");

  cargar({
    url: "/red/carga-inicial/lineas",
    summary: "Da de alta una línea de la concesión",
    description: `Belgrano, San Martín o Urquiza. ${CORTE}`,
    body: esquemas.altaDeLinea,
    respuesta: esquemas.linea,
    ejecutar: cargarLinea,
  });
  cargar({
    url: "/red/carga-inicial/ramales",
    summary: "Da de alta un ramal sin tramos",
    description:
      "Hace falta solo para registrar un límite antes de importar el listado, que da de alta los ramales que le " +
      `faltan. Un ramal sin tramos no forma parte de la concesión (REQ-RED-001). ${CORTE}`,
    body: esquemas.altaDeRamal,
    respuesta: esquemas.ramal,
    ejecutar: cargarRamal,
  });
  cargar({
    url: "/red/carga-inicial/limites",
    summary: "Registra un límite de la concesión (REQ-RED-007)",
    description:
      "Va antes que el listado de ramales y que las obras de arte: lo que está más allá de un límite se carga marcado " +
      "«fuera de la concesión» (circular 5, C62). No rige desde una fecha posterior a hoy (422). Donde se dio de baja uno por mal cargado responde 409 " +
      `\`limite-dado-de-baja\` hasta que se manda \`volverACargar\`. ${CORTE}`,
    body: esquemas.altaDeLimite,
    respuesta: esquemas.limiteCargado,
    ejecutar: cargarLimite,
  });
  cargar({
    url: "/red/carga-inicial/bajas-de-limites",
    summary: "Da de baja un límite de la concesión mal cargado (REQ-RED-007)",
    description:
      "Con motivo (422 si falta). No se borra: deja de contar a toda fecha, también anterior, y las estaciones y las obras " +
      "de arte que dejaba más allá vuelven a la concesión. Si con eso entran tramos del listado responde 409 " +
      "`tramos-que-entran` con los que entran y los que no. El límite correcto, en `enSuLugar`, puede achicar la " +
      "lista; para los que igual entran hace falta `incorporarTramos` (el que entre por error se saca con `bajas-de-tramos`). Mandado de " +
      "entrada, incorpora sin mostrar antes la lista: conviene pedir primero sin él. Las estaciones y las obras que cambian de lado se ven solo en la respuesta. Los tramos de un ramal no se superponen: las filas se miran " +
      "en el orden en que se cargaron (la importación más vieja primero y, en cada una, el orden del archivo) y no entra la " +
      "que se superpone con un tramo ya cargado o con otra que ya entró; sale en `filasQueNoEntran`. Ahí sale también, sin entrar, la fila cuyo tramo se dio de baja y que " +
      "estaba más allá de ese límite: si es de la concesión, se pide con `incorporaciones-de-filas`. Si `enSuLugar` va en " +
      "otro km donde se había dado de baja un límite, responde 409 `limite-dado-de-baja` hasta que lleva `volverACargar`. La fila que el listado rechazó por cruzar el límite entra al importar otra vez el " +
      "archivo. Solo el concesionario, y hasta que la línea tiene su Acta de Toma de Posesión (contrato 5.4.2): después " +
      "responde 409, porque mover un límite es un cambio de extensión, con el acto del Concedente (contrato 6.2.1).",
    body: esquemas.bajaDeLimite,
    respuesta: esquemas.limiteDadoDeBaja,
    ejecutar: darDeBajaLimite,
  });
  cargar({
    url: "/red/carga-inicial/bajas-de-tramos",
    summary: "Saca de la concesión un tramo incorporado por error (REQ-RED-007)",
    description:
      "Con motivo (422 si falta). No se borra: deja de contar a toda fecha, también anterior, y repetir la importación no lo " +
      `trae de vuelta; para eso está \`incorporaciones-de-filas\`. ${ENCIMA} Un tramo con un acto del Concedente (afectado, ` +
      `desafectado o con un pedido) responde 409 \`tramo-con-acto-del-concedente\`. ${CORTE_CON_ACTA_PENDIENTE}`,
    body: esquemas.bajaDeTramo,
    respuesta: esquemas.tramoDadoDeBaja,
    ejecutar: darDeBajaTramo,
  });
  for (const { url, que, ayuda, body, ejecutar } of [
    {
      ...{ url: "bajas-de-estaciones", que: "una estación mal cargada (REQ-RED-007)", body: esquemas.bajaDeEstacion },
      ayuda: "Su nombre sigue ocupado en el ramal: no se puede cargar otra que se llame igual (409).",
      ejecutar: darDeBajaEstacion as Ruta<never>["ejecutar"],
    },
    {
      ...{
        url: "bajas-de-pasos-a-nivel",
        que: "un paso a nivel mal cargado (REQ-RED-004)",
        body: esquemas.bajaDePasoANivel,
      },
      ayuda:
        "No es la baja de un paso que existió y se cerró, que va por acto y sigue contando para los días de antes.",
      ejecutar: darDeBajaPasoMalCargado as Ruta<never>["ejecutar"],
    },
    {
      ...{
        url: "bajas-de-obras-de-arte",
        que: "una obra de arte mal cargada (REQ-RED-004)",
        body: esquemas.bajaDeObraDeArte,
      },
      ayuda: "",
      ejecutar: darDeBajaObraDeArte as Ruta<never>["ejecutar"],
    },
    {
      url: "bajas-de-segmentos-de-capa",
      que: "un segmento mal cargado de una capa de la vía (REQ-RED-004)",
      body: esquemas.bajaDeSegmentoDeCapa,
      ayuda:
        "Vale para las seis capas, también la intervención y el régimen. Sale el segmento entero, con todas sus versiones. " +
        "Si tiene la Clase de Vía exigida lleva el acto de la AC y su fecha (422 si faltan; contrato 9.6.7), y cargar después " +
        "en esos km otra clase exigida, o más velocidad o carga por eje, también pide el acto. Si la exigida se cargó " +
        "distinta de lo que dice el anexo III no hace falta conseguir un acto nuevo: la clase que se mantiene es la del anexo " +
        "(contrato 9.2.1.1) y corregir la planilla no la cambia. Se cita el acto que aprobó el pliego, con la página y la fila " +
        "del anexo III, y su fecha. Si se quiere otra clase que la del anexo, sí hace falta un acto de la AC. Interpretación: " +
        "validar con el asesor. El segmento que se vuelve a cargar con acto queda con ese acto: si tiene otro error se corrige, " +
        "con acto, pero ya no se da de baja. Tampoco sale con el motivo la parte de un segmento que tenía un acto al partirse.",
      ejecutar: darDeBajaSegmentoDeCapa as Ruta<never>["ejecutar"],
    },
  ]) {
    cargar({
      url: `/red/carga-inicial/${url}`,
      summary: `Da de baja ${que}`,
      description:
        "Con motivo (422 si falta), para lo que se cargó por error o está en km que no son de la concesión. No se borra: deja " +
        "de contar a toda fecha, también anterior, y repetir la importación no lo trae de vuelta; el informe lo dice con " +
        "`dado-de-baja`. No hay una ruta que lo deshaga. Si tiene un acto del Concedente o de él dependen otros registros " +
        "responde 409 `elemento-con-dependencias` con lo que lo impide en `errores`. Primero sale el elemento y después el " +
        `tramo que lo sostiene (\`bajas-de-tramos\`). ${ayuda} ${CORTE_CON_ACTA_PENDIENTE}`,
      body,
      respuesta: esquemas.elementoDadoDeBaja,
      ejecutar,
    });
  }
  cargar({
    url: "/red/carga-inicial/incorporaciones-de-filas",
    summary: "Incorpora una fila del listado que quedó sin tramo, también en lugar de otra (REQ-RED-002 y REQ-RED-007)",
    description:
      "Con motivo (422 si falta). Para volver a incorporar un tramo dado de baja o para elegir, de dos filas superpuestas, la " +
      "que no entró: los tramos de un ramal no se superponen, y al dar de baja un límite entra la que se cargó primero. Si se " +
      "superpone responde 409 `tramo-superpuesto` con los tramos, que se nombran en `enLugarDe` y se dan de baja en el mismo " +
      `pedido. ${ENCIMA} La fila que cruza un límite o queda más allá de uno responde 409. Una que la importación rechazó no ` +
      "está cargada (404): se saca el tramo con que se superpone y se importa otra vez el archivo. " +
      CORTE_CON_ACTA_PENDIENTE,
    body: esquemas.incorporacionDeFila,
    respuesta: esquemas.filaIncorporada,
    ejecutar: incorporarFila,
  });
  cargar({
    url: "/red/carga-inicial/correcciones-de-filas",
    summary: "Corrige una fila mal cargada del listado de ramales (REQ-RED-004)",
    description:
      "Con motivo (422 si falta). Lo que decía la fila queda guardado, y al repetir la importación vale lo corregido. Si la " +
      "fila tiene tramo y cambian el ramal, los km o la situación, ese tramo se da de baja y entra otro, con otro `tramoId`; " +
      `si no tiene, sigue sin tramo. ${ENCIMA} Responde 409 si la fila cruza un límite que vale (\`fila-cruza-limite\`), si ` +
      "con tramo queda más allá de uno (`fila-fuera-de-la-concesion`) o si se superpone con otro tramo. Una fila que la " +
      `importación rechazó no está cargada (404): se corrige la planilla y se importa. ${CORTE_CON_ACTA_PENDIENTE}`,
    body: esquemas.correccionDeFila,
    respuesta: esquemas.filaCorregida,
    ejecutar: corregirFilaDelListado,
  });
  cargar({
    url: "/red/carga-inicial/correcciones-de-km-de-estaciones",
    summary: "Corrige el km mal cargado de una estación, también desde su primer día (REQ-RED-012)",
    description:
      "Con motivo (422 si falta), para una estación que nunca estuvo en ese km. El correcto vale todos los días en que regía " +
      "el equivocado, que no se borra: queda marcado y ninguna lectura lo muestra. Si tuvo varios km, `enFecha` dice cuál; los " +
      "demás no cambian. Si de verdad cambió de km un día, va en `/red/correcciones/km-de-estaciones`. Repetir la carga " +
      "original no duplica la estación. El km no pasa al otro lado de un límite de la concesión (422 `cambio-de-extension`) y " +
      "el de un patio queda entre sus límites (422 `punto-invalido`, que dice cómo se corrigen los dos; reglamento operativo " +
      `art. 14). ${FUERA_DE_ALCANCE} ${LEIDOS_MAL_CARGADO} ` +
      `${corteCon("/red/correcciones/km-de-estaciones")} ${ACTA_PENDIENTE}`,
    body: esquemas.correccionDeKmMalCargado,
    respuesta: esquemas.kmMalCargadoCorregido,
    ejecutar: corregirKmMalCargadoDeEstacion,
  });
  cargar({
    url: "/red/carga-inicial/listados-de-ramales",
    summary: "Importa el listado de ramales del anexo 1 de una línea (REQ-RED-002 y REQ-RED-004)",
    description:
      `Carga los ramales que falten, los tramos con su origen y la situación que imprime cada fila. ${LISTADO} Pide ` +
      `alcance sobre la línea entera. ${CORTE}`,
    body: esquemas.importacion,
    respuesta: esquemas.importacionCargada,
    ejecutar: cargarListadoDeRamales,
  });
  cargar({
    url: "/red/carga-inicial/estaciones",
    summary: "Carga un lote de estaciones, apeaderos, puertos y patios de una línea (REQ-RED-012)",
    description:
      "Entran todas o ninguna, hasta 500 por pedido; el error dice cuál falló. Una estación ya cargada, también si se " +
      `corrigió su nombre, responde 409. ${AVISO} ${CORTE}`,
    body: esquemas.altaDeEstaciones,
    respuesta: esquemas.estaciones,
    ejecutar: cargarEstaciones,
  });
  cargar({
    url: "/red/carga-inicial/coordenadas-de-estaciones",
    summary: "Importa las coordenadas de las estaciones del anexo 2 de una línea (REQ-RED-012)",
    description:
      "Busca cada estación por ramal y nombre, también por el que tenía antes de una corrección: esa fila se " +
      "carga y sale observada en el informe. " +
      `${LISTADO} Pide alcance sobre la línea entera. ${CORTE}`,
    body: esquemas.importacion,
    respuesta: esquemas.importacionCargada,
    ejecutar: cargarCoordenadasDeEstaciones,
  });
  cargar({
    url: "/red/carga-inicial/pasos-a-nivel",
    summary: "Importa el listado de pasos a nivel del anexo 1 de una línea (REQ-RED-013)",
    description: `${LISTADO} ${AVISO} Pide alcance sobre la línea entera. ${CORTE}`,
    body: esquemas.importacion,
    respuesta: esquemas.importacionDePuntosCargada,
    ejecutar: cargarPasosANivel,
  });
  cargar({
    url: "/red/carga-inicial/obras-de-arte",
    summary: "Importa el listado de obras de arte del anexo 1 de una línea (REQ-RED-017)",
    description: `${LISTADO} ${AVISO} Pide alcance sobre la línea entera. ${CORTE}`,
    body: esquemas.importacion,
    respuesta: esquemas.importacionDePuntosCargada,
    ejecutar: cargarObrasDeArte,
  });
  cargar({
    url: "/red/carga-inicial/ejes",
    summary: "Registra el eje georreferenciado de un ramal (REQ-RED-024)",
    description: `Con el km de su primer y su último vértice, y el acto o el fundamento que lo respalda. ${corteCon("/red/cambios/ejes")}`,
    body: esquemas.altaDeEje,
    respuesta: esquemas.eje,
    ejecutar: cargarEje,
  });
  cargar({
    url: "/red/carga-inicial/situaciones",
    summary: "Registra la situación de un tramo distinta de la que imprime el listado (REQ-RED-005)",
    description: `Con la causa y el acto. El listado de ramales ya carga la primera. ${corteCon("/red/cambios/situaciones")}`,
    body: esquemas.altaDeSituacion,
    respuesta: esquemas.situacionCargada,
    ejecutar: cargarSituacion,
  });
  cargar({
    url: "/red/carga-inicial/responsables",
    summary: "Asigna un responsable de mantenimiento o de circulación (REQ-RED-006)",
    description: `${KM_DEL_RESPONSABLE} ${LEIDOS_DESDE_EL_ACTO} ${corteCon("/red/cambios/responsables")}`,
    body: esquemas.altaDeResponsable,
    respuesta: esquemas.responsableCargado,
    ejecutar: cargarResponsable,
  });
  cargar({
    url: "/red/carga-inicial/anulaciones-de-responsables",
    summary: "Anula una asignación de responsable cargada por error (REQ-RED-006)",
    description:
      "Con motivo (422 si falta). No se borra, pero deja de contar a toda fecha, también a las de antes: ninguna lectura la " +
      "muestra y no decide qué ve un subcontratista. Sus km quedan libres. Una asignación que rigió y termina va con " +
      `\`/red/cambios/bajas-de-responsables\`. Repetida, 409. ${FUERA_DE_ALCANCE} ${corteCon("/red/cambios/bajas-de-responsables")} ${ACTA_PENDIENTE}`,
    body: esquemas.anulacionDeResponsable,
    respuesta: esquemas.responsableAnulado,
    ejecutar: anularResponsableMalCargado,
  });
  cargar({
    url: "/red/carga-inicial/anexo-iii",
    summary: "Importa las tablas de clase de vía del anexo III de una línea (REQ-RED-008 y REQ-RED-009)",
    description:
      "Clase actual y exigida, velocidad, carga por eje e intervención, cada una en su capa. No trae la Clase de Vía " +
      "recibida: va con `clase-de-via-recibida`. Rechaza la fila con una progresiva fuera de los tramos del ramal: el " +
      "listado de ramales va antes; y la que necesita un acto por lo que ya se cargó en esos km, aunque sea por una sola " +
      "capa: para seguir, se vuelve a importar la fila con la celda de esa capa vacía (en la clase, la actual y la exigida) " +
      "y esa capa se carga con `segmentos-de-capa`, con su acto. El detalle del rechazo dice qué celdas son. Los km van en " +
      "las progresivas de `vigenteDesde`: si después el tramo se corrió, la fila sigue en los km nuevos, y si ahí queda en " +
      "pedazos separados da un segmento por pedazo. " +
      `No rige desde después de hoy (422). ${LISTADO} Pide alcance sobre la línea entera. ${CORTE}`,
    body: esquemas.importacion,
    respuesta: esquemas.importacionCargada,
    ejecutar: cargarAnexoIII,
  });
  cargar({
    url: "/red/carga-inicial/activos-lineales",
    summary: "Importa el listado de activos lineales del anexo 1 de una línea: la superestructura (REQ-RED-011)",
    description:
      "Rechaza la fila con una progresiva fuera de los tramos del ramal: el listado de ramales va antes. No rige desde " +
      "después de hoy (422). " +
      `${LISTADO} Pide alcance sobre la línea entera. ${CORTE}`,
    body: esquemas.importacion,
    respuesta: esquemas.importacionCargada,
    ejecutar: cargarActivosLineales,
  });
  cargar({
    url: "/red/carga-inicial/segmentos-de-capa",
    summary: "Carga un segmento de clase, velocidad, carga por eje o superestructura (REQ-RED-008)",
    description:
      "Con el acto o el fundamento que lo respalda. La clase exigida pide el acto de la AC, y la recibida, su " +
      "fundamento; una velocidad o una carga por eje mayor que otra que ya se cargó para esos km y esos días, aunque esté " +
      "reemplazada, el que la autoriza. No rige desde después de hoy (422). Dos segmentos de la misma capa y vía no se enciman (409), y las progresivas caen en los tramos del " +
      "ramal (422). Si el tramo se corrió después de `vigenteDesde`, el segmento sigue en los km nuevos, y si ahí quedaría " +
      "en pedazos separados responde 422 con el km en que hay que cortarlo. " +
      `De la superestructura, lo que no se manda queda «sin dato». ${LEIDOS_DESDE} ${CORTE}`,
    body: esquemas.altaDeSegmento,
    respuesta: esquemas.segmentoCargado,
    ejecutar: cargarSegmentoDeCapa,
  });
  cargar({
    url: "/red/carga-inicial/clase-de-via-recibida",
    summary: "Carga la Clase de Vía recibida de un segmento, con su fundamento (REQ-RED-009)",
    description:
      "Es la que hay que mantener los dos primeros años (contrato 9.6.7; técnico 26.2.6) y el anexo III no la trae. Vale " +
      "desde el principio del segmento y no toca la clase actual ni la exigida. Va para el segmento entero: si adentro hay " +
      "dos, antes se parte con `particiones-de-segmentos-de-clase`. Si ya está cargada responde 409 y se " +
      `corrige con \`correcciones/segmentos-de-capa\`. ${CORTE}`,
    body: esquemas.altaDeClaseRecibida,
    respuesta: esquemas.segmentoCorregido,
    ejecutar: cargarClaseRecibida,
  });
  cargar({
    url: "/red/carga-inicial/particiones-de-segmentos-de-clase",
    summary: "Parte un segmento de clase de vía en un km, sin otro acto (REQ-RED-009)",
    description:
      "Para cargar después la Clase de Vía recibida de cada parte. Con motivo (422 si falta). Las dos partes conservan la " +
      "recibida, la actual y la exigida, sus vigencias y el acto o el fundamento de cada una: ningún km cambia ningún día, y " +
      "por eso no pide un acto de la AC (contrato 9.6.7). Si ya había una recibida, la de la parte que es otra se corrige con " +
      "`correcciones/segmentos-de-capa`. Correr después el corte es mover los km de un segmento, y con exigida pide el acto. " +
      "Un km en el borde, afuera del segmento o de los tramos del ramal se rechaza (422). Si el tramo se corrió, el corte " +
      "cae todos los días en el mismo punto de la vía; si algún día una parte quedaría en pedazos separados, 422. Si la versión ya no vale, porque " +
      `otro la corrigió o la partió antes, responde 409. ${LEIDOS_AL_PARTIR} ` +
      "Solo el concesionario, y hasta que la línea tiene su Acta de Toma de Posesión (contrato 5.4.2): después responde " +
      "409, porque el inventario congelado se compara segmento por segmento.",
    body: esquemas.particionDeSegmento,
    respuesta: esquemas.segmentoPartido,
    ejecutar: partirSegmentoDeClase,
  });

  corregir({
    url: "/red/correcciones/nombres",
    summary: "Corrige un error de tipeo en el nombre de una línea, un ramal o una estación",
    description:
      "Es solo para un nombre mal escrito: un cambio de nombre real, con su acto y su fecha, no va por acá. El nombre no " +
      "guarda versiones: las lecturas a fechas anteriores muestran el corregido, y el anterior queda en la auditoría con " +
      `el motivo. El código o el id no cambia. El de una línea pide alcance sobre la línea entera. ${CORRECCION}`,
    body: esquemas.correccionDeNombre,
    respuesta: esquemas.nombreCorregido,
    ejecutar: corregirNombreDeLaRed,
  });
  corregir({
    url: "/red/correcciones/km-de-estaciones",
    summary: "Corrige el km de una estación desde una fecha",
    description: `A una fecha anterior se sigue leyendo el km que regía ese día (REQ-RED-033). ${LEIDOS_DESDE} ${CORRECCION}`,
    body: esquemas.correccionDeKm,
    respuesta: esquemas.kmCorregido,
    ejecutar: corregirKmDeEstacion,
  });
  corregir({
    url: "/red/correcciones/datos-de-estaciones",
    summary: "Corrige el tipo, los límites de patio, la posición o el km de una estación (REQ-RED-012)",
    description:
      "Con `mal-cargado` el valor nuevo vale desde el principio del equivocado; con `cambio`, desde `vigenteDesde`, y antes " +
      "se sigue leyendo lo que regía (REQ-RED-033). Un patio lleva los dos límites y los demás tipos, ninguno: al dejar de " +
      "ser patio se van con el tipo. El km del patio queda entre ellos todos los días (422; reglamento operativo art. 14): " +
      "si se mueven las dos cosas, van en el mismo pedido. El km va solo con `cambio`, desde un día posterior al inicio del " +
      "que rige; el mal cargado va en `/red/carga-inicial/correcciones-de-km-de-estaciones`, hasta el acta. Si cambia, los límites se aceptan también desde el día en que empiezan los de antes. El 422 dice la primera " +
      "fecha que sirve. La posición se escribe como en el " +
      "anexo 2; si dos estaciones tienen la posición cruzada, va un pedido por cada una. Una estación dada de baja, 422. Un " +
      "km que pasa al otro lado de un límite de la concesión, o un patio que empieza a ocupar otro lado o crece hacia " +
      "afuera, responde 422 `cambio-de-extension`. " +
      `${FUERA_DE_ALCANCE} ${LEIDOS_SEGUN_EL_CASO} ${CORRECCION}`,
    body: esquemas.correccionDeDatosDeEstacion,
    respuesta: esquemas.datosDeEstacionCorregidos,
    ejecutar: corregirDatosDeEstacion,
  });
  corregir({
    url: "/red/correcciones/progresivas",
    summary: "Corrige las progresivas de un tramo sin cambiarle el largo (REQ-RED-003)",
    description:
      "Lleva el acto de la AC que las fija y su fecha, además del motivo (técnico 24.1.3). Si cambia el largo, " +
      `o si pasa al otro lado de un límite de la concesión, responde 422 \`cambio-de-extension\`. ` +
      "Las capas de la vía (clase, velocidad, carga por eje, superestructura, intervención y régimen) se corren con el " +
      "tramo, y el segmento que cubre más que el tramo se parte. Lo demás que va por ramal y km no se mueve: si algún " +
      "día desde la vigencia una asignación de responsable pasa a cubrir otra vía, o una estación (o un límite de su patio), un paso a nivel o una obra de arte queda fuera de todo tramo, responde 409 " +
      "`tramo-con-elementos-encima` con cada uno en `errores` (`estaciones/12`, y qué le pasa y desde cuándo). Antes se " +
      "corrige, desde el mismo día, el km de cada estación (y, en el mismo pedido, los límites si es un patio), paso y obra de la lista, y solo de esos, y se da de baja cada " +
      "asignación. Varios tramos seguidos se corren uno por vez, empezando por el que está del lado hacia el que se " +
      "corren. Si algo no se puede corregir desde ese día, el tramo se corre desde uno posterior. En la misma lista va, " +
      "como `segmentos-de-capa/9`, el segmento de una capa que no se puede correr: ocupa los km nuevos sin ser del tramo, " +
      "cruza un hueco entre tramos o habría que partirlo y la línea ya tiene su Acta de TdP. " +
      `${LEIDOS_HOY} ${CORRECCION}`,
    body: esquemas.correccionDeProgresivas,
    respuesta: { description: "La versión nueva del tramo", ...tramo },
    ejecutar: corregirProgresivas,
  });
  corregir({
    url: "/red/correcciones/pasos-a-nivel",
    summary: "Corrige la protección, la zona urbana o las señales de un paso a nivel desde una fecha (REQ-RED-013)",
    description: `A una fecha anterior se sigue leyendo lo que regía ese día (REQ-RED-033). ${CORRECCION}`,
    body: esquemas.correccionDePaso,
    respuesta: esquemas.pasoCorregido,
    ejecutar: corregirAtributosDePaso,
  });
  corregir({
    url: "/red/correcciones/datos-sin-dato-de-pasos-a-nivel",
    summary: "Completa la denominación, la provincia, el tipo o el carácter que el anexo dejó sin dato (REQ-RED-013)",
    description:
      "Cada dato se completa una sola vez; el que ya tiene valor responde 422 y se cambia con " +
      "`datos-de-pasos-a-nivel`. Una denominación que lo deja en el mismo ramal y km que otro del mismo nombre, aunque sea " +
      `algunos días, responde 409 y dice con cuál y desde qué día. ${CORRECCION}`,
    body: esquemas.completadoDePaso,
    respuesta: esquemas.datosCompletados,
    ejecutar: completarDatosDePaso,
  });
  corregir({
    url: "/red/correcciones/datos-de-pasos-a-nivel",
    summary: "Corrige el km, la denominación, la provincia, el tipo o el carácter de un paso a nivel (REQ-RED-013)",
    description:
      "También lo que se completó a mano. Con `mal-cargado` el valor nuevo vale desde el principio del equivocado; con " +
      "`cambio`, desde `vigenteDesde`, y antes se sigue leyendo lo que regía (REQ-RED-033). El tipo decide si el paso se " +
      "expone a la multa del anexo IV 5.3.3. Un km del otro lado de un límite responde 422 `cambio-de-extension`. " +
      "Si cualquiera de los días que se corrigen queda con el ramal, el km y la denominación de otro, responde 409 y dice " +
      `con cuál y desde qué día. ${LEIDOS_SEGUN_EL_CASO} ${CORRECCION}`,
    body: esquemas.correccionDeDatosDePaso,
    respuesta: esquemas.datosDePasoCorregidos,
    ejecutar: corregirDatosDePaso,
  });
  corregir({
    url: "/red/correcciones/condicion-legal-de-pasos-a-nivel",
    summary: "Registra o corrige la condición legal de un paso a nivel (REQ-RED-014)",
    description:
      "Autorizado, con su antecedente, o no autorizado; sin registrar es «sin dato». Con `mal-cargado` vale desde el " +
      "principio de la equivocada, y puede volver a `sin-dato`; con `cambio`, desde `vigenteDesde`, y antes se sigue " +
      "leyendo lo que regía (REQ-RED-033). Un paso vehicular no autorizado y sin acciones legales iniciadas se expone " +
      `a 10.000 UP (anexo IV 5.3.3). ${CORRECCION}`,
    body: esquemas.correccionDeCondicionLegal,
    respuesta: esquemas.condicionLegalCorregida,
    ejecutar: corregirCondicionLegalDePaso,
  });
  corregir({
    url: "/red/correcciones/datos-de-obras-de-arte",
    summary: "Corrige el km o los datos del listado de una obra de arte (REQ-RED-017)",
    description:
      "El km, el tipo, el tablero, la longitud, la luz, el material, la provincia, los estados y las observaciones. Con " +
      "`mal-cargado` el valor nuevo vale desde el principio del equivocado, y puede volver a «sin dato» (`null`); con " +
      "`cambio`, desde `vigenteDesde`, y antes se sigue leyendo lo que regía (REQ-RED-033). Un estado general que vale " +
      "desde el principio corrige también la calificación del inventario inicial (REQ-RED-018); si cambió después, la " +
      "calificación no cambia: la cambia una inspección (técnico 27.9.1). Un km del otro lado de un límite responde 422 " +
      `\`cambio-de-extension\`. ${LEIDOS_SEGUN_EL_CASO} ${CORRECCION}`,
    body: esquemas.correccionDeDatosDeObra,
    respuesta: esquemas.datosDeObraCorregidos,
    ejecutar: corregirDatosDeObraDeArte,
  });
  corregir({
    url: "/red/correcciones/segmentos-de-capa",
    summary: "Corrige un segmento de clase, velocidad, carga por eje o superestructura (REQ-RED-008 a REQ-RED-011)",
    description:
      "La vía, los km o los datos de la capa. Con `mal-cargado` el dato nuevo vale desde el principio del equivocado; con " +
      "`cambio`, desde `vigenteDesde`, y antes se sigue leyendo lo que regía (REQ-RED-033). Lleva el acto, además del " +
      "motivo, si cambia la clase exigida, o los km, la vía o el inicio de un segmento que la trae (contrato 9.6.7), y si " +
      "la velocidad o la carga por eje sube, con los dos casos, si desde un día va a otros km u otra vía, si llega a " +
      "km y días que ya tuvieron una menor (anexo IV 5.2), también si la suba queda al bajar lo de antes o al correr el " +
      "inicio, o si el segmento ya tuvo una suba y va a más km o a otra vía, aunque ahí nunca haya habido otro valor. Si " +
      "el valor menor fue un error de carga, va el acto que respalda el correcto. Los datos que no se corrigen conservan su acto " +
      "o su fundamento, en `respaldos`. La clase " +
      "recibida se corrige solo con `mal-cargado`. Con `inicio`, solo y con `mal-cargado`, corrige el día desde el que rige " +
      "el segmento: lo que decía antes de ese día deja de valer. Si el tramo se corrió, lo corregido queda en los km de cada " +
      "día, y si algún día serían pedazos separados responde 422 con el km en que hay que cortarlo. También 422, con los pasos " +
      "para seguir, si la corrección de los km le llegaría a otra versión y entre las dos se invirtió un tramo; los días que " +
      "un corrimiento separó de una misma carga se corrigen juntos (interpretación: validar con el asesor). " +
      "Si la versión ya no vale, porque otro la corrigió antes, " +
      `responde 409. ${LEIDOS_SEGUN_EL_CASO} ${CORRECCION}`,
    body: esquemas.correccionDeSegmento,
    respuesta: esquemas.segmentoCorregido,
    ejecutar: corregirSegmentoDeCapa,
  });
  corregir({
    url: "/red/correcciones/inicio-de-importaciones",
    summary: "Corrige de una vez desde cuándo rige lo importado del anexo III o de los activos lineales (REQ-RED-033)",
    description:
      "Para un listado cargado con otra `vigenteDesde`: cambia el inicio de los segmentos de la importación que empiezan en " +
      "`inicioAnterior`, todos o ninguno; los que ya se corrigieron a otra fecha quedan como están. Lleva el acto de la AC " +
      "si alguno trae la clase exigida (contrato 9.6.7), o el que autoriza la suba si alguno descarta días en que la " +
      "velocidad o la carga por eje era menor, o llega a días que ya tuvieron una menor (anexo IV 5.2). Si un tramo se " +
      "corrió, los días que se agregan van con los km de cada día; si uno serían pedazos separados, 422. " +
      `Pide alcance sobre la línea entera. ${CORRECCION}`,
    body: esquemas.correccionDeInicioDeImportacion,
    respuesta: esquemas.inicioDeImportacionCorregido,
    ejecutar: corregirInicioDeImportacion,
  });
  const cambiar = montar("Red ferroviaria · cambios durante la concesión");
  const CAMBIO =
    "Vale antes y después del Acta de Toma de Posesión. Solo el concesionario, con motivo obligatorio (422 si falta), y no " +
    `desde después de hoy (422). ${FUERA_DE_ALCANCE} No cambia la extensión de la concesión ni lo ya congelado en el ` +
    "inventario inicial.";
  cambiar({
    url: "/red/cambios/situaciones",
    summary: "Cambia la situación de un tramo (REQ-RED-005)",
    description:
      "Con la causa, el acto y su fecha. La anterior termina ese día y no se pisa. Un tramo no operativo pasa a operar solo con " +
      `la \`habilitacion\` de la obra que lo rehabilita (contrato 7.4; 422 si falta). ${CAMBIO}`,
    body: esquemas.cambioDeSituacion,
    respuesta: esquemas.situacionCargada,
    ejecutar: cambiarSituacionDelTramo,
  });
  cambiar({
    url: "/red/cambios/responsables",
    summary: "Asigna un responsable de mantenimiento o de circulación (REQ-RED-006)",
    description:
      "Con el instrumento y su fecha; un subcontratista, con la `autorizacion` del Concedente (contrato 21.1.1; 422 si falta). " +
      `Puede tener fin (\`vigenteHasta\`), también después de hoy. ${KM_DEL_RESPONSABLE} ${LEIDOS_DESDE_EL_ACTO} ${CAMBIO}`,
    body: esquemas.asignacionDeResponsable,
    respuesta: esquemas.responsableCargado,
    ejecutar: asignarResponsableDelRamal,
  });
  cambiar({
    url: "/red/cambios/bajas-de-responsables",
    summary: "Le pone fin a una asignación de responsable, o lo adelanta (REQ-RED-006)",
    description:
      "Desde ese día los km vuelven al concesionario, salvo otra asignación. Si ya tenía fin, solo se adelanta, y el que tenía " +
      `queda guardado; para alargarla se asigna otra desde ese día (422). ${CAMBIO}`,
    body: esquemas.bajaDeResponsable,
    respuesta: esquemas.responsableDadoDeBaja,
    ejecutar: darDeBajaResponsableDelRamal,
  });
  cambiar({
    url: "/red/cambios/ejes",
    summary: "Registra un eje georreferenciado nuevo de un ramal (REQ-RED-024)",
    description:
      "Con el km de su primer y su último vértice. Rige desde después del anterior (409 si no), que queda con su fin. " +
      `${LEIDOS_DESDE_EL_ACTO} ${CAMBIO}`,
    body: esquemas.cambioDeEje,
    respuesta: esquemas.eje,
    ejecutar: registrarEjeDelRamal,
  });
  cambiar({
    url: "/red/cambios/acciones-legales-de-pasos-a-nivel",
    summary: "Registra una acción legal iniciada por un paso a nivel (REQ-RED-014)",
    description:
      "Con su fecha, que no es posterior a hoy, su tipo y su constancia. Desde esa fecha el paso no autorizado sale de los " +
      "expuestos a la multa (anexo IV 5.3.3). No se borra ni se corrige: la misma dos veces responde 409. Vale antes y después " +
      `del Acta de Toma de Posesión. Solo el concesionario. ${FUERA_DE_ALCANCE}`,
    body: esquemas.accionLegalDePaso,
    respuesta: esquemas.accionLegalRegistrada,
    ejecutar: registrarAccionLegalDelPaso,
  });
}
