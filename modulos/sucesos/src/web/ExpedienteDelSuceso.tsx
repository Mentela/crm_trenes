// Expediente del suceso (T1-39), migrado de la demo (paginas/Expediente.tsx) sobre @crm/ui y las rutas de T1-24, T1-25,
// T1-29, T1-30 y T1-31. Se lee como una página de informe: arriba si se puede presentar y qué lo bloquea, con el reloj
// de 5 días hábiles (técnico 8.3.2 y 8.3.3; contrato 7.6.4.2); después la verificación de huellas (técnico 8.3.4), los
// documentos con sus firmas y versiones (SO-PE-001 V.1.6 a V.1.11 y V.5), las evidencias, la investigación con sus
// medidas (técnico 8.3.3 y 8.3.4; contrato 7.6.3.1) y los daños por terceros (contrato 9.3.3). Al costado, los datos del
// expediente. De los pedidos de informe solo se ve el reloj: el contenido de un descargo, como el informe /03 y la
// denuncia, es reservado (Ley 25.326). Es de lectura: verificar las huellas no cambia nada y la CNRT también lo
// pide. Cada sección carga, falla y se reintenta sola.
import {
  Boton,
  Cargando,
  type Columna,
  ErrorDeApi,
  EstadoError,
  EstadoVacio,
  Insignia,
  Panel,
  type Pedir,
  type PropsDePagina,
  pedir,
  RelojDePlazo,
  Tabla,
  useAhora,
} from "@crm/ui";
import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import { leer, leerSiExiste } from "./api.ts";
import { Encabezado, RAIZ_DEL_MODULO } from "./comun.tsx";
import { clasificacionDe, fechaHora, RELOJES, type SucesoDelDetalle, ubicacionDe } from "./detalle.ts";
import {
  areaDe,
  bienDe,
  type DanoDelSuceso,
  type DocumentoConVersiones,
  type DocumentoDelExpediente,
  type EstadoDeIntegridad,
  type Evidencia,
  type EvidenciasDelSuceso,
  type ExpedienteLeido,
  estadoDelExpediente,
  estadoDeMedida,
  estadoDePedido,
  fechaCivil,
  firmanteDe,
  firmasPendientes,
  gruposDeHuella,
  huellaCorta,
  INTEGRIDAD,
  type InformeDeInvestigacion,
  importeLegible,
  integridadDeDocumento,
  integridadDeEvidencia,
  integridadDeVersion,
  type Medida,
  type MedidasDelSuceso,
  origenDe,
  type PedidosDelSuceso,
  reconstruccionDe,
  resumenDeVerificacion,
  tamanoLegible,
  type VerificacionDelExpediente,
} from "./expediente.ts";
import { formatearKm, RUTA_DE_SUCESOS } from "./modelo.ts";
import { Fila, mensajeDe, PROHIBIDO, Seccion, sePuedeReintentar } from "./secciones.tsx";

type Props = PropsDePagina & {
  /** La hora con que se evalúa el reloj (los tests la fijan); sin ella, corre sola cada 30 s. */
  ahora?: Date;
  /** El cliente HTTP (los tests lo reemplazan). */
  cliente?: Pedir;
};

const TITULO = "Expediente del suceso";
const BAJADA = "Los documentos, las firmas, las evidencias y la investigación de un suceso.";

export default function ExpedienteDelSuceso({ params, ahora, cliente = pedir }: Props) {
  const id = params.id ?? "";
  const ruta = `${RUTA_DE_SUCESOS}/${encodeURIComponent(id)}`;
  const suceso = useQuery({
    queryKey: ["sucesos", id],
    queryFn: ({ signal }) => leer<SucesoDelDetalle>(ruta, { senal: signal, cliente, prohibido: PROHIBIDO }),
  });

  if (suceso.isPending) {
    return (
      <>
        <Encabezado titulo={TITULO} bajada={BAJADA} />
        <Cargando etiqueta="Cargando el suceso…" lineas={6} />
      </>
    );
  }
  // Solo sin datos: con TanStack Query v5, un refetch que falla (al volver a la ventana, con la consulta vieja) deja
  // `isError` y conserva `data`. Mirar `isError` primero desmontaría lo que se ve, lo escrito y el foco (WCAG 2.4.3 y 3.2.2).
  if (suceso.data === undefined) {
    const noExiste = suceso.error instanceof ErrorDeApi && suceso.error.estado === 404;
    return (
      <>
        <Encabezado titulo={TITULO} bajada={BAJADA} />
        {noExiste ? (
          <EstadoError titulo="No encontramos el suceso">
            No existe, o es de una línea o un ramal fuera de tu alcance. Revisá el enlace o buscalo en el tablero.
          </EstadoError>
        ) : (
          <EstadoError
            titulo="No pudimos traer el suceso"
            {...(sePuedeReintentar(suceso.error) && { alReintentar: () => void suceso.refetch() })}
            reintentando={suceso.isFetching}
          >
            {mensajeDe(suceso.error)}
          </EstadoError>
        )}
      </>
    );
  }
  return <Expediente suceso={suceso.data} ruta={ruta} ahora={ahora} cliente={cliente} />;
}

