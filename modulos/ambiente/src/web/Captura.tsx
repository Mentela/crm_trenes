// Captura de campo de un punto o un pasivo de la línea de base (REQ-AMB-001 y REQ-AMB-002; contrato 19.4.1 a 19.4.3;
// circular 5, consulta 68), pensada para el teléfono en la vía. Cada foto queda fijada al adjuntarla con la hora y la
// posición del archivo o del dispositivo; el alta va a la API si hay señal y, si no, a la cola sin conexión de
// @crm/ui, que la envía una sola vez al volver. La línea y el ramal salen del alcance del login; la API vuelve a
// autorizar cada alta (contrato 7.2.10.2).
import {
  Boton,
  Campo,
  type ColaSinConexion,
  clasesDeBoton,
  type EntradaDeCola,
  EstadoVacio,
  enviarOEncolar,
  fechaHoraOficialCorta,
  Panel,
  type PropsDePagina,
  useAlcancePermitido,
  useUsuario,
} from "@crm/ui";
import { type FormEvent, type MouseEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { TIPOS_DE_PASIVO } from "../dominio/catalogos.ts";
import { AYUDA_SIN_PERSONAS } from "../dominio/textosEnLaAuditoria.ts";
import { mensajeDeError } from "./api.ts";
import { colaDeCampo } from "./cola.ts";
import {
  CampoDeSeleccion,
  CampoDeTextoLargo,
  Encabezado,
  PARAMETRO_CORREGIR,
  Pendientes,
  rutaDe,
  useAlcanceDeLaVista,
  useEnvioAlVolver,
} from "./comun.tsx";
import {
  capturaDeFoto,
  entradasDeLaLineaDeBase,
  escrituraDePasivo,
  escrituraDePunto,
  type Faltas,
  type FormularioDePasivo,
  type FormularioDePunto,
  type FotoCapturada,
  faltasDeProblema,
  formularioDeEntrada,
  fotoCapturada,
  hoyEnArgentina,
  MAXIMO_DE_FOTOS,
  motivoLegible,
  NOMBRE_DE_TIPO_DE_PASIVO,
  type Posicion,
  RUTA_DE_PASIVOS,
  RUTA_DE_PUNTOS,
  segunElAlcance,
  TIPOS_DE_FOTO,
  ubicacionesPermitidas,
  validarPasivo,
  validarPunto,
} from "./modelo.ts";

/** Lo que la captura le pide al teléfono: dónde está y qué hora es. Los tests lo reemplazan. */
export type Dispositivo = { posicion: () => Promise<Posicion | null>; ahora: () => Date };

const ESPERA_DE_POSICION_MS = 15_000;

/** El GPS del teléfono, si lo hay y el usuario lo permite; si no, `null` y la posición tiene que venir en el EXIF. */
export const dispositivoDelNavegador: Dispositivo = {
  ahora: () => new Date(),
  posicion: () =>
    new Promise((resolver) => {
      const gps = globalThis.navigator?.geolocation;
      if (!gps) {
        resolver(null);
        return;
      }
      gps.getCurrentPosition(
        (p) => resolver({ lat: p.coords.latitude, lon: p.coords.longitude }),
        () => resolver(null),
        { enableHighAccuracy: true, timeout: ESPERA_DE_POSICION_MS, maximumAge: 60_000 },
      );
    }),
};

export type Clase = "punto" | "pasivo";

type Props = PropsDePagina & { clase: Clase; cola?: ColaSinConexion; dispositivo?: Dispositivo };

type Formulario = FormularioDePunto & FormularioDePasivo;

const VACIO: Formulario = {
  linea: "",
  ramal: "",
  relevadoEl: "",
  km: "",
  kmInicio: "",
  kmFin: "",
  tipo: "",
  descripcion: "",
  extensionEstimadaM: "",
};

type Cargado = { datos: Formulario; fotos: readonly FotoCapturada[] };

/**
 * Abrir un rechazado recarga la página y se lleva lo que no se guardó: qué se le pregunta antes a la persona, o `null` si
 * no hay nada que perder. Una foto sacada otra vez lleva otra hora (contrato 19.4.1: vale la de la toma). Las fotos del que
 * se está corrigiendo siguen en el teléfono y no cuentan.
 */
function preguntaAlAbrirOtro(cual: string, ahora: Cargado, alEmpezar: Cargado, leyendoFotos: boolean): string | null {
  const fotosNuevas = leyendoFotos || ahora.fotos.some((f) => !alEmpezar.fotos.some((g) => g.id === f.id));
  const cambio =
    ahora.fotos.length !== alEmpezar.fotos.length ||
    (Object.keys(VACIO) as (keyof Formulario)[]).some((campo) => ahora.datos[campo] !== alEmpezar.datos[campo]);
  if (!fotosNuevas && !cambio) return null;
  const seLleva = fotosNuevas
    ? "se pierden los datos y las fotos que cargaste, y al sacarlas de nuevo cambia su hora"
    : "se pierden los datos que cargaste";
  return `Hay una captura sin guardar. Si abrís «${cual}», ${seLleva}. ¿Abrirlo igual?`;
}

const TEXTOS = {
  punto: {
    titulo: "Capturar punto",
    que: "Punto",
    guardar: "Guardar punto",
    registrado: "Punto registrado en la línea de base.",
  },
  pasivo: {
    titulo: "Capturar pasivo",
    que: "Pasivo",
    guardar: "Guardar pasivo",
    registrado: "Pasivo registrado en la línea de base.",
  },
} as const;

/** Orden en que se recorren los campos: el foco va al primero con una falta. */
const ORDEN_DE_CAMPOS = [
  "linea",
  "ramal",
  "km",
  "kmInicio",
  "kmFin",
  "relevadoEl",
  "tipo",
  "extensionEstimadaM",
  "descripcion",
  "fotos",
] as const;

const VALIDAR = { punto: validarPunto, pasivo: validarPasivo } as const;
const RUTA = { punto: RUTA_DE_PUNTOS, pasivo: RUTA_DE_PASIVOS } as const;

const OPCIONES_DE_TIPO = TIPOS_DE_PASIVO.map((t) => ({ valor: t, texto: NOMBRE_DE_TIPO_DE_PASIVO[t] }));

function leerArchivo(archivo: File): Promise<Uint8Array> {
  return new Promise((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onload = () => resolver(new Uint8Array(lector.result as ArrayBuffer));
    lector.onerror = () => rechazar(lector.error ?? new Error("no se pudo leer la foto"));
    lector.readAsArrayBuffer(archivo);
  });
}

/** Solo se previsualiza lo que es una foto de la línea de base (JPEG o PNG); el resto se rechaza al guardar. */
const esFoto = (foto: FotoCapturada) => (TIPOS_DE_FOTO as readonly string[]).includes(foto.tipo);

const coordenada = (n: number) => n.toFixed(5).replace(".", ",");
const DE = { archivo: "de la foto", dispositivo: "del teléfono" } as const;

function FotoDeLaLista({ foto, numero, alQuitar }: { foto: FotoCapturada; numero: number; alQuitar: () => void }) {
  const captura = capturaDeFoto(foto);
  return (
    <li className="ambiente-foto">
      {esFoto(foto) ? (
        <img
          className="ambiente-foto__miniatura"
          src={`data:${foto.tipo};base64,${foto.contenido}`}
          alt={`Foto ${numero}: ${foto.nombre}`}
        />
      ) : (
        <span className="ambiente-foto__miniatura" aria-hidden="true" />
      )}
      <div className="ambiente-foto__datos">
        <span className="ambiente-foto__nombre">{foto.nombre}</span>
        {captura.tomadaEn && captura.posicion && captura.origenFecha && captura.origenPosicion ? (
          <>
            <span>
              Tomada el <span className="mono">{fechaHoraOficialCorta(captura.tomadaEn)}</span> · hora{" "}
              {DE[captura.origenFecha]}
            </span>
            <span>
              En{" "}
              <span className="mono">
                {coordenada(captura.posicion.lat)}; {coordenada(captura.posicion.lon)}
              </span>{" "}
              · posición {DE[captura.origenPosicion]}
            </span>
          </>
        ) : (
          captura.errores.map((e) => (
            <span key={e} className="ambiente-foto__falta">
              {e}
            </span>
          ))
        )}
      </div>
      <Boton tamano="chico" variante="fantasma" onClick={alQuitar} aria-label={`Quitar ${foto.nombre}`}>
        Quitar
      </Boton>
    </li>
  );
}

export function Captura({ clase, cola: colaRecibida, dispositivo = dispositivoDelNavegador }: Props) {
  const cola = useMemo(() => colaRecibida ?? colaDeCampo(), [colaRecibida]);
  useEnvioAlVolver(cola);
  const usuario = useUsuario();
  const permitido = useAlcancePermitido();
  const vista = useAlcanceDeLaVista();
  const ubicaciones = useMemo(() => ubicacionesPermitidas(permitido), [permitido]);
  const textos = TEXTOS[clase];
  const idFotos = useId();
  const idResumen = useId();
  const formulario = useRef<HTMLFormElement>(null);

  const inicial = (): Formulario => ({
    ...VACIO,
    linea: vista.linea ?? ubicaciones.lineas[0]?.id ?? "",
    ramal: vista.ramal ?? (ubicaciones.ramales?.length === 1 ? (ubicaciones.ramales[0] ?? "") : ""),
    relevadoEl: hoyEnArgentina(dispositivo.ahora()),
  });

  const [cargados, setDatos] = useState<Formulario>(inicial);
  const [fotos, setFotos] = useState<FotoCapturada[]>([]);
  const [leyendoFotos, setLeyendoFotos] = useState(false);
  // Con qué arrancó el formulario: lo que cambió desde ahí está sin guardar y se pierde al abrir otro registro.
  const [alEmpezar, setAlEmpezar] = useState<Cargado>({ datos: cargados, fotos: [] });
  const [faltasDeLoCargado, setFaltas] = useState<Faltas>({});
  const [problema, setProblema] = useState("");
  const [resultado, setResultado] = useState("");
  const [enviando, setEnviando] = useState(false);
  // El registro rechazado que se está corrigiendo: sale de la cola recién cuando el corregido queda guardado (T1-683).
  const [corrigiendo, setCorrigiendo] = useState<EntradaDeCola | null>(null);
  // Se muestra, se controla y se manda siempre esto, también si el alcance cambia con la pantalla abierta (T1-683).
  const enAlcance = segunElAlcance(cargados, ubicaciones, { corrigiendo: corrigiendo !== null });
  const datos = enAlcance.datos;
  const faltas: Faltas = { ...faltasDeLoCargado, ...enAlcance.faltas };
  const porCorregir = useRef(new URLSearchParams(globalThis.location?.search).get(PARAMETRO_CORREGIR));

  useEffect(() => {
    const clave = porCorregir.current;
    if (!clave || !usuario) return;
    let vigente = true;
    cola.entradasDe(usuario).then(
      (entradas) => {
        if (!vigente) return;
        porCorregir.current = null;
        const entrada = entradasDeLaLineaDeBase(entradas).find(
          (e) => e.clave === clave && e.estado === "rechazado" && e.ruta === RUTA[clase],
        );
        if (!entrada) {
          setProblema("El registro que ibas a corregir ya no está en este teléfono.");
          return;
        }
        const guardado = formularioDeEntrada(entrada);
        setCorrigiendo(entrada);
        setFotos(guardado.fotos);
        const nuevos = { ...VACIO, ...guardado.datos };
        setDatos(nuevos);
        setAlEmpezar({ datos: nuevos, fotos: guardado.fotos });
        setFaltas(VALIDAR[clase](nuevos, guardado.fotos));
      },
      // La lista de pendientes ya dice que no se pudo leer la cola.
      () => {},
    );
    return () => {
      vigente = false;
    };
  }, [cola, usuario, clase]);

  if (ubicaciones.lineas.length === 0) {
    return (
      <>
        <Encabezado titulo={textos.titulo} actual={clase} bajada="Tu usuario no tiene líneas asignadas." />
        <EstadoVacio titulo="No hay dónde relevar" nivel={2}>
          Tu login no tiene ninguna línea ni ramal asignados. Pedí a quien administra los accesos que te los asigne.
        </EstadoVacio>
      </>
    );
  }

  const cambiar = (campo: keyof Formulario) => (valor: string) => {
    setDatos((d) => ({ ...d, [campo]: valor }));
    setResultado("");
  };

  const sumarFotos = async (archivos: FileList | null) => {
    if (!archivos || archivos.length === 0) return;
    setLeyendoFotos(true);
    setResultado("");
    try {
      // La posición y la hora se toman ahora, al adjuntar: son las de la captura, no las del envío.
      const posicion = await dispositivo.posicion();
      const ahora = dispositivo.ahora();
      const nuevas = await Promise.all(
        [...archivos].map(async (archivo) =>
          fotoCapturada(
            { nombre: archivo.name, tipo: archivo.type, ultimaModificacion: archivo.lastModified },
            await leerArchivo(archivo),
            { posicion, ahora, id: crypto.randomUUID() },
          ),
        ),
      );
      setFotos((f) => [...f, ...nuevas]);
      setFaltas(({ fotos: _, ...resto }) => resto);
    } catch {
      setFaltas((f) => ({ ...f, fotos: "No pudimos leer una de las fotos. Probá sacarla de nuevo." }));
    } finally {
      setLeyendoFotos(false);
    }
  };

  const enfocarPrimeraFalta = (conFaltas: Faltas) => {
    const campo = ORDEN_DE_CAMPOS.find((c) => conFaltas[c]);
    if (!campo) return;
    const elemento = formulario.current?.querySelector<HTMLElement>(`[name="${campo}"]`);
    elemento?.focus();
  };

  const guardar = async (evento: FormEvent) => {
    evento.preventDefault();
    setResultado("");
    setProblema("");
    const nuevas = VALIDAR[clase](datos, fotos);
    setFaltas(nuevas);
    if (Object.keys(nuevas).length > 0) {
      const cuantas = Object.keys(nuevas).length;
      setProblema(
        cuantas === 1
          ? "Falta corregir 1 dato antes de guardar."
          : `Faltan corregir ${cuantas} datos antes de guardar.`,
      );
      enfocarPrimeraFalta(nuevas);
      return;
    }
    const escritura = clase === "punto" ? escrituraDePunto(datos, fotos) : escrituraDePasivo(datos, fotos);
    setEnviando(true);
    try {
      const r = await enviarOEncolar(escritura, { cola, usuario });
      if (r.estado === "encolado" || r.respuesta.ok) await sacarElCorregido();
      if (r.estado === "encolado") {
        limpiar("Sin conexión: quedó guardado en el teléfono como pendiente y se envía solo cuando vuelva la señal.");
        return;
      }
      if (r.respuesta.ok) {
        limpiar(textos.registrado);
        return;
      }
      let cuerpo: Parameters<typeof faltasDeProblema>[0] = {};
      try {
        cuerpo = (await r.respuesta.json()) as typeof cuerpo;
      } catch {
        // Sin problem+json: el mensaje sale del estado.
      }
      if (r.respuesta.status >= 400 && r.respuesta.status < 500 && r.respuesta.status !== 401) {
        const deLaApi = faltasDeProblema(cuerpo);
        setFaltas(deLaApi.faltas);
        setProblema(`No se guardó. ${deLaApi.mensaje}`);
        enfocarPrimeraFalta(deLaApi.faltas);
      } else {
        setProblema(`No se guardó. ${mensajeDeError(r.respuesta.status, cuerpo.detail)} Tus datos siguen acá.`);
      }
    } catch (error) {
      setProblema(`No se guardó. ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setEnviando(false);
    }
  };

  /** El corregido ya está guardado, en el servidor o en la cola: el rechazado sale de la lista. */
  const sacarElCorregido = async () => {
    if (!corrigiendo) return;
    setCorrigiendo(null);
    // Que recargar la página no lo busque otra vez.
    history.replaceState(history.state, "", rutaDe(clase));
    // Si no se puede borrar, queda a la vista como rechazado y se descarta a mano: el corregido no se pierde.
    await cola.descartar(corrigiendo.clave, usuario).catch(() => {});
  };

  const limpiar = (mensaje: string) => {
    const siguiente = { ...inicial(), linea: cargados.linea, ramal: cargados.ramal };
    // La fecha se conserva entre capturas de la misma recorrida; la de un corregido es la de otro día.
    if (!corrigiendo) siguiente.relevadoEl = cargados.relevadoEl;
    setDatos(siguiente);
    setFotos([]);
    setAlEmpezar({ datos: siguiente, fotos: [] });
    setFaltas({});
    setResultado(mensaje);
  };

  const alAbrirOtro = (evento: MouseEvent, entrada: EntradaDeCola) => {
    const pregunta = preguntaAlAbrirOtro(entrada.descripcion, { datos: cargados, fotos }, alEmpezar, leyendoFotos);
    if (pregunta && !window.confirm(pregunta)) evento.preventDefault();
  };

  const opcionesDeLinea = ubicaciones.lineas.map((l) => ({ valor: l.id, texto: l.nombre }));

  return (
    <>
      <Encabezado
        titulo={textos.titulo}
        actual={clase}
        bajada={
          <>
            {clase === "punto"
              ? "Un punto de la línea de base ambiental con su estado y sus fotos"
              : "Un pasivo ambiental anterior a la TdP (basural, rezago, derrame u otro) con sus fotos"}
            , ubicado por <b>ramal y km</b>. La hora y la posición de cada foto salen de la foto o del teléfono al
            sacarla, nunca del envío (contrato 19.4.1).
          </>
        }
      />
      <form
        ref={formulario}
        className="ambiente-captura"
        noValidate
        onSubmit={(e) => void guardar(e)}
        aria-describedby={problema ? idResumen : undefined}
      >
        {problema && (
          <p className="ambiente-captura__problema" id={idResumen} role="alert">
            {problema}
          </p>
        )}
        {corrigiendo && (
          <p className="ambiente-captura__correccion">
            Estás corrigiendo «{corrigiendo.descripcion}», con las fotos que ya tenía.{" "}
            {corrigiendo.rechazo && (
              <>Se rechazó por esto: {motivoLegible(corrigiendo.rechazo.mensaje).replace(/\.$/, "")}. </>
            )}
            Cuando lo guardes, el rechazado sale de la lista de pendientes.
          </p>
        )}
        <p className="ambiente-captura__resultado" role="status">
          {resultado}
        </p>
        <Panel titulo={`${textos.que} relevado`}>
          <fieldset className="ambiente-grupo">
            <legend className="ambiente-grupo__titulo">Ubicación</legend>
            <div className="ambiente-grilla">
              <CampoDeSeleccion
                etiqueta="Línea"
                name="linea"
                opciones={opcionesDeLinea}
                vacia={opcionesDeLinea.length > 1 || !datos.linea ? "Elegí la línea" : undefined}
                value={datos.linea}
                error={faltas.linea}
                onChange={(e) => cambiar("linea")(e.target.value)}
              />
              {ubicaciones.ramales ? (
                <CampoDeSeleccion
                  etiqueta="Ramal"
                  name="ramal"
                  opciones={ubicaciones.ramales.map((r) => ({ valor: r, texto: `Ramal ${r}` }))}
                  vacia={ubicaciones.ramales.length > 1 || !datos.ramal ? "Elegí el ramal" : undefined}
                  value={datos.ramal}
                  error={faltas.ramal}
                  onChange={(e) => cambiar("ramal")(e.target.value)}
                />
              ) : (
                <Campo
                  etiqueta="Ramal"
                  name="ramal"
                  ayuda="Código del ramal de la red, como c3."
                  autoCapitalize="none"
                  autoComplete="off"
                  spellCheck={false}
                  value={datos.ramal}
                  error={faltas.ramal}
                  onChange={(e) => cambiar("ramal")(e.target.value)}
                />
              )}
              {clase === "punto" ? (
                <Campo
                  etiqueta="Km"
                  name="km"
                  km
                  inputMode="decimal"
                  ayuda="Con hasta tres decimales, como 12,400. Sin punto para los miles."
                  value={datos.km}
                  error={faltas.km}
                  onChange={(e) => cambiar("km")(e.target.value)}
                />
              ) : (
                <>
                  <Campo
                    etiqueta="Km de inicio"
                    name="kmInicio"
                    km
                    inputMode="decimal"
                    ayuda="Con hasta tres decimales, como 12,400. Sin punto para los miles."
                    value={datos.kmInicio}
                    error={faltas.kmInicio}
                    onChange={(e) => cambiar("kmInicio")(e.target.value)}
                  />
                  <Campo
                    etiqueta="Km de fin"
                    name="kmFin"
                    km
                    inputMode="decimal"
                    ayuda="Con hasta tres decimales, como 12,650. Sin punto para los miles."
                    value={datos.kmFin}
                    error={faltas.kmFin}
                    onChange={(e) => cambiar("kmFin")(e.target.value)}
                  />
                </>
              )}
              <Campo
                etiqueta="Relevado el"
                name="relevadoEl"
                type="date"
                value={datos.relevadoEl}
                error={faltas.relevadoEl}
                onChange={(e) => cambiar("relevadoEl")(e.target.value)}
              />
            </div>
          </fieldset>

          <fieldset className="ambiente-grupo">
            <legend className="ambiente-grupo__titulo">{clase === "punto" ? "Estado relevado" : "Pasivo"}</legend>
            <div className="ambiente-grilla">
              {clase === "pasivo" && (
                <>
                  <CampoDeSeleccion
                    etiqueta="Tipo"
                    name="tipo"
                    opciones={OPCIONES_DE_TIPO}
                    vacia="Elegí el tipo"
                    value={datos.tipo}
                    error={faltas.tipo}
                    onChange={(e) => cambiar("tipo")(e.target.value)}
                  />
                  <Campo
                    etiqueta="Extensión estimada (m)"
                    name="extensionEstimadaM"
                    inputMode="decimal"
                    ayuda="Con hasta dos decimales, como 1250,50. Sin punto para los miles."
                    value={datos.extensionEstimadaM}
                    error={faltas.extensionEstimadaM}
                    onChange={(e) => cambiar("extensionEstimadaM")(e.target.value)}
                  />
                </>
              )}
            </div>
            <CampoDeTextoLargo
              etiqueta={clase === "punto" ? "Descripción" : "Descripción (obligatoria con el tipo «Otro»)"}
              name="descripcion"
              rows={4}
              ayuda={AYUDA_SIN_PERSONAS}
              value={datos.descripcion}
              error={faltas.descripcion}
              onChange={(e) => cambiar("descripcion")(e.target.value)}
            />
          </fieldset>

          <fieldset
            className="ambiente-grupo"
            aria-describedby={`${idFotos}-ayuda${faltas.fotos ? ` ${idFotos}-error` : ""}`}
          >
            <legend className="ambiente-grupo__titulo">Fotos</legend>
            <p className="campo__ayuda" id={`${idFotos}-ayuda`}>
              Al menos una y hasta {MAXIMO_DE_FOTOS}, JPEG o PNG. Con la ubicación del teléfono activada, cada foto
              lleva dónde se sacó.
            </p>
            <div className="ambiente-fotos__sumar">
              <input
                id={idFotos}
                name="fotos"
                type="file"
                accept={TIPOS_DE_FOTO.join(",")}
                capture="environment"
                multiple
                className="ambiente-fotos__entrada"
                aria-invalid={faltas.fotos ? true : undefined}
                onChange={(e) => {
                  const lista = e.target.files;
                  void sumarFotos(lista).then(() => {
                    e.target.value = "";
                  });
                }}
              />
              <label htmlFor={idFotos} className={clasesDeBoton("secundario")}>
                Sacar o elegir fotos
              </label>
              {leyendoFotos && <span role="status">Leyendo las fotos y la posición del teléfono…</span>}
            </div>
            {faltas.fotos && (
              <p className="campo__error" id={`${idFotos}-error`}>
                <span>{faltas.fotos}</span>
              </p>
            )}
            {fotos.length > 0 && (
              <ul className="ambiente-fotos" aria-label="Fotos adjuntas">
                {fotos.map((f, i) => (
                  <FotoDeLaLista
                    key={f.id}
                    foto={f}
                    numero={i + 1}
                    alQuitar={() => setFotos((todas) => todas.filter((x) => x.id !== f.id))}
                  />
                ))}
              </ul>
            )}
          </fieldset>
        </Panel>
        <div className="ambiente-captura__acciones">
          <Boton type="submit" variante="primario" cargando={enviando} disabled={leyendoFotos}>
            {textos.guardar}
          </Boton>
          <a className={clasesDeBoton("fantasma")} href={rutaDe("campo")}>
            Volver al relevamiento
          </a>
        </div>
      </form>
      <Pendientes cola={cola} alCorregir={alAbrirOtro} />
    </>
  );
}

export function CapturaDePunto(props: PropsDePagina & { cola?: ColaSinConexion; dispositivo?: Dispositivo }) {
  return <Captura {...props} clase="punto" />;
}

export function CapturaDePasivo(props: PropsDePagina & { cola?: ColaSinConexion; dispositivo?: Dispositivo }) {
  return <Captura {...props} clase="pasivo" />;
}
