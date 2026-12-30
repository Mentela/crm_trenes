// Los formularios de la presentación a la CNRT (T1-451): emitir, registrar el envío, decidir sobre uno cargado tarde y
// anular. Comparten el marco: cada uno se abre donde está su botón y le da el foco al primer campo; si algo falla dice
// qué, con el foco ahí, y no borra lo cargado; al cerrarse, el foco vuelve al botón o, si la acción ya no corresponde y el
// botón no está, a lo que la contiene (WCAG 2.4.3 y 3.3.1).
import { Boton, Campo, EstadoError, type Pedir, PieDeError, type VarianteBoton } from "@crm/ui";
import { type FormEvent, type ReactNode, type RefObject, useEffect, useId, useRef, useState } from "react";
import { CampoDeSeleccion, CampoDeTextoLargo, Casilla, PieDeAyuda } from "./comun.tsx";
import { fechaHora } from "./detalle.ts";
import { type Faltas, horaLocalOficial } from "./modelo.ts";
import {
  anular,
  CANALES_DEL_ENVIO,
  CAUSAS_DE_LA_ANULACION,
  comoQuedo,
  DECISIONES,
  type DocumentoALaCnrt,
  decidir,
  documentoYPeriodo,
  ENVIO_VACIO,
  type EnvioALaCnrt,
  emitir,
  type Falla,
  faltasDeLaAnulacion,
  faltasDeLaDecision,
  faltasDeLaEmision,
  faltasDelEnvio,
  LARGO_MAXIMO,
  type PeriodoARemitir,
  type Resultado,
  registrarEnvio,
  TIPOS_DE_ACUSE,
} from "./remision.ts";

/** Lo que un formulario necesita de la página. */
export type Contexto = {
  cliente: Pedir;
  /** Vuelve a pedir los documentos del período; `false` si no llegaron y lo que se ve es lo de antes. */
  recargar: () => Promise<boolean>;
  /** Dice qué quedó hecho, y si lo que se ve ya lo muestra, y lleva el foco ahí. */
  avisar: (mensaje: string, alDia: boolean) => void;
};

const opcionesDe = (catalogo: Record<string, string>) =>
  Object.entries(catalogo).map(([valor, texto]) => ({ valor, texto }));

/** El `error` de un campo, solo si lo hay (`exactOptionalPropertyTypes`). */
const errorDe = (mensaje: string | undefined) => (mensaje ? { error: mensaje } : {});

/**
 * Un botón que abre su formulario en el lugar. Con el formulario abierto sigue montado aunque la acción deje de
 * corresponder (otra persona ya decidió): lo cargado no se pierde. Al cerrarlo ya no hay botón: el foco va a `alternativa`.
 */
export function Accion({
  etiqueta,
  variante = "secundario",
  corresponde = true,
  alternativa,
  children,
}: {
  etiqueta: string;
  variante?: VarianteBoton;
  corresponde?: boolean;
  /** Dónde va el foco si al cerrar ya no corresponde: algo que sigue en la página, con `tabIndex={-1}`. */
  alternativa?: RefObject<HTMLElement | null>;
  children: (cerrar: () => void) => ReactNode;
}) {
  const [abierta, setAbierta] = useState(false);
  const boton = useRef<HTMLDivElement>(null);
  const volver = useRef(false);
  useEffect(() => {
    if (abierta || !volver.current) return;
    volver.current = false;
    (boton.current?.querySelector("button") ?? alternativa?.current)?.focus();
  }, [abierta, alternativa]);
  if (abierta) {
    return children(() => {
      volver.current = true;
      setAbierta(false);
    });
  }
  if (!corresponde) return null;
  return (
    <div ref={boton}>
      <Boton variante={variante} onClick={() => setAbierta(true)}>
        {etiqueta}
      </Boton>
    </div>
  );
}