type PropsDeSeccion = { ruta: string; cliente: Pedir };

function Expediente({
  suceso,
  ruta,
  ahora,
  cliente,
}: PropsDeSeccion & { suceso: SucesoDelDetalle; ahora: Date | undefined }) {
  const expediente = useQuery({
    queryKey: ["sucesos", ruta, "expediente"],
    queryFn: ({ signal }) =>
      leerSiExiste<ExpedienteLeido>(`${ruta}/expediente`, { senal: signal, cliente, prohibido: PROHIBIDO }),
  });
  // La verificación recalcula las huellas en el servidor y queda en la auditoría; no cambia el expediente. Su último
  // desenlace (resultado o error) queda aparte de la mutación, que lo borra al volver a correr: así se sigue viendo
  // mientras se verifica de nuevo y el nuevo lo reemplaza recién cuando llega (T1-154).
  const [desenlace, setDesenlace] = useState<Desenlace | null>(null);
  const verificacion = useMutation({
    mutationFn: () =>
      leer<VerificacionDelExpediente>(`${ruta}/expediente/verificacion`, {
        cliente,
        prohibido: PROHIBIDO,
        metodo: "POST",
      }),
    onSuccess: (datos) => setDesenlace({ tipo: "verificada", datos }),
    onError: (error) => setDesenlace({ tipo: "error", error }),
  });
  const verificada = desenlace?.tipo === "verificada" ? desenlace.datos : null;

  return (
    <>
      <Encabezado
        titulo={`Expediente ${suceso.numero}`}
        bajada={
          <>
            <b>{clasificacionDe(suceso)}</b>, en <b>{ubicacionDe(suceso)}</b>, ocurrido el{" "}
            <time dateTime={suceso.horaSuceso}>{fechaHora(suceso.horaSuceso)}</time>.
          </>
        }
        extra={
          <a className="sucesos-enlace" href={`${RAIZ_DEL_MODULO}/${encodeURIComponent(suceso.id)}`}>
            Volver al suceso
          </a>
        }
      />
      <div className="sucesos-detalle">
        <div className="sucesos-detalle__principal">
          <Panel titulo="Presentación" detalle="Técnico 8.3.2 y 8.3.3; contrato 7.6.4.2">
            <Seccion consulta={expediente} carga="Cargando el expediente…" error="No pudimos traer el expediente">
              {(e) => <Presentacion expediente={e} suceso={suceso} ahora={ahora} />}
            </Seccion>
          </Panel>
          <Verificacion
            desenlace={desenlace}
            pendiente={verificacion.isPending}
            alVerificar={() => verificacion.mutate()}
          />
          <Panel titulo="Documentos" detalle="SO-PE-001 V.1.6 a V.1.11 y V.5">
            <Seccion consulta={expediente} carga="Cargando los documentos…" error="No pudimos traer los documentos">
              {(e) => <Documentos expediente={e} verificada={verificada} cliente={cliente} />}
            </Seccion>
          </Panel>
          <Evidencias ruta={ruta} cliente={cliente} verificada={verificada} />
          <PedidosDeInforme ruta={ruta} cliente={cliente} />
          <Investigacion ruta={ruta} cliente={cliente} />
          <Medidas ruta={ruta} cliente={cliente} />
          <Danos ruta={ruta} cliente={cliente} />
        </div>
        <div className="sucesos-detalle__lateral">
          <Panel titulo="Datos del expediente" detalle="SO-001 IV.4.5">
            <Seccion consulta={expediente} carga="Cargando los datos…" error="No pudimos traer los datos">
              {(e) => <DatosDelExpediente expediente={e} />}
            </Seccion>
          </Panel>
        </div>
      </div>
    </>
  );
}

// --- Presentación -------------------------------------------------------------------------------------------------

