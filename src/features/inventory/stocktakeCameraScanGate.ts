/**
 * A failed decode is not proof that another physical item was presented.
 * Throughout a stocktake, a camera may automatically accept each code once.
 * Further presentations of a previously seen shared SKU require a deliberate
 * operator action. Individual labels still have server-side uniqueness.
 * A rejected enqueue must not consume a code.
 */
export class StocktakeCameraScanGate {
  private readonly accepted = new Set<string>()

  detected(code: string, now: number, enqueue = () => true): boolean {
    if (!code || !Number.isFinite(now) || this.accepted.has(code)) return false
    if (!enqueue()) return false
    this.accepted.add(code)
    return true
  }

  missing(_now: number): void {
    // Neither blur, darkness nor a missing frame proves a different piece.
  }

  hasAccepted(code: string): boolean {
    return this.accepted.has(code)
  }

  confirmRepeat(code: string, enqueue: () => boolean): boolean {
    return this.accepted.has(code) && enqueue()
  }

  reset(): void {
    this.accepted.clear()
  }
}
