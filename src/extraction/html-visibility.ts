export const gateSelector = [
  'dialog[open]', '[role="dialog"]', '[role="alertdialog"]', '[aria-modal="true"]',
  '[id*="paywall" i]', '[class*="paywall" i]', '[data-testid*="paywall" i]',
  '[data-component*="paywall" i]', '[id*="regwall" i]', '[class*="regwall" i]',
  '.subscription-gate', '.registration-wall', '.article-gate', '[data-access="denied"]',
  '.consent-wall', '[data-testid*="consent-wall" i]', '.cf-challenge', '#challenge-form',
].join(',')

export const gateCopy = /\b(?:subscrib(?:e|ers?)\s+(?:now\s+)?(?:to (?:continue|read|access|unlock)|only)|(?:sign|log)\s*in\s+to\s+(?:continue|read|access)|(?:register|create an account)\s+to\s+(?:continue|read|access)|already a subscriber|subscription (?:is )?required|continue reading with a subscription|unlock (?:this|the full) article|this (?:article|story|content) is (?:only |exclusive(?:ly)? )?(?:available to|for) (?:our )?(?:paid )?(?:subscribers|members)|access denied|verify (?:that )?you are human|checking your browser|you must (?:accept|enable) cookies|(?:accept|allow) cookies to (?:continue|read)|consent required|before you continue)\b/i

export const explicitPreview = '[data-article-preview], .article-preview, .article-teaser, [data-testid="article-preview"]'

function renderedStyle(node: Element) {
  return node.ownerDocument.defaultView?.getComputedStyle(node)
}

export function elementHidden(node: Element) {
  if (node.matches('[hidden],[aria-hidden="true"],input[type="hidden"],dialog:not([open])')) return true
  const style = renderedStyle(node)
  return style?.display === 'none' || style?.visibility === 'hidden' ||
    style?.visibility === 'collapse' || style?.contentVisibility === 'hidden' || style?.opacity === '0' ||
    /^inset\(50%\)/.test(style?.clipPath ?? '') || /^rect\(0px(?:,\s*0px){3}\)$/.test(style?.clip ?? '') ||
    (node instanceof HTMLElement && node.style.display === 'none')
}

export function isRendered(node: Element) {
  for (let current: Element | null = node; current; current = current.parentElement) {
    if (elementHidden(current)) return false
    const parent: Element | null = current.parentElement
    if (parent?.matches('details:not([open])') && !current.matches('summary')) return false
  }
  return true
}

export function clipsText(node: Element) {
  const style = renderedStyle(node)
  if (!style) return false
  const clamp = style.getPropertyValue('-webkit-line-clamp') || style.getPropertyValue('line-clamp')
  if (parseInt(clamp, 10) > 0) return true
  return /^(?:hidden|clip)$/.test(style.overflowY || style.overflow) &&
    node.scrollHeight > node.clientHeight + 2
}

export function findGate(doc: Document) {
  for (const gate of doc.querySelectorAll(gateSelector)) {
    if (!isRendered(gate)) continue
    const text = gate.textContent?.trim() ?? ''
    const structural = gate.matches('[data-access="denied"],.cf-challenge,#challenge-form,.consent-wall')
    if (structural || (text.length <= 3500 && gateCopy.test(text))) return gate
  }
  for (const control of doc.querySelectorAll('main button, main h1, main h2, article button, article [role="button"]')) {
    const text = control.textContent?.trim() ?? ''
    if (text.length <= 160 && gateCopy.test(text) && isRendered(control)) return control
  }
  return undefined
}
