---
id: T1-381
titulo: Bienes: la lectura del inventario y del reclamo no muestra la clave ni la versión del PDF en el almacén
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-356]
requisitos: [REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Leer el inventario inicial o un reclamo devuelve `clave` y `version` de cada PDF (`archivo` y `constanciaDeEnvio`) a cualquiera que los lea, también a la CNRT. Son identificadores internos del almacén. T1-356 los sacó de la verificación; acá se sacan de las lecturas. Decidido por la sesión de revisión, 2026-12-22 (PR #406).

## Criterio de aceptación

- Los roles externos (CNRT y AC) no ven clave, versión ni bucket: reciben el documento y un enlace de descarga firmado, de corta duración.
- El concesionario los ve solo si la interfaz los usa; si no, tampoco.
- El enlace respeta el alcance y el rol de quien lo pide, y la descarga queda auditada como las que ya hay.
- Un test por rol, que busque la clave, la versión y el bucket en toda la respuesta. OpenAPI y `SPEC.md` al día.
- `pnpm verificar` en verde, y e2e si cambia una pantalla.

## Fuentes

- Contrato 5.4.2 y 9.6.7; Ley 25.326, art. 9 (seguridad de los datos); [plan/decisiones.md](../decisiones.md), 2026-12-22.

## Notas

- **Sensible:** cambia lo que lee la CNRT.
