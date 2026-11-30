# 0015. Exportación completa del final de la concesión: con qué rol lee, dónde corre y dónde se guarda

Estado: Aceptada (opción A) · Fecha: 2026-11-30 · Origen: T1-61 (bloqueada) · Decide: una persona (revisable con un ADR nuevo)

## Contexto

T1-61 (`apps/api`, REQ-PLA-011, técnico 9.2.6) pide entregar al final de la concesión todos los esquemas en formato abierto con un manifiesto único de huellas y la cadena de auditoría verificable. La ruta exige el rol `administracion` de T1-86, la exportación corre como trabajo (no en el request), pide los datos reservados con `incluirReservados` de T1-56, el archivo va a `@crm/archivos` bajo `exportaciones/`, cifrado del lado del servidor, y se descarga con `urlFirmada` de vida corta.

Al preparar la tarea (base `crm_t1_61`, todas las migraciones del monorepo aplicadas como `crm_migrador`) aparecen cuatro cosas que no se resuelven dentro de `apps/api`:

1. **El rol de la aplicación no puede leer todo.** `has_table_privilege('crm_app', …, 'SELECT')` da falso en 13 de las 122 tablas: `auditoria.cabeza`, `eventos.entregas`, `eventos.outbox`, `eventos.recepciones`, `eventos.suscripciones`, `informes.emitidos`, `red.calibracion`, `red.ejes`, `red.estaciones`, `red.km_de_estaciones`, `red.lineas`, `red.puntos_fijos` y `red.ramales`. `auditoria.cabeza` es a propósito (ADR 0011: «nada en `cabeza`»), y sin ella `verificarCadena()` de `@crm/auditoria`, que contrasta el final de la cadena con la cabeza, falla como `crm_app`. Darle a `crm_app` SELECT sobre todo amplía lo que la aplicación que atiende pedidos puede leer, que es justo lo que ADR 0011 acota.
2. **Dónde corre el trabajo.** Por ADR 0003 y ADR 0008 el trabajo lento va en cola de pg-boss y lo atiende `apps/worker`; la API no tiene pg-boss ni atiende colas. Que la API encole y el worker exporte toca `apps/worker` (otra tarea); que la API exporte en segundo plano en su propio proceso es estado en memoria entre requests (ADR 0008) y se pierde con un reinicio o un despliegue.
3. **`@crm/archivos` no sirve hoy para el archivo de la entrega.** `subir()` recibe el contenido entero en memoria (`Uint8Array`) con tope de 50 MB por omisión, acepta solo PDF, PNG y JPEG (con firma), no tiene opción de cifrado del lado del servidor y deja cada objeto en bloqueo COMPLIANCE por 60 años. Una exportación de toda la concesión pesa varios GB, es un archivo empaquetado (tar o zip), lleva los datos personales reservados de toda la concesión (Ley 25.326) y, bloqueada 60 años, nadie podría borrarla aunque la copia ya se haya entregado.
4. **El verificador de la API todavía rechaza el rol `administracion`.** Hasta que T1-103 pase `empresaConcesionaria` a `crearVerificador`, todo token con un rol reservado se rechaza (notas de T1-86): la ruta existiría pero nadie la podría usar en un despliegue.

## Opciones consideradas

| Opción | A favor | En contra | Costo de operar |
| --- | --- | --- | --- |
| A. Rol de base propio `crm_exportacion` (`LOGIN`, solo `SELECT` en todos los esquemas de la aplicación, incluida `auditoria.cabeza`, sin DML), con su credencial `DATABASE_URL_EXPORTACION` que usa solo el worker. La API registra el pedido (auditado) y encola un trabajo pg-boss; `apps/worker` lo atiende, exporta con `exportarEsquemaCompleto` y `verificarCadena`, empaqueta en streaming y sube a un **bucket o prefijo de exportaciones** del almacén con SSE, sin bloqueo COMPLIANCE y con vencimiento por ciclo de vida | `crm_app` sigue igual (ADR 0011 intacto); el trabajo sobrevive reinicios; la entrega cifrada y borrable cuando ya se entregó; la lectura completa queda en una credencial que solo existe para esto | Una credencial y un rol más (`infra/`, CI, base gestionada, archivos de control); `@crm/archivos` suma subida en streaming, tipo de archivo empaquetado, SSE y un modo sin bloqueo; tareas en `plataforma/db` (rol en las bases de prueba), `plataforma/archivos`, `apps/worker` y `apps/api` | Custodiar una credencial más que solo se usa al final de la concesión |
| B. Grants de `SELECT` a `crm_app` sobre todos los esquemas (incluida `auditoria.cabeza`) y el trabajo en `apps/worker` con la misma credencial | Sin rol nuevo | La aplicación que atiende pedidos lee todo, incluidas las tablas que hoy no ve; contradice el criterio de mínimo privilegio de ADR 0011; el almacén sigue necesitando los cambios del punto 3 | Igual que hoy |
| C. Exportación en el proceso de la API, en segundo plano, con el pool de `crm_app` | Queda en `apps/api` | No cumple «corre como trabajo» de forma durable (ADR 0008: sin estado en memoria); no puede leer 13 tablas ni verificar la cadena; el almacén sigue sin servir | Reintentos a mano tras cada reinicio |

## Decisión

**A.** La eligió Lorenzo el 2026-11-30 (lo comunicó por la sesión de revisión; queda firme al integrar esta PR, que integra una persona). Las tareas de las consecuencias son T1-124 (`plataforma/db`), T1-125 (`plataforma/archivos`) y T1-126 (`apps/worker`); T1-61 queda en `apps/api`. La parte de `infra/`, `docker-compose.yml` y CI (crear el rol y su credencial `DATABASE_URL_EXPORTACION`) es de archivos de control y la hace una persona.

## Consecuencias (si se elige A)

- `infra/`, `docker-compose.yml` y CI (archivos de control, los hace una persona) crean `crm_exportacion`; `plataforma/db` lo asegura en las bases de prueba y una migración de plataforma le da `SELECT` en cada esquema (con `alter default privileges` donde se usa, y un grant explícito en `auditoria.registro` y `auditoria.cabeza`).
- `plataforma/archivos`: subida en streaming (multipart) sin cargar el archivo en memoria, tipo `application/x-tar` (o `application/zip`) con su firma, cifrado del lado del servidor (`ServerSideEncryption`, con KMS si el despliegue lo tiene) y un almacén o prefijo sin bloqueo COMPLIANCE con vencimiento configurable.
- `apps/worker`: la tarea `api.exportacion-completa` (o del módulo que se elija) con la credencial de exportación, que escribe el resultado (clave, versión, manifiesto) y lo audita.
- `apps/api` (T1-61): la ruta de pedido con `config.permiso: { rol: "administracion", … }`, el estado del pedido, la descarga por `urlFirmada` solo para quien la pidió y con el rol vigente, y la auditoría de cada descarga. Depende además de T1-103.
- Cuándo revisar: si la base gestionada no permite un rol de solo lectura sobre todos los esquemas, o si la entrega se hace por otro medio (copia física de la base) que la CNRT acepte.
