/**
 * KidSpin sound engine. Every sound except the "Yay" clip is synthesized here with the
 * Web Audio API, so there are no third-party sound files to license.
 *
 * One shared AudioContext is used for everything. Browsers only allow audio after a tap,
 * so call unlockAudio() from a tap handler (the Spin button does this).
 */

type Ctx = AudioContext;
let ctx: Ctx | null = null;
let noise: AudioBuffer | null = null;
let master: GainNode | null = null;

export function getAudio(): { ctx: Ctx; out: GainNode } | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!ctx) {
      const Ctor = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor() as Ctx;
      // A gentle limiter keeps layered sounds from clipping on phone speakers
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 8;
      comp.ratio.value = 6;
      comp.attack.value = 0.002;
      comp.release.value = 0.12;
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(comp);
      comp.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return { ctx, out: master! };
  } catch {
    return null;
  }
}

/** Call from a tap/click so later sounds are allowed to play. */
export function unlockAudio(): void {
  const a = getAudio();
  if (!a) return;
  // A silent blip is what actually unlocks audio on iOS
  const src = a.ctx.createBufferSource();
  src.buffer = a.ctx.createBuffer(1, 1, 22050);
  src.connect(a.out);
  src.start(0);
}

function noiseBuffer(c: Ctx): AudioBuffer {
  if (noise && noise.sampleRate === c.sampleRate) return noise;
  const len = Math.floor(c.sampleRate * 1.5);
  noise = c.createBuffer(1, len, c.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return noise;
}

function env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

/** Glassy FM bell, the core of the modern "ding" sounds. */
function bell(c: Ctx, out: AudioNode, freq: number, t: number, vol: number, decay = 0.6, ratio = 3.5) {
  const car = c.createOscillator();
  const mod = c.createOscillator();
  const modGain = c.createGain();
  const g = c.createGain();
  car.type = 'sine';
  mod.type = 'sine';
  car.frequency.value = freq;
  mod.frequency.value = freq * ratio;
  modGain.gain.setValueAtTime(freq * 1.6, t);
  modGain.gain.exponentialRampToValueAtTime(freq * 0.05, t + decay * 0.6);
  mod.connect(modGain).connect(car.frequency);
  car.connect(g).connect(out);
  env(g, t, vol, 0.004, decay);
  car.start(t);
  mod.start(t);
  car.stop(t + decay + 0.05);
  mod.stop(t + decay + 0.05);
}

/** Round, woody "pop" (like a marimba or a bubble). */
function pop(c: Ctx, out: AudioNode, freq: number, t: number, vol: number, decay = 0.18) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(freq * 1.5, t);
  o.frequency.exponentialRampToValueAtTime(freq, t + 0.025);
  o.connect(g).connect(out);
  env(g, t, vol, 0.003, decay);
  o.start(t);
  o.stop(t + decay + 0.05);

  const o2 = c.createOscillator();
  const g2 = c.createGain();
  o2.type = 'sine';
  o2.frequency.value = freq * 4;
  o2.connect(g2).connect(out);
  env(g2, t, vol * 0.18, 0.002, decay * 0.3);
  o2.start(t);
  o2.stop(t + decay);
}

/** Filtered noise sweep, used for the whoosh. */
function swoosh(c: Ctx, out: AudioNode, t: number, dur: number, from: number, to: number, vol: number) {
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 1.4;
  bp.frequency.setValueAtTime(from, t);
  bp.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.55);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp).connect(g).connect(out);
  src.start(t);
  src.stop(t + dur + 0.05);
}

/** Tiny bright "tk" for each peg the pointer passes while the wheel turns. */
let lastTick = -1;
export function playTick(volume = 0.35, pitch = 1): void {
  const a = getAudio();
  if (!a || a.ctx.state !== 'running') return;
  const { ctx: c, out } = a;
  const t = c.currentTime;
  if (t - lastTick < 0.03) return; // very fast spins would turn into a buzz
  lastTick = t;

  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  const hp = c.createBiquadFilter();
  hp.type = 'bandpass';
  hp.frequency.value = 4200 * pitch;
  hp.Q.value = 3;
  const g = c.createGain();
  env(g, t, volume * 2.2, 0.001, 0.025);
  src.connect(hp).connect(g).connect(out);
  src.start(t, Math.random());
  src.stop(t + 0.04);

  const o = c.createOscillator();
  const og = c.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(1900 * pitch, t);
  o.frequency.exponentialRampToValueAtTime(1100 * pitch, t + 0.03);
  o.connect(og).connect(out);
  env(og, t, volume * 1.3, 0.001, 0.035);
  o.start(t);
  o.stop(t + 0.05);
}

