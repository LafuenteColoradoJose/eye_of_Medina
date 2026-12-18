/**
 * VNC WebSocket Proxy - Server Route
 *
 * Este endpoint maneja conexiones WebSocket del navegador y las retransmite
 * a Proxmox, eliminando la necesidad de que el usuario tenga sesión abierta
 * en Proxmox directamente.
 *
 * Ruta: /_ws/vnc
 * Query params: node, type, vmid, port, vncticket, authToken, host (opcional)
 *
 * El cliente obtiene el ticket VNC previamente y lo pasa aquí.
 * El proxy solo retransmite los datos WebSocket.
 */

import { WebSocket } from 'ws'

// Minimal peer shape used by the WebSocket handler
type PeerLike = {
    id: string
    request?: {
        url?: string
    }
    send?: (data: Buffer) => void
    close?: (code?: number, reason?: string) => void
}

// Store for Proxmox WebSocket connections indexed by peer id
const proxmoxConnections = new Map<string, WebSocket>()

const MAX_CLOSE_REASON_BYTES = 123

const truncateCloseReason = (reason: string): string => {
    if (Buffer.byteLength(reason, 'utf8') <= MAX_CLOSE_REASON_BYTES) return reason
    let truncated = ''
    for (const char of reason) {
        if (Buffer.byteLength(truncated + char, 'utf8') > MAX_CLOSE_REASON_BYTES) break
        truncated += char
    }
    return truncated
}

