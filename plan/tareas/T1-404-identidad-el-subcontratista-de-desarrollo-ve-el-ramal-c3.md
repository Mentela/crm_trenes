---
id: T1-404
titulo: Identidad: el subcontratista de desarrollo ve el ramal c3
etapa: 1
modulo: plataforma/identidad
estado: lista
depende: [T1-377]
requisitos: []
requiere_humano: true
---

## Objetivo

El usuario `subcontratista` del realm de desarrollo tiene el ramal `C3`, y los módulos lo escriben `c3`: no ve nada de su ramal y su aislamiento no se puede comprobar con los datos de prueba. Es el criterio de [T1-377](T1-377-identidad-usuarios-del-realm-de-desarrollo-con-los-cargos-que-firman-el-expediente.md) que quedó sin cumplir, porque obligaba a cambiar tests de otros dos paquetes.

## Criterio de aceptación

- El realm (`keycloak/realm-crm.json`) y `src/pruebas.ts` dicen `c3`.
- **No se normalizan mayúsculas** en la comparación del alcance: lo que se corrige es el dato.
- Cambian de `C3` a `c3` los 11 asserts que listan las Notas de T1-377 (3 de `plataforma/identidad`, 5 de `plataforma/ui` y 3 de `apps/web`) y los de `apps/web/e2e/alcance.spec.ts`. Ninguno cambia lo que comprueba.
- Un test comprueba que ve lo de `c3` y nada de otro ramal.
- `pnpm verificar` en verde. E2e de `apps/web` en verde.

## Notas

- **Sensible:** datos de identidad y asserts existentes; la PR los lista.
- **Toca tres paquetes a propósito:** el usuario de ejemplo es uno solo y los tests de `plataforma/ui` y `apps/web` lo importan. Por separado, alguna de las partes quedaría en rojo. En esos dos paquetes solo cambian tests.
