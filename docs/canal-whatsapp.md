# Canal de WhatsApp por comercio (LAU-110)

WhatsApp está separado en dos capas:

- **Proveedor** (`api/src/whatsapp/proveedor/proveedor.ts`): transporte. Hoy el único es la API
  oficial de Meta (Cloud API), en `api/src/whatsapp/cloud/` (ver abajo): credenciales cifradas,
  vinculación por Embedded Signup, webhooks y descarga de medios con validación de host. Traduce lo que
  llega a `EntranteCanal` y expone una `SesionCanal` por número conectado.
- **Atención** (`WhatsappService`, que implementa `ReceptorCanal`): atención humana, pausa,
  suscripción, horario (LAU-29/37), audios, imágenes, ráfagas por chat y el ritmo de las respuestas.

**Baileys se quitó** (diciembre de 2026). Era el primer proveedor: vinculaba un WhatsApp común por QR o
código. La migración `20261211120000_quitar_baileys` borró sus sesiones y claves cifradas
(`WhatsappSession`, `WhatsappClave`) y `User.vinculaConBaileys`, y les dejó `volver_a_vincular` a los
comercios que tenían un número vinculado por Baileys y no lo habían conectado por la API oficial. Su
historial sigue: los chats viejos tienen `remoteJid` con formato de JID (algunos `…@lid`, con el número
aparte en `telefono`) y `resolverChat` los asocia a los clientes que escriben por la API oficial.

## Estado del canal (`CanalWhatsapp`)

Una fila por comercio con `proveedor`, `automatizacionPausada`, `generacion` y `ultimoFallo`.
**Si la cuenta no tiene fila, usa la API oficial y no está en pausa.** `CanalesWhatsapp` lo cachea en memoria y la caché manda mientras dura el proceso, porque
todo cambio pasa por ese servicio y la API corre con una sola réplica.

- **Un único emisor**: cada mensaje en espera lleva la generación con la que llegó. Pausar, reanudar o
  cambiar de proveedor sube la generación. Antes de cada envío automático se compara con la vigente;
  si cambió, no sale. Lo que llega por un proveedor que no es el del comercio se ignora entero.
- **Pendientes en el corte**: lo que esperaba su ráfaga, o se estaba armando y se canceló, se guarda en
  el historial como en atención humana (sólo si el chat ya existe) y no sale por ningún proveedor.
  Una respuesta ya comprometida deja de salir en el envío siguiente: lo que mandó queda en el
  historial.
- **Pausa** (`POST /whatsapp/automatizacion { pausada }`): es la contingencia de atención manual. No
  contesta el asistente, ni sale el aviso de pago, ni se contestan pendientes al devolver un chat.
  La vinculación, Chats y los mensajes desde el panel siguen andando. Lo que llega se guarda para el
  dueño, igual que en atención humana: un chat que todavía no existía lo ve sólo en el teléfono.
- **Cambio de proveedor**: por ahora sólo interno (`WhatsappService.cambiarProveedor`). No vincula ni
  desvincula nada. El historial, el usuario y la configuración viven en `Conversation`, `User` y `Agent`,
  así que no se tocan.
- **Fallos visibles**: `volver_a_vincular` cuando WhatsApp deja de aceptar la sesión, `sin_conexion`
  tras una caída larga, y nada cuando se recupera. `/whatsapp/status` los devuelve junto con
  `proveedor` y `automatizacionPausada`. Se guarda un código, nunca el mensaje del proveedor.
- **Duplicados**: `MensajeRecibido` sigue con `(userId, waId)`. Los ids van con el nombre del proveedor
  adelante (`claveDeMensaje`); los de Baileys iban tal cual.

## Identificadores (`proveedor/contacto.ts`)

Un proveedor oficial identifica al cliente por su número (`wa_id`). `resolverChat` lo asocia a la
conversación que ya existe en ese comercio, y sólo por equivalencias de WhatsApp: el 9 de Argentina y el
1 de los móviles viejos de México. Compara contra el JID o contra el `telefono` que WhatsApp dio aparte
en un chat LID. No saca el 0 ni el 15, y si hay más de una coincidencia devuelve `ambiguo` en vez
de elegir una.

## Sumar un proveedor

1. Agregar su id a `PROVEEDORES_WHATSAPP`.
2. Implementar `ProveedorWhatsapp` y `SesionCanal`. `MediaEntrante.descargar` tiene que validar el
   host y aplicar los topes.
