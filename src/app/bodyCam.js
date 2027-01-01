// The little camera picture of body move (round 10, input/bodyMove.js): the player sees that their
// head and shoulders are in the camera's view, and whether where they stand is being followed.
// Mirrored, like a mirror. Browser only.

const CSS = `
.vbody{position:fixed;left:14px;bottom:52px;z-index:89;width:176px;border-radius:12px;overflow:hidden;background:#0a0f18;border:2px solid #26344d;box-shadow:0 6px 18px rgba(0,0,0,.45);font:600 11px/1.25 system-ui,-apple-system,sans-serif;color:#cfd7e3}
.vbody video{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;transform:scaleX(-1);background:#05080d}
.vbody p{margin:0;padding:5px 8px 6px;letter-spacing:.02em}
.vbody.ok{border-color:#d9f03a}
.vbody.settle{border-color:#7fb4ff}
.vbody.lost{border-color:#ff6b57}
.vbody.lost p{color:#ffb3a8}
`;

export function createBodyCam() {
  const style = document.createElement('style');
  style.textContent = CSS;
  const el = document.createElement('div');
  el.className = 'vbody';
  el.hidden = true;
  el.innerHTML = '<video muted playsinline autoplay></video><p></p>';
  document.head.append(style);
  document.body.append(el);
  const video = el.querySelector('video'), text = el.querySelector('p');
  let kind = '', said = '';
  return {
    el,
    /** Shows the camera's stream. */
    show(stream) {
      if (video.srcObject !== stream) video.srcObject = stream;
      video.play().catch(() => {});
      el.hidden = false;
    },
    /** kind: 'ok' | 'settle' | 'lost'. */
    state(k, msg) {
      if (k !== kind) { el.classList.remove('ok', 'settle', 'lost'); el.classList.add(k); kind = k; }
      if (msg !== said) { text.textContent = msg; said = msg; }
    },
    hide() { el.hidden = true; video.srcObject = null; },
  };
}
