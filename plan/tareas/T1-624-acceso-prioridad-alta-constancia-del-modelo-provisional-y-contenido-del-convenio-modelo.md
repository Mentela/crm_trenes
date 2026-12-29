---
id: T1-624
titulo: Acceso: prioridad alta: constancia del modelo provisional en el convenio y contenido mínimo del convenio modelo
etapa: 2
modulo: modulos/acceso
estado: lista
depende: [T1-623]
requisitos: [REQ-ACC-003, REQ-ACC-005]
requiere_humano: true
---

## Objetivo

La Res. MEC 1984/2026 (anexo, art. 4) pide que un convenio firmado con un modelo sin aprobar deje constancia de eso, y fija ocho contenidos mínimos del modelo. Hoy el sistema no pide la constancia y controla cuatro cláusulas. **Va antes de firmar el primer convenio real.**

## Criterio de aceptación

- Registrar un convenio con una versión provisional del modelo exige la constancia de que se firmó así y de que se adecuará al modelo que se apruebe y, si hace falta, al procedimiento definitivo. Sin ella, 422 (test REQ-ACC-005). Con un modelo aprobado no se pide (test).
- Presentar una versión del modelo exige indicar dónde trata cada contenido de a) a h). Los que faltan salen juntos en un 422 (test REQ-ACC-003).
- El inciso g), el régimen sancionatorio, figura «pendiente» y no «falta» hasta que se registre la aprobación de las pautas, con su acto y su fecha. Desde ahí se exige (tests REQ-ACC-003 de los dos casos).
- Los convenios y las versiones ya registrados no se invalidan ni se modifican: un listado muestra a cada uno lo que le falta (test con uno anterior a la tarea).
- Las cuatro cláusulas que hoy se exigen en el convenio se siguen exigiendo.
- Registrar la aprobación de las pautas exige el rol `concesionario`. Un operador o un subcontratista reciben 403 (test).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita y publica su evento. Los textos nuevos no se copian en la auditoría, el evento ni el log. Migración nueva, sin editar las aplicadas. `SPEC.md` al día.
- REQ-ACC-003 y REQ-ACC-005 pasan a `Estado: hecho`.

## Fuentes

- [Res. MEC 1984/2026](../../docs/normas/res-mec-1984-2026.md), anexo, arts. 4 y 13, y art. 2 de la resolución
- Técnico 2.1.1.8 y 5.4.2.3; contrato 7.2.5.1; [plan/requisitos/ACC.md](../requisitos/ACC.md)

## Notas

- Creada por [T1-622](T1-622-plan-la-res-mec-1984-2026-en-los-requisitos-de-acceso.md), 2026-12-29, por pedido de la sesión de revisión.
- **Sensible, prioridad alta:** son condiciones con efecto legal de los convenios con los operadores.
