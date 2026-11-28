// La ficha de una ubicación a una fecha (REQ-RED-035; técnico 9.2.1 inc. 2 y 25.3.7.10; anexo IV 5): todo lo que regía
// en ese punto ese día, leído de `GET /red/ficha`. La usan la tira (al tocar un km) y la página de la ficha.
import { Cargando, EstadoError, EstadoVacio, Insignia } from "@crm/ui";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useId } from "react";
import { DISTANCIA_DE_LA_FICHA_KM, obtenerFicha } from "./api.ts";
import { mensajeDe } from "./comun.tsx";
import {
  type Cercano,
  cercanosDe,
  claveDeSituacion,
  distanciaCorta,
  type FichaDeUbicacion,
  fechaCorta,
  kmCorto,
  NOMBRE_DE_RESPONSABLE,
  NOMBRE_DE_VIA,
  nombreDeRamal,
  rangoDeKm,
  type TipoDeMarca,
  type UbicacionPedida,
  VISTA_DE_SITUACION,
} from "./modelo.ts";

type Responsable = NonNullable<FichaDeUbicacion["responsables"]>["mantenimiento"];
type Segmentos<V> = "sin dato" | readonly { segmentoId: string; via: string; valor: V }[];

/** La consulta de la ficha: la comparten la tira y la página, así una misma ubicación se pide una vez. */
export const claveDeFicha = ({ fecha, ramal, km }: UbicacionPedida) => ["red", "ficha", fecha, ramal, km] as const;

/** Una sección de la ficha con su título (h3) y sus datos. */
function Seccion({ titulo, children }: { titulo: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="red-ficha__seccion" aria-labelledby={id}>
      <h3 className="red-ficha__titulo" id={id}>
        {titulo}
      </h3>
      {children}
    </section>
  );
}

