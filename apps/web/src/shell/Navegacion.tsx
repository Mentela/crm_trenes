import { Link } from "@tanstack/react-router";
import { LayoutDashboard } from "lucide-react";
import { useId } from "react";
import { modulosPorArea } from "../logica/catalogo.ts";
import { ICONO_DE_MODULO } from "./iconos.ts";

type Props = {
  /** Se llama al elegir un destino: el menú del teléfono se cierra. */
  alElegir?: () => void;
};

/** Navegación por módulo, agrupada por área. El destino actual lleva aria-current="page" (lo pone Link). */
export function Navegacion({ alElegir }: Props) {
  const base = useId();
  return (
    <nav className="nav" aria-label="Módulos">
      <Link to="/" className="nav__enlace" activeOptions={{ exact: true }} onClick={alElegir}>
        <LayoutDashboard aria-hidden="true" />
        <span className="nav__nombre">Panorama</span>
      </Link>
      {modulosPorArea().map(({ area, modulos }) => (
        <div className="nav__grupo" key={area.id}>
          <p className="nav__area" id={`${base}-${area.id}`}>
            {area.nombre}
          </p>
          <ul className="nav__lista" aria-labelledby={`${base}-${area.id}`}>
            {modulos.map((m) => {
              const Icono = ICONO_DE_MODULO[m.codigo];
              return (
                <li key={m.slug}>
                  <Link to="/modulos/$slug" params={{ slug: m.slug }} className="nav__enlace" onClick={alElegir}>
                    {Icono && <Icono aria-hidden="true" />}
                    <span className="nav__nombre">{m.nombre}</span>
                    <span className="nav__etapa">etapa {m.etapa}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
