import { useEffect, useMemo, useState } from 'react';
import menuArt from './assets/menu.jpg';
import { CountrySelect, MissionSetup, Btn } from './ui/Setup';
import { Battle } from './ui/Battle';
import { Sound } from './game/audio';
import type { Settings } from './game/sim';
import type { MapId } from './game/maps';

type Screen = 'menu' | 'country' | 'mission' | 'battle';

const isTouch = typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0);

const DEFAULTS: Settings = {
  mode: 'command', squad: 8, enemySquad: 8, difficulty: 1, bleed: 1, lethality: 1, friendlyFire: false,
  gore: 1, fogOfWar: true, time: 'auto', weather: 'auto', quality: isTouch ? 1 : 2, ricochet: true, volume: 0.7, autoRescue: true,
};

export default function App() {
  const sound = useMemo(() => new Sound(), []);
  const [screen, setScreen] = useState<Screen>('menu');
  const [player, setPlayer] = useState('ru');
  const [enemy, setEnemy] = useState('us');
  const [map, setMap] = useState<MapId>('city');
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [round, setRound] = useState(0);
  const [portrait, setPortrait] = useState(false);
  const [ignorePortrait, setIgnorePortrait] = useState(false);

  useEffect(() => {
    const check = () => setPortrait(isTouch && window.innerHeight > window.innerWidth && window.innerWidth < 900);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  const goFullscreen = async () => {
    sound.init();
    if (!isTouch) return;
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.();
      const o = screen_orientation();
      await o?.lock?.('landscape');
    } catch { /* not supported on this device */ }
  };

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#0d0c0a]">
      {screen === 'menu' && (
        <div className="relative h-full w-full">
          <img src={menuArt} alt="" className="absolute inset-0 h-full w-full object-cover" style={{ filter: 'saturate(0.75) contrast(1.05)' }} />
          <div className="absolute inset-0 bg-gradient-to-r from-black/90 via-black/55 to-transparent" />
          <div className="grain pointer-events-none absolute inset-0" />
          <div className="scroll relative flex h-full max-w-xl flex-col justify-center gap-3 overflow-y-auto px-6 py-4 sm:px-12 short:justify-start short:gap-2 short:py-3">
            <div className="text-[10px] uppercase tracking-[0.5em] text-[#c9b98a]">2026 · тактическая военная драма · 18+</div>
            <h1 className="title text-5xl leading-[0.9] text-[#efe7cf] sm:text-7xl short:text-4xl">Своих<br />не бросают</h1>
            <p className="max-w-sm text-xs leading-relaxed text-stone-300 sm:text-sm short:text-[11px]">
              Поле боя глазами командира. Каждая пуля оставляет след: перебитая нога, выпавший из руки автомат, секунды до потери крови. Победа — это те, кого удалось вытащить.
            </p>
            <div className="flex flex-col items-start gap-2 pt-1">
              <Btn active className="!px-8 !py-3 !text-sm short:!py-2" onClick={() => { void goFullscreen(); setScreen('country'); }}>Начать операцию</Btn>
              <Btn onClick={() => { void goFullscreen(); setSettings({ ...settings, mode: 'auto' }); setScreen('mission'); }}>Смотреть автобой</Btn>
            </div>
            <div className="text-[10px] text-stone-500">25 армий · 6 карт · баллистика, рикошеты, пробитие · ранения и эвакуация</div>
          </div>
        </div>
      )}
      {screen === 'country' && (
        <CountrySelect player={player} enemy={enemy} onChange={(p, e) => { setPlayer(p); setEnemy(e); }} onBack={() => setScreen('menu')} onNext={() => setScreen('mission')} />
      )}
      {screen === 'mission' && (
        <MissionSetup map={map} setMap={setMap} settings={settings} setSettings={setSettings} onBack={() => setScreen('country')} onStart={() => { void goFullscreen(); setRound(round + 1); setScreen('battle'); }} />
      )}
      {screen === 'battle' && (
        <Battle key={round} player={player} enemy={enemy} map={map} settings={settings} sound={sound} onExit={() => setScreen('menu')} onRestart={() => setRound(round + 1)} />
      )}
      {portrait && !ignorePortrait && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-[#0d0c0a]/95 p-8 text-center text-stone-200">
          <div className="animate-pulse text-6xl">📱↻</div>
          <div className="title text-2xl">Поверните телефон</div>
          <p className="text-sm text-stone-400">Игра рассчитана на горизонтальный экран.</p>
          <Btn onClick={() => setIgnorePortrait(true)}>Всё равно продолжить</Btn>
        </div>
      )}
    </div>
  );
}

function screen_orientation() {
  return window.screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
}
