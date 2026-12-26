import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useWindowSize } from '@/hooks/use-window-size';
import { playCelebrationSound, playCustomYaySound, initAudioSystem } from '../../lib/sound-utils';

const ReactConfetti = lazy(() => import('react-confetti'));
const calmMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

interface ConfettiCelebrationProps {
  active?: boolean;
  duration?: number;
  onComplete?: () => void;
  soundVolume?: number;
  useCustomSound?: boolean;
}

export function ConfettiCelebration({
  active = false,
  duration = 5000,
  onComplete,
  soundVolume = 0.5,
  useCustomSound = false,
}: ConfettiCelebrationProps) {
  const [isActive, setIsActive] = useState(active);
  const { width, height } = useWindowSize();
  // Keep the latest callback without restarting the effect (and the sound) on every render
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    setIsActive(active);
    if (active) {
      initAudioSystem();
      setTimeout(() => {
        if (useCustomSound) {
          playCustomYaySound(soundVolume).catch(() => playCelebrationSound(soundVolume));
        } else {
          playCelebrationSound(soundVolume);
        }
      }, 100);
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    if (active && duration > 0) {
      timer = setTimeout(() => {
        setIsActive(false);
        onCompleteRef.current?.();
      }, duration);
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [active, duration, soundVolume, useCustomSound]);

  if (!isActive || calmMotion()) return null;

  return (
    <Suspense fallback={null}>
    <ReactConfetti
      width={width}
      height={height}
      recycle={false}
      style={{ position: 'fixed', top: 0, left: 0, zIndex: 60, pointerEvents: 'none' }}
      numberOfPieces={500}
      tweenDuration={10000}
      colors={['#3B82F6', '#EF4444', '#F59E0B', '#10B981', '#7C3AED', '#84CC16', '#F97316', '#EC4899']}
    />
    </Suspense>
  );
}
