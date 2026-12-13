export const SCORE_MAX = 99;

const DELAY_MS = 120;
const FILL_MS = 1100;
const BAND_START = 0.84;

/** One clock for the stroke, rounded digits and final band. The assessment supplies the score. */
export function cadenceScoreFrame(score: number, elapsedMs: number) {
    const t = score === 0 ? 1 : Math.min(1, Math.max(0, (elapsedMs - DELAY_MS) / FILL_MS));
    const arc = score * (t + t * (1 - t) * (1.5 * t - 0.55));
    return {
        arc,
        number: Math.round(arc),
        bandOpacity: Math.max(0, (t - BAND_START) / (1 - BAND_START)),
        done: t === 1,
    };
}