/** Un dato de una lista de definiciones: el término y su valor. */
function Dato({ termino, children }: { termino: string; children: ReactNode }) {
  return (
    <div className="red-ficha__dato">
      <dt>{termino}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function textoDeResponsable(r: Responsable): string {
  const instrumento = `${r.instrumento.acto}${r.instrumento.fecha ? ` del ${fechaCorta(r.instrumento.fecha)}` : ""}`;
  const autorizacion = r.autorizacion
    ? `; autorizado por ${r.autorizacion.acto} del ${fechaCorta(r.autorizacion.fecha)}`
    : "";
  return `${r.empresa} · ${NOMBRE_DE_RESPONSABLE[r.tipo]}${r.porDefecto ? ", por defecto" : ""} (${instrumento}${autorizacion})`;
}

/** Una capa en el km: un renglón por vía, o «Sin dato» (contrato 5.2.7: no se completa con el valor de al lado). */
function Capa<V>({ segmentos, texto }: { segmentos: Segmentos<V>; texto: (valor: V) => string }) {
  if (segmentos === "sin dato" || segmentos.length === 0) return <>Sin dato</>;
  return (
    <>
      {segmentos.map((s) => (
        <span key={s.segmentoId} className="red-ficha__segmento">
          {NOMBRE_DE_VIA[s.via] ?? s.via}: {texto(s.valor)}
        </span>
      ))}
    </>
  );
}

const clase = (c: string | null) => c ?? "sin dato";

type ValorDeClaseConMeta = {
  recibida: string | null;
  actual: string | null;
  exigida: string | null;
};

function textoDeClase(valor: ValorDeClaseConMeta, meta: string | null): string {
  const partes = [
    `recibida ${clase(valor.recibida)}`,
    `actual ${clase(valor.actual)}`,
    `exigida ${clase(valor.exigida)}`,
  ];
  if (meta) partes.push(`meta ${meta}`);
  return partes.join(" · ");
}

function TramoYSituacion({ ficha }: { ficha: FichaDeUbicacion }) {
  const situacion = claveDeSituacion(ficha.situacion);
  const vista = VISTA_DE_SITUACION[situacion];
  if (!ficha.dentro || !ficha.tramo) {
    return (
      <Seccion titulo="Tramo y situación">
        <p className="red-ficha__aviso">
          <Insignia tono={vista.tono} punto>
            {vista.texto}
          </Insignia>
        </p>
        <p className="red-ficha__nota">
          El km {kmCorto(ficha.km)} del ramal {nombreDeRamal(ficha.ramal)} no está en ningún tramo concesionado a esa
          fecha: la concesión abarca los tramos del anexo I del PBCP y los que el Concedente afecte por acto (PBCG
          3.2.2.1).
        </p>
      </Seccion>
    );
  }
  const { tramo } = ficha;
  const detalle = typeof ficha.situacion === "object" && ficha.situacion !== null ? ficha.situacion : null;
  return (
    <Seccion titulo="Tramo y situación">
      <dl className="red-ficha__datos">
        <Dato termino="Tramo">
          <span className="mono">{rangoDeKm(tramo.kmDesde, tramo.kmHasta)}</span> · tramo {tramo.tramoId}
        </Dato>
        <Dato termino="Origen">
          {tramo.origen.tipo === "anexo-i"
            ? `Anexo I del PBCP, p. ${tramo.origen.pagina}, fila ${tramo.origen.fila}`
            : `Acto ${tramo.origen.acto} del ${fechaCorta(tramo.origen.fecha)}`}
        </Dato>
        <Dato termino="Situación">
          <Insignia tono={vista.tono} punto>
            {vista.texto}
          </Insignia>
          {detalle?.causa ? ` · ${detalle.causa}` : ""}
        </Dato>
        {detalle && <Dato termino="Rige desde">{fechaCorta(detalle.vigenteDesde)}</Dato>}
        {detalle?.habilitacion && (
          <Dato termino="Habilitación">
            Obra {detalle.habilitacion.obra}, {detalle.habilitacion.acto} del {fechaCorta(detalle.habilitacion.fecha)}
          </Dato>
        )}
      </dl>
    </Seccion>
  );
}

const TIPOS: readonly { tipo: TipoDeMarca; titulo: string }[] = [
  { tipo: "estacion", titulo: "Estaciones" },
  { tipo: "paso-a-nivel", titulo: "Pasos a nivel" },
  { tipo: "obra-de-arte", titulo: "Obras de arte" },
];

function Cerca({ ficha }: { ficha: FichaDeUbicacion }) {
  const cercanos = cercanosDe(ficha);
  const titulo = `A menos de ${distanciaCorta(ficha.distanciaKm)}`;
  if (cercanos.length === 0) {
    return (
      <Seccion titulo={titulo}>
        <EstadoVacio
          titulo={`No hay estaciones, pasos a nivel ni obras de arte a menos de ${distanciaCorta(ficha.distanciaKm)}`}
        >
          Se buscan en el mismo ramal, a la fecha de la ficha. Los PaN y las OdA entran con la importación del anexo 1
          del PBCP de cada línea.
        </EstadoVacio>
      </Seccion>
    );
  }
  const texto = (c: Cercano) => `${c.nombre} · ${c.detalle} · km ${kmCorto(c.km)} · a ${distanciaCorta(c.distanciaKm)}`;
  return (
    <Seccion titulo={titulo}>
      <div className="red-ficha__cercanos">
        {TIPOS.map(({ tipo, titulo: deTipo }) => {
          const deEsteTipo = cercanos.filter((c) => c.tipo === tipo);
          if (deEsteTipo.length === 0) return null;
          return (
            <div key={tipo} className="red-ficha__grupo">
              <p className="red-ficha__subtitulo" aria-hidden="true">
                {deTipo}
              </p>
              <ul className="red-ficha__lista" aria-label={deTipo}>
                {deEsteTipo.map((c) => (
                  <li key={c.clave} className={`red-ficha__cercano red-ficha__cercano--${c.tipo}`}>
                    {texto(c)}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </Seccion>
  );
}

/** La ficha ya cargada, en secciones con título y listas de definiciones. */
function Contenido({ ficha }: { ficha: FichaDeUbicacion }) {
  const { responsables, jurisdiccion, zona } = ficha;
  return (
    <div className="red-ficha">
      <TramoYSituacion ficha={ficha} />
      {responsables && (
        <Seccion titulo="Responsables">
          <dl className="red-ficha__datos">
            <Dato termino="Mantenimiento">{textoDeResponsable(responsables.mantenimiento)}</Dato>
            <Dato termino="Circulación">{textoDeResponsable(responsables.circulacion)}</Dato>
          </dl>
        </Seccion>
      )}
      <Seccion titulo="La vía en el km">
        <dl className="red-ficha__datos">
          <Dato termino="Clase">
            {ficha.clase === "sin dato" || ficha.clase.length === 0
              ? "Sin dato"
              : ficha.clase.map((s) => (
                  <span key={s.segmentoId} className="red-ficha__segmento">
                    {NOMBRE_DE_VIA[s.via] ?? s.via}: {textoDeClase(s.valor, s.meta?.meta ?? null)}
                  </span>
                ))}
          </Dato>
          <Dato termino="Velocidad">
            <Capa segmentos={ficha.velocidad} texto={(v) => `${v.kmPorHora} km/h`} />
          </Dato>
          <Dato termino="Carga por eje">
            <Capa segmentos={ficha.cargaPorEje} texto={(v) => `${v.toneladas} t`} />
          </Dato>
        </dl>
      </Seccion>
      <Seccion titulo="Jurisdicción y zona">
        <dl className="red-ficha__datos">
          <Dato termino="Provincia">{jurisdiccion ? jurisdiccion.provincia.nombre : "Sin jurisdicción cargada"}</Dato>
          <Dato termino="Departamento">{jurisdiccion?.departamento ?? "—"}</Dato>
          <Dato termino="Municipio">{jurisdiccion?.municipio ?? "—"}</Dato>
          <Dato termino="Zona de vía">{zona ? `${zona.nombre} (${zona.codigo})` : "Sin zona cargada"}</Dato>
        </dl>
      </Seccion>
      <Cerca ficha={ficha} />
    </div>
  );
}

/** La ficha de una ubicación: la pide y muestra sus estados (cargando, error con reintento y la ficha). */
export function FichaDeLaUbicacion({ ubicacion }: { ubicacion: UbicacionPedida }) {
  const consulta = useQuery({
    queryKey: claveDeFicha(ubicacion),
    queryFn: ({ signal }) => obtenerFicha({ ...ubicacion, distanciaKm: DISTANCIA_DE_LA_FICHA_KM }, signal),
  });
  if (consulta.isPending) {
    return <Cargando etiqueta={`Cargando la ficha del km ${kmCorto(ubicacion.km)}…`} lineas={4} />;
  }
  if (consulta.isError) {
    return (
      <EstadoError
        titulo="No pudimos cargar la ficha"
        alReintentar={() => void consulta.refetch()}
        reintentando={consulta.isFetching}
      >
        {mensajeDe(consulta.error)}
      </EstadoError>
    );
  }
  return <Contenido ficha={consulta.data} />;
}