3. Registrarlo en `WhatsappService` (mapa `proveedores`) y en `WhatsappModule`.
4. Resolver el chat con `resolverChat`, y no crear conversaciones por su cuenta.

## API oficial (Cloud API con Embedded Signup)

Se activa con las variables `META_*` (ver README). Sin ellas `/whatsapp/cloud/config` devuelve
`disponible: false` y `/vincular/oficial` avisa que todavía no está disponible.

Todas las cuentas conectan por acá: `/vincular` redirige a `/vincular/oficial`. Las cuentas nuevas se
crean con Google: `POST /auth/whatsapp/alta` (crear la cuenta escaneando el QR) devuelve 410 y
`/entrar/whatsapp` redirige a `/entrar`. Las cuentas que se crearon con WhatsApp siguen entrando con
número y contraseña, y recuperan el acceso por email: la API oficial no puede escribirle al propio número.

- **Alta** (`/vincular/oficial`): la web carga el SDK de Meta y abre Embedded Signup con el `config_id`.
  Usa la [v5](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/version-5)
  (`extras: { version: 'v5' }`), que trae Coexistence activado: el dueño no elige nada antes y Meta
  detecta si el número usa la app. Junta el código del callback de `FB.login` y los datos del evento
  `WA_EMBEDDED_SIGNUP` (sólo de orígenes de Facebook): el número, la WABA (`messaging_account_ids`, los
  mismos ids que antes venían en `waba_id`) e `is_on_biz_app`, que es `coexistencia` en
  `POST /whatsapp/cloud/alta`. Si es `false`, pide el PIN antes de mandarlo (el código vence a los 5
  minutos). Si Meta devuelve más de una WABA se usa la primera; si el número no está ahí, la API lo rechaza.
- **En la API** (`CloudProveedor.conectar`): se canjea el código (por POST, con el secreto de la app)
  por el token de negocio y se comprueba que el número esté en la WABA que ve ese token: nada de lo
  que manda el navegador se cree. El número no puede ser de otra cuenta de Trato. Sin Coexistence se
  registra con el PIN de la verificación en dos pasos, que no se guarda. Después se suscribe la app a la
  WABA y se guarda `CuentaWhatsappCloud` con el token cifrado. `WhatsappService.conectarCloud` pasa el
  canal a `cloud` y sube la generación.
- **Webhook** (`/whatsapp/cloud/webhook`, sin sesión): el GET contesta el challenge si el token de
  verificación coincide; el POST llega crudo (`main.ts`) y se verifica `X-Hub-Signature-256` con el
  secreto de la app antes de parsear. Responde enseguida y atiende después; los duplicados los frena
  `MensajeRecibido` (`cloud:<id>`). Cada cliente se asocia al chat existente con `resolverChat`.
  - `messages`: texto, botones, audios e imágenes (se bajan de los hosts de Meta con el token y con
    los mismos topes) y el anuncio de clic a WhatsApp.
  - `smb_message_echoes`: lo que el dueño escribe desde la app con Coexistence; pasa el chat a
    atención humana.
  - `account_update` con `PARTNER_REMOVED`: se borra la cuenta y queda `volver_a_vincular`.
- **Envío**: texto y fotos (se suben como media) al `wa_id` del chat; un chat LID de cuando se usaba
  Baileys usa el `telefono` guardado. "Escribiendo…" y leído van con `status: read` sobre el último mensaje del
  cliente. Un token rechazado (código 190) deja `volver_a_vincular`.
- **Desconectar** (`/whatsapp/unlink`): da de baja el webhook de la WABA y borra el token. El número
  sigue en Meta.

### Pruebas desde un celular en Railway develop

Usá una app y una cuenta de WhatsApp Business (WABA) exclusivas de pruebas.
En Meta, elegí como emisor el número de prueba y verificá el celular personal
como destinatario. Confirmá que la WABA de pruebas esté suscrita a esa app
y activá `messages` en el webhook de la app de desarrollo
(`https://api.develop.tratoagenda.com/whatsapp/cloud/webhook`).

En Railway, servicio `api` de `develop`, cargá juntas estas variables privadas:

- `WHATSAPP_TEST_MODE=true` y `WHATSAPP_TEST_EMAIL` con el email de un comercio
  de prueba ya creado, con asistente activo. Usá agenda local y cobro manual.
