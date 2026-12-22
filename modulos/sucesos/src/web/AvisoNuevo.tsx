// Aviso nuevo (REQ-SUC-001 y REQ-SUC-002): el aviso inicial de la conducción al centro de control con los once datos
// de SO-PE-001 V.1.1.1, la ubicación por ramal y km y la clasificación (técnico 2.1.1.1 y 2.1.1.9; SO-001 III.1 a
// III.3). Migrado de la demo (paginas/NuevoAviso.tsx) sobre @crm/ui y las rutas de T1-22. Se registra apenas están la
// hora, el ramal y el km (los relojes corren desde el conocimiento: técnico 8.3.1; contrato 24.3.1); no pasa a
// «informado» mientras falte uno de los once sin «no aplica» con su fundamento. Pensada también para el teléfono:
// campos grandes, teclado numérico para el km y la hora de conocimiento en la hora oficial.
import {
  Boton,
  Campo,
  Cargando,
  clasesDeBoton,
  ErrorDeApi,
  EstadoError,
  EstadoVacio,
  GiroDeCarga,
  Insignia,
  Panel,
  type Pedir,
  type PropsDePagina,
  pedir,
} from "@crm/ui";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, type Ref, useEffect, useId, useRef, useState } from "react";
import type { Clase } from "../dominio/catalogos.ts";
import { DATOS_MINIMOS, type DatoMinimoId } from "../dominio/onceDatos.ts";
import {
  informarAviso,
  obtenerRamales,
  registrarAviso,
  releerSuceso,
  type SucesoRegistrado,
  verificarAlta,
} from "./api.ts";
import {
  CampoDeSeleccion,
  CampoDeTextoLargo,
  CampoSiNo,
  Casilla,
  Encabezado,
  RAIZ_DEL_MODULO,
  useAlcanceDeLaVista,
} from "./comun.tsx";
import {
  CAMPO_DEL_DATO,
  CLASES,
  type CuerpoDelAviso,
  campoDeFundamento,
  categoriasDe,
  cuerpoDelAviso,
  despuesDeReleer,
  type EstadoDelDato,
  estadoDeLosOnce,
  type FallaAlInformar,
  type Faltas,
  type Formulario,
  fallaAlInformar,
  faltantesDelAviso,
  faltasDeProblema,
  formatearKm,
  formularioInicial,
  gravedadesDe,
  horaLocalOficial,
  noAplicaDe,
  nombreDelRamal,
  ORDEN_DE_CAMPOS,
  type Problema,
  type RamalesPorLinea,
  subtiposDe,
  validarAviso,
} from "./modelo.ts";

type Props = PropsDePagina & {
  /** La hora de ahora (los tests la fijan). */
  reloj?: () => Date;
  /** El cliente HTTP (los tests lo reemplazan). */
  cliente?: Pedir;
  /**
   * El reloj monotónico en milisegundos (por omisión, `performance.now()`; los tests lo fijan): mide cuánto pasó desde
   * el primer envío de un alta sin confirmar, sin depender de la hora del sistema (T1-327).
   */
  monotonico?: () => number;
};

const TITULO = "Aviso nuevo";
const ID = (campo: string) => `aviso-${campo}`;

const mensajeDe = (error: unknown) =>
  error instanceof ErrorDeApi ? error.message : "Algo falló al pedir los ramales. Probá de nuevo.";

const BAJADA = (
  <>
    El aviso inicial con los <b>once datos</b> de SO-PE-001 V.1.1.1, ubicado por <b>ramal y km</b>. Se registra con la
    hora y el lugar; pasa a <b>informado</b> cuando están los once o cada faltante tiene su «no aplica» fundado.
  </>
);

export default function AvisoNuevo({
  reloj = () => new Date(),
  cliente = pedir,
  monotonico = () => performance.now(),
}: Props) {
  const ramales = useQuery({
    queryKey: ["red", "ramales"],
    queryFn: ({ signal }) => obtenerRamales(signal, cliente),
  });
  // Las últimas líneas con ramales que se vieron y si el aviso ya se envió: un refetch exitoso que vuelve sin líneas
  // (le quitaron los ramales al usuario mientras cargaba) no desmonta el resultado, que tiene el número del suceso
  // recién registrado y su «Reintentar» (WCAG 3.2.2 y 2.4.3). Sin aviso enviado, sí se muestra el estado vacío.
  const [lineasVistas, setLineasVistas] = useState<Lineas>([]);
  const [conResultado, setConResultado] = useState(false);
  const lineas = ramales.data?.lineas;
  if (lineas && lineas.length > 0 && lineas !== lineasVistas) setLineasVistas(lineas);

  let cuerpo: ReactNode;
  if (ramales.isPending) {
    cuerpo = <Cargando etiqueta="Cargando los ramales de tu alcance…" lineas={4} />;
  } else if (ramales.data === undefined) {
    // Solo sin datos: con TanStack Query v5, un refetch que falla (al volver a la ventana, con la consulta vieja) deja
    // `isError` y conserva `data`. Mirar `isError` primero desmontaría el formulario y, con él, el resultado del alta,
    // su «Reintentar» y el foco (WCAG 2.4.3 y 3.2.2). Con los ramales de la lectura anterior se sigue trabajando.
    cuerpo = (
      <EstadoError
        titulo="No pudimos traer los ramales"
        alReintentar={() => void ramales.refetch()}
        reintentando={ramales.isFetching}
      >
        {mensajeDe(ramales.error)} Sin la red no se puede ubicar el suceso por ramal y km.
      </EstadoError>
    );
  } else if (ramales.data.lineas.length === 0 && !(conResultado && lineasVistas.length > 0)) {
    cuerpo = (
      <EstadoVacio titulo="No hay ramales en tu alcance" nivel={2}>
        Tu usuario no tiene ningún ramal asignado, así que no puede registrar sucesos. Pedí a quien administra los
        accesos que te asigne la línea y los ramales en los que trabajás.
      </EstadoVacio>
    );
  } else {
    cuerpo = (
      <FormularioDelAviso
        lineas={ramales.data.lineas.length > 0 ? ramales.data.lineas : lineasVistas}
        reloj={reloj}
        cliente={cliente}
        monotonico={monotonico}
        alCambiarResultado={setConResultado}
      />
    );
  }

  return (
    <>
      <Encabezado titulo={TITULO} bajada={BAJADA} />
      {cuerpo}
    </>
  );
}

