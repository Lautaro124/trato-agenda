# Cobertura de servicios

Las cuentas que venden servicios (`Agent.rubro = 'servicios'`) marcan dónde prestan sus servicios. El asistente de ventas lo consulta con `consultar_cobertura` y responde con lo que devuelve un resolvedor determinístico (`api/src/cobertura/cobertura.rules.ts`). El modelo nunca afirma ni niega la cobertura por su cuenta.

## Cómo se configura

Panel → **Servicios → Cobertura** (`/cobertura`):

1. **Qué marcar**: *Atiendo acá*, *Próximamente* o *No llego*.
2. **Mapa de la Ciudad**: los contornos reales de los 48 barrios (Buenos Aires Data, CC BY 2.5 AR), con los ids de Georef. Los sirve la API (`GET /cobertura/barrios`, de `api/src/cobertura/geo/barrios-caba.data.ts`, generado y simplificado a ~6 m). Tres formas de marcar:
   - **Barrios enteros**: cada toque marca el barrio con el estado elegido; tocarlo de nuevo lo desmarca.
   - **Dibujar una zona**: esquina por esquina (tocando el mapa o escribiendo una esquina, que ubica Georef), de 3 a 80 puntos.
   - **Radio desde un punto**: la base (tocada o escrita), de 0,5 a 10 km; «Listo, dejarlo fijo» la agrega. Se pueden sumar varios.
   Hasta 30 zonas y radios por cuenta (`ZonaCobertura`), todos dentro de la Ciudad.
3. **Fuera del mapa**: un buscador de provincias, localidades y CP del mismo catálogo que envíos.
4. **Lo que no marcaste**: derivar la consulta (`derivar`) o responder que no llega (`no_llega`).
5. **Próximamente desde**: texto opcional que el asistente dice tal cual ("marzo").

Se guarda todo junto (`PUT /cobertura`): lo que no viene deja de estar marcado.

## Cómo resuelve

- Reutiliza `resolverEnvio`. Cada estado es una zona sintética, así que la prioridad, los destinos parciales y los homónimos se comportan igual que en envíos:
  - **Prioridad:** gana lo más específico (CP > barrio o localidad > provincia).
  - **Destino parcial:** si la provincia no alcanza, pide la localidad o el barrio.
  - **Homónimos:** si las respuestas difieren, pide la provincia.
- **Zonas y radios** (`api/src/cobertura/geo/zonas.ts`): ganan sobre el barrio donde están; con dos encima gana la más chica.
  - Si el cliente dice un barrio (o la Ciudad) que toca una zona con otra respuesta, devuelve `falta_dato` con `faltante: 'direccion'`: el asistente pide calle y altura o una esquina y vuelve a consultar con `direccion`.
  - La dirección la ubica Georef (`/direcciones`, provincia 02) sólo si la cuenta tiene zonas y el lugar no es de otra provincia. Fuera de las zonas responde el barrio donde cae el punto. Varias ubicaciones lejanas dan `ubicacion_incierta` con las opciones; si Georef no responde y la respuesta dependía de la dirección, `error` (deriva).
  - Sólo sale la dirección (sin teléfono ni nombre), no se guarda ni se registra. `GEOREF_API_URL` la cambia sólo el stub de los e2e.
- Un lugar dudoso da `ubicacion_incierta`: el asistente pide que el cliente lo confirme y nunca elige uno por similitud.
- Lo no marcado sigue la configuración: `sin_marcar` deriva y `no_llega` lo niega.
- La herramienta sólo se ofrece si la cuenta marcó algún lugar o alguna zona (`ContextoVentas.coberturaActiva`). Sin lugares, el asistente se comporta como antes.

## Datos

`ConfiguracionCobertura`, `LugarCobertura` y `ZonaCobertura` se borran en cascada con el usuario. No se guardan consultas de clientes ni datos personales.