/** Rising whoosh with a two-note sparkle when the wheel starts. */
export function playSpinStartSound(volume: number = 0.4): void {
  const a = getAudio();
  if (!a) return;
  const { ctx: c, out } = a;
  const t = c.currentTime + 0.01;
  swoosh(c, out, t, 0.45, 500, 4500, volume * 0.9);
  pop(c, out, 523.25, t, volume * 0.7, 0.14); // C5
  pop(c, out, 783.99, t + 0.08, volume * 0.7, 0.2); // G5
  bell(c, out, 1567.98, t + 0.16, volume * 0.25, 0.35, 2); // G6 shimmer
}

/** Soft two-note "ta-da" when the chore or fighting wheel lands. Upbeat but not a party. */
export function playMotivationalSuccessSound(volume: number = 0.5): void {
  const a = getAudio();
  if (!a) return;
  const { ctx: c, out } = a;
  const t = c.currentTime + 0.01;
  pop(c, out, 392.0, t, volume * 0.8, 0.16); // G4
  pop(c, out, 587.33, t + 0.11, volume * 0.8, 0.3); // D5
  bell(c, out, 1174.66, t + 0.11, volume * 0.22, 0.5, 3); // D6
}

/** Deep timpani-style boom. */
function boom(c: Ctx, out: AudioNode, freq: number, t: number, vol: number, decay = 1.2) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(freq * 1.8, t);
  o.frequency.exponentialRampToValueAtTime(freq, t + 0.08);
  o.connect(g).connect(out);
  env(g, t, vol, 0.004, decay);
  o.start(t);
  o.stop(t + decay + 0.05);
}

/** Low rumble (filtered noise), like distant thunder. */
function rumble(c: Ctx, out: AudioNode, t: number, dur: number, vol: number) {
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  src.loop = true;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 180;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.15);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(lp).connect(g).connect(out);
  src.start(t);
  src.stop(t + dur + 0.05);
}

/**
 * Muted "wah" trombone note: scoops up into the pitch, the filter opens and closes like a
 * plunger mute, and long notes sag flat with a slow, wobbly vibrato.
 */
