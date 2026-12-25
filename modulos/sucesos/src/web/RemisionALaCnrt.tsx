// La presentación del parte diario y del registro semestral a la CNRT (T1-451; REQ-SUC-014 y REQ-SUC-018; técnico 8.4;
// contrato 7.6.5.1 y 24), dentro del panel «Remisión a la CNRT» de las dos páginas: cómo está la remisión del período,
// los documentos emitidos con sus envíos y, para quien puede, emitir, bajar el PDF, registrar el envío, decidir sobre
// uno cargado tarde y anularlo. El documento es de una línea entera: sin una línea elegida en la barra, se elige acá.
// La API autoriza todo (T1-72): lo que se esconde acá es lo que se sabe que no va a poder.
import { Insignia, LINEAS, type Pedir, RelojDePlazo, useAhora, useAlcancePermitido, useUsuario } from "@crm/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { BotonOcupable, CampoDeSeleccion } from "./comun.tsx";
import { fechaHora } from "./detalle.ts";
import {
  Accion,
  type Contexto,
  FormularioDeAnulacion,
  FormularioDeDecision,
  FormularioDeEmision,
  FormularioDeEnvio,
} from "./FormulariosDeRemision.tsx";
import {
  acuseDe,
  alDia,
  CANALES_DEL_ENVIO,
  causaDe,
  DECISIONES,
  type Descarga,
  type DocumentoALaCnrt,
  type EnvioALaCnrt,
  ESTADOS_DE_LA_REMISION,
  esDelConcesionario,
  esPropio,
  leerArchivo,
  leerDocumentos,
  lineasEnteras,
  nombreDelDocumento,
  pdfDe,
  porQueNoDecide,
  puedePresentar,
  type RemisionDelPeriodo,
  renglonesReservados,
  type TipoDeDocumento,
} from "./remision.ts";
import { Fila, mensajeDe, RelojAValidar, Seccion } from "./secciones.tsx";
import "./remision.css";

type Props = {
  tipo: TipoDeDocumento;
  /** El día del parte (`AAAA-MM-DD`) o el número del semestre. */
  periodo: string;
  /** La línea elegida en la barra, o null si se ven todas. */
  linea: string | null;
  nombre: string;
  norma: string;
  inicio: Date;
  vence: Date;
  /** La hora fija de los tests. */
  ahora: Date | undefined;
  cliente: Pedir;
};

const nombreDeLinea = (linea: string) => LINEAS.find((l) => l.id === linea)?.nombre ?? linea;

/** Lo que se dice cuando se guardó un cambio y no se pudo volver a leer. */
const SIN_ACTUALIZAR =
  "Se guardó, pero no pudimos actualizar lo que se ve: abajo figura como estaba antes. No lo cargues de nuevo.";

export function RemisionALaCnrt({ linea: deLaBarra, ...resto }: Props) {
  const posibles = lineasEnteras(useAlcancePermitido());
  const [elegida, setElegida] = useState<string | null>(null);
  const linea = posibles.find((l) => l.id === (deLaBarra ?? elegida ?? posibles[0]?.id))?.id;
  if (!linea) {
    // Técnico 8.4.1; contrato 7.2.10.2: a quien ve parte de la línea, la API no le muestra ninguno.
    return (
      <div className="sucesos-remision">
        <Vencimiento {...resto} />
        <p className="sucesos-detalle__nota">
          El documento que se manda a la CNRT lleva la línea entera: con tu alcance no se ve si ya se emitió o se envió.
        </p>
      </div>
    );
  }
  return (
    <div className="sucesos-remision">
      {deLaBarra === null && posibles.length > 1 && (
        <CampoDeSeleccion
          etiqueta="Línea del documento"
          ayuda="Se presenta uno por línea."
          opciones={posibles.map((l) => ({ valor: l.id, texto: l.nombre }))}
          value={linea}
          onChange={(e) => setElegida(e.target.value)}
        />
      )}
      <Presentacion key={`${resto.tipo}/${linea}/${resto.periodo}`} {...resto} linea={linea} />
    </div>
  );
}

