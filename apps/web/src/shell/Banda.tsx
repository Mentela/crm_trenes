import { Link } from "@tanstack/react-router";
import { Moon } from "lucide-react";
import { useEffect, useState } from "react";
import { Boton } from "../componentes/Boton.tsx";
import { aplicarTema, type Tema, temaGuardado } from "./tema.ts";

function ContenidoDeMarca() {
  return (
    <>
      {/* El alto lo fija la banda (tokens); el ancho sale de la proporción del SVG. */}
      <img className="banda__logo" src="/marca/previ-blanco.svg" alt="previ" />
      <img className="banda__isologo" src="/marca/previ-isologo-blanco.svg" alt="previ" />
      <span className="banda__filete" aria-hidden="true" />
      <span className="banda__titulo">
        <b>CRM ferroviario</b>
        <span className="banda__lineas">Belgrano · San Martín · Urquiza</span>
      </span>
    </>
  );
}

/** Logo de previ y nombre del sistema. Con sesión es un enlace al panorama; en el acceso, solo la firma. */
export function Marca({ enlace = true }: { enlace?: boolean }) {
  if (!enlace) {
    return (
      <span className="banda__marca">
        <ContenidoDeMarca />
      </span>
    );
  }
  return (
    <Link to="/" className="banda__marca">
      <ContenidoDeMarca />
    </Link>
  );
}

/** Conmutador del tema nocturno: la elección queda en este navegador. */
export function ConmutadorDeTema() {
  const [tema, setTema] = useState<Tema>(temaGuardado);
  useEffect(() => aplicarTema(tema), [tema]);
  return (
    <Boton
      variante="fantasma"
      className="banda__tema"
      icono={<Moon aria-hidden="true" />}
      aria-pressed={tema === "oscuro"}
      onClick={() => setTema(tema === "oscuro" ? "claro" : "oscuro")}
    >
      <span className="banda__tema-texto">Tema oscuro</span>
    </Boton>
  );
}