type Lineas = RamalesPorLinea["lineas"];

/** Con qué línea y ramal arranca: los de la vista si están en la red del usuario; si hay uno solo, ese. */
function ubicacionInicial(lineas: Lineas, vista: { linea: string | null; ramal: string | null }) {
  const linea = lineas.find((l) => l.codigo === vista.linea) ?? (lineas.length === 1 ? lineas[0] : undefined);
  if (!linea) return { linea: "", ramal: "" };
  const ramal =
    linea.ramales.find((r) => r.id === vista.ramal) ?? (linea.ramales.length === 1 ? linea.ramales[0] : undefined);
  return { linea: linea.codigo, ramal: ramal?.id ?? "" };
}

/**
 * Por qué «Reintentar» mostró un conflicto en vez de informar: el suceso releído tenía otra versión u otro estado
 * (`cambio`), o tras un 409 seguía en la misma versión que la API ya rechazó (`misma-version`, T1-327).
 */
type Conflicto = "cambio" | "misma-version";

/**
 * El suceso ya registrado y su paso a «informado»: si falló, por qué (`falla`); `intento` cuenta los reintentos
 * terminados, para llevar el foco a lo que quedó (WCAG 2.4.3).
 */
type Registro = {
  suceso: SucesoRegistrado;
  quiereInformar: boolean;
  falla: FallaAlInformar | null;
  /** Al releer, se muestra el conflicto en vez de informar. */
  conflicto: Conflicto | null;
  informando: boolean;
  intento: number;
  /** El alta no se pudo confirmar y la verificación la encontró: no se reenvió (T1-327). */
  yaRegistrado: boolean;
  /**
   * La verificación encontró el alta, pero el formulario había cambiado después de la falla: esos cambios no se
   * guardaron y se avisa, con el enlace para editar el suceso (T1-327). Entonces tampoco se informa (`informeOmitido`
   * si se había pedido): el contenido que quedó no es el que la persona tenía a la vista.
   */
  cambiosPerdidos: boolean;
  informeOmitido: boolean;
};

/** Cómo llegó el suceso al resultado: de un alta respondida o de la verificación de un alta sin confirmar. */
type Llegada = Pick<Registro, "yaRegistrado" | "cambiosPerdidos" | "informeOmitido">;
const ALTA_RESPONDIDA: Llegada = { yaRegistrado: false, cambiosPerdidos: false, informeOmitido: false };

/**
 * El mensaje del formulario tras un envío que no avanzó. Un solo anuncio por falla (T1-327, WCAG 4.1.3): si recibe el
 * foco (`enfocar`), se lee por él y no es `role="alert"`; si el foco va a un campo, se anuncia como `role="alert"`.
 * `verificar` ofrece «Verificar y reenviar» cuando el alta no se pudo confirmar. `n` lo vuelve a montar en cada envío.
 */
type Mensaje = { texto: string; enfocar: boolean; verificar: boolean; n: number };

/**
 * El alta que falló sin respuesta (5xx o sin red): puede haber llegado, así que se verifica antes de reenviarla. Guarda
 * el cuerpo que se envió (la verificación busca ese, no el formulario de ahora) e `inicio`, el reloj monotónico del
 * PRIMER envío de esa alta: la API solo acepta un alta registrada desde entonces.
 */
type AltaSinConfirmar = { cuerpo: CuerpoDelAviso; informar: boolean; inicio: number };

/** Qué hace el reenvío de un alta sin confirmar: primero verifica y, si no estaba, la reenvía. */
type Fase = "" | "verificando" | "reenviando";

const TEXTO_DE_LA_FASE: Record<Fase, string> = {
  "": "",
  verificando: "Verificando si se registró…",
  reenviando: "Reenviando el alta…",
};

/**
 * A dónde va el foco del formulario después de un envío que no avanzó, de «Cargar otro aviso» o, durante el reenvío
 * de un alta sin confirmar pedido desde el formulario, al mensaje de estado (`estado`).
 */
type Foco = "" | "problema" | "inicio" | "estado";

/** Mismo contenido: `cuerpoDelAviso` arma siempre las claves en el mismo orden. */
const mismoCuerpo = (a: CuerpoDelAviso, b: CuerpoDelAviso) => JSON.stringify(a) === JSON.stringify(b);

