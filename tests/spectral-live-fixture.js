// Deterministic, front-facing dancer. The browser test moves one wrist.
import { GestureRecognizer as Hands } from '/tests/vision-fixture.js';
export { FilesetResolver } from '/tests/vision-fixture.js';

export const GestureRecognizer = { async createFromOptions(...args) {
  const fixture = await Hands.createFromOptions(...args);
  return { recognizeForVideo() {
    if (window.missingHands) return { landmarks: [], worldLandmarks: [] };
    const result = fixture.recognizeForVideo();
    // Closed in world coordinates even though the projected hand looks extended.
    result.worldLandmarks = result.landmarks.map(hand =>
      hand.map((_, i) => ({ x: 0, y: 0, z: i ? .1 : 0 })));
    return result;
  } };
} };

const joints = { 0: [0, -.68], 7: [.07, -.7], 8: [-.07, -.7],
  11: [.18, -.5], 12: [-.18, -.5], 13: [.22, -.25], 14: [-.22, -.25],
  15: [.24, 0], 16: [-.24, 0], 23: [.1, 0], 24: [-.1, 0],
  25: [.1, .45], 26: [-.1, .45], 27: [.1, .85], 28: [-.1, .85] };

export const PoseLandmarker = { async createFromOptions() {
  return { close() {}, detectForVideo(video, now, callback) {
    const world = Array.from({ length: 33 }, (_, i) => {
      const [x, y] = joints[i] || [0, 0];
      return { x, y: i === 15 ? window.wristHeight || 0 : y, z: 0, visibility: 1 };
    });
    const image = world.map(p => ({ ...p, x: .5 + p.x * .4, y: .55 + p.y * .4 }));
    callback({ landmarks: [image], worldLandmarks: [world] });
  } };
} };
