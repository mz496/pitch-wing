/** Exponential glide rate toward the target note (1/s), fitted from the reference recording. */
export const BIRD_SMOOTHING_RATE = 9;

/** How far (in semitones) the voice must drift from the current note before the bird switches notes. */
export const SNAP_HYSTERESIS = 0.62;

/**
 * The bird sits on whole semitones. Returns the note the bird should aim for given the current target
 * and a continuous pitch (in semitones, any reference), only moving once the voice is clearly closer
 * to another note.
 */
export function snapTarget(currentTarget: number, pitch: number): number {
  return Math.abs(pitch - currentTarget) > SNAP_HYSTERESIS ? Math.round(pitch) : currentTarget;
}
