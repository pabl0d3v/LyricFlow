/** Damped spring, integrated with semi-implicit Euler (stable at 60–240 Hz). */
export class Spring {
  value: number
  velocity = 0
  target: number
  private pendingTarget: number | null = null
  private pendingAt = 0

  constructor(
    initial: number,
    public stiffness = 170,
    public damping = 26
  ) {
    this.value = initial
    this.target = initial
  }

  /** Move the target, optionally after a delay (used for staggered line motion). */
  setTarget(target: number, delayMs = 0, now = performance.now()): void {
    if (delayMs <= 0) {
      this.target = target
      this.pendingTarget = null
    } else {
      this.pendingTarget = target
      this.pendingAt = now + delayMs
    }
  }

  snap(value: number): void {
    this.value = value
    this.target = value
    this.velocity = 0
    this.pendingTarget = null
  }

  /** Advances the simulation; returns true while still moving. */
  step(dtMs: number, now = performance.now()): boolean {
    if (this.pendingTarget !== null && now >= this.pendingAt) {
      this.target = this.pendingTarget
      this.pendingTarget = null
    }
    let remaining = Math.min(dtMs, 64) / 1000
    while (remaining > 0) {
      const h = Math.min(remaining, 1 / 120)
      const accel = -this.stiffness * (this.value - this.target) - this.damping * this.velocity
      this.velocity += accel * h
      this.value += this.velocity * h
      remaining -= h
    }
    const settled = Math.abs(this.value - this.target) < 0.05 && Math.abs(this.velocity) < 0.05
    if (settled) {
      this.value = this.target
      this.velocity = 0
    }
    return !settled || this.pendingTarget !== null
  }
}

/** Critical-ish damping from stiffness and a damping ratio ζ. */
export const dampingFor = (stiffness: number, zeta: number): number => 2 * Math.sqrt(stiffness) * zeta
