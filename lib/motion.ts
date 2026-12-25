// Shared by the downloaded projects and the isolated preview. This script never
// includes text, styles, or scripts from the submitted website.
export const motionScript = String.raw`(() => {
  const root = document.documentElement
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const selector = '[data-fp-reveal]'
  let observer
  let started = false
  let frame = 0
  let destination = 0
  let previous = 0
  let lastTime = 0

  // Preserve native touch momentum, horizontal gestures, zoom and scrollable panels.
  function stop() {
    cancelAnimationFrame(frame)
    frame = 0
  }
  function tick(time) {
    if (Math.abs(scrollY - previous) > 2 || reduced.matches) return stop()
    const dt = Math.min(64, Math.max(1, time - lastTime))
    lastTime = time
    destination = Math.min(destination, Math.max(0, root.scrollHeight - innerHeight))
    const rest = destination - scrollY
    const amount = rest * (1 - Math.exp(-dt / 122))
    const next = Math.abs(rest) < 1.5 ? destination :
      scrollY + Math.sign(rest) * Math.max(1, Math.abs(amount))
    scrollTo({top: next, behavior: 'instant'})
    previous = scrollY
    if (Math.abs(previous - destination) < 1) stop()
    else frame = requestAnimationFrame(tick)
  }
  function wheel(event) {
    if (event.defaultPrevented || !event.cancelable || event.ctrlKey || event.metaKey ||
        event.shiftKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return
    for (const node of event.composedPath()) {
      if (node === document.body || node === root) break
      if (!(node instanceof Element)) continue
      if (node.matches('textarea,select,input,[contenteditable],[data-fp-open]') ||
          (node.scrollHeight > node.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(node).overflowY))) {
        stop()
        return
      }
    }
    if ([root, document.body].some(node => /hidden|clip/.test(getComputedStyle(node).overflowY))) return
    const max = root.scrollHeight - innerHeight
    if (max <= 0) return
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1
    const delta = event.deltaY * unit
    if (frame && (destination - scrollY) * delta < 0) stop()
    const target = Math.max(0, Math.min(max, (frame ? destination : scrollY) + delta))
    if (!frame && target === scrollY) return
    event.preventDefault()
    destination = target
    if (!frame) {
      previous = scrollY
      lastTime = performance.now() - 8
      frame = requestAnimationFrame(tick)
    }
  }

  function reveal(entries) {
    const visible = entries.filter(entry => entry.isIntersecting)
    visible.sort((a,b) => a.boundingClientRect.top - b.boundingClientRect.top ||
                          a.boundingClientRect.left - b.boundingClientRect.left)
    let row = -Infinity, index = 0
    for (const entry of visible) {
      const rect = entry.boundingClientRect
      if (rect.top - row > 90) {
        row = rect.top
        index = 0
      }
      observer.unobserve(entry.target)
      entry.target.dataset.fpShown = String(Math.min(4,index++))
    }
  }

  function configure() {
    stop()
    observer?.disconnect()
    removeEventListener('wheel', wheel)
    root.removeAttribute('data-fp-motion')
    if (reduced.matches || !('IntersectionObserver' in window)) return
    observer = new IntersectionObserver(reveal)
    document.querySelectorAll(selector + ':not([data-fp-shown])').forEach(node => observer.observe(node))
    root.setAttribute('data-fp-motion','')
    addEventListener('wheel', wheel, {passive:false})
  }
  function start() {
    if (started) return configure()
    started = true
    configure()
    reduced.addEventListener('change', configure)
    for (const name of ['keydown','pointerdown','touchstart','hashchange','pagehide','resize']) {
      addEventListener(name, stop, {passive:true})
    }
    document.addEventListener('focusin', event => {
      stop()
      const node = event.target.closest(selector)
      if (node && !node.hasAttribute('data-fp-shown')) {
        observer?.unobserve(node)
        node.dataset.fpShown = 'focus'
      }
    })
  }
  // Arm before first paint. Without scripting or observer support all text stays visible.
  if (!reduced.matches && 'IntersectionObserver' in window) root.setAttribute('data-fp-motion','')
  if (document.currentScript?.hasAttribute('data-next-motion')) {
    addEventListener('fp:ready', start)
    document.addEventListener('DOMContentLoaded', () => setTimeout(() => { if (!started) start() }, 1500), {once:true})
  } else document.addEventListener('DOMContentLoaded',start,{once:true})
})()
`
