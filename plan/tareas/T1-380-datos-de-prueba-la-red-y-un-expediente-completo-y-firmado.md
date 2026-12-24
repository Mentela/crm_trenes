---
id: T1-380
titulo: Datos de prueba: la red de las tres líneas y un expediente completo con todas sus firmas
etapa: 1
modulo: apps/datos-de-prueba
estado: lista
depende: [T1-377, T1-379]
requisitos: []
requiere_humano: true
---

## Objetivo

Cerrar los dos criterios de T1-375 que quedaron **sin cumplir** porque los módulos y el realm no lo permitían: «Red» (hoy la carga termina con 0 ramales y todos los sucesos figuran fuera de la concesión) y «un expediente completo y firmado» (los `CERRADO-*` están completos pero no llevan documentos, y los que llevan firmas están incompletos).

## Criterio de aceptación

- **Red:** tramos, estaciones, pasos a nivel y obras de arte de Belgrano, San Martín y Urquiza, por las rutas de [T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md). Los nombres y las progresivas salen de `docs/fuentes/` cuando están; lo inventado se reconoce como tal. Cada entidad raíz lleva «DATO DE PRUEBA».
- **Subcontratista:** la red de prueba tiene a `via-norte` como responsable vigente de un tramo del ramal c3 de Belgrano, con su autorización. Sin eso, el usuario `subcontratista` no ve nada (`alcanceSegunRed`, REQ-RED-006). Un test entra como ese usuario: ve lo del c3 y nada de otro ramal.
- La red se carga antes que los sucesos. Un test comprueba que los sucesos en ramales cargados figuran dentro de la concesión, y que las pantallas de la red (`/red/ramales`, `/red/tramos`, `/red/capa`) devuelven datos de las tres líneas.
- **Expediente:** un suceso con al menos un documento que exige firmas queda `completo: true`, con todas puestas por usuarios de [T1-377](T1-377-identidad-usuarios-del-realm-de-desarrollo-con-los-cargos-que-firman-el-expediente.md) distintos de quien registró. Un test lo comprueba.
- **Bienes** (criterios que [T1-376](T1-376-datos-de-prueba-bienes-ambiente-acceso-peaje-trafico-y-stc.md) no pudo cumplir): el relevamiento conjunto de Belgrano queda cerrado, y el inventario inicial, congelado con su acta. Cierra el informe un usuario con `datos_reservados` de T1-377. Un test comprueba que los 60 bienes se cargan con la red que carga esta tarea, y no con la que siembra el test.
- Vale todo lo que exige T1-375: por las rutas y con `crm_app`, las mismas listas blancas, repetible, y una regla por campo en «nadie es real».
- Si la marca de pruebas es de otro dueño y no se pudo dar el permiso para leerla, la carga lo avisa al terminar y dice quién lo tiene que dar ([T1-402](T1-402-datos-de-prueba-la-aplicacion-puede-leer-la-marca-de-pruebas.md)).
- `README.md`: se quitan de «Lo que falta» los puntos resueltos, y la tabla de usuarios dice que el ramal del subcontratista es `c3` ([T1-404](T1-404-identidad-el-subcontratista-de-desarrollo-ve-el-ramal-c3.md)). `pnpm verificar` en verde.

## Notas

- **Sensible**, como T1-375: escribe en la auditoría encadenada y en un almacén COMPLIANCE, y usa identidad.
- `cargar.test.ts` afirma hoy que los expedientes con firmas están incompletos: es el estado que esta tarea cambia, y la PR lo explica.
- El criterio del subcontratista se sumó el 2026-12-24, por la revisión de la PR #440, y el del aviso de la marca, por la de la PR #446.
- Mientras no se haga, la demo de cierre de etapa no muestra la red.
