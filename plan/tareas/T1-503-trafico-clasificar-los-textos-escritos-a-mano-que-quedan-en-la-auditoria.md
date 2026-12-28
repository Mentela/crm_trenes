---
id: T1-503
titulo: Tráfico: clasificar los textos escritos a mano que quedan en la auditoría
etapa: 1
modulo: modulos/trafico
estado: hecha
depende: [T1-473]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Tráfico guarda en la auditoría, y en sus eventos, el fundamento de cada decisión sobre el sistema de tráfico. Ninguna migración los marca y nadie los clasificó. La auditoría no se puede cambiar y sale entera en la exportación final, también en la pedida sin los datos reservados. **Tiene que estar antes de cargar datos reales de este módulo.**

## Criterio de aceptación

- La nota lista todos los textos escritos a mano del módulo que llegan a la auditoría o a un evento, y qué se hizo con cada uno. Por lo menos: el fundamento de una decisión del sistema.
- Los fundamentos, los motivos y las observaciones técnicas pueden quedar en claro. El `SPEC.md` lo declara, y la ayuda del campo dice que no se escriban nombres ni datos de personas.
- Lo que suele nombrar a una persona, y lo que no entre claro en ninguno de los dos grupos, va a una tabla reservada, con su id en la auditoría, como en [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md). Los eventos no lo llevan o lo declaran reservado.
- Si algo pasa a una tabla reservada, un test lo carga por la API y comprueba que no aparece en la auditoría ni en los eventos.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad media.**
- Pedida por la sesión de revisión en la PR #514, 2026-12-25.

### Qué se hizo (2026-12-25)

- Se aplicó la fila «Datos de personas en la auditoría de los módulos» de `plan/decisiones.md` (2026-12-25). Se siguieron las cuatro llamadas a `auditar` y las cuatro a `publicar` del módulo: alta, edición y comunicación a la AC (`src/aplicacion/decisiones.ts`) y avisos del reloj (`src/aplicacion/avisos.ts`).
- Llegan tres textos escritos a mano: `fundamento`, `sistema` y `referencia`. Los tres quedan en claro, declarados en `SPEC.md`, y su descripción en OpenAPI pide no escribir nombres ni datos de personas.
- Nada pasó a una tabla reservada, así que no hay migración nueva ni cambia la forma de los eventos.
- No cambió cómo se decide, se comunica ni se avisa: del código cambiaron solo tres descripciones de la API y un comentario.
- `src/http/textosDeLaAuditoria.test.ts`, por ruta y con `crm_app`. El primer test recorre los cuerpos de OpenAPI y exige la lista exacta de textos libres, cada uno con la ayuda: uno nuevo sin clasificar lo hace fallar. El segundo carga, comunica, edita y avisa, y exige en qué lugares de la auditoría y de los eventos aparece cada texto, y que no aparezcan el nombre del usuario ni el contenido de la constancia.

### Todos los campos revisados

