# Canal de WhatsApp por comercio (LAU-110)

WhatsApp quedó separado en dos capas:

- **Proveedor** (`api/src/whatsapp/proveedor/proveedor.ts`): transporte. Baileys, en
  `api/src/whatsapp/baileys/baileys.proveedor.ts`, y la API oficial (Cloud API), en
  `api/src/whatsapp/cloud/` (ver abajo). Se encarga de los sockets, las credenciales
  cifradas, la vinculación por QR o código con SSE, la reconexión y la descarga de medios con
  validación de host. También traduce lo que llega a `EntranteCanal` y expone una `SesionCanal` por conexión.
- **Atención** (`WhatsappService`, que implementa `ReceptorCanal`): atención humana, pausa,
  suscripción, horario (LAU-29/37), audios, imágenes, ráfagas por chat y el ritmo de las respuestas.
  No importa Baileys.

Su API pública no cambió, así que los consumidores (`chats`, `notificaciones`, `auth`, `retention`) no
se tocaron.

## Estado del canal (`CanalWhatsapp`)

Una fila por comercio con `proveedor`, `automatizacionPausada`, `generacion` y `ultimoFallo`.
**Si la cuenta no tiene fila, usa Baileys y no está en pausa**: las cuentas de antes no migran datos ni
hacen nada. `CanalesWhatsapp` lo cachea en memoria y la caché manda mientras dura el proceso, porque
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
- **Duplicados**: `MensajeRecibido` sigue con `(userId, waId)`. Los ids de Baileys van tal cual y los
  de otro proveedor con su nombre adelante (`claveDeMensaje`).

## Identificadores (`proveedor/contacto.ts`)

Un proveedor oficial identifica al cliente por su número (`wa_id`). `resolverChat` lo asocia a la
conversación que ya existe en ese comercio, y sólo por equivalencias de WhatsApp: el 9 de Argentina y el
1 de los móviles viejos de México. Compara contra el JID o contra el `telefono` que WhatsApp dio aparte
en un chat LID. No saca el 0 ni el 15, y si hay más de una coincidencia devuelve `ambiguo` en vez
de elegir una. Hoy no lo usa nadie: queda listo para el proveedor oficial.

## Sumar un proveedor

1. Agregar su id a `PROVEEDORES_WHATSAPP`.
2. Implementar `ProveedorWhatsapp` y `SesionCanal`. `MediaEntrante.descargar` tiene que validar el
   host y aplicar los topes.
3. Registrarlo en `WhatsappService` (mapa `proveedores`) y en `WhatsappModule`.
4. Resolver el chat con `resolverChat`, y no crear conversaciones por su cuenta.

Las reglas de Baileys de `CLAUDE.md` (navegador, `markOnlineOnConnect`, historial, claves cifradas,
códigos pendientes, `creds.me`) siguen dentro de `BaileysProveedor`.

## API oficial (Cloud API con Embedded Signup)

Se activa con las variables `META_*` (ver README). Sin ellas `/whatsapp/cloud/config` devuelve
`disponible: false` y `/vincular/oficial` avisa que todavía no está disponible.

**Quién usa cada proveedor.** `User.vinculaConBaileys` marca las cuentas de antes de la API oficial
que ya usaban WhatsApp (tenían número o sesión de Baileys al migrar): sólo esas vinculan por QR o
código, y `/vincular` es eso. Las demás van a `/vincular/oficial`, y `WhatsappService` les rechaza
`link/start` y `link/codigo` con 403 (`motivo: 'solo_api_oficial'`). Las cuentas nuevas se crean con
Google: `POST /auth/whatsapp/alta` (crear la cuenta escaneando el QR) devuelve 410 y
`/entrar/whatsapp` redirige a `/entrar`. El resto de `alta/*` y `AltaWhatsappService` quedan sin
uso, para borrar.

