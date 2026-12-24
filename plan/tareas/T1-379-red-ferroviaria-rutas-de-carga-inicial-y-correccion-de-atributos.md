---
id: T1-379
titulo: Red ferroviaria: rutas para la carga inicial de la red y la corrección de atributos
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-378, T1-401]
requisitos: [REQ-RED-001, REQ-RED-004]
requiere_humano: true
---

## Objetivo

Los casos de uso que cargan la red existen y tienen tests, pero ninguna ruta los llama: `src/http/index.ts` solo tiene `GET`. Sin ellas, la red no se carga por la aplicación, ni en la demo ni en producción. Seguimiento de T1-375 (datos de prueba), 2026-12-22.

## Criterio de aceptación

- **Carga inicial:** la hace el rol `concesionario`, por lote y con auditoría, desde el anexo 1 de cada PBCP. Rutas sobre los casos de uso que ya hay en `src/aplicacion/`: `importarListadoDeRamales`, `registrarPunto`, `importarCoordenadasDelAnexo2`, `importarPasosANivel` e `importarObrasDeArte`. Se suma lo que haga falta para que una base recién migrada llegue a tenerlos (línea, eje, situación, responsables).
- La carga inicial de una línea vale mientras no tenga registrada su Acta de TdP. Después, un ramal, tramo, estación o paso a nivel nuevo es un cambio de extensión: la ruta de carga inicial devuelve 409, con test, y el alta va por [T1-382](T1-382-red-ferroviaria-rutas-de-los-cambios-de-extension-con-acto-y-confirmacion.md).
- **Corrección de atributos** (km, nombre, tipo, datos del paso a nivel o de la obra de arte) sin cambiar la extensión: rol `concesionario`, con motivo obligatorio (422 si falta).
- Nunca se borra: los cambios van por vigencia y la historia se consulta a una fecha. No hay ruta `DELETE`, y un intento de borrado se rechaza.
- La AC, la CNRT y los demás roles solo leen: 403.
- Alcance por empresa, línea y ramal; entrada validada con esquema; problem+json; OpenAPI; auditoría y outbox en la misma transacción.
- Tests por ruta atendidos con `crm_app`: 201, 400, 403 por rol y por alcance, 409 al repetir, 422 sin motivo, lectura a una fecha anterior a la corrección y borrado rechazado. Los que cubren un requisito lo nombran en el título.
- `SPEC.md`: la sección «Rutas HTTP» deja de decir «Todas `GET`». `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2; PBCG 3.2.2.1 inc. 1 ap. a; circular 5, C62 (lo que no está en el Anexo I no forma parte de la concesión); PBCP de cada línea, anexo 1; [plan/decisiones.md](../decisiones.md), 2026-12-22, «Quién carga y quién cambia la red».

## Notas

- **Sensible:** decide quién escribe el inventario de la concesión.
- El corte es el Acta de TdP de la línea porque ahí se congela el inventario inicial (contrato 5.4.2). Aceptado por la sesión de revisión, 2026-12-22.
- Si no entra en una PR, se parte por tipo de activo, con una tarea por parte.
- Corregir el nombre de una línea, un ramal o una estación usa lo que agrega [T1-401](T1-401-red-corregir-el-nombre-de-una-linea-un-ramal-o-una-estacion.md): desde T1-378 `crm_app` puede agregar y dar de baja, pero no cambiar un nombre.
