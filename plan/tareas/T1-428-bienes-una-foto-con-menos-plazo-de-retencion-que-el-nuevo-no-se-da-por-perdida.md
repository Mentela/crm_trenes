---
id: T1-428
titulo: Bienes: una foto con menos plazo de retención que el nuevo no se da por perdida
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-400]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

Si se sube `ARCHIVOS_RETENCION_DIAS`, las fotos `pendiente` que ya estaban en el almacén no cumplen el plazo nuevo. La conciliación las marca `fallida`, sin vuelta atrás, aunque estén bien. Antes de [T1-400](T1-400-bienes-prioridad-alta-la-conciliacion-de-los-pdf-del-acta-no-marca-nada-si-el-almacen-no-es-el-correcto.md) lo frenaba el control del almacén, que ya no exige el plazo.

## Criterio de aceptación

- Una foto que está, con su contenido y en COMPLIANCE, pero con menos plazo que el configurado, sigue `pendiente` con un aviso en el log. No se marca `fallida` ni queda en la auditoría.
- El cierre manual tampoco la acepta como perdida: hoy la toma como `sin-retencion-compliance`.
- Sin COMPLIANCE, todo sigue como hasta ahora, con test.
- Se decide y se escribe si cuenta para los topes de falla sistémica, con test.
- El test de «con más días de retención…» cambia por esta regla, y la PR lo explica.
- `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 6.3.5; REQ-BIE-005.

## Notas

- **Sensible:** decide si se da por perdida evidencia del estado de los bienes. Prioridad media.
- Pedida por la sesión de revisión en la PR #441, 2026-12-24. Es condición de cualquier suba del plazo, no del primer despliegue.
