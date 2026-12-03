/** Emergency tools that work offline: flashlight (camera torch) and a loud siren. */

let torchTrack: MediaStreamTrack | null = null;
/** Bumped on every call: a slow "on" that a later call overtook must not leave the camera running. */
let torchCall = 0;

/** Turns the camera LED on/off. Returns false when the device/browser has no torch control. */
export async function setTorch(on: boolean): Promise<boolean> {
  const mine = ++torchCall;
  try {
    if (!on) {
      torchTrack?.stop();
      torchTrack = null;
      return true;
    }
    if (torchTrack) return true; // already on
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const track = stream.getVideoTracks()[0];
    const caps = track.getCapabilities?.() as MediaTrackCapabilities & { torch?: boolean };
    if (!caps?.torch) {
      track.stop();
      return false;
    }
    await track.applyConstraints({ advanced: [{ torch: true } as MediaTrackConstraintSet] });
    if (mine !== torchCall) {
      // Turned off (or on again) while the camera was starting: release this one.
      track.stop();
      return false;
    }
    (torchTrack as MediaStreamTrack | null)?.stop(); // another call may have set one meanwhile
    torchTrack = track;
    return true;
  } catch {
    return false;
  }
}

let audio: { ctx: AudioContext; timer: ReturnType<typeof setInterval> } | null = null;

/** Siren sweeping 600-1400 Hz at full volume. */
export function setAlarm(on: boolean): void {
  if (!on) {
    if (audio) {
      clearInterval(audio.timer);
      void audio.ctx.close();
      audio = null;
    }
    return;
  }
  if (audio) return;
  const ctx = new AudioContext();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'square';
  gain.gain.value = 1;
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  let up = true;
  const sweep = () => {
    const now = ctx.currentTime;
    osc.frequency.cancelScheduledValues(now);
    osc.frequency.setValueAtTime(up ? 600 : 1400, now);
    osc.frequency.linearRampToValueAtTime(up ? 1400 : 600, now + 0.6);
    up = !up;
  };
  sweep();
  audio = { ctx, timer: setInterval(sweep, 600) };
}