- `WHATSAPP_TEST_ALLOWED_NUMBER` con el celular verificado en formato internacional.
- `WHATSAPP_TEST_WABA_ID` y `WHATSAPP_TEST_PHONE_NUMBER_ID` con los IDs de prueba.
- `WHATSAPP_TEST_APP_SECRET`, `WHATSAPP_TEST_VERIFY_TOKEN` (aleatorio, al menos
  16 caracteres) y `WHATSAPP_TEST_ACCESS_TOKEN` de esa app. Si el token vence,
  renovalo en Meta y actualizalo en Railway. Nunca lo guardes en el repo.

Al arrancar se valida el dominio de desarrollo, el host interno de Postgres
y la pertenencia del número a la WABA. La API usa solo la sesión en memoria,
sin registrar números ni editar suscripciones en Meta. Si no puede cargarla,
WhatsApp queda inactivo. Los mensajes de otros celulares se ignoran y los
envíos a otros destinos fallan antes de subir medios. El resto de la lógica
del comercio sigue activa y puede crear pedidos y turnos en desarrollo.

Para comprobarlo, escribí al emisor de prueba y revisá el chat en el panel
de develop. Desvincular desde el panel corta la sesión hasta el próximo
reinicio. Para volver al flujo normal quitá todas las variables
`WHATSAPP_TEST_*` juntas y redesplegá solo la API de develop. Se vuelven a
usar las credenciales `META_*` y las vinculaciones previas de esa base.

### Aviso de pago aprobado

`AvisosDePago` (`cloud/avisos-de-pago.service.ts`) decide cómo sale:

1. **Con la ventana abierta** va el texto de siempre, o el propio del dueño.
2. **Con la ventana cerrada** va la plantilla que activó el dueño en `/plantillas`, si Meta la tiene
   lista: la de Trato o una propia (`CuentaWhatsappCloud.plantillaPago`, null por defecto).
3. **Si no se puede mandar**, no sale nada y el dueño recibe el aviso `aviso_pago_no_enviado`, sin datos
   del cliente.

**La plantilla de Trato** está en `cloud/plantilla-pago.ts` y tiene que coincidir con la de cada WABA:

| Campo | Valor |
| --- | --- |
| Nombre | `payment_received` |
| Idioma | `es_AR` (para Meta, `es` es otro) |
| Categoría | `UTILITY` |
| Variables | Posicionales: `{{1}}` nombre, `{{2}}` importe |
| Cuerpo | `Hola, {{1}}. Tu pago de {{2}} fue aprobado.` + salto de línea + `Gracias por tu compra.` |

Sin encabezado, pie ni botones. El cuerpo se compara ignorando sólo las diferencias de espacios y saltos
de línea. Con otro texto queda `incompatible` y no se usa, porque las variables podrían significar otra
cosa. Para cambiar el texto hay que usar otro nombre. El nombre del cliente es su primer nombre sólo si
tiene letras, apóstrofos o guiones; si no, va "cliente". El importe sale de la venta; sin un importe
válido no se manda.

Antes de cada envío se consulta la plantilla en la WABA de esa cuenta: tiene que estar `APPROVED` y en
`UTILITY`. No se guarda su estado, porque Meta puede pausarla o pasarla a `MARKETING` (que cambia el
costo) sin que Trato haga nada. Si la consulta falla, no se manda. No hace falta suscribir otros campos
del webhook.

**Crearla.** Cada WABA tiene la suya. Preparar y activar son pasos aparte, y siempre se busca antes de
crear; la que ya existe nunca se edita ni se reemplaza.

- Cuentas que se conectan por primera vez: se crea sola con `META_PLANTILLA_PAGO_AUTOMATICA=true`
  (apagada por defecto). Si falla, la conexión sigue igual. Una cuenta que desconectó su número y lo
  vuelve a conectar cuenta como nueva.
- Cuentas ya conectadas: "Preparar plantilla" en `/plantillas`. También se puede crear a mano en el
  Administrador de WhatsApp. Arrancar la API nunca crea plantillas.

**Ventana.** Sale de `Conversation.ultimoEntranteCloudAt`, la hora de Meta del último mensaje del
cliente. Sólo avanza y nunca es futura. No cuentan los ecos del dueño, los mensajes de sistema, los de
Baileys ni los de antes de `numeroDesde` (cuando se conectó ese número). Para un cliente nuevo, que
todavía no tiene conversación, se usa la memoria. Sin ninguna de las dos, se usa el último mensaje suyo
guardado desde `numeroDesde`. Si se desconecta y se vuelve a conectar el número, las ventanas
anteriores se dan por cerradas. La documentación no dice si una reacción abre la ventana: Trato la
cuenta, y si Meta rechaza el texto con el código 131047 en la respuesta, sigue con la plantilla.

