import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { ABILITY_INFO, COUNTRIES, Country } from '../data/countries';
import { flagURL } from '../game/textures';
import { Soldier, SoldierVisual, localPose, type Role, ROLE_NAMES } from '../game/soldier';
import { MAPS, MapId } from '../game/maps';
import type { Settings } from '../game/sim';

export function Btn({ children, onClick, active, className = '', disabled, title }: { children: ReactNode; onClick?: () => void; active?: boolean; className?: string; disabled?: boolean; title?: string }) {
  return (
    <button
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`border px-3 py-1.5 text-xs uppercase tracking-wider transition disabled:opacity-35 ${active ? 'border-[#c9b98a] bg-[#8d7f56]/55 text-[#fff3d1]' : 'border-white/15 bg-black/45 text-stone-300 hover:border-[#c9b98a]/60 hover:text-white'} ${className}`}
    >
      {children}
    </button>
  );
}

function SoldierPreview({ country, role }: { country: Country; role: Role }) {
  const host = useRef<HTMLDivElement>(null);
  const state = useRef<{ scene: THREE.Scene; holder: THREE.Group } | null>(null);

  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    el.appendChild(renderer.domElement);
    renderer.domElement.style.cssText = 'width:100%;height:100%;display:block';
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(26, 1, 0.1, 50);
    cam.position.set(0, 2.5, 5.2);
    cam.lookAt(0, 0.92, 0);
    const sun = new THREE.DirectionalLight(0xffe2bd, 2.8);
    sun.position.set(3, 5, 3);
    sun.castShadow = true;
    const rim = new THREE.DirectionalLight(0x8aa4c8, 1.6);
    rim.position.set(-4, 2, -3);
    scene.add(sun, rim, new THREE.HemisphereLight(0xb8bcc0, 0x3a3026, 1.1));
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1.15, 40), new THREE.MeshStandardMaterial({ color: 0x3a352c, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    const holder = new THREE.Group();
    scene.add(holder);
    state.current = { scene, holder };
    let raf = 0;
    let dragX: number | null = null;
    let rot = 0.45;
    const down = (e: PointerEvent) => (dragX = e.clientX);
    const move = (e: PointerEvent) => { if (dragX !== null) { rot += (e.clientX - dragX) * 0.012; dragX = e.clientX; } };
    const up = () => (dragX = null);
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const w = el.clientWidth, h = el.clientHeight;
      if (w && h && (renderer.domElement.width !== Math.floor(w * renderer.getPixelRatio()) || renderer.domElement.height !== Math.floor(h * renderer.getPixelRatio()))) {
        renderer.setSize(w, h, false);
        cam.aspect = w / h;
        cam.updateProjectionMatrix();
      }
      if (dragX === null) rot += 0.005;
      holder.rotation.y = rot;
      renderer.render(scene, cam);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, []);

  useEffect(() => {
    const st = state.current;
    if (!st) return;
    st.holder.clear();
    const s = new Soldier(role === 'rifleman' ? 0 : role === 'leader' ? 2 : 4, 0, country, '', role);
    s.visual = new SoldierVisual(s);
    const gun = { pos: new THREE.Vector3(), dir: new THREE.Vector3() };
    const pose = localPose(s, 0, gun);
    pose.forEach((p, i) => s.joints[i].copy(p));
    s.visual.update(gun.pos, gun.dir, 0, false);
    st.holder.add(s.visual.root);
  }, [country, role]);

  return <div ref={host} className="h-full w-full cursor-grab touch-none" />;
}

const Bar = ({ label, v }: { label: string; v: number }) => (
  <div className="flex items-center gap-2 text-[10px] uppercase tracking-wide text-stone-400">
    <span className="w-24 shrink-0">{label}</span>
    <div className="h-1.5 flex-1 bg-white/10"><div className="h-full bg-[#b3a374]" style={{ width: `${Math.round(Math.min(1, v) * 100)}%` }} /></div>
  </div>
);

