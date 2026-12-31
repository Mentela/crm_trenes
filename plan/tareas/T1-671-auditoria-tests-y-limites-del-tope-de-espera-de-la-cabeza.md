---
id: T1-671
titulo: Auditoría: tests y límites del tope de espera de la cabeza
etapa: 1
modulo: plataforma/auditoria
estado: hecha
depende: [T1-640]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

[T1-640](T1-640-auditoria-prioridad-alta-tope-general-de-espera-de-la-cabeza.md) puso un tope a la espera de la cabeza de la auditoría. Al probarla quedaron dos condiciones sin test propio y dos límites sin escribir.

## Criterio de aceptación

- `vencioLaEspera` tiene un test por cada condición por separado, el tiempo y el mensaje: sacar cualquiera de las dos hace fallar uno.
- El `SPEC.md` dice dos límites:
  - Si el reloj de la base salta, el tope se corre o el error sale como `57014` sin traducir. Nada queda guardado sin auditar.
  - Con escrituras cortas sin pausa, cerca del 2 % recibe 503, y la espera no respeta el orden de llegada.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; `plataforma/auditoria/src/tope.test.ts`

## Notas

- **Sensible, prioridad media.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Pedida por la sesión de revisión al leer la PR #641, 2026-12-31.

### Lo hecho (2026-12-31)

- **Dos tests nuevos** en `plataforma/auditoria/src/tope.test.ts`, uno por condición, con `crm_app` y PostgreSQL. El corte lo da la base de verdad; lo único simulado es el reloj con el que `auditar()` mide la espera (`performance.now`).
  - **Por el mensaje:** se cancela la sentencia mientras espera la cabeza y, para `auditar()`, el tope ya pasó. Sale `57014` sin traducir.
  - **Por el tiempo:** la base corta por `statement_timeout` y, para `auditar()`, no pasó nada de tiempo. Sale `57014` sin traducir.
  - En los dos, nada queda guardado: ni el cambio, ni su evento, ni el registro.
- **Por qué hacían falta:** en el test que ya estaba (una cancelación temprana) fallan las dos condiciones juntas, y con una sola alcanza para no traducirla.
- **Los tests no mostraron ningún error en el código.** `auditar.ts` no cambia.
- **Los dos límites** están en «Espera de la cabeza» del `SPEC.md`. El 2 % es el dato de la revisión de la PR #641; no se volvió a medir.
- Ningún assert existente cambió. El estado de REQ-PLA-003 tampoco.

**Mutaciones** (sobre `vencioLaEspera`, con los 18 tests de `tope.test.ts`; se deshicieron después):

| Qué se sacó | Resultado |
| --- | --- |
| Nada | 18 en verde |
| La condición del tiempo | 1 falla: «por el tiempo». Los otros 17, en verde |
| La condición del mensaje | 1 falla: «por el mensaje». Los otros 17, en verde |

**Verificación** (Node 24, dos procesos): `plataforma/auditoria` entero, 244 tests en verde; lint, límites, trazabilidad y los tipos del paquete. No se corrieron `apps/api` ni `apps/worker`, porque no cambia el código que usan. La corrida completa de `pnpm verificar` queda para el CI.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** media
- **Qué cambió:** Se agregan dos pruebas automáticas y se escriben dos límites de la espera de la auditoría. El funcionamiento del sistema no cambia.
- **Por qué es sensible:** Toda operación que guarda algo pasa por esa espera, y nada puede quedar guardado sin su registro (REQ-PLA-003; contrato 7.2.9.1).
- **Qué mirar:** Los dos límites. Si el reloj de la base salta, la espera puede durar más o menos de 2 segundos, o el error puede salir como uno común en lugar del aviso de reintentar. Con escrituras cortas sin pausa, cerca del 2 % recibe el aviso de reintentar, y no siempre pasa primero quien llegó primero. ¿Se aceptan para producción, con el reloj del servidor ajustado de a poco?
- **Si está mal:** No hay nada que deshacer en los datos: en los dos casos la operación no se guarda y hay que repetirla. Si un límite no se acepta, se abre una tarea para cambiar la espera.
