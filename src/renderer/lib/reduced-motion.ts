const query = () => window.matchMedia('(prefers-reduced-motion: reduce)')

export function getReducedMotion(): boolean {
  return query().matches
}

export function subscribeReducedMotion(listener: () => void): () => void {
  const mq = query()
  mq.addEventListener('change', listener)
  return () => mq.removeEventListener('change', listener)
}