function Presentacion({
  tipo,
  periodo,
  linea,
  nombre,
  norma,
  inicio,
  vence,
  ahora,
  cliente,
}: Props & { linea: string }) {
  const usuario = useUsuario();
  const consultas = useQueryClient();
  const vivo = useAhora(30_000, ahora === undefined);
  const clave = ["sucesos", "documentos-a-la-cnrt", tipo, linea, periodo] as const;
  const consulta = useQuery({
    queryKey: clave,
    queryFn: ({ signal }) => leerDocumentos({ tipo, linea, periodo }, { senal: signal, cliente }),
  });
  const [hecho, setHecho] = useState({ mensaje: "", vez: 0 });
  const region = useRef<HTMLDivElement>(null);
  // El formulario que tenía el foco se cierra: pasa a lo que quedó hecho (WCAG 2.4.3).
  useEffect(() => {
    if (hecho.vez > 0) region.current?.focus();
  }, [hecho]);
  const avisar = useCallback((mensaje: string) => setHecho((h) => ({ mensaje, vez: h.vez + 1 })), []);
  const contexto: Contexto = {
    cliente,
    avisar,
    recargar: async () => {
      await consultas.invalidateQueries({ queryKey: clave });
      return consultas.getQueryState(clave)?.status !== "error";
    },
  };
  const que = nombreDelDocumento(tipo);
  const donde = nombreDeLinea(linea);
  const plazo = { nombre, norma, inicio, vence };
  const sinActualizar = hecho.vez > 0 && consulta.isError;

  if (consulta.isError && consulta.data === undefined) {
    return (
      <>
        <Vencimiento {...plazo} ahora={ahora} />
        <p className="sucesos-detalle__nota">Sin los documentos, no se sabe si ya se envió.</p>
        <Seccion consulta={consulta} carga="" error="No pudimos traer los documentos">
          {() => null}
        </Seccion>
      </>
    );
  }
  return (
    <Seccion consulta={consulta} carga={`Cargando los documentos del ${que}…`} error="No pudimos traer los documentos">
      {({ documentos, desfaseDelServidor }) => {
        const reloj = () => ahora ?? new Date(Date.now() + desfaseDelServidor);
        // La hora del servidor, que es la que decide si venció: el reloj del navegador puede estar corrido.
        const instante = ahora ?? new Date(vivo.getTime() + desfaseDelServidor);
        const delPeriodo = documentos.flatMap((d) => d.envios);
        const remision = documentos[0]?.remision;
        return (
          <>
            {remision ? (
              <EstadoDelPeriodo
                nombre={nombre}
                norma={norma}
                inicio={inicio}
                remision={alDia(remision, instante)}
                ahora={instante}
              />
            ) : (
              <Vencimiento {...plazo} ahora={instante} />
            )}
            <div ref={region} className="sucesos-remision__hecho" role="status" tabIndex={-1}>
              {sinActualizar ? `${hecho.mensaje} ${SIN_ACTUALIZAR}` : hecho.mensaje}
            </div>
            {sinActualizar && (
              <BotonDeActualizar recargar={contexto.recargar} alActualizar={() => region.current?.focus()} />
            )}
            {documentos.length === 0 ? (
              // Contrato 7.2.10.2: a quien no ve todas las empresas la API le devuelve la lista vacía, y la web no sabe
              // quién es (`UsuarioWeb` no trae las empresas): no se afirma que no haya ninguno ni cómo está la remisión.
              <p className="sucesos-detalle__nota">
                No se ve ningún {que} emitido de {donde}. Los ve quien tiene todas las empresas y la línea entera en su
                alcance: con menos, puede haber uno enviado que acá no aparece.
              </p>
            ) : (
              <ul className="sucesos-remision__lista" aria-label={`Documentos emitidos de ${donde}`}>
                {documentos.map((d) => (
                  <li key={d.id}>
                    <Documento documento={d} delPeriodo={delPeriodo} reloj={reloj} contexto={contexto} />
                  </li>
                ))}
              </ul>
            )}
            {esDelConcesionario(usuario) && (
              <Accion
                etiqueta={
                  documentos.length === 0
                    ? `Emitir el ${que} de ${donde}`
                    : `Emitir otro ${que} con otra fecha de corte`
                }
                variante={documentos.length === 0 ? "primario" : "fantasma"}
              >
                {(cerrar) => (
                  <FormularioDeEmision
                    periodo={{ tipo, linea, periodo }}
                    donde={donde}
                    reloj={reloj}
                    contexto={contexto}
                    alCerrar={cerrar}
                  />
                )}
              </Accion>
            )}
          </>
        );
      }}
    </Seccion>
  );
}

