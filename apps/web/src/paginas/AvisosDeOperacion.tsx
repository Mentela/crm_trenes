// Los avisos para quien opera el sistema, en Panorama (ADR 0024, punto 7; T1-572). Un aviso dice en qué máquina y carpeta
// puede haber datos personales en claro (Ley 25.326, art. 9):
//
// - Solo los ve, y solo los pide, quien tiene el rol `administracion`.
// - Se piden una vez al entrar y con «Volver a pedir», nunca solos: cada consulta se audita y toma la cabeza de la cadena
//   (ADR 0024, enmienda 3). Tampoco se reintentan solos ni se vuelven a pedir después de un cierre.
// - La máquina y la carpeta están solo en la memoria de la página, y se olvidan al salir de Panorama: no van a la
//   dirección, al almacenamiento del navegador ni a la consola (punto 8).
// - Si la API deja de permitir verlos, se borran de la memoria y no se piden solos: ocultarlos no alcanza, porque
//   volverían a verse si el pedido siguiente falla por otra causa.
import {
  avisar,
  Boton,
  Cargando,
  clasesDeBoton,
  EstadoError,
  EstadoVacio,
  GiroDeCarga,
  Insignia,
  Panel,
  type Pedir,
  PieDeError,
  pedir,
  useUsuario,
} from "@crm/ui";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCw } from "lucide-react";
import { type ReactNode, type Ref, useEffect, useId, useRef, useState } from "react";
import { cerrarAvisoDeOperacion, obtenerAvisosDeOperacion } from "../api.ts";
import {
  type AvisoLeido,
  codigoParaMostrar,
  esAlcanceLimitado,
  explicarCausa,
  explicarCierre,
  explicarFalla,
  explicarFallaDelCierre,
  explicarResolucion,
  explicarTipo,
  type FallaDelCierre,
  fechaYHora,
  type MotivoDeCierre,
  sinRevisarHaceMasDeUnaHora,
  unirPaginas,
  yaNoLosPuedeVer,
} from "../logica/avisosDeOperacion.ts";
import { esRolNoHabilitado } from "../logica/errores.ts";
import "./paginas.css";

type Props = {
  /** El cliente HTTP (los tests lo reemplazan). */
  cliente?: Pedir;
};

export function AvisosDeOperacion({ cliente = pedir }: Props) {
  const usuario = useUsuario();
  // Sin el rol, el panel no se monta: la pantalla no hace el pedido (ADR 0024, punto 7).
  if (!usuario?.roles.includes("administracion")) return null;
  return <ConOSinAcceso key={usuario.id} usuario={usuario.id} cliente={cliente} />;
}

const claveDeLosAvisos = (usuario: string) => ["operacion", "avisos", usuario] as const;

/** La API dejó de permitir verlos: con qué error, y si fue al cerrar uno. */
type SinAcceso = { error: unknown; alCerrar: boolean };

/**
 * Todo lo leído vive en `PanelDeAvisos` y en su consulta. Sin acceso se desmonta uno y se borra la otra, así que no queda
 * nada que pueda volver a verse, ni la respuesta de un pedido que estaba en camino (Ley 25.326, art. 9).
 */
function ConOSinAcceso({ usuario, cliente }: { usuario: string; cliente: Pedir }) {
  const consultas = useQueryClient();
  const [sinAcceso, setSinAcceso] = useState<SinAcceso | null>(null);
  // Si la persona ya usó el panel, el botón que apretó desaparece y el foco pasa a «Volver a pedir» (WCAG 2.4.3).
  const [enfocar, setEnfocar] = useState(false);
  function perderElAcceso(perdida: SinAcceso, enUso: boolean) {
    setSinAcceso(perdida);
    setEnfocar(enUso);
    consultas.removeQueries({ queryKey: claveDeLosAvisos(usuario) });
  }
  function volverAPedir() {
    setSinAcceso(null);
    setEnfocar(true);
  }
  return sinAcceso ? (
    <PanelSinAcceso {...sinAcceso} enfocar={enfocar} alVolverAPedir={volverAPedir} />
  ) : (
    <PanelDeAvisos usuario={usuario} cliente={cliente} enfocar={enfocar} alPerderElAcceso={perderElAcceso} />
  );
}

