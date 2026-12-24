// Detalle del suceso (T1-37), migrado de la demo (paginas/DetalleSuceso.tsx y componentes/Reloj.tsx) sobre @crm/ui y
// las rutas de T1-22 a T1-32. Se lee como una página de informe: arriba el estado, la clasificación y el lugar; después
// los relojes con su norma, el más comprometido primero (técnico 8.3; contrato 7.6.4 y 24.3.1); los avisos derivados
// (contrato 7.6.1.1 y 7.6.1.2); la normalización (contrato 7.6.4.1; anexo IV 5.2) y el convenio de pasajeros (anexo 4 de los PBCP).
// Al costado, los datos del suceso y cuántos datos reservados hay: testigos, víctimas, lesiones, pedidos de informe y
// descargos son datos personales (Ley 25.326) y acá se cuentan; solo quien tiene el rol `datos_reservados` los ve,
// diciendo para qué, con la lectura auditada de `LecturaReservada.tsx` (T1-87).
// Cada sección carga, falla y se reintenta sola: un aviso que no llega no tapa los relojes.
import {
  Cargando,
  type Columna,
  ErrorDeApi,
  EstadoError,
  EstadoVacio,
  formatearDuracion,
  Insignia,
  Panel,
  type Pedir,
  type PropsDePagina,
  pedir,
  RelojDePlazo,
  Tabla,
  useAhora,
  useUsuario,
} from "@crm/ui";
import { useQuery } from "@tanstack/react-query";
import { leer, leerSiExiste } from "./api.ts";
import { Encabezado, RAIZ_DEL_MODULO } from "./comun.tsx";
import {
  type CantidadDePedidos,
  type CantidadDePersonas,
  type ConvenioDelSuceso,
  canalDe,
  clasificacionDe,
  type DerivacionDelSuceso,
  estadoDeDemanda,
  estadoDelSuceso,
  faltantesDe,
  fechaHora,
  filasDelSuceso,
  investigacionDelSuceso,
  type NormalizacionDelSuceso,
  ordenarRelojes,
  type SucesoDelDetalle,
  tipoDeContacto,
  ubicacionDe,
} from "./detalle.ts";
import { LecturaReservada } from "./LecturaReservada.tsx";
import { RUTA_DE_SUCESOS } from "./modelo.ts";
import { Fila, mensajeDe, PROHIBIDO, Seccion } from "./secciones.tsx";

type Props = PropsDePagina & {
  /** La hora con que se evalúan los relojes (los tests la fijan); sin ella, corre sola cada 30 s. */
  ahora?: Date;
  /** El cliente HTTP (los tests lo reemplazan). */
  cliente?: Pedir;
};

export default function DetalleDelSuceso({ params, ahora, cliente = pedir }: Props) {
  const id = params.id ?? "";
  const ruta = `${RUTA_DE_SUCESOS}/${encodeURIComponent(id)}`;
  const suceso = useQuery({
    queryKey: ["sucesos", id],
    queryFn: ({ signal }) => leer<SucesoDelDetalle>(ruta, { senal: signal, cliente, prohibido: PROHIBIDO }),
  });

  if (suceso.isPending) {
    return (
      <>
        <Encabezado titulo="Detalle del suceso" bajada="Los relojes, los avisos y la normalización de un suceso." />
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
        <Encabezado titulo="Detalle del suceso" bajada="Los relojes, los avisos y la normalización de un suceso." />
        {noExiste ? (
          <EstadoError titulo="No encontramos el suceso">
            No existe, o es de una línea o un ramal fuera de tu alcance. Revisá el enlace o buscalo en el tablero.
          </EstadoError>
        ) : (
          <EstadoError
            titulo="No pudimos traer el suceso"
            alReintentar={() => void suceso.refetch()}
            reintentando={suceso.isFetching}
          >
            {mensajeDe(suceso.error)}
          </EstadoError>
        )}
      </>
    );
  }
  return <Detalle suceso={suceso.data} ruta={ruta} ahora={ahora} cliente={cliente} />;
}

