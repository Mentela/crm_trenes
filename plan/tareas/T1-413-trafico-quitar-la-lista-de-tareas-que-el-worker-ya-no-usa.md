---
id: T1-413
titulo: Tráfico: quitar la lista de tareas que el worker ya no usa
etapa: 1
modulo: modulos/trafico
estado: hecha
depende: [T1-389]
requisitos: []
requiere_humano: true
---

## Objetivo

Desde [T1-389](T1-389-worker-prioridad-alta-pasa-los-datos-de-la-concesion-a-stc-y-trafico.md) el worker arma los avisos con `crearTareasDeTrafico`, que recibe los datos de la concesión. El módulo conserva la lista `tareas`, sin esos datos, y su `SPEC.md` y sus comentarios dicen que es la que corre. Si alguien la vuelve a registrar, faltan avisos.

## Criterio de aceptación

- `modulos/trafico/src/worker.ts` deja de exportar `tareas` y sus comentarios no la nombran.
- Los tests que usen la lista pasan a armar la tarea con `crearTareasDeTrafico` y conservan sus asserts. Si alguno cambia, la PR lo explica.
- `SPEC.md` (línea 25 y la tabla de archivos) dice que `apps/worker` registra lo que arma `crearTareasDeTrafico`.
- Ningún aviso cambia de texto, de día ni de destinatario. `pnpm verificar` en verde.

## Notas

- **Sensible** por el módulo que toca. No cambia el comportamiento.
- Seguimiento de la PR #434.
- **Búsqueda antes de quitarla** (`git grep` en todo el repo, sobre `desarrollo` en 1dcf9f4): fuera del módulo, `@crm/trafico/worker` solo se importa en `apps/worker/src/registro.ts` (`crearTareasDeTrafico` y `suscriptores`) y en `apps/worker/src/configuracionDeLosModulos.ts` (`crearTareasDeTrafico` y `ConfiguracionInvalida`). `apps/api` y los tests de `apps/worker` no lo importan. La lista `tareas` solo la usaban dos tests del módulo: `src/http/plugin.test.ts` y `src/aplicacion/avisos.test.ts`.
- **Plan y hecho:** se quitó `tareas` de `src/worker.ts`, los dos tests arman la tarea con `crearTareasDeTrafico` y `SPEC.md` (tabla de archivos y «Montaje») dice que `apps/worker` registra lo que arma esa función. No cambió la función, ni el horario, ni `src/aplicacion/avisos.ts`.
- **Un assert cambió de forma**, en `src/http/plugin.test.ts`, «las tareas armadas con la concesión tienen el nombre y el horario de las de siempre»: antes comparaba con lo que daba la lista `tareas`; ahora, con los valores escritos (`trafico.avisos-de-comunicacion`, `23 6 * * *`, `America/Argentina/Buenos_Aires`), que son los que daba la lista. Exige lo mismo. Queda igual al assert del test anterior del archivo, que antes miraba la lista; no se borró ninguno de los dos.
- Los demás asserts son los mismos y cambia solo de dónde sale la tarea. El test «la tarea programada del worker corre el reloj contra la base» ahora le pasa una concesión de prueba y sigue usando la hora del sistema.
- **Sin test nuevo:** no hay comportamiento nuevo.
- **Verificación local:** lint, tipos, límites y trazabilidad, y los tests de `modulos/trafico` completos más siete archivos de `apps/worker` (los que registran o corren las tareas, y el de la configuración): 209 tests en verde. La corrida completa de `pnpm verificar`, con cobertura, no se hizo local: queda para el CI de la PR.
- **Revisión:** el agente no tenía subagentes en su sesión, así que releyó el diff él mismo contra este archivo. No hubo revisión en contexto limpio: queda para la sesión de revisión.
- **Tema de la nota:** el 5, el mismo de T1-388 y T1-389, porque es el reloj del sistema de tráfico. También roza el 2 (comunicaciones a la AC).

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** se borró del módulo de tráfico una lista vieja de tareas que armaba los avisos sin los datos de la concesión y que el proceso de avisos ya no usaba. Los avisos siguen saliendo a las 6:23, hora argentina, con el mismo texto, los mismos días y los mismos destinatarios.
  Cambió un assert: `modulos/trafico/src/http/plugin.test.ts` exigía que el nombre y el horario de la tarea fueran iguales a los de la lista borrada, y ahora exige esos mismos valores escritos en el test. En `modulos/trafico/src/aplicacion/avisos.test.ts` no cambió ningún assert, solo de dónde sale la tarea.
- **Por qué es sensible:** es la parte que avisa que falta comunicarle a la AC el sistema de tráfico de una línea (contrato 5.2.1 inc. 7 y 5.2.2 inc. 2; PBCG 3.2.11).
- **Qué mirar:** ¿después de desplegar, la tarea `trafico.avisos-de-comunicacion` sigue corriendo una vez por día a las 6:23, hora argentina?
- **Si está mal:** si algo usara todavía la lista borrada, el proceso de avisos no arrancaría y se detendrían también los avisos de los demás módulos. Se arregla volviendo atrás este cambio; no toca datos guardados.
