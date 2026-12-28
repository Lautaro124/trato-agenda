# Cobertura de servicios

Las cuentas que venden servicios (`Agent.rubro = 'servicios'`) marcan dónde prestan sus servicios. El asistente de ventas lo consulta con `consultar_cobertura` y responde con lo que devuelve un resolvedor determinístico (`api/src/cobertura/cobertura.rules.ts`). El modelo nunca afirma ni niega la cobertura por su cuenta.

## Cómo se configura

Panel → **Servicios → Cobertura** (`/cobertura`):

1. **Qué marcar**: *Atiendo acá*, *Próximamente* o *No llego*.
2. **Mapa de la Ciudad**: los 48 barrios de Georef en un esquema (`BARRIOS_CABA` en `web/src/lib/cobertura.ts`). Cada toque marca el barrio con el estado elegido, y tocarlo de nuevo lo desmarca.
3. **Fuera del mapa**: un buscador de provincias, localidades y CP del mismo catálogo que envíos.
4. **Lo que no marcaste**: derivar la consulta (`derivar`) o responder que no llega (`no_llega`).
5. **Próximamente desde**: texto opcional que el asistente dice tal cual ("marzo").

Se guarda todo junto (`PUT /cobertura`): lo que no viene deja de estar marcado.

## Cómo resuelve

- Reutiliza `resolverEnvio`. Cada estado es una zona sintética, así que la prioridad, los destinos parciales y los homónimos se comportan igual que en envíos:
  - **Prioridad:** gana lo más específico (CP > barrio o localidad > provincia).
  - **Destino parcial:** si la provincia no alcanza, pide la localidad o el barrio.
  - **Homónimos:** si las respuestas difieren, pide la provincia.
- Un lugar dudoso da `ubicacion_incierta`: el asistente pide que el cliente lo confirme y nunca elige uno por similitud.
- Lo no marcado sigue la configuración: `sin_marcar` deriva y `no_llega` lo niega.
- La herramienta sólo se ofrece si la cuenta marcó algún lugar (`ContextoVentas.coberturaActiva`). Sin lugares, el asistente se comporta como antes.

## Datos

`ConfiguracionCobertura` y `LugarCobertura` se borran en cascada con el usuario. No se guardan consultas de clientes ni datos personales.
