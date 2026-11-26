import { CircleAlert, CircleCheck, Clock, LogIn } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Boton } from "../componentes/Boton.tsx";
import { Cargando } from "../componentes/Cargando.tsx";
import { Insignia } from "../componentes/Insignia.tsx";
import { Panel } from "../componentes/Panel.tsx";
import { destinoDeRetorno } from "../sesion/retorno.ts";
import type { MotivoDeAcceso } from "../sesion/sesion.ts";
import { Marca } from "../shell/Banda.tsx";
import { useTitulo } from "../shell/EncabezadoPagina.tsx";
import "../shell/shell.css";
import "./acceso.css";

/**
 * Marco de las pantallas sin sesión: la banda de previ (sin navegación ni controles) y una columna de informe. El
 * tema se elige en el menú de cuenta (T0-35); acá rige el que quedó guardado o, con «Sistema», el del sistema.
 */
export function MarcoDeAcceso({ children }: { children: ReactNode }) {
  return (
    <div className="acceso">
      <header className="banda">
        <Marca />
      </header>
      <main id="contenido" className="acceso__cuerpo" tabIndex={-1}>
        {children}
      </main>
      <footer className="pie">
        <span>CRM ferroviario · en construcción, etapa 0</span>
      </footer>
    </div>
  );
}

type Tono = "atencion" | "exito" | "alerta";

const ICONO_DE_TONO: Record<Tono, ReactNode> = {
  atencion: <Clock aria-hidden="true" className="aviso__icono" />,
  exito: <CircleCheck aria-hidden="true" className="aviso__icono" />,
  alerta: <CircleAlert aria-hidden="true" className="aviso__icono" />,
};

function Aviso({ tono, titulo, children }: { tono: Tono; titulo: string; children: ReactNode }) {
  // Lo que pide actuar (venció, falló) interrumpe al lector de pantalla; la confirmación de salida, no.
  return (
    <div className={`aviso aviso--${tono}`} role={tono === "exito" ? "status" : "alert"}>
      {ICONO_DE_TONO[tono]}
      <div>
        <p className="aviso__titulo">{titulo}</p>
        <p className="aviso__texto">{children}</p>
      </div>
    </div>
  );
}

function Destino({ volver }: { volver: string | undefined }) {
  const destino = destinoDeRetorno(volver);
  if (destino.tipo === "panorama") return <>volvés al panorama</>;
  if (destino.tipo === "modulo") {
    return (
      <>
        volvés a <b>{destino.nombre}</b>
      </>
    );
  }
  return (
    <>
      volvés a <code>{destino.ruta}</code>
    </>
  );
}

/** Qué ve cada cuenta: el alcance por empresa, línea y ramal de ADR 0004, con la norma que lo pide. */
const PERFILES: { nombre: string; texto: string; norma?: string; soloLectura?: boolean }[] = [
  { nombre: "Concesionario", texto: "Toda la red: las tres líneas y todos sus ramales." },
  { nombre: "Subcontratista de ramal", texto: "Solo los ramales que tiene a cargo." },
  {
    nombre: "Operador con acceso abierto",
    texto: "Solo lo de su empresa, en las líneas donde opera.",
    norma: "Contrato 7.2.10.2",
  },
  {
    nombre: "CNRT",
    texto: "Tráfico y mantenimiento, sin modificar nada. Cada consulta queda auditada.",
    norma: "Técnico 10.2",
    soloLectura: true,
  },
];

type Props = {
  motivo?: MotivoDeAcceso | undefined;
  /** Ruta a la que se vuelve después de ingresar. */
  volver?: string | undefined;
  /** Va al acceso único (Keycloak). Si falla antes de salir de la página, la pantalla lo dice. */
  alIngresar: () => void | Promise<void>;
};

