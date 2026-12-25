// Piezas de las páginas de lectura de sucesos (el detalle de T1-37 y el expediente de T1-39): una sección que carga,
// falla y se reintenta sola, y los renglones de una ficha de datos. Sin sesión o sin permiso no se ofrece reintentar.
import { Cargando, ErrorDeApi, EstadoError, type EstadoTabla, Insignia } from "@crm/ui";
import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { fechaHora } from "./detalle.ts";

/** Lo que se dice con un 403 en una lectura. */
export const PROHIBIDO = "Tu rol no permite ver esta información.";

export const mensajeDe = (error: unknown) =>
  error instanceof ErrorDeApi ? error.message : "Algo falló al pedir los datos. Probá de nuevo.";

/** Sin sesión o sin permiso, reintentar da lo mismo: no se ofrece. */
export const sePuedeReintentar = (error: unknown) =>
  !(error instanceof ErrorDeApi && (error.estado === 401 || error.estado === 403));

/** Los estados de una sección: cargando, error con reintento o su contenido. */
export function Seccion<T>({
  consulta,
  carga,
  error,
  children,
}: {
  consulta: UseQueryResult<T>;
  carga: string;
  error: string;
  children: (datos: T) => ReactNode;
}) {
  if (consulta.isPending) return <Cargando etiqueta={carga} lineas={3} />;
  // Solo sin datos: con TanStack Query v5, un refetch que falla (al volver a la ventana, con la consulta vieja) deja
  // `isError` y conserva `data`. Mirar `isError` primero desmontaría lo que se ve, lo escrito y el foco (WCAG 2.4.3 y 3.2.2).
  if (consulta.data === undefined) {
    return (
      <EstadoError
        titulo={error}
        {...(sePuedeReintentar(consulta.error) && { alReintentar: () => void consulta.refetch() })}
        reintentando={consulta.isFetching}
      >
        {mensajeDe(consulta.error)}
      </EstadoError>
    );
  }
  return <>{children(consulta.data)}</>;
}

/** Un renglón de una ficha de datos (`dl.sucesos-ficha`); `dato` pone el valor en mono. */
export function Fila({ termino, dato = false, children }: { termino: string; dato?: boolean; children: ReactNode }) {
  return (
    <div className="sucesos-ficha__fila">
      <dt>{termino}</dt>
      <dd className={dato ? "sucesos-mono" : undefined}>{children}</dd>
    </div>
  );
}

/** El estado de una `Tabla` de @crm/ui a partir de su consulta: cargando, error con reintento o sus filas. */
export function estadoDeTabla<T, F>(consulta: UseQueryResult<T>, filas: (datos: T) => readonly F[]): EstadoTabla<F> {
  if (consulta.isPending) return { tipo: "cargando" };
  // Solo sin datos: con TanStack Query v5, un refetch que falla (al volver a la ventana, con la consulta vieja) deja
  // `isError` y conserva `data`. Mirar `isError` primero desmontaría lo que se ve, lo escrito y el foco (WCAG 2.4.3 y 3.2.2).
  if (consulta.data === undefined) {
    return {
      tipo: "error",
      mensaje: mensajeDe(consulta.error),
      reintentar: () => void consulta.refetch(),
      reintentando: consulta.isFetching,
    };
  }
  return { tipo: "listo", filas: filas(consulta.data) };
}

/**
 * Un reloj con la hora declarada de un envío retroactivo, a validar por otro usuario: el del hecho relevante (T1-172;
 * Contrato 24.3.1) y el de la remisión a la CNRT (T1-451): ni cumplido ni vencido. No se dibuja el reloj de @crm/ui, que con el cumplimiento comprobado (la
 * hora del registro) lo daría por cumplido o cumplido tarde: un renglón quieto con la norma, la insignia y la hora.
 */
export function RelojAValidar({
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