**Sin duplicados.** La fila de `AvisoPago` (una por venta) se crea antes de llamar a Meta, que no
documenta una clave de idempotencia. Nunca se reintenta. Sólo un 4xx se toma como rechazo. Un 5xx, un
corte, un plazo vencido o un 200 sin id quedan `incierto`, y no se prueba con la plantilla porque el
texto pudo haber salido.

| `AvisoPago.estado` | Qué significa |
| --- | --- |
| `enviando` | Reservado. Si la API se apagó en el medio, pasa a `incierto` en un arranque posterior (si tiene más de un minuto) |
| `aceptado` | Meta lo tomó. **No** quiere decir que haya llegado |
| `entregado` / `fallido` | Lo dijo después el webhook (`statuses` del campo `messages`) |
| `no_enviado` | Seguro que no salió; `motivo` dice por qué |
| `incierto` | No se sabe si salió |

`motivo` es un código propio (`MotivoAviso`). Del id del mensaje se guarda sólo un SHA-256, porque el
original puede llevar el número del cliente. Con `fallido`, el mensaje se saca del historial para que no
figure como dicho. Si el fallo es 131047 y llega por webhook, no se manda la plantilla: queda `fallido`
y el dueño recibe el aviso.

**Costo** (documentación de Meta consultada el 30/11/2026). Las plantillas de utilidad se cobran por
mensaje entregado, y desde el 1/10/2026 también dentro de la ventana. Los textos libres se cobran desde
el mensaje 1.001 del mes por número. Cada cuenta de Meta tiene su facturación, así que se asume que paga
la WABA del comercio; la documentación no lo aclara para Tech Providers. **Hay que confirmarlo, junto
con las tarifas para Argentina, antes de ofrecerlo a comercios reales.** El código 131042 queda como
`pago_en_meta`.

