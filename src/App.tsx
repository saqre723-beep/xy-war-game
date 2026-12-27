import { useEffect, useState } from 'react';
import GameCanvas from './components/GameCanvas';
import RotateOverlay from './components/RotateOverlay';
import TitleScreen from './components/TitleScreen';
import { getSave } from './game/save';
import { sfx } from './game/audio/sfx';

interface Run { heroId: string; worldId: string; key: number }

export default function App() {
  const [run, setRun] = useState<Run | null>(null);

  useEffect(() => {
    const s = getSave();
    sfx.setMuted(s.audio.muted);
    sfx.setVolume(s.audio.volume);
    // Audio is unlocked on the first touch / key (browser + Android WebView policy)
    const unlock = () => sfx.unlock();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    const noMenu = (e: Event) => e.preventDefault();
    window.addEventListener('contextmenu', noMenu);
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); window.removeEventListener('contextmenu', noMenu); };
  }, []);

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#101618]">
      {run ? (
        <GameCanvas
          key={run.key} heroId={run.heroId} worldId={run.worldId}
          onExit={() => setRun(null)}
          onRestart={() => setRun({ ...run, key: run.key + 1 })}
        />
      ) : (
        <TitleScreen onPlay={(heroId, worldId) => setRun({ heroId, worldId, key: 1 })} />
      )}
      <RotateOverlay />
    </div>
  );
}
