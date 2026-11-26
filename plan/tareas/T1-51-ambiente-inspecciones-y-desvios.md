---
id: T1-51
titulo: Ambiente: inspecciones y monitoreo, desvíos y acciones correctivas con verificación de eficacia
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-48]
requisitos: [REQ-AMB-009, REQ-AMB-013]
requiere_humano: false
---

## Objetivo

Registrar las inspecciones y el monitoreo ambiental y social, y los desvíos que abren con sus acciones correctivas hasta verificar su eficacia.

## Criterio de aceptación

- Cada inspección registra fecha, responsable, ubicación (ramal y km, obra u obrador), ámbito, aspecto de un catálogo versionado, resultado y evidencias con huella; se filtra por contratista (legajos de T1-48).
- Un resultado «no conforme» abre un desvío.
- Una acción correctiva no se crea sin desvío, análisis de causa, responsable y fecha; no pasa a «implementada» sin evidencia ni a «cerrada» sin verificación de eficacia; «no eficaz» la reabre; vencida sin implementar genera una alerta.
- Pasa REQ-AMB-009 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-AMB-013 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Contrato 19.3.1, 19.3.2, 19.6.3 y 19.6.4; técnico 17.1.2 y 25.4.1.4.1.1

## Notas

- Creada por T0-30 (planificación de la etapa 1).
