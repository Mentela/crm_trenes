---
id: T2-92
titulo: Acceso: prioridad alta: empresas y usuarios vinculados, y rechazo auditado de lo no publicado
etapa: 2
modulo: modulos/acceso
estado: lista
depende: [T2-07, T2-94, T2-95, T2-100]
requisitos: [REQ-ACC-019]
requiere_humano: true
---

## Objetivo

Ningún operador vinculado puede leer información privilegiada antes de su publicación (contrato 7.2.10.2). Para eso hay que saber, en cada fecha, quién es vinculado.

## Criterio de aceptación

- Se trata como vinculado todo usuario designado y todo usuario cuya empresa sea una operadora vinculada vigente en la línea, incluido el personal del concesionario designado para su operación propia. La empresa concesionaria queda fuera de la regla por empresa: para su personal vale solo la designación. «Interpretación: validar con el asesor» (tests REQ-ACC-019).
- **La vinculación se calcula por fecha desde el historial,** no desde la columna `vinculado`, que cambia en el acto aunque la vigencia sea futura (test con una vigencia futura).
- Publica `acceso.vinculado.designado` y `acceso.vinculado.revocado` (usuario, `operadorEmpresaId`, `linea`, `vigenteDesde`, `vigenteHasta`), también al cambiar la vigencia de una designación, y `acceso.operador.vinculado` (`operadorEmpresaId`, `linea`, `vigenteDesde`, `vigenteHasta`, `esLaConcesionaria`) en el alta, en cada cambio de la marca y una sola vez por cada vinculado ya registrado, en forma idempotente. En camelCase, como los demás eventos del módulo (tests). Que tráfico los proyecte se prueba en T2-20.
- Un vinculado no lee los borradores de los criterios, del procedimiento ni del convenio modelo: recibe 404, como cualquiera que no puede leerlos, y no los ve en los listados. La forma de registrar las lecturas de los criterios, y las permitidas del procedimiento y del convenio modelo, ya la dejó [T2-100](T2-100-acceso-las-lecturas-de-lo-no-publicado-con-la-forma-del-adr-0025.md): acá se suma la regla del vinculado y no se repite. Crear y publicar criterios, y gestionar designaciones, le da 403 (tests).
- **La auditoría del rechazo de una lectura se confirma antes de responder 404,** con `auditarConsultaNoPublicada` y los campos del ADR 0025 (test que la busca en la base). Vale para todo el que pide por id un borrador o una versión presentada que no puede leer, sea vinculado o no (tests con un operador no vinculado y con la CNRT). Si no se pudo, el mismo 404 y la línea en el log (tests: la respuesta es igual para un id que existe y uno que no, también con la cabeza tomada y con los lugares ocupados).
- El 403 de crear, publicar y gestionar designaciones no es una lectura: se audita antes de responder, como hoy, con `auditar` y no con `auditarConsultaNoPublicada` (test).
- **Un vinculado que lee la versión vigente** de los criterios, del procedimiento o del convenio modelo queda registrado con su `publicacionId`; con la auditoría ocupada recibe 503, y quien no es vinculado la recibe igual (tests). La vigente la lee un operador de cualquier línea (test).
- Una versión reemplazada del procedimiento o del convenio modelo da 404 a quien no es concesionario, como hoy, y no se registra (test).
- **Separación de funciones:** crear, revocar o cambiar la vigencia de una designación, y cambiar la marca de vinculación, exigen el rol `concesionario`. Un operador, un subcontratista, la autodesignación, la autorrevocación, el cambio de vigencia propio y un vinculado que gestiona designaciones reciben 403 (un test de cada uno).
- Deja REQ-ACC-019 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-81.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma. Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea`, con índice; las de registros rechazan el DELETE. Migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance`, y las rutas por id llaman `exigir` antes de leer o escribir. Tests por ruta, atendidos con `crm_app`, vistos en rojo antes, con un usuario de otra empresa que no ve nada y recibe 404. `pnpm verificar` en verde.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 7.2.4.2 y 7.2.10.2; anexo IV 5.2
- ADR 0012 y [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md)

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Pedida por la sesión de revisión, 2026-12-30, por delegación, al partir [T2-07](T2-07-acceso-criterios-y-publicacion.md). El ADR que esperaba, el de T2-94, ya está aceptado.
- Ajustada el 2026-12-30 por [T1-629](T1-629-plan-registros-al-dia-despues-de-la-587.md) (revisión de la PR #626): un borrador responde 404 también a un vinculado, para no decirle que existe. El 403 queda para crear, publicar y gestionar designaciones.
- Ajustada el 2026-12-30 por [T2-99](T2-99-plan-ajustar-las-tareas-por-el-adr-0025.md), por el [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md), ya aceptado: suma T2-95 y [T2-100](T2-100-acceso-las-lecturas-de-lo-no-publicado-con-la-forma-del-adr-0025.md), y dice qué pasa si la auditoría está ocupada.
