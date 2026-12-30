---
id: T2-94
titulo: Auditoría: prioridad alta: ADR de la lectura de consultas de varios módulos y de sus campos
etapa: 2
modulo: plataforma/auditoria
estado: bloqueada
depende: []
requisitos: [REQ-ACC-019]
requiere_humano: true
---

## Objetivo

El informe de accesos de vinculados necesita leer las consultas auditadas de todos los módulos, y hoy un módulo no lee el historial de otro. Además, `auditarConsulta` no guarda la empresa, la línea ni si la consulta se permitió. **Una consulta auditada no se corrige después,** así que se decide antes de que los módulos empiecen a registrarlas.

## Criterio de aceptación

- **ADR `Propuesta`** en `docs/adr/`, con el número siguiente libre: contexto, opciones, decisión propuesta y consecuencias. No decide ni implementa nada.
- Fija los campos de cada consulta de información no publicada: empresa, línea, tipo de dato, período, versión, si estaba publicado y resultado (permitida o rechazada).
- Compara, como mínimo, un puerto de lectura en `plataforma/auditoria` limitado a esas consultas, sin huellas ni parámetros libres (el que prefiere la sesión de revisión), con que cada módulo publique las suyas como evento y con ampliar `historialDelModulo`.
- Dice quién puede leer por ese puerto, con qué rol de base (ADR 0011 y 0018), y qué datos personales salen (Ley 25.326, arts. 4 y 9).
- Trata el costo de la cabeza única de la cadena: cada lectura auditada la bloquea, y estas son lecturas frecuentes.
- La tarea pasa a `bloqueada` con el ADR en `Propuesta`. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.2.10.2; ADR 0011, 0012 y 0018; Ley 25.326, arts. 4 y 9

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Pedida por la sesión de revisión, 2026-12-30, por delegación, al partir [T2-07](T2-07-acceso-criterios-y-publicacion.md). Se hace en paralelo con esa tarea y antes de T2-92.
- **Bloqueada, 2026-12-30:** espera la decisión del [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md), en `Propuesta`. Lo decide la sesión de revisión, por delegación. No cambia código.
- **Propone** un puerto de lectura en `plataforma/auditoria`, y una función y una acción propias, `consulta-no-publicada`, con campos cerrados. Lo compara con publicar eventos, ampliar `historialDelModulo` y una cadena aparte.
- **Suma tres campos a los pedidos:** la empresa del usuario (sin ella no se sabe si era de una vinculada), el ramal (sin él, un usuario limitado a un ramal vería los demás) y cuándo cambió el dato (sin él no se sabe si la publicación cubría esa versión).
- **Tres puntos a decidir,** con recomendación en el ADR: qué se contesta si un rechazo no se pudo auditar; si un vinculado recibe algo publicado con la auditoría ocupada; y si lo que leyó cada persona queda en claro en la cadena y en la exportación completa.
- **Correcciones de las dos revisiones:** se registra también lo que un vinculado recibe como publicado; el alcance incluye ramales; un registro mal formado deja el informe marcado incompleto; se nombra la exportación completa; el tope de espera baja a 1 s, con un máximo en curso de 3 por proceso y 1 por usuario; y el 404 de un borrador no cambia.
- **El costo de la cabeza** sale de una prueba propia, con base local y máquina compartida. No se volvió a medir al corregir. Los valores de 1 s, 3 y 1 y el ejemplo de volumen son propuestas, no medidas.
- **Si se acepta, una PR de plan cambia** (esta PR no toca esas tareas):
  - **T2-07:** usa `auditarConsultaNoPublicada`, con un registro por pedido y no uno por borrador; el tipo es `criterios`; si no se puede auditar un rechazo, 404 y no 500. Pedir `estado=borrador` sin permiso deja de registrarse, porque no nombra un dato. Si ya está integrada, lo hace una tarea nueva, antes de producción.
  - **T2-92:** la misma función en lugar de los campos sueltos, también para lo publicado que lee un vinculado. El rechazo se confirma antes de responder salvo que la auditoría falle. Pasa a depender de T2-95.
  - **T2-95:** la función, el rechazo de esa acción en `auditar()`, el puerto con empresas, líneas y ramales, el índice, el tope y el máximo en curso. Tests: un registro mal formado y otro con un esquema desconocido (informe incompleto, con su secuencia); un usuario limitado a un ramal; la misma respuesta para un id que existe y uno que no, con la cabeza tomada y con los lugares ocupados; y otras rutas que siguen respondiendo mientras tanto.
  - **T2-20 y T2-81:** la misma función en lugar de `auditarConsulta`, también para lo publicado que lee un vinculado, con ramal y fecha del último cambio. T2-81 la usa solo para restricciones futuras. T2-20 suma T2-95 a `depende`, o lo hereda de T2-92.
  - **T2-96** (no estaba en el pedido): calcula por su cuenta si el dato estaba publicado, alerta si no coincide, no muestra «vacío» un informe incompleto y dice qué alcance cubre.
- **Verificación:** lint, límites, trazabilidad y tipos de `plataforma/auditoria` en verde, con Node 24. Los tests no se corrieron: solo cambian documentos. Los tests y los tipos de todo el repo los corre el CI.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** alta
- **Qué cambió:** se propone, en el ADR 0025, qué guarda la auditoría cuando alguien consulta información no publicada, o cuando un operador vinculado recibe información que se cree publicada, y quién puede leer esas consultas. No cambia código.
- **Por qué es sensible:** con esos registros se prueba que ningún operador vinculado leyó algo antes de su publicación (contrato 7.2.10.2; anexo IV 5.2: 5.000 UP por infracción). Lo registrado no se puede corregir ni borrar, y dice qué leyó cada persona (Ley 25.326, arts. 4 y 9).
- **Qué mirar:** ¿se acepta que lo que leyó cada persona salga también en la exportación completa, aunque se pida sin datos reservados? ¿Está bien que, con la auditoría ocupada, un intento rechazado quede solo en el log? ¿Y que el límite de lectura lo ponga el código y no un permiso de la base?
- **Si está mal:** mientras nada se implemente, se cambia el ADR. Con consultas ya registradas, los campos nuevos valen solo de ahí en adelante.
