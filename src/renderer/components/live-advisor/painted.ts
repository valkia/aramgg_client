// 在 Vue 更新后观察实际建议节点。局部列表、隐藏窗口和屏外内容不计为已显示。
export function observePaintedAdvice(target: () => Element | null, report: (state: 'visible' | 'closed') => void) {
  let done = false
  let intersecting = false
  let frame = 0
  let observer: IntersectionObserver | undefined
  const el = target()
  function stop() {
    observer?.disconnect()
    document.removeEventListener('visibilitychange', check)
    cancelAnimationFrame(frame)
    clearTimeout(timeout)
  }
  function check() {
    cancelAnimationFrame(frame)
    if (!el || !intersecting || done || document.visibilityState !== 'visible') return
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (done || !intersecting || target() !== el || !el.isConnected || document.visibilityState !== 'visible') return
        const rect = el.getBoundingClientRect()
        if (!rect.width || !rect.height || rect.bottom <= 0 || rect.right <= 0
          || rect.top >= window.innerHeight || rect.left >= window.innerWidth) return
        if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return
        done = true
        stop()
        report('visible')
      })
    })
  }
  const timeout = setTimeout(() => { done = true; stop() }, 15000)
  if (el && typeof IntersectionObserver !== 'undefined') {
    observer = new IntersectionObserver(entries => {
      const last = entries[entries.length - 1]
      intersecting = !!last?.isIntersecting && last.intersectionRatio > 0
      check()
    })
    observer.observe(el)
    document.addEventListener('visibilitychange', check)
  }
  return () => {
    stop()
    if (!done) report('closed')
    done = true
  }
}
