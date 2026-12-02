// «Ver datos reservados» en el detalle del suceso (T1-87; REQ-SUC-007 y REQ-SUC-024; Ley 25.326): solo lo ve quien
// tiene el rol `datos_reservados` (esconderlo es comodidad: la API vuelve a exigir el rol y el alcance). Pide el motivo,
// que queda en la auditoría, y muestra testigos, víctimas, lesiones, los documentos reservados y los pedidos de informe
// con sus descargos. Lo leído vive solo en el estado de este componente: no pasa por TanStack Query ni por ninguna
// caché, y se va al ocultarlo, al salir de la página o al pasar a otro suceso (el detalle lo monta con `key` por suceso;
// una respuesta que llega después de desmontarlo se descarta).
import { Boton, EstadoError, type Pedir } from "@crm/ui";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { CampoDeTextoLargo } from "./comun.tsx";
import {
  agenteDe,
  type DatosReservados,
  filasDeContenido,
  filasDePersona,
  leerDatosReservados,
  MOTIVO_MAXIMO,
  rolDePersona,
} from "./datosReservados.ts";
import { fechaHora } from "./detalle.ts";
import { Fila } from "./secciones.tsx";

type Props = { ruta: string; cliente: Pedir };

/** Lleva el foco al primer elemento de `raiz` que cumple el selector. */
const enfocar = (raiz: HTMLElement | null, selector: string) => raiz?.querySelector<HTMLElement>(selector)?.focus();

type Etapa = { tipo: "cerrada" } | { tipo: "motivo" } | { tipo: "leida"; datos: DatosReservados };

