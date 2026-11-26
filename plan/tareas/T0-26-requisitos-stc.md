---
id: T0-26
titulo: Requisitos de Integración con el control de trenes (STC)
etapa: 0
modulo: plan/requisitos/STC.md
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Escribir `plan/requisitos/STC.md` con cada obligación del pliego que corresponde a Integración con el control de trenes, en el formato de `plan/requisitos/README.md`, numeradas REQ-STC-001 en adelante. Solo documentación: no se toca código.

## Criterio de aceptación

- Cada requisito cita su artículo exacto y trae plazo y multa cuando el pliego los da
- El criterio de aceptación de cada requisito es verificable por un test automático
- Cubre todas las filas de la matriz por artículo (docs/fuentes/cobertura_pliegos.txt, desde "Matriz por artículo") que caen en Integración con el control de trenes, y lo que agregan los hallazgos
- Las interpretaciones propias se marcan «Interpretación: validar con el asesor» (como las 5 de la demo)
- Etapa: 2 salvo que el pliego escalone la exigencia (transición, TdP, años 1, 2, 5, 15)

## Fuentes

- Técnico 9.3.1 inc. 3; PETG 501-508; BS 38
- docs/fuentes/sintesis_de_trabajo.md
- docs/fuentes/cobertura_pliegos.txt
- docs/fuentes/hallazgos/ (buscar con Grep por artículo y por tema)

## Notas

- Plan (variante autónoma, solo documentación): 1) leer la matriz por artículo («Protección de trenes (integración)» y las filas de tráfico, personal y plataforma que nombran al STC), la síntesis y los hallazgos 03 a 10 y 15 a 18; 2) fijar la frontera con TRA, BOL, ACC, PER, SUC y RED para no duplicar requisitos; 3) escribir `plan/requisitos/STC.md` con el formato del README; 4) `pnpm verificar` (la trazabilidad parsea el archivo nuevo).
- Hecho: 23 requisitos REQ-STC-001 a 023, todos en `pendiente` (ningún test los nombra todavía). Cubren las cuatro filas de la matriz de protección de trenes (técnico 9.3.1 inc. 3 → 001; técnico 5.6.3 inc. 6 y convenios → 019; técnico 9.3.2 → 020; contrato 7.7.3 → 021), la fila de plataforma «AUV y mensajes registrados en forma inviolable» (008) y lo que agregan los hallazgos de los BS 38, 230 y 137 (posición, mensajes, FAT, restricciones A/B, interrupciones, catálogo de SB, tripulación, contingencia).
- Frontera decidida: el escalamiento del tren sin contacto, la grabación de audio y el procedimiento sin sistema son de TRA (filas de tráfico de la matriz); acá se exigen los eventos (010), el estado del enlace (006) y que la AUV de contingencia entre al mismo registro (018). El curso del STC es de PER; acá solo el cruce del login con la habilitación (017).
- Hallazgos sin texto: la matriz cita los convenios Retiro–Rufino y FEPASA y el «sistema satelital MCT» para la compatibilidad de equipos, pero los hallazgos no tienen su texto (el acuerdo Retiro–Rufino figura «sin texto» en el hallazgo 12). REQ-STC-019 se apoya en los acuerdos de Salta y Chaco del PBCP Belgrano, que sí están relevados.
- Interpretaciones marcadas para el asesor: ATS del anexo IV 5.3.2 aplicado a la integración y 5 s como «tiempo real» (001), la frontera con la seguridad vital (004), base de la hora «en que debía reportarse» (010), versión mayor de la especificación como cambio de sistema (021) y visibilidad de trenes de otros operadores (023).
- Etapas: 1 para lo que el pliego pide en la transición (002 y 020); 2 para el resto.
- Verificación: `pnpm verificar` en verde con `DATABASE_URL` de la base propia `crm_t0_26` (trazabilidad: 161 requisitos; 44 archivos y 419 tests). Revisión propia contra esta spec (la sesión no tenía subagentes para revisores independientes): se aclaró el rango de velocidad de 013 y se agregó el registro inviolable a 009.
