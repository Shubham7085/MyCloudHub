// Accurate upload-speed measurement.
//
// Why not XHR `upload.onprogress` bytes? `event.loaded` counts bytes the
// browser has accepted into its socket buffers, not bytes that crossed
// the network. On a fast Wi-Fi link with large chunks the browser buffers
// far ahead of the real uplink, so progress races, then stalls at the end
// of the chunk waiting for Google's response. Sampling that over a short
// window (and summing per-file samples) showed roughly DOUBLE the phone's
// real network speed (10.4 MB/s displayed vs 5.6 MB/s actual).
//
// Fix: measure only server-confirmed bytes (Google's 308/200 response for
// a chunk, or a completed file) over a rolling window. Confirmed bytes
// cannot run ahead of the wire, and the window averages burst + stall,
// so the result tracks the true throughput. The same tracker instance
// feeds the in-app widget and the system notification, so they agree.

export class RollingSpeedTracker {
  private samples: { at: number; bytes: number }[] = [];
  private credited = 0;
  private lastConfirmed: number | null = null;

  constructor(
    private windowMs = 12000,
    private minSpanMs = 2000,
  ) {}

  reset() {
    this.samples = [];
    this.credited = 0;
    this.lastConfirmed = null;
  }

  // Forget timing (e.g. after pause) without forgetting byte credit, so
  // paused time does not drag the measured speed down.
  resetClock() {
    this.samples = [];
  }

  /**
   * Observe the cumulative server-confirmed byte count for one stream.
   * The first observation is a baseline only (a resumed upload's existing
   * offset was not uploaded now, so it must not count as speed).
   * Returns bytes/second, or undefined until enough time has spanned.
   */
  observeConfirmed(confirmedBytes: number, nowMs: number): number | undefined {
    if (this.lastConfirmed === null) {
      this.lastConfirmed = confirmedBytes;
    } else if (confirmedBytes > this.lastConfirmed) {
      this.credited += confirmedBytes - this.lastConfirmed;
      this.lastConfirmed = confirmedBytes;
    }
    return this.observeCredited(nowMs);
  }

  /**
   * Add newly confirmed bytes from any stream (aggregate tracker) and
   * return the rolling bytes/second. Call with 0 on progress ticks so the
   * window keeps sliding during stalls and the speed decays honestly
   * instead of freezing at the last burst value.
   */
  addConfirmed(deltaBytes: number, nowMs: number): number | undefined {
    if (deltaBytes > 0) this.credited += deltaBytes;
    return this.observeCredited(nowMs);
  }

  speedAt(nowMs: number): number | undefined {
    return this.observeCredited(nowMs);
  }

  private observeCredited(nowMs: number): number | undefined {
    const last = this.samples[this.samples.length - 1];
    if (!last || nowMs > last.at) {
      this.samples.push({ at: nowMs, bytes: this.credited });
    } else if (nowMs === last.at) {
      last.bytes = this.credited;
    }
    // Prune samples older than the window, but keep the newest sample at
    // or before the window start so the span stays close to windowMs.
    const cutoff = nowMs - this.windowMs;
    while (this.samples.length > 2 && this.samples[1].at <= cutoff) {
      this.samples.shift();
    }
    const first = this.samples[0];
    const spanMs = nowMs - first.at;
    if (!first || spanMs < this.minSpanMs) return undefined;
    const delta = this.credited - first.bytes;
    if (delta <= 0) return 0;
    return delta / (spanMs / 1000);
  }
}

// Adaptive chunk sizing: target ~4 seconds of data per chunk at the
// measured confirmed rate. Too-small chunks waste time in round-trip
// gaps between chunks (speed sags); too-large chunks buffer far ahead
// of the uplink, stall at chunk end, and cost more to re-send after a
// drop. Sizes stay multiples of 256 KB as Drive requires, 4–32 MB.
export const MIN_CHUNK = 4 * 1024 * 1024;
export const MAX_CHUNK = 32 * 1024 * 1024;
export function adaptiveChunkSize(confirmedBytes: number, seconds: number): number {
  if (!(confirmedBytes > 0) || !(seconds > 0)) return 8 * 1024 * 1024;
  const rate = confirmedBytes / seconds;
  const target = rate * 4;
  const step = 256 * 1024;
  const rounded = Math.round(target / step) * step;
  return Math.min(MAX_CHUNK, Math.max(MIN_CHUNK, rounded));
}

// Weighted upload parallelism: many small files in parallel hide
// per-file session/setup latency and keep the uplink saturated, while
// large files are capped so they do not split the link into crawls.
// Budget 8: small (<10 MB) cost 1, medium (<50 MB) cost 2, large cost 4
// => up to 8 small, 4 medium, or 2 large files at once, or a mix.
export const UPLOAD_SLOT_BUDGET = 8;
export function uploadSlotCost(totalBytes: number): number {
  if (totalBytes >= 50 * 1024 * 1024) return 4;
  if (totalBytes >= 10 * 1024 * 1024) return 2;
  return 1;
}
