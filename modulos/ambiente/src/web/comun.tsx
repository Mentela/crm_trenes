// Piezas que comparten las pantallas de campo de la línea de base: el encabezado de informe con sus pestañas, los
// campos de selección y de texto largo con la forma de `Campo` de @crm/ui, el envío al volver la conexión y la lista
// de lo que quedó en la cola (pendiente o rechazado por la API, con su motivo). Usan componentes y tokens de @crm/ui;
// el encabezado repite las clases del de la web (`encabezado`, `pestanas`), que estila el shell.
import {
  Boton,
  Cargando,
  type ColaSinConexion,
  clasesDeBoton,
  type EntradaDeCola,
  EstadoError,
  EstadoVacio,
  escucharReconexion,
  fechaHoraOficialCorta,
  Insignia,
  Panel,
  type ResultadoDeEnvio,
  useAlcance,
  useColaSinConexion,
  useUsuario,
} from "@crm/ui";
import {
  type MouseEvent,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { entradasDeLaLineaDeBase, motivoLegible, RUTA_DE_PUNTOS } from "./modelo.ts";
import "./ambiente.css";

/** Dónde monta la web las páginas del módulo (ADR 0010: `/modulos/<slug>`). */
export const RAIZ_DEL_MODULO = "/modulos/ambiente";

export type Seccion = "campo" | "punto" | "pasivo";

const SECCIONES: readonly { clave: Seccion; texto: string; ruta: string }[] = [
  { clave: "campo", texto: "Relevamiento de campo", ruta: `${RAIZ_DEL_MODULO}/campo` },
  { clave: "punto", texto: "Capturar punto", ruta: `${RAIZ_DEL_MODULO}/campo/punto` },
  { clave: "pasivo", texto: "Capturar pasivo", ruta: `${RAIZ_DEL_MODULO}/campo/pasivo` },
];

export const rutaDe = (seccion: Seccion) => SECCIONES.find((s) => s.clave === seccion)?.ruta ?? RAIZ_DEL_MODULO;

/** El parámetro de la captura que abre una entrada rechazada de la cola para corregirla (T1-683). */
export const PARAMETRO_CORREGIR = "corregir";

const rutaParaCorregir = (entrada: EntradaDeCola) =>
  `${rutaDe(entrada.ruta === RUTA_DE_PUNTOS ? "punto" : "pasivo")}?${PARAMETRO_CORREGIR}=${encodeURIComponent(entrada.clave)}`;

/** Encabezado de informe: título, bajada, acciones y las pestañas de campo (la actual marcada). */
export function Encabezado({
  titulo,
  bajada,
  actual,
  extra,
}: {
  titulo: string;
  bajada: ReactNode;
  actual: Seccion;
  extra?: ReactNode;
}) {
  useEffect(() => {
    document.title = `${titulo} · CRM ferroviario`;
  }, [titulo]);
  return (
    <>
      <header className="encabezado">
        <div className="encabezado__texto">
          <h1 className="encabezado__titulo">{titulo}</h1>
          <p className="encabezado__bajada">{bajada}</p>
        </div>
        {extra && <div className="encabezado__extra">{extra}</div>}
      </header>
      <nav className="pestanas" aria-label="Secciones de campo">
        {SECCIONES.map((s) => (
          <a key={s.clave} href={s.ruta} aria-current={s.clave === actual ? "page" : undefined}>
            {s.texto}
          </a>
        ))}
      </nav>
    </>
  );
}

/** El alcance elegido en la barra, en palabras: «Belgrano · Ramal c3» o «todas las líneas». */
export function useAlcanceDeLaVista() {
  const { actual } = useAlcance();
  const texto = !actual
    ? "tu alcance"
    : actual.linea === null
      ? "todas las líneas"
      : [actual.texto, actual.ramal ? actual.detalle : null].filter(Boolean).join(" · ");
  return { linea: actual?.linea ?? null, ramal: actual?.ramal ?? null, texto };
}

/** Ids de ayuda y error de un campo, como los arma `Campo` de @crm/ui. */
function useDescripcion(id: string | undefined, ayuda?: string, error?: string) {
  const generado = `campo-${useId()}`;
  const idCampo = id ?? generado;
  const idAyuda = ayuda ? `${idCampo}-ayuda` : undefined;
  const idError = error ? `${idCampo}-error` : undefined;
  return { idCampo, idAyuda, idError, describe: [idAyuda, idError].filter(Boolean).join(" ") || undefined };
}

function PieDeCampo({
  ayuda,
  error,
  idAyuda,
  idError,
}: {
  ayuda?: string;
  error?: string;
  idAyuda?: string;
  idError?: string;
}) {
  return (
    <>
      {ayuda && (
        <small className="campo__ayuda" id={idAyuda}>
          {ayuda}
        </small>
      )}
      {error && (
        <p className="campo__error" id={idError}>
          <span>{error}</span>
        </p>
      )}
    </>
  );
}

type PropsDeSeleccion = Omit<SelectHTMLAttributes<HTMLSelectElement>, "children"> & {
  etiqueta: string;
  opciones: readonly { valor: string; texto: string }[];
  /** La opción vacía («Elegí…»); sin ella, el select arranca en la primera. */
  vacia?: string;
  ayuda?: string;
  error?: string;
};

/** Un `select` con la forma de los campos del design system: etiqueta, ayuda y error ligados. */
export function CampoDeSeleccion({ etiqueta, opciones, vacia, ayuda, error, id, ...resto }: PropsDeSeleccion) {
  const d = useDescripcion(id, ayuda, error);
  return (
    <div className={["campo", error ? "campo--error" : ""].filter(Boolean).join(" ")}>
      <label className="campo__etiqueta" htmlFor={d.idCampo}>
        {etiqueta}
      </label>
      <select
        {...resto}
        id={d.idCampo}
        className="campo__control ambiente-seleccion"
        aria-invalid={error ? true : undefined}
        aria-describedby={d.describe}
      >
        {vacia !== undefined && <option value="">{vacia}</option>}
        {opciones.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.texto}
          </option>
        ))}
      </select>
      <PieDeCampo ayuda={ayuda} error={error} idAyuda={d.idAyuda} idError={d.idError} />
    </div>
  );
}