export function CountrySelect({ player, enemy, onChange, onNext, onBack }: { player: string; enemy: string; onChange: (p: string, e: string) => void; onNext: () => void; onBack: () => void }) {
  const [side, setSide] = useState<0 | 1>(0);
  const [role, setRole] = useState<Role>('rifleman');
  const current = COUNTRIES.find((c) => c.id === (side === 0 ? player : enemy))!;
  const pick = (id: string) => (side === 0 ? onChange(id, enemy) : onChange(player, id));
  const t = current.traits;
  return (
    <div className="flex h-full flex-col bg-[#12110e] text-stone-200">
      <header className="flex items-center gap-2 border-b border-white/10 px-3 py-2">
        <Btn onClick={onBack}>← Назад</Btn>
        <Btn active={side === 0} onClick={() => setSide(0)} className="flex items-center gap-2">
          <img src={flagURL(COUNTRIES.find((c) => c.id === player)!)} className="h-3.5 w-5" alt="" /> Моя сторона
        </Btn>
        <Btn active={side === 1} onClick={() => setSide(1)} className="flex items-center gap-2">
          <img src={flagURL(COUNTRIES.find((c) => c.id === enemy)!)} className="h-3.5 w-5" alt="" /> Противник
        </Btn>
        <div className="flex-1" />
        <Btn active onClick={onNext} className="!px-5 !py-2">Далее →</Btn>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(130px,230px)_minmax(120px,1fr)_minmax(180px,340px)]">
        <div className="scroll grid min-h-0 auto-rows-min grid-cols-2 gap-1 overflow-y-auto border-r border-white/10 p-1.5">
          {COUNTRIES.map((c) => (
            <button
              key={c.id}
              onClick={() => pick(c.id)}
              className={`flex flex-col items-center gap-1 border p-1.5 ${current.id === c.id ? 'border-[#c9b98a] bg-[#8d7f56]/30' : 'border-white/10 bg-white/[0.03] hover:border-white/30'}`}
            >
              <img src={flagURL(c)} alt="" className="h-6 w-9 shadow" />
              <span className="text-center text-[10px] leading-tight">{c.name}</span>
            </button>
          ))}
        </div>
        <div className="relative min-h-0" style={{ background: 'radial-gradient(ellipse at 50% 60%, #4a4436 0%, #1b1914 55%, #0d0c0a 100%)' }}>
          <SoldierPreview country={current} role={role} />
          <div className="pointer-events-none absolute left-3 top-2">
            <div className="title text-2xl text-[#e8dfc2] sm:text-4xl">{current.name}</div>
          </div>
          <div className="absolute inset-x-0 bottom-1 flex flex-wrap justify-center gap-1 px-1">
            {(Object.keys(ROLE_NAMES) as Role[]).map((r) => (
              <Btn key={r} active={role === r} onClick={() => setRole(r)} className="!px-1.5 !py-1 !text-[9px]">{ROLE_NAMES[r]}</Btn>
            ))}
          </div>
        </div>
        <div className="scroll min-h-0 space-y-2.5 overflow-y-auto border-l border-white/10 p-3 text-xs">
          <p className="italic text-[#d8c99a]">{current.quote}</p>
          <div><div className="label">Тактика</div>{current.doctrine}</div>
          <div><div className="label">Характер</div>{current.character}</div>
          <div className="border border-[#c9b98a]/30 bg-[#8d7f56]/10 p-2">
            <div className="label">Поддержка</div>
            <div className="font-semibold">{ABILITY_INFO[current.ability].icon} {ABILITY_INFO[current.ability].name}</div>
            <div className="text-stone-400">{ABILITY_INFO[current.ability].desc}</div>
          </div>
          <div className="space-y-1">
            <Bar label="Точность" v={t.accuracy} />
            <Bar label="Дисциплина" v={t.discipline} />
            <Bar label="Агрессия" v={t.aggression} />
            <Bar label="Стойкость" v={t.bravery} />
            <Bar label="Медицина" v={t.medic} />
            <Bar label="Скрытность" v={t.stealth} />
            <Bar label="Взаимовыручка" v={t.teamwork} />
            <Bar label="Бронезащита" v={current.armor / 0.65} />
          </div>
          <div>
            <div className="label">Вооружение</div>
            <ul className="text-stone-300">
              <li>Стрелки — {current.rifle.name}</li>
              <li>Пулемёт — {current.mg.name}</li>
              <li>Марксман — {current.marksman.name}</li>
              <li>Пистолет — {current.pistol.name}</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

function Choice<T extends string | number | boolean>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div>
      <div className="label">{label}</div>
      <div className="flex flex-wrap gap-1">
        {options.map(([v, n]) => (
          <Btn key={String(v)} active={value === v} onClick={() => onChange(v)} className="!px-2 !py-1 !text-[10px]">{n}</Btn>
        ))}
      </div>
    </div>
  );
}

