---
id: T2-92
titulo: Acceso: prioridad alta: empresas y usuarios vinculados, y rechazo auditado de lo no publicado
etapa: 2
modulo: modulos/acceso
estado: lista
depende: [T2-07, T2-94]
requisitos: [REQ-ACC-019]
requiere_humano: true
---

## Objetivo

Ningún operador vinculado puede leer información privilegiada antes de su publicación (contrato 7.2.10.2). Para eso hay que saber, en cada fecha, quién es vinculado.

## Criterio de aceptación

- Se trata como vinculado todo usuario designado y todo usuario cuya empresa sea una operadora vinculada vigente en la línea, incluido el personal del concesionario designado para su operación propia. La empresa concesionaria queda fuera de la regla por empresa: para su personal vale solo la designación. «Interpretación: validar con el asesor» (tests REQ-ACC-019).
- **La vinculación se calcula por fecha desde el historial,** no desde la columna `vinculado`, que cambia en el acto aunque la vigencia sea futura (test con una vigencia futura).
- Publica `acceso.vinculado.designado` y `acceso.vinculado.revocado` (usuario, `operadorEmpresaId`, `linea`, `vigenteDesde`, `vigenteHasta`), también al cambiar la vigencia de una designación, y `acceso.operador.vinculado` (`operadorEmpresaId`, `linea`, `vigenteDesde`, `vigenteHasta`, `esLaConcesionaria`) en el alta, en cada cambio de la marca y una sola vez por cada vinculado ya registrado, en forma idempotente. En camelCase, como los demás eventos del módulo (tests). Que tráfico los proyecte se prueba en T2-20.
- Un vinculado no lee los borradores de los criterios, del procedimiento ni del convenio modelo: recibe 404, como cualquiera que no puede leerlos, y no los ve en los listados. Crear y publicar criterios, y gestionar designaciones, le da 403 (tests).
- **La auditoría del rechazo se confirma antes de responder, sea 404 o 403,** con un test que la busca en la base. Lleva empresa, línea, tipo de dato, período, versión, si estaba publicado y resultado (permitida o rechazada), como fija el ADR de T2-94.
- **Separación de funciones:** crear, revocar o cambiar la vigencia de una designación, y cambiar la marca de vinculación, exigen el rol `concesionario`. Un operador, un subcontratista, la autodesignación, la autorrevocación, el cambio de vigencia propio y un vinculado que gestiona designaciones reciben 403 (un test de cada uno).
- Deja REQ-ACC-019 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-81.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma. Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea`, con índice; las de registros rechazan el DELETE. Migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance`, y las rutas por id llaman `exigir` antes de leer o escribir. Tests por ruta, atendidos con `crm_app`, vistos en rojo antes, con un usuario de otra empresa que no ve nada y recibe 404. `pnpm verificar` en verde.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.4.2 y 7.2.10.2; anexo IV 5.2
- ADR 0012

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Pedida por la sesión de revisión, 2026-12-30, por delegación, al partir [T2-07](T2-07-acceso-criterios-y-publicacion.md). Espera a que el ADR de T2-94 esté decidido.
- Ajustada el 2026-12-30 por [T1-629](T1-629-plan-registros-al-dia-despues-de-la-587.md) (revisión de la PR #626): un borrador responde 404 también a un vinculado, para no decirle que existe. El 403 queda para crear, publicar y gestionar designaciones.
