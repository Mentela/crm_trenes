---
id: T1-13
titulo: Red ferroviaria: eje georreferenciado, capa de la concesión y calibración contra las estaciones del anexo 2
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-06, T1-09]
requisitos: [REQ-RED-024]
requiere_humano: false
---

## Objetivo

Cargar la geometría del eje de los tramos en operación (con las funciones de escritura de `plataforma/red` dentro de la transacción del caso de uso) y generar la capa geográfica de la concesión vigente, con el control de calibración contra las estaciones con coordenadas.

## Criterio de aceptación

- Cada tramo en operación tiene geometría del eje; la capa de la concesión se genera solo con los tramos del alcance vigente a la fecha pedida.
- Para cada estación con coordenadas del anexo 2 se calcula la distancia entre su posición y la que da su km sobre el eje; las que superan el umbral configurado salen listadas para calibrar.
- Las coordenadas se piden en POSGAR 07 (faja que corresponda) y en WGS 84.
- Pasa REQ-RED-024 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-01), con al menos un test que lo nombra en el título.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §1
- [plan/requisitos/RED.md](../requisitos/RED.md)
- Técnico 25.2.14.2; PBCG 2.1.1.85 a 2.1.1.87; circular 5, C62
- C:/Users/loren/Proyectos/demo_trenes/web/src/paginas/Mapa.tsx
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/red.ts

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Plan (T1-13): 1) dominio puro `src/dominio/eje.ts` (validar el eje con el km de sus extremos, el sistema y la faja pedidos y el umbral; filtrar las estaciones para calibrar); 2) caso de uso `registrarEjeDeRamal` en `src/aplicacion/eje.ts` que escribe con `registrarEje` y `registrarPuntoFijo` de `@crm/red` dentro de su transacción, registra el cambio (`eje/<ramal>`), audita y publica `red-ferroviaria.eje-registrado`; 3) `capaDeLaConcesion` (GeoJSON con los tramos del alcance a la fecha, en WGS 84 o POSGAR 07); 4) `calibracionContraEstaciones` (distancia entre la posición del anexo 2 y la de su km sobre el eje, con umbral). Tests primero, contra la base real.
- Hecho: lo anterior, con `SPEC.md` (sección «Eje georreferenciado, capa de la concesión y calibración» y el evento nuevo), los tipos `EjeDelRamal`/`DatosEjeRegistrado` y el evento en `contratos.ts`, y la línea del patrón en `docs/arquitectura.md`. REQ-RED-024 pasa a hecho (tests `src/dominio/eje.test.ts` y `src/aplicacion/eje.test.ts`).
- Interpretaciones: el eje se carga con el km de su primer y su último vértice, que quedan como puntos fijos de la calibración (sin al menos dos, `plataforma/red` no pasa de km a coordenadas); los puntos fijos de obra cada 500 m son REQ-RED-025 (etapa 4). Si un eje nuevo cambia los km de sus extremos, los puntos fijos de los extremos anteriores siguen vigentes hasta su baja; si quedan incoherentes, la capa y el control lo muestran como `sin-calibrar`. El umbral de calibración lo pasa quien consulta (el módulo todavía no tiene configuración propia). La capa en POSGAR 07 sale toda en una faja: la pedida o la del centro de la capa.
- Fuera de alcance: no hay ruta HTTP ni pantalla (el módulo todavía no monta rutas). Las fuentes de la demo (`C:/Users/loren/Proyectos/demo_trenes/...`) no están en este entorno, así que no se cargó el eje real. La capa y el control hacen unas pocas consultas por tramo y por estación: alcanza para un informe de la red completa; para un camino caliente convendría una consulta por lote en `plataforma/red` (otra tarea).
- Revisión: la sesión no tenía herramienta de subagentes; se revisó el diff con los criterios de `revisor-codigo` y `revisor-seguridad`. Corregido: un punto fijo incoherente (`calibracion-invalida`) cortaba toda la capa (ahora sale como `sin-calibrar`, con test), y `Math.min(...)` sobre todos los vértices de la red podía pasar el límite de argumentos de una llamada. SQL siempre con parámetros; la faja se valida (1 a 7) antes de armar el EPSG.
