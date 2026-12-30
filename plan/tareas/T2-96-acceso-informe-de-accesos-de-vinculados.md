---
id: T2-96
titulo: Acceso: informe de lo que leyeron los vinculados antes de cada publicación
etapa: 2
modulo: modulos/acceso
estado: lista
depende: [T2-92, T2-93, T2-95]
requisitos: [REQ-ACC-019]
requiere_humano: true
---

## Objetivo

Decir quién vio qué y cuándo antes de cada publicación, y alertar si alguien vinculado leyó algo que no estaba publicado.

## Criterio de aceptación

- El informe se arma con las consultas auditadas de todos los módulos (T2-95). Dice quién vio qué y cuándo, y sale vacío, incompleto o con alerta (test REQ-ACC-019). Uno incompleto no sale como vacío (test).
- **Alerta si un vinculado recibió algo con `publicacionId` en `null`,** o si esa publicación no existe, no cubre esa versión o no es anterior a la consulta (un test de cada una).
- Dice qué alcance cubre y si hay otros ramales. Lleva siempre el texto: «Puede faltar un intento rechazado, o una lectura del programa en curso por el personal que opera, si no se pudo registrar. Se busca en el log por `consulta-no-publicada-sin-registro`». Dice desde cuándo hay log disponible solo si está configurado; si no, dice que no se sabe (tests).
- Para capacidad, programación y restricciones, las publicaciones son las de `acceso.publicacion.realizada` y las de `boletines.restriccion.publicada` (`restriccionId`, `publicacionId`, `linea`, `publicadaEn` y `cubre`, la lista de `recurso` y `version`), que acceso proyecta por nombre con esquema propio. El contrato lo fija acá el consumidor (ADR 0012) y se prueba con eventos de esa forma (test: un vinculado con una consulta anterior a la publicación de una restricción hace salir la alerta).
- **Para `criterios`, `procedimiento` y `convenio-modelo` la publicación es la propia versión:** su `publicacionId` es el id de la versión y cubre solo esa. Se comprueba contra las tablas de acceso. Su hora es la de publicación de los criterios; en los otros dos, cuando empezó a regir: la hora en que se registró su aprobación, no la fecha del acto, o, por silencio, la más tardía entre las 0 h del día siguiente al vencimiento y la hora en que se registró la presentación; vale lo que haya pasado primero. Hoy la tabla no guarda ninguna de las dos horas de registro: se agregan acá (tests: la vigente leída después de publicarse no alerta; la misma leída antes, sí; con una presentación cargada con fecha pasada, la lectura anterior a la carga alerta).
- La vinculación se mira a la fecha de cada consulta, no a la de hoy (test).
- Lo lee solo la concesionaria con el rol `concesionario`, y no un vinculado; cada lectura del informe se audita (tests).
- Deja REQ-ACC-019 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-81.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma. Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea`, con índice; las de registros rechazan el DELETE. Migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance`, y las rutas por id llaman `exigir` antes de leer o escribir. Tests por ruta, atendidos con `crm_app`, vistos en rojo antes, con un usuario de otra empresa que no ve nada y recibe 404. `pnpm verificar` en verde.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.10.2; anexo IV 5.2; ADR 0012 y [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md)

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Pedida por la sesión de revisión, 2026-12-30, por delegación, al partir [T2-07](T2-07-acceso-criterios-y-publicacion.md).
- Ajustada el 2026-12-30 por [T2-99](T2-99-plan-ajustar-las-tareas-por-el-adr-0025.md), por el [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md), ya aceptado: la alerta compara la versión que cubrió cada publicación, y el informe advierte lo que puede faltar. Para los tres documentos de acceso, la publicación es la propia versión.
