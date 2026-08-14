export type GachaProgressEvent = Record<string, unknown>

const DEFAULT_PAGE_EVENT_LIMIT = 160

const eventIdentity = (event: GachaProgressEvent): string => {
  const timestamp = Number(event.timestamp ?? 0)
  if (!timestamp) {
    return ''
  }

  return [
    timestamp,
    String(event.event ?? ''),
    String(event.typeId ?? ''),
    String(event.categoryId ?? ''),
    String(event.page ?? '')
  ].join(':')
}

export const appendGachaProgressEvent = (
  events: GachaProgressEvent[],
  event: GachaProgressEvent,
  pageEventLimit = DEFAULT_PAGE_EVENT_LIMIT
): GachaProgressEvent[] => {
  const identity = eventIdentity(event)
  if (identity && events.some((item) => eventIdentity(item) === identity)) {
    return events
  }

  const next = [...events, event]
  let pagesToRemove = Math.max(
    0,
    next.filter((item) => String(item.event ?? '') === 'pageFetched').length - pageEventLimit
  )

  if (pagesToRemove === 0) {
    return next
  }

  return next.filter((item) => {
    if (pagesToRemove > 0 && String(item.event ?? '') === 'pageFetched') {
      pagesToRemove -= 1
      return false
    }
    return true
  })
}
