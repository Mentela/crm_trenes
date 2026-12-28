---
id: T1-529
titulo: Red ferroviaria: avisar si otro módulo nombra el elemento que se da de baja
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-514]
requisitos: [REQ-RED-004]
requiere_humano: true
---

## Objetivo

Al dar de baja un elemento mal cargado ([T1-514](T1-514-red-ferroviaria-prioridad-alta-dar-de-baja-un-elemento-mal-cargado-antes-del-acta.md)), el control mira solo los registros de red ferroviaria. Si otro módulo lo nombra, como un suceso que cerró un cruce irregular en ese paso a nivel, la baja sale sin aviso y ese registro sigue nombrando algo que ya no vale.

## Criterio de aceptación

- El módulo declara un puerto por el que otros módulos dicen qué registros suyos nombran un elemento, sin leer sus tablas. Sin nadie conectado, la baja funciona como hoy.
- Con un registro que lo nombra, la baja responde 409 `elemento-con-dependencias`, como con los registros propios, y dice qué tipo de registro es, sin nombres de personas y sin mostrar uno que está fuera del alcance de quien pregunta.
- La nota lista qué módulos guardan hoy el id de una estación, un paso, una obra o un segmento, y propone una tarea por cada uno que haya que conectar.
- Tests por ruta atendidos con `crm_app`; `SPEC.md` y OpenAPI al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md); contrato 5.4.2; REQ-RED-004.

## Notas

- Prioridad baja. No es condición de la primera toma de posesión.
- Pedida por la sesión de revisión en la PR #540, 2026-12-25.