/**
 * El plazo cuando no se sabe si ya se envió: mientras corre, su reloj; pasado, la fecha a secas, porque «vencido hace…»
 * daría por no cumplida una remisión que puede estarlo.
 */
function Vencimiento({
  nombre,
  norma,
  inicio,
  vence,
  ahora,
}: Pick<Props, "nombre" | "norma" | "inicio" | "vence" | "ahora">) {
  const vivo = useAhora(30_000, ahora === undefined);
  const instante = ahora ?? vivo;
  const fecha = fechaHora(vence.toISOString());
  if (instante.getTime() <= vence.getTime()) {
    return (
      <RelojDePlazo
        nombre={nombre}
        norma={norma}
        inicio={inicio}
        vence={vence}
        ahora={instante}
        pie={`Vence el ${fecha}`}
      />
    );
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: no es un formulario; role="group" nombra el renglón, como el reloj.
    <div role="group" aria-label={nombre}>
      <p className="sucesos-relojes__a-validar-cabeza">
        <span className="sucesos-relojes__a-validar-nombre">{nombre}</span>
        <span className="sucesos-relojes__norma">{norma}</span>
      </p>
      <p className="sucesos-relojes__a-validar-pie">Venció el {fecha}.</p>
    </div>
  );
}

/** Vuelve a leer después de un cambio que se guardó. Si no puede, lo dice al lado y el foco sigue en el botón. */
function BotonDeActualizar({ recargar, alActualizar }: { recargar: Contexto["recargar"]; alActualizar: () => void }) {
  const [leyendo, setLeyendo] = useState(false);
  const [fallo, setFallo] = useState(false);
  async function actualizar() {
    setLeyendo(true);
    setFallo(false);
    const listo = await recargar();
    setLeyendo(false);
    setFallo(!listo);
    // El botón se va con el aviso: el foco pasa a lo que quedó hecho (WCAG 2.4.3).
    if (listo) alActualizar();
  }
  return (
    <div className="sucesos-remision__acciones">
      <BotonOcupable ocupado={leyendo} alPulsar={() => void actualizar()}>
        Actualizar lo que se ve
      </BotonOcupable>
      {fallo && (
        <p className="campo__error" role="alert">
          Todavía no pudimos. Probá de nuevo en un momento.
        </p>
      )}
    </div>
  );
}

/** Cómo está la remisión: el estado en palabras y su reloj. */
function EstadoDelPeriodo({
  nombre,
  norma,
  inicio,
  remision,
  ahora,
}: {
  nombre: string;
  norma: string;
  inicio: Date;
  remision: RemisionDelPeriodo;
  ahora: Date;
}) {
  const { vence, cumplidaEn, aValidarEn } = remision;
  if (remision.estado === "a_validar" && aValidarEn) {
    return <RelojAValidar nombre={nombre} norma={norma} aValidarEn={aValidarEn} vence={vence} />;
  }
  const { texto, tono } = ESTADOS_DE_LA_REMISION[remision.estado];
  return (
    <>
      <p className="sucesos-remision__titulo">
        Estado:{" "}
        <Insignia tono={tono} punto>
          {texto}
        </Insignia>
      </p>
      <RelojDePlazo
        nombre={nombre}
        norma={norma}
        inicio={inicio}
        vence={new Date(vence)}
        cumplido={cumplidaEn ? new Date(cumplidaEn) : null}
        ahora={ahora}
        pie={`${cumplidaEn ? "Vencía" : "Vence"} el ${fechaHora(vence)}`}
      />
    </>
  );
}

