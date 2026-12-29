/** Allows short bursts, then a steady rate */
export class RateLimiter {
  private tokens: number;
  private last: number;

  constructor(private readonly burst: number, private readonly perSecond: number) {
    this.tokens = burst;
    this.last = Date.now();
  }

  /** Count one message; false once there have been too many */
  take(): boolean {
    const now = Date.now();
    this.tokens = Math.min(this.burst, this.tokens + (now - this.last) / 1000 * this.perSecond);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens--;
    return true;
  }
}
