---
id: T0-21
titulo: Requisitos de Red ferroviaria (RED)
etapa: 0
modulo: plan/requisitos/RED.md
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Escribir `plan/requisitos/RED.md` con cada obligación del pliego que corresponde a Red ferroviaria, en el formato de `plan/requisitos/README.md`, numeradas REQ-RED-001 en adelante. Solo documentación: no se toca código.

## Criterio de aceptación

- Cada requisito cita su artículo exacto y trae plazo y multa cuando el pliego los da
- El criterio de aceptación de cada requisito es verificable por un test automático
- Cubre todas las filas de la matriz por artículo (docs/fuentes/cobertura_pliegos.txt, desde "Matriz por artículo") que caen en Red ferroviaria, y lo que agregan los hallazgos
- Las interpretaciones propias se marcan «Interpretación: validar con el asesor» (como las 5 de la demo)
- Etapa: 1 salvo que el pliego escalone la exigencia (transición, TdP, años 1, 2, 5, 15)

## Fuentes

- Técnico anexo III y 25.2.14.2; PBCP anexos 1 y 2 de cada línea
- docs/fuentes/sintesis_de_trabajo.md
- docs/fuentes/cobertura_pliegos.txt
- docs/fuentes/hallazgos/ (buscar con Grep por artículo y por tema)

## Notas

- Plan (variante autónoma de delta4c-dev:feature; tarea chica, solo documentación): 1) la matriz por artículo no tiene una sección «Red ferroviaria», así que tomé las filas que hablan de la red como dato: capa geográfica limitada al anexo I (circular 5, C62), georreferencia POSGAR 07 con puntos fijos cada 500 m (técnico 25.2.14.2) y el dato por tramo que necesitan las filas de clase de vía del anexo III, obras de arte y pasos a nivel de mantenimiento; 2) completar con los hallazgos 09 (anexo III por línea), 10, 12, 13, 17 y 19 (anexos 1 y 2 de los PBCP), 05 y 06 (técnico 2.1.1, 5.3, 5.5.1, 24.1.3, 25.2.14, 25.3.7.10, 25.3.10, 26 y 27.9–27.10), 03 y 04 (contrato 5.2.7, 6, 9, 21, 24.1.4, 24.1.6 y anexo IV) y 14 (circulares); 3) escribir `plan/requisitos/RED.md` en el formato del README; 4) `pnpm verificar`.
- Hecho: `plan/requisitos/RED.md` con REQ-RED-001 a REQ-RED-035, todos en `pendiente` (no hay código ni tests en esta tarea). Alcance y catálogo: alcance del anexo I (001), ramales y tramos (002), progresivas con versión (003), control de la carga (004), situación de cada tramo (005), responsables de mantenimiento y circulación (006), límites y fronteras (007), atributos por segmento (008). Vía: clase recibida, actual y exigida (009), velocidad y carga por eje (010), superestructura (011). Elementos: estaciones, patios y desvíos particulares (012), pasos a nivel (013 a 016), obras de arte (017 y 018), otros activos del 26.1.1 (019), jurisdicción (020), zonas (021). Línea de base: inventario de inicio congelado (022) y discrepancias del informe inicial (023). Georreferencia: eje (024) y puntos fijos (025). Datos para otros módulos: distancia sobre la red (026), régimen tarifario (027), aptitud para el acceso abierto (028), condiciones de vía declaradas (029), secciones de bloqueo e itinerario (030), tope de subcontratación (031), desafectación y afectación (032), red a una fecha (033), red en el inventario anual y final (034), ficha por ramal y km (035).
- Interpretaciones marcadas «Interpretación: validar con el asesor»: límite de Urquiza en Garupá km 582,400 (007), bajar a una clase exigida menor que la actual no es degradación (009), cruce irregular = paso vehicular no autorizado (014), registro de la Res. 7/1981 solo exigido en PaN de tramos con OO u OP (016), «MB» como «bueno» (018), división como zona por defecto (021), clase actual para la aptitud de acceso (028), comparación de condiciones declaradas por tramo y por día (029) y tope del 30 % en km de ramal (031).
- Etapa: 1 salvo lo que el pliego ata a la TdP (010, 026 a 031: etapa 2) o al año 1 (016 con el proyecto ejecutivo, 025 en obras y 034 con el primer informe anual: etapa 4).
- Fuera de alcance, para otros módulos: alcanzar y mantener la clase, degradación y restitución en 90 días, inspecciones, calificación por inspección y multas de obras de arte y pasos a nivel (MAN); abandono de un ramal por 30 o 60 días de suspensión (TRA); precauciones temporales de velocidad (BOL); peaje del ramal C-14 y cálculo del peaje (PEA); inmuebles, ocupaciones y vehículos del anexo 2 y 3 (BIE); publicación de la declaración de red y de los desvíos particulares (WEB). La fila «Capa geográfica limitada al anexo I» está en la sección de Bienes de la matriz: queda cubierta por REQ-RED-001 y REQ-RED-024 y BIE debería citarlos en vez de duplicarla.
- No apareció en las fuentes ningún texto dirigido al agente.
- Verificación: `DATABASE_URL=postgres://crm:crm@localhost:5432/crm_t0_21 pnpm verificar` en verde (trazabilidad: 82 requisitos, 3 hechos; 127 tests).
