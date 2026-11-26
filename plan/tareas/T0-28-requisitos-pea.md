---
id: T0-28
titulo: Requisitos de Peaje y servicios (PEA)
etapa: 0
modulo: plan/requisitos/PEA.md
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Escribir `plan/requisitos/PEA.md` con cada obligación del pliego que corresponde a Peaje y servicios, en el formato de `plan/requisitos/README.md`, numeradas REQ-PEA-001 en adelante. Solo documentación: no se toca código.

## Criterio de aceptación

- Cada requisito cita su artículo exacto y trae plazo y multa cuando el pliego los da
- El criterio de aceptación de cada requisito es verificable por un test automático
- Cubre todas las filas de la matriz por artículo (docs/fuentes/cobertura_pliegos.txt, desde "Matriz por artículo") que caen en Peaje y servicios, y lo que agregan los hallazgos
- Las interpretaciones propias se marcan «Interpretación: validar con el asesor» (como las 5 de la demo)
- Etapa: 2 salvo que el pliego escalone la exigencia (transición, TdP, años 1, 2, 5, 15)

## Fuentes

- Contrato 13; técnico 6; PBCP anexo 10; circular 5 C99
- docs/fuentes/sintesis_de_trabajo.md
- docs/fuentes/cobertura_pliegos.txt
- docs/fuentes/hallazgos/ (buscar con Grep por artículo y por tema)

## Notas

- Plan (variante autónoma, solo documentación): 1) leer la matriz por artículo («Peaje y servicios» y la fila de servicios obligatorios de «Acceso abierto y operadores»), la síntesis y los hallazgos 01 a 05, 10, 12 a 14 y 17 a 19; 2) fijar la frontera con ACC, TRA, RED, OBR, FIN, REG, WEB y el ERP para no duplicar requisitos; 3) escribir `plan/requisitos/PEA.md` con el formato del README; 4) `pnpm verificar` (la trazabilidad parsea el archivo nuevo).
- Hecho: 21 requisitos REQ-PEA-001 a 021, todos en `pendiente` (ningún test los nombra todavía). Cubren las filas de la matriz: peaje en US$ por TKM con 5 decimales a partir de la solicitud y el plan de carga (001 a 003), cobrar a todo OF con convenio hasta el peaje máximo (002 y 004), peaje de pasajeros (006 y 007), actualización anual y suba del 15 % (008 y 009), ramal C-14 (010), informe mensual de peajes (011), peaje teórico y contabilidad separada (013), combustible hasta YPF + 10 % (015), TKU del RIGI (020) y reservas, descuentos y reparto a inversores (017 y 018). Los hallazgos agregan la trazabilidad de cada precio a sus criterios con acceso de la CNRT (005, contrato 4.1.1 inc. 23 y 13.4.2), el peaje del subcontratista de ramal (012), los servicios adicionales (014), los reembolsos de los convenios de pasajeros (016), el cargo por monitoreo de obra (019) y el paso de las liquidaciones al ERP (021).
- Frontera decidida: los servicios obligatorios incluidos en el peaje (técnico 6.1.3, 1.500 UP) ya están en REQ-ACC-024; acá solo se rechaza cobrarlos (014). La comparación del 10 % con los vinculados es REQ-ACC-014, que lee de PEA precio y criterios (005). Lo circulado sale de TRA (REQ-TRA-035); para las TKU del RIGI (020) TRA tiene que dar también las toneladas netas por tren, que REQ-TRA-035 no nombra: revisar al implementar.
- Puntos sin resolver en el pliego: si los vacíos pagan peaje (circular 5, consulta 99, sin respuesta); la estructura de la fórmula del anexo III del contrato (término del tipo de cambio, rota por la extracción de texto); la fórmula del porcentaje de apropiación del RIGI (imagen en el anexo 10). El convenio Garupá–Encarnación cobra un peaje de USD 2 por tren-km, pero lo paga SOFSE a FEPASA y caduca con el traspaso a ADIF: no genera requisito.
- Interpretaciones marcadas para el asesor: tramos sin tarifa regulada fuera del tope (002), vacíos con la tara (003), lo circulado de más se liquida y lo de menos no descuenta (004), convenio heredado sin peaje frente a la cl. 13.1.1 (007), vigencia de la actualización desde la aprobación (008), habilitación de la última OO como disparador del 15 % (009), anticipación de 6 meses para renovar el C-14 (010), «percibido» como lo cobrado en el mes (011), precio de surtidor de la localidad de la carga (015), TKU como toneladas netas (020) y factura del peaje en dólares ante ARCA (021).
- Etapas: 1 para el peaje máximo y el tope de los convenios (001 y 002), porque los convenios se firman en la transición (REQ-ACC-005); 3 para la actualización anual (008, al mes 12); 4 para lo que depende de habilitaciones de obra (009, 017 a 019); 2 para el resto.
- Verificación: `pnpm verificar` en verde con `DATABASE_URL` de la base propia `crm_t0_28` (trazabilidad: 277 requisitos, 7 hechos; 45 archivos y 489 tests). Revisión propia contra esta spec (la sesión no tenía subagentes para revisores independientes): se sacó de 009 una referencia a precios fijados como porcentaje del peaje máximo que 002 no define.
- En las fuentes leídas no apareció texto dirigido al agente.