type PropsDelDetalle = { suceso: SucesoDelDetalle; ruta: string; ahora: Date | undefined; cliente: Pedir };

function Detalle({ suceso, ruta, ahora, cliente }: PropsDelDetalle) {
  const estado = estadoDelSuceso(suceso.estado);
  const investigacion = investigacionDelSuceso(suceso.investigacion);
  return (
    <>
      <Encabezado
        titulo={`Suceso ${suceso.numero}`}
        bajada={
          <>
            <Insignia tono={estado.tono} punto>
              {estado.texto}
            </Insignia>{" "}
            <Insignia tono={investigacion.tono}>{investigacion.texto}</Insignia> <b>{clasificacionDe(suceso)}</b>, en{" "}
            <b>{ubicacionDe(suceso)}</b>, ocurrido el{" "}
            <time dateTime={suceso.horaSuceso}>{fechaHora(suceso.horaSuceso)}</time>.
            {suceso.fueraDeLaConcesion && " La ubicación cae fuera de la concesión."}
          </>
        }
      />
      <div className="sucesos-detalle">
        <div className="sucesos-detalle__principal">
          <Relojes suceso={suceso} ahora={ahora} />
          <Avisos ruta={ruta} cliente={cliente} />
          <Normalizacion suceso={suceso} ruta={ruta} cliente={cliente} />
          <Convenio ruta={ruta} cliente={cliente} />
        </div>
        <div className="sucesos-detalle__lateral">
          <EnlaceAlExpediente suceso={suceso} />
          <DatosDelSuceso suceso={suceso} />
          <Reservados ruta={ruta} cliente={cliente} />
        </div>
      </div>
    </>
  );
}

// --- Relojes ------------------------------------------------------------------------------------------------------

