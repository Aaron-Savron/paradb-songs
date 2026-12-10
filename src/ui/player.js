import { $ } from './dom.js';

// One shared <audio> element: starting a preview stops the one before it.
const audio = $('#player');
let current = null; // { key, button }

function setPlaying(button, playing) {
  if (!button) return;
  button.classList.toggle('playing', playing);
  button.setAttribute('aria-label', playing ? 'Stop preview' : 'Play preview');
  button.title = playing ? 'Stop preview' : 'Play preview';
}

export function togglePreview(song, button) {
  if (current?.key === song.key) {
    stopPreview();
    return;
  }
  stopPreview();
  current = { key: song.key, button };
  audio.src = song.preview;
  audio.volume = 0.8;
  setPlaying(button, true);
  audio.play().catch(() => stopPreview());
}

export function stopPreview() {
  if (!current) return;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  setPlaying(current.button, false);
  current.button?.style.removeProperty('--played');
  current = null;
}

// Rows get rebuilt on every search, so re-attach the playing state if the
// same song comes back into view.
export function adoptButton(key, button) {
  if (current?.key === key) {
    current.button = button;
    setPlaying(button, true);
  }
}

// Drives the thin progress line under the cover of the song that's playing.
audio.addEventListener('timeupdate', () => {
  if (!current?.button || !audio.duration) return;
  current.button.style.setProperty('--played', `${(audio.currentTime / audio.duration) * 100}%`);
});
audio.addEventListener('ended', stopPreview);
audio.addEventListener('error', stopPreview);
