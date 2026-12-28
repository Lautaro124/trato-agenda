# Retención de suscripciones

Cuando un cliente de una cuenta de servicios pide la baja de una suscripción, el asistente (Ventas o Soporte, el que esté atendiendo) pregunta el motivo y ofrece rebajas de a una antes de cancelarla. Se configura en **Servicios › Retención** (`/retencion`) y los resultados se ven al pie de **Rendimiento**.

## Cómo funciona

- **Configuración** (`RetencionConfig`): prendida o apagada, límites de la cuenta (descuento máximo, cobros máximos, plazo entre rebajas de un mismo cliente, cobros mínimos ya pagados) y hasta tres ofertas por motivo. El catálogo de motivos, sus preguntas y sus reglas salen del código (`api/src/comercio/retencion.rules.ts`). Cada oferta tiene que dar al menos lo mismo que la anterior.
- **Negociación** (`IntentoRetencion`): `ofrecer_retencion` devuelve el siguiente escalón y lo deja guardado; `aplicar_retencion` sólo puede aplicar ese escalón, una vez. Los topes se vuelven a aplicar al ofrecer aunque lo guardado diga otra cosa. El modelo no calcula ni redondea precios.
- **Mercado Pago**: aceptar cambia `auto_recurring.transaction_amount` del preapproval. Sólo con la suscripción activa: pausada, Mercado Pago no lo acepta. Cuando se registraron todos los cobros con rebaja, la conciliación vuelve al precio de lista (`precioCentavos` de la suscripción, que no cambia) y le avisa al cliente por WhatsApp. Si Mercado Pago lo rechaza, se reintenta en la próxima revisión.
- **Sin ofertas**: con la retención apagada, una rebaja vigente o reciente, o pocos cobros, el asistente sigue con la baja como antes. El cliente que pide claramente la baja sin ofertas la obtiene: la retención no puede trabar una baja.
- **Rendimiento**: cada baja desde el chat queda registrada, con o sin negociación. Un pedido sin respuesta por más de 7 días cuenta como «se quedó sin rebaja». Las suscripciones del banco de pruebas no cuentan.

## Pendientes

- Ofertas que no son un descuento (pausar uno o dos meses, pasar a un plan más barato). Mercado Pago no cobra $0, así que un «mes gratis» necesita pausar y reactivar la suscripción en una fecha.
- Si Mercado Pago ya generó el próximo cobro al aceptar, ése sale a precio de lista y la rebaja cubre un cobro menos.
