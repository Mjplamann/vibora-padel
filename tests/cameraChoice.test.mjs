// Which camera follows the player (tracking/camera.js): never one worn on the player's own head,
// and with a racket in the hand next to the computer, the computer's own camera first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyCamera, preferredCamera } from '../src/tracking/camera.js';

test('glasses: a camera on display glasses is never picked, and next to the computer its own camera comes first', () => {
  const g = classifyCamera('VITURE Beast Camera');
  assert.equal(g.kind, 'wearable');
  assert.equal(g.unsuitable, true);
  const cams = [
    { deviceId: 'a', label: 'USB Camera', ...classifyCamera('USB Camera') },
    { deviceId: 'b', label: 'FaceTime HD Camera', ...classifyCamera('FaceTime HD Camera') },
    { deviceId: 'c', label: 'VITURE Beast Camera', ...g },
  ];
  assert.equal(preferredCamera(cams).deviceId, 'a', 'full-body play keeps a dedicated webcam first');
  assert.equal(preferredCamera(cams, { near: true }).deviceId, 'b', 'with a racket by the Mac, the Mac\'s own camera');
  assert.equal(preferredCamera([cams[2], cams[1]]).deviceId, 'b', 'a glasses camera is passed over');
  assert.equal(preferredCamera([cams[2]]).deviceId, 'c', 'unless it is the only camera there is');
});
