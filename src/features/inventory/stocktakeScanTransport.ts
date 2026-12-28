// A lost HTTP result does not prove that a stocktake scan failed.
export class UnknownStocktakeScanOutcome extends Error {
  constructor() {
    super('Нет подтверждения сохранения скана.')
    this.name = 'UnknownStocktakeScanOutcome'
  }
}

/** Retry a single logical scan; the caller must close over its original ID. */
export async function retryStocktakeScan<T>(send: () => Promise<T>, previouslyUnknown = false): Promise<T> {
  try {
    return await send()
  } catch (error) {
    if (!(error instanceof UnknownStocktakeScanOutcome) && !previouslyUnknown) throw error
    // Even a definitive rejection after an unknown result does not prove
    // that the original request did not commit (e.g. session status changed).
    try { return await send() } catch { throw new UnknownStocktakeScanOutcome() }
  }
}
