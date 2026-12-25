---
id: T1-404
titulo: Identidad: el subcontratista de desarrollo ve el ramal c3
etapa: 1
modulo: plataforma/identidad
estado: hecha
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
- **Plan:** test nuevo en `realm.test.ts` que falle con `C3`; después el dato en el realm y en `pruebas.ts`; después los tests que usan ese usuario en los tres paquetes; al final, verificación completa y e2e.
- **Hecho:** el atributo `ramales` del usuario `subcontratista` es `c3` en `keycloak/realm-crm.json` y en `USUARIOS_DE_EJEMPLO`. No cambió la comparación del alcance ni nada de código de producción. El nombre visible del usuario sigue siendo «Vía Norte Ramal C3»: es un nombre, no el código del ramal.
- **Test nuevo:** `realm.test.ts`, «REQ-PLA-006: el subcontratista del realm ve lo del ramal c3…». Lee y escribe en `c3` de Belgrano; no en `c`, `c12`, `c14`, `c30` ni `f1`, ni en lo que no tiene ramal, ni en un `c3` de Urquiza. Falló antes de corregir el dato.
- **Asserts que cambiaron.** Son los 11 que listó T1-377, con los que los acompañan en el mismo test, y los tres del e2e. Las líneas son las de antes del cambio. En todos, el valor pasa de `C3` a `c3` y se exige lo mismo:
  - `plataforma/identidad/src/plugin.test.ts`:
    - `:200` y `:428` exigían 200 al pedir `/sucesos/C3`; ahora, al pedir `/sucesos/c3`. El assert es el mismo y cambia la URL (`:199` y `:427`);
    - `:365` exigía el alcance `ramales: ["C3"]`; ahora, `["c3"]`. La red de prueba le asigna `c3` (`:357`).
  - `plataforma/ui/src/alcance/alcance.test.ts`:
    - `:52` y `:278` exigían la única opción «Belgrano · Ramal C3»; ahora, «Belgrano · Ramal c3». `:53` y `:279` exigían `ramal: "C3"`; ahora, `"c3"`;
    - `:194` y `:253` (el valor está en `:241`) exigían «Belgrano · Ramal C3»; ahora, «Belgrano · Ramal c3»;
    - `:342` exigía que rigiera el ramal `C3` elegido y `:347` que, al elegir `F1`, rigiera `C3`; ahora, `c3` en los dos.
  - `apps/web/src/sesion/usuario.test.ts:52` exigía `ramales: ["C3"]`; ahora, `["c3"]`.
  - `apps/web/src/shell/ramales.test.tsx:150` y `:151` exigían «Belgrano · Ramal C3» en la lista y en las migas; ahora, «Belgrano · Ramal c3».
  - `apps/web/src/shell/selector.test.tsx:156`, `:158` y `:160` exigían «Ramal C3» en el botón, en la lista y en las migas; ahora, «Ramal c3».
  - `apps/web/e2e/alcance.spec.ts:145`, `:149` y `:152` exigían «Ramal C3» en el botón, en la lista y en la página; ahora, «Ramal c3».
- **Datos de prueba que cambiaron sin tocar el assert:**
  - `plugin.test.ts:375` y `:382` (la red falla y no se ve nada) pasaron a `c3`. No fallaban, pero con `/sucesos/C3` el 404 habría salido por la mayúscula y no por la falla: el test habría dejado de probar lo que dice;
  - `alcance.test.ts` suma `CATALOGO_EN_MINUSCULA` y `ramales.test.tsx` un listado propio, con `c3` en lugar de `C3` y los demás ramales iguales. Los usan solo los tests del subcontratista, así los demás asserts de esos archivos no cambian.
