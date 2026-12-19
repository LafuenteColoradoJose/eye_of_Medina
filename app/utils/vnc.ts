/**
 * Carga bajo demanda el cliente noVNC desde CDN.
 * Aislado en un helper para poder sustituirlo en tests sin descargar el bundle.
 */
export type RfbConstructor = new (
  container: HTMLElement,
  url: string,
  options?: { credentials?: { password?: string } }
) => {
  addEventListener?: (event: string, callback: (event: unknown) => void) => void
  disconnect?: () => void
  sendCtrlAltDel?: () => void
  scaleViewport?: boolean
  resizeSession?: boolean
  focus?: () => void
}

export const loadRfb = async (): Promise<RfbConstructor> => {
  // @ts-expect-error dynamic import of CDN bundle
  const module = await import('https://esm.sh/@novnc/novnc@1.5.0/lib/rfb.js?bundle')
  return module.default as RfbConstructor
}