function Documento({
  documento,
  delPeriodo,
  reloj,
  contexto,
}: {
  documento: DocumentoALaCnrt;
  delPeriodo: readonly EnvioALaCnrt[];
  reloj: () => Date;
  contexto: Contexto;
}) {
  const puede = puedePresentar(useUsuario(), documento);
  return (
    <article className="sucesos-remision__documento" aria-label={`Documento con corte ${fechaHora(documento.corte)}`}>
      <h3 className="sucesos-remision__titulo">
        Corte <time dateTime={documento.corte}>{fechaHora(documento.corte)}</time>
      </h3>
      <dl className="sucesos-ficha">
        <Fila termino="Emitido" dato>
          {fechaHora(documento.emitidoEn)}
        </Fila>
        <Fila termino="Sucesos" dato>
          {documento.sucesos}
        </Fila>
        <Fila termino="Huella SHA-256 del PDF" dato>
          {documento.huella}
        </Fila>
      </dl>
      {documento.tipo === "registro_semestral" && documento.sucesos > 0 && (
        <ParaLeer documento={documento} puede={puede} />
      )}
      <BotonDeDescarga descarga={pdfDe(documento)} cliente={contexto.cliente}>
        Bajar el PDF
      </BotonDeDescarga>
      {puede && (
        <Accion etiqueta="Registrar el envío" variante={documento.envios.length === 0 ? "primario" : "secundario"}>
          {(cerrar) => <FormularioDeEnvio documento={documento} reloj={reloj} contexto={contexto} alCerrar={cerrar} />}
        </Accion>
      )}
      {documento.envios.length === 0 ? (
        <p className="sucesos-detalle__nota">Sin envíos registrados.</p>
      ) : (
        <ul
          className="sucesos-remision__lista"
          aria-label={`Envíos del documento con corte ${fechaHora(documento.corte)}`}
        >
          {/* Primero el último que se cargó. */}
          {[...documento.envios].reverse().map((e) => (
            <li key={e.id}>
              <Envio envio={e} documento={documento} delPeriodo={delPeriodo} contexto={contexto} />
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

/**
 * Lo que hay que leer del registro antes de mandarlo (Ley 25.326): el filtro no reconoce a todas las personas. La
 * advertencia es para quien lo presenta; a los demás, como la CNRT, solo qué salió «[reservado]».
 */
function ParaLeer({ documento, puede }: { documento: DocumentoALaCnrt; puede: boolean }) {
  const renglones = renglonesReservados(documento.textosReservados);
  return (
    <div className={puede ? "sucesos-remision__leer" : "sucesos-remision__reservados"}>
      {puede && (
        <p>
          <b>Antes de mandarlo, leé en el PDF todas las causas y las medidas.</b> El filtro de datos personales no
          reconoce todos los casos: errores de tipeo, apodos o personas que no están cargadas en el suceso.
        </p>
      )}
      {renglones.length === 0 ? (
        <p>Ninguna causa ni medida salió «[reservado]».</p>
      ) : (
        <>
          <p>Salieron «[reservado]»:</p>
          <ul aria-label="Causas y medidas que salieron «[reservado]»">
            {renglones.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Envio({
  envio,
  documento,
  delPeriodo,
  contexto,
}: {
  envio: EnvioALaCnrt;
  documento: DocumentoALaCnrt;
  delPeriodo: readonly EnvioALaCnrt[];
  contexto: Contexto;
}) {
  const usuario = useUsuario();
  const puede = puedePresentar(usuario, documento);
  const noDecide = porQueNoDecide(usuario, documento, envio, delPeriodo);
  const quien = (actor: string | null) => (esPropio(usuario, actor) ? "Vos" : "Otra persona");
  const { validacion, rechazoAnterior, anulacion, archivo } = envio;
  return (
    <article className="sucesos-remision__envio" aria-label={`Envío del ${fechaHora(envio.enviadoEn)}`}>
      <h4 className="sucesos-remision__titulo">
        Enviado el <time dateTime={envio.enviadoEn}>{fechaHora(envio.enviadoEn)}</time>
        {anulacion && <Insignia tono="alerta">Anulado</Insignia>}
        {envio.aValidar && <Insignia tono="neutro">A validar</Insignia>}
      </h4>
      <dl className="sucesos-ficha">
        <Fila termino="Cargado" dato>
          {fechaHora(envio.registradoEn)}
        </Fila>
        <Fila termino="Canal">{CANALES_DEL_ENVIO[envio.canal] ?? envio.canal}</Fila>
        {envio.destinatario !== null && <Fila termino="Destinatario">{envio.destinatario}</Fila>}
        {envio.constancia !== null && <Fila termino="Constancia">{envio.constancia}</Fila>}
        {envio.registradoPor !== null && <Fila termino="Lo registró">{quien(envio.registradoPor)}</Fila>}
        {!archivo && <Fila termino="Archivo del acuse">Sin archivo</Fila>}
        {rechazoAnterior && (
          <Fila termino="Rechazo anterior del período">
            {fechaHora(rechazoAnterior.decididaEn)}. {rechazoAnterior.fundamento ?? FUNDAMENTO_RESERVADO}
          </Fila>
        )}
        {validacion && (
          <Fila termino="Decisión sobre la hora">
            {DECISIONES[validacion.decision]} el {fechaHora(validacion.decididaEn)}.{" "}
            {validacion.fundamento ?? FUNDAMENTO_RESERVADO}
          </Fila>
        )}
        {anulacion && (
          <>
            <Fila termino="Anulado" dato>
              {fechaHora(anulacion.anuladoEn)}
            </Fila>
            <Fila termino="Causa de la anulación">{causaDe(anulacion.causa)}</Fila>
            {anulacion.motivo !== null && <Fila termino="Motivo de la anulación">{anulacion.motivo}</Fila>}
            {anulacion.anuladoPor !== null && <Fila termino="Lo anuló">{quien(anulacion.anuladoPor)}</Fila>}
          </>
        )}
      </dl>
      {/* La constancia puede llevar datos personales: la API se la da solo al concesionario y audita cada descarga. */}
      {archivo && puede && (
        <BotonDeDescarga descarga={acuseDe(envio, archivo.tipo)} cliente={contexto.cliente}>
          Bajar el acuse
        </BotonDeDescarga>
      )}
      {envio.aValidar && noDecide && <p className="sucesos-detalle__nota">{noDecide}</p>}
      {puede && (
        <>
          <Accion etiqueta="Aprobar o rechazar la hora" corresponde={envio.aValidar && noDecide === null}>
            {(cerrar) => (
              <FormularioDeDecision envio={envio} noDecide={noDecide} contexto={contexto} alCerrar={cerrar} />
            )}
          </Accion>
          <Accion etiqueta="Anular el envío" variante="fantasma" corresponde={anulacion === null}>
            {(cerrar) => <FormularioDeAnulacion envio={envio} contexto={contexto} alCerrar={cerrar} />}
          </Accion>
        </>
      )}
    </article>
  );
}

const FUNDAMENTO_RESERVADO = "El fundamento no se ve con tu acceso.";

/** Baja un archivo de la API con la sesión: un enlace común no llevaría el token. */
function BotonDeDescarga({ descarga, cliente, children }: { descarga: Descarga; cliente: Pedir; children: ReactNode }) {
  const [bajando, setBajando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function bajar() {
    setBajando(true);
    setError(null);
    try {
      const url = URL.createObjectURL(await leerArchivo(descarga, cliente));
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = descarga.nombre;
      enlace.click();
      // El navegador todavía puede estar leyéndolo.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setError(mensajeDe(e));
    }
    setBajando(false);
  }
  return (
    <div className="sucesos-remision__acciones">
      <BotonOcupable ocupado={bajando} alPulsar={() => void bajar()}>
        {children}
      </BotonOcupable>
      {error && (
        <p className="campo__error" role="alert">
          No pudimos bajarlo. {error}
        </p>
      )}
    </div>
  );
}