| Registro | Campo | Qué se hizo |
| --- | --- | --- |
| Decisión (alta y edición, `antes` y `despues`, y sus dos eventos) | `fundamento` | Fundamento, escrito a mano: en claro, declarado, con la ayuda |
| Decisión, comunicación y sus tres eventos | `sistema` | Escrito a mano. Es un dato técnico, el nombre de un producto: en claro, declarado, con la ayuda |
| Comunicación a la AC (también dentro de `comunicaciones` en cada edición) y su evento | `referencia` | Escrita a mano. Es el número de un trámite, con el mismo criterio que la referencia del acta y la del reclamo en la rama de T1-499: en claro, declarada, con la ayuda |
| Decisión | `linea`, `decision` | Listas cerradas: sin cambio |
| Decisión | `firmaDelContrato`, `tomaDePosesion`, `decididaEl` | Fechas: sin cambio |
| Decisión | `id`, `empresaId`, `version`, `comunicacionVigente`, `registradoEn`, `actualizadoEn` | Los pone el sistema: sin cambio |
| Decisión, comunicación | `registradoPor`, `registradaPor` y el `actor` de la auditoría | Id del usuario, sin su nombre: es la prueba de quién lo hizo |
| Comunicación a la AC | `id`, `decision`, `comunicadaEl`, `registradaEn` | Id, lista cerrada, fecha y hora: sin cambio |
| Comunicación a la AC | `constancia.clave`, `.version`, `.tipo`, `.tamano`, `.huella` | La clave se arma con ids, no con el nombre del archivo; el tipo es uno de tres: sin cambio. El evento lleva solo la huella |
| Comunicación a la AC | contenido de la constancia | No llega a la auditoría ni al evento: está solo en el almacén |
| Evento de la edición | `cambios`, `version` | Nombres de campos y un número: sin cambio |
| Aviso del reloj (auditoría y evento) | `avisoId`, `decisionId`, `empresaId`, `linea`, `falta`, `hito`, `umbralDias`, `venceEl`, `restanteDias` | Ids, listas cerradas, fechas y números; el actor es `sistema:…`: sin cambio |

### Límites, sin cumplir o sin probar

- La ayuda es un pedido, no un control: un nombre escrito en `fundamento`, `sistema` o `referencia` no se detecta y queda en la auditoría.
- El módulo no tiene pantallas: la ayuda está solo en OpenAPI. La que se haga tiene que mostrarla.
- Lo auditado antes no se tocó. Hoy no hay datos reales.
- El comentario de `apps/worker/src/exportacion/exportacionCompleta.ts` que nombra los fundamentos de tráfico «(T1-502 a T1-504)» está fuera de este módulo. Sigue siendo cierto que salen en claro.
- `pnpm verificar` entero, con cobertura, queda para el CI. Sin pantallas, no se corrió Playwright.

### Asserts existentes que cambiaron

Ninguno.

### Verificación

Con la base y el almacén reales, por separado y con código de salida 0: `pnpm lint`, `pnpm -r --workspace-concurrency=1 typecheck`, `pnpm limites`, `pnpm trazabilidad`, y Vitest sobre `modulos/trafico` (11 archivos, 127 tests) y `openapi.test.ts` y `composicion.test.ts` de `apps/api` con `stcYTrafico.test.ts` de `apps/worker` (3, 15). El test de la ayuda se vio fallar antes de agregarla, en los cinco campos. El de los lugares describe lo que ya pasaba: pasó desde el principio.

**Revisión:** la hizo primero el mismo agente sobre el diff. Después lo leyeron dos revisores en contexto limpio, uno de código y uno de seguridad, sobre `8b592e2`, sin hallazgos.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** alta
- **Qué cambió:** la ayuda de tres campos de tráfico en la documentación de la API ahora pide no escribir nombres ni datos de personas: el fundamento de la decisión del sistema de tráfico, el nombre del sistema y el número de la nota a la autoridad. Los tres siguen quedando a la vista en la auditoría y en los eventos, como antes, y ahora está declarado. No cambió nada de cómo se decide, se comunica o se avisa sobre el sistema de tráfico. No cambió ningún assert de los tests que ya existían.
- **Por qué es sensible:** toca el módulo de operación de trenes. Además, la auditoría no se puede corregir y sale entera en la entrega final de la concesión, también cuando se pide sin los datos reservados: si alguien escribe ahí el nombre de una persona, queda (Ley 25.326).
- **Qué mirar:** el fundamento quedó a la vista porque así lo dice la decisión del 2026-12-25. Esa decisión no menciona ni el nombre del sistema ni el número de la nota: quedaron a la vista porque nombran un producto y un trámite, no a una persona, y sirven para probar qué se le comunicó a la autoridad. ¿Está bien que esos dos queden a la vista?
- **Si está mal:** hay que hacer una migración con una tabla reservada, como la de sucesos, y cambiar el código para que el campo vaya ahí, antes de cargar datos reales. Lo que ya se haya escrito en la auditoría no se puede sacar.