/** Le da el foco al montarse el panel, si corresponde. */
function useBotonDePedir(enfocar: boolean) {
  const boton = useRef<HTMLButtonElement>(null);
  const alMontar = useRef(enfocar);
  useEffect(() => {
    if (alMontar.current) boton.current?.focus();
  }, []);
  return boton;
}

type PropsSinAcceso = SinAcceso & { enfocar: boolean; alVolverAPedir: () => void };

function PanelSinAcceso({ error, alCerrar, enfocar, alVolverAPedir }: PropsSinAcceso) {
  const boton = useBotonDePedir(enfocar);
  return (
    <Panel
      titulo="Avisos de operación"
      accion={
        <BotonOcupable ref={boton} ocupado={false} icono={<RotateCw aria-hidden="true" />} alPulsar={alVolverAPedir}>
          Volver a pedir
        </BotonOcupable>
      }
      alRas
    >
      {alCerrar && (
        <p className="avisos-op__nota" role="alert">
          {explicarFallaDelCierre(error).titulo}.
        </p>
      )}
      <SinAvisos error={error} />
    </Panel>
  );
}

type PropsDelPanel = {
  usuario: string;
  cliente: Pedir;
  /** Se volvió a pedir desde el panel sin acceso. */
  enfocar: boolean;
  alPerderElAcceso: (perdida: SinAcceso, enUso: boolean) => void;
};