- **Alta** (`/vincular/oficial`): la web carga el SDK de Meta y abre Embedded Signup con el `config_id`.
  Con Coexistence manda `featureType: 'whatsapp_business_app_onboarding'`. Junta el código del
  callback de `FB.login` y la WABA y el número del evento `WA_EMBEDDED_SIGNUP` (sólo de orígenes
  `*.facebook.com`), y los manda a `POST /whatsapp/cloud/alta`.
- **En la API** (`CloudProveedor.conectar`): se canjea el código (por POST, con el secreto de la app)
  por el token de negocio y se comprueba que el número esté en la WABA que ve ese token: nada de lo
  que manda el navegador se cree. El número no puede ser de otra cuenta de Trato. Sin Coexistence se
  registra con el PIN de la verificación en dos pasos, que no se guarda. Después se suscribe la app a la
  WABA y se guarda `CuentaWhatsappCloud` con el token cifrado. `WhatsappService.conectarCloud` pasa el
  canal a `cloud` y cierra la sesión de Baileys: un solo emisor.
- **Webhook** (`/whatsapp/cloud/webhook`, sin sesión): el GET contesta el challenge si el token de
  verificación coincide; el POST llega crudo (`main.ts`) y se verifica `X-Hub-Signature-256` con el
  secreto de la app antes de parsear. Responde enseguida y atiende después; los duplicados los frena
  `MensajeRecibido` (`cloud:<id>`). Cada cliente se asocia al chat existente con `resolverChat`.
  - `messages`: texto, botones, audios e imágenes (se bajan de los hosts de Meta con el token y con
    los mismos topes) y el anuncio de clic a WhatsApp.
  - `smb_message_echoes`: lo que el dueño escribe desde la app con Coexistence; pasa el chat a
    atención humana igual que con Baileys.
  - `account_update` con `PARTNER_REMOVED`: se borra la cuenta y queda `volver_a_vincular`.
- **Envío**: texto y fotos (se suben como media) al `wa_id` del chat; un chat LID de Baileys usa el
  `telefono` guardado. "Escribiendo…" y leído van con `status: read` sobre el último mensaje del
  cliente. Un token rechazado (código 190) deja `volver_a_vincular`.
- **Desconectar** (`/whatsapp/unlink`): da de baja el webhook de la WABA y borra el token. El número
  sigue en Meta. Para volver a QR, `/vincular` pasa el canal a Baileys si la oficial ya no está
  conectada; con la oficial conectada, lo rechaza.

### Aviso de pago aprobado

`AvisosDePago` (`cloud/avisos-de-pago.service.ts`) decide cómo sale. Por Baileys no cambia nada. Por la
API oficial:

1. **Con la ventana abierta** va el texto de siempre, o el propio del dueño.
2. **Con la ventana cerrada** va la plantilla, sólo si el dueño la activó
   (`CuentaWhatsappCloud.avisosPorPlantilla`, apagado por defecto) y Meta la tiene lista.
3. **Si no se puede mandar**, no sale nada y el dueño recibe el aviso `aviso_pago_no_enviado`, sin datos
   del cliente.

**La plantilla** está en `cloud/plantilla-pago.ts` y tiene que coincidir con la de cada WABA:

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
- Cuentas ya conectadas: "Preparar plantilla" en `/vincular/oficial` (cuentas de ventas). También se
  puede crear a mano en el Administrador de WhatsApp. Arrancar la API nunca crea plantillas.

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

### Límites

- La Cloud API no puede escribirle al propio número: el código de acceso por WhatsApp no sale para
  esas cuentas (la recuperación por email es LAU-109).
- Fuera de la ventana de 24 h desde el último mensaje del cliente, Meta rechaza los mensajes libres.
  Sólo el aviso de pago aprobado tiene plantilla (ver abajo): el recordatorio de pago y lo que el
  dueño escribe desde Chats no salen.
- No se importa el historial ni los contactos de Coexistence, y no se informa la duración de los
  audios (los topes los aplica la descarga).
- Antes de onboardear comercios reales hacen falta App Review (acceso avanzado a
  `whatsapp_business_management` y `whatsapp_business_messaging`) y la adecuación de textos de LAU-104.
