# Seguridad: scan del 2026-09-26 y controles automáticos

Qué se revisó, qué se encontró, qué se arregló y qué queda pendiente. Los
controles que corren solos están en `scripts/verificar.mjs` (hooks de git),
`.github/workflows/security.yml` y `.github/dependabot.yml`.

## Qué se revisó

- **Dependencias**: `npm audit` de `api/`, `web/` y `e2e/` (producción y desarrollo).
- **Secretos**: el historial completo de git, buscando archivos `.env`, claves
  privadas y patrones de credenciales (Google, OpenRouter, Mercado Pago, GitHub,
  AWS). No apareció ninguno: sólo `.env.example`, que no tiene valores reales.
- **Código de la API**: autenticación (JWT en cookie, scrypt, códigos de
  acceso), CSRF (`csrf-origin.ts`), cookies, cifrado del refresh token
  (AES-256-GCM), firma del webhook de Mercado Pago, validación de entorno,
  autorización por dueño en `/calendar/eventos/:id` (IDOR), SQL crudo.
- **Web**: sinks de XSS (`dangerouslySetInnerHTML`, `eval`), cabeceras HTTP.
- **Contenedores**: `api/Dockerfile` y `web/Dockerfile`.

## Hallazgos y estado

| # | Severidad | Hallazgo | Estado |
|---|-----------|----------|--------|
| 1 | Alta | `undici` 6.20.1 (vía `openai` y `@nestjs/mau`): 15 avisos, entre ellos request smuggling, CRLF injection y DoS por WebSocket. | **Arreglado**: override a `^6.29.0`. |
| 2 | Alta | `multer` ≤ 2.2.0 (vía `@nestjs/platform-express`): DoS con nombres de campo armados y fuga de descriptores. | **Arreglado**: `@nestjs/platform-express` 12.1.0 → `multer` 2.4.0. |
| 3 | Alta | `mysql2` 3.15.3 y `deepmerge-ts` 7.1.5 (vía `prisma`): downgrade de auth a texto plano; stack exhaustion. La API usa Postgres, pero viajan en la imagen. | **Arreglado**: overrides a `mysql2 ^3.24.4` y `deepmerge-ts ^8.0.2`. `prisma generate`/`validate` y los 384 tests pasan. |
| 4 | Alta (dev) | `tmp` 0.0.33 (vía `@nestjs/mau` → `inquirer`): path traversal. | **Arreglado**: override a `^0.2.6`. |
| 5 | Media | Las imágenes de producción corrían como `root` y traían npm, corepack y yarn (con `tar`, `brace-expansion` e `ip-address` vulnerables adentro), que el runtime no usa. | **Arreglado**: `USER node`; el código queda de root (sólo lectura) y en la web sólo `.next` es escribible (cache de `next/image`). Se borran npm/npx/corepack/yarn y se hace `apk upgrade`; la API corre `prisma` directo desde `node_modules/.bin`. CI verifica que la imagen no sea root y Grype la escanea. |
| 6 | Media | La web no mandaba `X-Frame-Options` ni `frame-ancestors`: `/cuenta` (borrar la cuenta) y `/vincular` se podían embeber en un iframe (clickjacking). | **Arreglado**: cabeceras en `web/next.config.ts` (más `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS) y `poweredByHeader: false`. |
| 7 | Baja | La API no mandaba cabeceras de seguridad y anunciaba `X-Powered-By: Express`. | **Arreglado**: `api/src/security-headers.ts` (`nosniff`, `DENY`, CSP `default-src 'none'`, `no-referrer`) y `x-powered-by` apagado. |
| 8 | Media | Cambiar la contraseña (o recuperarla por código) **no invalida las sesiones abiertas**: un JWT robado sigue valiendo hasta 7 días aunque el dueño ya haya cambiado la clave. | **Arreglado** (2026-11-02, LAU-73): `User.sesionVersion` viaja en el JWT (`sv`) y `AuthService.usuarioDeSesion` lo compara en `JwtStrategy.validate` y al conectar Google. Lo suben `POST /auth/password` (que reemite la cookie de quien la cambió), la recuperación por código y `/auth/logout`, que cierra las sesiones en todos los dispositivos y sólo si la que lo pide sigue vigente. Las sesiones previas, sin `sv`, cuentan como versión 0 hasta el primer cambio. Tests en `api/src/auth/sesion-version.spec.ts`. |
| 9 | Baja | El webhook de Mercado Pago verifica la firma pero no la antigüedad de `ts`, así que una notificación firmada se puede reenviar. | **Aceptado por ahora**: el handler ignora el cuerpo y vuelve a leer el preapproval de la API de MP, así que un replay no cambia nada. Si se quiere cerrar, rechazar `ts` con más de ~5 minutos. |
| 10 | Info | Sin CSP completa en la web (sólo `frame-ancestors`). | **Pendiente**: una CSP con nonces en Next 16 necesita `proxy.ts`; ver la doc de Next en `web/node_modules/next/dist/docs/` antes de encararlo. |
| 11 | Info | `npx tsc --noEmit -p tsconfig.json` en `api/` falla en dos specs (`turnos-del-dueno.spec.ts`, `test/app.e2e-spec.ts`). No afecta al build (`tsconfig.build.json`) ni a vitest. | **Pendiente**: CI chequea tipos con `tsconfig.build.json`. |
| 12 | Media | Sentry v11 junta por defecto bodies, cookies, query strings, variables locales de cada frame y las entradas/salidas de los modelos: con la configuración por defecto, un error del grafo habría mandado la conversación del cliente a un tercero. | **Arreglado al integrarlo**: `dataCollection` todo apagado, integraciones de IA fuera (`api/src/instrument.ts`) y `limpiarEvento`/`limpiarSpan`/`limpiarBreadcrumb` (`api/src/observabilidad/scrubbing.ts`, con tests) como segunda barrera. Revisar esto en cada major del SDK. |
| 13 | Alta | `brace-expansion` (2026-10-05, GHSA-q2hr-2g5m-vwhr, GHSA-qhr7-859c-m2p7, GHSA-6j4f-fj2g-mc7p): DoS por expansión cuadrática y recursión. En la API llega a producción vía `@sentry/nestjs` → `glob` → `minimatch`, y por eso también lo marcaba Grype en la imagen. | **Arreglado**: `npm audit fix --package-lock-only` en `api/` (5.0.12) y `web/` (1.1.21 / 5.0.12), sin tocar dependencias directas. |
| 14 | Alta (dev) | `braces` (2026-10-05, GHSA-vfj7-8cjw-p6xm): stack exhaustion con patrones muy anidados, en **todas** las versiones. En la web llega sólo por el lint (`eslint-config-next` → `@next/eslint-plugin-next` → `fast-glob` → `micromatch`), sobre archivos propios, y no viaja en la imagen (Grype web pasa). | **Exceptuado hasta el parche**: entrada en `.github/npm-audit-excepciones.json` (revisar el 2026-11-05). `npm audit fix --force` no sirve: baja `eslint-config-next` a 14. La excepción vence sola cuando npm puede arreglarlo, y ahí alcanza con `npm audit fix --package-lock-only` en `web/` y borrar la entrada. |
| 15 | Crítica | `proxy-addr` (GHSA-jqcg-44mw-7w3h): IP spoofing con direcciones IPv4 mapeadas en IPv6 dentro de una subred de confianza. Llega a la API por Express, que lo usa para `req.ip` con `trust proxy` (`main.ts`), y de `req.ip` dependen los límites por IP del alta y del login. Con él, `sharp` (GHSA-wq5f-xc86-pv6w, librsvg) y `source-map-js` (GHSA-68fv-2mgg-jv7q, DoS) en `api/` y `web/`. | **Arreglado** (2026-10-07): `npm audit fix --package-lock-only` en `api/` y `web/` (`proxy-addr` 2.0.8, `sharp` 0.35.5, `source-map-js` 1.2.2), sin tocar dependencias directas. |
| 16 | Alta | `zlib` 1.3.2-r0 en las dos imágenes (CVE-2026-85091, arreglado en 1.3.2-r1). El `RUN apk upgrade` de la etapa `prod` salía del cache de BuildKit, que lo reusa mientras no cambien la imagen base ni el comando: los paquetes del sistema quedaban congelados en el primer build. | **Arreglado en CI** (2026-10-07): el build que escanea Grype pasa `no-cache-filters: sistema` (la etapa de los dos Dockerfiles que hace `apk upgrade`; hasta el 2026-12-27 era `prod`), así que corre siempre. **Pendiente en Railway**: su build también cachea capas; si una imagen desplegada queda vieja, redeployar sin cache. |
| 17 | Media | La única recuperación de acceso de una cuenta de WhatsApp era un código al chat propio por la sesión de Baileys: con WhatsApp desconectado o el número perdido, el titular quedaba afuera (LAU-109). | **Arreglado** (2026-11-25, LAU-109): email de recuperación verificado (`User.emailRecuperacion`, `api/src/auth/email-recuperacion.service.ts`), enviado por SMTP con TLS (Gmail de Google Workspace, `api/src/email/`). Sólo se guarda después de escribir el código que llegó ahí (hash SHA-256, 10 minutos, 5 intentos, límites por cuenta). Sumarlo o cambiarlo exige la contraseña actual, se avisa a la dirección anterior y cada cambio o recuperación de contraseña se avisa al email. `POST /auth/whatsapp/codigo` manda el mismo código por los dos canales y sigue contestando 202 exista o no la cuenta. El login con número y contraseña no toca la sesión de Baileys. Sin `SMTP_USER`/`SMTP_PASS` el comportamiento queda como antes. |
| 18 | Crítica | `cross-spawn` (GHSA-ghv9-86vm-4v8m): inyección de comandos en Windows al ejecutar archivos batch. En la API llega por la CLI de Prisma, que viaja en la imagen (Linux, donde no aplica), y en la web sólo por ESLint. Con él, `glob` (GHSA-qxr8-q827-836c, moderada), que llega por `@sentry/bundler-plugins`. | **Arreglado** (2026-12-01): `cross-spawn` 7.1.2 y `glob` 14.0.7 (con sus dependencias) en los lockfiles de `api/` y `web/`, sin tocar dependencias directas ni overrides. No se usó `npm audit fix`: pasaba Sentry de 11.1 a 11.21, que hay que revisar aparte por las reglas de privacidad, y en Windows quitaba del lockfile de la web entradas de `@emnapi`. Los lockfiles se validaron con `npm ci` en Linux. |
| 19 | Media | El email de novedades necesita que alguien arme y mande cada edición a todas las cuentas: un acceso de administrador nuevo, un endpoint público de imágenes y un envío masivo que puede quemar el cupo diario de Gmail o mandarle dos veces lo mismo a alguien. | **Controlado** (2026-12-07): el panel (`api/src/admin/`) exige sesión y que el email esté en `ADMIN_EMAILS` **y** que la cuenta haya entrado con Google (`googleId`), así que no alcanza con registrar ese email por otro medio; a cualquier otro le responde 404, no 403. El contenido se valida en la API (largos, 1 a 8 novedades, links sólo https, capturas sólo del endpoint propio) y la plantilla escapa todo. La única excepción a https son las URLs propias (capturas y baja) fuera de producción, porque en local y e2e la API y la web corren sin TLS; con `NODE_ENV=production` (develop y production de Railway) no hay excepción. Las capturas pasan por `procesarImagen` (JPEG re-codificado, sin metadatos) y se sirven en `GET /novedades/imagenes/:id`, público porque lo cargan los clientes de correo, con ids cuid imposibles de adivinar. El envío va en segundo plano con una fila por cuenta y edición (`@@unique`), así que reiniciar la API no duplica; respeta `NOVEDADES_MAX_POR_DIA`, saltea a quien se dio de baja en el medio, se puede cancelar y manda `List-Unsubscribe` de un clic (RFC 8058). Sólo llega al email de Google de cada cuenta y al de los miembros de equipo que ya eligieron su contraseña (2026-12-11), nunca al de recuperación ni a una invitación sin aceptar; cada miembro tiene su propio link de baja (`m_<id>.<firma>`, firmado con otro prefijo, así la firma de uno no sirve para el otro) y no se le manda a un miembro con el mismo email que una cuenta que ya la recibe. Los logs llevan ids y contadores, nunca direcciones. |

Lo que se revisó y está bien: el CSRF por `Origin` más cookies `httpOnly`/`secure`;
la validación de entorno que rechaza `DEV_LOGIN_PASSWORD` en producción (sólo
la admite el entorno develop de Railway, por `RAILWAY_ENVIRONMENT_NAME`); el
refresh token cifrado con GCM e IV aleatorio; scrypt con `timingSafeEqual` y
hash falso para no delatar números; `ValidationPipe` con `whitelist`; los
eventos locales se buscan siempre por `userId` antes de editar o borrar; el
SQL crudo (búsqueda del catálogo, reservas, histórico) va siempre por
`$queryRaw`/`$executeRaw` con template tags, que parametrizan, y nunca por las
variantes `Unsafe`; no hay `dangerouslySetInnerHTML`.

## Módulo de ventas (2026-09-26)

Lo que agrega superficie nueva y cómo está cubierto:

- **Webhook de pagos de ventas** (`POST /ventas/webhook`, sin guard como
  `/suscripcion/webhook`): verifica `x-signature` con `firmaDeWebhookValida`,
  ignora el cuerpo y vuelve a pedir el pago a Mercado Pago con el token del
  vendedor dueño de la `Venta`. Sólo la marca pagada si `pagoSaldaVenta`: pago
  aprobado, `external_reference` igual al id de la venta y **mismo monto y
  moneda**. Idempotente por `Venta.mpPaymentId` (único) y siempre responde
  200. Un replay no cambia nada, igual que en el hallazgo 9.
- **Conciliación** cada 5 minutos (`conciliacion.service.ts`): busca los pagos
  por `external_reference` de las ventas con link vigente o vencido hace menos
  de 24 horas y aplica la misma regla. Cubre un webhook perdido o que no pase
  la firma (ver pendiente abajo).
- **OAuth de Mercado Pago** (`GET /mercadopago/conectar` → `/callback`): PKCE
  S256 y `state` aleatorio guardados del lado del servidor por 10 minutos y
  atados a la sesión que empezó la conexión; un callback con otro usuario o un
  `state` desconocido se rechaza. Los tokens se guardan cifrados con
  AES-256-GCM (`encryptToken`), nunca salen del backend ni llegan al modelo, y
  se renuevan solos cuando les quedan menos de 7 días. Un 401 de Mercado Pago
  desconecta la cuenta y avisa al dueño. El cuerpo de error de `/oauth/token`
  no se loguea.
- **El precio nunca sale del modelo**: `crear_pedido` recibe sólo
  `productoId` + `cantidad`; la validación exige que el producto sea del dueño
  y esté activo, y el total lo calcula el código desde la base.
- **Reservas**: se toman en una transacción con `SELECT … FOR UPDATE` sobre los
  productos, así dos pedidos por la última unidad se serializan
  (`ventas.db.spec.ts` lo prueba). Topes para que un cliente no bloquee el
  stock: 2 pedidos pendientes por conversación, 10 renglones, 50 unidades por
  renglón, 30 minutos con link y 24 horas a coordinar.
- **Avisos**: `derivar_consulta` tiene un tope de 1 cada 6 horas por
  conversación y el texto se corta a 300 caracteres; los avisos de stock no se
  repiten mientras haya uno sin leer.
- **Export CSV** (`GET /ventas/export.csv`): las celdas que empiezan con `=`,
  `+`, `-`, `@`, tab o retorno llevan un apóstrofo adelante (CSV injection: el
  nombre del cliente lo escribe cualquiera por WhatsApp), y la respuesta va con
  `Cache-Control: no-store`.
- **Importación**: el límite de cuerpo de 6 MB vale sólo para
  `POST /productos/importar` (el resto sigue con el de Express), con un tope de
  5.000 filas. Los Excel se leen en el navegador con `read-excel-file`, no con
  el paquete `xlsx` de npm (avisos abiertos y sin parches en el registro).
- **Embeddings**: el texto de cada búsqueda es conversación del cliente, así
  que `embeddings.client.ts` manda `POLITICA_DE_PROVEEDOR` (ZDR) igual que el
  resto de las llamadas a OpenRouter.
- **Autorización**: todo lo de `/productos`, `/ventas` y `/notificaciones`
  filtra por el `userId` de la sesión (un id ajeno da 404, no el dato).
- **Datos del cliente en el pedido** (`datos-cliente.rules.ts`, 2026-10-10):
  el comercio elige qué pide (código postal, dirección, provincia, país, email,
  DNI o hasta 5 campos propios). Las etiquetas propias son texto del dueño y
  entran al prompt con `JSON.stringify`; lo que contesta el cliente se valida
  contra esa configuración en el nodo `validacion` (lo que el comercio no pidió
  se descarta, así el modelo no puede guardar otros datos), se recorta a 200
  caracteres y queda en `Venta.datosCliente`. No viaja en los avisos (sólo
  "con envío"/"lo retira"), no se loguea, y en el CSV pasa por `celdaCsv`.
  Lo que el cliente escribió también queda en `Message` y en los checkpoints
  (90 días de inactividad) y puede repetirse en `Conversation.resumen` (12
  meses): las ventanas de retención de siempre, no una nueva.
- **Retención y baja**: las ventas pierden nombre, teléfono y datos del cliente
  (`Venta.datosCliente`) a los 12 meses y los avisos se purgan (leídos a los 90 días, el resto a los 12
  meses); la baja de cuenta se lleva catálogo, ventas, avisos y tokens de
  Mercado Pago por cascada (`cuenta.db.spec.ts`).
- **Mensajes reentregados**: `MensajeRecibido` guarda sólo `(userId, waId)`
  de cada mensaje de cliente atendido, sin teléfono ni contenido, para no
  contestar dos veces una reentrega de WhatsApp (`primeraEntrega`). Se purga a
  los 30 días (`purgarMensajesRecibidos`) y cae con la cuenta por cascada.

Pendiente:

- **Firma de las notificaciones de pagos creados con OAuth**: la documentación
  de Mercado Pago no deja claro si se firman con el secreto de nuestra
  aplicación. Si no, el webhook las descarta por firma inválida y la venta se
  registra igual en la próxima conciliación (hasta 5 minutos de demora).
  Verificarlo con un pago real en sandbox antes de relajar nada.
- El `state` del OAuth vive en memoria: un reinicio de la API en medio de la
  conexión obliga a empezarla de nuevo. Aceptable por la réplica única.
- La baja de cuenta borra los tokens de Mercado Pago pero no revoca la
  autorización del lado de Mercado Pago; `/privacidad` le dice al vendedor que
  la quite desde su cuenta.

## Fotos de productos (2026-10-09, LAU-10)

El dueño sube hasta 4 fotos por producto (2026-11-04: la principal y hasta
tres de detalle) y el asistente de ventas se las manda al cliente
(`enviar_imagen_producto`; con `detalles: true`, las de detalle). Superficie y
cómo está cubierta:

- **Subida** (`PUT /productos/:id/imagen` para la principal, `POST
  /productos/:id/imagenes` y `PUT /productos/:id/imagenes/:imagenId`,
  multipart con `FileInterceptor` de `@nestjs/platform-express`): multer en
  memoria con tope de 2 MB, un solo archivo y ningún otro campo; el producto
  tiene que ser del `userId` de la sesión y la foto, de ese producto (404 si
  no). El chequeo de `Origin` de `main.ts` cubre `POST`, `PUT` y `DELETE`.
- **Validación por contenido, no por nombre**: `formatoPorFirma`
  (`comercio/imagenes.rules.ts`) mira los primeros bytes y sólo deja pasar
  JPEG, PNG y WebP antes de entregarle el archivo a sharp, que sabe leer
  muchos más formatos (SVG, TIFF, PDF…). Después sharp tiene que coincidir con
  esa firma, con `limitInputPixels` de 25 MP contra las bombas de
  descompresión.
- **Nunca se guarda ni se sirve lo que subió el dueño**: se recomprime a JPEG
  de 800 px, ≤ 150 KB y **sin metadatos** (EXIF con GPS, ICC). `GET
  /productos/:id/imagen` y `GET /productos/:id/imagenes/:imagenId` responden
  siempre `image/jpeg` con las cabeceras de seguridad globales (`nosniff`,
  CSP `default-src 'none'`).
- **Tope de almacenamiento**: 4 fotos por producto
  (`MAX_IMAGENES_POR_PRODUCTO`) y 100 fotos por cuenta, contadas en una
  transacción con `SELECT … FOR UPDATE` sobre el `User` y después sobre el
  `Producto` (`imagenes.db.spec.ts` prueba dos subidas simultáneas por el
  último lugar). Tabla aparte (`ImagenProducto`) para que ningún listado lea
  los bytes. Dar de baja el producto borra sus fotos; la baja de cuenta, por
  cascada.
- **El modelo no elige qué bytes salen**: la herramienta recibe sólo un
  `productoId` (y `detalles`, nunca un id de foto); el nodo `catalogo` comprueba que sea un producto activo del
  dueño con foto y deja en el `ToolMessage` un `artifact` con ids y nombre
  (nunca los bytes, que no llegan al checkpoint); los ids de las fotos de
  detalle salen de la base, no del modelo. `WhatsappService` vuelve a leer
  cada foto filtrando por dueño, producto activo y, si es de detalle, su id
  antes de mandarla. Tope de 3 fotos pedidas por respuesta
  (`MAX_IMAGENES_POR_MENSAJE`); las de detalle van solas. Una foto que falla se
  loguea con ids y el texto sale igual.

## Importación rápida de productos (2026-10-21, LAU-31)

Es la primera vez que la API pide URLs que escribe un usuario: el dueño pega
enlaces de Mercado Libre, Tiendamia o su tienda, y la API los lee para armar
productos. Todo vive en `api/src/importacion/` y cualquier salida a la red
pasa por `fetch-seguro.ts`:

- **SSRF**: `revisarUrl` (`ssrf.rules.ts`) sólo acepta https al puerto 443, sin
  usuario ni contraseña, con un nombre (nunca una IP escrita, en ninguna de sus
  formas) que no sea interno (`localhost`, `*.local`, `*.internal`,
  `*.railway.internal`, sin punto). Después del DNS, **todas** las direcciones
  tienen que pasar `ipPermitida`: lista de permitidos (IPv4 fuera de privadas,
  loopback, link-local/metadata, CGNAT, documentación, multicast, reservadas;
  IPv6 sólo global unicast `2000::/3` sin sus rangos reservados), con las IPv4
  escondidas en IPv6 (mapeadas, NAT64, 6to4) desenvueltas. La conexión va a la
  IP ya revisada (`lookup` fijo), así que un DNS que cambia entre la revisión
  y el connect (rebinding) no sirve. Redirecciones a mano, como mucho 3, cada
  una revisada de nuevo.
- **Topes**: 10 s por pedido (también contra el goteo lento), 2 MB de HTML
  contados ya descomprimido (una gzip bomb corta igual), 1 MB de JSON de
  Mercado Libre, 2 MB por foto; sólo los content-types esperados.
- **Listados**: de un listado genérico sólo se siguen enlaces del mismo host,
  como mucho 20 (50 en Mercado Libre, por su API), de a 4. Si la búsqueda de
  la API de Mercado Libre no responde, de la página de la tienda sólo se sacan
  ids de publicación del mismo sitio (`idsDePaginaDeTienda`), que se leen por
  la API: la página no aporta otra URL que se pida.
- **Landings sin datos de producto**: las secciones (`secciones.rules.ts`) se
  leen con el mismo recorrido lineal, y sus fotos pasan por `revisarUrl`. Si no
  hay secciones, la IA (`extraccion-ia.ts`) recibe el texto visible (≤ 30 000
  caracteres) como dato entre `<pagina>`, con `POLITICA_DE_PROVEEDOR`, y
  devuelve JSON con schema estricto: elige fotos por número de una lista armada
  en la API (nunca escribe una URL) y su texto pasa por `textoSeguro` como el
  resto. Una instrucción inyectada en la página como mucho cambia nombres o
  descripciones que el dueño revisa antes de confirmar; no puede hacer pedir
  otras URLs ni poner precios.
- **Uso**: 30 enlaces y 60 productos confirmados por hora por cuenta, una
  extracción a la vez por cuenta y 5 en toda la API (`Limitador`, en memoria:
  alcanza por la réplica única).
- **Confirmar no es un descargador**: la vista previa vuelve firmada (HMAC con
  subclave de `TOKEN_ENCRYPTION_KEY` sobre cuenta, origen, fotos y fecha, 1 h,
  `firma.ts`); `POST /importacion/confirmar` no baja ninguna foto ni guarda un
  origen que no salió de una extracción de esa misma cuenta.
- **Texto ajeno hacia el modelo**: nombre y descripción los escribió un
  tercero y el asistente los lee en cada búsqueda. `textoSeguro`
  (`texto.rules.ts`) los deja en texto plano acotado y saca caracteres
  invisibles y bidi, la frase de "mandar tal cual", los marcadores internos
  (`[producto …]`, y los de mensajes viejos `[variante …]` y `[pedido …]`) y, en las descripciones, los
  montos: `preciosSinRespaldo` acepta cualquier monto de un resultado de
  búsqueda, y un "$ 1" en la descripción respaldaría un precio inventado. El
  dueño revisa y edita todo antes de confirmar.
- **Fotos**: la elegida se baja por la misma descarga segura y pasa por
  `ImagenesService.guardar` (firma de bytes, recompresión sin metadatos, tope
  de 100 por cuenta). En la vista previa el navegador muestra las de la página
  de origen con `referrerPolicy="no-referrer"`.
- **Acceso**: cuenta de ventas (409), chequeado en la API en cada pedido.
  Está en la prueba y en ambos planes.
- **Logs**: sólo el código de error (y, para Mercado Libre, un subcódigo
  como `sin_credenciales+muro`); nunca el host, la ruta, la query, el contenido
  de una página ni la respuesta de la IA.
- **Sólo e2e**: `IMPORTACION_HOSTS_DE_PRUEBA` habilita el stub (http, red de
  compose); `validateEnv` no deja arrancar con eso en producción, y exige
  `MERCADOLIBRE_API_URL` https.
- **CodeQL** puede marcar `js/request-forgery` en `fetch-seguro.ts`: pedir la
  URL del usuario es el objetivo de la función y la guarda es la de arriba
  (cubierta por `ssrf.rules.spec.ts` y `fetch-seguro.spec.ts`, que prueban
  redirecciones a la metadata, DNS mezclado, IPv4 mapeada, gzip bomb y goteo).

## Rendimiento de productos y chats (2026-10-22, LAU-30)

El módulo de performance (`api/src/performance/`, definiciones en
`docs/performance.md`) guarda, por chat de ventas, la etapa, los productos que
vio o pidió y la **provincia** del cliente. La provincia es un dato personal
mientras la fila está atada a la conversación (que tiene el número):

- **Qué se guarda.** Sólo una clave de provincia (`EtapaChat.provincia`) y su
  origen:
  - `dato`: sale del campo provincia o del código postal con letra que dio el cliente en un pedido;
  - `inferida`: sale de la característica de un celular argentino.

  Nunca se guardan el número, la dirección ni el texto del cliente.
- **Dónde se calcula.** `zona.rules.ts` es puro y local: el número no sale a
  ningún servicio, y los logs del registro llevan sólo ids.
- **Retención.** A los 12 meses `RetentionService.desligarPerformance` pone la
  conversación en null. La provincia queda sólo como conteo de la cuenta. Está
  publicado en `/privacidad`.
- **Preguntas de los clientes.** `PreguntasPerformanceService` clasifica cada
  chat una sola vez, cuando queda quieto 48 horas o paga.
  - `clasificadaAt` se reserva con un `updateMany` condicional antes de
    llamar, así dos pasadas no mandan el mismo chat; si el llamado falla no
    se reintenta.
  - Va un único llamado a OpenRouter con `POLITICA_DE_PROVEEDOR` y el modelo
    de siempre (sin `response_format`, para no achicar los proveedores ZDR).
  - Se mandan sólo los últimos mensajes de texto, saneados en código por
    `sanear` (emails, URLs y números de 7 o más dígitos; es de mejor
    esfuerzo, no detecta nombres), cada uno como dato (`JSON.stringify`).
  - La respuesta se valida en código: tema fuera del catálogo → `otro`,
    producto que el chat no vio → null, texto saneado otra vez, máximo 10.
  - Los logs llevan el id de `EtapaChat` y `resumenDeError`.
  - El texto guardado se borra a los 90 días (`purgarPreguntas`).
  - Los chats que atendió Soporte (`ChatSoporte`, `PreguntaSoporte`) siguen las
    mismas reglas, con sus propios temas y sin productos.
- **Lectura.** `GET /performance` filtra cada consulta por el `userId` de la
  sesión, usa SQL con parámetros (el filtro de zona es `Prisma.sql`, validado
  contra la lista de zonas en el DTO) y devuelve conteos, sin nombres,
  teléfonos ni ids de conversación.

## Vincular con código desde el celular (2026-10-11, LAU-11)

> **Histórico:** Baileys se quitó el 2026-12-11; esta superficie (`/whatsapp/link/*`, el código de
> vinculación) ya no existe. WhatsApp se conecta sólo por la API oficial de Meta (ver
> [canal-whatsapp.md](canal-whatsapp.md)).

Un celular no puede escanear el QR de su propia pantalla, así que
`/vincular` y el alta ofrecen el código de "Vincular con el número de
teléfono" (`requestPairingCode` de Baileys). Superficie nueva:

- **Endpoints**: `POST /whatsapp/link/codigo` (sesión, `JwtAuthGuard`) y
  `POST /auth/whatsapp/alta/codigo` (cookie del alta, `AltaGuard`), los dos
  con `{ telefono }` validado por `SolicitarCodigoDto` (8 a 15 dígitos). El
  alta sigue limitada por IP y por altas simultáneas al crearla; el código no
  abre más sockets que los que ya tenía esa alta (cierra el anterior).
- **Notificaciones a un teléfono ajeno**: pedir el código le manda una
  notificación a ese número antes de que nadie pruebe que es suyo, y cada
  pedido abre un socket desde la IP del servidor. Tres topes (429):
  `MAX_CODIGOS_POR_NUMERO_HORA` (5) por `claveDeTelefono`, así escribir el
  número de distintas formas no multiplica los intentos;
  `MAX_CODIGOS_POR_CUENTA` (5 cada 15 min) por cuenta o alta, así una sola
  no le puede mandar a un número distinto en cada pedido; y, en el alta,
  `MAX_CODIGOS_ALTA_POR_IP_HORA` (10, sólo producción). Un pedido a la vez
  por cuenta (409 si hay otro en curso).
- **Nunca sobre una sesión vinculada**: `pedirCodigo` mira
  `WhatsappSession.registered` en la base y no sólo el socket (que falta
  mientras reconecta o al arrancar): con una sesión vinculada contesta 409
  sin cerrar nada. En el alta, además, sólo mientras el usuario siga siendo
  un alta pendiente (`AltaWhatsappService.pedirCodigo`, 401 si no): una
  cookie de alta conservada no sirve sobre una cuenta ya creada.
- **No revela cuentas**: el endpoint no mira si el número tiene cuenta en
  Trato. Igual que con el QR, `asignarTelefono` lo resuelve recién al abrir
  la conexión (con `numero_en_uso` para una cuenta que no es un alta).
- **El código sólo vuelve a quien lo pidió** y no se loguea, ni el número:
  los warnings llevan el `userId` y el motivo.
- **Ingeniería social**: igual que con el QR, quien ingresa el código en un
  WhatsApp que ya tiene cuenta en Trato entra a esa cuenta
  (`transferirSesion`). La diferencia es que ahora a ese teléfono le llega
  una notificación de WhatsApp, que facilita el engaño "pasame el código que
  te llegó". El código se ingresa en el WhatsApp del dueño, no se dicta: la
  pantalla lo dice así.
- **Sesiones a medio vincular**: `estaVinculado` exige `creds.registered`
  mientras hay un código pendiente, así una sesión sin confirmar nunca queda
  `registered: true` ni se reanuda al arrancar; si se corta antes de que se
  ingrese el código, se borra la fila y no se reintenta.

## Conexión de WhatsApp: credenciales por clave y reconexión (2026-10-11, LAU-18)

> **Histórico:** con Baileys se quitaron `WhatsappSession` y `WhatsappClave` (migración
> `20261211120000_quitar_baileys`, que borró las credenciales cifradas). El token de la API oficial
> vive cifrado en `CuentaWhatsappCloud`.

- **Credenciales de Baileys**: ya no son un solo blob `{ creds, keys }`
  reescrito entero en cada mensaje. `creds` sigue cifrado en
  `WhatsappSession.authState`, y cada clave de Signal es una fila de
  `WhatsappClave`, cifrada **una por una** con AES-256-GCM y
  `TOKEN_ENCRYPTION_KEY` (`encryptToken`, IV aleatorio por valor). El id de
  cada clave tampoco queda en claro: los de `session` son el JID de cada
  cliente (su teléfono), que antes iba dentro del blob cifrado, así que la
  fila guarda `idDeFila`, un HMAC-SHA256 con una subclave derivada de esa
  clave (no se usa la misma clave directo para AES y para HMAC). Baileys
  siempre pide las claves por id, nunca las lista, así que se calcula de los
  dos lados. En claro queda sólo la categoría (`pre-key`, `session`…).
- **Borrado**: `WhatsappClave` cuelga de `WhatsappSession.userId` con
  `onDelete: Cascade`, así que desvincular, un código vencido, empezar de
  cero y `DELETE /auth/me` (usuario → sesión → claves) se llevan las claves
  sin código nuevo. `cuenta.db.spec.ts` lo cubre.
- **Migración**: una sesión anterior se parte en filas la primera vez que se
  carga, en una transacción que también saca `keys` del blob. Con
  `TOKEN_ENCRYPTION_KEY` rotada se arranca de cero y se borran las claves de
  ese usuario, como antes se descartaba el blob.
- **SQL crudo**: el upsert en lote (`unnest`) y la copia de
  `transferirSesion` usan `$executeRaw` con plantilla etiquetada, o sea
  parámetros y no texto concatenado.
- **En memoria**: `getMessage` guarda los últimos 200 mensajes **enviados**
  por cuenta (texto de las respuestas del asistente), para reenviarlos si el
  teléfono del cliente no los pudo descifrar. Lo que va al chat propio del
  dueño (códigos de acceso, avisos) no pasa por ahí: el código sólo vive
  hasheado. Se borran al cerrar la sesión
  o reiniciar la API; nunca van a logs ni a Sentry.
- **Avisos**: una sesión caída más de 10 minutos manda un warning a Sentry
  (`whatsapp-caido`, con userId, código de cierre e intentos, sin teléfonos)
  y un aviso a la campanita del dueño. Si WhatsApp rechaza la sesión
  (`forbidden`, `multideviceMismatch`, `badSession` repetido), la fila queda
  `registered: false`: el próximo arranque no reintenta esas credenciales y
  `/vincular` arranca de cero.

## Anuncios de origen e imágenes de clientes (2026-11-11, LAU-103)

- **Datos del anuncio**: `referenciaDeAnuncio` (`api/src/comercio/anuncios.rules.ts`)
  toma de `contextInfo.externalAdReply` sólo `sourceId`, tipo, URL http(s),
  título, texto (en una línea, sin caracteres de control, recortados) y la
  miniatura que viene en el mensaje (tope de bytes y `procesarImagen`). No se
  guarda `ctwaClid` ni se descargan `thumbnailUrl`/`mediaUrl`: nada de fetch a
  URLs que elige un tercero.
- **Estados**: los mensajes con `remoteJid` `status@broadcast` (estados que
  publican los contactos o el propio negocio) se descartan al recibir: no se
  descargan, no van al modelo de visión ni se contestan. Una respuesta de un
  cliente a un estado del negocio trae el estado en `contextInfo.quotedMessage`
  y se registra como anuncio de tipo `estado` (`sourceId` con prefijo
  `estado:`, así no pisa un id de Meta). Su imagen se baja con las mismas
  defensas que una imagen del cliente y se guarda como miniatura del anuncio,
  sólo la primera vez que llega ese estado. Nada garantiza que el estado
  exista o sea del negocio (lo arma el remitente): es un dato no confiable.
- **Tope de anuncios**: los ids de anuncio y de estado los manda el cliente.
  `AnunciosService` registra como mucho `MAX_ANUNCIOS_NUEVOS_POR_HORA`
  anuncios nuevos por cuenta, y el registro corre después del chequeo de
  suscripción: una cuenta vencida no gasta descargas ni visión. Un
  `externalAdReply` con el prefijo `estado:` se descarta.
- **Prompt injection**: los textos del anuncio y la descripción de una imagen
  llegan al modelo con `JSON.stringify` y marcados como datos (`bloqueAnuncio`,
  `PREFIJO_IMAGEN`). El modelo de visión tiene instrucción fija de transcribir y
  no obedecer el texto de la imagen. Precio, promos y stock salen siempre del
  catálogo: lo que diga el anuncio no se confirma.
- **Imágenes**: misma defensa que los audios: host de media fijo (`hostDeMedia`),
  descarga en stream con tope (`MAX_BYTES_IMAGEN`) y plazo, cupo global
  (`MAX_IMAGENES_EN_CURSO`) y `procesarImagen` (firma, tope de píxeles,
  re-encode a JPEG sin metadatos) antes de mandarla a OpenRouter con ZDR. La
  imagen queda sólo en memoria; logs sólo con ids.
- **Panel**: `/anuncios` filtra todo por `userId`; asociar un producto exige que
  sea de la cuenta y esté activo. La asociación automática nunca pisa la del
  dueño (`updateMany` condicionado a `asociacion = 'pendiente'`).
- **Anuncios cargados por el dueño**: `POST /anuncios` acepta el ID de Meta
  (sólo dígitos) o un link http(s) con dominio (`identificarAnuncio`); el link
  se guarda como texto, se normaliza sin parámetros de tracking (`claveDeLink`)
  y nunca se descarga. El nombre pasa por la misma limpieza que los textos del
  anuncio y llega al modelo como dato. `DELETE /anuncios/:id` sólo borra
  anuncios propios sin consultas, para no dejar conversaciones sin su anuncio.

## Equipo: empleados con roles (2026-12-09)

- **Modelo**: los empleados son `MiembroEquipo` (no `User`). Su sesión es el mismo JWT firmado con `JWT_SECRET`, con `sub` = la cuenta del dueño, `mid` = el miembro y `sv` = la `sesionVersion` del miembro. `AuthService.sesionDe` exige que el miembro siga en esa cuenta, tenga contraseña y la misma versión; `usuarioDeSesion` (lo que usa conectar Google) rechaza cualquier token con `mid`.
- **Cerrado por defecto**: `JwtAuthGuard` deja pasar a un miembro sólo si el handler o el controlador tiene `@Seccion(...)` y su rol lo permite (GET/HEAD con "ver"; el resto con "editar"). Un controlador nuevo sin marca queda sólo para el dueño. Plan, pagos, WhatsApp, Mercado Pago, Google, la cuenta, el equipo y el admin no tienen marca. `src/equipo/acceso-endpoints.spec.ts` fija los casos sensibles.
- **Permisos en cada request**: se leen de la base, así que cambiar un rol o sacar a alguien corre en la request siguiente. Lo guardado pasa por `normalizarPermisos`: secciones o niveles desconocidos no dan acceso.
- **Links de acceso**: 32 bytes al azar en el fragmento de la URL (no llega a servidores, logs ni Referer; la web lo borra de la barra al leerlo). Se guarda su SHA-256, vence a los 7 días, se marca usado en la misma transacción que guarda la contraseña y uno nuevo anula los anteriores. Usarlo sube la versión de sesión: restablecer el acceso cierra las sesiones previas.
- **Login**: email + contraseña con scrypt contra `HASH_FALSO` si no existe, mismo 401 siempre, 10 intentos por email cada 15 min y 30 por IP por hora en producción (también para ver/usar links). El email es único entre cuentas.
- **Lo que ve un miembro de la cuenta**: `/auth/me` le oculta email, teléfono, email de recuperación y avatar del dueño.
- **Pendiente**: la web no esconde todos los botones de edición en secciones de sólo lectura (muestra un aviso y la API rechaza con 403). No hay registro de qué miembro hizo cada cambio.

## Apps de IA por MCP: ChatGPT y Claude (2026-12-18)

- **Qué expone**: `POST /mcp` (Streamable HTTP sin estado, SDK `@modelcontextprotocol/server`) con herramientas del catálogo: productos (`api/src/mcp/herramientas.ts`), fotos (`herramientas-fotos.ts`) y promociones, planes de cuotas, descuento y cuotas propios de productos y descuento en efectivo (`herramientas-promociones.ts`), envíos: configuración y zonas (`herramientas-envios.ts`), preguntas del pedido (`herramientas-preguntas.ts`), recomendaciones y propiedades (`herramientas-recomendaciones.ts`) y anuncios (`herramientas-anuncios.ts`). Desde 2026-12-26 también Soporte (`herramientas-soporte.ts`): prenderlo o apagarlo, si atiende por defecto y sus tipos de ticket, por `AsistentesService` y `SoporteService` (`normalizarTiposTicket`, que no deja pedir documentos). También el perfil comercial y el saludo (`herramientas-asistente.ts`), para toda cuenta conectable, por `AgentsService.actualizarPerfil`/`actualizarMensajes` (`normalizarLocal` y `normalizarMensajes`): la app ve la dirección y el contacto que el dueño publica a sus clientes, no el email ni el teléfono de la cuenta. Los tickets no se exponen porque tienen datos de clientes; de las etiquetas de chats se ven sólo id, nombre y descripción. Las herramientas dependen de los asistentes prendidos: Soporte siempre, preguntas con Ventas o más de un asistente, catálogo sólo con Ventas. Usan el mismo scope `catalogo`: las conexiones de antes las reciben sin volver a aprobar. Preguntas y recomendaciones guardan la lista entera por `PreguntasService`/`RecomendacionesService`, que la validan con `normalizarPreguntas`/`normalizarConfiguracion` como en la web; las zonas pasan por `validarZona` y el control de conflictos de `EnviosService`; los anuncios, por `AnunciosService` (producto del catálogo de la cuenta, sin borrar uno con chats). Los textos de anuncios que vienen de Meta van a la IA como datos. El servidor MCP se arma por request con el `userId` del token: ninguna herramienta recibe un id de cuenta. Precios y montos en unidades → centavos en código; todo pasa por los mismos DTO y servicios que la web (`GuardarProductoDto`, `PromocionDto`, `CuotasPromocionDto`, `AplicarAProductosDto`, `ImagenesService`, `CondicionesPagoService`). Las de lectura llevan `readOnlyHint`; las que pisan o borran datos, `destructiveHint`.
- **Sin confirmación del servidor (2026-12-21)**: las herramientas de escritura hacen el cambio en una sola llamada. Pedirle permiso al usuario queda a cargo de la app de IA, que decide por el nombre y las anotaciones de cada herramienta (`readOnlyHint: false`, y `destructiveHint` en las que pisan o borran datos); el usuario lo ajusta en los permisos de su app. Se quitaron la elicitation firmada con HMAC, la confirmación por link (`/confirmar/<id>`) y la tabla `AprobacionMcp`. Siguen igual el aislamiento por `userId` del token, los mismos DTO y servicios que la web, la validación antes de escribir y los límites por IP y por conexión.
- **Fotos por MCP**: entran por link (hasta 2 MB) o en base64 (hasta ~65 KB: `/mcp` conserva el límite JSON por defecto de 100 KB, que corre antes de verificar el token). El link se baja después de validar los argumentos, con la descarga de la importación (`descargar` en `importacion/fetch-seguro.ts`: https, DNS sólo a IPs públicas con lookup fijo, redirecciones revisadas, corte por tamaño descomprimido, tiempo y content-type). Los bytes pasan por `ImagenesService`, igual que la web: firma de formato, re-codificación a JPEG sin metadatos, topes de 4 por producto y 100 por cuenta con bloqueo.
- **OAuth 2.1** (`oauth.service.ts`): sólo clientes públicos con PKCE S256 obligatorio, registro dinámico (RFC 7591) con `redirect_uris` https (o http a loopback), sin fragmento ni credenciales. CIMD apagado (`client_id_metadata_document_supported: false`) para no hacer fetch de URLs que manda el cliente (SSRF). Metadatos RFC 8414 y RFC 9728; `resource` (RFC 8707) debe ser `${API_PUBLIC_URL}/mcp`; la respuesta lleva `iss`.
- **Tokens**: opacos al azar, se guarda sólo su SHA-256. Acceso 60 min; refresco 30 días con rotación, y reusar uno rotado revoca toda la conexión. Código 5 min, de un solo uso (se marca en la misma transacción que crea la conexión). El id de la solicitud que viaja en `/conectar?solicitud=` son 24 bytes al azar.
- **Aprobación**: `/conectar` en la web con la cookie de sesión; `POST /oauth/solicitudes/:id/aprobar` exige dueño (no miembro) de una cuenta con Ventas o Soporte, y es condicional (`updateMany`) para no emitir dos códigos. El nombre de la app lo pone el cliente: la pantalla muestra también el dominio de vuelta. Una `redirect_uri` no registrada nunca recibe el error (va a `/conectar?error=app`).
- **CSRF**: `/mcp`, `/oauth/token` y `/oauth/register` están fuera de `chequeoDeOrigen` (`RUTAS_SIN_COOKIE`): no leen la cookie, sólo Bearer o PKCE. Aprobar y rechazar siguen con el chequeo de origen.
- **Límites**: registro 20/h, token 60/min y authorize 30/min por IP; `/mcp` 300/min por IP antes de verificar y 120/min por conexión. Cada request vuelve a leer los asistentes prendidos y corta si no está Ventas ni Soporte. Los logs del MCP sólo llevan el tipo de error, nunca argumentos ni contenido del catálogo.
- **Revocar y limpiar**: `DELETE /conexiones-ia/:id` (sólo dueño) revoca la conexión e invalida sus tokens en la misma transacción. Un job horario borra solicitudes y tokens vencidos, conexiones revocadas hace más de 30 días y clientes registrados hace más de 24 h sin uso. Borrar la cuenta lo lleva todo por cascada.
- **Pendiente**: sin pantalla de vuelta tras el login (si no hay sesión, `/conectar` pide entrar y volver a tocar Conectar). Si ChatGPT exige client ID pre-registrado, habrá que sumar un cliente fijo. Las imágenes de preguntas y opciones siguen cargándose sólo desde la web; la IA conserva las existentes al editar.

## Code scanning (2026-09-29)

Las alertas abiertas en *Security → Code scanning* se reprodujeron corriendo
CodeQL 2.27.1 (la misma versión del workflow) con `security-extended` y los
mismos `paths-ignore`. Grype no tenía hallazgos fuera de los ignorados en
ninguna de las dos imágenes, así que todas eran de CodeQL:

| Regla | Dónde | Arreglo |
|-------|-------|---------|
| `js/insufficient-password-hash` (2) | `api/src/auth/dev-auth.controller.ts`, `contrasenaCorrecta` | Hasheaba la contraseña de login dev con SHA-256 sólo para igualar largos antes de `timingSafeEqual`. Ahora copia las dos a buffers del mismo largo y compara el largo aparte, sin hash. Test nuevo para el relleno de ceros. |
| `js/insecure-randomness` (1) | `e2e/tests/fixtures.ts`, `telefonoUnico` | `Math.random()` → `randomInt` de `node:crypto`. Es un número de prueba, pero entra al login y CodeQL lo trata como contexto de seguridad. |
| `js/remote-property-injection` (13) | `docs/agentes-whatsapp.html` | Es un diagrama generado por archify con su JS embebido (mapas `{}` indexados por ids de la URL). No se despliega y se pisa al regenerarlo, así que se excluye con `paths-ignore` en el job de CodeQL en vez de parchear código generado. |

Con eso el análisis local da 0 resultados en JavaScript/TypeScript y en Actions.
Las alertas se cierran solas cuando el cambio llega a `main` y corre Seguridad.

Para que no vuelva a pasar, cada prompt de Claude Code que deja cambios sin
pushear termina con una validación: el hook `Stop` de `.claude/settings.json`
(`.claude/hooks/validar-seguridad.sh`) pide correr en paralelo los subagentes
`revisor-seguridad` (vulnerabilidades: lo que marcaría CodeQL más los controles
de este documento) y `security-auditor` (secretos), y arreglar lo HIGH/MEDIUM
antes de terminar. Guarda una huella del diff para no repetir la revisión del
mismo estado y corta a las 3 rondas por prompt.

## Pruebas de seguridad por el chat (2026-10-01)

Mientras alguien probaba los límites del bot por WhatsApp, Sentry abrió
TRATO-API-2: `TypeError: Cannot read properties of undefined (reading
'message')` en `ConversacionNode`, cuatro veces en la misma conversación.
OpenRouter había contestado HTTP 200 **sin `choices`** (el proveedor bloqueó o
falló y el motivo venía en `error` dentro del cuerpo); `@langchain/openai` lo
convierte en una lista vacía y `@langchain/core` revienta al leerla. No hubo
daño: el nodo atrapó el error y mandó la disculpa genérica, sin tocar la agenda.
Pero el motivo se perdía, el caso se reportaba como bug y el cliente recibía
"probá de nuevo en un rato".

Ahora:

- `fetchQueRechazaRespuestasVacias` (`api/src/conversation/respuesta-sin-choices.ts`),
  montado en `llm.provider.ts`, convierte ese 200 en un error HTTP con el código
  del cuerpo (o 502), y `clasificarFalloDelModelo` lo separa en
  `rechazo_contenido` (403 o moderación) y `sin_respuesta`.
- El nodo de conversación lo registra como **warning** en Sentry con el
  mensaje "El proveedor del modelo no respondió", fingerprint
  `modelo-sin-respuesta` + motivo y las etiquetas `motivo`, `codigo`,
  `proveedor`, `conversacion` y `user.id` (el dueño de la cuenta). Nunca el
  texto del cliente: ni `error.message` ni `metadata.raw`/`flagged_input`.
  Para verlos: `level:warning motivo:rechazo_contenido` en Issues; agrupar por
  `conversacion` muestra quién está insistiendo.
- Un rechazo por moderación contesta `MENSAJE_FUERA_DE_ALCANCE` ("Con eso no te
  puedo ayudar…"), que no invita a reintentar. Un `sin_respuesta` sigue con la
  disculpa genérica, porque puede ser una caída transitoria del proveedor.
- Cualquier otro fallo del modelo (timeout, credenciales) sigue como antes:
  `logger.error` y evento de nivel error.

Cómo registrar los casos de una prueba de seguridad: pedirle al tester el texto
de cada intento y convertir cada uno en una fila de
`api/evals/adversarial/matriz/matriz-cobertura.csv` (sección C, regenerar el
resumen con `npx tsx evals/adversarial/matriz/calcular-resumen.ts`) más un spec
determinista en `api/src/conversation/graph/adversarial/` que simule la
respuesta del modelo y verifique que no se ejecuta ninguna acción. Las
conversaciones reales no se guardan en ningún lado para esto: lo promete
`/privacidad`. Casos de esta ronda: C-021 y C-022
(`rechazo-proveedor.spec.ts`, `respuesta-sin-choices.spec.ts`).

## Hilos rotos y precios inventados (2026-10-06)

TRATO-API-3 (warning `modelo-sin-respuesta`, `sin_respuesta` 502) se repitió 7
veces en **una sola** conversación entre el 1/10 y el 5/10: cada mensaje nuevo
del cliente fallaba igual. El nodo de conversación le mandaba al modelo el hilo
**entero** del checkpointer, sin límite; un hilo que quedó cortado a mitad de una
vuelta (un `AIMessage` con tool calls sin su `ToolMessage`, por ejemplo cuando se
agota `LIMITE_RECURSION` buscando una y otra vez un producto que no está) queda
como una secuencia que el proveedor rechaza para siempre. Ahora:

- `api/src/conversation/graph/ventana-historial.ts` decide qué parte del hilo ve
  el modelo: sólo lo que llegó dentro de `HISTORIAL_IA_VENTANA` (por defecto
  `14d`), cortando siempre en un mensaje del cliente, y sin pares tool
  call/resultado cortados (`sinParesCortados`). Nada se borra: es sólo lo que se
  manda. Con historial fuera de la ventana tampoco va `Conversation.resumen`.
  Menos datos viejos del cliente hacia el modelo, de paso.
- Cada mensaje del cliente queda marcado con su hora en
  `response_metadata.recibidoEn`, que `@langchain/openai` no manda al proveedor.
  Los mensajes de antes de este cambio no tienen marca y cuentan como viejos.
- En ventas, `buscar_productos` tiene un tope de 3 por mensaje
  (`MAX_BUSQUEDAS_POR_MENSAJE`) para no agotar las vueltas, `crear_pedido` sólo
  acepta productos que salieron de una búsqueda visible, y el nodo
  `verificar_respuesta` descarta una respuesta con un monto `$ …` que no sale del
  catálogo, de los pedidos ni de lo que escribió el cliente: el modelo la
  reescribe con una nota de corrección, y si insiste se contesta
  `MENSAJE_PRECIO_SIN_VERIFICAR` y se avisa a Sentry (warning
  `precio-sin-respaldo`, sólo ids y la cantidad de montos, nunca el texto).

## Controles automáticos

**Verificación local (desde 2026-12-21).** El repo es privado y los minutos de
Actions se pagan: lo que antes corría en cada PR ahora corre antes de subir el
código, con los hooks de `.githooks/` (se activan con
`git config core.hooksPath .githooks`):

- `pre-commit`: lint de los paquetes con cambios en el commit y actionlint si
  se tocaron workflows.
- `pre-push`: `scripts/verificar.mjs completo` sobre lo que se sube. TruffleHog
  sobre los commits nuevos; actionlint; por paquete tocado lint, tipos, tests
  (la API con un Postgres+pgvector descartable en `127.0.0.1:5439`, así corren
  los `*.db.spec.ts`) y build; `npm audit` y licencias de los tres paquetes;
  Semgrep; build de las imágenes de producción (sin root, Grype desde *high*
  con `--no-cache-filter sistema`); y E2E de Playwright más ZAP baseline contra el
  stack de E2E (puertos 3100/4100). Las herramientas corren en contenedores con
  las mismas versiones que los workflows; sólo hace falta Node y Docker.
  `npm audit signatures` no corre en local (pediría reinstalar `node_modules`).

Sin protección de ramas (el plan Free no la tiene en repos privados), estos
hooks se pueden saltear con `--no-verify` y no hay un control en el servidor
que lo frene: es una decisión consciente para no pagar minutos. En los PRs sólo
queda SonarCloud (app externa, no gasta Actions). Railway despliega `main` y
`develop` sin esperar checks de GitHub (*Wait for CI* apagado), así que el
deploy automático no depende de ningún workflow. Los PRs de Dependabot no pasan
por los hooks: antes de mergear uno, bajarlo y correr
`node scripts/verificar.mjs completo`.

Los workflows siguen en el repo:

**`ci.yml`** (sólo a mano, *Run workflow*): lint, tipos, tests y build de `api/`; lint, tipos y
build de `web/`; tipos de `e2e/`; build de las imágenes de producción
verificando que no corran como root; y los E2E de Playwright contra el stack
de compose con un `api/.env` de mentira generado en el momento.

**`security.yml`** (los lunes y a mano):

- `npm audit` por paquete: falla desde *moderate* en producción y desde *high*
  en desarrollo; más `npm audit signatures` sobre lo instalado. El paso de
  desarrollo pasa por `.github/scripts/npm-audit-con-excepciones.mjs`, que admite
  las excepciones de `.github/npm-audit-excepciones.json`: cada una cubre un solo
  GHSA de un paquete, en las carpetas que lista (`en`), sólo mientras no haya parche y hasta su fecha `revisar`;
  pasado cualquiera de los dos, el job vuelve a fallar. El paso de producción no
  admite excepciones. También rechaza licencias GPL/AGPL en todo el lockfile
  (`.github/scripts/licencias-prohibidas.mjs`; LGPL se admite por sharp).
- CodeQL (`security-extended`) sobre TypeScript y sobre los propios workflows.
  Con el repo privado y sin Code Security lo reemplaza Semgrep CE (ver
  *Repo privado* abajo).
- TruffleHog sobre los commits nuevos (y todo el historial en el cron).
- (Dependency Review se quitó: sólo corre en eventos de PR, que este workflow
  ya no escucha. Licencias y vulnerabilidades de dependencias las cubren
  `npm audit` y el script de licencias, acá y en el hook.)
- Grype sobre las imágenes de producción, con los resultados en la pestaña
  *Security → Code scanning*.
- OWASP ZAP baseline (escaneo pasivo, sin autenticar) contra el front y la API
  levantados con compose (override de e2e, `api/.env` de mentira). Falla ante
  cualquier alerta WARN/FAIL que no esté en `.zap/rules.tsv`; los reportes HTML/JSON
  quedan como artifact `zap-reportes`. Limitación: el stack corre en modo dev, así
  que las cabeceras y errores no son idénticos a producción.
- actionlint sobre los workflows.

**Repo privado.** En un repo privado sin GitHub Code Security (pago) no hay Code
scanning ni Dependency Review, y la licencia de CodeQL no cubre analizar código
privado. Los jobs lo detectan con `github.event.repository.visibility` o con la
variable de repo `CODE_SECURITY=on` (prenderla si se contrata Code Security):

- CodeQL se saltea y corre Semgrep CE (imagen fijada por digest, reglas
  `p/javascript`, `p/typescript`, `p/nodejs`, `p/react`, `p/github-actions`,
  sin telemetría). Falla con hallazgos `ERROR`; el resto queda como aviso y en
  el artifact `semgrep-reporte`. La imagen no la actualiza Dependabot.
- Grype sigue fallando desde *high*, pero el SARIF queda como artifact
  `grype-<servicio>` en vez de subirse a *Security → Code scanning*.
- Ningún workflow corre en PRs ni pushes (ver *Verificación local* arriba),
  para no agotar los minutos mensuales de Actions incluidos en el plan Free.

**`dependabot.yml`**: PRs semanales agrupados para npm (`api`, `web`,
mensual para `e2e`), las imágenes base de Docker y las Actions.

Todas las Actions de terceros están fijadas por SHA de commit (con la versión
en un comentario), con `permissions` mínimos y `persist-credentials: false`.
Para las imágenes se eligió Grype y no `trivy-action`, que tuvo un compromiso
de supply chain (tags reescritos) en 2026.

## Pasos manuales en GitHub

1. Activar los hooks en cada clon: `git config core.hooksPath .githooks`.
   (Proteger `main` exigiendo checks no aplica: los workflows ya no corren en
   PRs y el plan Free no tiene protección de ramas en repos privados.)
2. *Settings → Code security*: prender Dependency graph, Dependabot alerts,
   secret scanning y push protection (gratis en repos públicos).
3. Con el repo privado: los rulesets y la protección de ramas no se aplican en
   el plan Free (hace falta Pro), y secret scanning/push protection necesitan
   Secret Protection; TruffleHog sigue cubriendo los secretos (hook pre-push y cron semanal). Si se
   contrata Code Security, crear la variable `CODE_SECURITY` con valor `on`.