type PropsDelMarco = {
  titulo: string;
  accion: string;
  variante?: VarianteBoton;
  contexto: Contexto;
  /** Por qué ya no se puede guardar: se deja lo cargado a la vista, sin el botón. */
  cerrado?: string | null;
  revisar: () => Faltas;
  /** Guarda y dice qué quedó hecho. */
  guardar: () => Promise<Resultado<string>>;
  alCerrar: () => void;
  children: (faltas: Faltas) => ReactNode;
};

const INVALIDO = 'input[aria-invalid="true"], select[aria-invalid="true"], textarea[aria-invalid="true"]';

const AL_DIA = "Actualizamos lo que se ve: revisalo antes de seguir.";
const DESACTUALIZADO = "Tampoco pudimos actualizar lo que se ve: puede haber cambiado.";

function Marco({
  titulo,
  accion,
  variante = "primario",
  contexto,
  cerrado,
  revisar,
  guardar,
  alCerrar,
  children,
}: PropsDelMarco) {
  const [faltas, setFaltas] = useState<Faltas>({});
  const [falla, setFalla] = useState<Falla | null>(null);
  const [guardando, setGuardando] = useState(false);
  const formulario = useRef<HTMLFormElement>(null);
  const alerta = useRef<HTMLDivElement>(null);
  const idTitulo = useId();

  useEffect(() => {
    formulario.current?.querySelector<HTMLElement>("input, select, textarea")?.focus();
  }, []);
  // Un rechazo lleva el foco al campo que hay que corregir o, si no es de ninguno, a lo que dice por qué.
  useEffect(() => {
    if (Object.keys(faltas).length > 0) formulario.current?.querySelector<HTMLElement>(INVALIDO)?.focus();
    else if (falla) alerta.current?.focus();
  }, [faltas, falla]);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (guardando || cerrado) return;
    const propias = revisar();
    setFalla(null);
    setFaltas(propias);
    if (Object.keys(propias).length > 0) return;
    setGuardando(true);
    const r = await guardar();
    const alDia = r.ok || r.falla.recargar ? await contexto.recargar() : null;
    setGuardando(false);
    if (r.ok) {
      alCerrar();
      contexto.avisar(r.datos, alDia === true);
    } else {
      setFaltas(r.falla.faltas);
      const { mensaje } = r.falla;
      setFalla({ ...r.falla, mensaje: alDia === null ? mensaje : `${mensaje} ${alDia ? AL_DIA : DESACTUALIZADO}` });
    }
  }

  return (
    <form
      ref={formulario}
      className="sucesos-remision__formulario"
      aria-labelledby={idTitulo}
      onSubmit={(e) => void enviar(e)}
      noValidate
    >
      <p className="sucesos-remision__titulo" id={idTitulo}>
        {titulo}
      </p>
      {children(faltas)}
      {falla && (
        <div ref={alerta} tabIndex={-1}>
          <EstadoError titulo={falla.titulo}>{falla.mensaje}</EstadoError>
        </div>
      )}
      {cerrado && <p className="sucesos-detalle__nota">{cerrado}</p>}
      <div className="sucesos-remision__acciones">
        {!cerrado && (
          <Boton type="submit" variante={variante} cargando={guardando}>
            {accion}
          </Boton>
        )}
        <Boton variante="fantasma" onClick={alCerrar} disabled={guardando}>
          {cerrado ? "Cerrar" : "Cancelar"}
        </Boton>
      </div>
    </form>
  );
}

/** Lo que guardó la API, con lo que hay que decir de eso. */
async function con<T>(pedido: Promise<Resultado<T>>, decir: (datos: T) => string): Promise<Resultado<string>> {
  const r = await pedido;
  return r.ok ? { ok: true, datos: decir(r.datos) } : r;
}

/** La hora de un instante con su atajo «Ahora», en hora argentina. */
function CampoDeHora({
  etiqueta,
  ayuda,
  error,
  valor,
  alCambiar,
  reloj,
}: {
  etiqueta: string;
  ayuda: string;
  error: string | undefined;
  valor: string;
  alCambiar: (valor: string) => void;
  reloj: () => Date;
}) {
  return (
    <div className="sucesos-hora">
      <Campo
        etiqueta={etiqueta}
        type="datetime-local"
        ayuda={ayuda}
        value={valor}
        onChange={(e) => alCambiar(e.target.value)}
        required
        {...errorDe(error)}
      />
      <Boton
        tamano="chico"
        variante="fantasma"
        aria-label={`Ahora en «${etiqueta}»`}
        onClick={() => alCambiar(horaLocalOficial(reloj()))}
      >
        Ahora
      </Boton>
    </div>
  );
}

