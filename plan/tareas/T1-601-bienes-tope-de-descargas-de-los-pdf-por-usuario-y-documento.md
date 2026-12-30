---
id: T1-601
titulo: Bienes: tope de descargas de los PDF por usuario y documento
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-381, T1-294]
requisitos: [REQ-BIE-006, REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Con [T1-381](T1-381-bienes-la-lectura-del-inventario-y-del-reclamo-no-muestra-la-clave-ni-la-version-del-pdf.md), la API entrega los PDF de las actas y las constancias. Cada pedido trae el archivo entero a memoria, suma un registro a la auditoría y toma la cabeza de la cadena, sin límite. Es el riesgo por el que [T1-294](T1-294-bienes-la-verificacion-del-inventario-inicial-no-crece-sin-cota-ni-frena-la-carga-del-acta.md) le puso un tope a la verificación. **Tiene que estar antes de darle acceso a la CNRT con datos reales y, a más tardar, antes de la primera toma de posesión.**

## Criterio de aceptación

- Hay un tope de descargas por usuario y documento en una ventana, con el esquema de T1-294: se autoriza antes de contar, el exceso responde 429, el rechazo se audita una vez por ventana y la tabla no crece sin límite.
- Un usuario fuera de alcance recibe lo mismo que hoy, sin que se cuente nada.
- La tarea mide cuántas descargas a la vez aguanta la API con archivos del tamaño máximo, lo escribe y, si no alcanza, propone cómo acotarlas.
- Tests por ruta, atendidos con `crm_app`, también con pedidos a la vez. OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; técnico 9.1.4; REQ-BIE-006 y REQ-BIE-007.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 10 (Límites de uso).
- Lleva migración: usa el número que siga al último de `modulos/bienes/db/migraciones` cuando se tome.
- Decidida por la sesión de revisión en la PR #604, 2026-12-29, por delegación.