function PanelDeAvisos({ usuario, cliente, enfocar, alPerderElAcceso }: PropsDelPanel) {
  const consulta = useInfiniteQuery({
    queryKey: claveDeLosAvisos(usuario),
    queryFn: ({ pageParam }) => obtenerAvisosDeOperacion(pageParam, cliente),
    initialPageParam: null as string | null,
    getNextPageParam: (ultima) => ultima.siguiente,
    // Nunca sola (ADR 0024, enmienda 3): TanStack Query repite por omisión al volver a la ventana y a la red, y ante un
    // error. Sin conexión falla en el momento, en vez de quedar esperando para pedir cuando vuelva.
    staleTime: Number.POSITIVE_INFINITY,
    refetchInterval: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
    networkMode: "always",
    // Al salir de Panorama no queda nada en memoria, y al volver a entrar se piden de nuevo.
    gcTime: 0,
  });
  // Lo que se cerró desde esta pantalla: se muestra resuelto sin volver a pedir la lista.
  const [cerrados, setCerrados] = useState<ReadonlyMap<string, MotivoDeCierre>>(new Map());
  const [porCerrar, setPorCerrar] = useState<AvisoLeido | null>(null);
  const [anuncio, setAnuncio] = useState("");
  // Adónde va el foco cuando lo que lo tenía desaparece (WCAG 2.4.3): un aviso o, si no está, el botón de pedir.
  const [foco, setFoco] = useState<string | null>(null);
  const caja = useRef<HTMLDivElement>(null);
  const botonDePedir = useBotonDePedir(enfocar);
  useEffect(() => {
    if (foco === null) return;
    const avisos = [...(caja.current?.querySelectorAll<HTMLElement>("[data-aviso]") ?? [])];
    (avisos.find((a) => a.dataset.aviso === foco) ?? botonDePedir.current)?.focus();
    setFoco(null);
  }, [foco, botonDePedir]);
  const sinPermiso = yaNoLosPuedeVer(consulta.error);
  // biome-ignore lint/correctness/useExhaustiveDependencies: una vez, al perder el acceso; el panel se desmonta ahí.
  useEffect(() => {
    if (!sinPermiso) return;
    const enUso = consulta.data !== undefined || document.activeElement === botonDePedir.current;
    alPerderElAcceso({ error: consulta.error, alCerrar: false }, enUso);
  }, [sinPermiso]);
  useEffect(() => {
    if (enfocar && consulta.isSuccess) setAnuncio("Avisos actualizados.");
  }, [enfocar, consulta.isSuccess]);

  async function volverAPedir() {
    // «Reintentar» y la confirmación desaparecen al pedir de nuevo: el foco queda en el botón que sigue.
    botonDePedir.current?.focus();
    setAnuncio("Volviendo a pedir los avisos…");
    const { isError } = await consulta.refetch();
    setAnuncio(isError ? "" : "Avisos actualizados.");
  }

  async function verMas() {
    const vistos = new Set(consulta.data?.pages.flatMap((p) => p.avisos.map((a) => a.id)));
    const { data, isError } = await consulta.fetchNextPage();
    if (isError) return;
    setFoco(unirPaginas(data?.pages ?? []).find((a) => !vistos.has(a.id))?.id ?? "");
  }

  function alCerrar(aviso: AvisoLeido, motivo: MotivoDeCierre) {
    setCerrados((antes) => new Map(antes).set(aviso.id, motivo));
    setPorCerrar(null);
    setFoco(aviso.id);
    avisar({ titulo: "Cerraste el aviso", detalle: "Quedó registrado con tu usuario.", tono: "exito" });
  }

  const leidos = consulta.data && !sinPermiso ? consulta.data.pages : null;
  const consultado = leidos?.[0]?.consultadoEn;
  return (
    <Panel
      titulo="Avisos de operación"
      detalle={
        consultado && (
          <>
            Pedidos el <time dateTime={consultado}>{fechaYHora(consultado)}</time>
          </>
        )
      }
      accion={
        <BotonOcupable
          ref={botonDePedir}
          ocupado={consulta.isFetching && !consulta.isFetchingNextPage}
          bloqueado={consulta.isFetchingNextPage}
          icono={<RotateCw aria-hidden="true" />}
          alPulsar={() => void volverAPedir()}
        >
          Volver a pedir
        </BotonOcupable>
      }
      alRas
    >
      {/* Siempre en su lugar: un lector de pantalla solo anuncia los cambios de una región que ya estaba (WCAG 4.1.3). */}
      <span role="status" className="oculto-visual" data-testid="anuncio-de-avisos">
        {anuncio}
      </span>
      {consulta.isPending ? (
        <Cargando etiqueta="Cargando los avisos de operación…" lineas={4} />
      ) : !leidos ? (
        <SinAvisos error={consulta.error} {...(!sinPermiso && { alReintentar: () => void volverAPedir() })} />
      ) : (
        <div ref={caja}>
          {consulta.isRefetchError && !consulta.isFetching && (
            <p className="avisos-op__nota" role="alert">
              No pudimos volver a pedir los avisos: se ve lo último que se leyó. {explicarFalla(consulta.error)}
            </p>
          )}
          <Avisos
            avisos={unirPaginas(leidos)}
            cerrados={cerrados}
            hayMas={consulta.hasNextPage}
            usuario={usuario}
            alPedirCierre={setPorCerrar}
          />
          {consulta.hasNextPage && (
            <div className="avisos-op__pie">
              <p>Hay más avisos que todavía no se ven.</p>
              {consulta.isFetchNextPageError && !consulta.isFetching && (
                <p role="alert">No pudimos traer los que faltan. {explicarFalla(consulta.error)}</p>
              )}
              <BotonOcupable
                ocupado={consulta.isFetchingNextPage}
                bloqueado={consulta.isFetching && !consulta.isFetchingNextPage}
                alPulsar={() => void verMas()}
              >
                Ver más avisos
              </BotonOcupable>
            </div>
          )}
        </div>
      )}
      {porCerrar && (
        <CierreAMano
          aviso={porCerrar}
          cliente={cliente}
          alSalir={() => setPorCerrar(null)}
          alCerrar={(motivo) => alCerrar(porCerrar, motivo)}
          alVolverAPedir={() => void volverAPedir()}
          alPerderElAcceso={(error) => alPerderElAcceso({ error, alCerrar: true }, true)}
        />
      )}
    </Panel>
  );
}

/** Por qué no hay avisos a la vista. Solo una falla se muestra como un error. */
function SinAvisos({ error, alReintentar }: { error: unknown; alReintentar?: () => void }) {
  if (esAlcanceLimitado(error)) {
    return (
      <EstadoVacio titulo="Los avisos de operación son de toda la concesión">
        Tu usuario ve solo una parte de la red, así que acá no se muestran. Si te toca operar el sistema, pedí que te
        asignen todas las líneas y todos los ramales.
      </EstadoVacio>
    );
  }
  // Ese 403 ya lo avisa la franja de asignación de roles: la pantalla no suma otra alerta (T1-138).
  if (esRolNoHabilitado(error)) {
    return (
      <EstadoVacio titulo="Los avisos de operación no se pueden mostrar">
        Se ven cuando corrijan tu asignación de roles.
      </EstadoVacio>
    );
  }
  return (
    <EstadoError titulo="No pudimos traer los avisos de operación" {...(alReintentar && { alReintentar })}>
      {explicarFalla(error)}
    </EstadoError>
  );
}

