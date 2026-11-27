// Inventario de bienes a una fecha (REQ-BIE-001; contrato 1.1.1.78): cada bien con la versión que regía, filtrado por
// el alcance elegido en la barra y por clase y tipo. Sin fecha, el vigente.
import { Campo, type Columna, Insignia, Panel, type PropsDePagina, Tabla } from "@crm/ui";
import { useState } from "react";
import { type FiltroDelInventario, obtenerInventario } from "./api.ts";
import { CargarMas, Encabezado, Selector, useAlcanceDeLaVista, useListado } from "./comun.tsx";
import {
  type BienDelInventario,
  fechaCorta,
  fechaDeInstante,
  NOMBRE_DE_CLASE,
  NOMBRE_DE_TIPO,
  ubicacionDe,
} from "./modelo.ts";

const opcionesDe = (nombres: Record<string, string>) =>
  Object.entries(nombres).map(([valor, texto]) => ({ valor, texto }));

const COLUMNAS: readonly Columna<BienDelInventario>[] = [
  {
    clave: "bien",
    titulo: "Bien",
    amplia: true,
    celda: (b) => (
      <div className="bienes-celda">
        <span>{b.descripcion}</span>
        <span className="bienes-celda__codigo mono">{b.id}</span>
        {(b.sinUbicar || b.actoDeAfectacion) && (
          <span className="bienes-celda__marcas">
            {b.sinUbicar && <Insignia tono="atencion">Sin ubicar</Insignia>}
            {b.actoDeAfectacion && <Insignia tono="info">Afectado por acto</Insignia>}
          </span>
        )}
      </div>
    ),
  },
  { clave: "clase", titulo: "Clase", celda: (b) => NOMBRE_DE_CLASE[b.clase] },
  { clave: "tipo", titulo: "Tipo", celda: (b) => NOMBRE_DE_TIPO[b.tipo] },
  {
    clave: "ubicacion",
    titulo: "Ubicación",
    celda: (b) => <span className={b.ramal !== null || b.coordenadas ? "mono" : undefined}>{ubicacionDe(b)}</span>,
  },
  { clave: "tramo", titulo: "Tramo", celda: (b) => (b.tramoId ? <span className="mono">{b.tramoId}</span> : "—") },
  { clave: "version", titulo: "Versión", numerica: true, celda: (b) => b.version },
  { clave: "desde", titulo: "Vigente desde", numerica: true, celda: (b) => fechaDeInstante(b.vigenteDesde) },
];

export default function Inventario(_: PropsDePagina) {
  const alcance = useAlcanceDeLaVista();
  const [fecha, setFecha] = useState("");
  const [clase, setClase] = useState("");
  const [tipo, setTipo] = useState("");
  const filtro: FiltroDelInventario = {
    ...(fecha ? { fecha } : {}),
    linea: alcance.linea,
    ramal: alcance.ramal,
    clase,
    tipo,
  };
  const listado = useListado<BienDelInventario>(["bienes", "inventario", filtro], (despuesDe, senal) =>
    obtenerInventario(filtro, despuesDe, senal),
  );

  return (
    <>
      <Encabezado
        titulo="Inventario de bienes"
        actual="inventario"
        bajada={
          <>
            El inventario {fecha ? <b>al {fechaCorta(fecha)}</b> : <b>vigente</b>} de {alcance.texto}:{" "}
            {fecha
              ? "cada bien concesionado con la versión que regía al terminar ese día, hora argentina"
              : "cada bien concesionado en su versión actual"}{" "}
            (contrato 1.1.1.20 y 1.1.1.78).
          </>
        }
      />
      <search className="bienes-filtros" aria-label="Filtros del inventario">
        <Campo
          etiqueta="Inventario al"
          type="date"
          value={fecha}
          onChange={(e) => setFecha(e.target.value)}
          ayuda="Vacío: el vigente. Hora argentina."
        />
        <Selector
          etiqueta="Clase"
          todas="Todas las clases"
          opciones={opcionesDe(NOMBRE_DE_CLASE)}
          value={clase}
          onChange={(e) => setClase(e.target.value)}
        />
        <Selector
          etiqueta="Tipo"
          todas="Todos los tipos"
          opciones={opcionesDe(NOMBRE_DE_TIPO)}
          value={tipo}
          onChange={(e) => setTipo(e.target.value)}
        />
      </search>
      <Panel
        titulo="Bienes"
        detalle={
          listado.estado.tipo === "listo"
            ? `${listado.hayMas ? "Primeros " : ""}${listado.filas.length} bienes`
            : undefined
        }
        alRas
      >
        <Tabla
          titulo="Inventario de bienes"
          columnas={COLUMNAS}
          claveDeFila={(b) => b.id}
          estado={listado.estado}
          vacio={{
            titulo: "No hay bienes para mostrar",
            texto: fecha
              ? "Ningún bien de tu alcance existía con estos filtros a esa fecha. Probá con otra fecha o sin filtros."
              : "Ningún bien de tu alcance coincide con estos filtros. Los bienes transferidos entran con la importación de los anexos del PBCP.",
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
