# 0011. Roles de base separados: migrador, aplicación y dueño de la auditoría

Estado: Aceptada · Fecha: 2026-11-26 · Decide: Lorenzo (por delegación, la sesión principal; revisable con un ADR nuevo) · Origen: T0-36

## Contexto

T0-36 pide que `auditoria.encadenar()` sea `SECURITY DEFINER` con un dueño propio de la auditoría «que la aplicación no usa», y que el rol de la aplicación no tenga UPDATE ni DELETE sobre `auditoria.cabeza` ni `auditoria.registro` (REQ-PLA-003; técnico 9.1.4 y 9.2.5; ARO art. 6: «registrada en forma inviolable»).

Hoy hay **un solo rol de base**: la misma `DATABASE_URL` migra (el worker corre `migrarMonorepo` al arrancar, `apps/worker/src/worker.ts`) y atiende la aplicación, y por eso es dueño de todas las tablas. El dueño de una tabla puede apagar sus triggers y reescribirla; lo prueba el test «el dueño de las tablas, sin superusuario, reescribe la cadena y la cabeza» de `plataforma/auditoria/src/auditoria.test.ts`, y lo cubre a medias el anclaje externo de la cabeza.

Lo comprobado en PostgreSQL 17.5 (base `crm_t0_36`) al preparar T0-36:

1. Un rol sin `CREATEROLE` no puede crear el rol de la auditoría: una migración `0002` que lo cree falla con el rol que hoy migra en el test de arriba (`nosuperuser nocreaterole`).
2. Un rol con `CREATEROLE` que crea `crm_auditoria` queda con `ADMIN OPTION` sobre él y puede darse `SET` (`grant crm_auditoria to <él> with set true` funciona). Si ese rol es también la aplicación, la aplicación puede hacer `set role crm_auditoria` y recuperar todo: la garantía queda vacía.
3. `select … for update` exige el privilegio UPDATE: si la aplicación pierde UPDATE sobre `auditoria.cabeza`, `auditar()` tiene que tomar la cabeza con una función `SECURITY DEFINER` (eso sí queda dentro de `plataforma/auditoria`).

Separar el rol que corre la aplicación del que es dueño de las tablas no se resuelve dentro de un módulo: toca cómo se provisionan los roles (`infra/`, `docker-compose.yml`, CI, la base gestionada), quién migra al desplegar, las bases de prueba y los permisos de todos los esquemas.

## Opciones consideradas

| Opción | A favor | En contra | Costo de operar |
| --- | --- | --- | --- |
| A. Tres roles provistos fuera de las migraciones: `crm_migrador` (dueño de los esquemas, corre las migraciones), `crm_app` (la aplicación: solo DML según grants, sin DDL ni membresías) y `crm_auditoria` (`NOLOGIN`, dueño de las tablas y funciones de la auditoría) | La aplicación de verdad no puede tocar la auditoría ni hacerse dueña; el `SECURITY DEFINER` tiene sentido; separa además DDL de DML en todos los módulos | Dos credenciales (`DATABASE_URL` y `DATABASE_URL_MIGRACION`); el worker deja de migrar con la credencial de la aplicación (paso de despliegue o credencial aparte); cada migración otorga permisos a `crm_app` (o `alter default privileges`); `infra/`, CI y `@crm/db/pruebas` crean los roles | Un paso más al desplegar y una credencial más que custodiar |
| B. Un solo rol; la migración crea `crm_auditoria` si puede (`CREATEROLE`) y le pasa la propiedad | Sin cambios de infraestructura | La aplicación conserva `ADMIN` sobre el rol y puede volver a usarlo (punto 2): cumple la letra, no la garantía; falla donde el rol no tiene `CREATEROLE` | Igual que hoy |
| C. Un solo rol, sin rol propio: se endurece solo lo que no depende de roles (marca de `encadenar()` en `proteger_cabeza`, `registrado_en` monótono, huella recalculada en el trigger, particiones por bloque) y la reescritura por el dueño sigue a cargo del anclaje externo | Sin cambios de infraestructura; se puede hacer ya | El dueño (la aplicación) sigue pudiendo apagar triggers; el primer criterio de T0-36 queda sin cumplir | Igual que hoy |

## Decisión

**Opción A.** Mientras tanto se hace ya la parte de C que no depende de roles (criterios 2 a 5 de T0-36, que se queda con ellos).

Precisiones al aceptar (revisión de la PR #34):

- El esquema `auditoria` **no** usa `alter default privileges` para `crm_app`: solo grants explícitos (INSERT y SELECT en `registro`, EXECUTE en `encadenar` y `tomar_cabeza`, nada en `cabeza`). Un test conectado como `crm_app` comprueba que `has_table_privilege(..., 'UPDATE')` y `has_table_privilege(..., 'DELETE')` dan falso sobre `registro` y `cabeza`.
- Mientras exista un solo rol, una marca puesta con `set_config` dentro de `encadenar()` solo frena el salto accidental o por anidamiento, no un UPDATE deliberado de la aplicación (la marca es legible en `pg_proc.prosrc`). La garantía real es `current_user = crm_auditoria` en `proteger_cabeza`, que llega con los roles.
- Tareas: T0-40 (`plataforma/db`: roles en las bases de prueba y migración con la credencial del migrador), T0-41 (`apps/worker`: deja de migrar con la credencial de la aplicación) y T0-42 (`plataforma/auditoria`: dueño `crm_auditoria`, `SECURITY DEFINER` y grants). La creación de los roles en `infra/`, `docker-compose.yml` y CI son archivos de control y los hace una persona.

## Consecuencias (si se elige A)

- `infra/` (archivo de control) crea los tres roles en el PostgreSQL de desarrollo y CI; en producción los crea quien administra la base gestionada. Las migraciones no crean roles: los suponen.
- `crm_migrador` es miembro de `crm_auditoria` (para pasarle la propiedad y migrar la auditoría); `crm_app` no es miembro de nada. La credencial del migrador la usa solo el despliegue, nunca un proceso que atiende pedidos.
- `@crm/db`: `migrarMonorepo` recibe un pool del migrador; el worker y la API dejan de migrar con la credencial de la aplicación. `@crm/db/pruebas` asegura los roles (son de todo el servidor) con el mismo cuidado de carreras que la plantilla (T0-16) y da un pool como `crm_app`.
- Cada esquema otorga a `crm_app` lo que necesita (`alter default privileges` por esquema o grants en cada migración); el chequeo de límites puede verificarlo.
- El test del dueño sin superusuario cambia de premisa: el dueño de la auditoría ya no es la aplicación, sino `crm_auditoria` (o quien tenga su membresía). Se adapta para actuar con ese rol y sigue afirmando lo mismo: que solo el anclaje externo delata una reescritura del dueño.
- Cuándo revisar: si la base gestionada elegida no permite roles `NOLOGIN` con membresías, o si aparece otro esquema que necesite un dueño propio (documentos firmados).
