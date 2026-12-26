import { useEffect, useRef, useState } from 'react';
import { ABILITY_INFO, COUNTRIES } from '../data/countries';
import { Engine, Snapshot, Report } from '../game/engine';
import { MAPS, MapId } from '../game/maps';
import type { Settings, Order } from '../game/sim';
import type { Sound } from '../game/audio';
import { flagURL } from '../game/textures';
import { Btn } from './Setup';

interface Props { player: string; enemy: string; map: MapId; settings: Settings; sound: Sound; onExit: () => void; onRestart: () => void }

const fmt = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const toneCls = { ok: 'text-[#a9c088]', warn: 'text-[#e0ab45]', bad: 'text-[#e2604a]', dead: 'text-stone-500' };
const ORDER_NAMES: Record<Order, string> = { auto: 'По обстановке', advance: 'Наступление', hold: 'Держать', cover: 'В укрытия', flank: 'Фланг', retreat: 'Отход', suppress: 'Подавление' };

export function Battle({ player, enemy, map, settings, sound, onExit, onRestart }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const mini = useRef<HTMLCanvasElement>(null);
  const engine = useRef<Engine | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [showReport, setShowReport] = useState(true);
  const [menu, setMenu] = useState(false);
  const [squadOpen, setSquadOpen] = useState(true);
  const [loading, setLoading] = useState(true);
  const [, force] = useState(0);
  const mine = COUNTRIES.find((c) => c.id === player)!;
  const foe = COUNTRIES.find((c) => c.id === enemy)!;
  const info = MAPS.find((m) => m.id === map)!;
  const ability = ABILITY_INFO[mine.ability];
  const auto = settings.mode === 'auto';

  useEffect(() => {
    const id = setTimeout(() => {
      const e = new Engine(host.current!, overlay.current!, { ...settings }, info, [mine, foe], sound, setSnap, setReport);
      e.mini = mini.current;
      engine.current = e;
      setLoading(false);
    }, 60);
    return () => {
      clearTimeout(id);
      engine.current?.dispose();
      engine.current = null;
    };
    // the battle is created once per mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const E = () => engine.current!;
  const tune = (fn: (e: Engine) => void) => { if (engine.current) { fn(engine.current); force((n) => n + 1); } };
  const openMenu = () => tune((e) => { e.paused = true; e.emit(); setMenu(true); });
  const closeMenu = () => tune((e) => { e.paused = false; e.emit(); setMenu(false); });
  const miniPointer = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (ev.buttons === 0 && ev.type === 'pointermove') return;
    const r = ev.currentTarget.getBoundingClientRect();
    engine.current?.miniTap((ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height);
  };

  const pendingText: Record<string, string> = {
    move: 'Коснитесь точки назначения', grenade: 'Куда бросить гранату?', smoke: 'Куда поставить дым?',
    ability: `${ability.name}: выберите точку`, finish: 'Выберите раненого противника (это будет иметь последствия)',
  };

  const cmd = 'flex min-w-[46px] flex-col items-center justify-center gap-0.5 !px-1.5 !py-1 !text-[9px] sm:min-w-[62px] sm:!text-[10px] !tracking-normal short:!min-w-[47px] short:!px-0.5 short:!text-[9px]';
  const ico = 'text-sm sm:text-base leading-none short:text-sm';

  return (
    <div className="absolute inset-0 overflow-hidden bg-black text-stone-200">
      <div ref={host} className="absolute inset-0">
        <canvas ref={overlay} className="absolute inset-0 h-full w-full touch-none" style={{ zIndex: 2 }} />
      </div>
      <div className="vignette pointer-events-none absolute inset-0" style={{ zIndex: 3 }} />
      <div className="grain pointer-events-none absolute inset-0" style={{ zIndex: 3 }} />

      {loading && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-[#0d0c0a]">
          <div className="title animate-pulse text-3xl text-[#e8dfc2]">{info.name}</div>
          <div className="mt-2 text-xs text-stone-500">Развёртывание отделения…</div>
        </div>
      )}

      <div className="pointer-events-none absolute inset-0 z-10 select-none" style={{ padding: 'env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)' }}>
        <div className="relative h-full w-full">
          {/* squad */}
          <div className="pointer-events-auto absolute left-1 top-1 flex max-h-[calc(100%-70px)] w-[132px] flex-col sm:left-2 sm:top-2 sm:w-[212px] short:!left-1 short:!top-1 short:!w-[140px] short:max-h-[calc(100%-54px)]">
            <button onClick={() => setSquadOpen(!squadOpen)} className="hud flex items-center gap-1.5 px-2 py-1 text-[10px] uppercase tracking-wider">
              <img src={flagURL(mine)} alt="" className="h-3 w-[18px]" />
              <span className="flex-1 truncate text-left">{mine.name}</span>
              <span>{squadOpen ? '▾' : '▸'}</span>
            </button>
            {squadOpen && (
              <div className="scroll mt-0.5 min-h-0 space-y-0.5 overflow-y-auto">
                {snap?.squad.map((s, i) => (
                  <div key={s.id} onClick={() => tune((e) => e.select(s.id))} onDoubleClick={() => tune((e) => { e.focus(s.id); })}
                    className={`hud cursor-pointer px-1.5 py-1 ${s.selected ? '!border-[#e8d9a6] !bg-[#5b5236]/80' : ''} ${!s.alive ? 'opacity-50' : ''}`}>
                    <div className="flex items-center gap-1 text-[10px] sm:text-[11px]">
                      <span className="hidden text-stone-500 sm:inline short:hidden">{i + 1}</span>
                      <span className="truncate font-semibold">{s.name}</span>
                      <span className="hidden truncate text-[9px] text-stone-500 sm:inline short:hidden">{s.role}</span>
                      <span className="flex-1" />
                      {s.ttb < 120 && <span className={`font-bold text-[#ff6a52] ${s.ttb < 25 ? 'animate-pulse' : ''}`}>🩸{Math.ceil(s.ttb)}с</span>}
                      <button title="Показать" onClick={(ev) => { ev.stopPropagation(); tune((e) => e.focus(s.id)); }} className="text-stone-500 hover:text-white">◎</button>
                    </div>
                    <div className="my-0.5 h-1 bg-black/60">
                      <div className="h-full" style={{ width: `${s.alive ? s.blood : 0}%`, background: s.blood > 70 ? '#8fa870' : s.blood > 42 ? '#c9932f' : '#b53325' }} />
                    </div>
                    <div className={`truncate text-[9px] leading-tight ${toneCls[s.tone]}`}>{s.status}</div>
                    {s.selected && s.alive && (
                      <div className="mt-0.5 text-[9px] leading-tight text-stone-400">
                        <div className="truncate">{s.weapon} · {s.ammo}/{s.reserve}</div>
                        <div>💣{s.grenades} 🌫{s.smokes} ✚{s.kits} · мораль {Math.round(Math.max(0, s.morale))}</div>
                        {s.wounds.length > 0 && <div className="text-[#e2604a]">Ранения: {s.wounds.join(', ')}</div>}
                        {s.tq.length > 0 && <div className="text-[#e0ab45]">Жгут: {s.tq.join(', ')}</div>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* top centre */}
          <div className="absolute left-1/2 top-1 flex -translate-x-1/2 flex-col items-center gap-1 sm:top-2">
            <div className="hud pointer-events-auto flex items-center gap-1.5 whitespace-nowrap px-2 py-1 text-[11px] sm:gap-3">
              <span className="font-mono text-[#e8dfc2]">{fmt(snap?.time ?? 0)}</span>
              <span className="flex items-center gap-1"><img src={flagURL(foe)} alt="" className="h-3 w-[18px]" /><span className="text-[#e2604a]">▼{snap?.enemyKnown ?? 0}</span><span className="text-stone-500">✕{snap?.enemyDown ?? 0}</span></span>
              <span className="flex gap-0.5">
                <button className={`px-1.5 ${snap?.paused ? 'bg-[#8d7f56] text-white' : 'hover:bg-white/10'}`} onClick={() => tune((e) => e.togglePause())}>❚❚</button>
                {[0.5, 1, 2, 3].map((v) => (
                  <button key={v} className={`px-1 ${!snap?.paused && snap?.speed === v ? 'bg-[#8d7f56] text-white' : 'hover:bg-white/10'}`} onClick={() => tune((e) => e.setSpeed(v))}>{v === 0.5 ? '½' : v}×</button>
                ))}
              </span>
            </div>
            {snap?.pending && <div className="hud !border-[#e8d9a6] px-3 py-1 text-center text-[11px] text-[#fff1c4]">{pendingText[snap.pending]}</div>}
            {snap?.paused && !menu && <div className="title text-sm tracking-[0.3em] text-[#e8dfc2]/80">Тактическая пауза</div>}
            <div className="max-w-[46vw] space-y-px text-center short:[&>*:nth-last-child(n+3)]:hidden">
              {snap?.log.filter((l) => snap.time - l.t < 7).slice(-3).map((l) => (
                <div key={l.id} className={`text-[10px] drop-shadow-[0_1px_1px_black] sm:text-xs ${l.kind === 'bad' ? 'text-[#ff8a72]' : l.kind === 'good' ? 'text-[#c4dc9c]' : l.kind === 'radio' ? 'text-[#e8d9a6]' : 'text-stone-300'}`}>{l.text}</div>
              ))}
            </div>
          </div>

          {/* minimap */}
          <div className="pointer-events-auto absolute right-1 top-1 flex flex-col items-end gap-1 sm:right-2 sm:top-2">
            <canvas ref={mini} width={180} height={180} onPointerDown={miniPointer} onPointerMove={miniPointer} className="h-[92px] w-[92px] touch-none border border-white/25 opacity-90 sm:h-[170px] sm:w-[170px] short:!h-[104px] short:!w-[104px]" />
            <div className="flex gap-1">
              <Btn onClick={() => tune((e) => e.toggleCovers())} active={snap?.covers} className="!px-2 !py-1" title="Метки укрытий">⛨</Btn>
              <Btn onClick={openMenu} className="!px-2 !py-1" title="Меню">☰</Btn>
            </div>
            <div className="mt-1 grid grid-cols-2 gap-1">
              <Btn onClick={() => tune((e) => e.rotate(-Math.PI / 8))} className="!px-2 !py-1">⟲</Btn>
              <Btn onClick={() => tune((e) => e.rotate(Math.PI / 8))} className="!px-2 !py-1">⟳</Btn>
              <Btn onClick={() => tune((e) => e.zoom(0.82))} className="!px-2 !py-1">＋</Btn>
              <Btn onClick={() => tune((e) => e.zoom(1.22))} className="!px-2 !py-1">－</Btn>
            </div>
          </div>

          {/* command bar */}
          {!auto && (
            <div className="scroll pointer-events-auto absolute bottom-1 left-1/2 flex max-w-[calc(100%-8px)] -translate-x-1/2 items-stretch gap-1 overflow-x-auto sm:bottom-2">
              <Btn onClick={() => tune((e) => e.selectAll())} active={snap?.selected === 0} className={cmd} title="Приказ всему отделению">
                <span className={ico}>👥</span>{snap?.selected ? `Выбр.${snap.selected}` : 'Все'}
              </Btn>
              <div className="w-px bg-white/20" />
              {([['advance', '⬆', 'Вперёд'], ['hold', '■', 'Держать'], ['cover', '⛨', 'Укрытия'], ['flank', '↰', 'Фланг'], ['suppress', '≡', 'Давить'], ['auto', '✦', 'Сами'], ['retreat', '⬇', 'Отход']] as [Order, string, string][]).map(([o, i, n]) => (
                <Btn key={o} onClick={() => tune((e) => e.setOrder(o))} active={snap?.order === o && !snap?.selected} className={cmd} title={ORDER_NAMES[o]}>
                  <span className={ico}>{i}</span>{n}
                </Btn>
              ))}
              <div className="w-px bg-white/20" />
              <Btn onClick={() => tune((e) => e.rescue())} className={`${cmd} !border-[#7fae8a]/50`}><span className={ico}>⛑️</span>Спасать</Btn>
              <Btn onClick={() => tune((e) => e.setPending('grenade'))} active={snap?.pending === 'grenade'} className={cmd}><span className={ico}>💣</span>Граната</Btn>
              <Btn onClick={() => tune((e) => e.setPending('smoke'))} active={snap?.pending === 'smoke'} className={cmd}><span className={ico}>🌫️</span>Дым</Btn>
              <Btn onClick={() => tune((e) => e.ability(ability.target))} active={snap?.pending === 'ability'} disabled={(snap?.abilityCd ?? 1) > 0} className={cmd} title={ability.desc}>
                <span className={ico}>{ability.icon}</span>{(snap?.abilityCd ?? 0) > 0 ? `${Math.ceil(snap!.abilityCd)}с` : ability.name.split(' ')[0]}
              </Btn>
              <Btn onClick={() => tune((e) => e.setPending('finish'))} active={snap?.pending === 'finish'} className={`${cmd} !text-stone-500`}><span className={ico}>✕</span>Добить</Btn>
            </div>
          )}
          {auto && <div className="hud absolute bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap px-3 py-1 text-[11px]">Автобой · тяните для камеры · щипок — масштаб</div>}

          {report && !showReport && (
            <div className="pointer-events-auto absolute bottom-20 right-2"><Btn active onClick={() => setShowReport(true)}>Итоги боя</Btn></div>
          )}
        </div>
      </div>

      {menu && engine.current && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-3">
          <div className="scroll hud max-h-full w-full max-w-md space-y-3 overflow-y-auto p-4 text-xs">
            <div className="title text-xl text-[#e8dfc2]">Пауза</div>
            {([
              ['Громкость', 0, 1, 0.05, E().sound.volume, (e: Engine, v: number) => e.sound.setVolume(v)],
              ['Наклон камеры', 0.7, 1.12, 0.01, E().pitch, (e: Engine, v: number) => { e.pitch = v; }],
              ['Скорость кровопотери', 0.3, 2.5, 0.1, E().settings.bleed, (e: Engine, v: number) => { e.settings.bleed = v; }],
              ['Летальность', 0.4, 1.8, 0.1, E().settings.lethality, (e: Engine, v: number) => { e.settings.lethality = v; }],
            ] as [string, number, number, number, number, (e: Engine, v: number) => void][]).map(([n, min, max, step, val, fn]) => (
              <label key={n} className="flex items-center gap-2">
                <span className="w-36">{n}</span>
                <input type="range" min={min} max={max} step={step} value={val} onChange={(ev) => tune((e) => fn(e, Number(ev.target.value)))} className="flex-1 accent-[#b3a374]" />
              </label>
            ))}
            <div className="flex flex-wrap gap-1">
              <Btn active={E().settings.fogOfWar} onClick={() => tune((e) => { e.settings.fogOfWar = !e.settings.fogOfWar; })}>Туман войны</Btn>
              <Btn active={E().settings.ricochet} onClick={() => tune((e) => { e.settings.ricochet = !e.settings.ricochet; })}>Рикошеты</Btn>
              <Btn active={E().settings.autoRescue} onClick={() => tune((e) => { e.settings.autoRescue = !e.settings.autoRescue; })}>Авто-спасение</Btn>
              <Btn active={E().fx.gore > 0} onClick={() => tune((e) => { e.fx.gore = e.fx.gore ? 0 : 1; })}>Кровь</Btn>
              <Btn active={E().settings.friendlyFire} onClick={() => tune((e) => { e.settings.friendlyFire = !e.settings.friendlyFire; })}>Огонь по своим</Btn>
            </div>
            <div className="space-y-1 text-[11px] text-stone-400">
              <div>👆 Палец/мышь: тянуть — двигать камеру, щипок/колесо — масштаб, два пальца или правая кнопка — поворот.</div>
              <div>🎯 Коснитесь бойца — выбрать (долгое нажатие — добавить в группу), земли — идти туда, врага — сосредоточить огонь.</div>
              <div>⌨️ Пробел — пауза, WASD — камера, Q/E — поворот, 1–9 — бойцы, G — граната, F — поддержка, R — спасать.</div>
              <div>🩸 Таймер над бойцом — сколько осталось до гибели от кровопотери. Жгут и перевязка его снимают.</div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Btn active onClick={closeMenu}>Продолжить</Btn>
              <Btn onClick={onRestart}>Заново</Btn>
              <Btn onClick={onExit}>В главное меню</Btn>
            </div>
          </div>
        </div>
      )}

      {report && showReport && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 p-2">
          <div className="scroll hud max-h-full w-full max-w-2xl overflow-y-auto p-4 text-xs">
            <div className={`title text-2xl ${report.winner === 0 ? 'text-[#cfe0a8]' : 'text-[#e8917c]'}`}>
              {auto ? (report.winner === 2 ? 'Никого не осталось' : `Бой выигран: ${report.winner === 0 ? mine.name : foe.name}`)
                : report.winner === 0 ? 'Рубеж удержан' : report.winner === 2 ? 'Никто не победил'
                  : report.squad.some((s) => s.fate.startsWith('Эвакуирован') || s.fate.startsWith('Вышел')) ? 'Отделение отошло' : 'Отделение разбито'}
            </div>
            <div className="mb-2 text-stone-400">{info.name} · {fmt(report.time)}</div>
            <div className="mb-3 grid grid-cols-3 gap-1 text-center sm:grid-cols-5">
              {[['Спасено', report.saved], ['Жгутов', report.tourniquets], ['Пленных', report.prisoners], ['Добито раненых', report.finished], ['Выстрелов', report.shots]].map(([n, v]) => (
                <div key={n} className="border border-white/10 bg-black/30 p-1.5"><div className="text-lg text-[#e8dfc2]">{v}</div><div className="text-[9px] uppercase text-stone-500">{n}</div></div>
              ))}
            </div>
            <div className="label">Люди отделения</div>
            <div className="mb-3 divide-y divide-white/5">
              {report.squad.map((s) => (
                <div key={s.name} className="flex items-center gap-2 py-1">
                  <span className="w-24 truncate font-semibold">{s.name}</span>
                  <span className="hidden w-24 text-stone-500 sm:inline">{s.role}</span>
                  <span className={`flex-1 ${s.tone === 'dead' ? 'text-[#c0705f]' : toneCls[s.tone]}`}>{s.fate}</span>
                  {s.saved > 0 && <span title="Спас товарищей" className="text-[#a9c088]">⛑{s.saved}</span>}
                </div>
              ))}
            </div>
            <div className="mb-2 text-stone-400">Противник ({foe.name}): из {report.enemy.total} человек погибли {report.enemy.dead}, ранены {report.enemy.wounded}, в плену {report.enemy.prisoners}, отошли {report.enemy.escaped}.</div>
            <p className="mb-3 italic text-stone-500">
              {report.finished > 0 ? 'Некоторые решения остаются с человеком дольше, чем звон в ушах.'
                : report.saved > 0 ? 'Кто-то сегодня вернётся домой только потому, что другой не бросил его под огнём.'
                  : 'На войне не бывает чистых побед. Есть только те, кто вернулся.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <Btn active onClick={onRestart}>Ещё раз</Btn>
              <Btn onClick={() => setShowReport(false)}>Осмотреть поле</Btn>
              <Btn onClick={onExit}>В главное меню</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
