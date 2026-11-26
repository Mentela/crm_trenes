import { Link } from "@tanstack/react-router";
import { clasesDeBoton } from "../componentes/Boton.tsx";
import { EncabezadoPagina } from "../shell/EncabezadoPagina.tsx";

export function NoEncontrada() {
  return (
    <>
      <EncabezadoPagina
        titulo="No encontramos esta página"
        bajada="La dirección no corresponde a ningún módulo ni pantalla del sistema. Puede que el enlace esté mal copiado o que el módulo todavía no exista."
      />
      <p>
        <Link to="/" className={clasesDeBoton("primario")}>
          Ir al panorama
        </Link>
      </p>
    </>
  );
}