function Presentacion({
  expediente,
  suceso,
  ahora,
}: {
  expediente: ExpedienteLeido | null;
  suceso: SucesoDelDetalle;
  ahora: Date | undefined;
}) {
  const vivo = useAhora(30_000, ahora === undefined);
  const instante = ahora ?? vivo;
  // Sin expediente abierto, el plazo corre igual desde el suceso: se muestra el reloj del suceso.
  const reloj = expediente?.reloj ?? suceso.relojes.find((r) => r.tipo === "expediente" && !r.descartadoEn) ?? null;
  const relojDePlazo = reloj && (
    <RelojDePlazo
      nombre={RELOJES.expediente?.nombre ?? "Presentar el expediente"}
      norma={RELOJES.expediente?.norma ?? "Técnico 8.3.2 y 8.3.3"}
      inicio={new Date(reloj.inicio)}
      vence={new Date(reloj.vence)}
      cumplido={reloj.cumplidoEn ? new Date(reloj.cumplidoEn) : null}
      ahora={instante}
      pie={`Vence el ${fechaHora(reloj.vence)}`}
    />
  );

  if (!expediente) {
    return (
      <div className="sucesos-detalle__pila">
        {relojDePlazo}
        <EstadoVacio titulo="Todavía no se abrió el expediente">
          Se abre con lo que decide qué documentos exige: si el tren es de un operador, si hubo daños y si fue en un
          paso a nivel. El plazo de cinco días hábiles corre igual desde el suceso.
        </EstadoVacio>
      </div>
    );
  }

  const estado = estadoDelExpediente(expediente);
  return (
    <div className="sucesos-detalle__pila">
      <p className="sucesos-expediente__estado">
        <Insignia tono={estado.tono} punto>
          {estado.texto}
        </Insignia>
        {expediente.presentadoEn ? (
          <span>
            Presentado a Seguridad Operacional el{" "}
            <time dateTime={expediente.presentadoEn}>{fechaHora(expediente.presentadoEn)}</time>.
          </span>
        ) : expediente.completo ? (
          <span>Tiene los documentos y las firmas que pide el tipo de suceso: se puede presentar.</span>
        ) : (
          <span>No se puede presentar hasta que estén todos los documentos y sus firmas.</span>
        )}
      </p>
      {relojDePlazo}
      {!expediente.presentadoEn && expediente.faltantes.length > 0 && (
        <div className="sucesos-detalle__faltan">
          <p>Lo que bloquea la presentación:</p>
          <ul aria-label="Faltantes que bloquean la presentación">
            {expediente.faltantes.map((f) => (
              <li key={`${f.tipo}-${f.documentoId ?? "falta"}`}>
                <b>{f.nombre}</b> <span className="sucesos-mono">{f.formulario}</span>
                {f.motivo === "falta" ? " · no se cargó" : " · incompleto"}
                <span className="sucesos-expediente__detalle">{f.detalle}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// --- Verificación de huellas --------------------------------------------------------------------------------------

/** Lo último que dijo la verificación: el resultado o por qué no se pudo. */
type Desenlace = { tipo: "verificada"; datos: VerificacionDelExpediente } | { tipo: "error"; error: Error };

function Verificacion({
  desenlace,
  pendiente,
  alVerificar,
}: {
  desenlace: Desenlace | null;
  pendiente: boolean;
  alVerificar: () => void;
}) {
  const verificada = desenlace?.tipo === "verificada" ? desenlace.datos : null;
  const error = desenlace?.tipo === "error" ? desenlace.error : null;
  const resumen = verificada && resumenDeVerificacion(verificada);
  const accion = useRef<HTMLSpanElement>(null);
  const reintento = useRef<HTMLDivElement>(null);
  const devolverFoco = useRef(false);

  const verificar = () => {
    if (pendiente) return;
    devolverFoco.current = true;
    alVerificar();
  };

  // Al terminar, si el foco se perdió (el botón usado se deshabilitó mientras corría, o «Reintentar» se fue porque
  // llegó el resultado), vuelve a la acción que sigue: «Reintentar» si falló otra vez, «Verificar de nuevo» si no
  // (WCAG 2.4.3). Si la persona lo llevó a otro lado mientras tanto, no se lo saca.
  useEffect(() => {
    if (pendiente || !devolverFoco.current) return;
    devolverFoco.current = false;
    const activo = document.activeElement;
    if (activo && activo !== document.body && activo.isConnected) return;
    (error ? reintento : accion).current?.querySelector("button")?.focus();
  }, [pendiente, error]);

  // La región que anuncia está siempre montada (WCAG 4.1.3): vacía queda fuera de la vista pero en el árbol de
  // accesibilidad, así el lector de pantalla oye cuando cambia. Mientras corre, `aria-busy` y el resultado anterior.
  const anuncia = pendiente || Boolean(resumen?.integro);
  return (
    <Panel
      titulo="Verificación de huellas"
      detalle="Técnico 8.3.4"
      accion={
        <span ref={accion}>
          <Boton variante={verificada ? "secundario" : "primario"} cargando={pendiente} onClick={verificar}>
            {verificada ? "Verificar de nuevo" : "Verificar huellas"}
          </Boton>
        </span>
      }
    >
      <div className="sucesos-detalle__pila">
        {/* El progreso se anuncia acá, fuera de la región con `aria-busy`: los lectores que lo respetan callarían un
            texto que se pone y se quita mientras la región está ocupada (WCAG 4.1.3). Siempre montada, para que se oiga
            el cambio. */}
        <p aria-live="polite" className="oculto-visual">
          {pendiente
            ? desenlace
              ? "Verificando las huellas… Hasta que llegue el resultado nuevo, queda el anterior."
              : "Verificando las huellas…"
            : ""}
        </p>
        <div
          role="status"
          aria-busy={pendiente || undefined}
          className={anuncia ? "sucesos-detalle__pila" : "oculto-visual"}
        >
          {pendiente && (
            // Se ve; para el lector de pantalla ya lo dijo la región de arriba, así no se oye dos veces.
            <p className="sucesos-detalle__nota" aria-hidden="true">
              {desenlace
                ? "Verificando las huellas… Hasta que llegue el resultado nuevo, queda el anterior."
                : "Verificando las huellas…"}
            </p>
          )}
          {resumen?.integro && (
            <div className="sucesos-verificacion sucesos-verificacion--integra">
              <p className="sucesos-verificacion__titulo">{resumen.titulo}</p>
              <p>
                {resumen.detalle} Verificado el{" "}
                <time dateTime={verificada?.verificadaEn}>{fechaHora(verificada?.verificadaEn)}</time>.
              </p>
            </div>
          )}
        </div>
        {resumen && !resumen.integro && (
          <div
            className="sucesos-verificacion sucesos-verificacion--alterada"
            role="alert"
            aria-busy={pendiente || undefined}
          >
            <p className="sucesos-verificacion__titulo">{resumen.titulo}</p>
            <p>
              {resumen.detalle} Verificado el{" "}
              <time dateTime={verificada?.verificadaEn}>{fechaHora(verificada?.verificadaEn)}</time>.
            </p>
          </div>
        )}
        {error && (
          // El error sigue a la vista mientras se reintenta; «Reintentar» no se deshabilita, así conserva el foco.
          <div ref={reintento} aria-busy={pendiente || undefined}>
            <EstadoError
              titulo="No pudimos verificar las huellas"
              {...(sePuedeReintentar(error) && { alReintentar: verificar })}
            >
              {error instanceof ErrorDeApi && error.estado === 503
                ? "El almacén de evidencias no está disponible y la verificación necesita leer cada archivo. Probá de nuevo en un momento."
                : mensajeDe(error)}
            </EstadoError>
          </div>
        )}
        {!desenlace && !pendiente && (
          <p className="sucesos-detalle__nota">
            Recalcula la huella SHA-256 de cada evidencia y de cada versión de los documentos y la compara con la que se
            registró. No cambia nada y queda en la auditoría.
          </p>
        )}
      </div>
    </Panel>
  );
}

function Integridad({ estado }: { estado: EstadoDeIntegridad | null }) {
  if (!estado) return null;
  const { texto, tono } = INTEGRIDAD[estado];
  return <Insignia tono={tono}>{texto}</Insignia>;
}

// --- Documentos ---------------------------------------------------------------------------------------------------

function Documentos({
  expediente,
  verificada,
  cliente,
}: {
  expediente: ExpedienteLeido | null;
  verificada: VerificacionDelExpediente | null;
  cliente: Pedir;
}) {
  if (!expediente) {
    return (
      <EstadoVacio titulo="Sin documentos todavía">
        Al abrir el expediente, acá van los informes, las planillas y las actas que pide el tipo de suceso, con sus
        firmas y sus versiones.
      </EstadoVacio>
    );
  }
  if (expediente.documentos.length === 0) {
    const exigidos = expediente.requisitos.map((r) => `${r.nombre} (${r.formulario})`).join(", ");
    return (
      <EstadoVacio titulo="Todavía no se cargó ningún documento">
        {exigidos ? `Este suceso exige: ${exigidos}.` : "Este suceso no exige documentos para presentar."}
      </EstadoVacio>
    );
  }
  const firmasDe = new Map(expediente.requisitos.map((r) => [r.tipo, r.firmas]));
  return (
    <ul className="sucesos-documentos" aria-label="Documentos del expediente">
      {expediente.documentos.map((d) => (
        <DocumentoDelExpedienteItem
          key={d.id}
          documento={d}
          requeridas={firmasDe.get(d.tipo) ?? []}
          integridad={integridadDeDocumento(verificada, d.id)}
          verificada={verificada}
          cliente={cliente}
        />
      ))}
    </ul>
  );
}

function DocumentoDelExpedienteItem({
  documento: d,
  requeridas,
  integridad,
  verificada,
  cliente,
}: {
  documento: DocumentoDelExpediente;
  requeridas: readonly string[];
  integridad: EstadoDeIntegridad | null;
  verificada: VerificacionDelExpediente | null;
  cliente: Pedir;
}) {
  const [abierto, setAbierto] = useState(false);
  const idVersiones = useId();
  const pendientes = firmasPendientes(requeridas, d);
  return (
    <li className="sucesos-documentos__documento">
      <div className="sucesos-documentos__cabeza">
        <span className="sucesos-documentos__nombre">{d.nombre}</span>
        <span className="sucesos-mono">{d.formulario}</span>
        <span className="sucesos-documentos__version">Versión {d.version}</span>
        <Integridad estado={integridad} />
      </div>
      {d.firmas.length > 0 && (
        <p className="sucesos-documentos__linea">
          Firmado por{" "}
          {d.firmas.map((f, i) => (
            <span key={f.id}>
              {i > 0 && ", "}
              {firmanteDe(f.firmante)} (<time dateTime={f.firmadoEn}>{fechaHora(f.firmadoEn)}</time>)
            </span>
          ))}
          .
        </p>
      )}
      {pendientes.length > 0 && (
        <p className="sucesos-documentos__pendiente">
          {pendientes.length === 1 ? "Falta la firma de" : "Faltan las firmas de"} {pendientes.join(", ")}.
        </p>
      )}
      {d.reservado ? (
        <p className="sucesos-detalle__nota">
          Reservado (Ley 25.326): figura y cuenta para presentar, sin su contenido ni su huella.
        </p>
      ) : (
        <>
          {d.version > 1 && d.motivo && <p className="sucesos-documentos__linea">Corregido: {d.motivo}</p>}
          {d.huella && (
            <p className="sucesos-documentos__linea">
              Huella{" "}
              <span className="sucesos-mono" title={d.huella}>
                {huellaCorta(d.huella)}
              </span>
            </p>
          )}
        </>
      )}
      {d.version > 1 && (
        <div>
          <Boton
            variante="fantasma"
            tamano="chico"
            aria-label={`${abierto ? "Ocultar las versiones" : `Ver las ${d.version} versiones`} de ${d.nombre}`}
            aria-expanded={abierto}
            aria-controls={idVersiones}
            onClick={() => setAbierto((a) => !a)}
          >
            {abierto ? "Ocultar las versiones" : `Ver las ${d.version} versiones`}
          </Boton>
          <div id={idVersiones} hidden={!abierto}>
            {abierto && <Versiones documento={d} verificada={verificada} cliente={cliente} />}
          </div>
        </div>
      )}
    </li>
  );
}

function Versiones({
  documento,
  verificada,
  cliente,
}: {
  documento: DocumentoDelExpediente;
  verificada: VerificacionDelExpediente | null;
  cliente: Pedir;
}) {
  const consulta = useQuery({
    queryKey: ["sucesos", "documentos", documento.id],
    queryFn: ({ signal }) =>
      leer<DocumentoConVersiones>(`${RUTA_DE_SUCESOS}/documentos/${encodeURIComponent(documento.id)}`, {
        senal: signal,
        cliente,
        prohibido: PROHIBIDO,
      }),
  });
  return (
    <Seccion consulta={consulta} carga="Cargando las versiones…" error="No pudimos traer las versiones">
      {(conVersiones) => (
        <ol className="sucesos-versiones" aria-label={`Versiones de ${documento.nombre}`}>
          {[...conVersiones.versiones].reverse().map((v) => (
            <li key={v.id} className="sucesos-versiones__version">
              <div className="sucesos-documentos__cabeza">
                <span className="sucesos-documentos__nombre">Versión {v.numero}</span>
                <time className="sucesos-mono" dateTime={v.registradoEn}>
                  {fechaHora(v.registradoEn)}
                </time>
                <Integridad estado={integridadDeVersion(verificada, documento.id, v.numero)} />
              </div>
              {v.motivo && <p className="sucesos-documentos__linea">Motivo: {v.motivo}</p>}
              <p className="sucesos-documentos__linea">
                {v.firmas.length > 0
                  ? `Firmas: ${v.firmas.map((f) => firmanteDe(f.firmante)).join(", ")}`
                  : "Sin firmas"}
                {v.huella && (
                  <>
                    {" · huella "}
                    <span className="sucesos-mono" title={v.huella}>
                      {huellaCorta(v.huella)}
                    </span>
                  </>
                )}
              </p>
            </li>
          ))}
        </ol>
      )}
    </Seccion>
  );
}

// --- Evidencias ---------------------------------------------------------------------------------------------------

function Evidencias({ ruta, cliente, verificada }: PropsDeSeccion & { verificada: VerificacionDelExpediente | null }) {
  // De a páginas (`despuesDe`; `siguiente` viene solo si hay otra, T1-129): sin `siguiente` es la lista entera, así
  // anda igual con la API sin paginar. Las siguientes se piden con «Cargar más evidencias», no todas de una.
  const consulta = useInfiniteQuery({
    queryKey: ["sucesos", ruta, "evidencias"],
    queryFn: ({ signal, pageParam }) =>
      leer<EvidenciasDelSuceso>(
        pageParam ? `${ruta}/evidencias?despuesDe=${encodeURIComponent(pageParam)}` : `${ruta}/evidencias`,
        { senal: signal, cliente, prohibido: PROHIBIDO },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (ultima) => ultima.siguiente ?? undefined,
  });
  const columnas: Columna<Evidencia>[] = [
    {
      clave: "archivo",
      titulo: "Archivo",
      amplia: true,
      celda: (e) => (
        <>
          <span>{e.nombreDeArchivo ?? e.tipo}</span>
          {e.descripcion && <span className="sucesos-expediente__detalle">{e.descripcion}</span>}
          <span className="sucesos-expediente__detalle">{tamanoLegible(e.tamano)}</span>
        </>
      ),
    },
    { clave: "autor", titulo: "Autor", celda: (e) => <span className="sucesos-mono">{e.autor}</span> },
    {
      clave: "capturada",
      titulo: "Capturada",
      numerica: true,
      celda: (e) => (
        <>
          <time dateTime={e.capturadaEn}>{fechaHora(e.capturadaEn)}</time>
          <span className="sucesos-expediente__detalle">
            cargada <time dateTime={e.cargadaEn}>{fechaHora(e.cargadaEn)}</time>
          </span>
        </>
      ),
    },
    {
      clave: "huella",
      titulo: "Huella",
      // La corta para compararla a ojo y, debajo, la completa en el texto (no solo en el title): se lee sin pasar el
      // mouse, con el teclado o el lector de pantalla, y se copia entera (técnico 8.3.4; T1-154).
      celda: (e) => (
        <>
          <span className="sucesos-mono" title={e.huella} aria-hidden="true">
            {huellaCorta(e.huella)}
          </span>
          <span className="sucesos-expediente__detalle">
            {/* Visible: un texto oculto con posición absoluta escaparía del desplazamiento de la tabla en el teléfono. */}
            Completa:{" "}
            <code className="mono">
              {gruposDeHuella(e.huella).map((grupo, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: los grupos de una huella no se reordenan y pueden repetirse.
                <Fragment key={i}>
                  {i > 0 && <wbr />}
                  {grupo}
                </Fragment>
              ))}
            </code>
          </span>
        </>
      ),
    },
    ...(verificada
      ? [
          {
            clave: "integridad",
            titulo: "Integridad",
            celda: (e: Evidencia) => <Integridad estado={integridadDeEvidencia(verificada, e.id)} />,
          },
        ]
      : []),
  ];
  return (
    <Panel titulo="Evidencias" detalle="Técnico 8.3.4; contrato 7.6.4.3">
      {consulta.isPending || (consulta.isError && !consulta.data) ? (
        <Seccion consulta={consulta} carga="Cargando las evidencias…" error="No pudimos traer las evidencias">
          {() => null}
        </Seccion>
      ) : (
        <>
          <Tabla
            titulo="Evidencias preservadas"
            columnas={columnas}
            claveDeFila={(e) => e.id}
            estado={{ tipo: "listo", filas: consulta.data.pages.flatMap((p) => p.evidencias) }}
            vacio={{
              titulo: "Todavía no hay evidencias",
              texto:
                "Fotos, video, documentos firmados, la descarga del registrador y las inspecciones se preservan acá con su huella.",
            }}
          />
          {consulta.isFetchNextPageError && (
            // Lo ya leído queda; el error de la página siguiente se dice debajo y se reintenta con el mismo botón.
            <p className="sucesos-detalle__nota" role="alert">
              No pudimos traer más evidencias. {mensajeDe(consulta.error)}
            </p>
          )}
          {consulta.hasNextPage && (
            <div className="sucesos-tablero__mas">
              <Boton cargando={consulta.isFetchingNextPage} onClick={() => void consulta.fetchNextPage()}>
                Cargar más evidencias
              </Boton>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}

// --- Investigación y medidas --------------------------------------------------------------------------------------

type Paso = InformeDeInvestigacion["cronograma"][number];

const COLUMNAS_DEL_CRONOGRAMA: Columna<Paso>[] = [
  { clave: "medida", titulo: "Medida", amplia: true, celda: (p) => p.descripcion },
  { clave: "responsable", titulo: "Responsable", celda: (p) => p.responsable },
  {
    clave: "vence",
    titulo: "Vence",
    numerica: true,
    celda: (p) => <time dateTime={p.vence}>{fechaCivil(p.vence)}</time>,
  },
];

function Investigacion({ ruta, cliente }: PropsDeSeccion) {
  const consulta = useQuery({
    queryKey: ["sucesos", ruta, "investigacion"],
    queryFn: ({ signal }) =>
      leerSiExiste<InformeDeInvestigacion>(`${ruta}/investigacion`, { senal: signal, cliente, prohibido: PROHIBIDO }),
  });
  return (
    <Panel titulo="Investigación" detalle="Técnico 8.3.3 y 8.3.4">
      <Seccion consulta={consulta} carga="Cargando la investigación…" error="No pudimos traer la investigación">
        {(informe) =>
          informe ? (
            <div className="sucesos-detalle__pila">
              <p className="sucesos-expediente__estado">
                {informe.firmado ? (
                  <Insignia tono="exito">Firmado</Insignia>
                ) : (
                  <Insignia tono="atencion">Sin firmar</Insignia>
                )}
                <span>
                  {informe.firmado && informe.firmadoEn
                    ? `Informe firmado el ${fechaHora(informe.firmadoEn)}.`
                    : "Sin el informe firmado, el suceso no se cierra."}
                </span>
              </p>
              <dl className="sucesos-ficha">
                <Fila termino="Causas">
                  {informe.causas.length > 0 ? (
                    <ol className="sucesos-expediente__causas">
                      {informe.causas.map((c, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: dos causas pueden decir lo mismo; la lista no se reordena.
                        <li key={i}>{c}</li>
                      ))}
                    </ol>
                  ) : (
                    "Sin causas todavía"
                  )}
                </Fila>
                <Fila termino="Conclusiones">{informe.conclusiones?.trim() || "Sin conclusiones todavía"}</Fila>
                {informe.fundamentoSinMedidas && (
                  <Fila termino="Por qué no hacen falta medidas">{informe.fundamentoSinMedidas}</Fila>
                )}
                {informe.huella && (
                  <Fila termino="Huella de lo firmado" dato>
                    <span title={informe.huella}>{huellaCorta(informe.huella)}</span>
                  </Fila>
                )}
              </dl>
              <Tabla
                titulo="Cronograma de medidas"
                tituloVisible
                columnas={COLUMNAS_DEL_CRONOGRAMA}
                claveDeFila={(p) => p.id}
                estado={{ tipo: "listo", filas: informe.cronograma }}
                vacio={{
                  titulo: "Sin medidas en el cronograma",
                  texto: "Cada medida de la investigación propia lleva su responsable y su fecha.",
                }}
              />
            </div>
          ) : (
            <EstadoVacio titulo="Todavía no hay informe de investigación">
              Lleva las causas, las conclusiones y las medidas correctivas con su cronograma, o el fundamento de por qué
              no hacen falta. Sin él firmado, el suceso no se cierra.
            </EstadoVacio>
          )
        }
      </Seccion>
    </Panel>
  );
}

const COLUMNAS_DE_MEDIDAS: Columna<Medida>[] = [
  { clave: "medida", titulo: "Medida", amplia: true, celda: (m) => m.descripcion },
  {
    clave: "origen",
    titulo: "Origen",
    celda: (m) => (m.autoridad ? `${origenDe(m.origen)} · ${m.autoridad}` : origenDe(m.origen)),
  },
  { clave: "responsable", titulo: "Responsable", celda: (m) => m.responsable },
  {
    clave: "vence",
    titulo: "Vence",
    numerica: true,
    celda: (m) => <time dateTime={m.vence}>{fechaCivil(m.vence)}</time>,
  },
  {
    clave: "estado",
    titulo: "Estado",
    celda: (m) => {
      const e = estadoDeMedida(m);
      return <Insignia tono={e.tono}>{e.texto}</Insignia>;
    },
  },
];

function Medidas({ ruta, cliente }: PropsDeSeccion) {
  const consulta = useQuery({
    queryKey: ["sucesos", ruta, "medidas"],
    queryFn: ({ signal }) =>
      leer<MedidasDelSuceso>(`${ruta}/medidas`, { senal: signal, cliente, prohibido: PROHIBIDO }),
  });
  return (
    <Panel titulo="Medidas correctivas" detalle="Contrato 7.6.3.1">
      <Seccion consulta={consulta} carga="Cargando las medidas…" error="No pudimos traer las medidas">
        {(datos) => (
          <Tabla
            titulo="Medidas correctivas del suceso"
            columnas={COLUMNAS_DE_MEDIDAS}
            claveDeFila={(m) => m.id}
            estado={{ tipo: "listo", filas: datos.medidas }}
            vacio={{
              titulo: "Sin medidas correctivas",
              texto: "Las de la investigación propia y las que pidan la CNRT o la JST quedan acá con su vencimiento.",
            }}
          />
        )}
      </Seccion>
    </Panel>
  );
}

// --- Daños por terceros -------------------------------------------------------------------------------------------

type TotalDeArea = DanoDelSuceso["totales"]["porArea"][number];

const COLUMNAS_DE_AREAS: Columna<TotalDeArea>[] = [
  { clave: "area", titulo: "Área", celda: (t) => areaDe(t.area) },
  { clave: "total", titulo: "Total", numerica: true, celda: (t) => importeLegible(t.total) },
];

function Danos({ ruta, cliente }: PropsDeSeccion) {
  const consulta = useQuery({
    queryKey: ["sucesos", ruta, "dano"],
    queryFn: ({ signal }) =>
      leerSiExiste<DanoDelSuceso>(`${ruta}/dano`, { senal: signal, cliente, prohibido: PROHIBIDO }),
  });
  return (
    <Panel titulo="Daños por terceros" detalle="Contrato 9.3.3; SO-PE-001/04">
      <Seccion consulta={consulta} carga="Cargando los daños…" error="No pudimos traer los daños">
        {(dano) => {
          if (!dano) {
            return (
              <EstadoVacio titulo="Sin daños por terceros">
                Si un tercero dañó bienes de la concesión, acá van los bienes afectados, los costos de la planilla /04 y
                el avance de la reconstrucción.
              </EstadoVacio>
            );
          }
          const reconstruccion = reconstruccionDe(dano.reconstruccion.estado);
          return (
            <div className="sucesos-detalle__pila">
              <p>{dano.descripcion}</p>
              <dl className="sucesos-ficha">
                <Fila termino="Planilla de recursos /04">
                  {dano.planilla.firmada && dano.planilla.firmadoEn ? (
                    <>
                      <Insignia tono="exito">Firmada</Insignia> el {fechaHora(dano.planilla.firmadoEn)}
                    </>
                  ) : (
                    <Insignia tono="atencion">Sin firmar</Insignia>
                  )}
                </Fila>
                <Fila termino="Reconstrucción">
                  <Insignia tono={reconstruccion.tono}>{reconstruccion.texto}</Insignia>
                </Fila>
                <Fila termino="Bienes afectados">
                  {dano.bienes.length > 0 ? (
                    <ul className="sucesos-expediente__causas">
                      {dano.bienes.map((b) => (
                        <li key={b.id}>
                          {bienDe(b.tipo)}: {b.descripcion} ·{" "}
                          <span className="sucesos-mono">
                            ramal {b.ramal} · km {formatearKm(b.km)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    "Sin bienes cargados"
                  )}
                </Fila>
                <Fila termino="Total de la planilla" dato>
                  {importeLegible(dano.totales.total)}
                </Fila>
              </dl>
              <Tabla
                titulo="Costos por área"
                tituloVisible
                columnas={COLUMNAS_DE_AREAS}
                claveDeFila={(t) => t.area}
                estado={{ tipo: "listo", filas: dano.totales.porArea }}
                vacio={{ titulo: "Sin costos cargados", texto: "Los costos se cargan por área en la planilla /04." }}
              />
            </div>
          );
        }}
      </Seccion>
    </Panel>
  );
}

// --- Lateral ------------------------------------------------------------------------------------------------------

const PASOS_A_NIVEL: Record<string, string> = { regular: "Paso a nivel", cruce_irregular: "Cruce irregular" };

function DatosDelExpediente({ expediente }: { expediente: ExpedienteLeido | null }) {
  if (!expediente) {
    return <p className="sucesos-detalle__nota">El expediente todavía no se abrió: no hay datos que mostrar.</p>;
  }
  return (
    <dl className="sucesos-ficha">
      <Fila termino="Operador ferroviario">
        {expediente.conOperador ? `Sí: ${expediente.empresaOperadora ?? "sin empresa"}` : "No"}
      </Fila>
      <Fila termino="Daños">{expediente.conDanos ? "Sí" : "No"}</Fila>
      <Fila termino="Paso a nivel">
        {expediente.pasoANivel ? (PASOS_A_NIVEL[expediente.pasoANivel] ?? expediente.pasoANivel) : "No"}
      </Fila>
      <Fila termino="Abierto" dato>
        {fechaHora(expediente.registradoEn)}
      </Fila>
      <Fila termino="Se conserva hasta" dato>
        {fechaCivil(expediente.conservarHasta.slice(0, 10))}
      </Fila>
    </dl>
  );
}

type Pedido = PedidosDelSuceso["pedidos"][number];

const COLUMNAS_DE_PEDIDOS: Columna<Pedido>[] = [
  {
    clave: "notificado",
    titulo: "Notificado",
    numerica: true,
    celda: (p) => <time dateTime={p.notificadoEn}>{fechaHora(p.notificadoEn)}</time>,
  },
  {
    clave: "vence",
    titulo: "Vence",
    numerica: true,
    celda: (p) => <time dateTime={p.vence}>{fechaHora(p.vence)}</time>,
  },
  {
    clave: "estado",
    titulo: "Descargo",
    celda: (p) => {
      const e = estadoDePedido(p.estado);
      return <Insignia tono={e.tono}>{e.texto}</Insignia>;
    },
  },
];

function PedidosDeInforme({ ruta, cliente }: PropsDeSeccion) {
  const consulta = useQuery({
    queryKey: ["sucesos", ruta, "pedidos-de-informe"],
    queryFn: ({ signal }) =>
      leer<PedidosDelSuceso>(`${ruta}/pedidos-de-informe`, { senal: signal, cliente, prohibido: PROHIBIDO }),
  });
  return (
    <Panel titulo="Pedidos de informe" detalle="SO-PE-001 V.3.4 a V.3.7">
      <div className="sucesos-detalle__pila">
        <Seccion consulta={consulta} carga="Cargando los pedidos de informe…" error="No pudimos traer los pedidos">
          {(datos) => (
            <Tabla
              titulo="Pedidos de informe del suceso"
              columnas={COLUMNAS_DE_PEDIDOS}
              claveDeFila={(p) => p.id}
              estado={{ tipo: "listo", filas: datos.pedidos }}
              vacio={{
                titulo: "Sin pedidos de informe",
                texto: "Cada agente al que se le pide informe tiene 48 horas para su descargo.",
              }}
            />
          )}
        </Seccion>
        <p className="sucesos-detalle__nota">
          A quién se le pidió y qué declaró son datos reservados (Ley 25.326): acá solo va el reloj de cada descargo.
        </p>
      </div>
    </Panel>
  );
}
