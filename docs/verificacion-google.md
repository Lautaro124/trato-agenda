# Verificación OAuth de Google

Estado y material para (re)enviar la app **Trato** (proyecto Cloud
`turnerowebtrato`) a la verificación de Google.

Google rechazó el primer envío por tres cosas: la política de privacidad no
describía las medidas de protección de datos sensibles, la app parecía integrar
IA/ML con datos de Google Workspace, y faltaba la declaración explícita de
Limited Use con el detalle de proveedores de IA. Este documento junta los hechos
verificados en el código, lo que se cambió para responder, y lo que queda por
hacer a mano.

> **Google es opcional desde el 2026-09-17.** Una cuenta puede crearse sólo con
> WhatsApp y usar la agenda local en Postgres (`User.calendario = "local"`,
> tabla `Evento`); esas cuentas nunca piden scopes de Google. Google Calendar
> se suma después desde `/cuenta` con el mismo consentimiento y los mismos
> scopes de siempre, y al conectarlo se copian ahí los turnos futuros. Nada de
> esto cambia lo que se declara a Google sobre los datos que sí vienen de sus APIs.

## Hechos verificados en el código

Nada de acá es una afirmación de marketing: cada punto tiene su archivo.

### Scopes que pide la app

`api/src/auth/google.strategy.ts` — `GOOGLE_SCOPES`:

| Scope | Para qué |
| ----- | -------- |
| `openid`, `profile`, `email` | Crear la cuenta, reconocer al usuario, mostrar nombre y avatar. |
| `https://www.googleapis.com/auth/calendar` | `events.insert`, `events.patch`, `events.delete`, `events.list` sobre el calendario `primary`. `events.list` es también la lectura de disponibilidad del flujo con clientes. |

Es el único scope sensible cargado en la pantalla de consentimiento de Google
Cloud, y el código tiene que pedir **exactamente** lo que figura ahí: cuando
`GOOGLE_SCOPES` pedía `calendar.events` y `calendar.freebusy`, que no estaban
cargados, Google mostraba la app como no verificada y el login fallaba.

La app no usa nada más allá de los eventos de `primary`: ni ACLs, ni settings,
ni `calendarList`, ni otros calendarios. La disponibilidad se calcula con
`events.list` (`CalendarService.freeBusy`, reglas en
`api/src/calendar/ocupados-google.ts`), no con `freebusy.query`.

**Ojo para la verificación:** técnicamente `calendar.events` alcanza para todo
lo anterior, y Google suele preguntar por qué no se usa el scope más acotado.
Si lo objeta, la salida es cargar `calendar.events` en la consola y volver a
pedir ése en `GOOGLE_SCOPES`, las dos cosas a la vez.

`calendar.app.created` **no** alcanza como alternativa: la disponibilidad tiene
que contar también los eventos que el titular cargó a mano, y ese scope sólo deja
ver los que creó la app.

### Llamadas a la API de Google y campos que se leen

Todas contra `calendarId: 'primary'`, en `api/src/calendar/calendar.service.ts`:

| Método | Qué se lee de la respuesta |
| ------ | -------------------------- |
| `events.list` (disponibilidad) | Sólo `start`, `end`, `status`, `transparency`, `eventType` y `attendees[].self` / `attendees[].responseStatus` — se piden con `fields`, así que Google no manda nada más. Sirven para descartar cancelados, eventos "Disponible", ubicaciones de trabajo e invitaciones rechazadas. |
| `events.insert` | Sólo `id`. |
| `events.patch` | Nada. |
| `events.delete` | Nada. |
| `events.list` (vista `/calendario`) | `id`, `summary`, `start.dateTime`, `end.dateTime`. |

`description`, `location`, `organizer`, `creator` y los emails o nombres de
`attendees` **no se leen en ninguna parte del código** (de `attendees` sólo se
pide `self` y `responseStatus`). No se llama a `calendarList`, `acl`, `settings`,
`oauth2.userinfo` ni a ninguna otra API de Google (nada de Gmail, Drive o
People).

### Qué llega al modelo de lenguaje

- En el flujo con clientes de WhatsApp, **ningún contenido de eventos de Google
  llega al modelo**. La única lectura es `events.list` con `fields`
  acotado a horarios y estado, que se reduce a `{inicio, fin}` (`calendar.service.ts`) y después se invierte a **huecos
  libres** en `api/src/conversation/graph/agenda-rules.ts`
  (`resumirDisponibilidad`). Al prompt entran líneas como
  `lunes 8/9: 09:00-12:05, 13:30-18:00`.
