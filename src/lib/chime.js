// A two-note chime made in the browser, so there is no sound file to download.
// Browsers stay silent until the page has been tapped once.
let audio;

export async function unlockChime() {
  audio ||= new AudioContext();
  await audio.resume();
}

export function chime() {
  if (!audio || audio.state !== "running") return;
  [
    [880, 0],
    [659, 0.35],
  ].forEach(([frequency, delay]) => {
    const start = audio.currentTime + delay;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0.5, start);
    volume.gain.exponentialRampToValueAtTime(0.001, start + 0.9);
    tone.connect(volume).connect(audio.destination);
    tone.start(start);
    tone.stop(start + 0.9);
  });
}
