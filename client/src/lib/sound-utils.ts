// Sound helpers used by the pages. The sounds themselves live in celebration-sound.ts.
import {
  loadClip,
  playClip,
  playFallbackCelebrationSound,
  playMotivationalSuccessSound,
  playNotificationSound,
  playBadLandSound,
  playBigBadLandSound,
  playHeartbeat,
  playOminousStartSound,
  playSparkle,
  playSpinStartSound,
  playTick,
  unlockAudio,
} from './celebration-sound';

export const SOUNDS = {
  /** John's recorded "Yay!" (public/sounds/yay.mp3), the reward sound */
  YAY: '/sounds/yay.mp3',
  /**
   * Bad wheel landing: a real violin recording (violin solo from Holst's St Paul's Suite,
   * 1913, public domain). Recording by Cunningar0807, released CC0 on Freesound:
   * https://freesound.org/s/377258/
   */
  SAD_VIOLIN: '/sounds/sad-violin.mp3',
};

let ready = false;

/** Unlock audio on a user tap and preload the reward clip. Safe to call often. */
export function initAudioSystem(): void {
  unlockAudio();
  if (ready) return;
  ready = true;
  loadClip(SOUNDS.YAY);
  loadClip(SOUNDS.SAD_VIOLIN);
}

/** The reward sound: the "Yay!" clip over a sparkle. Falls back to a synth fanfare. */
export function playCelebrationSound(volume: number = 0.6): void {
  playSparkle(volume * 0.6);
  playClip(SOUNDS.YAY, Math.min(1, volume * 1.5)).catch(() => playFallbackCelebrationSound(volume));
}

/** Kept for older callers; same as the reward sound. */
export function playCustomYaySound(volume: number = 0.6): Promise<void> {
  playCelebrationSound(volume);
  return Promise.resolve();
}

export function playSpinnerStartSound(volume: number = 0.4): void {
  playSpinStartSound(volume);
}

export function playSuccessSound(volume: number = 0.5): void {
  playMotivationalSuccessSound(volume);
}

let lastTickAt = 0;
let tickGap = 40;
export function playWheelTick(volume: number = 0.3, pitch = 1): void {
  playTick(volume, pitch);
  const now = performance.now();
  if (lastTickAt) tickGap = tickGap * 0.6 + Math.min(1000, now - lastTickAt) * 0.4;
  lastTickAt = now;
}

/**
 * Big Bad spins: a heartbeat that keeps beating until the wheel stops. It starts slow and
 * calm while the wheel is fast, then speeds up as the wheel slows, so the tension builds
 * toward the stop (wheel speed is read from how far apart the ticks are).
 */
let heartTimer: ReturnType<typeof setTimeout> | null = null;
export function startHeartbeat(volume = 0.35): void {
  stopHeartbeat();
  lastTickAt = 0;
  tickGap = 40;
  const beat = () => {
    playHeartbeat(volume);
    // Fast wheel (ticks ~40ms apart) about 55 bpm; nearly stopped (~400ms+) about 160 bpm
    const sinceTick = lastTickAt ? performance.now() - lastTickAt : 0;
    const gap = Math.max(tickGap, sinceTick);
    const next = Math.min(1100, Math.max(380, 1100 - (gap - 40) * 2));
    heartTimer = setTimeout(beat, next);
  };
  beat();
}
export function stopHeartbeat(): void {
  if (heartTimer) clearTimeout(heartTimer);
  heartTimer = null;
}

/** Wheel sounds per wheel: Good stays bright and happy, Bad and Big Bad sound gloomy. */
export function playWheelStart(type: string, volume = 0.3): void {
  if (type === 'good') playSpinStartSound(volume);
  else if (type === 'fighting') playOminousStartSound(volume, true);
  // Bad: no start sound, just the ticks (the old "wah wah" was removed)
  if (type === 'fighting') startHeartbeat(volume * 1.2);
}
export function playWheelLand(type: string, volume = 0.5): void {
  stopHeartbeat();
  if (type === 'fighting') playBigBadLandSound(volume);
  else if (type === 'bad') playClip(SOUNDS.SAD_VIOLIN, Math.min(1, volume * 1.4)).catch(() => playBadLandSound(volume));
  else playMotivationalSuccessSound(volume);
}
export const tickPitch = (type: string) => (type === 'fighting' ? 0.55 : type === 'bad' ? 0.75 : 1);

export function playNotificationChime(volume: number = 0.4): void {
  playNotificationSound(volume);
}