type PropsDeTextoLargo = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  etiqueta: string;
  ayuda?: string;
  error?: string;
};

/** Texto largo (la descripción de lo relevado) con la forma de los campos del design system. */
export function CampoDeTextoLargo({ etiqueta, ayuda, error, id, ...resto }: PropsDeTextoLargo) {
  const d = useDescripcion(id, ayuda, error);
  return (
    <div className={["campo", error ? "campo--error" : ""].filter(Boolean).join(" ")}>
      <label className="campo__etiqueta" htmlFor={d.idCampo}>
        {etiqueta}
      </label>
      <textarea
        {...resto}
        id={d.idCampo}
        className="campo__control ambiente-texto-largo"
        aria-invalid={error ? true : undefined}
        aria-describedby={d.describe}
      />
      <PieDeCampo ayuda={ayuda} error={error} idAyuda={d.idAyuda} idError={d.idError} />
    </div>
  );
}

/**
 * Mientras la pantalla está abierta, envía lo pendiente al arrancar con conexión, cada vez que vuelve la señal y
 * cuando entra quien lo capturó. Se apoya en `escucharReconexion` de @crm/ui; la cola manda cada alta una sola vez,
 * con su clave de idempotencia, y la saca apenas la API la acepta.
 */
export function useEnvioAlVolver(cola: ColaSinConexion) {
  const usuario = useUsuario();
  const actual = useRef(usuario);
  actual.current = usuario;
  const hayUsuario = usuario !== null;
  useEffect(() => {
    if (!hayUsuario) return;
    return escucharReconexion({ cola, usuario: () => actual.current });
  }, [cola, hayUsuario]);
}

/** Lo que se dice después de «Enviar ahora». */
export function textoDelEnvio(r: ResultadoDeEnvio): string {
  const partes: string[] = [];
  if (r.enviados > 0) partes.push(r.enviados === 1 ? "Se envió 1 registro." : `Se enviaron ${r.enviados} registros.`);
  if (r.rechazados > 0) {
    partes.push(
      r.rechazados === 1
        ? "La API rechazó 1: el motivo está junto al registro."
        : `La API rechazó ${r.rechazados}: el motivo está junto a cada registro.`,
    );
  }
  if (r.detenido === "sin-conexion")
    partes.push("Sigue sin conexión: lo pendiente se envía solo cuando vuelva la señal.");
  else if (r.detenido === "servidor") partes.push("El servidor no respondió: lo pendiente se reintenta solo.");
  else if (r.detenido === "sesion-vencida") partes.push("Tu sesión venció: ingresá de nuevo y se envía.");
  else if (r.detenido === "cambio-de-sesion") partes.push("Cambió la sesión: lo de otro usuario queda guardado.");
  // Contrato del 403 de rol reservado no habilitado (plataforma/ui/SPEC.md, T1-113): no es un rechazo del registro sino
  // de la asignación de roles; la cola lo retiene y se dice lo mismo que el aviso de la web.
  else if (r.detenido === "rol-reservado-no-habilitado")
    partes.push(
      "Tu usuario tiene un rol que no corresponde a tu empresa: pedí que revisen tu asignación de roles. Lo pendiente queda guardado en el teléfono.",
    );
  if (partes.length === 0) partes.push("No había nada para enviar.");
  return partes.join(" ");
}

/** Antes de seguir el enlace de «Corregir»: la captura lo frena si hay algo sin guardar. */
type AlCorregir = (evento: MouseEvent, entrada: EntradaDeCola) => void;

type PropsDeEntrada = {
  entrada: EntradaDeCola;
  alDescartar: (e: EntradaDeCola) => void;
  alCorregir?: AlCorregir;
};

