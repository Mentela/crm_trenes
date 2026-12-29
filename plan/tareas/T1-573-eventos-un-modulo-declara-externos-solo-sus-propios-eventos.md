---
id: T1-573
titulo: Eventos: un módulo declara externos solo sus propios eventos
etapa: 1
modulo: plataforma/eventos
estado: lista
depende: [T1-550]
requisitos: [REQ-PLA-004]
requiere_humano: true
---

## Objetivo

Seguimientos de [T1-550](T1-550-eventos-un-evento-interno-no-sale-a-un-sistema-externo.md). Un módulo puede declarar externo el evento de otro: con `eventoExterno({ tipo: "sucesos.suceso-actualizado", … })` en el contrato de ambiente pasan el test y `pnpm limites`, y el evento sale. Hoy ningún módulo declara eventos. **Tiene que estar antes de que alguno lo haga ([T1-551](T1-551-sucesos-los-eventos-que-no-tiene-que-recibir-un-externo-son-internos.md)).**

## Criterio de aceptación

- El prefijo del tipo tiene que ser el del módulo que declara. Con otro falla, y un test lo muestra.
- El control de qué archivos importan `@crm/eventos/definicion` también detecta comillas invertidas, un `.mts`, un archivo de `plataforma/eventos/src` y un `export *` en su índice. Un comentario que nombra la ruta no lo hace fallar.
- Un test que falle si se quita cada uno de estos controles: el filtro `o.externo = true` de `devolverALaCola`; que un despacho vacío en el medio no repita el aviso de un tipo no declarado, y que una suscripción que ya no está activa se olvide; que la versión sea un entero (1.5, `NaN`).
- El título de `permisosDelWorker.test.ts` que dice «seis columnas» dice siete, sin cambiar sus asserts.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.5.1; técnico 9.2.1 inc. 4; REQ-PLA-004.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #577, 2026-12-28, por delegación.
- Si el prefijo no se puede comprobar sin tocar `herramientas/` ni otro módulo, se escribe en la nota y se frena: `pnpm limites` es un archivo de control.
