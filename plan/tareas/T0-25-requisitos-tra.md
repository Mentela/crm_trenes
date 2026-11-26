---
id: T0-25
titulo: Requisitos de Planificación y supervisión del tráfico (TRA)
etapa: 0
modulo: plan/requisitos/TRA.md
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Escribir `plan/requisitos/TRA.md` con cada obligación del pliego que corresponde a Planificación y supervisión del tráfico, en el formato de `plan/requisitos/README.md`, numeradas REQ-TRA-001 en adelante. Solo documentación: no se toca código.

## Criterio de aceptación

- Cada requisito cita su artículo exacto y trae plazo y multa cuando el pliego los da
- El criterio de aceptación de cada requisito es verificable por un test automático
- Cubre todas las filas de la matriz por artículo (docs/fuentes/cobertura_pliegos.txt, desde "Matriz por artículo") que caen en Planificación y supervisión del tráfico, y lo que agregan los hallazgos
- Las interpretaciones propias se marcan «Interpretación: validar con el asesor» (como las 5 de la demo)
- Etapa: 2 salvo que el pliego escalone la exigencia (transición, TdP, años 1, 2, 5, 15)

## Fuentes

- Técnico 3.1, 9.1, 9.2; RO y BS 38/137/230
- docs/fuentes/sintesis_de_trabajo.md
- docs/fuentes/cobertura_pliegos.txt
- docs/fuentes/hallazgos/ (buscar con Grep por artículo y por tema)

## Notas

- Plan (variante autónoma de delta4c-dev:feature; tarea chica, solo documentación): 1) tomar las 12 filas de la sección «Planificación y supervisión del tráfico» de la matriz por artículo y las de «Transición y toma de posesión» que hablan del sistema de tráfico (contrato 5.2.1 inc. 7, 5.2.2 inc. 2 y 5.3.1 inc. 3); 2) completar con los hallazgos 05 (técnico 2.1.1, 3.1, 3.2, 5.4.4, 9.1 y 9.2), 03 y 04 (contrato 4.1.1, 5.2, 7.1 a 7.3, 7.7, 24.1.2, 28.3 y anexo IV 5.2, 5.3.1.2 y 5.3.2), 07, 08, 15 y 16 (reglamentos operativos de Belgrano y de San Martín y Urquiza, disposiciones de seguridad operativa y anexos del STC de los BS 38, 137 y 230), 01 (PBCG 2.1.1.66, 2.1.1.68 y 4.2.2) y 14 (circular 5, C99, C100 y C123); 3) escribir `plan/requisitos/TRA.md` en el formato del README; 4) `pnpm verificar`.
- Hecho: `plan/requisitos/TRA.md` con REQ-TRA-001 a REQ-TRA-036, todos en `pendiente` (no hay código ni tests en esta tarea, así que no cambió ninguna línea «Estado:»). Sistema y transición: SGCTF operativo desde la TdP (001), decisión y comunicación del sistema (002), línea de base recibida de BCyL (003), ciclo de vida estándar de cada circulación (004). Planificación: diagramas y horarios (005), prioridades (006), itinerario versionado (007), programa diario y detalle de trenes a circular (008), trenes no programados y zorras (009). Capacidad: trenes por día por tramo (010), saturación (011), trabajos compatibles con las ventanas (012). Supervisión: seguimiento en tiempo real (013), velocidad máxima autorizada (014), atrasos y desvíos (015). Patios y despacho: tren listo para partir (016), formación y vagones diferidos (017), patios y 72 h (018). Autorizaciones: registro y control de las vías libres (019), bloqueos de protección (020), mensajería (021), registro de trenes por estación (022), entrega de turno (023), registro electrónico de todo el plazo (024). Contingencia: AUV manual y grabaciones (025), operación sin sistema (026), tren sin contacto (027). Afectaciones: programación especial (028) y riesgo de abandono por ramal (029). Coordinación y datos: otras redes (030), intercambio con OF (031), visualización consolidada (032), indicadores (033), trenes por día para multas (034), datos para informes y conciliación (035), hora oficial (036).
- Cobertura de la matriz: sistema operativo (001), diagramas (005 y 006), capacidad y saturación (010 y 011), seguimiento y velocidad (013 y 014), patios y tren listo (016 y 018), seis funciones del 9.2.1 (004, 032, 013, 031, 024 junto con REQ-PLA-002, y 033), registro del 9.2.5 (024), vías libres en el puesto de control (019), grabación y AUV manual (025), tren sin contacto (027), suspensiones por ramal (029), coordinación con otras redes (030); transición: 002 y 001.
- Interpretaciones marcadas «Interpretación: validar con el asesor»: «certificaciones» del 7.7.2 como consulta pendiente (002), método de cálculo de la capacidad (010), excesos de velocidad contados una vez por tramo de RED y por día (014), qué tren es «urbano» para el art. 608 (015), cómputo de las 72 h de estacionamiento (018), el control de compatibilidad de AUV de TRA es de gestión y no reemplaza al STC (019), regla de 3 h sin STC cuando la AUV no fija hora (027), qué día cuenta como suspensión y eximentes contados aparte (029) y trenes por día como promedio de los 30 días previos a la constatación (034).
- Etapa: 2 en todo salvo 002 y 003, que son de la transición (etapa 1). El pliego no escalona más estas obligaciones.
- Fuera de alcance, para otros módulos (según la sección de la matriz): integración con el STC, especificación de interoperabilidad (técnico 9.3.2; contrato 7.7.4), equipos compatibles de los OF (técnico 5.6.3 inc. 6) y aviso de 3 meses por cambio de SGCTF (contrato 7.7.3), que la matriz pone en «Protección de trenes (integración)» (STC); boletines de vía y de servicio, precauciones, aviso de trabajos (contrato 7.3.6), aviso y registro de interrupciones (7.3.9) y aviso al público de atrasos (BOL, que con WEB recibe el evento de 015); solicitudes, ventanas, convenios de pasajeros y fiscalización de OF, incluida la verificación previa con constancia escrita (ACC); peaje y servicios obligatorios (PEA); medición de ADV antes de cada tren en vías a la demanda (técnico 27.8.5, MAN: conviene que MAN publique la medición y que TRA la exija antes de 016 en esos tramos); disponibilidad, ciberseguridad, auditoría y entrega final (PLA-003, PLA-010 y PLA-011).
- No apareció en las fuentes ningún texto dirigido al agente.
- Verificación: `DATABASE_URL=postgres://crm:crm@localhost:5432/crm_t0_25 pnpm verificar` en verde (lint, typecheck, límites: 11 paquetes; trazabilidad: 174 requisitos, 7 hechos; 44 archivos y 419 tests).