function Entrada({ entrada, alDescartar, alCorregir }: PropsDeEntrada) {
  const rechazada = entrada.estado === "rechazado";
  return (
    <li
      className={["ambiente-cola__item", rechazada ? "ambiente-cola__item--rechazado" : ""].filter(Boolean).join(" ")}
    >
      <div className="ambiente-cola__cabeza">
        <span className="ambiente-cola__descripcion">{entrada.descripcion}</span>
        {rechazada ? (
          <Insignia tono="alerta" punto>
            Rechazado
          </Insignia>
        ) : (
          <Insignia tono="atencion" punto>
            Pendiente de envío
          </Insignia>
        )}
      </div>
      <p className="ambiente-cola__detalle">
        Capturado el <span className="mono">{fechaHoraOficialCorta(new Date(entrada.capturadoEn))}</span>
        {entrada.intentos > 0 && ` · ${entrada.intentos === 1 ? "1 intento" : `${entrada.intentos} intentos`}`}
      </p>
      {rechazada && entrada.rechazo && (
        <div className="ambiente-cola__rechazo">
          <p>
            <b>La API lo rechazó ({entrada.rechazo.estado}):</b> {motivoLegible(entrada.rechazo.mensaje)}
          </p>
          <p className="ambiente-cola__nota">
            No se reintenta solo. Al corregirlo se abre con lo que cargaste y sus fotos; cuando lo guardás, sale de esta
            lista.
          </p>
          <div className="ambiente-acciones">
            <a
              className={clasesDeBoton("secundario", "chico")}
              href={rutaParaCorregir(entrada)}
              onClick={(e) => alCorregir?.(e, entrada)}
              aria-label={`Corregir «${entrada.descripcion}»`}
            >
              Corregir
            </a>
            <Boton
              tamano="chico"
              variante="peligro"
              onClick={() => alDescartar(entrada)}
              aria-label={`Descartar «${entrada.descripcion}»`}
            >
              Descartar
            </Boton>
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * Lo que el usuario de la sesión capturó y todavía no entró a la línea de base: pendiente de envío o rechazado por la
 * API (con su motivo, junto al registro). Nunca lo capturado por otro usuario en el mismo teléfono.
 */
export function Pendientes({ cola, alCorregir }: { cola: ColaSinConexion; alCorregir?: AlCorregir }) {
  const usuario = useUsuario();
  const estado = useColaSinConexion(cola);
  const [enviando, setEnviando] = useState(false);
  const [mensaje, setMensaje] = useState("");
  const pendientes = entradasDeLaLineaDeBase(estado.pendientes);
  const rechazados = entradasDeLaLineaDeBase(estado.rechazados);
  const entradas = [...rechazados, ...pendientes];

  const enviar = async () => {
    setEnviando(true);
    setMensaje("");
    try {
      setMensaje(textoDelEnvio(await cola.enviarPendientes({ usuario: () => usuario })));
    } catch {
      setMensaje("No pudimos leer lo guardado en el teléfono. Probá de nuevo.");
    } finally {
      setEnviando(false);
    }
  };

  const descartar = async (entrada: EntradaDeCola) => {
    await cola.descartar(entrada.clave, usuario);
    setMensaje(`Se descartó «${entrada.descripcion}».`);
  };

  const detalle = estado.cargando || estado.error ? undefined : resumenDeLaCola(pendientes.length, rechazados.length);

  return (
    <Panel
      titulo="Pendientes de envío"
      detalle={detalle}
      accion={
        <Boton tamano="chico" cargando={enviando} disabled={pendientes.length === 0} onClick={() => void enviar()}>
          Enviar ahora
        </Boton>
      }
      alRas
    >
      <p className="ambiente-cola__estado" role="status">
        {mensaje}
      </p>
      {estado.cargando ? (
        <Cargando etiqueta="Cargando lo guardado en el teléfono…" lineas={2} />
      ) : estado.error ? (
        <EstadoError titulo="No pudimos leer lo guardado en el teléfono">
          El navegador no deja abrir su almacenamiento. Lo capturado sigue ahí: probá recargar la página.
        </EstadoError>
      ) : entradas.length === 0 ? (
        <EstadoVacio titulo="Nada pendiente de envío">
          Lo que captures sin señal queda guardado acá, en el teléfono, y se envía solo cuando vuelve la conexión.
        </EstadoVacio>
      ) : (
        <ul className="ambiente-cola" aria-label="Registros guardados en el teléfono">
          {entradas.map((e) => (
            <Entrada key={e.clave} entrada={e} alDescartar={(x) => void descartar(x)} alCorregir={alCorregir} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

function resumenDeLaCola(pendientes: number, rechazados: number): string | undefined {
  const partes: string[] = [];
  if (pendientes > 0) partes.push(`${pendientes} ${pendientes === 1 ? "pendiente" : "pendientes"}`);
  if (rechazados > 0) partes.push(`${rechazados} ${rechazados === 1 ? "rechazado" : "rechazados"}`);
  return partes.length > 0 ? partes.join(" · ") : undefined;
}