function wahNote(c: Ctx, out: AudioNode, freq: number, t: number, vol: number, dur: number, opts: { sag?: number; wobble?: number } = {}) {
  const g = c.createGain();
  const bp = c.createBiquadFilter();
  bp.type = 'lowpass';
  bp.Q.value = 7;
  // "Wah": filter opens fast, then closes as the note ends
  bp.frequency.setValueAtTime(freq * 1.2, t);
  bp.frequency.exponentialRampToValueAtTime(freq * 5, t + Math.min(0.12, dur * 0.3));
  bp.frequency.exponentialRampToValueAtTime(freq * 1.1, t + dur);
  bp.connect(g).connect(out);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.04);
  g.gain.setValueAtTime(vol, t + dur * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let depth: GainNode | null = null;
  if (opts.wobble) {
    const lfo = c.createOscillator();
    depth = c.createGain();
    lfo.frequency.setValueAtTime(4, t);
    lfo.frequency.linearRampToValueAtTime(6.5, t + dur);
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(freq * opts.wobble, t + dur * 0.6);
    lfo.connect(depth);
    lfo.start(t);
    lfo.stop(t + dur + 0.05);
  }
  for (const [type, detune, level] of [['sawtooth', -6, 0.5], ['sawtooth', 6, 0.5], ['triangle', 0, 0.6]] as const) {
    const o = c.createOscillator();
    o.type = type;
    o.detune.value = detune;
    o.frequency.setValueAtTime(freq * 0.94, t); // scoop up into the note
    o.frequency.exponentialRampToValueAtTime(freq, t + 0.06);
    if (opts.sag) o.frequency.exponentialRampToValueAtTime(freq * (1 - opts.sag), t + dur);
    if (depth) depth.connect(o.frequency);
    const og = c.createGain();
    og.gain.value = level;
    o.connect(og).connect(bp);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
}

/**
 * Bowed violin line: one bow sliding between notes, with a slow swell, a vibrato that
 * widens as each note is held, and a small dip at every bow change.
 */
function violin(c: Ctx, out: AudioNode, notes: [number, number][], t: number, vol: number) {
  const total = notes.reduce((s, [, d]) => s + d, 0);
  const g = c.createGain();
  const body1 = c.createBiquadFilter();
  body1.type = 'peaking';
  body1.frequency.value = 480;
  body1.gain.value = 6;
  const body2 = c.createBiquadFilter();
  body2.type = 'peaking';
  body2.frequency.value = 2900;
  body2.Q.value = 1.5;
  body2.gain.value = 7;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 6500;
  body1.connect(body2).connect(lp).connect(g).connect(out);
  const vib = c.createOscillator();
  vib.frequency.value = 5.6;
  const vibDepth = c.createGain();
  vib.connect(vibDepth);
  g.gain.setValueAtTime(0.0001, t);
  let at = t;
  const oscs = [-5, 5].map((det) => {
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.detune.value = det;
    vibDepth.connect(o.frequency);
    o.connect(body1);
    return o;
  });
  notes.forEach(([f, d], i) => {
    for (const o of oscs) {
      if (i === 0) o.frequency.setValueAtTime(f, at);
      else o.frequency.setTargetAtTime(f, at, 0.035); // a little slide into each note
    }
    // Vibrato starts narrow and widens while the note is held
    vibDepth.gain.setValueAtTime(0, at);
    vibDepth.gain.linearRampToValueAtTime(f * 0.012, at + Math.min(d, 0.6));
    const peak = vol * (i === notes.length - 1 ? 1.1 : 1);
    g.gain.setTargetAtTime(peak, at, i === 0 ? 0.08 : 0.03);
    if (i < notes.length - 1) g.gain.setTargetAtTime(peak * 0.55, at + d - 0.06, 0.02); // bow change
    at += d;
  });
  g.gain.setTargetAtTime(0.0001, at - 0.35, 0.18);
  vib.start(t);
  vib.stop(t + total + 0.6);
  for (const o of oscs) {
    o.start(t);
    o.stop(t + total + 0.6);
  }
}

/**
 * Bad wheel landed: a melodramatic "sad violin". A slow, weepy line that sinks down a
 * D minor scale and ends on a long, wobbly low note, with a soft low string underneath.
 * (An original phrase, synthesized here.)
 */
export function playBadLandSound(volume: number = 0.5): void {
  const a = getAudio();
  if (!a) return;
  const { ctx: c, out } = a;
  const room = hallReverb(c, out);
  const bus = c.createGain();
  bus.connect(out);
  bus.connect(room);
  const t = c.currentTime + 0.02;
  // A4, G4, F4, E4, F4, E4, D4 (long)
  violin(c, bus, [[440, 0.55], [392, 0.28], [349.23, 0.28], [329.63, 0.55], [349.23, 0.24], [329.63, 0.24], [293.66, 1.5]], t, volume * 0.13);
  // A low string (D3 and F3) joins for the last note
  violin(c, bus, [[146.83, 1.5]], t + 2.14, volume * 0.05);
  violin(c, bus, [[174.61, 1.5]], t + 2.14, volume * 0.04);
}

/** A big, dark room: a generated reverb tail so the Big Bad landing echoes. */
let hall: { ctx: Ctx; node: ConvolverNode } | null = null;
function hallReverb(c: Ctx, out: AudioNode): AudioNode {
  if (!hall || hall.ctx !== c) {
    const secs = 3.2;
    const len = Math.floor(c.sampleRate * secs);
    const ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    const node = c.createConvolver();
    node.buffer = ir;
    hall = { ctx: c, node };
    const wet = c.createGain();
    wet.gain.value = 0.55;
    node.connect(wet).connect(out);
  }
  return hall.node;
}

/** One heartbeat: a low "lub" then a softer "dub". */
export function playHeartbeat(volume: number = 0.4): void {
  const a = getAudio();
  if (!a) return;
  const { ctx: c, out } = a;
  const t = c.currentTime + 0.01;
  boom(c, out, 55, t, volume * 1.1, 0.22);
  boom(c, out, 48, t + 0.19, volume * 0.85, 0.3);
}

/**
 * A spoken "bruh", made from scratch with a formant voice: a low, flat voice source
 * shaped by the mouth resonances of "b", "r" and "uh", trailing off into a croaky fry.
 */
function bruh(c: Ctx, out: AudioNode, t: number, vol: number) {
  const dur = 0.72;
  // Voice source: a sawtooth (rich in harmonics like vocal cords), softened at the top
  const src = c.createOscillator();
  src.type = 'sawtooth';
  src.frequency.setValueAtTime(118, t);
  src.frequency.linearRampToValueAtTime(104, t + 0.25);
  src.frequency.linearRampToValueAtTime(82, t + dur); // flat, deadpan fall
  // Croaky "fry" at the end: a fast wobble in loudness
  const fry = c.createOscillator();
  fry.frequency.value = 38;
  const fryDepth = c.createGain();
  fryDepth.gain.setValueAtTime(0, t);
  fryDepth.gain.linearRampToValueAtTime(0, t + 0.38);
  fryDepth.gain.linearRampToValueAtTime(0.6, t + dur);
  fry.connect(fryDepth);
  const tilt = c.createBiquadFilter();
  tilt.type = 'lowpass';
  tilt.frequency.value = 2600;
  src.connect(tilt);
  const voiced = c.createGain();
  voiced.gain.setValueAtTime(0.0001, t);
  voiced.gain.setValueAtTime(0.0001, t + 0.03);
  voiced.gain.exponentialRampToValueAtTime(1, t + 0.07); // lips open: "b"
  voiced.gain.setValueAtTime(1, t + dur - 0.2);
  voiced.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  fryDepth.connect(voiced.gain);
  tilt.connect(voiced);
  const mix = c.createGain();
  mix.gain.value = vol;
  mix.connect(out);
  // Formants, frequency and width, moving from "b" to "r" to "uh"
  const formants: { f: [number, number, number, number]; bw: number; level: number }[] = [
    { f: [250, 420, 460, 640], bw: 90, level: 1 },
    { f: [800, 1100, 1080, 1190], bw: 110, level: 0.55 },
    { f: [2000, 1550, 1500, 2390], bw: 160, level: 0.3 },
  ];
  for (const { f, bw, level } of formants) {
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(f[0], t);
    bp.frequency.linearRampToValueAtTime(f[1], t + 0.07);
    bp.frequency.linearRampToValueAtTime(f[2], t + 0.16);
    bp.frequency.linearRampToValueAtTime(f[3], t + 0.26);
    bp.Q.value = f[3] / bw;
    const lg = c.createGain();
    lg.gain.value = level * 4;
    voiced.connect(bp).connect(lg).connect(mix);
  }
  // The "b" pop: a tiny burst of low noise as the lips part
  const burst = c.createBufferSource();
  burst.buffer = noiseBuffer(c);
  const blp = c.createBiquadFilter();
  blp.type = 'lowpass';
  blp.frequency.value = 900;
  const bg = c.createGain();
  env(bg, t + 0.025, vol * 0.5, 0.003, 0.04);
  burst.connect(blp).connect(bg).connect(out);
  burst.start(t + 0.02);
  burst.stop(t + 0.1);
  src.start(t);
  fry.start(t);
  src.stop(t + dur + 0.05);
  fry.stop(t + dur + 0.05);
}

/**
 * Big Bad wheel landed: the heartbeat stops dead, a heavy drum hit lands, and a deep,
 * deadpan voice says "bruh". A low drone hangs underneath while it echoes out.
 */
export function playBigBadLandSound(volume: number = 0.5): void {
  const a = getAudio();
  if (!a) return;
  const { ctx: c, out } = a;
  const room = hallReverb(c, out);
  const both = c.createGain();
  both.connect(out);
  both.connect(room);
  const t = c.currentTime + 0.3; // a beat of silence after the heartbeat stops
  boom(c, both, 38, t, volume * 1.0, 1.6);
  rumble(c, out, t, 1.8, volume * 0.35);
  bruh(c, both, t + 0.12, volume * 0.9);
}

/**
 * Start of a Bad or Big Bad spin. Bad: a muted trombone "uh-oh" (two notes dropping a
 * minor third). Big Bad: a low, clashing drone swells in (the heartbeat loop runs on top).
 */
export function playOminousStartSound(volume: number = 0.4, heavy = false): void {
  const a = getAudio();
  if (!a) return;
  const { ctx: c, out } = a;
  const t = c.currentTime + 0.01;
  if (!heavy) {
    wahNote(c, out, 293.66, t, volume * 0.45, 0.22); // D4 "uh"
    wahNote(c, out, 246.94, t + 0.24, volume * 0.45, 0.5, { sag: 0.03 }); // B3 "oh"
    return;
  }
  const g = c.createGain();
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 420;
  lp.connect(g).connect(out);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(volume * 0.35, t + 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
  for (const f of [73.42, 103.83, 110.0]) { // D2, G#2 (tritone), A2: slow, uneasy beating
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    const og = c.createGain();
    og.gain.value = 0.4;
    o.connect(og).connect(lp);
    o.start(t);
    o.stop(t + 1.45);
  }
}

/** Bright sparkle arpeggio, layered under the "Yay" clip. */
export function playSparkle(volume: number = 0.4): void {
  const a = getAudio();
  if (!a) return;
  const { ctx: c, out } = a;
  const t = c.currentTime + 0.01;
  // C major 9 sweep up: C6 E6 G6 B6 D7
  [1046.5, 1318.51, 1567.98, 1975.53, 2349.32].forEach((f, i) => bell(c, out, f, t + i * 0.055, volume * 0.35, 0.7, 2));
  pop(c, out, 130.81, t, volume * 0.9, 0.25); // low thump underneath
}

/** Synth fanfare used if the "Yay" clip can't load. */
export function playFallbackCelebrationSound(volume: number = 0.5): void {
  const a = getAudio();
  if (!a) return;
  const { ctx: c, out } = a;
  const t = c.currentTime + 0.01;
  playSparkle(volume);
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => pop(c, out, f, t + 0.3 + i * 0.09, volume * 0.7, 0.25));
  [1046.5, 1318.51, 1567.98].forEach((f) => bell(c, out, f, t + 0.66, volume * 0.3, 1.2, 2));
}

/** Two-tone "ding-ding" for live notifications (like a good day being logged). */
export function playNotificationSound(volume: number = 0.4): void {
  const a = getAudio();
  if (!a) return;
  const { ctx: c, out } = a;
  const t = c.currentTime + 0.01;
  bell(c, out, 1318.51, t, volume * 0.5, 0.5, 3.5); // E6
  bell(c, out, 1760.0, t + 0.12, volume * 0.5, 0.8, 3.5); // A6
}

/** Decode an audio file into the shared context so it can play any time after unlock. */
const buffers: Record<string, Promise<AudioBuffer | null>> = {};
export function loadClip(url: string): Promise<AudioBuffer | null> {
  const a = getAudio();
  if (!a) return Promise.resolve(null);
  if (!buffers[url]) {
    buffers[url] = fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then(
        (data) =>
          new Promise<AudioBuffer>((resolve, reject) => {
            // Callback form works on older Safari too
            a.ctx.decodeAudioData(data, resolve, reject);
          }),
      )
      .catch(() => {
        delete buffers[url];
        return null;
      });
  }
  return buffers[url];
}

export async function playClip(url: string, volume: number): Promise<void> {
  const a = getAudio();
  const buf = await loadClip(url);
  if (!a || !buf) throw new Error('Clip unavailable');
  const src = a.ctx.createBufferSource();
  const g = a.ctx.createGain();
  g.gain.value = volume;
  src.buffer = buf;
  src.connect(g).connect(a.out);
  src.start(a.ctx.currentTime + 0.01);
}
