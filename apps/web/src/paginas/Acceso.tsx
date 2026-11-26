import { CircleAlert, CircleCheck, Clock, LogIn, LogOut } from "lucide-react";
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react";
import { Boton } from "../componentes/Boton.tsx";
import { Cargando } from "../componentes/Cargando.tsx";
import { Insignia } from "../componentes/Insignia.tsx";
import { Panel } from "../componentes/Panel.tsx";
import { useVueltaDeCache } from "../componentes/useVueltaDeCache.ts";
import { textoDelPie } from "../logica/pie.ts";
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
        <span>{textoDelPie(import.meta.env.DEV)}</span>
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

type PropsAviso = {
  tono: Tono;
  titulo: string;
  children: ReactNode;
  /** El aviso del motivo, que existe desde la carga: recibe el foco al montar para que el lector de pantalla lo lea. */
  ref?: Ref<HTMLDivElement>;
};

function Aviso({ tono, titulo, children, ref }: PropsAviso) {
  // Lo que pide actuar (venció, falló) interrumpe al lector de pantalla; la confirmación de salida, no.
  return (
    <div ref={ref} className={`aviso aviso--${tono}`} role={tono === "exito" ? "status" : "alert"} tabIndex={-1}>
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
  /**
   * Con `cierre-incompleto`: vuelve a pedirle a Keycloak que cierre la sesión. Si falla (lanza), la pantalla lo dice.
   * Sin esto, la pantalla ofrece ingresar como siempre.
   */
  alReintentarCierre?: (() => Promise<void>) | undefined;
};

/** Pantalla de acceso: la portada del informe. Una sola acción, el motivo si lo hay y qué ve cada cuenta. */
export function PantallaAcceso({ motivo, volver, alIngresar, alReintentarCierre }: Props) {
  useTitulo("Acceso");
  const [abriendo, setAbriendo] = useState(false);
  const [fallo, setFallo] = useState(false);
  const avisoDelMotivo = useRef<HTMLDivElement>(null);
  const reintentarCierre = motivo === "cierre-incompleto" ? alReintentarCierre : undefined;

  // Volver con «atrás» desde Keycloak restaura la página de la caché tal como quedó: el botón no sigue ocupado.
  useVueltaDeCache(() => setAbriendo(false));

  // Un aviso que ya está al cargar la página no se anuncia solo: el foco lo lleva al lector de pantalla. El que
  // aparece después (un fallo al apretar el botón) se anuncia por su rol y el foco queda en el botón.
  useEffect(() => {
    avisoDelMotivo.current?.focus();
  }, []);

  const actuar = async () => {
    if (abriendo) return;
    setAbriendo(true);
    setFallo(false);
    try {
      await (reintentarCierre ? reintentarCierre() : alIngresar());
    } catch {
      setFallo(true);
      setAbriendo(false);
    }
  };

  let aviso: ReactNode = null;
  let textoBoton = "Ingresar";
  if (fallo && reintentarCierre) {
    aviso = (
      <Aviso tono="alerta" titulo="Seguimos sin poder cerrar la sesión en el acceso único">
        El servicio de identidad de la concesión no responde. Probá de nuevo en un momento; si la computadora es
        compartida, cerrá el navegador.
      </Aviso>
    );
  } else if (fallo) {
    aviso = (
      <Aviso tono="alerta" titulo="No pudimos abrir el acceso">
        El servicio de identidad de la concesión no responde. Revisá la conexión y probá de nuevo en un momento.
      </Aviso>
    );
  } else if (motivo === "cierre-incompleto") {
    aviso = (
      <Aviso ref={avisoDelMotivo} tono="alerta" titulo="No pudimos cerrar la sesión en el acceso único">
        Reintentá o cerrá el navegador. En este navegador tu sesión ya está cerrada, pero el acceso único de la
        concesión no respondió y podría dejar entrar sin contraseña a quien use esta computadora.
      </Aviso>
    );
  } else if (motivo === "vencida") {
    textoBoton = "Ingresar de nuevo";
    aviso = (
      <Aviso ref={avisoDelMotivo} tono="atencion" titulo="Tu sesión venció">
        Por seguridad, la sesión se cierra después de un rato sin uso. Ingresá de nuevo y <Destino volver={volver} />.
      </Aviso>
    );
  } else if (motivo === "salida") {
    textoBoton = "Ingresar de nuevo";
    aviso = (
      <Aviso ref={avisoDelMotivo} tono="exito" titulo="Cerraste la sesión">
        Si la computadora es compartida, cerrá también el navegador.
      </Aviso>
    );
  } else if (motivo === "error") {
    textoBoton = "Reintentar el ingreso";
    aviso = (
      <Aviso ref={avisoDelMotivo} tono="alerta" titulo="No pudimos completar el ingreso">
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
            icono={reintentarCierre ? <LogOut aria-hidden="true" /> : <LogIn aria-hidden="true" />}
            cargando={abriendo}
            onClick={() => void actuar()}
          >
            {reintentarCierre ? "Reintentar el cierre" : textoBoton}
          </Boton>
          <p className="acceso__nota">
            {reintentarCierre
              ? "Te lleva al acceso único para cerrar la sesión ahí también y te trae de vuelta acá."
              : "Te lleva al acceso único de la concesión y te trae de vuelta acá."}
          </p>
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