/** Pantalla de acceso: la portada del informe. Una sola acción, el motivo si lo hay y qué ve cada cuenta. */
export function PantallaAcceso({ motivo, volver, alIngresar }: Props) {
  useTitulo("Acceso");
  const [abriendo, setAbriendo] = useState(false);
  const [fallo, setFallo] = useState(false);

  // Volver con «atrás» desde Keycloak restaura la página de la caché tal como quedó: el botón no sigue ocupado.
  useEffect(() => {
    const alMostrar = (evento: PageTransitionEvent) => {
      if (evento.persisted) setAbriendo(false);
    };
    window.addEventListener("pageshow", alMostrar);
    return () => window.removeEventListener("pageshow", alMostrar);
  }, []);

  const ingresar = async () => {
    if (abriendo) return;
    setAbriendo(true);
    setFallo(false);
    try {
      await alIngresar();
    } catch {
      setFallo(true);
      setAbriendo(false);
    }
  };

  let aviso: ReactNode = null;
  let textoBoton = "Ingresar";
  if (fallo) {
    aviso = (
      <Aviso tono="alerta" titulo="No pudimos abrir el acceso">
        El servicio de identidad de la concesión no responde. Revisá la conexión y probá de nuevo en un momento.
      </Aviso>
    );
  } else if (motivo === "vencida") {
    textoBoton = "Ingresar de nuevo";
    aviso = (
      <Aviso tono="atencion" titulo="Tu sesión venció">
        Por seguridad, la sesión se cierra después de un rato sin uso. Ingresá de nuevo y <Destino volver={volver} />.
      </Aviso>
    );
  } else if (motivo === "salida") {
    textoBoton = "Ingresar de nuevo";
    aviso = (
      <Aviso tono="exito" titulo="Cerraste la sesión">
        Si la computadora es compartida, cerrá también el navegador.
      </Aviso>
    );
  } else if (motivo === "error") {
    textoBoton = "Reintentar el ingreso";
    aviso = (
      <Aviso tono="alerta" titulo="No pudimos completar el ingreso">
        El acceso único devolvió un error o el enlace ya se había usado. Probá de nuevo; si vuelve a pasar, avisá a
        sistemas.
      </Aviso>
    );
  }

  return (
    <MarcoDeAcceso>
      <section className="acceso__portada" aria-labelledby="acceso-titulo">
        <header className="encabezado">
          <div className="encabezado__texto">
            <h1 className="encabezado__titulo" id="acceso-titulo">
              Ingresá al CRM ferroviario
            </h1>
            <p className="encabezado__bajada">
              El sistema de gestión de la concesión <b>Belgrano, San Martín y Urquiza</b>. Entrás con la cuenta que te
              dio la concesión; tu empresa, tu línea y tu ramal deciden qué ves.
            </p>
          </div>
        </header>
        {aviso}
        <div className="acceso__accion">
          <Boton
            variante="primario"
            icono={<LogIn aria-hidden="true" />}
            cargando={abriendo}
            onClick={() => void ingresar()}
          >
            {textoBoton}
          </Boton>
          <p className="acceso__nota">Te lleva al acceso único de la concesión y te trae de vuelta acá.</p>
        </div>
      </section>

      <Panel titulo="Qué ve cada cuenta" alRas>
        <ul className="perfiles">
          {PERFILES.map((p) => (
            <li key={p.nombre} className="perfil">
              <p className="perfil__cabeza">
                <span className="perfil__nombre">{p.nombre}</span>
                {p.norma && <span className="perfil__norma">{p.norma}</span>}
                {p.soloLectura && <Insignia>Solo lectura</Insignia>}
              </p>
              <p className="perfil__texto">{p.texto}</p>
            </li>
          ))}
        </ul>
      </Panel>
    </MarcoDeAcceso>
  );
}

/** Mientras se canjea el código por los tokens, al volver de Keycloak. */
export function PantallaRetorno() {
  useTitulo("Ingresando");
  return (
    <MarcoDeAcceso>
      <section className="acceso__portada" aria-labelledby="retorno-titulo">
        <header className="encabezado">
          <div className="encabezado__texto">
            <h1 className="encabezado__titulo" id="retorno-titulo">
              Completando el ingreso
            </h1>
            <p className="encabezado__bajada">Validamos tu cuenta con el acceso único de la concesión.</p>
          </div>
        </header>
        <Cargando etiqueta="Completando el ingreso…" lineas={2} />
      </section>
    </MarcoDeAcceso>
  );
}
