// Relevamiento de los bienes transferidos para el informe conjunto de la transición (REQ-BIE-003; contrato 6.1.1 a
// 6.1.6; PBCG 3.2.2.2): cada bien transferido de la vista con su existencia, sus estados físico y jurídico, los
// contratos y gravámenes que pesan sobre él, la fecha y quién lo relevó. Los sin relevamiento se ven «sin relevar».
import { type Columna, Insignia, Panel, type PropsDePagina, Tabla } from "@crm/ui";
import { useState } from "react";
import { type FiltroDelRelevamiento, obtenerRelevamiento } from "./api.ts";
import { CargarMas, Encabezado, Selector, useAlcanceDeLaVista, useListado } from "./comun.tsx";
import {
  fechaCorta,
  type ItemDelRelevamiento,
  NOMBRE_DE_TIPO,
  nombreDeLinea,
  nombreDeRamal,
  resumenDeExistencias,
  VISTA_DE_EXISTENCIA,
} from "./modelo.ts";

const COLUMNAS: readonly Columna<ItemDelRelevamiento>[] = [
  {
    clave: "bien",
    titulo: "Bien",
    celda: (b) => (
      <div className="bienes-celda">
        <span>{b.descripcion}</span>
        <span className="bienes-celda__codigo mono">{b.bienId}</span>
      </div>
    ),
  },
  { clave: "tipo", titulo: "Tipo", celda: (b) => NOMBRE_DE_TIPO[b.tipo as keyof typeof NOMBRE_DE_TIPO] ?? b.tipo },
  {
    clave: "ubicacion",
    titulo: "Ubicación",
    celda: (b) =>
      b.ramal ? <span className="mono">{nombreDeRamal(b.ramal)}</span> : `Línea ${nombreDeLinea(b.linea)}`,
  },
  {
    clave: "existencia",
    titulo: "Existencia",
    celda: (b) => (
      <Insignia tono={VISTA_DE_EXISTENCIA[b.existencia].tono} punto>
        {VISTA_DE_EXISTENCIA[b.existencia].texto}
      </Insignia>
    ),
  },
  {
    clave: "estados",
    titulo: "Estado físico y jurídico",
    amplia: true,
    celda: (b) =>
      b.relevamiento?.estadoFisico || b.relevamiento?.estadoJuridico ? (
        <div className="bienes-celda">
          {b.relevamiento.estadoFisico && <span>{b.relevamiento.estadoFisico}</span>}
          {b.relevamiento.estadoJuridico && (
            <span className="bienes-celda__codigo">{b.relevamiento.estadoJuridico}</span>
          )}
        </div>
      ) : (
        "—"
      ),
  },
  {
    clave: "cargas",
    titulo: "Contratos y gravámenes",
    amplia: true,
    celda: (b) =>
      b.relevamiento && b.relevamiento.contratosYGravamenes.length > 0 ? (
        <ul className="bienes-celda__lista">
          {b.relevamiento.contratosYGravamenes.map((c, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: las cargas no tienen id propio y no se reordenan.
            <li key={i}>
              {c.tipo === "contrato" ? "Contrato" : "Gravamen"}: {c.descripcion}
              {c.referencia && <span className="mono"> · {c.referencia}</span>}
            </li>
          ))}
        </ul>
      ) : (
        "—"
      ),
  },
  {
    clave: "relevado",
    titulo: "Relevado",
    celda: (b) =>
      b.relevamiento?.fecha ? (
        <div className="bienes-celda">
          <span className="mono">{fechaCorta(b.relevamiento.fecha)}</span>
          {b.relevamiento.responsable && <span className="bienes-celda__codigo">{b.relevamiento.responsable}</span>}
        </div>
      ) : (
        "—"
      ),
  },
];

const OPCIONES_DE_EXISTENCIA = Object.entries(VISTA_DE_EXISTENCIA).map(([valor, v]) => ({ valor, texto: v.texto }));

const plural = (n: number, singular: string, varios: string) => `${n} ${n === 1 ? singular : varios}`;

function Resumen({ filas }: { filas: readonly ItemDelRelevamiento[] }) {
  const cuenta = resumenDeExistencias(filas);
  return (
    <ul className="bienes-resumen" aria-label="Resumen de lo que se ve">
      <li>
        <Insignia tono="exito">{plural(cuenta.verificada, "verificado", "verificados")}</Insignia>
      </li>
      <li>
        <Insignia tono="alerta">{plural(cuenta.faltante, "faltante", "faltantes")}</Insignia>
      </li>
      <li>
        <Insignia>{`${cuenta.no_relevada} sin relevar`}</Insignia>
      </li>
    </ul>
  );
}

export default function Relevamiento(_: PropsDePagina) {
  const alcance = useAlcanceDeLaVista();
  const [existencia, setExistencia] = useState("");
  const filtro: FiltroDelRelevamiento = { linea: alcance.linea, ramal: alcance.ramal, existencia };
  const listado = useListado<ItemDelRelevamiento>(["bienes", "relevamiento", filtro], (despuesDe, senal) =>
    obtenerRelevamiento(filtro, despuesDe, senal),
  );

  return (
    <>
      <Encabezado
        titulo="Relevamiento de bienes transferidos"
        actual="relevamiento"
        bajada={
          <>
            La existencia y el estado de cada bien transferido de <b>{alcance.texto}</b>, relevados con la CNRT y BCyL
            para el informe conjunto de la transición (contrato 6.1.1 a 6.1.6; PBCG 3.2.2.2).
          </>
        }
      />
      <search className="bienes-filtros" aria-label="Filtros del relevamiento">
        <Selector
          etiqueta="Existencia"
          todas="Todas"
          opciones={OPCIONES_DE_EXISTENCIA}
          value={existencia}
          onChange={(e) => setExistencia(e.target.value)}
        />
      </search>
      <Panel
        titulo="Bienes transferidos"
        detalle={
          listado.estado.tipo === "listo" && listado.filas.length > 0 ? <Resumen filas={listado.filas} /> : undefined
        }
        alRas
      >
        <Tabla
          titulo="Relevamiento de los bienes transferidos"
          columnas={COLUMNAS}
          claveDeFila={(b) => b.bienId}
          estado={listado.estado}
          vacio={{
            titulo: existencia ? "Ningún bien con esa existencia" : "No hay bienes transferidos para relevar",
            texto: existencia
              ? "Probá con otra existencia o con todas."
              : "Los bienes transferidos llegan con la importación de los anexos 1 a 3 del PBCP de cada línea.",
          }}
        />
        <CargarMas
          que="bienes"
          cuantos={listado.filas.length}
          hayMas={listado.hayMas}
          cargando={listado.cargandoMas}
          error={listado.errorAlCargarMas}
          alCargar={listado.cargarMas}
        />
      </Panel>
    </>
  );
}
