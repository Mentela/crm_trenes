---
id: T1-53
titulo: Ambiente: residuos y materiales peligrosos, y gestión social con reuniones, convenios, permisos de paso y reclamos
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-46]
requisitos: [REQ-AMB-011, REQ-AMB-012]
requiere_humano: false
---

## Objetivo

Registrar los retiros de residuos hasta su disposición final y la gestión social con las comunidades.

## Criterio de aceptación

- Cada retiro registra tipo (catálogo con marca de peligroso), cantidad y unidad, origen, transportista y destino; un retiro peligroso no se cierra sin el certificado de disposición final con huella; totales por tipo, origen y período.
- Cada reunión, convenio o permiso de paso tiene fecha, ramal y km, partes y documento con huella; uno con vencimiento avisa antes.
- Cada reclamo tiene recepción, ubicación, estado y respuesta fechada; sin respuesta pasado el plazo configurado genera una alerta.
- Pasa REQ-AMB-011 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-AMB-012 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Técnico 21.4, 25.2.10.17, 25.3.14 y 25.3.26.1; contrato 19.1.1, 19.3.1 y 19.6.8

## Notas

- Creada por T0-30 (planificación de la etapa 1).