type PropsDeAvisos = {
  avisos: readonly AvisoLeido[];
  cerrados: ReadonlyMap<string, MotivoDeCierre>;
  hayMas: boolean;
  usuario: string;
  alPedirCierre: (aviso: AvisoLeido) => void;
};

function Avisos({ avisos, cerrados, hayMas, usuario, alPedirCierre }: PropsDeAvisos) {
  const cerradoAca = (a: AvisoLeido) => a.resueltoEn === null && cerrados.has(a.id);
  const abiertos = avisos.filter((a) => a.resueltoEn === null && !cerrados.has(a.id));
  const resueltos = [...avisos.filter(cerradoAca), ...avisos.filter((a) => a.resueltoEn !== null)];
  // Los abiertos vienen primero: si ya hay un resuelto a la vista, están todos.
  const cuantos = (n: number) => (hayMas ? `${n} a la vista, hay más` : String(n));
  const faltanAbiertos = hayMas && !avisos.some((a) => a.resueltoEn !== null);
  return (
    <>
      {abiertos.length > 0 ? (
        <>
          <h3 className="avisos-op__grupo">Abiertos ({faltanAbiertos ? cuantos(abiertos.length) : abiertos.length})</h3>
          <ul className="avisos-op__lista">
            {abiertos.map((a) => (
              <li key={a.id}>
                <Aviso aviso={a} usuario={usuario} alPedirCierre={() => alPedirCierre(a)} />
              </li>
            ))}
          </ul>
        </>
      ) : (
        !faltanAbiertos && (
          <EstadoVacio titulo="No hay avisos abiertos">
            Acá aparece si una máquina no puede borrar o revisar las carpetas que dejan las exportaciones. Una máquina
            apagada no deja avisos nuevos.
          </EstadoVacio>
        )
      )}
      {resueltos.length > 0 && (
        <>
          <h3 className="avisos-op__grupo">Resueltos en los últimos 30 días ({cuantos(resueltos.length)})</h3>
          <ul className="avisos-op__lista">
            {resueltos.map((a) => (
              <li key={a.id}>
                <Aviso aviso={a} usuario={usuario} cerradoAca={cerradoAca(a) ? cerrados.get(a.id) : undefined} />
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Dato({ nombre, mono = false, children }: { nombre: string; mono?: boolean; children: ReactNode }) {
  return (
    <div className="ficha__fila">
      <dt>{nombre}</dt>
      <dd className={mono ? "mono" : undefined}>{children}</dd>
    </div>
  );
}

const Hora = ({ de }: { de: string }) => <time dateTime={de}>{fechaYHora(de)}</time>;

/** En qué máquina y dónde: lo que hace falta para ir a buscar la carpeta. */
function Lugar({ aviso }: { aviso: AvisoLeido }) {
  return (
    <>
      <Dato nombre="Máquina" mono>
        {aviso.maquina}
      </Dato>
      <Dato nombre="Carpeta" mono>
        {aviso.ruta}
      </Dato>
      <Dato nombre="Id del disco" mono>
        {aviso.disco}
      </Dato>
    </>
  );
}

type PropsDeAviso = {
  aviso: AvisoLeido;
  usuario: string;
  /** El motivo, si se cerró recién desde esta pantalla: la hora exacta la tiene la API. */
  cerradoAca?: MotivoDeCierre | undefined;
  alPedirCierre?: () => void;
};

function Aviso({ aviso, usuario, cerradoAca, alPedirCierre }: PropsDeAviso) {
  const idTitulo = useId();
  const { titulo, texto } = explicarTipo(aviso.tipo);
  const abierto = aviso.resueltoEn === null && !cerradoAca;
  const sinRevisar = abierto && sinRevisarHaceMasDeUnaHora(aviso);
  const codigo = codigoParaMostrar(aviso.codigo);
  return (
    // Recibe el foco al cerrarlo o al llegar con «Ver más», sin sumarse al recorrido del teclado (WCAG 2.4.3).
    <article className="avisos-op__aviso" aria-labelledby={idTitulo} tabIndex={-1} data-aviso={aviso.id}>
      <header className="avisos-op__cabeza">
        <h4 className="avisos-op__titulo" id={idTitulo}>
          {titulo}
        </h4>
        <Insignia tono={abierto ? "alerta" : "exito"} punto>
          {abierto ? "Abierto" : "Resuelto"}
        </Insignia>
        {sinRevisar && <Insignia tono="atencion">Sin revisar</Insignia>}
      </header>
      {abierto && <p className="avisos-op__texto">{texto}</p>}
      {/* ADR 0024, consecuencias: más de una hora sin revisar. */}
      {sinRevisar && (
        <p className="avisos-op__alerta">
          La última revisión fue hace más de una hora: el proceso que revisa esa máquina (el worker) puede estar
          apagado. También pasa si la máquina cambió de nombre o de carpeta temporal, o si perdió el id de su disco.
        </p>
      )}
      <dl className="ficha">
        <Lugar aviso={aviso} />
        {abierto && (
          <Dato nombre="Causa">
            {explicarCausa(aviso.codigo)}
            {codigo && (
              <>
                {" "}
                (<span className="mono">{codigo}</span>)
              </>
            )}
          </Dato>
        )}
        <Dato nombre="Desde">
          <Hora de={aviso.desde} />
        </Dato>
        <Dato nombre="Última revisión">
          <Hora de={aviso.ultimaRevision} />
        </Dato>
        {!abierto && (
          <>
            <Dato nombre="Resuelto">{aviso.resueltoEn ? <Hora de={aviso.resueltoEn} /> : "Recién"}</Dato>
            <Dato nombre="Cómo">{explicarResolucion(cerradoAca ?? aviso.resolucion, aviso.tipo)}</Dato>
            <Dato nombre="Quién lo cerró">{cerradoAca ? "Vos" : explicarCierre(aviso.cerradoPor, usuario)}</Dato>
          </>
        )}
      </dl>
      {abierto && alPedirCierre && (
        <Boton onClick={alPedirCierre} aria-label={`Cerrar a mano el aviso de ${aviso.maquina}, en ${aviso.ruta}`}>
          Cerrar a mano
        </Boton>
      )}
    </article>
  );
}

type PropsDeCierre = {
  aviso: AvisoLeido;
  cliente: Pedir;
  alSalir: () => void;
  alCerrar: (motivo: MotivoDeCierre) => void;
  alVolverAPedir: () => void;
  /** La API ya no permite ver los avisos: este tampoco puede quedar en el diálogo. */
  alPerderElAcceso: (error: unknown) => void;
};

/**
 * La confirmación del cierre a mano (ADR 0024, punto 6): es para una máquina dada de baja o para un aviso que el sistema ya
 * no puede cerrar (T1-427: id provisorio, nombre o carpeta de antes). No se deshace y los restos tienen que estar
 * borrados: con otro nombre o en otro lugar, el sistema ya no los busca y los datos personales siguen ahí. Qué se borra
 * depende del tipo: la carpeta de un aviso puede ser un resto o la temporal entera de la máquina.
 */
function CierreAMano({ aviso, cliente, alSalir, alCerrar, alVolverAPedir, alPerderElAcceso }: PropsDeCierre) {
  const id = useId();
  const { siSigueAndando, queBorrar, motivos } = explicarTipo(aviso.tipo).cierre;
  const dialogo = useRef<HTMLDialogElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const [motivo, setMotivo] = useState<MotivoDeCierre | null>(null);
  const [falta, setFalta] = useState(false);
  const [cerrando, setCerrando] = useState(false);
  const [falla, setFalla] = useState<FallaDelCierre | null>(null);
  useEffect(() => {
    if (!dialogo.current?.open) dialogo.current?.showModal();
    // El foco arranca en el título, y no en el primer motivo, para que se lea de qué se trata antes de elegir.
    titulo.current?.focus();
  }, []);

  async function confirmar() {
    if (!motivo) {
      setFalta(true);
      dialogo.current?.querySelector<HTMLInputElement>("input")?.focus();
      return;
    }
    setCerrando(true);
    setFalla(null);
    try {
      await cerrarAvisoDeOperacion(aviso.id, motivo, cliente);
      alCerrar(motivo);
    } catch (error) {
      if (yaNoLosPuedeVer(error)) return alPerderElAcceso(error);
      setFalla(explicarFallaDelCierre(error));
      setCerrando(false);
    }
  }

  return (
    <dialog
      ref={dialogo}
      className="cierre"
      aria-labelledby={`${id}-titulo`}
      aria-describedby={`${id}-advertencia`}
      onCancel={(e) => cerrando && e.preventDefault()}
      // Con el cierre en camino no se va: hay que ver cómo salió (el navegador deja forzarlo con un segundo Escape).
      onClose={() => (cerrando ? dialogo.current?.showModal() : alSalir())}
    >
      <div className="cierre__cuerpo">
        <h2 className="cierre__titulo" id={`${id}-titulo`} ref={titulo} tabIndex={-1}>
          Cerrar el aviso a mano
        </h2>
        <dl className="ficha">
          <Lugar aviso={aviso} />
        </dl>
        <p>
          Es para una máquina dada de baja o para un aviso que el sistema ya no puede cerrar solo, porque la máquina
          cambió de nombre o de carpeta temporal, o perdió el id de su disco.
        </p>
        <p>Si la máquina sigue andando, {siSigueAndando}</p>
        <p className="avisos-op__alerta" id={`${id}-advertencia`}>
          <b>{queBorrar.resaltado}</b>
          {queBorrar.sigue} Cerrar el aviso no borra nada y <b>no se deshace</b>. Queda registrado con tu usuario.
        </p>
        <fieldset className="cierre__motivos" aria-describedby={falta ? `${id}-falta` : undefined}>
          <legend className="campo__etiqueta">Qué se hizo</legend>
          {(Object.entries(motivos) as [MotivoDeCierre, string][]).map(([valor, texto]) => (
            <label key={valor} className="cierre__opcion">
              <input
                type="radio"
                name={`${id}-motivo`}
                value={valor}
                checked={motivo === valor}
                disabled={falla?.sigueIgual}
                aria-invalid={falta || undefined}
                aria-describedby={falta ? `${id}-falta` : undefined}
                onChange={() => {
                  setMotivo(valor);
                  setFalta(false);
                }}
              />
              {texto}
            </label>
          ))}
          {falta && <PieDeError id={`${id}-falta`}>Elegí qué se hizo con la carpeta.</PieDeError>}
        </fieldset>
        {falla && (
          <div className="avisos-op__alerta avisos-op__alerta--falla" role="alert">
            <p>
              <b>{falla.titulo}.</b> {falla.texto}
            </p>
          </div>
        )}
        <div className="cierre__acciones">
          <BotonOcupable ocupado={false} bloqueado={cerrando} alPulsar={() => dialogo.current?.close()}>
            Cancelar
          </BotonOcupable>
          {/* Un solo botón que cambia: con dos, el foco se perdería al aparecer el segundo (WCAG 2.4.3). */}
          <BotonOcupable
            variante={falla?.sigueIgual ? "secundario" : "peligro"}
            ocupado={cerrando}
            alPulsar={() => {
              if (!falla?.sigueIgual) return void confirmar();
              dialogo.current?.close();
              alVolverAPedir();
            }}
          >
            {falla?.sigueIgual ? "Volver a pedir los avisos" : "Cerrar el aviso"}
          </BotonOcupable>
        </div>
      </div>
    </dialog>
  );
}

type PropsDeBotonOcupable = {
  ref?: Ref<HTMLButtonElement>;
  ocupado: boolean;
  /** Atenuado y sin responder, sin el giro: trabaja otra cosa. */
  bloqueado?: boolean;
  variante?: "secundario" | "peligro";
  icono?: ReactNode;
  alPulsar: () => void;
  children: ReactNode;
};

/** Un botón que no pierde el foco mientras trabaja (WCAG 2.4.3): `Boton cargando` se deshabilita y lo soltaría. */
function BotonOcupable({ ref, ocupado, bloqueado = false, variante, icono, alPulsar, children }: PropsDeBotonOcupable) {
  return (
    <button
      ref={ref}
      type="button"
      className={`${clasesDeBoton(variante)} avisos-op__boton`}
      aria-disabled={ocupado || bloqueado || undefined}
      aria-busy={ocupado || undefined}
      onClick={() => {
        if (!ocupado && !bloqueado) alPulsar();
      }}
    >
      {ocupado ? <GiroDeCarga /> : icono}
      {children}
    </button>
  );
}