function FormularioDelAviso({
  lineas,
  reloj,
  cliente,
  monotonico,
  alCambiarResultado,
}: {
  lineas: Lineas;
  reloj: () => Date;
  cliente: Pedir;
  monotonico: () => number;
  /** Avisa si hay un envío en curso o un resultado a la vista, para que un refetch sin líneas no lo desmonte. */
  alCambiarResultado: (hay: boolean) => void;
}) {
  const vista = useAlcanceDeLaVista();
  const inicial = () => formularioInicial({ ahora: reloj(), ...ubicacionInicial(lineas, vista) });
  const [datos, setDatos] = useState<Formulario>(inicial);
  const [faltas, setFaltas] = useState<Faltas>({});
  const [problema, setProblema] = useState<Mensaje | null>(null);
  const [sinConfirmar, setSinConfirmar] = useState<AltaSinConfirmar | null>(null);
  const [enviando, setEnviando] = useState<"" | "registrar" | "informar">("");
  const [fase, setFase] = useState<Fase>("");
  const [registro, setRegistro] = useState<Registro | null>(null);
  const [foco, setFoco] = useState<Foco>("");
  const formulario = useRef<HTMLFormElement>(null);
  const avisoDelProblema = useRef<HTMLElement>(null);
  const mensajeDeEstado = useRef<HTMLParagraphElement>(null);
  const mensajes = useRef(0);
  const idProblema = useId();

  // WCAG 2.4.3: el foco nunca queda en el body. Tras un alta que falló sin faltas de campo, al mensaje; tras «Cargar
  // otro aviso», al primer campo del formulario nuevo; durante el reenvío pedido desde el formulario (sus botones
  // quedan deshabilitados), al mensaje de estado.
  useEffect(() => {
    if (!foco || registro) return;
    if (foco === "problema") avisoDelProblema.current?.focus();
    else if (foco === "estado") mensajeDeEstado.current?.focus();
    else formulario.current?.querySelector<HTMLElement>(`#${ID("linea")}`)?.focus();
    setFoco("");
  }, [foco, registro]);

  // También mientras se envía: el alta y el informe pueden tardar, y un refetch sin líneas en ese intervalo desmontaría
  // el formulario y el número del suceso recién creado no se vería nunca.
  const hayResultado = registro !== null || enviando !== "";
  useEffect(() => alCambiarResultado(hayResultado), [hayResultado, alCambiarResultado]);

  const cambiar = <K extends keyof Formulario>(campo: K, valor: Formulario[K]) => {
    setDatos((d) => ({ ...d, [campo]: valor }));
    if (faltas[campo as string]) setFaltas(({ [campo as string]: _, ...resto }) => resto);
  };

  const cambiarLinea = (codigo: string) => {
    const linea = lineas.find((l) => l.codigo === codigo);
    setDatos((d) => ({ ...d, linea: codigo, ramal: linea?.ramales.length === 1 ? (linea.ramales[0]?.id ?? "") : "" }));
  };

  const cambiarClase = (clase: "" | Clase) => {
    setDatos((d) => ({
      ...d,
      clase,
      categoria: clase === "incidente" ? "" : d.categoria,
      subtipo: "",
      gravedad: gravedadesDe(clase).some((g) => g.valor === d.gravedad) ? d.gravedad : "",
    }));
  };

  const marcarNoAplica = (dato: DatoMinimoId, marcado: boolean) => {
    setDatos((d) => {
      const { [dato]: _, ...resto } = d.noAplica;
      return { ...d, noAplica: marcado ? { ...resto, [dato]: "" } : resto };
    });
  };

  const enfocarPrimeraFalta = (conFaltas: Faltas) => {
    const campo = ORDEN_DE_CAMPOS.find((c) => conFaltas[c]);
    if (campo) formulario.current?.querySelector<HTMLElement>(`#${ID(campo)}`)?.focus();
  };

  /** Muestra el mensaje del formulario; si `enfocar`, el foco va a él (y entonces no es `role="alert"`). */
  const decir = (texto: string, { enfocar = false, verificar = false } = {}) => {
    mensajes.current += 1;
    setProblema({ texto, enfocar, verificar, n: mensajes.current });
    if (enfocar) setFoco("problema");
  };

  /** Un alta que la API rechazó (4xx): «No se registró», con los errores junto a su campo y el foco en el primero. */
  const mostrarRechazo = (problemaDeLaApi: Problema) => {
    const deLaApi = faltasDeProblema(problemaDeLaApi, noAplicaDe(datos));
    setFaltas(deLaApi.faltas);
    const conFaltas = Object.keys(deLaApi.faltas).length > 0;
    decir(`No se registró. ${deLaApi.mensaje}`, { enfocar: !conFaltas });
    if (conFaltas) enfocarPrimeraFalta(deLaApi.faltas);
  };

  /**
   * El suceso ya registrado pasa al resultado y, si se pidió, a «informado». El mensaje del formulario y el de estado
   * se quitan recién acá, junto con el resultado: hasta entonces tienen el foco (WCAG 2.4.3).
   */
  const mostrarRegistrado = async (suceso: SucesoRegistrado, informar: boolean, llegada: Llegada) => {
    const nuevo: Registro = {
      suceso,
      quiereInformar: informar,
      falla: null,
      conflicto: null,
      informando: false,
      intento: 0,
      ...llegada,
    };
    const final = informar ? await informarRegistrado(nuevo) : nuevo;
    setProblema(null);
    setFase("");
    setRegistro(final);
    setEnviando("");
  };

  /**
   * Registra el aviso. Con un alta sin confirmar (T1-327), primero la verifica con el cuerpo que se envió: si estaba,
   * pasa al resultado sin reenviar (y avisa si el formulario cambió después de la falla); si no, reenvía una sola vez
   * el cuerpo ACTUAL; si la verificación falla, no reenvía. `desdeElAviso`: lo pidió «Verificar y reenviar», que
   * conserva el foco mientras trabaja; desde los botones del formulario, el foco va al mensaje de estado.
   */
  const enviar = async (informar: boolean, { desdeElAviso = false } = {}) => {
    const nuevas = validarAviso(datos, { informar });
    setFaltas(nuevas);
    const cuantas = Object.keys(nuevas).length;
    if (cuantas > 0) {
      const faltan = informar ? faltantesDelAviso(datos).length : 0;
      decir(
        faltan > 0
          ? `No se puede informar: ${faltan === 1 ? "falta 1 dato" : `faltan ${faltan} datos`} de los once. Completalos o marcá «no aplica» con su fundamento.`
          : cuantas === 1
            ? "Falta corregir 1 dato antes de registrar."
            : `Faltan corregir ${cuantas} datos antes de registrar.`,
      );
      enfocarPrimeraFalta(nuevas);
      return;
    }
    setEnviando(informar ? "informar" : "registrar");
    const cuerpo = cuerpoDelAviso(datos);
    // T1-327: un alta anterior falló sin respuesta y puede haber llegado. Antes de reenviar, se busca: si está, se
    // muestra sin reenviarla; si la búsqueda también falla, no se reenvía (se duplicaría el suceso y su número).
    if (sinConfirmar) {
      setFase("verificando");
      if (!desdeElAviso) setFoco("estado");
      const v = await verificarAlta(sinConfirmar.cuerpo, monotonico() - sinConfirmar.inicio, cliente);
      if (!v.ok && v.rechazaElAlta && mismoCuerpo(cuerpo, sinConfirmar.cuerpo)) {
        // La respuesta prueba que el cuerpo que se envió no pasa la validación del alta (el mismo esquema): no pudo
        // registrarse. Se deja de verificarlo y se muestra el error junto a su campo, que es el que está en pantalla;
        // si no, la pantalla verificaría para siempre el cuerpo viejo.
        setFase("");
        setEnviando("");
        setSinConfirmar(null);
        mostrarRechazo(v.problema);
        return;
      }
      if (!v.ok && !v.rechazaElAlta) {
        // 401, 403, 404, 405, 415, un 400 que no señala campos del alta…: no dice si el alta original llegó. No se
        // reenvía, para no duplicar el suceso con su número y sus plazos (contrato 24.3.1).
        setFase("");
        setEnviando("");
        decir(
          `No se pudo verificar si se registró. ${v.mensaje} No se reenvió, para no registrarlo dos veces: probá ` +
            "verificar de nuevo en un momento. Tus datos siguen acá.",
          { enfocar: true, verificar: true },
        );
        return;
      }
      // Con `!v.ok` acá, el cuerpo viejo no pudo registrarse y la persona ya cambió el formulario: los errores de aquel
      // apuntarían a valores que ya no están en pantalla. Como si no estuviera: se envía una vez lo que hay ahora.
      if (v.ok && v.suceso) {
        // Lo que se cambió en el formulario después de la falla no está en el alta que quedó: se avisa y no se informa.
        const cambiosPerdidos = !mismoCuerpo(cuerpo, sinConfirmar.cuerpo);
        setSinConfirmar(null);
        await mostrarRegistrado(v.suceso, informar && !cambiosPerdidos, {
          yaRegistrado: true,
          cambiosPerdidos,
          informeOmitido: informar && cambiosPerdidos,
        });
        return;
      }
      // No estaba: se reenvía una sola vez, con lo que el formulario tiene ahora. El mensaje y su botón siguen a la
      // vista (y con el foco, si vino de ahí) hasta que el reenvío responda.
      setFase("reenviando");
    } else {
      setProblema(null);
    }
    // El primer envío de ESTE cuerpo: si es el mismo que ya falló, se sigue midiendo desde aquel; si el formulario
    // cambió, el cuerpo nuevo se envía recién ahora y su ventana de verificación arranca acá (no antes, o coincidiría
    // un alta idéntica registrada entre los dos envíos).
    const inicio = sinConfirmar && mismoCuerpo(cuerpo, sinConfirmar.cuerpo) ? sinConfirmar.inicio : monotonico();
    const r = await registrarAviso(cuerpo, cliente);
    if (!r.ok) {
      setFase("");
      setEnviando("");
      if (r.estado === 0 || r.estado >= 500) {
        // Sin respuesta no se sabe si llegó: no se afirma que no se registró (T1-327).
        setSinConfirmar({ cuerpo, informar, inicio });
        decir(
          `No se pudo confirmar si se registró. ${r.mensaje} Tus datos siguen acá. «Verificar y reenviar» primero ` +
            "busca si quedó registrado y solo lo reenvía si no está.",
          { enfocar: true, verificar: true },
        );
        return;
      }
      // Un 4xx es una respuesta: el alta no se registró.
      setSinConfirmar(null);
      if (r.estado !== 401 && r.estado !== 403) {
        mostrarRechazo(r.problema);
      } else {
        decir(`No se registró. ${r.mensaje} Tus datos siguen acá.`, { enfocar: true });
      }
      return;
    }
    setSinConfirmar(null);
    await mostrarRegistrado(r.suceso, informar, ALTA_RESPONDIDA);
  };

  /** El paso a «informado» del suceso ya registrado; si falla, queda registrado y se dice por qué. */
  const informarRegistrado = async (actual: Registro): Promise<Registro> => {
    const r = await informarAviso(actual.suceso.id, actual.suceso.version, cliente);
    if (r.ok) return { ...actual, suceso: r.suceso, falla: null, conflicto: null, informando: false };
    return { ...actual, falla: fallaAlInformar(r.estado, r.mensaje, r.problema), conflicto: null, informando: false };
  };

  /**
   * «Reintentar» relee primero el suceso: si ya pasó a informado (el intento anterior llegó aunque no hubo respuesta)
   * no reenvía nada; si otra persona lo cambió, muestra el conflicto; solo si sigue como se vio, lo informa. Tras un
   * 409, la API ya rechazó esa versión: si la relectura trae la misma, muestra el conflicto y no la reenvía (T1-327).
   */
  const reintentarInforme = async () => {
    if (!registro) return;
    setRegistro({ ...registro, informando: true });
    const intento = registro.intento + 1;
    const releido = await releerSuceso(registro.suceso.id, cliente);
    if (!releido.ok) {
      const falla = fallaAlInformar(releido.estado, releido.mensaje, releido.problema);
      setRegistro({ ...registro, falla, informando: false, intento });
      return;
    }
    const paso = despuesDeReleer(registro.suceso, releido.suceso);
    const rechazada = registro.falla?.tipo === "conflicto";
    if (paso === "informar" && !rechazada) {
      setRegistro({ ...(await informarRegistrado({ ...registro, suceso: releido.suceso })), intento });
    } else {
      const conflicto = paso === "cambio" ? "cambio" : paso === "informar" ? "misma-version" : null;
      setRegistro({ ...registro, suceso: releido.suceso, falla: null, conflicto, informando: false, intento });
    }
  };

  const otro = () => {
    setDatos({ ...inicial(), linea: datos.linea, ramal: datos.ramal });
    setFaltas({});
    setProblema(null);
    setSinConfirmar(null);
    setFase("");
    setRegistro(null);
    setFoco("inicio");
  };

  if (registro) {
    return (
      <Resultado
        registro={registro}
        lineas={lineas}
        alReintentar={() => void reintentarInforme()}
        alCargarOtro={otro}
      />
    );
  }

  const linea = lineas.find((l) => l.codigo === datos.linea);
  const once = estadoDeLosOnce(datos);
  const faltan = once.filter((d) => d.estado === "falta").length;
  const categorias = categoriasDe(datos.clase);
  const subtipos = subtiposDe(datos.clase, datos.categoria);
  const gravedades = gravedadesDe(datos.clase);
  const gravedad = gravedades.find((g) => g.valor === datos.gravedad);

  const ahora = (campo: "horaSuceso" | "horaConocimiento") => cambiar(campo, horaLocalOficial(reloj()));

  const noAplica = (dato: DatoMinimoId) => {
    const marcado = datos.noAplica[dato] !== undefined;
    const nombre = DATOS_MINIMOS.find((d) => d.id === dato)?.nombre ?? dato;
    return (
      <div className="sucesos-no-aplica">
        <Casilla
          etiqueta="No aplica"
          aria-label={`«${nombre}» no aplica`}
          name={`noAplica-${dato}`}
          checked={marcado}
          onChange={(e) => marcarNoAplica(dato, e.target.checked)}
        />
        {marcado && (
          <CampoDeTextoLargo
            etiqueta="Por qué no aplica"
            id={ID(campoDeFundamento(dato))}
            name={campoDeFundamento(dato)}
            rows={2}
            maxLength={2000}
            value={datos.noAplica[dato] ?? ""}
            error={faltas[campoDeFundamento(dato)]}
            onChange={(e) => {
              const fundamento = e.target.value;
              setDatos((d) => ({ ...d, noAplica: { ...d.noAplica, [dato]: fundamento } }));
            }}
          />
        )}
      </div>
    );
  };

  const texto = (campo: keyof Formulario, etiqueta: string, extra: Partial<Parameters<typeof Campo>[0]> = {}) => (
    <Campo
      etiqueta={etiqueta}
      id={ID(campo)}
      name={campo}
      autoComplete="off"
      maxLength={200}
      value={datos[campo] as string}
      error={faltas[campo]}
      onChange={(e) => cambiar(campo, e.target.value as never)}
      {...extra}
    />
  );

  const cantidad = (campo: "fatales" | "heridosGraves" | "heridosLeves", etiqueta: string) =>
    texto(campo, etiqueta, { inputMode: "numeric", pattern: "[0-9]*", placeholder: "0", maxLength: 4 });

  const dato = (id: DatoMinimoId, children: ReactNode) => {
    const d = DATOS_MINIMOS.find((x) => x.id === id);
    return (
      <div className="sucesos-dato">
        <fieldset className="sucesos-dato__grupo">
          <legend className="sucesos-dato__titulo">
            <span className="sucesos-dato__numero mono">{d?.n}</span> {d?.nombre}
          </legend>
          <div className="sucesos-pila">
            <div className="sucesos-grilla">{children}</div>
            {d?.admiteNoAplica && noAplica(id)}
          </div>
        </fieldset>
      </div>
    );
  };

  return (
    <form
      ref={formulario}
      className="sucesos-aviso"
      noValidate
      aria-label="Aviso inicial"
      aria-describedby={problema ? idProblema : undefined}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void enviar(false);
      }}
    >
      {problema && (
        <MensajeDelFormulario
          key={problema.n}
          id={idProblema}
          enfocar={problema.enfocar}
          texto={problema.texto}
          ref={avisoDelProblema}
        >
          {problema.verificar && sinConfirmar && (
            <BotonOcupable
              ocupado={enviando !== ""}
              icono={<IconoDeReintentar />}
              alPulsar={() => void enviar(sinConfirmar.informar, { desdeElAviso: true })}
            >
              Verificar y reenviar
            </BotonOcupable>
          )}
        </MensajeDelFormulario>
      )}
      <div className="sucesos-aviso__campos">
        <Panel titulo="Lugar y hora" detalle="Datos 1 y 5: sin ellos no hay alta">
          <div className="sucesos-pila">
            <div className="sucesos-grilla">
              <CampoDeSeleccion
                etiqueta="Línea"
                id={ID("linea")}
                name="linea"
                opciones={lineas.map((l) => ({ valor: l.codigo, texto: l.nombre }))}
                vacia={lineas.length > 1 ? "Elegí la línea" : undefined}
                value={datos.linea}
                error={faltas.linea}
                onChange={(e) => cambiarLinea(e.target.value)}
              />
              <CampoDeSeleccion
                etiqueta="Ramal"
                id={ID("ramal")}
                name="ramal"
                opciones={(linea?.ramales ?? []).map((r) => ({ valor: r.id, texto: r.nombre }))}
                vacia={linea ? "Elegí el ramal" : "Primero elegí la línea"}
                disabled={!linea}
                value={datos.ramal}
                error={faltas.ramal}
                onChange={(e) => cambiar("ramal", e.target.value)}
              />
              {texto("km", "Km", {
                km: true,
                inputMode: "decimal",
                maxLength: 12,
                ayuda: "Con hasta tres decimales, como 12,400.",
              })}
            </div>
            <div className="sucesos-grilla sucesos-grilla--horas">
              <div className="sucesos-hora">
                {texto("horaSuceso", "Fecha y hora del suceso", {
                  type: "datetime-local",
                  ayuda: "Hora oficial de Argentina (UTC−3).",
                })}
                <Boton
                  tamano="chico"
                  variante="fantasma"
                  aria-label="Ahora en la hora del suceso"
                  onClick={() => ahora("horaSuceso")}
                >
                  Ahora
                </Boton>
              </div>
              <div className="sucesos-hora">
                {texto("horaConocimiento", "Hora de conocimiento", {
                  type: "datetime-local",
                  ayuda: "Cuándo lo supo el centro de control, en hora oficial: los plazos corren desde acá.",
                })}
                <Boton
                  tamano="chico"
                  variante="fantasma"
                  aria-label="Ahora en la hora de conocimiento"
                  onClick={() => ahora("horaConocimiento")}
                >
                  Ahora
                </Boton>
              </div>
            </div>
          </div>
        </Panel>

        <Panel titulo="Clasificación" detalle="Técnico 2.1.1.1 y 2.1.1.9; SO-001 III">
          <div className="sucesos-pila">
            <div className="sucesos-grilla">
              <CampoDeSeleccion
                etiqueta="Clase"
                id={ID("clase")}
                name="clase"
                opciones={CLASES}
                vacia="Elegí la clase"
                value={datos.clase}
                error={faltas.clase}
                onChange={(e) => cambiarClase(e.target.value as "" | Clase)}
              />
              {datos.clase === "accidente" && (
                <CampoDeSeleccion
                  etiqueta="Tipo de accidente"
                  id={ID("categoria")}
                  name="categoria"
                  opciones={categorias}
                  vacia="Elegí el tipo"
                  value={datos.categoria}
                  error={faltas.categoria}
                  onChange={(e) => setDatos((d) => ({ ...d, categoria: e.target.value, subtipo: "" }))}
                />
              )}
              {subtipos.length > 0 && (
                <CampoDeSeleccion
                  etiqueta="Subtipo"
                  id={ID("subtipo")}
                  name="subtipo"
                  opciones={subtipos}
                  vacia="Sin subtipo"
                  value={datos.subtipo}
                  error={faltas.subtipo}
                  onChange={(e) => cambiar("subtipo", e.target.value)}
                />
              )}
            </div>
            <fieldset className="sucesos-grupo">
              <legend className="campo__etiqueta">Personas afectadas</legend>
              <div className="sucesos-grilla sucesos-grilla--cantidades">
                {cantidad("fatales", "Víctimas fatales")}
                {cantidad("heridosGraves", "Heridos graves")}
                {cantidad("heridosLeves", "Heridos leves")}
              </div>
            </fieldset>
            <div className="sucesos-grilla">
              <CampoDeSeleccion
                etiqueta="Gravedad"
                id={ID("gravedad")}
                name="gravedad"
                opciones={gravedades}
                vacia={datos.clase ? "Elegí la gravedad" : "Primero elegí la clase"}
                disabled={!datos.clase}
                value={datos.gravedad}
                error={faltas.gravedad}
                ayuda={gravedad?.detalle}
                onChange={(e) => cambiar("gravedad", e.target.value)}
              />
            </div>
            <div className="sucesos-casillas">
              <Casilla
                etiqueta="Interrumpe la circulación"
                id={ID("interrumpe")}
                name="interrumpe"
                checked={datos.interrumpe}
                onChange={(e) => cambiar("interrumpe", e.target.checked)}
              />
              <Casilla
                etiqueta="Incendio"
                id={ID("incendio")}
                name="incendio"
                checked={datos.incendio}
                onChange={(e) => cambiar("incendio", e.target.checked)}
              />
              <Casilla
                etiqueta="Derrame"
                id={ID("derrame")}
                name="derrame"
                checked={datos.derrame}
                onChange={(e) => cambiar("derrame", e.target.checked)}
              />
              <Casilla
                etiqueta="Daño ambiental"
                id={ID("danoAmbiental")}
                name="danoAmbiental"
                checked={datos.danoAmbiental}
                onChange={(e) => cambiar("danoAmbiental", e.target.checked)}
              />
            </div>
          </div>
        </Panel>

        <Panel titulo="Los once datos del aviso" detalle="SO-PE-001 V.1.1.1">
          <div className="sucesos-datos">
            {dato(
              "tren",
              <>
                {texto("tren", "Tren")}
                {texto("locomotora", "Locomotora")}
              </>,
            )}
            {dato(
              "conductor",
              <>
                {texto("conductor", "Conductor", { ayuda: "Nombre o legajo. Dato reservado: no se publica." })}
                {texto("jefeTren", "Jefe de tren", { ayuda: "Nombre o legajo. Dato reservado." })}
              </>,
            )}
            {dato(
              "origen_destino",
              <>
                {texto("origen", "Origen")}
                {texto("destino", "Destino")}
              </>,
            )}
            {dato(
              "via_principal",
              <CampoSiNo
                etiqueta="¿Afecta la vía principal?"
                id={ID("afectaViaPrincipal")}
                name="afectaViaPrincipal"
                valor={datos.afectaViaPrincipal}
                error={faltas.afectaViaPrincipal}
                alCambiar={(v) => cambiar("afectaViaPrincipal", v)}
              />,
            )}
            {dato(
              "magnitud",
              <CampoDeTextoLargo
                etiqueta="Vagones afectados y su posición"
                id={ID("magnitud")}
                name="magnitud"
                rows={3}
                maxLength={4000}
                ayuda="Por ejemplo: vagones 4 y 5 descarrilados, en posición 12 y 13."
                value={datos.magnitud}
                error={faltas.magnitud}
                onChange={(e) => cambiar("magnitud", e.target.value)}
              />,
            )}
            {dato(
              "danos_via",
              texto("danosViaM", "Metros de vía dañada", {
                inputMode: "decimal",
                maxLength: 10,
                ayuda: "Cero si no hay daños en la vía.",
              }),
            )}
            {dato("clima", texto("clima", "Estado del tiempo"))}
            {dato(
              "acceso_vehicular",
              <CampoSiNo
                etiqueta="¿Hay acceso vehicular al lugar?"
                id={ID("accesoVehicular")}
                name="accesoVehicular"
                valor={datos.accesoVehicular}
                error={faltas.accesoVehicular}
                alCambiar={(v) => cambiar("accesoVehicular", v)}
              />,
            )}
            {dato(
              "otros_datos",
              <CampoDeTextoLargo
                etiqueta="Otra información útil"
                id={ID("otrosDatos")}
                name="otrosDatos"
                rows={3}
                maxLength={4000}
                value={datos.otrosDatos}
                error={faltas.otrosDatos}
                onChange={(e) => cambiar("otrosDatos", e.target.value)}
              />,
            )}
          </div>
        </Panel>
      </div>

      <aside className="sucesos-aviso__lista" aria-labelledby={`${idProblema}-once`}>
        <h2 className="sucesos-lista__titulo" id={`${idProblema}-once`}>
          Estado de los once
        </h2>
        <p className="sucesos-lista__resumen" role="status">
          {faltan === 0
            ? "Están los once: se puede informar."
            : faltan === 1
              ? "Falta 1 dato para informar."
              : `Faltan ${faltan} datos para informar.`}
        </p>
        <ol className="sucesos-lista">
          {once.map((d) => (
            <li key={d.id} className={`sucesos-lista__item sucesos-lista__item--${d.estado}`}>
              <a href={`#${ID(CAMPO_DEL_DATO[d.id])}`} className="sucesos-lista__enlace">
                <span className="sucesos-lista__numero mono">{d.n}</span>
                <span className="sucesos-lista__nombre">{d.nombre}</span>
              </a>
              <EstadoDelDatoInsignia estado={d.estado} />
            </li>
          ))}
        </ol>
      </aside>

      <div className="sucesos-aviso__acciones">
        {/* El estado del reenvío de un alta sin confirmar (T1-327). Se anuncia como región viva y, si el reenvío se pidió
            desde estos botones (que quedan deshabilitados), recibe el foco: por eso se ve y se nombra por su texto. */}
        <p
          className={fase ? "sucesos-aviso__estado" : "oculto-visual"}
          role="status"
          id={`${idProblema}-estado`}
          aria-labelledby={`${idProblema}-estado`}
          ref={mensajeDeEstado}
          tabIndex={-1}
        >
          {TEXTO_DE_LA_FASE[fase]}
        </p>
        <Boton
          variante="primario"
          cargando={enviando === "informar"}
          disabled={enviando !== ""}
          onClick={() => void enviar(true)}
        >
          Registrar e informar
        </Boton>
        <Boton type="submit" cargando={enviando === "registrar"} disabled={enviando !== ""}>
          Registrar sin informar
        </Boton>
      </div>
    </form>
  );
}

