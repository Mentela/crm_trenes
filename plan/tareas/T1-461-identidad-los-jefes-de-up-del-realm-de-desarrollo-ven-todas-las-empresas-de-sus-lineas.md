---
id: T1-461
titulo: Identidad: los Jefes de UP del realm de desarrollo ven todas las empresas de sus líneas
etapa: 1
modulo: plataforma/identidad
estado: lista
depende: [T1-72]
requisitos: [REQ-PLA-006]
requiere_humano: true
---

## Objetivo

Los documentos a la CNRT llevan los sucesos de todas las empresas de la línea ([T1-72](T1-72-sucesos-parte-y-registro-envio.md)): solo los emite, los lee y valida su envío quien las ve a todas. En el realm de desarrollo los dos Jefes de UP, `jefe-up-belgrano` y `jefe-up-san-martin-urquiza`, tienen en su alcance solo a la concesionaria. Con esos usuarios no se puede probar la validación de un envío registrado tarde, que decide el Jefe de UP.

## Criterio de aceptación

- En `keycloak/realm-crm.json` y en `src/pruebas.ts`, los dos usuarios tienen `*` en `empresas`. Sus líneas, sus cargos y sus roles no cambian.
- Ningún otro usuario cambia de alcance.
- `realm.test.ts` comprueba el alcance de los dos y sigue comparando el realm con `pruebas.ts`. Si un test de otro paquete contaba con el alcance anterior, se anota en Notas y no se afloja.
- `pnpm verificar` en verde.

## Fuentes

- Técnico 8.4.1; contrato 7.6.5.1 y 24.1.3.1; SO-PE-001, formulario /01; REQ-PLA-006.

## Notas

- **Sensible:** permisos. Es solo el realm de desarrollo, con usuarios inventados. Prioridad media.
- Pedida por la sesión de revisión en la PR #454, 2026-12-25. Los usuarios reales van en el handoff, sección d.
