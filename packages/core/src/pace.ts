/**
 * How sharp a moving picture can be. A device that cannot keep up gets fewer pixels, not fewer
 * pictures: without a graphics card nearly all the time of a picture goes into its pixels.
 */
/** Above this many milliseconds a picture came late, and below the second number it came in time */
const [LATE, SOON] = [27, 21];
/** Late pictures in a row before the sharpness goes down. A very late one counts for more, up to MOST */
const [PATIENCE, MOST] = [24, 8];
/** Pictures in time before it goes up again, and how long to wait after it went down */
const [CALM, WAIT] = [180, 15000];

export class Pace {
  /** Share of the pixels along each side: 1, 0.7 or 0.5 */
  quality = 1;
  private slow = 0;
  private fast = 0;
  private retry = 0;
  /** When the last picture came, or -1 while nothing plays */
  private last = -1;
  /** How many frames after a picture that a hand has made are still looked at */
  private left = 0;
  /** Tells that a picture was drawn at `t` milliseconds. */
  drawn(t: number, playing: boolean): void {
    const gap = this.last < 0 ? 0 : t - this.last;
    this.last = playing ? t : -1;
    if (playing && gap) this.count(gap, t);
  }
  /**
   * The same for a picture that a hand has made, with a slider for example. The time to the next one says nothing
   * here, since a hand may be slow. The frames of the page do: they come late while a picture is still being drawn.
   */
  moved(t: number): void {
    if (this.last < 0) this.last = t;
    this.left = 3;
  }
  /** Tells that the page had a frame at `t` milliseconds. Returns whether the next one is worth telling. */
  frame(t: number): boolean {
    const gap = t - this.last;
    if (this.last >= 0 && gap > 0) this.count(gap, t);
    this.last = --this.left > 0 ? t : -1;
    return this.left > 0;
  }
  private count(gap: number, t: number): void {
    this.fast = gap < SOON ? this.fast + 1 : Math.max(0, this.fast - 5);
    if (this.fast > CALM && this.quality < 1 && t >= this.retry) {
      this.quality = this.quality < 0.7 ? 0.7 : 1;
      this.fast = this.slow = 0;
    }
    // One long wait may be a tab that was in the background
    this.slow = Math.max(0, this.slow + (gap > LATE ? Math.min(MOST, gap / LATE) : -0.35));
    if (this.slow > PATIENCE - 1 && this.quality > 0.5) {
      // Far too late: half of the pixels would not do
      this.quality = this.quality > 0.7 && gap < LATE * 3 ? 0.7 : 0.5;
      this.fast = this.slow = 0;
      this.retry = t + WAIT;
    }
  }
}