- El email, el nombre y la foto de Google del titular **nunca** llegan a un
  prompt. El registro de usuario se carga sólo para autenticarse contra Google.
- Única excepción, declarada: la herramienta `listar_eventos_calendario`
  (`api/src/conversation/graph/nodes/calendar.node.ts`) devuelve al modelo el
  `id`, el `summary` y el horario de los eventos del propio titular. Se ofrece
  sólo cuando `esPropietario` (`conversacion.node.ts`, revalidado en
  `validacion.node.ts`), que sale de un JID `web-test:<userId>` acuñado
  únicamente desde la sesión autenticada (`conversation.service.ts`,
  `conversation.controller.ts`). Un cliente de WhatsApp no puede alcanzarla.
- No hay entrenamiento, ni fine-tuning, ni export de datasets, ni
  almacenamiento de prompts con ese fin. Los evals (`api/evals/`) corren sobre
  fixtures y un calendario falso en memoria, nunca sobre datos reales.
- La única telemetría de terceros es **Sentry**, para errores y una muestra
  del 10% de las trazas de rendimiento. No viaja contenido: nada de prompts,
  mensajes de WhatsApp, datos de Calendar, bodies, cookies ni variables locales.
  Cómo se garantiza, en código y no sólo en la configuración del panel:
  - Las integraciones de IA del SDK (OpenAI, LangChain, LangGraph y las demás)
    se sacan en `api/src/instrument.ts` (`INTEGRACIONES_DE_IA`), así que ninguna
    llamada al modelo queda instrumentada.
  - `dataCollection` apaga todo lo que el SDK junta por defecto desde la v11
    (bodies, cookies, query strings, parámetros de queries, variables locales,
    entradas y salidas de modelos).
  - `limpiarEvento` / `limpiarSpan` / `limpiarBreadcrumb`
    (`api/src/observabilidad/scrubbing.ts`, con tests; copia en
    `web/src/lib/sentry.ts`) vuelven a filtrar cada evento antes de mandarlo:
    teléfonos y emails se reemplazan, las URLs pierden la query, del usuario
    sólo queda el id interno y los textos se recortan a 500 caracteres.
  - Cuando el proveedor del modelo rechaza o no contesta un mensaje, el aviso
    a Sentry (`avisarASentry`, fingerprint `modelo-sin-respuesta`) lleva sólo
    códigos, el nombre del proveedor y los ids internos de la conversación y
    del dueño; nunca el texto del mensaje ni lo que el proveedor marcó.
  - En la web no hay Session Replay, y los breadcrumbs de clicks y consola se
    descartan (traen texto de la pantalla).
  No hay PostHog ni LangSmith (LangChain no manda trazas a ningún lado).

### Configuración de no entrenamiento / no retención

`POLITICA_DE_PROVEEDOR` en `api/src/agents/openrouter.client.ts`, importada
también por `api/src/conversation/llm.provider.ts`, `api/src/comercio/embeddings.client.ts`,
`api/src/comercio/vision.client.ts`, `api/src/whatsapp/transcripcion.client.ts` y
`api/src/comercio/decisiones.client.ts`, viaja en **toda** llamada:

```json
{ "provider": { "data_collection": "deny", "zdr": true } }
```

`data_collection: "deny"` rutea sólo a proveedores que no guardan los datos de
forma no transitoria ni entrenan con ellos; `zdr: true` restringe el ruteo a
endpoints con política de Zero Data Retention, según las políticas que OpenRouter
tiene registradas (su DPA no garantiza que cada proveedor las cumpla).

Configuración de la cuenta de OpenRouter, revisada el 1/12/2026:

- ZDR exigido en todos los grupos de modelos, con **ZDR only** donde se puede
  elegir. Importa: si la cuenta permite *Safety Retention*, `zdr: true` también
  la admite.
- *Input & output logging* apagado; el descuento del 1% por compartir datos no
  está permitido.
- El guardrail "Solo Estados Unidos" (*Data regions*: `US`) cubre el workspace
  de las claves de local, develop y producción. Lo que entra por otra dirección
  recibe 403. Necesita plan Business o Enterprise.