export function MissionSetup({ map, setMap, settings, setSettings, onStart, onBack }: { map: MapId; setMap: (m: MapId) => void; settings: Settings; setSettings: (s: Settings) => void; onStart: () => void; onBack: () => void }) {
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setSettings({ ...settings, [k]: v });
  const modeInfo = {
    command: 'Отдаёте приказы отделению — бойцы сами выбирают укрытия, стреляют и спасают.',
    direct: 'Управляете каждым бойцом: выберите и коснитесь точки или противника.',
    auto: 'Наблюдаете: обе стороны ведут бой сами. Камера и скорость — ваши.',
  };
  return (
    <div className="flex h-full flex-col bg-[#12110e] text-stone-200">
      <header className="flex items-center gap-3 border-b border-white/10 px-3 py-2">
        <Btn onClick={onBack}>← Назад</Btn>
        <div className="title text-xl text-[#e8dfc2]">Операция</div>
        <div className="flex-1" />
        <Btn active onClick={onStart} className="!px-6 !py-2 !text-sm">В бой</Btn>
      </header>
      <div className="scroll min-h-0 flex-1 overflow-y-auto p-3">
        <div className="mx-auto max-w-5xl space-y-4">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {MAPS.map((m) => (
              <button key={m.id} onClick={() => setMap(m.id)} className={`relative overflow-hidden border p-2.5 text-left ${map === m.id ? 'border-[#e8d9a6]' : 'border-white/10'}`} style={{ background: `linear-gradient(135deg, ${m.grade}55, #14120f 75%)` }}>
                <div className="title text-base text-[#eee4c4]">{map === m.id ? '▣ ' : ''}{m.name}</div>
                <div className="text-[11px] leading-snug text-stone-400">{m.desc}</div>
              </button>
            ))}
          </div>
          <div>
            <Choice label="Режим управления" value={settings.mode} onChange={(v) => set('mode', v)} options={[['command', 'Командир'], ['direct', 'Прямое управление'], ['auto', 'Автобой']]} />
            <p className="mt-1 text-[11px] text-stone-500">{modeInfo[settings.mode]}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Choice label="Мои бойцы" value={settings.squad} onChange={(v) => set('squad', v)} options={[[4, '4'], [6, '6'], [8, '8'], [10, '10']]} />
            <Choice label="Противник" value={settings.enemySquad} onChange={(v) => set('enemySquad', v)} options={[[4, '4'], [6, '6'], [8, '8'], [10, '10'], [14, '14']]} />
            <Choice label="Сложность" value={settings.difficulty} onChange={(v) => set('difficulty', v)} options={[[0, 'Новобранец'], [1, 'Солдат'], [2, 'Ветеран']]} />
            <Choice label="Скорость кровопотери" value={settings.bleed} onChange={(v) => set('bleed', v)} options={[[0.5, 'Медленная'], [1, 'Реальная'], [1.8, 'Жёсткая']]} />
            <Choice label="Летальность" value={settings.lethality} onChange={(v) => set('lethality', v)} options={[[0.7, 'Низкая'], [1, 'Реализм'], [1.4, 'Беспощадная']]} />
            <Choice label="Кровь" value={settings.gore} onChange={(v) => set('gore', v)} options={[[0, 'Выкл'], [1, 'Вкл (18+)']]} />
            <Choice label="Время суток" value={settings.time} onChange={(v) => set('time', v)} options={[['auto', 'По карте'], ['dawn', 'Рассвет'], ['day', 'День'], ['dusk', 'Закат'], ['night', 'Ночь']]} />
            <Choice label="Погода" value={settings.weather} onChange={(v) => set('weather', v)} options={[['auto', 'По карте'], ['clear', 'Ясно'], ['rain', 'Дождь'], ['dust', 'Пыль'], ['fog', 'Туман']]} />
            <Choice label="Графика" value={settings.quality} onChange={(v) => set('quality', v)} options={[[0, 'Лёгкая'], [1, 'Средняя'], [2, 'Высокая']]} />
            <Choice label="Туман войны" value={settings.fogOfWar} onChange={(v) => set('fogOfWar', v)} options={[[true, 'Вкл'], [false, 'Выкл']]} />
            <Choice label="Рикошеты" value={settings.ricochet} onChange={(v) => set('ricochet', v)} options={[[true, 'Вкл'], [false, 'Выкл']]} />
            <Choice label="Огонь по своим" value={settings.friendlyFire} onChange={(v) => set('friendlyFire', v)} options={[[false, 'Выкл'], [true, 'Вкл']]} />
            <Choice label="Авто-спасение раненых" value={settings.autoRescue} onChange={(v) => set('autoRescue', v)} options={[[true, 'Вкл'], [false, 'Только по приказу']]} />
          </div>
        </div>
      </div>
    </div>
  );
}