/**
 * El mensaje del formulario tras un envío que no avanzó (T1-327, WCAG 4.1.3 y 2.4.3). Si recibe el foco (`enfocar`),
 * es una sección nombrada por su texto (`aria-labelledby`): el lector la lee por el foco, con nombre, y no es
 * `role="alert"` (un solo anuncio). Si el foco va a un campo, es `role="alert"`.
 */
function MensajeDelFormulario({
  id,
  enfocar,
  texto,
  ref,
  children,
}: {
  id: string;
  enfocar: boolean;
  texto: string;
  ref: Ref<HTMLElement>;
  children: ReactNode;
}) {
  const idDelTexto = `${id}-texto`;
  const contenido = (
    <>
      <p id={idDelTexto}>{texto}</p>
      {children}
    </>
  );
  return enfocar ? (
    <section className="sucesos-aviso__problema" id={id} aria-labelledby={idDelTexto} ref={ref} tabIndex={-1}>
      {contenido}
    </section>
  ) : (
    <div className="sucesos-aviso__problema" id={id} role="alert" ref={ref as Ref<HTMLDivElement>} tabIndex={-1}>
      {contenido}
    </div>
  );
}

const TEXTO_DEL_ESTADO: Record<EstadoDelDato, { texto: string; tono: "exito" | "info" | "alerta" }> = {
  completo: { texto: "Completo", tono: "exito" },
  "no-aplica": { texto: "No aplica", tono: "info" },
  falta: { texto: "Falta", tono: "alerta" },
};

