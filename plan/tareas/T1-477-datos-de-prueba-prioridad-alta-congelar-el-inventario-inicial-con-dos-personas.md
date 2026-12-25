---
id: T1-477
titulo: Datos de prueba: prioridad alta: congelar el inventario inicial con dos personas
etapa: 1
modulo: apps/datos-de-prueba
estado: lista
depende: [T1-457, T1-476]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

La carga congela el inventario inicial de Belgrano con la ruta de un solo paso. [T1-476](T1-476-bienes-prioridad-alta-otra-persona-confirma-el-congelamiento-del-inventario-inicial.md) agrega el pedido y la confirmación. La carga tiene que usarlos antes de que esa ruta se saque.

## Criterio de aceptación

- Un usuario inventado pide congelar y otro, con el mismo alcance, confirma.
- La carga termina igual que hoy, también repetida o cortada entre el pedido y la confirmación, y el inventario de Belgrano queda congelado con su acta.
- Los tests existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2; REQ-BIE-006.

## Notas

- **Sensible:** va en la cadena de la primera toma de posesión. No toca datos reales.
- Pedida por la sesión de revisión en la PR #482, 2026-12-25.
