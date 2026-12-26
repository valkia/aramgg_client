type Outcome = 'visible' | 'closed' | 'timeout'
type Transport = (ticket: string, body: string) => Promise<number>
const ticketFormat = /^[a-f0-9]{32}\.\d{13}\.[a-f0-9]{64}$/

// 票据只在主进程内存保留，渲染进程仅能回传已有的本地观察号。
export function createDisplayReceipts(send: Transport, enabled: () => boolean) {
  const pending = new Map<string, { started: number; ticket: string; closedAt?: number; timer: ReturnType<typeof setTimeout> }>()
  async function finish(id: string, outcome: Outcome) {
    const entry = pending.get(id)
    if (!entry) return
    clearTimeout(entry.timer)
    pending.delete(id)
    const ms = (outcome === 'closed' ? entry.closedAt ?? Date.now() : Date.now()) - entry.started
    const body = outcome + ':' + (ms < 1000 ? 'lt1s' : ms < 5000 ? '1_5s' : 'ge5s')
    // 服务用量在后台异步入库。只允许相同回执重发，不重做建议请求。
    for (const wait of [0, 600, 2000]) {
      if (wait) await new Promise(resolve => setTimeout(resolve, wait))
      try {
        if (!enabled() || await send(entry.ticket, body) !== 202) return
      } catch { return }
    }
  }
  return {
    begin(id: string, ticket: string) {
      if (!ticketFormat.test(ticket) || pending.has(id) || pending.size >= 64) return false
      const timer = setTimeout(() => {
        void finish(id, pending.get(id)?.closedAt !== undefined ? 'closed' : 'timeout')
      }, 15000)
      pending.set(id, { started: Date.now(), ticket, timer })
      return true
    },
    report(id: unknown, outcome: unknown) {
      if (typeof id !== 'string') return
      const entry = pending.get(id)
      if (!entry) return
      // 同一份建议可能同时给主窗口和悬浮窗，不能因其中一个关闭就覆盖另一个窗口的可见结果。
      if (outcome === 'closed') entry.closedAt ??= Date.now()
      if (outcome === 'visible') void finish(id, 'visible')
    },
  }
}