Fuentes: [plantillas](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview),
[API de plantillas](https://developers.facebook.com/documentation/business-messaging/whatsapp/reference/whatsapp-business-account/message-template-api),
[categorías](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-categorization),
[pausas](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-pausing),
[idiomas](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/supported-languages),
[precios](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing),
[errores](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes) y
[estados de envío](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/status).

### Seguimiento de compras postergadas

Cuando un cliente de una cuenta de ventas dice que no compra ahora, el asistente programa un mensaje para
retomar con la herramienta `programar_seguimiento` (y lo cancela con `cancelar_seguimiento`). Las dos se
ofrecen sólo si el dueño activó una plantilla de envío `seguimiento` en `/plantillas`
(`CuentaWhatsappCloud.plantillaSeguimiento`): la de Trato (`trato_seguimiento_compra_v1`) o una propia.

- **Cuándo sale** lo decide el código (`seguimientos/seguimiento.rules.ts`), no el modelo: si el cliente
  dijo un día, ese día a las 10:00 (Argentina); si dijo una hora, a esa hora; si no dijo nada, a los 2
  días, corrido a las 10:00 si cae de noche. Hasta 90 días.
- **Qué dice**: la plantilla con la variable `{seguimiento}`, una frase del asistente validada en código
  (sin precios, montos, links ni llaves). La frase se vacía de la fila al cerrarla; lo mandado queda en
  el historial (`Message` con clave `seguimiento:<id>`) y el asistente lo ve si el cliente contesta.
- **Uno por chat**: programar otro reemplaza al anterior.
- **No sale** si el cliente compró o volvió a escribir (pasada media hora de programarlo), si el chat lo
  atiende una persona o el trato se canceló (queda `cancelado`), ni con la cuenta pausada, vencida o sin
  plantilla aprobada (`no_enviado`).
- **Después de mandarlo no se hace nada más**: si el cliente no contesta, no se reintenta ni se programa
  otro. `EnvioSeguimientos` (`cloud/envio-seguimientos.service.ts`) barre cada minuto, marca la fila
  `enviando` antes de llamar a Meta y, ante la duda, la deja `incierto`, como el aviso de pago.
- **En Inicio** el dueño lo ve mientras espera: la lista marca "Retoma el …" y el chat muestra al final la
  burbuja punteada "En espera" con cuándo sale (la plantilla armada si se puede; si no, sólo la frase) y
  "Cancelar envío" (`DELETE /chats/:id/seguimiento`, motivo `cancelado_por_dueno`).

### Plantillas propias y envío desde un chat

`/plantillas` es para cuentas de ventas con la API oficial (`cloud/plantillas.service.ts`; las reglas,
en `plantillas.rules.ts`, con copia en `web/src/lib/plantillas.ts`). Las de Trato están en el código; las
del dueño, en `PlantillaWhatsapp`.

El texto de una de Trato no cambia (Meta aprueba ese texto con ese nombre), pero el dueño decide si la
usa. Puede descartarla (`PUT :id/descartada`), y así no aparece en los chats, no se activa ni se manda
a revisión, y se apaga el aviso de pago si la usaba. También puede personalizarla: si la edita y guarda
(`POST :id/personalizar`), su versión queda como una propia en borrador y la de Trato, descartada, en
una sola transacción. Las descartadas están en `User.plantillasTratoDescartadas`, y vuelve a usarlas
cuando quiera.

Al conectar el número por primera vez, o con otra WABA (las plantillas son de cada WABA), una cuenta de
ventas recibe el aviso `configurar_plantillas`, que lleva a `/plantillas`. Reconectar la misma WABA no
lo repite, y una falla del aviso no frena la conexión (`WhatsappService.conectarCloud`).

**Variables.** En Trato van por nombre (`{nombre}`) y a Meta, numeradas: cada aparición es un parámetro.

| Tipo | Con qué se completa |
| --- | --- |
| De Trato | Nombre del cliente y negocio; en el aviso de pago, también total y detalle del pedido |
| Propia, `fija` | El valor guardado. Cambiarlo no requiere otra revisión: va como parámetro |
| Propia, `enviar` | Lo que escribe el dueño en cada envío. Lo guardado es el ejemplo para Meta y nunca se manda; no se admite en las que salen solas |

Los valores son datos: van en una línea, con tope de largo, y nunca se vuelven a leer como texto con
variables. El texto no puede empezar ni terminar con una variable. Que no haya dos juntas es una regla de
Trato.

**Revisión.** Al mandarla se guardan el nombre en Meta (nuevo cada vez) y la WABA **antes** de llamarla, y
desde ahí el texto no cambia. Si Meta responde 4xx, vuelve a borrador; ante la duda queda con ese nombre y
se consulta. El estado se le pregunta a Meta cada vez. Sólo se puede cambiar lo que está en borrador, fue
rechazado, cambió de categoría o ya no está en la WABA; al guardarlo vuelve a borrador y se apaga su envío
automático. La versión anterior queda en Meta, igual que al eliminarla en Trato. Con otra WABA, las
propias vuelven a ser borradores.

**Aviso de pago.** Es el único envío automático con plantilla y hay una sola activa, que tiene que estar
aprobada. El recordatorio de pago no la necesita: la reserva del link dura 30 minutos, así que sale con la
ventana abierta.

**Desde un chat.** Con la ventana cerrada, el chat que atiende el dueño ofrece "Mandar plantilla" en lugar
del texto libre (`GET /chats/:id` devuelve `ventana`; si no se puede saber, no se frena). Se manda con
`POST /chats/:id/plantillas` (`EnviosPlantilla`), sólo si es manual y está aprobada. `EnvioPlantilla` se
crea antes de llamar a Meta y guarda la llave de la web: si seguro no salió, se borra y se puede reintentar;
ante la duda queda `incierto` y no se repite. No guarda teléfono, texto ni valores. Si el webhook avisa que
no llegó, el mensaje se saca del chat y el dueño recibe `plantilla_no_entregada`.

Fuentes (consultadas el 30/11/2026): las de arriba,
[administración](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-management),
[componentes](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/components) y
[revisión](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-review).
Meta también rechaza un texto con demasiadas variables, pero no publica la proporción: si pasa, el dueño ve
un aviso para agregar palabras.

### Límites

- La Cloud API no puede escribirle al propio número: el código de acceso por WhatsApp no sale para
  esas cuentas (la recuperación por email es LAU-109).
- Fuera de la ventana de 24 h desde el último mensaje del cliente, Meta rechaza los mensajes libres.
  Ahí sólo salen el aviso de pago y lo que el dueño mande desde un chat, con una plantilla aprobada.
- Las plantillas son sólo para ventas y de utilidad, sin encabezado, pie ni botones. No hay plantillas
  para turnos ni para promociones.
- No se importa el historial ni los contactos de Coexistence, y no se informa la duración de los
  audios (los topes los aplica la descarga).
- Antes de onboardear comercios reales hacen falta App Review (acceso avanzado a
  `whatsapp_business_management` y `whatsapp_business_messaging`) y la adecuación de textos de LAU-104.