- **Qué ve el usuario:** cuando no llega el listado de la red, el selector muestra el código del ramal, así que dice «Ramal c3». Con el listado muestra el nombre que tenga cargado la red.
- **Qué no se probó:** importar el realm en un Keycloak real y entrar con el usuario, ni recorrer los módulos con los datos de prueba cargados. Un Keycloak que ya importó el realm no toma el cambio: hay que recrear su contenedor.
- **Condición para ver algo:** en la API, el subcontratista ve solo los ramales que están en su usuario **y** que la red le asigna a su empresa (`alcanceSegunRed`, REQ-RED-006). Hace falta que `via-norte` figure como responsable vigente de un tramo del c3. Los datos de prueba todavía no lo cargan: le toca a T1-380, que carga la red.
- **Revisión:** la sesión no tenía subagentes. La hizo el mismo agente que implementó, con los criterios de `revisor-codigo`, así que no fue independiente. **La revisión en contexto limpio se hizo después, sobre `88bb0ae`** (código, seguridad y UI): dos hallazgos de texto, ya corregidos, la condición de arriba y el título del test del e2e, que seguía diciendo «C3».
- **Quedó desactualizado, fuera del alcance:** `apps/datos-de-prueba/README.md` (tabla de usuarios y «Lo que falta») todavía dice que el realm le da `C3`, y el comentario de `apps/api/src/asignacionesDeRed.test.ts:18` dice que `c3` no es el código del realm de ejemplo.
- **Etiqueta:** el frontmatter conserva `requiere_humano: true`. La indicación de la sesión principal fue que la PR no lleve la etiqueta `requiere-humano`.
- **Verificación (2026-12-24):** los pasos de `pnpm verificar`, por separado: lint, tipos, límites y trazabilidad en verde, y 6409 tests con cobertura en verde. Una corrida anterior tuvo 7 fallas con la máquina sobrecargada, 6 por vencer los 60 s; esos dos archivos pasaron al repetirlos solos y en la corrida final.
- **E2e: ninguna corrida completa salió entera en verde.** El criterio queda por confirmar en CI. Se corrió la suite completa tres veces (172 tests), con la máquina compartida y muy cargada: pasaron 171, 164 y 164. Los de `alcance.spec.ts` pasaron en las tres, a 375 y 1280 px. Salvo uno, cada test que falló en una corrida pasó en otra.
  - El que falló en las tres es `cuenta.spec.ts:171` a 1280 px. **Falla igual en `desarrollo` sin estos cambios** (`6ae4e26`, dos de dos) y pasó solo, con menos carga. Cierra a mano un aviso que se va solo a los seis segundos, y con carga llega tarde. No se tocó: merece su propia tarea.

## Para la revisión final

- **Tema:** 11. Asserts cambiados en tests existentes
- **Prioridad:** media
- **Qué cambió:** el usuario de ejemplo del subcontratista, en el directorio de usuarios de desarrollo, tiene el ramal `c3` y no `C3`. Con `C3` no podía ver nada de su ramal.
  Cambiaron asserts, siempre de `C3` a `c3`, en `plugin.test.ts` (el alcance del usuario), `alcance.test.ts`, `usuario.test.ts`, `ramales.test.tsx`, `selector.test.tsx` y `alcance.spec.ts` (el único ramal que se le ofrece o que rige). Las Notas dicen, uno por uno, qué exigía antes y qué exige ahora.
- **Por qué es sensible:** es el usuario con el que se comprueba que un subcontratista ve solo lo suyo (contrato 7.2.10.2), y se cambiaron tests que ya existían. No cambió ninguna regla de permisos.
- **Qué mirar:** con `via-norte` cargada en la red como responsable vigente de un tramo del c3, al entrar como `subcontratista` en un entorno de desarrollo con datos de su empresa o de la concesionaria en el ramal c3 y en otro, ¿se ven los del c3 y ninguno del otro?
- **Si está mal:** si no se ve nada, revisar primero que la red tenga a `via-norte` como responsable del c3. Si no es eso, el usuario de ejemplo vería de más o de menos en desarrollo, y la prueba manual del aislamiento no serviría. Se corrige el ramal en el directorio de desarrollo y se vuelve a crear el contenedor de Keycloak; los datos de producción no dependen de este archivo.
