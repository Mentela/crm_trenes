---
id: T0-23
titulo: Requisitos de Ambiente y social (AMB)
etapa: 0
modulo: plan/requisitos/AMB.md
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Escribir `plan/requisitos/AMB.md` con cada obligación del pliego que corresponde a Ambiente y social, en el formato de `plan/requisitos/README.md`, numeradas REQ-AMB-001 en adelante. Solo documentación: no se toca código.

## Criterio de aceptación

- Cada requisito cita su artículo exacto y trae plazo y multa cuando el pliego los da
- El criterio de aceptación de cada requisito es verificable por un test automático
- Cubre todas las filas de la matriz por artículo (docs/fuentes/cobertura_pliegos.txt, desde "Matriz por artículo") que caen en Ambiente y social, y lo que agregan los hallazgos
- Las interpretaciones propias se marcan «Interpretación: validar con el asesor» (como las 5 de la demo)
- Etapa: 1 salvo que el pliego escalone la exigencia (transición, TdP, años 1, 2, 5, 15)

## Fuentes

- Contrato 19; circular 5 C68
- docs/fuentes/sintesis_de_trabajo.md
- docs/fuentes/cobertura_pliegos.txt
- docs/fuentes/hallazgos/ (buscar con Grep por artículo y por tema)

## Notas

- Plan (variante autónoma de delta4c-dev:feature; tarea chica, solo documentación): 1) listar las 7 filas de «Ambiente y social» de la matriz por artículo; 2) completar con los hallazgos 04 (contrato cl. 19, 10.3, 21.4, 22.1.1, 23.7, 24, 30.2.1 y anexo IV 5.5), 03 (1.1.1.151, 4.1.1 inc. 24 y 8.9.3), 05 y 06 (técnico 17.1.2, 19.2.4, 21.4, 23.2, 25.2.10, 25.3.14, 25.3.26 y 25.4.1.4.1.1), 08 (Disposiciones de Seguridad Operativa X.3) y 14 (circular 5, consulta 68); 3) escribir `plan/requisitos/AMB.md` en el formato del README; 4) `pnpm verificar`.
- Hecho: `plan/requisitos/AMB.md` con REQ-AMB-001 a REQ-AMB-023, todos en `pendiente` (no hay código ni tests en esta tarea). Cobertura de la matriz: línea de base con fotos aprobada por la CNRT (001 a 003), SGAS con la Ley 25.675 y la IFC (004), EIA, DIA y seguro antes de cada obra (018), reporte mensual de calidad, seguridad, higiene y ambiente (015), pasivo preexistente no conocido en 20 DH (006 y 007), acciones correctivas con eficacia (013) y auditoría de cierre (022). De los hallazgos: licencias y permisos (005), remediación de pasivos propios (008), seguimiento y monitoreo (009), incidentes ambientales desde los sucesos (010), residuos peligrosos (011), gestión social (012), contratistas y explotadores (014), sección ambiental de los informes mensuales de la cl. 24 y de obra (016), información adicional a pedido de la AC (017), monto del seguro ambiental (019), informe de seguridad, higiene y ambiente al cerrar cada obra (020), conservación 10 años después del fin (021) e informe final comparado con la línea de base (023).
- Interpretaciones marcadas «Interpretación: validar con el asesor»: tolerancia de km para decidir que un pasivo es el de la línea de base (006), incidente ambiental que nace del suceso (010), comprobante que cierra un residuo peligroso (011), reclamos de la comunidad por las normas de la IFC (012), multa general de la cl. 19 para las acciones correctivas (013), día de presentación del reporte mensual (015) y remisión de 24.1.6.1 inc. 4 a 19.6.5 leída como 19.6.7 (023).
- Etapa: 1 para lo de la transición y lo permanente (línea de base, SGAS, permisos, pasivos, monitoreo, correctivas, contratistas, conservación). El pliego escalona el resto: 3 para lo mensual y los seguros, que rigen desde la TdP como el resto del cumplimiento mensual del plan (015, 016 y 019); 4 para lo que se exige con cada obra, que empiezan después del proyecto ejecutivo (1 año desde la TdP) (018 y 020); 5, la última etapa del plan, para lo del fin de la concesión (022 y 023).
- Fuera de alcance, para otros módulos: la póliza del seguro ambiental y su renovación van en FIN (019 solo lleva el monto exigido); el armado del informe mensual de la cl. 24 en REG y el de obra en OBR (016 entrega la sección ambiental); el acceso de las autoridades ambientales a las instalaciones (contrato 4.1.1 inc. 17) va con el registro de inspecciones de REG; la Comisión de Condiciones y Medio Ambiente de Trabajo y el Balance Social de los convenios colectivos van en PER.
- No apareció en las fuentes ningún texto dirigido al agente.
- Verificación: `DATABASE_URL=postgres://crm:crm@localhost:5432/crm_t0_23 pnpm verificar` en verde (lint sin cambios; trazabilidad: 70 requisitos, 3 hechos, 3 con test; 127 tests en 9 archivos).
