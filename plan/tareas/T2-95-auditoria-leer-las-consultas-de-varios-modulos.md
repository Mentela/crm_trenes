---
id: T2-95
titulo: Auditoría: leer las consultas de información no publicada de todos los módulos
etapa: 2
modulo: plataforma/auditoria
estado: lista
depende: [T2-94]
requisitos: [REQ-ACC-019]
requiere_humano: true
---

## Objetivo

Implementar el [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md) ([T2-94](T2-94-auditoria-adr-de-la-lectura-de-consultas-de-varios-modulos.md)): registrar cada consulta de información no publicada con los mismos campos en todos los módulos, y leer, por usuario y período, quién consultó qué información no publicada.

## Criterio de aceptación

**Registrar**

- `auditarConsultaNoPublicada` recibe el `Usuario` y una conexión sin transacción abierta, arma el actor (`cnrt:<id>` o `usuario:<id>`) y guarda los campos del ADR 0025. `resultado` es `permitida` o `rechazada`, escrito tal cual; `version` es obligatoria; `ramales` es `null` o una lista no vacía. `auditar()` rechaza la acción `consulta-no-publicada` (tests).
- Toma un lugar, con dos cuentas separadas (entregas: 3 por proceso y 1 por usuario; rechazos: 2 y 1), y tiene un plazo total de 2 s, medido desde la aplicación, para el lugar, la conexión y la cabeza, con `statement_timeout` sobre `tomar_cabeza()`. Le dice al módulo si quedó registrado y, si no, por qué; el módulo contesta según la tabla del ADR (tests con la cabeza tomada, con los lugares ocupados, con el pool lleno y con otras rutas que siguen respondiendo).
- Con un rechazo del mismo usuario en curso, su lectura publicada contesta igual que si el id rechazado no existiera, también con la cabeza tomada. Un vinculado recibe 503 y nunca 429 (tests).
- El plazo se cumple con dos transacciones encadenadas sobre la cabeza: la primera confirma antes del plazo, la segunda la retiene, y la función contesta sin pasarse (test). Un registro que se confirma al vencer cuenta como no registrado; una conexión que llega tarde se devuelve sin registrar, y el lugar se libera recién entonces (tests).
- Si no se pudo registrar un rechazo o el programa en curso, el log lleva `consulta-no-publicada-sin-registro`, el resultado, el recurso, el `traceId`, el id interno y la empresa, sin nombre ni correo (test).
- Este plazo es solo de estas consultas. El tope de espera de las demás escrituras auditadas es de [T1-640](T1-640-auditoria-prioridad-alta-tope-general-de-espera-de-la-cabeza.md).

**Leer**

- El puerto cubre las consultas de todos los módulos con los campos que fija el ADR, sin huellas ni parámetros libres (tests con dos módulos). Recibe período, usuarios o empresas, y alcance. Con alcance de algunos ramales sale el dato que comparte al menos uno, con los propios y una marca de que hay otros. Un registro mal formado, con un esquema desconocido o con un actor de otro formato deja el resultado incompleto, con su secuencia y su hora (tests).
- Solo acceso importa el puerto (test).
- El índice parcial se crea en la tabla madre antes de producción. Si ya hay datos cargados, va partición por partición, fuera del migrador.
- Una consulta que no es de información no publicada no sale por acá (test). `historialDelModulo` no cambia.
- Los permisos de base son los del ADR, con tests atendidos con `crm_app`. `SPEC.md` y `docs/arquitectura.md` al día, solo con líneas nuevas en el segundo. `pnpm verificar` en verde.

## Fuentes

- ADR 0025; contrato 7.2.10.2; Ley 25.326, arts. 4 y 9

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Pedida por la sesión de revisión, 2026-12-30, por delegación, al partir [T2-07](T2-07-acceso-criterios-y-publicacion.md).
- Ajustada el 2026-12-30 por [T2-99](T2-99-plan-ajustar-las-tareas-por-el-adr-0025.md), por el [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md), ya aceptado: fija cómo se registra, los topes y qué devuelve la lectura. La lista completa está en T2-94.
