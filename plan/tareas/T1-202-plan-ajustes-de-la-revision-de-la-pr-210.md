---
id: T1-202
titulo: Plan: ajustes de la revisión de la PR 210 a T1-197, T1-198, T1-199 y T1-201
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Aplicar a las tareas existentes los cuatro hallazgos de la revisión de la PR #210 (T1-196), decididos en la sesión de revisión del 2026-12-02 por delegación de Lorenzo (se aplica la recomendación de la sesión; `plan/decisiones.md`, «Aceptadas por delegación»). No crea tareas de implementación: solo ajusta T1-197, T1-198, T1-199 y T1-201.

## Criterio de aceptación

- T1-197 (`plataforma/identidad`, medio): el verificador rechaza los roles combinados del concesionario con el 403 `rol-reservado-no-habilitado` que ya existe, no con un código propio. El criterio cita dónde se maneja hoy ese código: `plataforma/identidad/src/verificador.ts` y `SPEC.md`; `plataforma/ui/src/http.ts` (`esRolReservadoNoHabilitado`), `src/sinConexion/cola.ts` y `SPEC.md`; `apps/web/src/pwa/cola.ts` y `apps/web/src/sesion/`.
- T1-198 (`modulos/red-ferroviaria`, bajo): el 422 de las progresivas futuras usa el código propio `tramo-con-progresivas-futuras`, y el criterio 1 ya no contradice al 2.
- T1-199 (`modulos/bienes`, medio): se autoriza por el bien del informe (empresa y bienes del informe), sin filtrar por `o.linea` ni por el alcance sobre la ocupación, con un test REQ-BIE-004 de un usuario con alcance solo en la línea nueva del bien.
- T1-201 (`plataforma/db`, bajo): la nota ya no da la PR #208 por abierta (integrada en `5217303`) y dice que va primera en la próxima tanda humana.
- `plan/decisiones.md`, «Aceptadas por delegación (revisar al cierre del proyecto)»: una fila por cada hallazgo, con fecha 2026-12-02, opción elegida y alternativas.
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisión de la PR #210 (T1-196), sesión del 2026-12-02: dos hallazgos medios (T1-197 y T1-199) y dos bajos (T1-198 y T1-201); regla de delegación de Lorenzo (`plan/decisiones.md`).
- Verificado contra `origin/desarrollo` (`7b73e71`): `plataforma/identidad/src/permisos.ts`, `verificador.ts` y `SPEC.md`; `plataforma/ui/src/http.ts`, `src/sinConexion/cola.ts` y `SPEC.md`; `apps/web/src/pwa/cola.ts` y `src/sesion/`; `modulos/sucesos/src/aplicacion/exportacion.ts` y `avisos.ts`; `modulos/red-ferroviaria/src/aplicacion/desafectacion.ts`, `redALaFecha.ts` y `progresivas.ts`; `modulos/bienes/src/aplicacion/ocupaciones.ts`, `informesConjuntos.ts` y `db/migraciones/0007-bienes-de-informe-conjunto.sql`; `plataforma/db/src/exportacion.ts`.

## Notas

- Creada el 2026-12-02; `hecha` al integrarse.
- T1-75 (`bb97b5c`), T1-183 (`5217303`) y T1-133 (`16e13b0`) ya están integradas: las citas de T1-197, T1-199 y T1-201 que las daban por abiertas pasan a `origin/desarrollo`.
- T1-199 sigue humana aunque T1-133 ya esté integrada: cambia quién lee datos personales (Ley 25.326) y la decisión de alcance de T1-88.
- No toca código, archivos de control ni `docs/fuentes/`.
