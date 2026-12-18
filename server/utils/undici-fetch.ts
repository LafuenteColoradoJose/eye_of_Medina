import { createFetch } from 'ofetch'
import { fetch as undiciFetch, Headers } from 'undici'

/**
 * Cliente $fetch basado en el `fetch` del paquete `undici` instalado.
 *
 * Necesario para que opciones como `dispatcher` (por ejemplo, un `Agent` con
 * TLS autofirmado) sean compatibles con la versión de undici usada al hacer fetch.
 */
export const undiciFetchClient = createFetch({
  fetch: undiciFetch,
  Headers,
})
