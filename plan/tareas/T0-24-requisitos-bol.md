---
id: T0-24
titulo: Requisitos de Boletines y avisos operativos (BOL)
etapa: 0
modulo: plan/requisitos/BOL.md
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Escribir `plan/requisitos/BOL.md` con cada obligación del pliego que corresponde a Boletines y avisos operativos, en el formato de `plan/requisitos/README.md`, numeradas REQ-BOL-001 en adelante. Solo documentación: no se toca código.

## Criterio de aceptación

- Cada requisito cita su artículo exacto y trae plazo y multa cuando el pliego los da
- El criterio de aceptación de cada requisito es verificable por un test automático
- Cubre todas las filas de la matriz por artículo (docs/fuentes/cobertura_pliegos.txt, desde "Matriz por artículo") que caen en Boletines y avisos operativos, y lo que agregan los hallazgos
- Las interpretaciones propias se marcan «Interpretación: validar con el asesor» (como las 5 de la demo)
- Etapa: 2 salvo que el pliego escalone la exigencia (transición, TdP, años 1, 2, 5, 15)

## Fuentes

- Técnico 5.4.4.3, 9.3.1 inc. 2; contrato 7.3; RO SM/LU arts. 41-43, 120-134
- docs/fuentes/sintesis_de_trabajo.md
- docs/fuentes/cobertura_pliegos.txt
- docs/fuentes/hallazgos/ (buscar con Grep por artículo y por tema)

## Notas

- Plan (variante autónoma de delta4c-dev:feature; tarea chica, solo documentación): 1) listar las 8 filas de «Boletines y avisos operativos» de la matriz por artículo; 2) completar con los hallazgos 03 (contrato 7.3, 7.9), 04 (anexo IV 5.2 y 5.5, 28.3.1.1 inc. 9), 05 (técnico 2.1.1.5, 4.7, 5.4.4.3, 7.6, 9.3.1, 24.3), 06 (SO-001 y SO-PE-001: sistema de boletines del plan de emergencias), 07 y 09 (RO de San Martín y Urquiza arts. 2, 14, 40 a 43, 105, 120 a 134, 161, 301, 314 y 608; anexo del STC arts. 12 y 13), 08 (Disposiciones de Seguridad Operativa IV.1, V.1, V.13 y X; anexo del STC art. 1), 14 (circular 5, consulta 100), 15 y 16 (RO de Belgrano y anexo del STC escaneados) y 17 (convenio de Córdoba con SOFSE, art. 6 c); 3) escribir `plan/requisitos/BOL.md` en el formato del README; 4) `pnpm verificar`.
- Hecho: `plan/requisitos/BOL.md` con REQ-BOL-001 a REQ-BOL-027, todos en `pendiente` (no hay código ni tests en esta tarea). Cobertura de la matriz: sistema de boletines de novedades, alertas e incidentes (001, con su distribución, seguimiento y confidencialidad del plan de emergencias en 002 a 004); boletín de vías diario para el conductor de cada tren (005 y 006); boletines de vía numerados, vigentes hasta su anulación y consignados en cada AUV (007 a 012); boletines de servicio numerados 24 h antes (013, más el anuncio del Itinerario en 014 y las instrucciones especiales en 015); precauciones de velocidad que ordena Vía y Obras y emite el centro de control, con las dos multas del anexo IV 5.2 (017 a 019); aviso de interrupción y registro de interrupciones (021 y 022); aviso de trabajos que afectan ventanas (023) y cortes de vía por obra (024); aviso al público de los atrasos (025). De los hallazgos: lectura de boletines antes de cada jornada (016), otros casos del RO y las DSO que obligan a emitir un BV (020), difusión del RO vigente y sus cambios (026) y conservación con reconstrucción de los vigentes a una fecha (027).
- La matriz atribuye los boletines de servicio numerados 24 h antes al art. 41 del RO; según el hallazgo 07 es el art. 43 (el 41 es el aviso del nuevo Itinerario). REQ-BOL-013 cita el 43 y deja la nota.
- Interpretaciones marcadas «Interpretación: validar con el asesor»: contenido del boletín de vías diario armado por tren (005), serie de numeración de los BV por línea sin reinicio anual (007), acuse del STC con alerta (011), distancia que vale como «cerca del límite» (012), constancia de lectura de los boletines (016), marca de «exige limitación» en trabajos y sucesos (018), detección del exceso de velocidad con datos del STC (019) y multa de 1.000 UP por día si el registro de interrupciones no se entrega a la CNRT (022).
- Etapa: 2 para todo. El pliego no escalona estas obligaciones: rigen desde la TdP, cuando el sistema de tráfico tiene que estar operativo (técnico 9.1.3).
- Fuera de alcance, para otros módulos: emitir la AUV y su registro (TRA y STC; BOL le entrega los BV vigentes, 010); grabación de audio de las comunicaciones operativas, cobertura de radio y protocolo de radio (RO arts. 114, 116 y 140 a 161; anexo del STC art. 6 y 17.1) van con STC y TRA; parte diario de novedades a la CNRT (REQ-SUC-018); hechos relevantes en 24 h (REQ-SUC-006); programa anual de intervenciones en la web (contrato 7.3.8) en MAN y WEB; aprobación de la CNRT de los cambios al RO (contrato 7.9.4 y 7.9.5) en SGS; atenuante de notificación proactiva del anexo IV 5.3.1.2 en REG; aviso de conflictos laborales (contrato 20.5) en PER y REG.
- Revisión (delta4c-dev:revision): esta sesión no tiene herramienta para lanzar subagentes revisores, así que la hizo el mismo agente releyendo el diff contra la spec y las fuentes; corrigió citas (arts. 2 y 43 del RO, encabezado con contrato 7.3.5 y 7.6.1.2, circular 5 consulta 100 y RO art. 142). Sin hallazgos críticos ni altos pendientes.
- No apareció en las fuentes ningún texto dirigido al agente.
- Verificación: `DATABASE_URL=postgres://crm:crm@localhost:5432/crm_t0_24 pnpm verificar` en verde (lint sin cambios en 196 archivos; trazabilidad: 165 requisitos, 7 hechos, 8 con test; 419 tests en 44 archivos).
