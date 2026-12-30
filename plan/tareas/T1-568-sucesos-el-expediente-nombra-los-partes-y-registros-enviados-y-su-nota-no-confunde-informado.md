---
id: T1-568
titulo: Sucesos: el expediente nombra los partes y registros enviados, y aclara qué es «informado»
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-496, T1-553]
requisitos: [REQ-SUC-008, REQ-SUC-014]
requiere_humano: true
---

## Objetivo

El expediente de un suceso no dice en qué parte diario o registro semestral se informó, y la nota que explica los cambios ([T1-496](T1-496-sucesos-prioridad-alta-el-expediente-dice-que-cambio-desde-que-se-informo-el-suceso.md)) usa «informado» de un modo que se lee como que ya se le avisó a una autoridad. **Tiene que estar antes de entregar el primer expediente real.**

## Criterio de aceptación

- **Los envíos.** El expediente lista los partes y registros enviados que incluyeron el suceso: cuál, su período, su corte, cuándo se envió y si se anuló. No lleva su contenido ni datos de otros sucesos.
- **«Informado» es un estado interno.** La nota (`NOTA_DE_LOS_CAMBIOS_DEL_SUCESO`, `src/contratos.ts`) dice que significa que están los once datos del aviso y que no prueba que se le haya comunicado algo a una autoridad. Lo mismo en `SPEC.md` y en OpenAPI si lo repiten.
- **La nota vale con y sin los reservados.** Con ellos, las filas de los seis campos sí muestran qué decían aunque `con_valores` sea falso. También dice que el texto anterior de los demás campos reservados está en `textos_de_la_auditoria`.
- **La nota se lee bien en los dos paquetes.** Hoy dice que el parte y el registro «no figuran en el expediente de un suceso». La exportación completa lleva la misma nota ([T1-562](T1-562-worker-la-exportacion-completa-recorta-la-direccion-de-las-suscripciones-y-explica-los-cambios-de-un-suceso.md)) y ahí esos envíos sí están, en su propia tabla. O el texto vale para los dos, o cada paquete lleva el suyo.
- **`ramal` no se cierra.** Un suceso fuera de la concesión puede llevar un código que no está en la red. Se corrige el comentario de `columnasDeLaExportacion.ts` y se declara como límite en `SPEC.md`: un texto escrito ahí queda en claro.
- Test con un suceso en dos partes, uno anulado, y otro suceso en los mismos partes que no aparece. Tests por ruta, atendidos con `crm_app`.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.4.2, 24.3.1 y 24.3.3; Ley 25.326, art. 4; REQ-SUC-008 y REQ-SUC-014.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- Decidida por la sesión de revisión en la PR #572, 2026-12-28, por delegación. «Interpretación: validar con el asesor».
- La exportación completa toma la nota de `@crm/sucesos/contratos`: si sigue siendo una sola, el cambio le llega solo.
