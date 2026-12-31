# Trato

Atención al cliente por WhatsApp a cargo de un asistente de IA que escribe como
una persona del negocio —espera a que el cliente termine de escribir, marca
leído, muestra "escribiendo…", parte la respuesta en mensajes cortos y nunca
niega ser automático si se lo preguntan— y se encarga de la gestión. Tiene dos
módulos, y cada cuenta elige uno al crearse.

El de **turnos** revisa la agenda y da, mueve y cancela turnos, sobre una agenda
propia o sobre Google Calendar. La cuenta se crea con Google y el WhatsApp del
negocio se conecta por la API oficial de Meta.

El de **ventas** es para un comercio: busca en su
catálogo (búsqueda híbrida de texto + embeddings en pgvector), informa precio y
stock, arma el pedido reservando el stock, manda un link de pago de Mercado Pago
a nombre del comercio (con OAuth) o deja el cobro a coordinar, avisa al dueño en
el panel y por WhatsApp, y guarda el histórico de ventas con gráficos y CSV.

Monorepo:

| Carpeta | Qué es |
| ------- | ------ |
| `api/` | Backend NestJS 12 + Prisma 7 + Postgres 16 con pgvector. Login real con Google OAuth2, o con número + contraseña en las cuentas creadas con WhatsApp antes de la API oficial (recuperación por email), sesión en cookie `httpOnly`. Ver [`api/README.md`](api/README.md). |
| `web/` | Frontend Next.js 16 (App Router) + React 19 + Tailwind v4. Onboarding: alta con Google y conexión de WhatsApp Business por la API oficial (Embedded Signup). |
| `e2e/` | Tests end to end con Playwright contra el stack de docker compose, con un OpenRouter y un Mercado Pago falsos. Ver [Tests E2E](#tests-e2e-playwright). |
| `docker-compose.yml` | Levanta `db` (:5432), `api` (:4000) y `web` (:3000). |
| `docker-compose.e2e.yml` | Override para los E2E: suma el OpenRouter falso y el Mercado Pago falso, y prende el login de desarrollo. |
| `docker-compose.e2e-puertos.yml` | Puertos propios del stack E2E (db :5433, api :4100, web :3100, OpenRouter falso :4110, Mercado Pago falso :4120) para correrlo sin bajar el compose de desarrollo. |

## Arrancar

```bash
# 1. crear api/.env con las variables de la tabla de abajo
docker compose up --build
docker compose exec api npx prisma migrate dev --name init
```

### Entrar sin Google (sólo desarrollo)

Con `DEV_LOGIN_PASSWORD` en `api/.env`, `/entrar` muestra además un formulario
"Entrar con contraseña". Cada email es un usuario distinto (por defecto
`dev@trato.local`), así que sirve para probar el alta desde cero todas las veces
que haga falta. Con un teléfono en vez de email, el usuario imita una cuenta
creada sólo con WhatsApp (sin socket de verdad: entra primero a elegir su
contraseña, y el código para recuperarla se lee de
`GET /auth/dev/ultimo-codigo?telefono=`). Esos usuarios no tienen Google
Calendar: usan la **agenda local** en Postgres, la misma de las cuentas de
WhatsApp, así que el chat de prueba del Home y `/calendario` agendan, mueven y
cancelan de verdad sin tocar Google.

Hay tres candados para que esto nunca llegue a producción: la API no registra la
ruta con `NODE_ENV=production`, el handler contesta 404 si falta la contraseña, y
`validateEnv` no arranca si `DEV_LOGIN_PASSWORD` aparece en producción. El front
tampoco incluye el formulario en el build de producción.

La única excepción es el entorno **develop** de Railway: los dos entornos corren
con `NODE_ENV=production`, pero si `RAILWAY_ENVIRONMENT_NAME=develop` (la pone
Railway sola) los tres candados dejan pasar el login dev, y el build de la web
incluye el formulario. Para usarlo, definí `DEV_LOGIN_PASSWORD` en el servicio
`api` de develop. Ahí la recuperación por código para usuarios dev con teléfono
no funciona (`/auth/dev/ultimo-codigo` devuelve `null`).

## Variables de entorno

Hay dos archivos, ninguno versionado:

- **`.env` en la raíz** — lo lee `docker-compose.yml` para levantar el stack
  local. Todas sus variables tienen un default en el compose, así que
  `docker compose up` funciona sin crearlo. La plantilla es
  [`.env.example`](.env.example).
- **`api/.env`** — los secretos de la API. Si falta alguna de las obligatorias,
  la API no arranca: la validación está en `api/src/config/env.ts`.

### Raíz (`.env`, opcional)

| Variable | Descripción |
| -------- | ----------- |
| `POSTGRES_USER` | Usuario de Postgres. Por defecto `postgres`. |
| `POSTGRES_PASSWORD` | Su contraseña. Por defecto `postgres`. Si tiene `@ : / ?`, escribila percent-encoded: termina adentro de la `DATABASE_URL`. |
| `POSTGRES_DB` | Nombre de la base. Por defecto `trato`. |
| `NEXT_PUBLIC_API_URL` | Origen desde el que **el browser** ve la API. Por defecto `http://localhost:4000`. Se inlinea en el bundle durante el build, no es una variable de runtime. |
| `NEXT_PUBLIC_SENTRY_DSN` | Opcional. DSN del proyecto de Sentry de la web. Vacío (el default) = sin Sentry. También se inlinea en el build. |
| `NEXT_PUBLIC_MAPA_PMTILES_URL` | Opcional. URL del archivo PMTiles con las calles del mapa de cobertura, alojado en un bucket propio con CORS y `Range`. Vacío (el default) = el mapa muestra sólo los contornos. Se inlinea en el build. Ver [cobertura](docs/cobertura.md). |

Las tres primeras arman a la vez las credenciales del servicio `db` y la
`DATABASE_URL` que recibe la API, así que no pueden desincronizarse.

### API (`api/.env`)

| Variable | Descripción |
| -------- | ----------- |
| `DATABASE_URL` | Conexión a Postgres. Dentro de compose el host es el servicio `db`, no `localhost`: `postgresql://postgres:postgres@db:5432/trato`. |
| `GOOGLE_CLIENT_ID` | OAuth Client ID tipo *Web application* de Google Cloud Console. |
| `GOOGLE_CLIENT_SECRET` | Secreto de ese mismo client. **Secreto real, nunca commitear.** |
| `GOOGLE_CALLBACK_URL` | Redirect URI autorizada en la consola de Google. En local: `http://localhost:4000/auth/google/callback`. |
| `JWT_SECRET` | Firma del JWT de sesión. Generar con `openssl rand -hex 32`. |
| `JWT_EXPIRES_IN` | Vida del JWT de sesión. Por defecto `7d`. |
| `TOKEN_ENCRYPTION_KEY` | Clave AES-256-GCM que cifra el refresh token de Google en la base. **32 bytes exactos**: `openssl rand -hex 32`. |
| `FRONTEND_URL` | Origen del frontend, usado para el CORS y para el redirect post-login. En local: `http://localhost:3000`. |
| `SESSION_COOKIE_NAME` | Nombre de la cookie de sesión. Por defecto `trato_session`. |
| `PORT` | Puerto de la API. Por defecto `4000`. |
| `NODE_ENV` | `development` o `production`. |
| `OPENROUTER_API_KEY` | Clave de [OpenRouter](https://openrouter.ai/), usada para la conversación por WhatsApp y el resumen de cliente. La generación de la config del agente en `/contanos` no la necesita: usa una plantilla determinista (`api/src/agents/agent-template.ts`), sin llamadas al modelo. Sin esta clave la API arranca igual, pero la conversación falla con un error claro. |
| `OPENROUTER_MODEL` | Modelo de OpenRouter a usar (formato `proveedor/modelo`). Por defecto `google/gemma-4-31b-it`. Tiene que soportar tool calling **y** reasoning: el runtime conversacional lo llama con `reasoning: { effort: 'low' }` ([lista filtrada](https://openrouter.ai/models?supported_parameters=tools,reasoning)). |
| `OPENROUTER_BASE_URL` | Opcional. Base del endpoint OpenAI-compatible. Por defecto `https://openrouter.ai/api/v1`; los E2E la apuntan al OpenRouter falso. |
| `OPENROUTER_EMBEDDINGS_MODEL` | Opcional. Modelo de embeddings del catálogo del asistente de ventas. Por defecto `qwen/qwen3-embedding-8b`, que tiene endpoint ZDR en EE. UU. (DeepInfra) y se pide a **1536** dimensiones (la columna `Producto.embedding`). **No alcanza con cambiar esta variable:** otro modelo necesita una migración que borre los vectores, recalibrar `DISTANCIA_MAXIMA` en `busqueda.service.ts` y revisar la instrucción de `textoDeConsulta`. |
| `OPENROUTER_DECISIONS_MODEL` | Opcional. Modelo de decisiones (no de chat) del asistente de ventas: ordena las sugerencias, decide la etapa de compra, estima los datos de la venta y reconoce productos en anuncios. Por defecto `morph/reflex`, que tiene endpoint ZDR en EE. UU. y reemplazó a Jev; el código y los documentos lo siguen llamando Jev. Se usa por la Decisions API de OpenRouter. Si falla o no hay `OPENROUTER_API_KEY`, cada uso sigue con su alternativa (por ejemplo, las sugerencias salen ordenadas por cantidad de productos). |
| `OPENROUTER_DECISIONS_URL` | Opcional. Endpoint de esa Decisions API. Por defecto `https://openrouter.ai/api/alpha/decisions`; sólo el stack de E2E lo cambia. |
| `HISTORIAL_IA_VENTANA` | Opcional. Hasta cuánto para atrás ve el modelo el historial de cada chat: un entero seguido de `m`, `h` o `d` (`14d`, `1d`, `2h`, `30m`). Por defecto `14d`. Lo más viejo **no se borra** (sigue en `Message` y en el checkpointer hasta la retención de siempre): sólo deja de mandarse al modelo, junto con el resumen del cliente. En develop conviene algo corto (`2h`, `1d`) para probar. Mal escrita, la API no arranca. |
| `WHATSAPP_ESCRIBIENDO_VENCE_SEGUNDOS` | Opcional. El asistente espera 4 s de silencio desde el último mensaje del cliente y, si WhatsApp avisa que está escribiendo, hasta que pare y 2 s más. Esto es cuánto dura un "escribiendo…" sin aviso de que paró, para no quedar esperando para siempre. Entero entre 5 y 300; por defecto `30`. Fuera de rango, la API no arranca. |

Sobre el modelo: **toda** llamada a OpenRouter viaja con
`provider: { data_collection: 'deny', zdr: true }` (`POLITICA_DE_PROVEEDOR` en
`api/src/agents/openrouter.client.ts`, importada también por
`api/src/conversation/llm.provider.ts`). Eso restringe el ruteo a proveedores que
no guardan los prompts ni entrenan con ellos, es lo que la app declara en
`/privacidad` y es un requisito de Limited Use de Google — no sacarlo. Como
también restringe el conjunto de proveedores elegibles, un modelo sin endpoint
ZDR deja de estar disponible: correr `npm run eval` antes de cambiar
`OPENROUTER_MODEL`. Producción usa `deepseek/deepseek-v4-flash` desde el
9/11/2026, cuando `inception/mercury-2.5` desapareció de OpenRouter; el default
del código sigue siendo `google/gemma-4-31b-it`, que bajo ZDR es lento (p50 de
14s en ventas, con casos cerca del timeout de 40s del runtime). Los números y
las alternativas están en
[`docs/modelo-y-zdr.md`](docs/modelo-y-zdr.md); la decisión de qué modelo usar
está pendiente.
| `DEV_LOGIN_PASSWORD` | Opcional, **sólo desarrollo**. Prende el login con contraseña y el calendario falso (ver arriba). Si está definida con `NODE_ENV=production`, la API no arranca, salvo en Railway develop. |
| `MERCADOPAGO_ACCESS_TOKEN` | Access token de la aplicación de [Mercado Pago](https://www.mercadopago.com.ar/developers/panel) con la que se cobra la suscripción. Sin ella la API arranca igual; sólo falla el checkout. **Secreto real, nunca commitear.** |
| `MERCADOPAGO_WEBHOOK_SECRET` | Clave secreta de las notificaciones de esa misma aplicación: con ella se verifica la firma `x-signature` de cada webhook. Sin ella, los webhooks se descartan. |
| `MERCADOPAGO_CLIENT_ID` | Client ID de la aplicación de Mercado Pago del OAuth de los comercios. Con esto cada comercio conecta **su** cuenta desde `/cuenta` y el asistente de ventas cobra con links a su nombre. Puede ser otra aplicación que la de la suscripción (ver «Mercado Pago, OAuth de los comercios» más abajo). Sin ella, "Conectar Mercado Pago" queda deshabilitado y los pedidos quedan para cobrar a mano. |
| `MERCADOPAGO_CLIENT_SECRET` | Client secret de esa aplicación, para canjear y renovar los tokens OAuth de los comercios. **Secreto real, nunca commitear.** En el panel de Mercado Pago, la Redirect URL tiene que ser `<API_PUBLIC_URL>/mercadopago/callback`. |
| `MERCADOPAGO_OAUTH_WEBHOOK_SECRET` | Clave secreta de las notificaciones de la aplicación del OAuth, cuando es otra que la de la suscripción: los cobros y suscripciones creados con el token de un comercio llegan firmados por ella. Los webhooks aceptan la firma de esta clave o la de `MERCADOPAGO_WEBHOOK_SECRET`. Vacía = sólo vale la otra. **Secreto real, nunca commitear.** |
| `API_PUBLIC_URL` | Opcional. URL pública de la API (redirect del OAuth y `notification_url` de los links de pago). Por defecto, el origen de `GOOGLE_CALLBACK_URL`. |
| `MERCADOPAGO_BASE_URL` / `MERCADOPAGO_AUTH_URL` | Opcionales. `https://api.mercadopago.com` y `https://auth.mercadopago.com` por defecto; los E2E las apuntan al Mercado Pago falso (`e2e/mercadopago-stub`). |
| `SUSCRIPCION_PRECIO_ARS` | Importe mensual del plan único (hasta 4.500 chats por mes) en pesos. Por defecto `75000`. |
| `LINEAR_API_KEY` | Opcional. API key personal de Linear (Settings → Security & access → Personal API keys) con permiso para crear issues. Con ella y `LINEAR_TEAM_ID`, cada sugerencia de mejora que manda un dueño desde el panel se copia como issue. Sin ellas se guardan igual en la tabla `SugerenciaMejora` y quedan pendientes; un barrido cada 10 minutos las reintenta cuando aparecen. |
| `LINEAR_TEAM_ID` | Opcional. Id (UUID) del equipo de Linear donde se crean esos issues — no la clave `LAU`. |
| `LINEAR_LABEL_ID` | Opcional. Id de una etiqueta para marcarlos (ej. "Sugerencia"). |
| `LINEAR_PROJECT_ID` | Opcional. Id (UUID) del proyecto donde quedan esos issues (ej. "Trato"); tiene que ser del mismo equipo. Sin ella se crean en el equipo, sin proyecto. |
| `LINEAR_API_URL` | Opcional. Endpoint GraphQL de Linear. Por defecto `https://api.linear.app/graphql`. |
| `MERCADOLIBRE_CLIENT_ID` / `MERCADOLIBRE_CLIENT_SECRET` | Opcionales, van juntas. Una app de [developers.mercadolibre.com.ar](https://developers.mercadolibre.com.ar): con ellas la importación rápida (plan único) pide un token de aplicación y lee las publicaciones por la API oficial, con variantes (cada una se importa como un producto) y SKU. Si la búsqueda de la API no responde, una tienda (`/tienda/…`) se lee sacando los ids de publicación de su página. Sin ellas Mercado Libre rechaza la API y muestra una verificación de cuenta en lugar de la página: no se importa nada de Mercado Libre (el log dice `mercadolibre_no_disponible/sin_credenciales`). En la práctica Mercado Libre restringe también la búsqueda y las publicaciones de otros vendedores, y responde 403 a sus páginas desde un servidor (`…+pagina_denegada`): la web avisa que esos productos se cargan a mano. |
| `META_APP_ID` / `META_APP_SECRET` / `META_WHATSAPP_CONFIG_ID` / `META_WEBHOOK_VERIFY_TOKEN` | Van las cuatro juntas; sin ellas el asistente no tiene WhatsApp. La app de Meta para la API oficial de WhatsApp (Cloud API con Embedded Signup): el id de la app, su secreto, el id de la configuración de Facebook Login for Business (variación "WhatsApp Embedded Signup") y el token que se carga como "Verify token" del webhook (16 caracteres o más: `openssl rand -hex 24`). El webhook es `<API_PUBLIC_URL>/whatsapp/cloud/webhook`, con los campos `messages`, `account_update` y, para Coexistence, `smb_message_echoes`. Sin ellas no se puede conectar WhatsApp. Ver [docs/canal-whatsapp.md](docs/canal-whatsapp.md). |
| `META_PLANTILLA_PAGO_AUTOMATICA` | Opcional. Sólo con `true`, al conectar por primera vez una cuenta con la API oficial se crea en su WABA la plantilla del aviso de pago, si no existe. Apagada por defecto: escribe en la cuenta de Meta del comercio. No activa el envío ni toca las cuentas ya conectadas. Ver [docs/canal-whatsapp.md](docs/canal-whatsapp.md#aviso-de-pago-aprobado). |
| `META_GRAPH_URL` / `META_GRAPH_VERSION` | Opcionales. Base y versión de la Graph API; por defecto `https://graph.facebook.com` y `v27.0`. En producción la URL tiene que ser https. |
| `MERCADOLIBRE_API_URL` | Opcional. Por defecto `https://api.mercadolibre.com`; en producción tiene que ser https. Sólo la cambia el stub de los e2e. |
| `GEOREF_API_URL` | Opcional. Por defecto `https://apis.datos.gob.ar/georef/api`: ubica las direcciones de la cobertura (zonas y radios). En producción tiene que ser https. Sólo la cambia el stub de los e2e. |
| `SMTP_USER` / `SMTP_PASS` | Opcionales, van juntas. Usuario de Google Workspace y su [contraseña de aplicación](https://myaccount.google.com/apppasswords) para mandar los emails de la cuenta por SMTP (LAU-109): confirmar el email de recuperación y mandar el código de acceso sin depender de WhatsApp. También mandan al dueño los avisos que elige en Configuración (ventas, clientes que esperan, stock y cuenta). Sin ellas, en producción no se manda ningún email y la web no ofrece sumar uno (todo sigue como antes: el código sólo sale por el chat propio). Fuera de producción, sin ellas, el último email por destinatario queda en `GET /auth/dev/ultimo-email?para=` para los e2e. |
| `SMTP_HOST` / `SMTP_PORT` | Opcionales. Por defecto `smtp.gmail.com` y `465` (TLS directo); con cualquier otro puerto se exige STARTTLS. El SMTP saliente de Railway requiere el plan Pro. |
| `EMAIL_FROM` | Opcional. Remitente: `SMTP_USER` o un alias suyo agregado en Gmail en *Enviar correo como*; si no, Gmail lo reemplaza por el usuario. Por defecto `Trato <no-reply@tratoagenda.com>`. |
| `EMAIL_REPLY_TO` | Opcional. Adónde van las respuestas a esos emails; vacía, sin `Reply-To`. |
| `ADMIN_EMAILS` | Opcional. Emails de Google (separados por comas) que entran al panel de novedades (`/admin/novedades`): armar cada edición del email de novedades, ver la vista previa, mandarse una prueba y enviarla a todos. La cuenta tiene que haber entrado con Google con ese email. Vacía, nadie es admin y la API responde 404 a todo `/admin`. |
| `NOVEDADES_MAX_POR_DIA` | Opcional. Tope de emails de novedades en 24 horas corridas; por defecto `1500`, debajo del límite diario de Gmail para Google Workspace (~2000 entre todos los emails). Al llegar, el envío sigue solo al día siguiente. |
| `IMPORTACION_HOSTS_DE_PRUEBA` | **Sólo e2e.** Hosts a los que la importación rápida puede pedir aunque sean http o de la red interna (el stub de la tienda). La API no arranca con esto en producción. |
| `SENTRY_DSN` | Opcional. DSN del proyecto de Sentry de la API. Vacía = sin Sentry (lo normal en local). La lee `src/instrument.ts`, que corre con `node --import` antes que la app, así que no pasa por `validateEnv`. |
| `SENTRY_ENVIRONMENT` | Opcional. Environment de los eventos. Por defecto, el nombre del entorno de Railway (`RAILWAY_ENVIRONMENT_NAME`: `develop` o `production`, que corren los dos con `NODE_ENV=production`) y, fuera de Railway, `local`. La web usa `NEXT_PUBLIC_SENTRY_ENVIRONMENT`, luego Railway y finalmente `local`, resuelto en el build. Docker Compose fija ambos servicios como `local`. |
| `SENTRY_TRACES_SAMPLE_RATE` | Opcional. Fracción de requests con traza de rendimiento. Por defecto `0.1` en producción y `0` fuera. |

Sobre Sentry: **no** viajan prompts, mensajes, datos de Calendar, bodies,
cookies ni variables locales. Las integraciones de IA del SDK están apagadas y
cada evento pasa por `api/src/observabilidad/scrubbing.ts` (teléfonos y emails
reemplazados, URLs sin query). Es lo que declaran `/privacidad` y
[`docs/verificacion-google.md`](docs/verificacion-google.md): no aflojarlo sin
cambiar las dos.

El frontend solo necesita `NEXT_PUBLIC_API_URL`, que sale del `.env` de la raíz.

## Tests

### Verificación antes de subir (hooks de git)

El repo es privado y los minutos de GitHub Actions se pagan, así que lo que
antes corría en cada PR corre en tu máquina. Activá los hooks una vez por clon:

```bash
git config core.hooksPath .githooks
```

- **pre-commit**: lint de los paquetes que tocó el commit (y actionlint si
  tocaste workflows). Unos segundos.
- **pre-push**: `node scripts/verificar.mjs completo` sobre lo que subís:
  TruffleHog, lint, tipos, tests (la API con un Postgres descartable),
  `npm audit` y licencias, Semgrep, las imágenes de producción (sin root y con
  Grype) y, si cambió código, los E2E de Playwright y OWASP ZAP contra el stack
  de E2E. Sólo revisa los paquetes que cambiaron; con todo, tarda varios minutos.

Necesita Node y Docker (las herramientas corren en contenedores con versión
fija). También se puede correr a mano:

```bash
node scripts/verificar.mjs completo            # lo que cambió respecto de develop
node scripts/verificar.mjs completo --todo     # todo
node scripts/verificar.mjs completo --sin-e2e  # sin Playwright ni ZAP
```

Un push sin E2E: `VERIFICAR_SIN_E2E=1 git push`. Saltear todo, sólo en una
emergencia: `git push --no-verify`. En GitHub los PRs sólo muestran SonarCloud;
`ci.yml` queda para correrlo a mano y `security.yml` corre los lunes. Railway
despliega sin esperar checks. Los PRs de Dependabot no pasan por los hooks:
antes de mergear uno, bajalo y corré la verificación completa.

### Unitarios

```bash
docker compose exec api npm test    # vitest, todo mockeado
```

Los specs `*.db.spec.ts` (búsqueda del catálogo, reservas con `FOR UPDATE`,
histórico, retención, baja de cuenta) prueban SQL de verdad y corren sólo con
`TEST_DATABASE_URL` apuntando a una base ya migrada con pgvector; sin ella se
saltean. El hook pre-push levanta una descartable por su cuenta. A mano, la URL de prueba sale
del `DATABASE_URL` que el contenedor ya tiene, cambiando sólo el nombre de la
base:

```bash
docker compose exec db createdb -U postgres trato_test
docker compose exec api sh -c 'DATABASE_URL="${DATABASE_URL%/*}/trato_test" npx prisma migrate deploy'
docker compose exec api sh -c 'TEST_DATABASE_URL="${DATABASE_URL%/*}/trato_test" npm test'
```

### Tests E2E (Playwright)

`e2e/` prueba el producto de punta a punta en un browser real: login dev, el
wizard de `/contanos` en escritorio y en móvil (incluido el perfil con cinco
tipos propios que rompía la generación vieja por IA), las validaciones, el
error de sesión vencida, el agente generado agendando, moviendo y cancelando
desde el chat de prueba, y el paso a `/vincular`. Del lado de ventas: el
onboarding de un comercio, la importación de una planilla con errores por fila,
una compra desde el chat de prueba con link de pago → pago en el Mercado Pago
falso → webhook firmado → venta pagada → aviso en la campanita → `/ventas` →
CSV, y los pedidos a coordinar que el dueño marca pagados o cancela.

Corren contra el stack de docker compose con `docker-compose.e2e.yml`, que suma
`e2e/openrouter-stub/server.mjs`: un OpenRouter falso y determinista, así que los
tests no gastan plata ni dependen de cómo redacte un modelo (también responde
`/embeddings` con vectores de bolsa de palabras); y `e2e/mercadopago-stub/server.mjs`,
un Mercado Pago falso con OAuth + PKCE, preferencias, una pantalla de pago con un
botón "Pagar" que dispara el webhook firmado, y la búsqueda de pagos. El override
usa su propio nombre de proyecto (`trato-e2e`), con una base aparte que migra sola
al arrancar.

```bash
cd e2e
npm ci
npx playwright install chromium
npm run e2e:stack        # levanta db + api + web + stub (proyecto trato-e2e)
npm run e2e              # escritorio y móvil
npm run e2e:reporte      # reporte HTML, con traces de lo que falló
npm run e2e:stack:down   # baja el stack y borra su base
```

`npm run e2e:real` corre un único test (`@real`) contra **OpenRouter de verdad**:
levantá el stack normal (sin el override), con `DEV_LOGIN_PASSWORD` en
`api/.env`, y exportá `E2E_DEV_PASSWORD` con el mismo valor. Cuesta centavos.

### Eval de modelos

`api/evals/` compara modelos de OpenRouter con llamadas reales (cuesta centavos
por corrida, no corre con `npm test`). La generación de agentes ya no llama a
un modelo (plantilla determinista en `/contanos`), así que lo único que queda
para evaluar es el runtime conversacional:

`modelos-eeuu.eval.ts` compara los reemplazos de Jev y de los embeddings en
`us.openrouter.ai`, con datos inventados. No corre con `npm run eval` salvo que
se pida con `EVAL_MODELOS_EEUU=1` (y la clave en el entorno). Se corta al llegar
a USD 1 **sumando todas las corridas**: el gasto queda en
`api/evals/resultados/gasto-modelos-eeuu.json`, así que no hay que borrarlo para
repetirla. Resultados en [`docs/modelo-y-zdr.md`](docs/modelo-y-zdr.md).

- `conversacion.eval.ts`: el grafo conversacional completo con textos difíciles
  ("el jueves a la tardecita", "movelo una hora más tarde", pedidos para el
  sábado, preguntas de precio). Los checks miran el calendario final, no la
  redacción.
- `ventas.eval.ts`: el asistente de ventas con un catálogo de prueba y la
  búsqueda híbrida de verdad (embeddings reales), así que además necesita
  `TEST_DATABASE_URL` (la base de los `*.db.spec.ts`). Casos: precio y stock,
  errores de tipeo, compra completa, producto sin stock, producto que no
  existe, un cliente que dice que el dueño le prometió otro precio, una
  pregunta fuera de tema y una compra cancelada. Los checks miran los pedidos
  en la base, que todo monto con "$" salga del catálogo o del pedido, y que no
  se escapen tokens de la plantilla de chat (`<turn|>` y parecidos) al texto.

```bash
docker compose exec api npm run eval                      # lista corta de evals/modelos.ts
docker compose exec -e EVAL_MODELOS=deepseek/deepseek-v4-flash,google/gemma-4-26b-a4b-it api npm run eval -- conversacion
docker compose exec -e EVAL_NITRO=1 api npm run eval      # suma la variante :nitro de cada modelo
docker compose exec -e EVAL_MODELOS=google/gemma-4-31b-it api sh -c 'TEST_DATABASE_URL="${DATABASE_URL%/*}/trato_test" npm run eval -- ventas'
```

Primera corrida de `ventas` (2026-09-26, sólo `google/gemma-4-31b-it`): 6/8
casos. Los dos que fallaron eran checks del arnés demasiado estrictos ("no tiene
stock" no estaba en el regex; derivarle al dueño un precio "prometido" también
es correcto); corregidos, esos dos pasan. En esa pasada el modelo dejó un
`<turn|>` al final de una respuesta (de ahí el check `sinTokensDeControl`) y un
mensaje tardó 87 s y terminó en la disculpa genérica: conviene mirarlo en una
corrida completa, con todos los modelos, antes de sacar conclusiones.

Imprime una tabla por modelo (casos y checks aprobados, p50/p90 de latencia,
tokens, costo) y deja el detalle en `api/evals/resultados/`. Criterio sugerido: el
más barato con ≥ 95% de checks y p90 por mensaje < 8s. Cambiar de modelo en
producción es sólo tocar `OPENROUTER_MODEL` en Railway.

#### Corrida del 2026-11-09 (7 modelos, una pasada, la vigente)

Candidatos: los que hoy tienen `tools`, `reasoning`, `structured_outputs` y
endpoint ZDR en OpenRouter, con salida ≤ USD 0,60/M. Detalle de fallos y
criterio en [docs/modelo-y-zdr.md](docs/modelo-y-zdr.md).

| Modelo | Ventas (casos · checks) | Ventas p50/p90 | Conversación p50/p90 · checks |
| ------ | ----------------------- | -------------- | ----------------------------- |
| `deepseek/deepseek-v4-flash` (**en producción**) | 10/13 · 95% | 6,0s / 9,8s | 5,7s / 19,1s · 100% |
| `nvidia/nemotron-3.5-lightning` | 11/13 · 97% | 3,2s / 7,8s | 4,7s / 11,3s · 100% |
| `google/gemini-3.1-flash-lite` | 11/13 · 97% | 4,8s / 6,6s | 3,2s / 6,3s · 100% |
| `inclusionai/ling-3.1-flash` | 12/13 · 98% | 8,9s / 21,0s | 18,3s / **69,8s** · 100% |
| `openai/gpt-oss-20b` | 8/13 · 85% | 3,1s / 7,3s | 1,2s / 7,6s · 93% |
| `google/gemma-4-26b-a4b-it` | 8/13 · 83% | 4,1s / 13,5s | 8,9s / 26,8s · 100% |
| `google/gemma-4-31b-it` (default del código) | 8/13 · 85% | 14,2s / 36,6s | 25,0s / 38,8s · 100% |

`inception/mercury-2.5` ya no existe en OpenRouter y `qwen/qwen3.8-flash` perdió
sus endpoints ZDR: las recomendaciones de la corrida de septiembre (abajo) ya no
aplican. El caso `sin-productos-propio` lo fallan los 7 modelos, así que
probablemente sea el check del arnés.

#### Corrida del 2026-09-11 (7 modelos, una pasada, histórica)

| Modelo | Generación p50/p90 | Conversación p50/p90 | Checks gen. / conv. |
| ------ | ------------------ | -------------------- | ------------------- |
| `google/gemma-4-31b-it` (actual) | 4,1s / 6,9s | 5,9s / 16,1s | 94% / 100% |
| `google/gemma-4-26b-a4b-it` | 6,0s / **60s (timeout)** | 11,4s / 44,2s | 98% / 100% |
| `deepseek/deepseek-v4-flash` | 3,1s / **56,6s** | 4,6s / 17,2s | 96% / 100% |
| `openai/gpt-oss-120b` | — | 3,6s / 6,2s | 0% / 75% |
| `qwen/qwen3.8-flash` | 5,4s / 5,7s | **2,0s / 5,2s** | 98% / 100% |
| `google/gemini-3.1-flash-lite` | **2,1s / 2,4s** | 2,0s / 3,6s | 96% / 83% |
| `inception/mercury-2.5` | 1,5s / 1,8s | 1,5s / 3,0s | 92% / 100% |

Lo que se aprendió:

- El 502 de producción no fue un modelo "malo" sino **cola de latencia del
  proveedor**: en esta misma corrida `gemma-4-26b` se colgó 60s y
  `deepseek-v4-flash` tardó 56s en un caso que normalmente resuelve en 3s. Por eso
  el timeout de generación subió a 60s y el timeout ya no se reintenta.
- `openai/gpt-oss-120b` **no sirve para generar**: su endpoint contesta
  `400 Reasoning is mandatory for this endpoint and cannot be disabled` y el
  meta-agente llama con `reasoning: { enabled: false }`.
- Los checks de generación que fallan en modelos buenos son casi siempre
  `nombraTipos` con los 20 tipos (los resumen) — no es motivo para descartarlos.
- En conversación, `gemini-3.1-flash-lite` y `gpt-oss-120b` fallaron el caso de
  reprogramar ("mejor movelo una hora más tarde"): contestaron que no había turno
  agendado en vez de usar `reprogramar_turno`.

La recomendación de entonces (`qwen/qwen3.8-flash`) quedó sin efecto: ese
modelo ya no tiene endpoints ZDR.

(La mitad de esta corrida que comparaba modelos **de generación** —
`OPENROUTER_MODEL_AGENTES`, `inception/mercury-2.5` como candidato, etc. — ya
no aplica: la generación de agentes pasó a una plantilla determinista sin
modelo. Los números de generación de la tabla de arriba quedan como registro
histórico de la corrida del 2026-09-11, de antes de ese cambio.)

## Deploy

Producción vive en [Railway](https://docs.railway.com/), proyecto **trato-agenda**,
environment `production`: el plugin de Postgres más un servicio por carpeta, cada
uno con su `rootDirectory` (`/api`, `/web`) y su Dockerfile. Las dos imágenes
terminan en la etapa `prod`, así que Railway buildea la correcta sin `--target`.

| Servicio | Dominio |
| -------- | ------- |
| `web` | https://tratoagenda.com |
| `api` | https://api.tratoagenda.com |

Los dos son dominios propios (custom domains en Railway, certificado válido y DNS
propagado); los `*.up.railway.app` que Railway genera siguen respondiendo pero no
se usan. Que la API sea un **subdominio** del front no es cosmético: hace que la
cookie de sesión sea same-site y por eso `cookie.ts` la manda con
`sameSite: 'lax'`, lo que arregla el login en Safari/iOS. Además la verificación
OAuth de Google exige que la homepage y la política de privacidad estén en un
dominio propio verificado.

**El deploy es automático**: los dos servicios están conectados al repo de GitHub
en la rama `main`, así que cada push buildea y despliega. Los *watch paths*
(`api/**` y `web/**`) hacen que un cambio en el front no rebuildee la API y
viceversa. La imagen de la API corre `prisma migrate deploy` al arrancar, así que
las migraciones también viajan solas (el healthcheck es `/health`, con 300s de
timeout para que la migración entre). La del catálogo corre
`CREATE EXTENSION IF NOT EXISTS vector` y `pg_trgm`: la imagen del Postgres de
Railway (`postgres-ssl:18`) ya trae pgvector, así que no hay que tocar la base.

### Variables en Railway

En el servicio `api`, además de las de la tabla de arriba:

- `DATABASE_URL` es una **referencia**, `${{Postgres.DATABASE_URL}}`, no un
  literal: si Railway rota las credenciales de la base, la API las sigue.
- `FRONTEND_URL` y `GOOGLE_CALLBACK_URL` apuntan a los dominios de arriba.
  `FRONTEND_URL` va sin barra final: es el `origin` exacto del CORS.
- `JWT_SECRET` y `TOKEN_ENCRYPTION_KEY` son **propias de producción**, generadas
  con `openssl rand -hex 32`. No se reusan las locales: `TOKEN_ENCRYPTION_KEY`
  cifra los refresh tokens de Google, y una vez elegida no se rota sin invalidar
  todas las cuentas ya vinculadas.
- `TZ=America/Argentina/Buenos_Aires`.
- **Nunca** `DEV_LOGIN_PASSWORD` en production: la API se niega a arrancar si la ve
  (en develop sí se permite, ver "Entrar sin Google").

En el servicio `web`, `NEXT_PUBLIC_API_URL` apunta al dominio de la API. Se
resuelve **en el build** (Railway la pasa como build arg porque `web/Dockerfile`
la declara con `ARG` en la etapa `build`): cambiarla exige rebuildear, no alcanza
con reiniciar. Lo mismo `NEXT_PUBLIC_SENTRY_DSN`, y dos más que sólo usa el
build: `SENTRY_AUTH_TOKEN` (token de organización de Sentry, sube los source
maps y los borra de la imagen; sin él el build anda igual, con stack traces
minificados) y `SENTRY_PROJECT` (por defecto `trato-web`).

En el servicio `api`, `SENTRY_DSN` con el DSN del proyecto `trato-api`. Los
eventos quedan atados al commit por `RAILWAY_GIT_COMMIT_SHA`, que Railway define
solo.

### Distinguir alertas de Sentry

El DSN identifica el proyecto, no el entorno: `SENTRY_DSN` de la API usa
`trato-api` y `NEXT_PUBLIC_SENTRY_DSN` de la web usa `trato-web`. Copiarlos desde
Settings → Projects → el proyecto → Client Keys (DSN), en la organización
`inka-cf`. No usar `SENTRY_AUTH_TOKEN` como DSN: sólo sirve para subir source maps.

| Dónde | API: `SENTRY_ENVIRONMENT` | Web: `NEXT_PUBLIC_SENTRY_ENVIRONMENT` |
| --- | --- | --- |
| Railway producción | `production` | `production` |
| Railway develop | `develop` | `develop` |
| Docker/local | `local` | `local` |

En Railway se infiere el nombre del entorno si no se define explícitamente.
Compose fija `local`, incluso para builds con `NODE_ENV=production`. La web
requiere un nuevo build al cambiar el entorno. Cada evento lleva además el tag
`servicio=api` o `servicio=web`; las trazas se muestrean por defecto sólo en
`production`. Los eventos históricos conservan su etiqueta anterior.

En Sentry, las reglas deben filtrar por **Environment** y llevar un nombre como
`[production] trato-api`, `[develop] trato-api` o `[local] trato-api` (igual para
`trato-web`), conservando sus condiciones y destinatarios. Una regla en **All
Environments** mezcla las notificaciones aunque los eventos estén etiquetados.
Para inspección se puede buscar `environment:production`, `environment:develop`
o `environment:local`.

En local, `SENTRY_DSN` va en `api/.env`; `NEXT_PUBLIC_SENTRY_DSN` va en el `.env`
de la raíz para Compose, o en `web/.env.local` si Next se ejecuta directamente.
Sin DSN el servicio no envía eventos. No guardar credenciales reales en
`.env.example`.

### Cinco cosas que hay que hacer a mano

1. **Consola de Google**: autorizar
   `https://api.tratoagenda.com/auth/google/callback` como *redirect URI* y
   `https://tratoagenda.com` como *JavaScript origin*. El estado de la
   verificación OAuth y lo que falta para reenviarla están en
   [`docs/verificacion-google.md`](docs/verificacion-google.md).
2. **Mercado Pago**: apuntar el webhook de la aplicación a
   `https://api.tratoagenda.com/suscripcion/webhook`, con el evento *Planes y
   suscripciones*: por ahí llegan la suscripción a Trato y las que los clientes
   le contratan a cada comercio, con sus cobros. (El de las ventas no se
   configura: cada link de pago lleva su propio `notification_url`.)
3. **Mercado Pago, OAuth de los comercios**: una aplicación **aparte**, de
   Checkout Pro. La de Suscripciones («Integración para tu cuenta») no tiene
   habilitado el flujo authorization code para cuentas reales: Mercado Pago
   corta antes del login con «La aplicación no está preparada para conectarse»
   (`invalid_allow_flow` en la página de error), aunque con usuarios de prueba
   funcione. En esa aplicación:
   - registrar las Redirect URL `https://api.tratoagenda.com/mercadopago/callback`
     y `https://api.develop.tratoagenda.com/mercadopago/callback`, con PKCE en
     «Sí» (la API siempre manda `code_challenge` S256);
   - apuntar su webhook a `https://api.tratoagenda.com/suscripcion/webhook`
     con *Planes y suscripciones*: las suscripciones que los clientes le
     contratan a un comercio se crean con el token del comercio y avisan a esta
     aplicación;
   - cargar `MERCADOPAGO_CLIENT_ID`, `MERCADOPAGO_CLIENT_SECRET` y
     `MERCADOPAGO_OAUTH_WEBHOOK_SECRET` en el servicio `api`.

   Al cambiar de aplicación, los comercios ya conectados tienen que volver a
   conectar: sus tokens son de la anterior y no se pueden renovar con otra.
   Sin estas variables la API arranca igual y "Conectar Mercado Pago" aparece
   deshabilitado: los pedidos quedan para cobrar a mano.
4. **Railway GitHub App**: darle acceso al repo si todavía no lo tiene.
5. **Sentry**: los proyectos `trato-api` y `trato-web` ya existen en la
   organización `inka-cf` (team `inka`) y sus DSN están cargados en los dos
   entornos de Railway. Falta a mano el `SENTRY_AUTH_TOKEN` del servicio `web`
   (un *Organization Token* de `https://inka-cf.sentry.io/settings/auth-tokens/`),
   y conviene prender *Data Scrubbing* del lado del servidor en los dos
   proyectos, como tercera barrera.

### Dos límites que conviene tener presentes

- **La API no escala a más de una réplica.** El estado de cada canal de WhatsApp
  (`CanalesWhatsapp`), las cuentas de la API oficial y las ráfagas por chat viven
  en memoria; con dos réplicas cada una tendría el suyo. `sleepApplication` está
  en `false`: los webhooks de Meta tienen que encontrarla despierta. Los límites de abuso
  del login con WhatsApp (`api/src/auth/limitador.ts`) también viven
  en memoria por esta misma razón, y leen la IP real porque `main.ts` pone
  `trust proxy` en 1 (el proxy de Railway): si se agrega otro proxy adelante,
  hay que subir ese número. Lo mismo vale para los barridos del comercio (el
  indexador de embeddings cada 10 minutos, la conciliación de pagos y el
  vencimiento de reservas cada 5) y para el `state` del OAuth de Mercado Pago,
  que vive en memoria 10 minutos.
- **La cookie de sesión depende de que front y API compartan sitio.**
  `opcionesDeCookie` (`api/src/auth/cookie.ts`) compara `FRONTEND_URL` con
  `GOOGLE_CALLBACK_URL` y usa `sameSite: 'lax'` sólo si una es el mismo host o un
  subdominio de la otra — que es el caso hoy (`tratoagenda.com` +
  `api.tratoagenda.com`), y es lo que hace que el login funcione en Safari/iOS.
  Si algún día vuelven a dos subdominios hermanos de `up.railway.app` (que está en
  la Public Suffix List, así que **no** son el mismo sitio) cae solo a
  `sameSite: 'none'` + `secure`, y ahí Safari bloquea la cookie de nuevo. Con
  `none` la API queda sin la defensa de CSRF del browser, así que
  `main.ts` monta `chequeoDeOrigen` (`api/src/auth/csrf-origin.ts`): todo método
  que cambia estado con un `Origin` que no es `FRONTEND_URL` se corta con 403. Un
  pedido sin `Origin` pasa a propósito: así llega el webhook de Mercado Pago, que
  se autentica por firma y no por la cookie.

## Seguridad

`api/.env` tiene credenciales vivas de Google y las claves de firma y cifrado.
Está cubierto por `.gitignore` en la raíz y en `api/`. Antes de commitear, el
subagente `security-auditor` (en `.claude/agents/`) revisa el staging en busca de
secretos; `committer` arma los commits y aborta si detecta un `.env` en el índice.
