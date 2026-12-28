---
id: T1-549
titulo: Eventos: el filtro de las fallas se puede usar desde el worker
etapa: 1
modulo: plataforma/eventos
estado: lista
depende: [T1-541]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: false
---

## Objetivo

[T1-541](T1-541-eventos-la-cola-de-los-suscriptores-no-guarda-el-mensaje-del-error.md) separa lo que va a la cola de trabajos de lo que va al log cuando falla la entrega de un evento, y saca del log los bytes de la red. [T1-540](T1-540-worker-la-cola-de-las-tareas-programadas-no-guarda-el-mensaje-del-error.md) necesita lo mismo para las tareas programadas del worker, y `@crm/eventos` no lo exporta. Copiarlo duplicaría un control de datos personales. **Tiene que estar antes de cargar datos reales, igual que T1-540.**

## Criterio de aceptación

- `@crm/eventos` suma la entrada `./fallas`, como `@crm/nucleo/errores-en-registros`, con `codigoSeguro`, `sinBytes`, `FallaDeTrabajo` y `registrarFalla`. El índice del paquete no cambia, y no se exporta nada que T1-540 no use.
- `registrarFalla` recibe el texto con que escribe en la consola cuando falla el log. Es un texto fijo de quien llama y nunca lleva un dato. Si no se le pasa, es el de hoy.
- El despachador usa esas mismas funciones: no quedan dos versiones. Sus dos colas se comportan igual que antes: los tests de T1-541 pasan sin tocarlos.
- Test que importa la entrada por su nombre público y comprueba las cuatro, con Node 24: los bytes de una respuesta (`rawPacket`, y `data` en el error de `fetch`) no salen. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 4; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- No es sensible: no cambia qué se guarda ni dónde.
- Moverlo a `@crm/nucleo` tocaría dos módulos.
- Salió al empezar T1-540; la decidió la sesión de revisión el 2026-12-28.
