---
id: T0-20
titulo: Requisitos de Sucesos y emergencias (SUC)
etapa: 0
modulo: plan/requisitos/SUC.md
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Escribir `plan/requisitos/SUC.md` con cada obligación del pliego que corresponde a Sucesos y emergencias, en el formato de `plan/requisitos/README.md`, numeradas REQ-SUC-001 en adelante. Solo documentación: no se toca código.

## Criterio de aceptación

- Cada requisito cita su artículo exacto y trae plazo y multa cuando el pliego los da
- El criterio de aceptación de cada requisito es verificable por un test automático
- Cubre todas las filas de la matriz por artículo (docs/fuentes/cobertura_pliegos.txt, desde "Matriz por artículo") que caen en Sucesos y emergencias, y lo que agregan los hallazgos
- Las interpretaciones propias se marcan «Interpretación: validar con el asesor» (como las 5 de la demo)
- Etapa: 1 salvo que el pliego escalone la exigencia (transición, TdP, años 1, 2, 5, 15)

## Fuentes

- Técnico 8; contrato 7.6 y 24.3.1; SO-001 y SO-PE-001
- docs/fuentes/sintesis_de_trabajo.md
- docs/fuentes/cobertura_pliegos.txt
- docs/fuentes/hallazgos/ (buscar con Grep por artículo y por tema)
- C:/Users/loren/Proyectos/demo_trenes/README.md (qué cubre la demo y sus interpretaciones)

## Notas

- Plan (variante autónoma de delta4c-dev:feature; tarea chica, solo documentación): 1) listar las 13 filas de «Sucesos y emergencias» de la matriz por artículo; 2) completar con hallazgos 05 (técnico 2.1.1 y art. 8), 06 (SO-001 y SO-PE-001), 03 y 04 (contrato 7.6, 9.3, 24, 26 y anexo IV), 07 (reglamento operativo), 11 a 13 y 17 a 19 (convenios), y con las interpretaciones de la demo; 3) escribir `plan/requisitos/SUC.md` en el formato del README; 4) `pnpm verificar`.
- Hecho: `plan/requisitos/SUC.md` con REQ-SUC-001 a REQ-SUC-036, todos en `pendiente` (no hay código ni tests en esta tarea). Cobertura de la matriz: coordinar la respuesta (003), restitución (004 y 005), hechos relevantes (006), investigación y evidencias (007 a 010), informe conjunto (011 y 012), medidas de la CNRT o la JST (013), registro semestral (014 y 015), conservación (016), parte diario (018), revisión, simulacros y capacitación (019 a 022), arrollamientos (026), daños de terceros (027), convenios con SOFSE (011, 028 y 029). De los hallazgos: tipologías (002), aviso con 11 datos (001), colaboración con la JST (017), recursos de emergencia (023), denuncia y datos reservados (024 y 025), seguro (030), fuerza mayor (031), paso a nivel y cruce irregular (032), precaución de velocidad (033), tablero (034), indicadores (035) y exposición a multas (036).
- Interpretaciones marcadas «Interpretación: validar con el asesor»: base del reloj de 24 h (004), dos relojes de 24 h (005), hecho relevante que corre hasta descartarlo (006), plazo razonable de las medidas (013), fecha de remisión del registro semestral (014), frecuencia anual de simulacros (021), frontera con PER en arrollamientos (026), base del reloj del seguro (030), vínculo suceso–precaución (033) y multas como referencia (036).
- Etapa: todos en 1. El pliego no escalona estas obligaciones más allá de la transición (PRE comunicado en la transición, 019), que es la etapa 1 del plan.
- Fuera de alcance, para otros módulos: aviso y registro de interrupciones (contrato 7.3.9) y boletín de novedades (técnico 9.3.1 inc. 2) van en BOL; tren sin contacto (anexo del STC art. 16) en TRA y STC; seguimiento psicofísico de arrollamientos en PER.
- No apareció en las fuentes ningún texto dirigido al agente.
- Verificación: `DATABASE_URL=postgres://crm:crm@localhost:5432/crm_t0_20 pnpm verificar` en verde (trazabilidad: 47 requisitos, 1 hecho; 75 tests).
