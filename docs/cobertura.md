# Cobertura de servicios

Las cuentas que venden servicios (`Agent.rubro = 'servicios'`) marcan dónde prestan sus servicios. El asistente de ventas lo consulta con `consultar_cobertura` y responde con lo que devuelve un resolvedor determinístico (`api/src/cobertura/cobertura.rules.ts`). El modelo nunca afirma ni niega la cobertura por su cuenta.

## Cómo se configura

Panel → **Servicios → Cobertura** (`/cobertura`):

1. **Qué marcar**: *Atiendo acá*, *Próximamente* o *No llego*.
2. **Mapa** (`web/src/components/cobertura/MapaArgentina.tsx`, MapLibre): el país con sus 24 provincias. Al elegir una (en el mapa o en la lista), aparece su detalle al lado: los partidos o departamentos con sus localidades (en la Ciudad, los 48 barrios). Lo que se toca en el mapa también se marca desde esa lista, que es la que se usa con el teclado.
   - **Partidos y localidades** (o **Barrios enteros** en la Ciudad): tocar un partido marca todas sus localidades con el estado elegido; abrirlo permite marcarlas de a una y acerca el mapa. *Toda la provincia* marca la provincia entera (lo de adentro gana).
   - **Dibujar una zona**: esquina por esquina (tocando el mapa o escribiendo una esquina, que ubica Georef en la provincia elegida), de 3 a 80 puntos.
   - **Radio desde un punto**: la base (tocada o escrita), de 0,5 a 50 km; «Listo, dejarlo fijo» la agrega. Se pueden sumar varios.
   Hasta 30 zonas y radios por cuenta (`ZonaCobertura`), en cualquier parte del país.
   - **Datos del mapa** (`web/public/mapa/`, estáticos): `provincias.json` y un `provincia-XX.json` por provincia que se baja al elegirla (unos 4 MB en total). Contornos del IGN y centros de localidades de Georef, simplificados con `scripts/generar-mapa-argentina.mjs`, que también escribe las cajas de provincias y partidos que usa la API (`api/src/cobertura/geo/areas-ar.data.ts`). El id de un partido son los cinco primeros dígitos de sus localidades. Los barrios de la Ciudad los sirve la API (`GET /cobertura/barrios`, Buenos Aires Data, CC BY 2.5 AR).
   - **Calles** (opcional): con `NEXT_PUBLIC_MAPA_PMTILES_URL` el mapa muestra calles y nombres de fondo, de un archivo [PMTiles](https://docs.protomaps.com/) de Protomaps (© OpenStreetMap, ODbL) alojado en un bucket propio: no hay un proveedor de mapas que vea cada visita. Sin la variable se ven sólo los contornos. Para armarlo: `pmtiles extract https://build.protomaps.com/<AAAAMMDD>.pmtiles argentina.pmtiles --bbox=-73.6,-55.1,-53.6,-21.7 --maxzoom=15` (el de AMBA para probar pesa ~50 MB; el país entero, bastante más), subirlo con CORS y `Range` habilitados y pasar su URL como build arg. Letras (Noto Sans, OFL) e íconos están en `web/public/mapa/fonts` y `sprites` (ver `LICENCIAS.md`). El worker de MapLibre se copia a `public/mapa` antes de `next dev` y `next build` (`web/scripts/copiar-worker-mapa.mjs`).
3. **Fuera del mapa**: un buscador de provincias, localidades y CP del mismo catálogo que envíos.
4. **Lo que no marcaste**: derivar la consulta (`derivar`) o responder que no llega (`no_llega`).
5. **Próximamente desde**: texto opcional que el asistente dice tal cual ("marzo").

Se guarda todo junto (`PUT /cobertura`): lo que no viene deja de estar marcado.

## Cómo resuelve

- Reutiliza `resolverEnvio`. Cada estado es una zona sintética, así que la prioridad, los destinos parciales y los homónimos se comportan igual que en envíos:
  - **Prioridad:** gana lo más específico (CP > barrio o localidad > provincia).
  - **Destino parcial:** si la provincia no alcanza, pide la localidad o el barrio.
  - **Homónimos:** si las respuestas difieren, pide la provincia.
- **Cómo nombra el cliente un lugar** (`resolverLugarOPartido`), en este orden:
  1. **Nombre oficial** del catálogo, también con abreviaturas («Villa Gral. Mitre», «V. Devoto») o «barrio» adelante.
  2. **Nombre alternativo** (`api/src/cobertura/geo/nombres-alternativos.ts`): tabla fija de barrios informales y nombres de siempre («Palermo Soho» → Palermo, «Once» → Balvanera, «La Boca» → Boca, «Capital Federal» → la Ciudad), partidos que se dividieron («General Sarmiento» → San Miguel, José C. Paz y Malvinas Argentinas) y nombres cortos («Bariloche»). Nunca se elige por parecido: un nombre nuevo se suma a la tabla, y un test comprueba que todos existen en el catálogo.
     - Si abarca varios lugares («Barrio Norte» → Recoleta y Retiro), responde si coinciden. Si no, pide la dirección en la Ciudad y la localidad en el resto del país.
  3. **Partido por nombre** («¿llegan al partido de Tres de Febrero?»): responde lo de sus localidades si todas coinciden; si no, pide la localidad.
- **Localidades censales**: en el conurbano y otras ciudades grandes, una localidad censal de 8 dígitos (Tres de Febrero, La Plata) contiene localidades de 10 dígitos cuyo id empieza con el suyo (Caseros, Abasto).
  - Lo marcado en la censal vale para las de adentro que no tienen marca propia; el panel muestra lo mismo (`estadoDeLocalidad` en `web/src/lib/mapa-argentina.ts`).
  - Nombrar la censal es nombrar todo lo que contiene: si adentro hay respuestas distintas, pide la localidad.
- **Homónimos**: sin provincia, se prefieren los lugares de las provincias donde trabaja la cuenta (las de sus lugares y la del centro de cada zona).
  - Si el nombre oficial y uno alternativo están los dos donde trabaja la cuenta («Devoto» en Córdoba y Villa Devoto), pide la provincia.
  - Si el nombre sólo existe donde la cuenta no marcó nada, da `ubicacion_incierta` para confirmar antes de derivar o negar: «Barrio Norte» existe en Río Negro, pero para una cuenta de la Ciudad es el de acá.
- **Zonas y radios** (`api/src/cobertura/geo/zonas.ts`): ganan sobre el lugar donde están; con dos encima gana la más chica. Las distancias se miden en un plano centrado en la latitud de la zona.
  - Si el cliente dice un lugar que toca una zona con otra respuesta, devuelve `falta_dato` con `faltante: 'direccion'`: el asistente pide calle y altura o una esquina y vuelve a consultar con `direccion`.
  - En la Ciudad se usa el contorno del barrio; en el resto del país, la caja del partido de la localidad (o de la provincia), así que ante la duda pregunta de más.
- **Direcciones**: si el cliente da una dirección, la ubica siempre Georef (`/direcciones`), haya zonas o no.
  - Lo que viene después de una coma («Av. San Martín 2500, Caseros») se separa como localidad, provincia o CP si el catálogo lo reconoce.
  - **Dónde la busca**: en la provincia del lugar que dijo el cliente (o en la única de la cuenta), con su localidad fuera de la Ciudad. Si no la encuentra ahí, la busca en toda la provincia. Sin provincia, en todo el país, prefiriendo los resultados de las provincias de la cuenta.
  - **Qué responde**: manda dónde cae.
    - Una zona.
    - En la Ciudad, el barrio por su contorno.
    - En el resto del país, la localidad censal que da Georef con las que contiene, o su partido. Si el cliente nombró una localidad de ahí, vale la suya. Si las respuestas difieren y no la nombró, pide la localidad con las opciones.
  - **Si falla**: varias ubicaciones lejanas o una dirección que no existe dan `ubicacion_incierta`, salvo que el lugar que dijo ya alcanzara. Si Georef no responde y la respuesta dependía de la dirección, `error` (deriva).
  - Sólo salen la dirección, la provincia y la localidad (sin teléfono ni nombre); no se guarda ni se registra. `GEOREF_API_URL` la cambia sólo el stub de los e2e.
- Un lugar dudoso da `ubicacion_incierta`: el asistente pide que el cliente lo confirme y nunca elige uno por similitud.
- Lo no marcado sigue la configuración: `sin_marcar` deriva y `no_llega` lo niega.
- La herramienta sólo se ofrece si la cuenta marcó algún lugar o alguna zona (`ContextoVentas.coberturaActiva`). Sin lugares, el asistente se comporta como antes.

## Datos

`ConfiguracionCobertura`, `LugarCobertura` y `ZonaCobertura` se borran en cascada con el usuario. No se guardan consultas de clientes ni datos personales.
