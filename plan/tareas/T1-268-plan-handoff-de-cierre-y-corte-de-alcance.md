---
id: T1-268
titulo: Plan: handoff de cierre y corte de alcance
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar al plan lo que Lorenzo aprobó el 2026-12-10 (transmitido por la sesión de revisión): el corte de alcance de los hallazgos y un handoff de cierre que junte lo que tiene que revisar al final del proyecto. No toca código.

## Criterio de aceptación

- `plan/decisiones.md`, «Cómo se decide»: el corte de alcance como regla, con fecha 2026-12-10 y «aprobado por Lorenzo». Los medios y bajos que no son de seguridad, de datos personales (Ley 25.326) ni de plazos o efectos legales van a «Deuda técnica» del handoff; lo crítico y lo alto de cualquier tipo, y lo medio o bajo de esos tres temas, siguen abriendo tarea.
- `plan/handoff-cierre.md`, nuevo, con encabezado (propósito, cómo se mantiene y fecha) y cinco secciones:
  - a) decisiones tomadas por delegación, pendientes de confirmación: fecha, tema, qué se decidió, alternativas descartadas, PR y tarea de origen, y ADR;
  - b) pendientes de validar con el asesor, cada uno con su artículo;
  - c) archivos de control para Lorenzo, agrupados en CI y Playwright, roles de base, variables, almacén S3 y MinIO, y `herramientas/`;
  - d) antes de producción: alojamiento, usuarios reales de Keycloak, migración de sucesos reales, manual del STC, Res. MEC 1984/2026, ERP y lo demás que surgió del relevamiento;
  - e) deuda técnica, con PR de origen, archivo y línea y qué hacer. Entradas iniciales: T1-262 (PR #262, `apps/worker/src/worker.test.ts:334-335` y `:357-358`) y T1-266 (PR #264, `modulos/trafico/src/aplicacion/avisos.test.ts:65`), que salen de las tareas propuestas en la PR #265 por el corte de alcance.
- Enlaces relativos a los ADR y a las tareas que existen en `desarrollo`.
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Mensaje de la sesión de revisión del 2026-12-10 con la aprobación de Lorenzo (corte de alcance y handoff).
- Verificado contra `origin/desarrollo` (`7c22fb7`): `plan/decisiones.md`, `plan/PLAN.md`, `docs/arquitectura.md`, `docs/adr/`, `plan/requisitos/*.md`, las tareas citadas, `apps/worker/src/worker.test.ts`, `modulos/trafico/src/aplicacion/avisos.test.ts`, `modulos/exportacion/src/dominio/avance.ts`, `plataforma/archivos/src/configuracion.ts`, `apps/api/src/registro.ts`, `infra/postgres/01-roles.sh`, `docker-compose.yml`, `.github/workflows/ci.yml`, `apps/web/playwright.config.ts` y los nombres de variables de `.env.example`; contra `origin/tarea/T1-264` (`76a883c`, PR #265): la tarea T1-264 y las Notas de T1-257 y T1-258.

## Notas

- Creada el 2026-12-10; `hecha` al integrarse. El id T1-268 lo reservó la PR #265 (T1-264) para esta tarea.
- **Humana** porque fija una regla nueva de «Cómo se decide» y crea el documento que revisa Lorenzo.
- Las tareas que solo existen en la rama de la PR #265 (T1-261, T1-263, T1-265, T1-267 y T1-269) se nombran sin enlace; al integrarse esa PR, la siguiente PR de plan puede enlazarlas.
- Quedaron afuera del handoff, por no poder sostenerse en `desarrollo`:
  - «GET /red/ramales no responde en la API real» (ADR 0014): `apps/api/src/registro.ts:57` ya le pasa `db` al plugin de red ferroviaria.
  - «Inventario inicial integrado con firmas fabricadas por el servidor» y «Fallos de `crm_app` en eventos, red e informes»: T1-167, T1-175, T1-227, T1-230 y T1-231 ya están `hechas`.
  - «Marca `set_config` mientras haya un solo rol» (ADR 0011): los roles ya existen (T0-40 a T0-42 `hechas`).
  - «DNS64 en el despachador» (T0-17): `plataforma/eventos/src/destinos.ts` ya excluye `64:ff9b::/96`.
  - «Imagen de MinIO que ya no existía» (T0-08): `docker-compose.yml:38` fija una versión; no se verificó que funcione.
- Se dejaron fuera de la deuda técnica lo que ya tiene tarea (T1-91 para la firma por cargo; T1-213 para los huecos del test de usos y el ancla; T1-248 a T1-250 para el worker con `crm_worker`): figuran en a, c o d.
- Los ADR 0002, 0006 y 0008 en Propuesta no son decisiones por delegación: van en la sección d.
- No toca código, archivos de control ni `docs/fuentes/`.
