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

- El informe se arma con las consultas auditadas de todos los módulos (T2-95). Dice quién vio qué y cuándo, y sale vacío o con alerta (test REQ-ACC-019).
- Las publicaciones son las de `acceso.publicacion.realizada` y las de `boletines.restriccion.publicada` (`restriccionId`, `linea`, `publicadaEn`), que acceso proyecta por nombre con esquema propio. El contrato lo fija acá el consumidor (ADR 0012) y se prueba con eventos de esa forma (test: un vinculado con una consulta anterior a la publicación de una restricción hace salir la alerta).
- La vinculación se mira a la fecha de cada consulta, no a la de hoy (test).
- Lo lee solo la concesionaria con el rol `concesionario`, y no un vinculado; cada lectura del informe se audita (tests).
- Deja REQ-ACC-019 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-81.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma. Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea`, con índice; las de registros rechazan el DELETE. Migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance`, y las rutas por id llaman `exigir` antes de leer o escribir. Tests por ruta, atendidos con `crm_app`, vistos en rojo antes, con un usuario de otra empresa que no ve nada y recibe 404. `pnpm verificar` en verde.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.10.2; anexo IV 5.2; ADR 0012

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Pedida por la sesión de revisión, 2026-12-30, por delegación, al partir [T2-07](T2-07-acceso-criterios-y-publicacion.md).
