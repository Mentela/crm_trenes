---
id: T1-696
titulo: Sucesos: prioridad alta: declarar los vacíos que hoy se aceptan por la conversión
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

La API convierte los tipos de lo que recibe: un `km: null` se guarda como 0. Antes de apagar esa conversión ([T1-698](T1-698-api-prioridad-alta-un-numero-vacio-no-se-guarda-como-cero.md)), sucesos tiene que declarar en su esquema lo que hoy acepta gracias a ella.

## Criterio de aceptación

- `conductor` y `jefeTren` declaran que `""`, `0`, `false`, `[""]`, `[0]` y `[false]` valen `null`, como promete `PERSONAS_VACIAS`. Se comportan igual con la conversión y sin ella (tests con las dos).
- `personasDelAviso.test.ts` queda igual y en verde.
- **La nota trae la lista completa, de todos los módulos montados,** de los campos numéricos y booleanos de los cuerpos que hoy convierten: el campo, la ruta y qué pasa con `null`, `true`, `"7"` y `[5]`. Separa los que deberían aceptar `null` y no lo declaran. Es una lectura: no se cambia ningún otro módulo.
- OpenAPI y `SPEC.md` al día.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-SUC-001; contrato 24.3.1; Ley 25.326, art. 4
- `modulos/sucesos/src/http/esquemasDeSucesos.ts` ([T1-178](T1-178-sucesos-persona-del-aviso-sin-coercion-implicita.md))

## Notas

- **Sensible, prioridad alta, antes de cargar datos reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- La API de prueba de la web repite este esquema y un test los compara. Si el cambio la rompe, se frena y se consulta a la sesión de revisión: esa parte es de [T1-697](T1-697-web-prioridad-alta-los-formularios-y-la-cola-mandan-cada-dato-con-su-tipo.md).
- Va primero de tres. Pedida por la sesión de revisión, 2026-12-31, al leer la PR #690.
