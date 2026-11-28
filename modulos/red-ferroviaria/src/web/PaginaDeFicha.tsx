// Página de la ficha de una ubicación (REQ-RED-035): `/modulos/red/ficha/<fecha>/<ramal>/<km>`. La dirección lleva la
// fecha porque la red no tiene «ahora»: la misma dirección muestra siempre lo que regía ese día (REQ-RED-033), así se
// puede citar en un informe o abrir desde un suceso.
import { clasesDeBoton, EstadoError, Panel, type PropsDePagina } from "@crm/ui";
import { Encabezado } from "./comun.tsx";
import { FichaDeLaUbicacion } from "./Ficha.tsx";
import { fechaCorta, kmCorto, nombreDeRamal, parametrosDeFicha, RAIZ_DEL_MODULO } from "./modelo.ts";

const enlaceALaTira = (texto: string) => (
  <a className={clasesDeBoton("secundario")} href={RAIZ_DEL_MODULO}>
    {texto}
  </a>
);

export default function PaginaDeFicha({ params }: PropsDePagina) {
  const ubicacion = parametrosDeFicha(params);
  if (!ubicacion) {
    return (
      <>
        <Encabezado titulo="Ficha de ubicación" bajada="Todo lo que regía en un punto de la red a una fecha." />
        <EstadoError
          titulo="Esta dirección no es una ubicación de la red"
          accion={enlaceALaTira("Ir a la tira del ramal")}
        >
          La ficha se abre con la fecha (AAAA-MM-DD), el ramal y el km con punto decimal: por ejemplo
          /ficha/2027-03-01/f1/12.345. Elegí el km desde la tira del ramal.
        </EstadoError>
      </>
    );
  }
  return (
    <>
      <Encabezado
        titulo={`Ficha del km ${kmCorto(ubicacion.km)}`}
        bajada={
          <>
            Ramal <b>{nombreDeRamal(ubicacion.ramal)}</b> al <b>{fechaCorta(ubicacion.fecha)}</b>: todo lo que regía en
            ese punto ese día (técnico 9.2.1 inc. 2 y 25.3.7.10; anexo IV 5).
          </>
        }
        extra={enlaceALaTira("Ver la tira del ramal")}
      />
      <Panel titulo="Lo que regía en el km">
        <FichaDeLaUbicacion ubicacion={ubicacion} />
      </Panel>
    </>
  );
}
