import {
  avisar,
  Boton,
  Campo,
  Cargando,
  type Columna,
  EstadoError,
  EstadoVacio,
  fechaHoraOficialCorta,
  Insignia,
  Panel,
  RelojDePlazo,
  Tabla,
} from "@crm/ui";
import { BellRing, Download, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { EncabezadoPagina } from "../shell/EncabezadoPagina.tsx";
import "./paginas.css";

// Página de referencia del design system: cada componente base con sus estados, sobre datos de ejemplo.
// La recorren los e2e con axe a 375 y 1280 px, en tema claro y oscuro.

type PasoANivel = { id: string; nombre: string; ramal: string; km: string; tipo: string };

const PASOS_DE_EJEMPLO: PasoANivel[] = [
  { id: "1", nombre: "Calle San Martín", ramal: "F1", km: "12,350", tipo: "Público con barreras" },
  { id: "2", nombre: "Camino rural 7", ramal: "F1", km: "48,910", tipo: "Público sin barreras" },
  { id: "3", nombre: "Acceso a planta", ramal: "F1", km: "103,075", tipo: "Particular" },
];

const columnas: Columna<PasoANivel>[] = [
  { clave: "nombre", titulo: "Paso a nivel", celda: (p) => p.nombre },
  { clave: "ramal", titulo: "Ramal", celda: (p) => <span className="mono">{p.ramal}</span> },
  { clave: "km", titulo: "Km", celda: (p) => p.km, numerica: true },
  { clave: "tipo", titulo: "Tipo", celda: (p) => p.tipo },
];

const H = 3_600_000;

function Ejemplo({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="diseno__ejemplo">
      <h3 className="diseno__subtitulo">{titulo}</h3>
      {children}
    </div>
  );
}

const DATOS_DE_EJEMPLO = (
  <Insignia tono="atencion" punto>
    Datos de ejemplo
  </Insignia>
);

export function SistemaDeDiseno() {
  // Una sola hora de referencia por visita: los relojes muestran sus cuatro estados de forma estable.
  const [ahora] = useState(() => Date.now());
  const [reintentos, setReintentos] = useState(0);

  return (
    <>
      <EncabezadoPagina
        titulo="Sistema de diseño"
        bajada={
          <>
            Los componentes base del CRM con todos sus estados. Colores, tamaños y tiempos salen de <b>tokens.css</b> y
            un test rechaza cualquier valor suelto. Las reglas están en apps/web/DESIGN.md.
          </>
        }
      />

      <Panel titulo="Botones">
        <div className="diseno__fila">
          <Boton variante="primario" icono={<Plus aria-hidden="true" />}>
            Guardar cambios
          </Boton>
          <Boton icono={<Download aria-hidden="true" />}>Exportar</Boton>
          <Boton variante="fantasma">Cancelar</Boton>
          <Boton variante="peligro" icono={<Trash2 aria-hidden="true" />}>
            Anular
          </Boton>
        </div>
        <div className="diseno__fila">
          <Boton tamano="chico">Chico</Boton>
          <Boton disabled>Deshabilitado</Boton>
          <Boton variante="primario" cargando>
            Enviando
          </Boton>
        </div>
      </Panel>

      <Panel titulo="Campos">
        <div className="diseno__grilla">
          <Campo etiqueta="Kilómetro" km ayuda="Con coma decimal, por ejemplo 12,350" placeholder="0,000" />
          <Campo
            etiqueta="Ramal"
            defaultValue="Z9"
            ayuda="Código del ramal, como figura en el anexo III"
            error="Ese ramal no existe en la línea Belgrano. Probá con F1."
          />
          <Campo etiqueta="Línea" defaultValue="Belgrano" disabled />
          <Campo etiqueta="Observaciones" placeholder="Qué se vio en el lugar" />
        </div>
      </Panel>

      <Panel titulo="Tabla" detalle={DATOS_DE_EJEMPLO} alRas>
        <div className="diseno__tablas">
          <Ejemplo titulo="Con filas">
            <Tabla
              titulo="Pasos a nivel del ramal F1"
              columnas={columnas}
              claveDeFila={(p) => p.id}
              estado={{ tipo: "listo", filas: PASOS_DE_EJEMPLO }}
              vacio={{ titulo: "Todavía no hay pasos a nivel" }}
            />
          </Ejemplo>
          <Ejemplo titulo="Cargando">
            <Tabla
              titulo="Pasos a nivel"
              columnas={columnas}
              claveDeFila={(p) => p.id}
              estado={{ tipo: "cargando" }}
              vacio={{ titulo: "Todavía no hay pasos a nivel" }}
            />
          </Ejemplo>
          <Ejemplo titulo="Vacía">
            <Tabla
              titulo="Pasos a nivel"
              columnas={columnas}
              claveDeFila={(p) => p.id}
              estado={{ tipo: "listo", filas: [] }}
              vacio={{
                titulo: "Todavía no hay pasos a nivel",
                texto: "Los pasos a nivel del ramal se cargan desde la ficha de la red.",
                accion: <Boton icono={<Plus aria-hidden="true" />}>Cargar un paso a nivel</Boton>,
              }}
            />
          </Ejemplo>
          <Ejemplo titulo="Con error">
            <Tabla
              titulo="Pasos a nivel"
              columnas={columnas}
              claveDeFila={(p) => p.id}
              estado={{
                tipo: "error",
                mensaje: `El servidor no respondió. Intentos: ${reintentos + 1}.`,
                reintentar: () => setReintentos((n) => n + 1),
              }}
              vacio={{ titulo: "Todavía no hay pasos a nivel" }}
            />
          </Ejemplo>
        </div>
      </Panel>

      <Panel titulo="Estados" alRas>
        <div className="diseno__estados">
          <Ejemplo titulo="Cargando">
            <Cargando etiqueta="Cargando boletines…" />
          </Ejemplo>
          <Ejemplo titulo="Vacío">
            <EstadoVacio titulo="Todavía no hay boletines" accion={<Boton>Redactar un boletín</Boton>}>
              Los boletines de vía que emita el centro de control aparecen acá, del más reciente al más viejo.
            </EstadoVacio>
          </Ejemplo>
          <Ejemplo titulo="Error">
            <EstadoError titulo="No pudimos guardar el aviso" alReintentar={() => undefined}>
              Lo que escribiste sigue en el formulario. Revisá la conexión y volvé a intentar.
            </EstadoError>
          </Ejemplo>
          <Ejemplo titulo="Insignias">
            <div className="diseno__fila">
              <Insignia>Neutra</Insignia>
              <Insignia tono="info">En curso</Insignia>
              <Insignia tono="exito">Cumplido</Insignia>
              <Insignia tono="atencion">Por vencer</Insignia>
              <Insignia tono="alerta" punto>
                Vencido
              </Insignia>
            </div>
          </Ejemplo>
          <Ejemplo titulo="Avisos flotantes">
            <p className="diseno__nota">
              Cualquier pantalla los dispara con <code className="mono">avisar()</code>. Se apilan abajo a la derecha;
              los de error no se van solos.
            </p>
            <div className="diseno__fila">
              <Boton
                icono={<BellRing aria-hidden="true" />}
                onClick={() =>
                  avisar({
                    tono: "exito",
                    titulo: "Guardamos el boletín de vía",
                    detalle: "Quedó en la auditoría con la hora oficial.",
                  })
                }
              >
                Aviso de éxito
              </Boton>
              <Boton
                variante="peligro"
                icono={<BellRing aria-hidden="true" />}
                onClick={() =>
                  avisar({
                    tono: "error",
                    titulo: "No pudimos enviar el informe",
                    detalle: "Lo que cargaste sigue en el formulario. Revisá la conexión y volvé a intentar.",
                  })
                }
              >
                Aviso de error
              </Boton>
            </div>
          </Ejemplo>
        </div>
      </Panel>

      <Panel titulo="Relojes de plazo" detalle={DATOS_DE_EJEMPLO} alRas>
        <div className="diseno__relojes">
          <RelojDePlazo
            nombre="Hecho relevante a la CNRT"
            norma="Contrato 24.3.1 · 24 h"
            inicio={new Date(ahora - 4 * H)}
            vence={new Date(ahora + 20 * H)}
            ahora={new Date(ahora)}
            pie={`Vence el ${fechaHoraOficialCorta(new Date(ahora + 20 * H))} · lo cumple el envío con constancia`}
          />
          <RelojDePlazo
            nombre="Expediente del suceso"
            norma="SO-PE-001 · 5 días hábiles"
            inicio={new Date(ahora - 100 * H)}
            vence={new Date(ahora + 20 * H)}
            ahora={new Date(ahora)}
            pie="Lo cumple el expediente completo, firmado por Seguridad Operacional"
          />
          <RelojDePlazo
            nombre="Informe mensual"
            norma="Contrato 24 · 5 días hábiles"
            inicio={new Date(ahora - 122 * H)}
            vence={new Date(ahora - 2 * H)}
            ahora={new Date(ahora)}
            pie="Vencido: el descargo necesita la constancia de envío"
          />
          <RelojDePlazo
            nombre="Hecho relevante del suceso anterior"
            norma="Contrato 24.3.1 · 24 h"
            inicio={new Date(ahora - 30 * H)}
            vence={new Date(ahora - 6 * H)}
            cumplido={new Date(ahora - 19 * H)}
            ahora={new Date(ahora)}
          />
        </div>
        <Ejemplo titulo="Compacto, en tarjetas y listas">
          <div className="diseno__relojes-compactos">
            {/* El «por vencer» compacto: cifra chica y columna angosta, el estado sigue en palabras (T1-176). */}
            <RelojDePlazo
              nombre="Iniciar la restitución"
              norma="Técnico 8.3.1 · 24 h"
              inicio={new Date(ahora - 20 * H)}
              vence={new Date(ahora + 4 * H)}
              ahora={new Date(ahora)}
              compacto
            />
          </div>
        </Ejemplo>
      </Panel>
    </>
  );
}
