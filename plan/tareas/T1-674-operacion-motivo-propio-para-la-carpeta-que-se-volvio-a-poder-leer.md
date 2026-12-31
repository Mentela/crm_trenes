---
id: T1-674
titulo: Operación: motivo propio para la carpeta que se volvió a poder leer
etapa: 1
modulo: plataforma/operacion
estado: lista
depende: [T1-572]
requisitos: []
requiere_humano: true
---

## Objetivo

Quien cierra a mano el aviso de una carpeta que el sistema no podía leer elige «carpeta borrada a mano», aunque solo le haya devuelto el acceso. La pantalla lo aclara, pero la auditoría, que no se corrige, guarda que se borró algo que no se borró.

## Criterio de aceptación

- Hay un motivo de cierre nuevo, `acceso-recuperado` o parecido: la carpeta se puede leer de nuevo y adentro no queda ninguna exportación cortada.
- Solo vale para el aviso de la carpeta ilegible. En el de una exportación sin borrar se rechaza como un motivo que no está en la lista (tests).
- El paquete dice qué motivos valen para cada tipo de aviso. `MOTIVOS_DE_CIERRE_A_MANO` no cambia, porque la API lo recorre entero con otro tipo: la API pasa a usar lo nuevo en [T1-678](T1-678-api-cerrar-un-aviso-porque-se-recupero-el-acceso.md).
- La migración solo agrega el valor permitido. Los avisos ya cerrados no cambian (test).
- La auditoría guarda ese motivo, con el tipo y el id, sin la máquina ni la ruta (test).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md), punto 6 y enmienda del 2026-12-31; Ley 25.326, art. 9
- `plataforma/operacion/src/avisos.ts`

## Notas

- **Sensible, prioridad media, antes de producción.** Al cerrarla lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Pedida por la sesión de revisión al leer la PR #666, 2026-12-31.