// --- Emitir ---------------------------------------------------------------------------------------------------------

export function FormularioDeEmision({
  periodo,
  donde,
  reloj,
  contexto,
  alCerrar,
}: {
  periodo: PeriodoARemitir;
  /** El nombre de la línea. */
  donde: string;
  reloj: () => Date;
  contexto: Contexto;
  alCerrar: () => void;
}) {
  const [corte, setCorte] = useState(() => horaLocalOficial(reloj()));
  const que = documentoYPeriodo(periodo);
  return (
    <Marco
      titulo={`Emitir el ${que} de ${donde}`}
      accion="Emitir"
      contexto={contexto}
      revisar={() => faltasDeLaEmision(corte)}
      guardar={() =>
        con(emitir(periodo, corte, contexto.cliente), (d) =>
          d.nuevo
            ? `Emitimos el ${que} de ${donde}, con corte ${fechaHora(d.corte)}. Todavía no se mandó: bajá el PDF y enviáselo a la CNRT.`
            : `El ${que} de ${donde} ya estaba emitido con corte ${fechaHora(d.corte)}: es ese mismo documento.`,
        )
      }
      alCerrar={alCerrar}
    >
      {(faltas) => (
        <>
          <CampoDeHora
            etiqueta="Fecha de corte"
            ayuda="Entra lo cargado hasta esta hora, desde que terminó el período. Hora argentina (UTC−3)."
            error={faltas.corte}
            valor={corte}
            alCambiar={setCorte}
            reloj={reloj}
          />
          <p className="sucesos-detalle__nota">
            Lo emitido no se cambia ni se borra: una corrección se emite con otra fecha de corte.
          </p>
        </>
      )}
    </Marco>
  );
}

// --- Registrar el envío ---------------------------------------------------------------------------------------------

