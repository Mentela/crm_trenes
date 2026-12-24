---
id: T1-377
titulo: Identidad: usuarios del realm de desarrollo con los cargos que firman el expediente de un suceso
etapa: 1
modulo: plataforma/identidad
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Seguimiento de T1-375 (datos de prueba), 2026-12-22. Con los usuarios del realm de desarrollo no se puede completar ningún expediente que lleve firmas. Solo hay dos cargos: `jefe_via_y_obras@belgrano` (`jefe-via-belgrano`) y `responsable_operador` (`responsable-operador`). Todo documento firmado (`DOCUMENTOS_DEL_EXPEDIENTE`, `modulos/sucesos/src/dominio/expediente.ts`) pide al menos uno de los que faltan.

## Criterio de aceptación

- `plataforma/identidad/keycloak/realm-crm.json` suma un usuario por cargo, con rol `concesionario`, para `jefe_transporte`, `jefe_mecanica`, `jefe_up`, `referente_so` y `responsable_concesionario`. Alcanza con la línea Belgrano, donde ya está `jefe-via-belgrano`. Los nombres son genéricos, como los que hay.
- `USUARIOS_CON_CARGO` (`plataforma/identidad/src/pruebas.ts`) suma los mismos, y `realm.test.ts` sigue comparando los dos.
- Un segundo usuario con cargo `jefe_via_y_obras` y otro con `jefe_up` cubren San Martín y Urquiza, para poder cerrar sucesos fuera de Belgrano.
- Un usuario con rol `concesionario` y `datos_reservados`, aparte de los anteriores: hoy nadie puede leer los datos reservados de prueba.
- El ramal del subcontratista pasa de `C3` a `c3`, como lo escriben los módulos.
- Ningún usuario con cargo tiene `administracion` ni `datos_reservados`.
- Ningún test existente cambia de título ni de asserts. `pnpm verificar` en verde.

## Fuentes

- SO-PE-001 V.1.6 a V.1.10, V.2.5, V.3.7 y V.5; SO-001 IV.4.5; [ADR 0013](../../docs/adr/0013-cargos-firmantes-como-roles-funcionales.md).

## Notas

- **Humana:** toda tarea de `plataforma/identidad` lo es (T0-30). Es solo el realm de desarrollo.
- Los usa [T1-380](T1-380-datos-de-prueba-la-red-y-un-expediente-completo-y-firmado.md).
- **Plan:** test en `realm.test.ts` por criterio, después el realm y `pruebas.ts`. Solo `plataforma/identidad`.
- **Hecha, con un criterio sin cumplir: el ramal del subcontratista sigue en `C3`** (2026-12-24). Se probó el cambio a `c3` en el realm y en `USUARIOS_DE_EJEMPLO`, que `realm.test.ts` exige iguales, y rompió 11 tests existentes. Choca con otros dos criterios de esta tarea, «ningún test existente cambia de asserts» y `pnpm verificar` en verde, y 8 de los 11 son de otros paquetes. Se dejó `C3` y no se tocó ninguno. Hace falta otra tarea, con alcance en los tres paquetes. Los asserts que fallaron:
  - `apps/web/src/sesion/usuario.test.ts:52`;
  - `apps/web/src/shell/ramales.test.tsx:150`;
  - `apps/web/src/shell/selector.test.tsx:156`;
  - `plataforma/ui/src/alcance/alcance.test.ts:52`, `:194`, `:253`, `:278` y `:342`;
  - `plataforma/identidad/src/plugin.test.ts:200`, `:365` y `:428`.
  - No se corrieron los e2e con `c3`. `apps/web/e2e/alcance.spec.ts:145`, `:149` y `:152` usan ese usuario y esperan «Ramal C3»: hay que mirarlos en esa tarea.
- **Usuarios nuevos,** todos de la concesionaria, con rol `concesionario` y la clave de desarrollo de los demás:
  - Belgrano, uno por cargo: `jefe-transporte-belgrano`, `jefe-mecanica-belgrano`, `jefe-up-belgrano`, `referente-so-belgrano` y `responsable-concesionario-belgrano`;
  - San Martín y Urquiza: `jefe-via-san-martin-urquiza` y `jefe-up-san-martin-urquiza`;
  - `lector-datos-reservados`, sin cargo, con `datos_reservados` y alcance en toda la concesión. En `pruebas.ts` va en `USUARIOS_CON_DATOS_RESERVADOS`, porque no ocupa un cargo.
- **Límite, según lo pedido:** en San Martín y Urquiza nadie ocupa `jefe_transporte`, `jefe_mecanica`, `referente_so` ni `responsable_concesionario`. Ahí no se completan el informe de descarrilamiento (/02), el de incidente (/05) ni los documentos conjuntos con el operador.
- **Tests:** ninguno existente cambió. Los cinco nuevos no llevan requisito en el título: la tarea no tiene ninguno.
- **Qué no se probó:** importar el realm en un Keycloak real y entrar con los usuarios nuevos. Un Keycloak que ya importó el realm no toma los cambios: hay que recrear su contenedor.
- **Revisión:** la sesión no tenía subagentes. La hizo el mismo agente que implementó, así que **no hubo revisión independiente**.
- **Quedó desactualizado, fuera del alcance:** el comentario de `apps/web/e2e/oidc-falso.ts:30` dice que el realm no le asigna a nadie `datos_reservados`, y «Lo que falta» de `apps/datos-de-prueba/README.md` todavía nombra los cargos y el lector que ya están (lo actualiza T1-380).
- **Criterio que pasó a otra tarea** (T1-399, 2026-12-24): el ramal del subcontratista en minúscula pasó a [T1-404](T1-404-identidad-el-subcontratista-de-desarrollo-ve-el-ramal-c3.md).

## Para la revisión final

- **Tema:** 4. Quién firma y con qué cargo
- **Prioridad:** media
- **Qué cambió:** el directorio de usuarios de desarrollo suma ocho usuarios genéricos. Siete ocupan los cargos que firman el expediente de un suceso; el octavo puede leer los datos personales reservados y no ocupa ningún cargo.
  No cambia ninguna regla de firma ni de permisos, ni ningún test que ya existía. No se cumplió un punto pedido: el ramal del subcontratista sigue escrito `C3` y no `c3`.
- **Por qué es sensible:** los cargos habilitan a firmar documentos con efecto legal (SO-PE-001 V.1.6 a V.1.10, V.2.5, V.3.7 y V.5; SO-001 IV.4.5) y el rol del octavo usuario abre datos protegidos por la Ley 25.326. La clave de todos es la de desarrollo y está en el repositorio.
- **Qué mirar:** ¿está claro que este directorio es solo de desarrollo, y que en producción los usuarios, los cargos y las claves los carga el administrador del cliente en el suyo?
- **Si está mal:** si este directorio llegara a un entorno con datos reales, cualquiera que lea el repositorio podría entrar, firmar y leer datos reservados. Hay que borrar ahí todos los usuarios de ejemplo y revisar en la auditoría qué hicieron.
