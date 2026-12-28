# Varios asistentes en un mismo número y tickets de soporte

## Asistentes

- `Agent.tipoAsistente` es el principal: se elige en el onboarding y no cambia. `Agent.asistentes` son los prendidos (`ventas`, `soporte`, `agenda`); vacío, sólo el principal. Reglas en `api/src/agents/asistentes.rules.ts`.
- «Vender servicios» del onboarding no es otro asistente: es el de ventas con `Agent.rubro = 'servicios'` (por defecto `'productos'`). Usa el mismo catálogo, pedidos, cobro y suscripciones; cambia el prompt, los textos del panel y el menú (grupo «Servicios»: Servicios, Preguntas y Recomendaciones), y no tiene stock, envíos, descuentos ni cuotas. Las reglas que agrega el código también se separan por rubro (`reglasDeVentaServicios`, el alcance, el bloque del local sin retiro y un solo pago en `reglas-ventas.ts`; sin envío ni retiro en `leerConfigDatosCliente`), y `herramientaDelRubro` saca y rechaza `ver_descuentos`, `ver_formas_de_pago`, `consultar_envio` y `consultar_stock`. Las suscripciones son sólo de servicios (`permiteSuscripciones`): una tienda de productos no las crea (400, también por MCP), el asistente no las ofrece y el panel no muestra la opción; las que ya tenía se dieron de baja en la migración `suscripciones_solo_servicios`, y las que sus clientes ya contrataron se siguen cobrando y se pueden cancelar. Se elige en el onboarding y no cambia (409). Reglas en `api/src/agents/rubro.rules.ts`, copiadas en `web/src/lib/rubro.ts`.
- El que no es el principal no se guarda: su system prompt y sus acciones salen de la plantilla al atender (`agente-para.ts`).
- Uno prendido sin lo que necesita (Ventas sin productos, Calendario sin reuniones, Soporte sin tipos de ticket) no atiende: `asistentes-listos.ts`.

## Cuál atiende cada mensaje

`api/src/conversation/derivacion.rules.ts` (puro) y `derivador.service.ts`, antes de invocar el grafo y sólo con más de un asistente listo:

1. El cliente contestó tal cual una opción de la pregunta filtro que se le acababa de hacer.
2. Si no, Jev elige entre las opciones enlazadas. Hace falta 0,6 para asignar y 0,75 para sacarle el chat al que ya lo sigue.
3. Si no queda claro o Jev falla, sigue el que venía o el de por defecto (`Agent.asistentePorDefecto`).

Una pregunta filtro es una de Preguntas, para todos los productos, con una respuesta cuya acción es `asistente`. Al prender un asistente que ninguna respuesta elige, «Tus asistentes» abre `CuandoAtiendeDialog`: propone una pregunta o cambia una que ya está (si una ya reparte, esa) y guarda con la misma API que Preguntas. La asignación (`Conversation.asistente`) dura 24 horas sin actividad; con Soporte, mientras haya un ticket abierto, y se suelta al resolverlo. Se guarda después de la vuelta: una descartada no cuenta.

Las preguntas de «Al empezar» las hace el que atienda, aunque sea el único listo (`conversation/graph/preguntas-inicio.ts`): el código pide rehacer la respuesta una vez si falta. Soporte y Calendario sólo preguntan: las imágenes de la pregunta y las acciones que no son pasar a otro asistente (etiqueta, productos, derivar) las resuelve Ventas. En Preguntas se avisa si una respuesta lleva a uno que no puede atender.

Los tres grafos comparten el hilo de LangGraph. Lo que el dueño definió para esa respuesta (texto fijo, intención, imagen) viaja en el estado como `equipo`; el texto fijo lo antepone el código.

## Tickets

- No hay tipos de fábrica: los carga el dueño y sin al menos uno Soporte no atiende.
- Los tipos son `ConfiguracionSoporte.tipos` (`api/src/soporte/soporte.rules.ts`, copia en `web/src/lib/soporte.ts`): casos comunes, datos que se piden (de la lista o propios) y qué pasa al completarse. No se puede pedir un documento de identidad.
- `abrir_ticket` exige en código el tipo, todos los datos y, si pide foto, que haya llegado una imagen después del último ticket. De la foto se guarda la descripción.
- Uno por mensaje, hasta cinco abiertos por chat. En la prueba del dueño no se guarda.
- Se guarda el producto del problema si se reconoce entre lo que compró en el chat o en el catálogo; las métricas están en [performance](performance.md).
- Por MCP (`api/src/mcp/herramientas-soporte.ts`) se prende Soporte y se administran los tipos; los tickets no se exponen.
- Se borran a los 12 meses (`retention.service.ts`).