export function FormularioDeEnvio({
  documento,
  reloj,
  contexto,
  alCerrar,
}: {
  documento: DocumentoALaCnrt;
  reloj: () => Date;
  contexto: Contexto;
  alCerrar: () => void;
}) {
  const [datos, setDatos] = useState(ENVIO_VACIO);
  const cambiar = (cambios: Partial<typeof datos>) => setDatos((d) => ({ ...d, ...cambios }));
  const idDeLeido = `leido-${useId()}`;
  // El parte no lleva causas ni medidas: solo tipologías, lugares, horas y cantidades (T1-72).
  const hayQueLeer = documento.tipo === "registro_semestral" && documento.sucesos > 0;
  return (
    <Marco
      titulo="Registrar el envío a la CNRT"
      accion="Registrar el envío"
      contexto={contexto}
      revisar={() => faltasDelEnvio(datos, hayQueLeer)}
      guardar={() =>
        con(
          registrarEnvio(documento, datos, contexto.cliente),
          (e) => `Registramos el envío del ${fechaHora(e.enviadoEn)}. ${comoQuedo(e.remision)}`,
        )
      }
      alCerrar={alCerrar}
    >
      {(faltas) => (
        <>
          <p className="sucesos-detalle__nota">
            El sistema no lo manda: anotá acá el envío que ya hiciste. Hacelo dentro de los 15 minutos: después del
            plazo, uno cargado más tarde cumple a la hora en que lo cargás, salvo que traiga el archivo del acuse y un
            Jefe de UP apruebe la hora.
          </p>
          {hayQueLeer && (
            <div className={faltas.leido ? "campo campo--error" : "campo"}>
              <Casilla
                etiqueta="Leí en el PDF todas las causas y todas las medidas, no solo las reservadas."
                checked={datos.leido}
                onChange={(e) => cambiar({ leido: e.target.checked })}
                required
                aria-invalid={faltas.leido ? true : undefined}
                aria-describedby={faltas.leido ? `${idDeLeido}-ayuda ${idDeLeido}` : `${idDeLeido}-ayuda`}
              />
              <PieDeAyuda id={`${idDeLeido}-ayuda`}>
                Si algún texto identifica a una persona, no mandes el registro. Si ya lo mandaste, registrá igual el
                envío.
              </PieDeAyuda>
              {faltas.leido && <PieDeError id={idDeLeido}>{faltas.leido}</PieDeError>}
            </div>
          )}
          <CampoDeHora
            etiqueta="Cuándo se mandó"
            ayuda="Hora argentina (UTC−3), la que muestra el correo o el sello."
            error={faltas.enviadoEn}
            valor={datos.enviadoEn}
            alCambiar={(enviadoEn) => cambiar({ enviadoEn })}
            reloj={reloj}
          />
          <CampoDeSeleccion
            etiqueta="Canal"
            opciones={opcionesDe(CANALES_DEL_ENVIO)}
            vacia="Elegí…"
            value={datos.canal}
            onChange={(e) => cambiar({ canal: e.target.value })}
            required
            {...errorDe(faltas.canal)}
          />
          <Campo
            etiqueta="Destinatario"
            ayuda="La dirección de correo o la mesa de la CNRT."
            value={datos.destinatario}
            onChange={(e) => cambiar({ destinatario: e.target.value })}
            maxLength={500}
            autoComplete="off"
            required
            {...errorDe(faltas.destinatario)}
          />
          <CampoDeTextoLargo
            etiqueta="Constancia"
            ayuda="El acuse, el identificador del correo o el número de trámite o de nota."
            rows={2}
            value={datos.constancia}
            onChange={(e) => cambiar({ constancia: e.target.value })}
            maxLength={1000}
            required
            {...errorDe(faltas.constancia)}
          />
          <Campo
            etiqueta="Archivo del acuse (opcional)"
            ayuda="PDF, JPG o PNG de hasta 700 KB. No se puede borrar después."
            type="file"
            accept={TIPOS_DE_ACUSE.join(",")}
            onChange={(e) => cambiar({ archivo: e.target.files?.[0] ?? null })}
            {...errorDe(faltas.archivo)}
          />
        </>
      )}
    </Marco>
  );
}

// --- Decidir sobre un envío cargado tarde ---------------------------------------------------------------------------

const OPCIONES_DE_DECISION = [
  { valor: "aprobada", texto: "Aprobar: cumple a la hora declarada" },
  { valor: "rechazada", texto: "Rechazar: cumple a la hora en que se cargó" },
];

export function FormularioDeDecision({
  envio,
  noDecide,
  contexto,
  alCerrar,
}: {
  envio: EnvioALaCnrt;
  /** Por qué no puede decidir, si se supo con el formulario abierto. */
  noDecide: string | null;
  contexto: Contexto;
  alCerrar: () => void;
}) {
  const [datos, setDatos] = useState({ decision: "", fundamento: "" });
  return (
    <Marco
      titulo="Decidir sobre la hora declarada"
      accion="Guardar la decisión"
      contexto={contexto}
      cerrado={envio.aValidar ? noDecide : "Este envío ya no está a validar: no hay nada que guardar."}
      revisar={() => faltasDeLaDecision(datos)}
      guardar={() =>
        con(
          decidir(envio, datos, contexto.cliente),
          (e) =>
            `${datos.decision === "aprobada" ? "Aprobaste" : "Rechazaste"} la hora declarada. ${comoQuedo(e.remision)}`,
        )
      }
      alCerrar={alCerrar}
    >
      {(faltas) => (
        <>
          <p>
            Se mandó, según quien lo cargó, el {fechaHora(envio.enviadoEn)}, y se cargó el{" "}
            {fechaHora(envio.registradoEn)}. Mirá el acuse antes de decidir. Se decide una sola vez.
          </p>
          {envio.rechazoAnterior && envio.aValidar && (
            <p>Es la última validación del período: antes se rechazó otro envío, con el fundamento que está arriba.</p>
          )}
          <CampoDeSeleccion
            etiqueta="Decisión"
            opciones={OPCIONES_DE_DECISION}
            vacia="Elegí…"
            value={datos.decision}
            onChange={(e) => setDatos((d) => ({ ...d, decision: e.target.value }))}
            required
            {...errorDe(faltas.decision)}
          />
          <CampoDeTextoLargo
            etiqueta="Fundamento"
            ayuda="Qué prueba, o no, la hora declarada. Lo lee la CNRT: no nombres a ninguna persona."
            rows={3}
            value={datos.fundamento}
            onChange={(e) => setDatos((d) => ({ ...d, fundamento: e.target.value }))}
            maxLength={LARGO_MAXIMO}
            required
            {...errorDe(faltas.fundamento)}
          />
        </>
      )}
    </Marco>
  );
}