export default defineWebSocketHandler({
    async open(peer: PeerLike) {
        // Get URL from peer.request
        const reqUrl = peer.request?.url || ''

        if (!reqUrl) {
            peer.close?.(1008, 'URL de petición inválida')
            return
        }

        const fullUrl = new URL(reqUrl, 'http://localhost')

        const node = fullUrl.searchParams.get('node')
        const type = fullUrl.searchParams.get('type') || 'qemu'
        const vmid = fullUrl.searchParams.get('vmid')
        const port = fullUrl.searchParams.get('port')
        const vncticket = fullUrl.searchParams.get('vncticket')
        const authToken = fullUrl.searchParams.get('authToken')
        const hostParam = fullUrl.searchParams.get('host')

        if (!node || !vmid || !port || !vncticket || !authToken) {
            peer.close?.(1008, 'Faltan parámetros obligatorios')
            return
        }

        const label = `${type} ${vmid} en nodo ${node}`

        try {
            // Get runtime config
            const config = useRuntimeConfig()
            const configuredHost = (config.proxmoxHost || config.public?.proxmoxHost) as string | undefined
            const proxmoxHost = hostParam || configuredHost

            if (!proxmoxHost) {
                throw new Error('Host de Proxmox no configurado')
            }

            const proxmoxUrl = new URL(proxmoxHost)
            if (proxmoxUrl.protocol !== 'http:' && proxmoxUrl.protocol !== 'https:') {
                throw new Error('Host de Proxmox inválido')
            }

            // Build Proxmox WebSocket URL
            const wsProtocol = proxmoxUrl.protocol === 'https:' ? 'wss:' : 'ws:'
            const proxmoxWsUrl = `${wsProtocol}//${proxmoxUrl.host}/api2/json/nodes/${encodeURIComponent(node)}/${encodeURIComponent(type)}/${encodeURIComponent(vmid)}/vncwebsocket?port=${encodeURIComponent(port)}&vncticket=${encodeURIComponent(vncticket)}`

            // Build authentication headers. PVE tickets use a cookie; API tokens use Authorization.
            const headers: Record<string, string> = {
                'Origin': proxmoxUrl.origin
            }
            if (authToken.startsWith('PVE:')) {
                headers['Cookie'] = `PVEAuthCookie=${encodeURIComponent(authToken)}`
            } else {
                headers['Authorization'] = authToken
            }

            // Create WebSocket to Proxmox
            const proxmoxWs = new WebSocket(proxmoxWsUrl, {
                headers,
                rejectUnauthorized: false
            })

            try {
                // Wait for Proxmox connection to open
                await new Promise<void>((resolve, reject) => {
                    let settled = false
                    const finish = (err?: Error) => {
                        if (settled) return
                        settled = true
                        clearTimeout(timer)
                        proxmoxWs.removeAllListeners()
                        if (err) reject(err)
                        else resolve()
                    }

                    const timer = setTimeout(() => {
                        console.error(`[vnc-ws] Timeout conectando con Proxmox para ${label}`)
                        finish(new Error('Tiempo de espera agotado conectando con Proxmox'))
                        proxmoxWs.on('error', () => {})
                        proxmoxWs.terminate()
                    }, 10000)

                    proxmoxWs.once('open', () => finish())

                    proxmoxWs.once('unexpected-response', (_request, response) => {
                        const status = response.statusCode ?? 0
                        console.error(
                            `[vnc-ws] Proxmox rechazó la conexión para ${label}: HTTP ${status} ${response.statusMessage || ''}`.trim()
                        )
                        response.resume?.()
                        finish(new Error(`Proxmox rechazó la conexión (HTTP ${status})`))
                        proxmoxWs.on('error', () => {})
                        proxmoxWs.terminate()
                    })

                    proxmoxWs.once('error', (error: Error) => {
                        console.error(`[vnc-ws] Error conectando con Proxmox para ${label}:`, error)
                        finish(new Error('No se pudo conectar con Proxmox'))
                    })

                    proxmoxWs.once('close', (code: number, reason: Buffer) => {
                        if (settled) return
                        console.error(
                            `[vnc-ws] Proxmox cerró la conexión antes de abrir para ${label}: ${code}${reason?.length ? ` ${reason.toString()}` : ''}`
                        )
                        finish(new Error('Proxmox cerró la conexión antes de tiempo'))
                    })
                })
            } catch (err) {
                proxmoxWs.removeAllListeners()
                throw err
            }

            // Store the connection
            proxmoxConnections.set(peer.id, proxmoxWs)

            // Handle Proxmox -> Client messages
            proxmoxWs.on('message', (data: Buffer) => {
                try {
                    peer.send?.(data)
                } catch (err) {
                    console.error(`[vnc-ws] Error enviando mensaje al cliente para ${label}:`, err)
                }
            })

            proxmoxWs.on('error', (error: Error) => {
                const wasTracked = proxmoxConnections.delete(peer.id)
                console.error(`[vnc-ws] Error en la conexión con Proxmox para ${label}:`, error)
                if (wasTracked) peer.close?.(1011, 'Error de conexión con Proxmox')
            })

            proxmoxWs.on('close', (code: number, reason: Buffer) => {
                const wasTracked = proxmoxConnections.delete(peer.id)
                if (!wasTracked) return
                if (code !== 1000) {
                    console.error(
                        `[vnc-ws] Proxmox cerró la conexión para ${label}: ${code}${reason?.length ? ` ${reason.toString()}` : ''}`
                    )
                }
                if (code === 1000 || code === 1001) {
                    peer.close?.(1000, 'Proxmox cerró la conexión')
                } else {
                    peer.close?.(1011, `Proxmox cerró la conexión (${code})`)
                }
            })

        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : 'Error desconocido'
            console.error(`[vnc-ws] Error preparando la conexión VNC para ${label}:`, err)
            peer.close?.(1011, truncateCloseReason(message))
        }
    },

    message(peer: PeerLike, message: unknown) {
        // Forward message from client to Proxmox
        const proxmoxWs = proxmoxConnections.get(peer.id)
        if (!proxmoxWs || proxmoxWs.readyState !== WebSocket.OPEN) return

        const m = message as Record<string, unknown>
        const raw = m?.rawData as Buffer | undefined
        try {
            if (raw) proxmoxWs.send(raw)
        } catch (err) {
            console.error('[vnc-ws] Error reenviando mensaje a Proxmox:', err)
        }
    },

    close(peer: PeerLike) {
        const proxmoxWs = proxmoxConnections.get(peer.id)
        if (proxmoxWs) {
            proxmoxConnections.delete(peer.id)
            proxmoxWs.close()
        }
    },

    error(peer: PeerLike) {
        const proxmoxWs = proxmoxConnections.get(peer.id)
        if (proxmoxWs) {
            proxmoxConnections.delete(peer.id)
            proxmoxWs.close()
        }
    }
})