Excepciones publicadas por OpenRouter y declaradas en `/privacidad`: la
[revisión de posible material de abuso sexual infantil](https://openrouter.ai/blog/announcements/csam-screening),
que alcanza a ZDR y puede retener lo marcado, y la
[clasificación anónima de una muestra de pedidos](https://openrouter.ai/docs/guides/privacy/data-collection).

### Región y modelos

En los entornos desplegados, `OPENROUTER_BASE_URL` tiene que ser
`https://us.openrouter.ai/api/v1` y `OPENROUTER_DECISIONS_URL`,
`https://us.openrouter.ai/api/alpha/decisions`. Los defaults del código apuntan a
la dirección global, que el guardrail rechaza. El ruteo regional no abarca los
datos de la cuenta ni los metadatos de cada llamada, y no dice desde qué países
accede el personal de OpenRouter.

Proveedores con endpoint en EE. UU. y ZDR según los listados públicos del
1/12/2026. Pueden cambiar: si cambian ellos o los modelos, actualizar
`/privacidad` y lo declarado a Meta.

| Uso | Modelo | Proveedor |
| --- | --- | --- |
| Chat | `deepseek/deepseek-v4-flash` (`OPENROUTER_MODEL`) | DeepInfra, Azure |
| Imágenes | `google/gemma-4-31b-it` | DeepInfra |
| Audios | `openai/whisper-large-v3-turbo` | DeepInfra |
| Embeddings | `qwen/qwen3-embedding-8b` | DeepInfra |
| Decisiones | `morph/reflex` | Morph |

Esto depende de la rama `feature/modelos-eeuu-decisiones-embeddings` (Reflex, Qwen
y el filtro de las sugerencias): **las dos tienen que salir a producción juntas**.

El audio de un cliente queda sólo en memoria (`escucharAudio`,
`whatsapp.service.ts`); la transcripción se guarda como un mensaje, también en
atención humana o pausa.

El modelo de decisiones (el código lo llama "Jev", el que reemplazó) nunca recibe
datos de Google. Qué se le manda en cada uso:

- **Sugerencias** (`estadoParaDecidir`): los últimos mensajes del cliente, y
  nombres y parte de las descripciones del catálogo.
- **Etapa de compra** (`estadoDeLaCharla`) y **datos de la venta**
  (`estadoParaAnalisis`): los últimos mensajes de los dos lados.
- **Anuncios y estados** (`elegirConJev`): su texto, la descripción de su imagen
  y nombres y parte de las descripciones del catálogo.

En los tres primeros, `api/src/comercio/tapar-datos.ts` tapa el nombre guardado
del cliente, los emails y los números largos (salvo los precios). Puede no
reconocer otros datos, como una dirección.

### Protección de datos

- Refresh token de Google cifrado con **AES-256-GCM**, IV aleatorio por registro
  y authTag (`api/src/auth/token-crypto.ts`). Clave de 256 bits en
  `TOKEN_ENCRYPTION_KEY`, validada al arrancar; la API no bootea sin ella.
- El token nunca sale del backend: `UsuarioPublico`
  (`api/src/auth/auth.types.ts`) es la única forma de usuario que ve el front, y
  el token no se serializa en los checkpoints del grafo
  (`api/src/conversation/graph/state.ts`).
- Las credenciales de la sesión de WhatsApp usan el mismo cifrado.
- Sesión en cookie `httpOnly` + `secure`, JWT con payload mínimo
  (`{ sub, email }`), 7 días de vida.
- CORS restringido a un único origen y chequeo de `Origin` contra CSRF
  (`api/src/auth/csrf-origin.ts`).
- Webhook de pagos verificado por HMAC antes de tocar nada.
- Los logs no incluyen el texto de los mensajes, el contenido de eventos, ni
  credenciales; tampoco el email de Google.

### Borrado y retención

- `DELETE /auth/me` (`api/src/auth/cuenta.service.ts`): revoca el token en
  `https://oauth2.googleapis.com/revoke`, cancela el cobro en Mercado Pago si
  hay uno activo, cierra la sesión de WhatsApp, borra los threads del
  checkpointer de LangGraph —que están fuera del cascade de Prisma— y borra el
  usuario con todo lo que cuelga de él. Autoservicio desde `/cuenta` en la app.
  Lo único que queda es una lápida antifraude (`PruebaConsumida`): un HMAC
  irreversible del id de Google, el mail y el teléfono más la fecha de alta,
  para que recrear la cuenta no reinicie el mes de prueba. No contiene datos de
  Google ni nada legible; está declarado en `/privacidad`.
- Retención (`api/src/retention/retention.rules.ts`): mensajes y estado de
  conversación a los **90 días** de inactividad; nombre y resumen del cliente a
  los **12 meses**; los turnos mientras exista la cuenta. Lo aplica una purga
  diaria idempotente (`retention.service.ts`).
- Los eventos ya creados en el calendario del titular **no** se borran: son
  suyos. Está dicho así en `/privacidad`.
- Atención humana de pedidos (LAU-27, `api/src/comercio/atencion-pedidos.service.ts`):
  sólo del asistente de ventas, nunca datos de Google. Después de que el dueño
  atendió el chat, al prompt llega lo que se escribieron mientras tanto
  (`bloqueAtencionHumana`, como dato con `JSON.stringify`). A los **12 meses**
  se borran el motivo escrito de la derivación y las notas (`anonimizarVentas`);
  los renglones y montos quedan. El borrado de cuenta se lleva el historial por
  cascade. Los productos a medida, presupuestos y costos se quitaron
  (migración `20261104120000_quitar_productos_a_medida`).
- Sugerencias de mejora (LAU-14, `api/src/mejoras/`): el dueño manda texto
  (lista blanca, sin links ni archivos) que se copia a Linear con el id interno
  de la cuenta, sin teléfono ni email. Nunca datos de Google ni de clientes.
  Nuestra copia se borra a los **90 días** de enviada; el borrado de cuenta la
  borra por cascade.

## Borrador de respuesta a Google

Para pegar en la respuesta al mail de verificación. Revisar el nombre del modelo
antes de mandarlo.

> **What the app does**
>
> Trato is a WhatsApp assistant that books appointments into the account
> owner's own Google Calendar. The owner signs in with Google, links their
> WhatsApp number, and from then on the assistant answers their clients'
> messages, proposes free slots, and creates, moves or cancels the corresponding
> calendar events.
>
> **Scopes requested and why each one is needed**
>
> - `openid`, `email`, `profile` — account creation and identification, and
>   showing the signed-in user their own name and avatar.
> - `https://www.googleapis.com/auth/calendar` — create, move, cancel and
>   list the appointments the assistant agrees with the owner's clients, on the
>   owner's `primary` calendar only.
>   `calendar.app.created` is insufficient because availability must also account
>   for events the owner created by hand, which that scope does not expose.
>   The same `events.list` call is how we compute availability: we read only
>   each event's start/end, status, transparency, event type and the owner's
>   own RSVP, to derive busy intervals.
>
> We only call `events.insert`, `events.patch`, `events.delete` and
> `events.list` on the `primary` calendar. We do not access ACLs, calendar
> settings, the calendar list or any other calendar. If you consider
> `https://www.googleapis.com/auth/calendar.events` sufficient for this usage,
> we can switch to it.
>
> **Exactly what Calendar data we read**
>
> For availability, `events.list` with a `fields` mask limited to `start`,
> `end`, `status`, `transparency`, `eventType` and the owner's own
> `attendees[].self` / `responseStatus`. For the owner's calendar view, `id`,
> `summary`, `start` and `end` from `events.list`. We never read event
> descriptions, attendee emails or names, locations, organizers or creators —
> there is no code path that does.
>
> **AI/ML disclosure**
>
> - Provider: OpenRouter, Inc., endpoint
>   `https://us.openrouter.ai/api/v1/chat/completions` (US in-region routing,
>   enforced by a guardrail that only accepts the US endpoint). No fine-tuning
>   product is used.
> - Model: `<MODELO>`, served through OpenRouter.
> - We do **not** use any Google user data to create, train, fine-tune or improve
>   any AI/ML model, and we do **not** transfer raw, aggregated, anonymised or
>   derived Google user data to any third party for model training.
> - Non-training / retention configuration: every request sets
>   `provider.data_collection: "deny"` and `provider.zdr: true`, which restricts
>   routing to endpoints that OpenRouter lists as Zero Data Retention (no routine
>   storage of prompts or responses, and no training on them). ZDR is also
>   enforced account-wide, with Safety Retention endpoints excluded, and
>   OpenRouter input/output logging is off. Screenshots attached.
> - Exceptions published by OpenRouter: it announced screening of all requests,
>   including ZDR traffic, for child sexual abuse material (CSAM). It may retain
>   flagged content for human review and for legally required reporting and
>   preservation; it states that its commitment not to train on inputs or outputs
>   still applies. Separately, it categorises a small sample of prompts with a
>   zero-retention model and stores the category anonymously.
> - What is sent to the model: the business configuration the owner typed during
>   onboarding (compiled locally into the assistant's own instructions, with no
>   model call at that step) is included in the system prompt sent to the model
>   on every WhatsApp turn, along with derived free-slot time ranges (times
>   only, no event content) and the conversation with the client. Google
>   Calendar event titles are
>   sent only when the owner themselves opens their own dashboard to review their
>   own calendar; that path is unreachable for WhatsApp end users.
> - No self-hosted or offline model is used.
>
> **Data protection**
>
> The Google refresh token is stored encrypted with AES-256-GCM (random IV per
> record, authentication tag), the key held in a server-side environment variable
> and never in source control. The token never leaves our backend: it is not
> exposed to the browser, not returned by any API response, and not serialised
> into conversation state. All traffic is TLS. The session is an `httpOnly`,
> `secure` cookie holding a signed token with only a user id and email. CORS is
> restricted to a single origin and every state-changing request is rejected
> unless it originates there. Logs contain no message content, no event content
> and no credentials.
>
> **Retention and deletion**
>
> Users can delete their account and all their data themselves, from the Account
> screen in the app. Deletion revokes our access at
> `https://oauth2.googleapis.com/revoke`, cancels any active billing, and removes
> the user, their assistant, conversations, messages, appointments and internal
> conversation state immediately. Message content is deleted after 90 days of
> conversation inactivity regardless; client names and summaries after 12 months.
>
> **Limited Use**
>
> Trato's use of information received from Google APIs will adhere to the
> Google API Services User Data Policy, including the Limited Use requirements.
> The use of raw or derived user data received from Workspace APIs will adhere to
> the Google User Data Policy, including the Limited Use requirements.
>
> **Links**
>
> - Homepage: https://tratoagenda.com
> - Privacy policy: https://tratoagenda.com/privacidad
> - Terms of service: https://tratoagenda.com/terminos
> - Demo video: `<URL>`

## Guion del video demo

Sin cortes, con la URL visible en la barra del navegador todo el tiempo.

1. Homepage en `tratoagenda.com`; scrollear al footer y mostrar los enlaces a
   Privacidad y Términos.
2. Abrir `/privacidad` y recorrer despacio las secciones **Uso de inteligencia
   artificial**, **Cómo protegemos tus datos** y **Cumplimiento de la política de
   datos de Google** (que se lea en pantalla la frase en inglés).
3. `/entrar` → mostrar que ahí también están los enlaces legales → "Continuar con
   Google" → **la pantalla de consentimiento completa, con los scopes a la
   vista** → aceptar.
4. `/contanos`: completar el alta de cinco pasos. Deja claro que la config del
   asistente la tipea el usuario y no sale de datos de Google.
5. `/vincular`: escanear el QR con un teléfono.
6. Desde otro teléfono, escribirle al asistente y pedir un turno: que ofrezca
   horarios y confirme.
7. Abrir el Google Calendar del titular en otra pestaña y mostrar el evento
   creado — uso de `auth/calendar` (`events.insert`).
8. Pedir por WhatsApp que lo mueva y mostrar el evento movido; pedir que lo
   cancele y mostrar que desapareció.
9. `/calendario` en la app, listando los eventos del titular — el otro uso de
   `auth/calendar` (`events.list`).
10. `/cuenta` → escribir `ELIMINAR` → **Eliminar mi cuenta y mis datos**. Después
    abrir `https://myaccount.google.com/permissions` y mostrar que Trato
    **ya no figura**. Es la prueba en video de que la revocación funciona, y es
    lo que más peso tiene.

## Lo que falta hacer a mano

- [ ] **Renombrar la app a "Trato" en la consola** (*Branding* de la pantalla
      de consentimiento). Desde el 2026-10-10 la web, la política, los términos
      y la declaración de Limited Use dicen "Trato" y no "Trato Agenda"; Google
      compara ese nombre con el de la pantalla de consentimiento y con la
      homepage, así que tienen que coincidir antes de reenviar. Cambiar el
      nombre vuelve a pasar por la verificación de marca (unos días).

- [x] **Casilla en el dominio.** El contacto publicado en `/privacidad`,
      `/terminos`, la landing y `/cuenta` es `lautarogonzalez@tratoagenda.com`
      (`EMAIL_SOPORTE` en `web/src/lib/contacto.ts`). Tiene que seguir
      recibiendo mail: una dirección que rebota es peor que un Gmail. El nombre
      legal y el CUIT también figuran en los pies de página, porque la
      verificación del negocio en Meta exige ver el nombre legal en el sitio.
- [ ] **Verificar `tratoagenda.com` en Search Console**, con la misma cuenta de
      Google dueña del proyecto Cloud.
- [ ] **Consola de Google**: pasar la pantalla de consentimiento de *Testing* a
      *In production*; completar App domain, homepage, Privacy policy URL y Terms
      of service URL con las URLs de arriba; dejar en la lista de scopes sólo los
      cinco de este documento, con su justificación; confirmar el redirect URI
      `https://api.tratoagenda.com/auth/google/callback` y el JavaScript origin
      `https://tratoagenda.com`.
- [ ] **Capturas de OpenRouter** para adjuntar: *Privacy* (ZDR en todos los
      grupos, "ZDR only"), *Observability* (registro apagado) y el guardrail
      (región US). Esa configuración ya está activa (revisada el 1/12/2026). Antes
      de la captura, apagar *Allow free endpoints that train on request data*: ZDR
      ya debería excluirlos, pero no tienen que quedar permitidos.
- [x] ~~**`npm run eval`** para confirmar que el modelo sigue ruteando con la
      política de proveedor.~~ Corrido el 12/09/2026: **ningún modelo perdió el
      ruteo**, ZDR no rompe nada y se puede deployar. Apareció otra cosa, que no
      bloquea la verificación pero sí afecta la experiencia: el modelo actual
      quedó el doble de lento. Los datos y las opciones están en
      [`modelo-y-zdr.md`](modelo-y-zdr.md) — **decisión pendiente**. Poner el
      modelo que se elija en el borrador de respuesta de arriba, donde dice
      `<MODELO>`.
- [ ] **Probar los scopes de punta a punta** (ver abajo).
- [ ] **Grabar y subir el video** como *unlisted* en YouTube.
- [ ] **Verificar que el nombre del responsable coincida con la consola.** La
      política y los términos declaran a **LAUTARO GABRIEL GONZALEZ, CUIT 20-42672267-5**
      como responsable del tratamiento (`web/src/lib/contacto.ts`). El *developer
      contact* y el titular del proyecto Cloud tienen que ser la misma persona,
      o Google pregunta.

## Cómo probar los scopes

Los scopes nuevos hay que ejercitarlos contra Google de verdad. Ya no se usa
`freebusy.query`: toda lectura es `events.list`, que `auth/calendar` cubre, así
que un 403 en la disponibilidad apunta a un token viejo, no a un scope que
falte.

1. Revocar el acceso de Trato en
   `https://myaccount.google.com/permissions`.
2. Entrar de nuevo (el consentimiento tiene que mostrar los scopes nuevos).
3. Ejercitar las cinco llamadas: pedir disponibilidad escribiéndole al
   asistente desde un WhatsApp vinculado, o con `POST /conversation/test` (la
   web ya no tiene pantalla de chat de prueba) (`events.list` con `fields` acotado), agendar (`events.insert`), reprogramar (`events.patch`),
   cancelar (`events.delete`) y abrir `/calendario` (`events.list`).
4. Cualquier `403` con `insufficient permissions` identifica el scope que falta.
   El código ya lo distingue: se traduce a `GoogleReconsentimientoError`
   (`api/src/calendar/google-calendar.client.ts`) en lugar de a un 502 genérico,
   así que el síntoma es "hay que volver a entrar con Google" y no un error
   opaco.

Ojo con las cuentas ya existentes: el refresh token viejo sigue valiendo para los
scopes que se consintieron. Un token con `calendar.events` sigue alcanzando para
todo lo que hace la app, así que el paso a `auth/calendar` no deja a nadie sin
servicio; si algún día se pide un scope que el token no cubre, **todo usuario
que consintió antes tiene que volver a entrar**.