// --- Anular ---------------------------------------------------------------------------------------------------------

/** Qué pasa con la decisión del envío que se anula (T1-474): tras un rechazo hay una sola validación más por período. */
function efectoDeAnular({ validacion, rechazoAnterior }: EnvioALaCnrt): string {
  const ultima = "el envío que registres después no se puede validar y cumple a la hora en que se cargue.";
  if (validacion?.decision !== "rechazada") {
    const efecto = "Al anularlo, la aprobación queda sin efecto";
    return rechazoAnterior ? `${efecto} y, como ya hubo un rechazo, ${ultima}` : `${efecto}.`;
  }
  return rechazoAnterior
    ? `Ya hubo otro rechazo antes: ${ultima}`
    : "Anularlo no borra el rechazo: el envío que registres después se puede validar una sola vez más y, si no se aprueba, cumple a la hora en que se cargue.";
}

export function FormularioDeAnulacion({
  envio,
  contexto,
  alCerrar,
}: {
  envio: EnvioALaCnrt;
  contexto: Contexto;
  alCerrar: () => void;
}) {
  const [datos, setDatos] = useState({ causa: "", motivo: "" });
  const { validacion } = envio;
  return (
    <Marco
      titulo="Anular el envío"
      accion="Anular el envío"
      variante="peligro"
      contexto={contexto}
      cerrado={envio.anulacion ? "Este envío ya está anulado: no hay nada que guardar." : null}
      revisar={() => faltasDeLaAnulacion(datos)}
      guardar={() => con(anular(envio, datos, contexto.cliente), (e) => `Anulaste el envío. ${comoQuedo(e.remision)}`)}
      alCerrar={alCerrar}
    >
      {(faltas) => (
        <>
          <p>
            Deja de contar para la remisión y no se puede deshacer: si estaba bien, hay que registrarlo de nuevo. Queda
            en el historial. La CNRT ve siempre que hubo un envío, cuándo se anuló y la causa.
          </p>
          {validacion && (
            <p>
              Ya tiene una decisión: {DECISIONES[validacion.decision].toLowerCase()} el{" "}
              {fechaHora(validacion.decididaEn)}. {efectoDeAnular(envio)}
            </p>
          )}
          <CampoDeSeleccion
            etiqueta="Causa"
            ayuda="Con «Cargado por error» o «Documento equivocado», si no queda otro envío, la CNRT deja de ver el documento. Con las demás, lo sigue viendo, con la causa."
            opciones={opcionesDe(CAUSAS_DE_LA_ANULACION)}
            vacia="Elegí…"
            value={datos.causa}
            onChange={(e) => setDatos((d) => ({ ...d, causa: e.target.value }))}
            required
            {...errorDe(faltas.causa)}
          />
          <CampoDeTextoLargo
            etiqueta="Motivo"
            ayuda="Por qué el envío no vale. No lo ve la CNRT."
            rows={3}
            value={datos.motivo}
            onChange={(e) => setDatos((d) => ({ ...d, motivo: e.target.value }))}
            maxLength={LARGO_MAXIMO}
            required
            {...errorDe(faltas.motivo)}
          />
        </>
      )}
    </Marco>
  );
}