function Relojes({ suceso, ahora }: { suceso: SucesoDelDetalle; ahora: Date | undefined }) {
  const vivo = useAhora(30_000, ahora === undefined);
  const instante = ahora ?? vivo;
  const { vigentes, descartados } = ordenarRelojes(suceso.relojes, instante);
  const vencidos = vigentes.filter((r) => r.estado === "vencido").length;
  const porVencer = vigentes.filter((r) => r.estado === "por-vencer").length;
  // Contrato 24.3.1: un reloj a validar no está al día (ni cumplido ni vencido); el resumen lo cuenta aparte.
  const aValidar = vigentes.filter((r) => r.estado === "a-validar").length;
  const resumen = [
    vencidos && `${vencidos} vencido${vencidos === 1 ? "" : "s"}`,
    porVencer && `${porVencer} por vencer`,
    aValidar && `${aValidar} a validar`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Panel titulo="Relojes" detalle={vigentes.length > 0 ? resumen || "Al día" : undefined}>
      {vigentes.length === 0 && descartados.length === 0 ? (
        <EstadoVacio titulo="Sin plazos para este suceso">
          Los relojes aparecen al registrar el suceso: la restitución y el restablecimiento si interrumpe la
          circulación, el hecho relevante si lo es y el expediente siempre.
        </EstadoVacio>
      ) : (
        <div className="sucesos-relojes">
          {vigentes.map((r) =>
            r.estado === "a-validar" && r.aValidarEn ? (
              <RelojAValidar
                key={r.clave}
                nombre={r.nombre}
                norma={r.norma}
                aValidarEn={r.aValidarEn}
                vence={r.vence}
              />
            ) : (
              <RelojDePlazo
                key={r.clave}
                nombre={r.nombre}
                norma={r.norma}
                inicio={new Date(r.inicio)}
                vence={new Date(r.vence)}
                cumplido={r.cumplidoEn ? new Date(r.cumplidoEn) : null}
                ahora={instante}
                pie={r.cumplidoEn ? `Vencía el ${fechaHora(r.vence)}` : `Vence el ${fechaHora(r.vence)}`}
              />
            ),
          )}
          {descartados.length > 0 && (
            <ul className="sucesos-relojes__descartados" aria-label="Relojes descartados">
              {descartados.map((r) => (
                <li key={r.clave}>
                  <span className="sucesos-relojes__nombre">{r.nombre}</span>{" "}
                  <span className="sucesos-relojes__norma">{r.norma}</span>
                  <span>Descartado el {fechaHora(r.descartadoEn)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Panel>
  );
}

/**
 * El reloj del hecho relevante con la hora declarada de un envío retroactivo, a validar por otro usuario (T1-172;
 * Contrato 24.3.1): ni cumplido ni vencido. No se dibuja el reloj de @crm/ui, que con el cumplimiento comprobado (la
 * hora del registro) lo daría por cumplido o cumplido tarde: un renglón quieto con la norma, la insignia y la hora.
 */
function RelojAValidar({
  nombre,
  norma,
  aValidarEn,
  vence,
}: {
  nombre: string;
  norma: string;
  aValidarEn: string;
  vence: string;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: no es un formulario; role="group" nombra el renglón, como el reloj.
    <div role="group" aria-label={nombre} className="sucesos-relojes__a-validar">
      <p className="sucesos-relojes__a-validar-cabeza">
        <span className="sucesos-relojes__a-validar-nombre">{nombre}</span>
        <span className="sucesos-relojes__norma">{norma}</span>
        <Insignia tono="neutro">A validar</Insignia>
      </p>
      <p className="sucesos-relojes__a-validar-pie">
        Envío declarado <time dateTime={aValidarEn}>{fechaHora(aValidarEn)}</time>, a validar por otro usuario. Vencía
        el {fechaHora(vence)}.
      </p>
    </div>
  );
}

type PropsDeSeccion = { ruta: string; cliente: Pedir };

// --- Avisos -------------------------------------------------------------------------------------------------------

const telefonoDe = (telefono: string) => `tel:${telefono.replace(/[^\d+]/g, "")}`;

type Enviado = DerivacionDelSuceso["enviados"][number];

function Avisos({ ruta, cliente }: PropsDeSeccion) {
  const consulta = useQuery({
    queryKey: ["sucesos", ruta, "avisos"],
    queryFn: ({ signal }) =>
      leer<DerivacionDelSuceso>(`${ruta}/avisos`, { senal: signal, cliente, prohibido: PROHIBIDO }),
  });
  return (
    <Panel titulo="Avisos" detalle="Contrato 7.6.1.1 y 7.6.1.2">
      <Seccion consulta={consulta} carga="Cargando los avisos…" error="No pudimos traer los avisos">
        {(derivacion) => {
          if (derivacion.avisos.length === 0 && derivacion.enviados.length === 0) {
            return (
              <EstadoVacio titulo="No hay avisos que derivar">
                Con su clasificación y su lugar, este suceso no obliga a avisar a otras áreas ni a organismos.
              </EstadoVacio>
            );
          }
          const nombres = new Map(derivacion.avisos.map((a) => [a.destino, a.nombre]));
          const columnas: Columna<Enviado>[] = [
            { clave: "destino", titulo: "Destino", celda: (e) => nombres.get(e.destino) ?? e.destino },
            { clave: "destinatario", titulo: "A quién", celda: (e) => e.destinatario, amplia: true },
            { clave: "canal", titulo: "Canal", celda: (e) => canalDe(e.canal) },
            {
              clave: "hora",
              titulo: "Enviado",
              numerica: true,
              celda: (e) => <time dateTime={e.enviadoEn}>{fechaHora(e.enviadoEn)}</time>,
            },
          ];
          return (
            <div className="sucesos-detalle__pila">
              <ul className="sucesos-avisos" aria-label="Avisos que deriva el suceso">
                {derivacion.avisos.map((a) => (
                  <li key={`${a.tipo}-${a.destino}`} className="sucesos-avisos__aviso">
                    <div className="sucesos-avisos__cabeza">
                      <span className="sucesos-avisos__nombre">{a.nombre}</span>
                      <EstadoDelAviso aviso={a} />
                    </div>
                    <p className="sucesos-avisos__motivo">
                      {a.motivo} <span className="sucesos-avisos__norma">{a.norma}</span>
                    </p>
                    {a.enviados.length === 0 && a.contactos.length > 0 && (
                      <ul className="sucesos-avisos__contactos">
                        {a.contactos.map((c) => (
                          <li key={c.id}>
                            {/* WCAG 2.5.3 (Label in Name): el nombre accesible empieza por lo que se ve, así quien
                                maneja la pantalla con la voz lo nombra como lo lee. */}
                            <a
                              href={telefonoDe(c.telefono)}
                              aria-label={`${c.nombre} ${c.telefono}, llamar (${tipoDeContacto(c.tipo)})`}
                            >
                              {c.nombre} <span className="sucesos-mono">{c.telefono}</span>
                            </a>
                            {c.canalAlternativo && (
                              <span className="sucesos-avisos__alternativo">{c.canalAlternativo}</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
              <Tabla
                titulo="Avisos enviados"
                tituloVisible
                columnas={columnas}
                claveDeFila={(e) => e.id}
                estado={{ tipo: "listo", filas: derivacion.enviados }}
                vacio={{ titulo: "Todavía no se envió ningún aviso", texto: "Cada aviso enviado queda acá." }}
              />
            </div>
          );
        }}
      </Seccion>
    </Panel>
  );
}

function EstadoDelAviso({ aviso }: { aviso: DerivacionDelSuceso["avisos"][number] }) {
  if (aviso.enviados.length > 0) return <Insignia tono="exito">Enviado</Insignia>;
  // El hecho relevante se comunica al Concedente y a la CNRT con su propio circuito (contrato 24.3.1).
  if (!aviso.registrable) return <Insignia tono="neutro">Se comunica aparte</Insignia>;
  return aviso.obligatorio ? (
    <Insignia tono="atencion">Pendiente</Insignia>
  ) : (
    <Insignia tono="neutro">Si corresponde</Insignia>
  );
}

// --- Normalización ------------------------------------------------------------------------------------------------

function Normalizacion({ suceso, ruta, cliente }: PropsDeSeccion & { suceso: SucesoDelDetalle }) {
  const consulta = useQuery({
    queryKey: ["sucesos", ruta, "normalizacion"],
    queryFn: ({ signal }) =>
      leerSiExiste<NormalizacionDelSuceso>(`${ruta}/normalizacion`, { senal: signal, cliente, prohibido: PROHIBIDO }),
  });
  const inicio = suceso.inicioTrabajos && <>Inicio de los trabajos: {fechaHora(suceso.inicioTrabajos)}.</>;
  return (
    <Panel titulo="Normalización" detalle="Contrato 7.6.4.1">
      <Seccion consulta={consulta} carga="Cargando la normalización…" error="No pudimos traer la normalización">
        {(normalizacion) =>
          normalizacion ? (
            <dl className="sucesos-ficha">
              <Fila termino="Normalizado">
                <time dateTime={normalizacion.normalizadoEn}>{fechaHora(normalizacion.normalizadoEn)}</time>
              </Fila>
              {suceso.inicioTrabajos && (
                <Fila termino="Inicio de los trabajos">{fechaHora(suceso.inicioTrabajos)}</Fila>
              )}
              <Fila termino="Interrupción">
                {normalizacion.interrupcion
                  ? formatearDuracion(normalizacion.interrupcion.minutos * 60_000)
                  : "No interrumpió la circulación"}
              </Fila>
              <Fila termino="Precaución de velocidad" dato={Boolean(normalizacion.boletinDePrecaucion)}>
                {normalizacion.boletinDePrecaucion ??
                  (normalizacion.fundamentoSinPrecaucion
                    ? `Sin precaución: ${normalizacion.fundamentoSinPrecaucion}`
                    : "Sin daños en la vía")}
              </Fila>
            </dl>
          ) : (
            <EstadoVacio titulo="Todavía no se normalizó">
              {suceso.interrumpe
                ? "Cuando se restablezca la circulación, acá van la hora, la duración de la interrupción y la precaución de velocidad. "
                : "El suceso no interrumpió la circulación. "}
              {inicio}
            </EstadoVacio>
          )
        }
      </Seccion>
    </Panel>
  );
}

// --- Convenio de pasajeros ----------------------------------------------------------------------------------------

type Demanda = ConvenioDelSuceso["demandas"][number];

const COLUMNAS_DE_DEMANDAS: Columna<Demanda>[] = [
  { clave: "tipo", titulo: "Tipo", celda: (d) => (d.tipo === "reclamo" ? "Reclamo" : "Demanda") },
  { clave: "referencia", titulo: "Referencia", celda: (d) => <span className="sucesos-mono">{d.referencia}</span> },
  {
    clave: "recibida",
    titulo: "Recibida",
    numerica: true,
    celda: (d) => <time dateTime={d.recibidaEn}>{fechaHora(d.recibidaEn)}</time>,
  },
  {
    clave: "vence",
    titulo: "Aviso vence",
    numerica: true,
    celda: (d) => <time dateTime={d.vence}>{fechaHora(d.vence)}</time>,
  },
  {
    clave: "estado",
    titulo: "Aviso",
    celda: (d) => {
      const e = estadoDeDemanda(d.estado);
      return <Insignia tono={e.tono}>{e.texto}</Insignia>;
    },
  },
];

function Convenio({ ruta, cliente }: PropsDeSeccion) {
  const consulta = useQuery({
    queryKey: ["sucesos", ruta, "convenio"],
    queryFn: ({ signal }) =>
      leerSiExiste<ConvenioDelSuceso>(`${ruta}/convenio-de-pasajeros`, {
        senal: signal,
        cliente,
        prohibido: PROHIBIDO,
      }),
  });
  return (
    <Panel titulo="Convenio de pasajeros">
      <Seccion
        consulta={consulta}
        carga="Cargando el convenio de pasajeros…"
        error="No pudimos traer el convenio de pasajeros"
      >
        {(vinculo) =>
          vinculo ? (
            <div className="sucesos-detalle__pila">
              <dl className="sucesos-ficha">
                <Fila termino="Convenio">{vinculo.convenio.nombre}</Fila>
                <Fila termino="Operador">{vinculo.convenio.operador}</Fila>
                <Fila termino="Tren" dato>
                  {vinculo.tren}
                </Fila>
                <Fila termino="Norma">{vinculo.convenio.norma}</Fila>
              </dl>
              <Tabla
                titulo="Demandas y reclamos"
                tituloVisible
                columnas={COLUMNAS_DE_DEMANDAS}
                claveDeFila={(d) => d.id}
                estado={{ tipo: "listo", filas: vinculo.demandas }}
                vacio={{
                  titulo: "Sin demandas ni reclamos",
                  texto: "Cada demanda o reclamo que involucre al operador abre su reloj de aviso.",
                }}
              />
            </div>
          ) : (
            <EstadoVacio titulo="Sin convenio de pasajeros">
              El suceso no está vinculado a un tren de pasajeros con convenio. Si lo está, al vincularlo acá van las
              demandas y el reloj de aviso de cada una.
            </EstadoVacio>
          )
        }
      </Seccion>
    </Panel>
  );
}

// --- Datos del suceso ---------------------------------------------------------------------------------------------

/**
 * El expediente del suceso (T1-39) en su propia página: acá solo se enlaza (T1-159). Va al tope de la columna lateral
 * y no en el encabezado para no adelantarse, en el orden del teclado, a los teléfonos de los avisos.
 */
function EnlaceAlExpediente({ suceso }: { suceso: SucesoDelDetalle }) {
  return (
    <Panel titulo="Expediente" detalle="Técnico 8.3.2 y 8.3.3">
      <div className="sucesos-detalle__pila">
        <p className="sucesos-detalle__nota">La presentación, los documentos, las evidencias y la investigación.</p>
        <a className="sucesos-enlace" href={`${RAIZ_DEL_MODULO}/${encodeURIComponent(suceso.id)}/expediente`}>
          Ver el expediente
        </a>
      </div>
    </Panel>
  );
}

function DatosDelSuceso({ suceso }: { suceso: SucesoDelDetalle }) {
  const faltan = faltantesDe(suceso);
  return (
    <Panel titulo="Datos del suceso" detalle="SO-PE-001 V.1.1.1">
      <div className="sucesos-detalle__pila">
        {faltan.length > 0 && (
          <div className="sucesos-detalle__faltan">
            <p>Faltan {faltan.length === 1 ? "un dato" : `${faltan.length} datos`} de los once para informarlo:</p>
            <ul aria-label="Datos que faltan">
              {faltan.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </div>
        )}
        <dl className="sucesos-ficha">
          {filasDelSuceso(suceso).map((f) => (
            <Fila key={f.termino} termino={f.termino} dato={f.dato ?? false}>
              {f.valor}
            </Fila>
          ))}
        </dl>
      </div>
    </Panel>
  );
}

// --- Datos reservados ---------------------------------------------------------------------------------------------

function Reservados({ ruta, cliente }: PropsDeSeccion) {
  // Esconder el botón es comodidad: la API vuelve a exigir el rol y el alcance del suceso (ADR 0004).
  const conElRol = useUsuario()?.roles.includes("datos_reservados") ?? false;
  const opciones = { cliente, prohibido: PROHIBIDO };
  // Cada conteo es su propia consulta con su cargando, su error y su reintento (T1-140): un 403 en uno no tapa el
  // otro ni le quita el reintento.
  const personas = useQuery({
    queryKey: ["sucesos", ruta, "personas", "cantidad"],
    queryFn: ({ signal }) => leer<CantidadDePersonas>(`${ruta}/personas/cantidad`, { ...opciones, senal: signal }),
  });
  const pedidos = useQuery({
    queryKey: ["sucesos", ruta, "pedidos-de-informe", "cantidad"],
    queryFn: ({ signal }) =>
      leer<CantidadDePedidos>(`${ruta}/pedidos-de-informe/cantidad`, { ...opciones, senal: signal }),
  });

  return (
    <Panel titulo="Datos reservados" detalle="Ley 25.326">
      <div className="sucesos-detalle__pila">
        <Seccion consulta={personas} carga="Contando las personas…" error="No pudimos contar las personas">
          {(cantidad) => (
            <dl className="sucesos-ficha sucesos-ficha--cuentas">
              <Fila termino="Testigos" dato>
                {cantidad.testigos}
              </Fila>
              <Fila termino="Víctimas" dato>
                {cantidad.victimas}
              </Fila>
              <Fila termino="Personas con lesiones" dato>
                {cantidad.lesiones}
              </Fila>
            </dl>
          )}
        </Seccion>
        <Seccion
          consulta={pedidos}
          carga="Contando los pedidos de informe…"
          error="No pudimos contar los pedidos de informe"
        >
          {(cantidad) => (
            <dl className="sucesos-ficha sucesos-ficha--cuentas">
              <Fila termino="Pedidos de informe" dato>
                {cantidad.pedidos}
              </Fila>
              <Fila termino="Descargos" dato>
                {cantidad.descargos}
              </Fila>
            </dl>
          )}
        </Seccion>
        {conElRol ? (
          <p className="sucesos-detalle__nota">
            Son datos personales reservados (Ley 25.326). Con tu rol podés verlos diciendo para qué: cada consulta queda
            en la auditoría.
          </p>
        ) : (
          <p className="sucesos-detalle__nota">
            Son datos personales reservados (Ley 25.326): esta pantalla solo dice cuántos hay, nunca quiénes son ni qué
            declararon.
          </p>
        )}
        {/* La key por suceso: el router no vuelve a montar la página al cambiar `$id`, y lo leído de un suceso no puede
            quedar bajo el encabezado de otro (REQ-SUC-024; Ley 25.326). */}
        {conElRol && <LecturaReservada key={ruta} ruta={ruta} cliente={cliente} />}
      </div>
    </Panel>
  );
}
