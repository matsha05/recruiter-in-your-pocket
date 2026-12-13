import assert from "node:assert/strict";
import { cadenceScoreFrame, SCORE_MAX } from "../components/report/cadence-score-frame";

const initial = { arc: 0, number: 0, bandOpacity: 0, done: false };
for (const elapsed of [0, 119, 120]) {
    assert.deepEqual(cadenceScoreFrame(75, elapsed), initial);
}
assert.deepEqual(cadenceScoreFrame(75, 670), { ...initial, arc: 41.25, number: 41 });
assert.equal(cadenceScoreFrame(75, 1044).bandOpacity, 0);
assert.ok(Math.abs(cadenceScoreFrame(75, 1132).bandOpacity - 0.5) < 1e-12);
assert.deepEqual(cadenceScoreFrame(0, 0), { arc: 0, number: 0, bandOpacity: 1, done: true });

for (let score = 1; score <= SCORE_MAX; score++) {
    let prior = 0;
    for (let ms = 0; ms < 1220; ms += 8) {
        const frame = cadenceScoreFrame(score, ms);
        assert.ok(frame.arc >= prior && frame.arc <= score);
        assert.equal(frame.number, Math.round(frame.arc));
        assert.equal(frame.done, false);
        prior = frame.arc;
    }
    for (const elapsed of [1220, 5000]) {
        assert.deepEqual(cadenceScoreFrame(score, elapsed), { arc: score, number: score, bandOpacity: 1, done: true });
    }
}
console.log("Cadence score timing passed.");
