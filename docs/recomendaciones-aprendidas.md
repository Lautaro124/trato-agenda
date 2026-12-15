# Recomendaciones aprendidas de los chats

Las recomendaciones (LAU-105) se pueden configurar solas a medida que pasan los chats, con el mismo ciclo que los anuncios (LAU-103): el sistema propone y el dueño decide. Código: `api/src/comercio/aprendizaje-recomendaciones.*` y `web/src/components/recomendaciones/SugerenciasAprendidas.tsx`.

## Fase 1: necesidades de cada chat

- `AprendizajeRecomendacionesService` barre cada 10 minutos (réplica única, como `PreguntasPerformanceService`) los `EtapaChat` sin `necesidadAt`, con actividad en los últimos 30 días, que llegaron a `pedido`/`pagado` o que se estancaron 48 h después de ver productos.
- Reserva `necesidadAt` antes de llamar: un chat se lee una sola vez, y si el llamado falla no se reintenta.
- Un llamado al modelo de chat (sin razonamiento, `POLITICA_DE_PROVEEDOR`) con los últimos mensajes saneados (`mensajesParaClasificar`), los productos que pidió y las necesidades conocidas (las de las reglas y las de los grupos), con referencias cortas (`r1`, `g1`).
- El modelo devuelve la necesidad en una frase general, un ejemplo reescrito y si coincide con una conocida. Todo se sanea y una referencia que no se le dio se descarta. Si no hay necesidad, no se guarda nada.
- Se guarda un `NecesidadChat` por chat: `cubierta` si coincide con una regla, o colgado de un `GrupoNecesidad`.

## Fase 2: grupos y sugerencias

- Un grupo suma chats, compras, ejemplos (hasta 8) y cuántos chats pidieron cada producto.
- Pasa a `sugerida` con 5 chats, 3 compras y al menos un producto activo pedido en 2 chats, con un máximo de 10 sugerencias pendientes por cuenta.
- La regla propuesta (`reglaPropuesta`) es determinística: se dispara con la necesidad y los ejemplos, alcance global, y recomienda hasta 5 productos que esos clientes pidieron. Los productos salen de `InteresProducto`, nunca del modelo.
- Al aceptar, se agrega al final de la lista (pausada o activa) pasando por `RecomendacionesService.guardar`, con las mismas validaciones que el panel. Su id es `ap<grupoId>`.
- Una sugerencia descartada sigue juntando chats para no volver a proponerse.

## Fase 3: las reglas aceptadas siguen aprendiendo

- Si el modelo dice que un chat coincide con una regla que nació de un grupo `aceptada`, el chat suma al grupo y `actualizarReglaAprendida` le agrega a la regla los ejemplos nuevos (hasta 8) y los productos que pasan el umbral (hasta 5 en total). Nunca quita nada.
- `GrupoNecesidad.huellas` guarda las huellas (`huellaDeRegla`, sin `activa`) de las últimas 5 versiones que escribió el sistema. Si la regla tiene otra huella, la editó el dueño. Si no está, la borró. En los dos casos el grupo pasa a `editada` y la regla no se vuelve a tocar.
- Pausar o activar no cuenta como editar. Guardar desde el panel una versión apenas anterior (la pantalla estaba abierta mientras el sistema la actualizaba) tampoco: esa huella sigue en la lista.

## Fase 4: autopiloto

- Es de la cuenta (`ConfiguracionRecomendaciones.autopiloto`), está apagado por defecto y se cambia con `PUT /recomendaciones/aprendizaje/autopiloto`.
- Prendido, una sugerencia con 10 chats, 6 compras y algún producto activo se acepta activa sola, con un máximo de 2 por cuenta cada 24 h, y el dueño recibe el aviso `recomendacion_activada` (campanita y WhatsApp propio).
- Al prenderlo, se revisan las sugerencias pendientes, empezando por las de más compras.
- En el panel no se prende con cambios sin guardar.
- Límite conocido: si el dueño tiene la pantalla abierta y guarda después de que el autopiloto agregó una regla, el guardado completo la quita. El grupo queda `editada` y no se vuelve a proponer.

## Privacidad y Meta

- Todo queda dentro de la cuenta: lo aprendido de los chats sólo configura su propio asistente. No sugerir reglas a una cuenta con datos de otra, no usarlo para cambiar las plantillas globales y no entrenar ni ajustar modelos con esto (términos de la WhatsApp Business Solution; ver también `docs/modelo-y-zdr.md`).
- Los logs llevan ids y números, nunca textos.
- Retención (`RetentionService.purgarNecesidades`, descrita en `/privacidad`):
  - El texto y el ejemplo de cada chat se borran a los 90 días, o antes si el chat se desliga.
  - Los grupos sin responder que no sumaron chats en 90 días se borran.
  - Los aceptados, editados o descartados pierden los ejemplos y conservan la frase general.

## Pendiente

- Los umbrales son un punto de partida: revisarlos con datos reales.
- Un chat que se estancó y compró después se cuenta sin compra.