function EstadoDelDatoInsignia({ estado }: { estado: EstadoDelDato }) {
  const { texto, tono } = TEXTO_DEL_ESTADO[estado];
  return (
    <Insignia tono={tono} punto>
      {texto}
    </Insignia>
  );
}

function Resultado({
  registro,
  lineas,
  alReintentar,
  alCargarOtro,
}: {
  registro: Registro;
  lineas: Lineas;
  alReintentar: () => void;
  alCargarOtro: () => void;
}) {
  const {
    suceso,
    quiereInformar,
    falla,
    conflicto,
    informando,
    intento,
    yaRegistrado,
    cambiosPerdidos,
    informeOmitido,
  } = registro;
  const titulo = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const ids = {
    numero: `${id}-numero`,
    valor: `${id}-valor`,
    fuera: `${id}-fuera`,
    yaRegistrado: `${id}-ya-registrado`,
    cambios: `${id}-cambios`,
  };
  const aviso = useRef<HTMLElement>(null);
  const informado = suceso.estado === "informado";
  const conAviso = quiereInformar && !informado && (falla !== null || conflicto !== null);
  // WCAG 2.4.3: al llegar o tras un reintento, el foco va al aviso de la falla si quedó uno y, si no, al título. El
  // aviso se lee por el foco y no lleva `role="alert"`: un solo anuncio por falla (T1-327, WCAG 4.1.3). Mientras
  // verifica, «Reintentar» sigue enfocable (`aria-disabled`, no `disabled`), así el foco no cae en el body; el estado
  // se anuncia en la región viva de abajo.
  // biome-ignore lint/correctness/useExhaustiveDependencies: el foco se mueve al llegar y tras cada reintento (`intento`).
  useEffect(() => {
    (conAviso ? aviso : titulo).current?.focus();
  }, [intento, informado]);
  const faltantes = suceso.datosFaltantes
    .map((dato) => DATOS_MINIMOS.find((d) => d.id === dato)?.nombre)
    .filter((n): n is string => Boolean(n));
  // T1-327: la región y su título (que recibe el foco) se describen con el número y el motivo de lo que se muestra
  // (fuera de la concesión, el alta que sí había llegado, los cambios que no se guardaron), así el lector los lee.
  const describe = [
    ids.numero,
    ids.valor,
    suceso.fueraDeLaConcesion && ids.fuera,
    yaRegistrado && ids.yaRegistrado,
    cambiosPerdidos && ids.cambios,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <section className="sucesos-resultado" aria-labelledby="sucesos-resultado-titulo" aria-describedby={describe}>
      <h2
        className="sucesos-resultado__titulo"
        id="sucesos-resultado-titulo"
        ref={titulo}
        tabIndex={-1}
        aria-describedby={describe}
      >
        {informado ? "Suceso registrado e informado" : "Suceso registrado"}
      </h2>
      <dl className="sucesos-resultado__datos">
        <div>
          <dt id={ids.numero}>Número</dt>
          <dd className="mono" id={ids.valor}>
            {suceso.numero}
          </dd>
        </div>
        <div>
          <dt>Ubicación</dt>
          <dd>
            {nombreDelRamal(lineas, suceso.ramal)}, km <span className="mono">{formatearKm(suceso.km)}</span>
          </dd>
        </div>
        <div>
          <dt>Estado</dt>
          <dd>
            <Insignia tono={informado ? "exito" : "atencion"} punto>
              {informado ? "Informado" : "Registrado"}
            </Insignia>
          </dd>
        </div>
      </dl>
      {suceso.fueraDeLaConcesion && (
        <p className="sucesos-resultado__nota" id={ids.fuera}>
          La ubicación cae fuera de la concesión: quedó registrado y marcado para revisarlo.
        </p>
      )}
      {yaRegistrado && (
        <p className="sucesos-resultado__nota" id={ids.yaRegistrado}>
          El alta anterior sí había llegado: no se volvió a enviar. Este es el suceso que quedó registrado.
        </p>
      )}
      {cambiosPerdidos && (
        <p className="sucesos-resultado__nota sucesos-resultado__nota--perdidos" id={ids.cambios}>
          Los cambios que hiciste después de la falla no se guardaron: el suceso quedó como se envió la primera vez
          {informeOmitido ? " y no se pidió informarlo" : ""}. Revisalo y cargalos de nuevo.{" "}
          <a className="sucesos-enlace" href={`${RAIZ_DEL_MODULO}/${encodeURIComponent(suceso.id)}`}>
            Editar el suceso {suceso.numero}
          </a>
        </p>
      )}
      {conAviso && (
        // El aviso que recibe el foco es una sección con nombre propio y sin role=alert adentro: se lee por el foco
        // (T1-327). Por eso no usa `EstadoError` de @crm/ui, que es role=alert.
        <section
          className="sucesos-resultado__aviso estado estado--error"
          ref={aviso}
          tabIndex={-1}
          aria-label={tituloDeLaFalla(falla)}
        >
          <FallaDelInforme
            suceso={suceso}
            falla={falla}
            conflicto={conflicto}
            alReintentar={alReintentar}
            informando={informando}
          />
        </section>
      )}
      <p className="oculto-visual" role="status">
        {informando ? "Reintentando…" : ""}
      </p>
      {!informado && faltantes.length > 0 && (
        <div className="sucesos-resultado__faltantes">
          <p>Para informarlo faltan {faltantes.length === 1 ? "1 dato" : `${faltantes.length} datos`} de los once:</p>
          <ul>
            {faltantes.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="sucesos-aviso__acciones">
        <Boton variante={informado ? "primario" : "secundario"} onClick={alCargarOtro}>
          Cargar otro aviso
        </Boton>
        <a className="sucesos-enlace" href={`${RAIZ_DEL_MODULO}/${encodeURIComponent(suceso.id)}`}>
          Ver el detalle del suceso
        </a>
      </div>
    </section>
  );
}

const conPunto = (texto: string) => (texto.endsWith(".") ? texto : `${texto}.`);

/** El título del aviso de la falla, que también nombra a la sección que recibe el foco. */
const tituloDeLaFalla = (falla: FallaAlInformar | null) =>
  falla?.tipo === "sin-confirmar" ? "No se pudo confirmar si pasó a informado" : "No pasó a informado";

/** La flecha circular de «Reintentar», dibujada en línea como la de `EstadoError` (decorativa). */
function IconoDeReintentar() {
  return (
    <svg className="sucesos-icono" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
    </svg>
  );
}

/** El triángulo de alerta del aviso, dibujado en línea como el de `EstadoError` (decorativo). */
function IconoDeAlerta() {
  return (
    <svg className="lucide sucesos-icono" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </svg>
  );
}

/**
 * Un botón que no pierde el foco mientras trabaja (WCAG 2.4.3): ocupado, queda `aria-disabled` y `aria-busy` en vez
 * de `disabled` e ignora los clics. Es un `button` con las clases de `Boton`, porque el `cargando` de `Boton` lo
 * deshabilitaría (y el foco caería en el body) y `Boton` no deja poner `aria-busy` sin `cargando`. Lo usan
 * «Reintentar» del informe y «Verificar y reenviar» del alta sin confirmar (T1-327).
 */
function BotonOcupable({
  ocupado,
  icono,
  alPulsar,
  children,
}: {
  ocupado: boolean;
  icono: ReactNode;
  alPulsar: () => void;
  children: ReactNode;
}) {
  // No usa `Boton cargando`: un botón `disabled` pierde el foco (WCAG 2.4.3). Se ve igual de atenuado por
  // `.sucesos-reintentar[aria-disabled="true"]` en sucesos.css.
  return (
    <button
      type="button"
      className={`${clasesDeBoton()} sucesos-reintentar`}
      aria-disabled={ocupado || undefined}
      aria-busy={ocupado || undefined}
      onClick={() => {
        if (!ocupado) alPulsar();
      }}
    >
      {ocupado ? <GiroDeCarga /> : icono}
      {children}
    </button>
  );
}

/**
 * El contenido del aviso de la falla, con la forma de `EstadoError` de @crm/ui (sus clases `estado__*`) pero sin su
 * `role="alert"`: el aviso recibe el foco y se lee por él (T1-327).
 */
function AvisoDeFalla({ titulo, accion, children }: { titulo: string; accion: ReactNode; children: ReactNode }) {
  return (
    <>
      <span className="estado__icono" aria-hidden="true">
        <IconoDeAlerta />
      </span>
      <p className="estado__titulo">{titulo}</p>
      <p className="estado__texto">{children}</p>
      <div className="estado__accion">{accion}</div>
    </>
  );
}

/**
 * Por qué no pasó a informado y qué se puede hacer (T1-105). Solo se ofrece «Reintentar» cuando reenviar puede servir:
 * tras un 409 (relee antes) o cuando no se pudo confirmar (verifica antes). Un 422, un rechazo o un cambio de otra
 * persona no se arreglan reenviando: se muestran y se lleva al suceso.
 */
function FallaDelInforme({
  suceso,
  falla,
  conflicto,
  alReintentar,
  informando,
}: {
  suceso: SucesoRegistrado;
  falla: FallaAlInformar | null;
  conflicto: Conflicto | null;
  alReintentar: () => void;
  informando: boolean;
}) {
  const titulo = tituloDeLaFalla(falla);
  const verSuceso = (
    <a className="sucesos-enlace" href={`${RAIZ_DEL_MODULO}/${encodeURIComponent(suceso.id)}`}>
      Ver el suceso
    </a>
  );
  const reintentar = (
    <BotonOcupable ocupado={informando} icono={<IconoDeReintentar />} alPulsar={alReintentar}>
      Reintentar
    </BotonOcupable>
  );
  if (!falla && conflicto === "misma-version") {
    return (
      <AvisoDeFalla titulo={titulo} accion={verSuceso}>
        La API rechazó la versión {suceso.version} del suceso {suceso.numero} al informarlo y, al releerlo, sigue en esa
        versión: no se volvió a pedir. Revisá el suceso antes de informarlo.
      </AvisoDeFalla>
    );
  }
  if (!falla) {
    return (
      <AvisoDeFalla titulo={titulo} accion={verSuceso}>
        Otra persona cambió el suceso {suceso.numero} mientras lo informabas: no se reenvió el pedido. Revisá los
        cambios antes de informarlo.
      </AvisoDeFalla>
    );
  }
  if (falla.tipo === "sin-confirmar") {
    return (
      <AvisoDeFalla titulo={titulo} accion={reintentar}>
        Quedó registrado con el número {suceso.numero}. {falla.mensaje} Puede que haya pasado a informado igual:
        «Reintentar» primero lo verifica y solo lo vuelve a pedir si sigue registrado.
      </AvisoDeFalla>
    );
  }
  if (falla.tipo === "conflicto") {
    return (
      <AvisoDeFalla titulo={titulo} accion={reintentar}>
        Quedó registrado con el número {suceso.numero}, pero la API no lo pasó a informado: {conPunto(falla.mensaje)}{" "}
        «Reintentar» vuelve a leer el suceso y muestra el conflicto: no reenvía la versión que la API rechazó.
      </AvisoDeFalla>
    );
  }
  return (
    <AvisoDeFalla titulo={titulo} accion={verSuceso}>
      Quedó registrado con el número {suceso.numero}, pero la API no lo pasó a informado: {falla.mensaje}
    </AvisoDeFalla>
  );
}
