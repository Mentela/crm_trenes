---
id: T1-461
titulo: Identidad: los Jefes de UP del realm de desarrollo ven todas las empresas de sus líneas
etapa: 1
modulo: plataforma/identidad
estado: hecha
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

### Qué se hizo

- Plan: primero el test del alcance en `realm.test.ts` (falló con el alcance anterior), después el realm y `pruebas.ts`.
- `jefe-up-belgrano` y `jefe-up-san-martin-urquiza` pasan de `concesionaria` a `*` en `empresas`, en los dos archivos. No cambia nada más de ellos ni de otro usuario, ni las contraseñas.
- El test nuevo exige que, de los usuarios con cargo, solo esos dos vean todas las empresas, con sus líneas, y que los demás vean solo la suya. Ningún test existente cambió.
- Ningún test de otro paquete contaba con el alcance anterior. Nombra a `jefe-up-belgrano` solo `apps/datos-de-prueba` (`casos.ts` y `loDeUnaPersona.test.ts`); a `jefe-up-san-martin-urquiza`, nadie fuera de este paquete. Ningún e2e los usa.
- **Efecto más ancho que la validación:** con `*`, estos usuarios también leen los sucesos y demás datos de las otras empresas en sus líneas, y pasan el control de alcance para escribir en ellos. También pueden emitir el parte y el registro a la CNRT de sus líneas (`exigirEmision` no pide cargo), pero quien registró un envío no lo valida (`exigirOtroValidador`). La firma como Jefe de UP sigue pidiendo ser de la empresa del suceso (`validarQuienFirma`).

### Qué quedó sin probar o sin cumplir

- No se levantó Keycloak: el realm se comprueba leyendo el archivo. Un Keycloak de desarrollo que ya tenga el realm `crm` no toma el cambio al reiniciar: hay que recrear el contenedor.
- No se validó un envío entrando con estos usuarios. La regla la cubren los tests de `modulos/sucesos`, con usuarios propios.
- `pnpm verificar` se corrió por pasos: lint, tipos, límites y trazabilidad completos, y los tests de identidad, de `apps/datos-de-prueba` y los relacionados de la API, la web y sucesos. La corrida completa con cobertura queda para el CI.
- La revisión la hizo el mismo agente que implementó: en la sesión no había subagentes.
- Quedaron viejos, fuera del alcance de esta tarea: `modulos/sucesos/SPEC.md` (párrafo «Relojes») y las Notas de T1-72 dicen que con los usuarios del realm nadie puede validar un envío.

## Para la revisión final

- **Tema:** 8. Identidad y permisos de la base
- **Prioridad:** media
- **Qué cambió:** en el realm de desarrollo, los dos Jefes de UP inventados (`jefe-up-belgrano` y `jefe-up-san-martin-urquiza`) ven todas las empresas de sus líneas; antes veían solo a la concesionaria.
- **Por qué es sensible:** es un permiso: esos usuarios también leen los datos de las otras empresas en sus líneas, pasan el control de alcance para escribir en ellos (contrato 7.2.10.2) y pueden emitir los documentos a la CNRT. Quien registró un envío sigue sin poder validarlo. Son usuarios de prueba; no toca a ninguno real.
- **Qué mirar:** ¿está bien que el Jefe de UP de una línea vea los sucesos de todas las empresas de esa línea, y no solo los de la concesionaria?
- **Si está mal:** se vuelve a poner `concesionaria` en los dos usuarios, y en desarrollo nadie puede validar un envío a la CNRT registrado tarde. Los usuarios reales se cargan aparte y hay que darles el alcance que se decida.
