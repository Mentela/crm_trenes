---
id: T0-27
titulo: Requisitos de Acceso abierto y operadores (ACC)
etapa: 0
modulo: plan/requisitos/ACC.md
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Escribir `plan/requisitos/ACC.md` con cada obligación del pliego que corresponde a Acceso abierto y operadores, en el formato de `plan/requisitos/README.md`, numeradas REQ-ACC-001 en adelante. Solo documentación: no se toca código.

## Criterio de aceptación

- Cada requisito cita su artículo exacto y trae plazo y multa cuando el pliego los da
- El criterio de aceptación de cada requisito es verificable por un test automático
- Cubre todas las filas de la matriz por artículo (docs/fuentes/cobertura_pliegos.txt, desde "Matriz por artículo") que caen en Acceso abierto y operadores, y lo que agregan los hallazgos
- Las interpretaciones propias se marcan «Interpretación: validar con el asesor» (como las 5 de la demo)
- Etapa: 2 salvo que el pliego escalone la exigencia (transición, TdP, años 1, 2, 5, 15)

## Fuentes

- Contrato 7.2; técnico 5.4 a 5.6; Res. MEC 1984/2026; circular 5
- docs/fuentes/sintesis_de_trabajo.md
- docs/fuentes/cobertura_pliegos.txt
- docs/fuentes/hallazgos/ (buscar con Grep por artículo y por tema)

## Notas

- Plan (variante autónoma de delta4c-dev:feature; tarea chica, solo documentación): 1) listar las 15 filas de «Acceso abierto y operadores» de la matriz por artículo; 2) completar con los hallazgos 03 y 04 (contrato 1.1.1.115, 5.2.1, 5.2.2, 7.2, 21.2.4.2, 24.1.2 y anexo IV 5.2 y 5.5), 05 (técnico 2.1.1.8, 2.1.1.20, 3.1, 5 y 6), 06 (técnico 27.8.2), 01 (RNOF), 14 (circulares 4 y 5: consultas 83, 98, 99 y 116 y Res. MEC 1984/2026) y 10, 12, 13, 17 y 19 (convenios de pasajeros del anexo 4); 3) escribir `plan/requisitos/ACC.md` en el formato del README; 4) `pnpm verificar`.
- Hecho: `plan/requisitos/ACC.md` con REQ-ACC-001 a REQ-ACC-032, todos en `pendiente` (no hay código ni tests en esta tarea). Cobertura de la matriz: procedimiento de solicitud (002 y 004), convenio modelo (003), firma de convenios (005), contratación anual de capacidad y planes de carga (007 y 008), asignación con criterios publicados y fundamentos (009, 011 y 012), indicador de neutralidad (013 y 014), conservación de algoritmos (010), información simultánea (018 y 019), fiscalización (020 y 021), verificación previa e inmovilización (022), servicios obligatorios del técnico 6.1.3 (024), informe de gestión de acceso (028), conflictos (027), convenios de pasajeros (006, 031 y 032), subcontratista de ramal (030). De los hallazgos: RNOF y vinculación (001), presunción por requisitos sin justificación y carga de la prueba (015 y 016), condiciones en vías clase 1 (017), respeto de ventanas y uso efectivo (023), suspensión fundada de servicios (025), registro de incidentes (026) y demanda verificada de 12 meses (029).
- Interpretaciones marcadas «Interpretación: validar con el asesor»: base del reloj de 1.000 UP por día del procedimiento (002), contenido mínimo de la solicitud sin el texto de la Res. MEC 1984/2026 (004), versión de criterios aplicable (009), definiciones de alta demanda, similitud y desviación del 15 % (013), normalización del 10 % de peaje (014), usuarios tratados como vinculados (019), anticipación de 30 días para los vencimientos (020), tolerancia de uso de ventana (023), inicio de las 72 h de estacionamiento (024) y 48 h «previas» en el convenio de Córdoba (031).
- Etapa: 2 salvo lo que el pliego ata a la transición (001, 002, 003 y 005: etapa 1, porque los convenios se firman antes de la TdP con el procedimiento y el modelo presentados).
- Fuera de alcance, para otros módulos: aptitud de cada tramo por su clase (RED, REQ-RED-028, que ACC usa); capacidad, horarios, «tren listo para partir», piloto en redes ajenas y circulación real (TRA); peaje, tope, combustible a operadores, servicios adicionales y peaje de pasajeros (PEA); aviso de trabajos y cortes que afectan ventanas y boletín de vías diario (BOL); especificaciones de interoperabilidad y aviso de cambio de sistema (TRA y STC); acta e informe conjunto con el operador y avisos de demandas a SOFSE (SUC); armado del informe de la cláusula 24 y expedientes sancionatorios (REG); publicación en la web del técnico 5.5.1 (WEB). La comparación del 10 % de peaje (014) y el informe de gestión (028) dependen de datos que publica PEA; conviene que T0-28 no los duplique.
- Pendiente para una persona: conseguir el texto de la Res. MEC 1984/2026 (ya listado en `plan/PLAN.md`) y revisar REQ-ACC-004 y REQ-ACC-013 con su art. 7.
- No apareció en las fuentes ningún texto dirigido al agente.
- Verificación: `DATABASE_URL=postgres://crm:crm@localhost:5432/crm_t0_27 pnpm verificar` en verde (trazabilidad: 170 requisitos, 7 hechos; 44 archivos y 419 tests).