export function LecturaReservada({ ruta, cliente }: Props) {
  const [etapa, setEtapa] = useState<Etapa>({ tipo: "cerrada" });
  const [motivo, setMotivo] = useState("");
  const [faltaMotivo, setFaltaMotivo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const volverAlBoton = useRef(false);
  // REQ-SUC-024: si se pasó a otro suceso mientras se leía, la respuesta no se muestra (ni bajo el suceso nuevo).
  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  // El foco sigue a la tarea: al pedir el motivo, al campo; al mostrar los datos, a su título; al ocultarlos, al botón.
  useEffect(() => {
    if (etapa.tipo === "motivo") enfocar(raiz.current, "textarea");
    if (etapa.tipo === "leida") enfocar(raiz.current, "[data-titulo-de-lo-leido]");
    if (etapa.tipo === "cerrada" && volverAlBoton.current) {
      volverAlBoton.current = false;
      enfocar(raiz.current, "button");
    }
  }, [etapa.tipo]);

  const cerrar = () => {
    volverAlBoton.current = true;
    setEtapa({ tipo: "cerrada" });
    setMotivo("");
    setFaltaMotivo(false);
    setError(null);
  };

  async function leer(evento: FormEvent) {
    evento.preventDefault();
    const limpio = motivo.trim();
    if (!limpio) {
      setFaltaMotivo(true);
      enfocar(raiz.current, "textarea");
      return;
    }
    setFaltaMotivo(false);
    setError(null);
    setLeyendo(true);
    const r = await leerDatosReservados(ruta, limpio, cliente);
    if (!montado.current) return;
    setLeyendo(false);
    if (r.ok) {
      setMotivo("");
      setEtapa({ tipo: "leida", datos: r.datos });
    } else {
      setError(r.mensaje);
    }
  }

  return (
    <div ref={raiz} className="sucesos-reservados">
      {etapa.tipo === "cerrada" && (
        <Boton variante="secundario" onClick={() => setEtapa({ tipo: "motivo" })}>
          Ver datos reservados
        </Boton>
      )}
      {etapa.tipo === "motivo" && (
        <MotivoDeLaLectura
          motivo={motivo}
          alCambiar={setMotivo}
          faltaMotivo={faltaMotivo}
          error={error}
          leyendo={leyendo}
          alEnviar={(e) => void leer(e)}
          alCancelar={cerrar}
        />
      )}
      {etapa.tipo === "leida" && <Leidos datos={etapa.datos} alOcultar={cerrar} />}
    </div>
  );
}

type PropsDelMotivo = {
  motivo: string;
  alCambiar: (motivo: string) => void;
  faltaMotivo: boolean;
  error: string | null;
  leyendo: boolean;
  alEnviar: (evento: FormEvent) => void;
  alCancelar: () => void;
};

function MotivoDeLaLectura({ motivo, alCambiar, faltaMotivo, error, leyendo, alEnviar, alCancelar }: PropsDelMotivo) {
  return (
    <form className="sucesos-reservados__motivo" onSubmit={alEnviar} noValidate>
      <CampoDeTextoLargo
        etiqueta="Motivo de la consulta"
        ayuda="Para qué los necesitás. Queda en la auditoría con tu usuario (Ley 25.326)."
        {...(faltaMotivo && { error: "Escribí para qué necesitás verlos" })}
        value={motivo}
        onChange={(e) => alCambiar(e.target.value)}
        maxLength={MOTIVO_MAXIMO}
        rows={3}
        required
      />
      {error && <EstadoError titulo="No pudimos traer los datos reservados">{error}</EstadoError>}
      <div className="sucesos-reservados__acciones">
        <Boton type="submit" variante="primario" cargando={leyendo}>
          Ver los datos
        </Boton>
        <Boton variante="fantasma" onClick={alCancelar} disabled={leyendo}>
          Cancelar
        </Boton>
      </div>
    </form>
  );
}

function Leidos({ datos, alOcultar }: { datos: DatosReservados; alOcultar: () => void }) {
  const titulo = useId();
  return (
    <section className="sucesos-reservados__leidos" aria-labelledby={titulo}>
      <h3 id={titulo} data-titulo-de-lo-leido tabIndex={-1} className="sucesos-reservados__titulo">
        Datos reservados leídos
      </h3>
      <p className="sucesos-detalle__nota">
        Esta consulta quedó en la auditoría. No copies estos datos fuera del sistema.
      </p>

      <h4 className="sucesos-reservados__grupo">Personas</h4>
      {datos.personas.length === 0 ? (
        <p className="sucesos-detalle__nota">No hay testigos, víctimas ni lesionados cargados.</p>
      ) : (
        <ul className="sucesos-reservados__lista" aria-label="Personas del suceso">
          {datos.personas.map((p) => (
            <li key={p.id} className="sucesos-reservados__item">
              <h5 className="sucesos-reservados__nombre">
                {rolDePersona(p.rol)}: {p.nombre ?? p.documento ?? p.legajo ?? "sin nombre"}
              </h5>
              <dl className="sucesos-ficha">
                {filasDePersona(p).map((f) => (
                  <Fila key={f.termino} termino={f.termino}>
                    {f.valor}
                  </Fila>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      )}

      <h4 className="sucesos-reservados__grupo">Denuncia e informe /03</h4>
      {datos.documentos.length === 0 ? (
        <p className="sucesos-detalle__nota">Todavía no se cargó la denuncia ni el informe /03.</p>
      ) : (
        <ul className="sucesos-reservados__lista" aria-label="Documentos reservados">
          {datos.documentos.map((d) => {
            const vigente = d.versiones.at(-1);
            return (
              <li key={d.id} className="sucesos-reservados__item">
                <h5 className="sucesos-reservados__nombre">
                  {d.nombre} <span className="sucesos-mono">{d.formulario}</span>
                </h5>
                {vigente && (
                  <>
                    {d.versiones.length > 1 && (
                      <p className="sucesos-detalle__nota">
                        Versión {vigente.numero} de {d.versiones.length}
                        {vigente.motivo && `: ${vigente.motivo}`}
                      </p>
                    )}
                    <dl className="sucesos-ficha">
                      {filasDeContenido(vigente.contenido).map((f) => (
                        <Fila key={f.termino} termino={f.termino}>
                          {f.valor}
                        </Fila>
                      ))}
                    </dl>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <h4 className="sucesos-reservados__grupo">Pedidos de informe y descargos</h4>
      {datos.pedidosDeInforme.length === 0 ? (
        <p className="sucesos-detalle__nota">No se le pidió informe a ningún agente.</p>
      ) : (
        <ul className="sucesos-reservados__lista" aria-label="Pedidos de informe">
          {datos.pedidosDeInforme.map((p) => (
            <li key={p.id} className="sucesos-reservados__item">
              <h5 className="sucesos-reservados__nombre">{agenteDe(p.agente)}</h5>
              <dl className="sucesos-ficha">
                <Fila termino="Notificado" dato>
                  <time dateTime={p.notificadoEn}>{fechaHora(p.notificadoEn)}</time>
                </Fila>
                {filasDeContenido(p.contenido).map((f) => (
                  <Fila key={`pedido-${f.termino}`} termino={`Pedido: ${f.termino}`}>
                    {f.valor}
                  </Fila>
                ))}
                {p.descargo ? (
                  <>
                    <Fila termino="Descargo recibido" dato>
                      <time dateTime={p.descargo.recibidoEn}>{fechaHora(p.descargo.recibidoEn)}</time>
                    </Fila>
                    {filasDeContenido(p.descargo.contenido).map((f) => (
                      <Fila key={`descargo-${f.termino}`} termino={`Descargo: ${f.termino}`}>
                        {f.valor}
                      </Fila>
                    ))}
                  </>
                ) : (
                  <Fila termino="Descargo">Todavía sin descargo</Fila>
                )}
              </dl>
            </li>
          ))}
        </ul>
      )}

      <div className="sucesos-reservados__acciones">
        <Boton variante="secundario" onClick={alOcultar}>
          Ocultar datos reservados
        </Boton>
      </div>
    </section>
  );
}
