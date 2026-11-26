---
id: T0-22
titulo: Requisitos de Bienes e inmuebles (BIE)
etapa: 0
modulo: plan/requisitos/BIE.md
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Escribir `plan/requisitos/BIE.md` con cada obligación del pliego que corresponde a Bienes e inmuebles, en el formato de `plan/requisitos/README.md`, numeradas REQ-BIE-001 en adelante. Solo documentación: no se toca código.

## Criterio de aceptación

- Cada requisito cita su artículo exacto y trae plazo y multa cuando el pliego los da
- El criterio de aceptación de cada requisito es verificable por un test automático
- Cubre todas las filas de la matriz por artículo (docs/fuentes/cobertura_pliegos.txt, desde "Matriz por artículo") que caen en Bienes e inmuebles, y lo que agregan los hallazgos
- Las interpretaciones propias se marcan «Interpretación: validar con el asesor» (como las 5 de la demo)
- Etapa: 1 salvo que el pliego escalone la exigencia (transición, TdP, años 1, 2, 5, 15)

## Fuentes

- Contrato 6, 9.5 y 10; PBCP inventarios
- docs/fuentes/sintesis_de_trabajo.md
- docs/fuentes/cobertura_pliegos.txt
- docs/fuentes/hallazgos/ (buscar con Grep por artículo y por tema)

## Notas

- Plan (variante autónoma de delta4c-dev:feature; tarea chica, solo documentación): 1) listar las filas de «Bienes e inmuebles» de la matriz por artículo y las de «Transición y toma de posesión» que tratan bienes (observar el estado, servicios de luz y agua); 2) completar con hallazgos 03 y 04 (contrato 1.1.1, 4.1.1, 5, 6, 9, 10, 24, 29 y anexo IV), 01 (PBCG 3.2.2 y 3.2.3), 05 (técnico 12, 18, 20 y 21), 10, 12 y 13 (anexos 1 a 4 de cada PBCP), 14 (circulares 2 y 5: C34, C35, C62, C63, C98, C111) y 17 y 18 (suministros de luz y agua); 3) escribir `plan/requisitos/BIE.md` en el formato del README; 4) `pnpm verificar`.
- Hecho: `plan/requisitos/BIE.md` con REQ-BIE-001 a REQ-BIE-033, todos en `pendiente` (no hay código ni tests en esta tarea). Cobertura de la matriz: informe inicial conjunto con ocupación de inmuebles (003 y 004), inventario actualizado, anual y final (009, 021 y 031), ocupaciones ilegítimas y aviso inmediato (015 y 016), explotaciones complementarias: aviso previo y registro anual (023 y 026), liquidación anual de ingresos por inmuebles (028), alquileres cedidos con canon y vencimiento (019), capa geográfica limitada al anexo I (008), vigilancia y custodia (013), observar el estado solo en el informe inicial (005) y servicios de luz y agua (020). De los hallazgos: maestro con las cinco clases de bienes (001), carga de los anexos 1 a 3 (002), inventario firmado en el Acta de TdP (006), línea de base de los dos primeros años (007), bienes afectados por obras (010), desafectación (011), gravámenes (012), daños y reposición (014), ocupaciones preexistentes (017), contratos cedidos del anexo 4 (018), estado de los bienes para los informes (022), silencio positivo de la AC (024), condiciones de cada explotación y legajo del tercero (025), ingresos por inmuebles (027), bienes de valor histórico (029), instrumental de medición (030), reversión (032) y exposición a multas (033).
- Interpretaciones marcadas «Interpretación: validar con el asesor»: multa del informe inicial por la cl. 5.2.1 (003), plazo de 1 DH para la comunicación fehaciente de la ocupación (015), «inmediato» como 2 h (016), dos plazos para el registro de explotaciones (026), escalones de ingresos extraordinarios como tramos marginales (028) y multas como referencia (033).
- Etapa: 1 para lo de la transición (inventario inicial, informe conjunto, observaciones, Acta de TdP, línea de base, alcance del anexo I: 001 a 008); 2 para lo que rige desde la TdP (inventario vivo, ocupaciones, vigilancia, daños, contratos y alquileres cedidos, servicios, explotaciones, ingresos); 4 para lo que vence después del primer ejercicio o se liga a las obras (informe anual, registro y liquidación anuales, estado para los informes, valor histórico, instrumental) y para el inventario final y la reversión, que se construyen con el mismo corte del inventario anual.
- Fuera de alcance, para otros módulos: red, estaciones, pasos a nivel y obras de arte en RED; estado y clase de vía, enrieladura y material producido en MAN; seguro sobre los bienes, pago de la participación del Concedente (10.7.4.2) y tasas por inmueble (16) en FIN; armado y envío de los informes anual y final en REG; línea de base ambiental en AMB; publicación de inmuebles y patios disponibles (técnico 5.5.1) en WEB; recursos de emergencia (técnico 8.1.7) ya en SUC-023; llaves de habilitación y bienes asignados al personal (reglamento operativo arts. 245 y 509) en TRA y PER; saldos, certificados y reclamos de los contratos de BCyL (C98) en FIN y OBR.
- No apareció en las fuentes ningún texto dirigido al agente.
- Verificación: `DATABASE_URL=postgres://crm:crm@localhost:5432/crm_t0_22 pnpm verificar` en verde (trazabilidad: 80 requisitos, 3 hechos; 127 tests). La primera corrida tuvo un timeout en `plataforma/db/src/pruebas.test.ts` (crear una base con PostGIS en el Postgres compartido con otros agentes); las dos corridas siguientes pasaron sin cambios.
