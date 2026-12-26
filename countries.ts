export type CamoType = 'multicam' | 'digital' | 'woodland' | 'desert' | 'flecktarn' | 'tiger' | 'dpm' | 'solid' | 'splinter' | 'm05';
export type HelmetType = 'fast' | 'ach' | 'ratnik' | 'pasgt' | 'mk7' | 'tall' | 'boonie' | 'mich' | 'spectra' | 'type88';
export type Ability = 'mortar' | 'drone_recon' | 'drone_bomb' | 'smoke' | 'medevac' | 'ambush' | 'rally' | 'marksman' | 'nvg' | 'barrage';

export interface Weapon {
  name: string;
  cls: 'rifle' | 'mg' | 'sniper' | 'pistol';
  rpm: number;
  mag: number;
  dmg: number;
  pen: number; // penetration power
  spread: number; // radians
  vel: number; // m/s (scaled)
  burst: [number, number];
  reload: number;
  len: number;
  tracer: number; // every Nth round
}

export const W = (
  name: string, cls: Weapon['cls'], rpm: number, mag: number, pen: number, spread: number, reload: number, len: number, extra: Partial<Weapon> = {},
): Weapon => ({
  name, cls, rpm, mag, pen, spread, reload, len,
  dmg: cls === 'sniper' ? 80 : cls === 'pistol' ? 25 : cls === 'mg' ? 45 : 40,
  vel: cls === 'sniper' ? 320 : cls === 'pistol' ? 150 : 250,
  burst: cls === 'mg' ? [6, 14] : cls === 'sniper' ? [1, 1] : cls === 'pistol' ? [1, 2] : [2, 4],
  tracer: cls === 'mg' ? 3 : 5,
  ...extra,
});

export interface Traits {
  accuracy: number; discipline: number; aggression: number; bravery: number;
  medic: number; speed: number; stealth: number; teamwork: number;
}

export interface Country {
  id: string;
  name: string;
  flag: FlagSpec;
  camo: CamoType;
  colors: string[]; // camo colors
  vest: string;
  helmet: HelmetType;
  helmetColor: string;
  armor: number; // chance plate stops a torso hit
  rifle: Weapon;
  mg: Weapon;
  marksman: Weapon;
  pistol: Weapon;
  traits: Traits;
  ability: Ability;
  doctrine: string;
  character: string;
  quote: string;
  names: string[];
  skin: string[];
  extras: ('nvg' | 'radio' | 'backpack' | 'kneepads' | 'scarf' | 'balaclava' | 'goggles' | 'shemagh' | 'tape_blue' | 'tape_white')[];
}

export type FlagSpec =
  | { t: 'h'; c: string[] }
  | { t: 'v'; c: string[] }
  | { t: 'nordic'; bg: string; c: string; c2?: string }
  | { t: 'us' } | { t: 'uk' } | { t: 'il' } | { t: 'cn' } | { t: 'kp' } | { t: 'pk' } | { t: 'in' } | { t: 'br' }
  | { t: 'tr' } | { t: 'ir' } | { t: 'sy' } | { t: 'kr' } | { t: 'jp' } | { t: 'au' } | { t: 'ca' } | { t: 'es' } | { t: 'vn' };

const T = (accuracy: number, discipline: number, aggression: number, bravery: number, medic: number, speed: number, stealth: number, teamwork: number): Traits =>
  ({ accuracy, discipline, aggression, bravery, medic, speed, stealth, teamwork });

const LIGHT = ['#c99a7b', '#b8876a', '#d6ab8c', '#a9785c'];
const MED = ['#b07d55', '#9c6b48', '#c28f66', '#8a5a3b'];
const EAST = ['#c7996f', '#b98a63', '#d3a981', '#a87b58'];
const MIX = ['#c99a7b', '#8a5a3b', '#6b4430', '#d6ab8c', '#a9785c'];

export const COUNTRIES: Country[] = [
  {
    id: 'ru', name: 'Россия', flag: { t: 'h', c: ['#f4f4f4', '#1c3f94', '#d52b1e'] },
    camo: 'digital', colors: ['#5d6345', '#7b7655', '#3d4130', '#8d8566'], vest: '#545a3c', helmet: 'ratnik', helmetColor: '#565b3e', armor: 0.45,
    rifle: W('АК-12', 'rifle', 700, 30, 1.05, 0.022, 2.6, 0.94), mg: W('ПКМ', 'mg', 700, 100, 1.6, 0.032, 6.5, 1.19),
    marksman: W('СВД', 'sniper', 60, 10, 1.9, 0.005, 3.2, 1.22), pistol: W('ПЯ «Грач»', 'pistol', 300, 18, 0.45, 0.04, 1.9, 0.2),
    traits: T(0.72, 0.68, 0.72, 0.8, 0.6, 1.0, 0.55, 0.65), ability: 'barrage',
    doctrine: 'Огневой вал: плотное подавление пулемётами, артиллерия по запросу, упорное удержание позиций.',
    character: 'Терпеливые и злые в обороне. Шутят, когда всё плохо.', quote: '«Своих не бросаем. Тащи его, прикрою».',
    names: ['Седой', 'Бурый', 'Марат', 'Лёха', 'Кузьма', 'Ильдар', 'Ворон', 'Тихий', 'Саня', 'Гром', 'Медведь', 'Шуруп'], skin: LIGHT,
    extras: ['radio', 'kneepads', 'backpack', 'tape_white'],
  },
  {
    id: 'ua', name: 'Украина', flag: { t: 'h', c: ['#0057b7', '#ffd700'] },
    camo: 'multicam', colors: ['#8a7d5c', '#5c6141', '#b3a580', '#4a3e2c'], vest: '#6e6a4c', helmet: 'fast', helmetColor: '#6b6a4a', armor: 0.45,
    rifle: W('АК-74М', 'rifle', 650, 30, 1.0, 0.021, 2.5, 0.94), mg: W('ПКМ', 'mg', 700, 100, 1.6, 0.031, 6.5, 1.19),
    marksman: W('UAR-10', 'sniper', 80, 20, 1.8, 0.005, 3.0, 1.15), pistol: W('Форт-12', 'pistol', 300, 12, 0.4, 0.04, 1.9, 0.19),
    traits: T(0.73, 0.66, 0.66, 0.86, 0.72, 1.02, 0.68, 0.74), ability: 'drone_bomb',
    doctrine: 'Малые группы, импровизация, FPV-дроны и сброс гранат сверху. Быстрая смена позиций.',
    character: 'Изобретательные и упрямые. Дрон — ещё один боец отделения.', quote: '«Дрон вижу. Держись, брат, идём».',
    names: ['Тарас', 'Микола', 'Скрипаль', 'Юрко', 'Богдан', 'Ведмідь', 'Остап', 'Зеник', 'Грек', 'Дід', 'Назар', 'Сокіл'], skin: LIGHT,
    extras: ['radio', 'kneepads', 'backpack', 'tape_blue'],
  },
  {
    id: 'us', name: 'США', flag: { t: 'us' },
    camo: 'multicam', colors: ['#9a8c6a', '#6c6b4a', '#bfb08a', '#5a4b36'], vest: '#8a7a58', helmet: 'fast', helmetColor: '#8d7e5c', armor: 0.6,
    rifle: W('M4A1', 'rifle', 750, 30, 1.0, 0.017, 2.3, 0.84), mg: W('M249 SAW', 'mg', 800, 200, 1.1, 0.033, 6.8, 1.04),
    marksman: W('M110A1', 'sniper', 90, 20, 1.85, 0.0045, 3.0, 1.1), pistol: W('M17', 'pistol', 320, 17, 0.45, 0.035, 1.6, 0.2),
    traits: T(0.78, 0.75, 0.62, 0.72, 0.85, 1.0, 0.55, 0.82), ability: 'medevac',
    doctrine: 'Огонь и манёвр, оптика на каждом стволе, лучшая тактическая медицина и эвакуация.',
    character: 'Много говорят по рации, но никогда не оставляют раненых.', quote: '«Man down! Covering fire, now!»',
    names: ['Miller', 'Ramirez', 'Jackson', 'Doc Reyes', 'Kowalski', 'Carter', 'Nguyen', 'Brooks', 'Hayes', 'Ortiz', 'Price', 'Walker'], skin: MIX,
    extras: ['nvg', 'radio', 'kneepads', 'backpack', 'goggles'],
  },
  {
    id: 'il', name: 'Израиль', flag: { t: 'il' },
    camo: 'solid', colors: ['#5f5e3f', '#66643f', '#565539', '#6b6947'], vest: '#59593d', helmet: 'mich', helmetColor: '#6a6848', armor: 0.62,
    rifle: W('M4 «Микро-Тавор»', 'rifle', 800, 30, 0.95, 0.018, 2.0, 0.72), mg: W('Negev NG7', 'mg', 750, 125, 1.55, 0.03, 6.0, 1.0),
    marksman: W('SR-25', 'sniper', 90, 20, 1.85, 0.0048, 3.0, 1.1), pistol: W('Jericho 941', 'pistol', 320, 16, 0.45, 0.035, 1.6, 0.2),
    traits: T(0.77, 0.7, 0.74, 0.8, 0.95, 1.04, 0.6, 0.86), ability: 'medevac',
    doctrine: 'Штурм в городской застройке, молниеносная эвакуация раненых под дымами.',
    character: 'Спорят друг с другом, но бегут за раненым без команды.', quote: '«Ховеш! Медик сюда, быстро!»',
    names: ['Ави', 'Нета', 'Йонатан', 'Шани', 'Эйтан', 'Омер', 'Тамир', 'Лиор', 'Дор', 'Гай', 'Ноам', 'Ярден'], skin: MED,
    extras: ['nvg', 'radio', 'kneepads', 'backpack'],
  },
  {
    id: 'de', name: 'Германия', flag: { t: 'h', c: ['#111111', '#dd0000', '#ffce00'] },
    camo: 'flecktarn', colors: ['#56603e', '#2f3a24', '#7a6b48', '#20221a'], vest: '#4d5436', helmet: 'spectra', helmetColor: '#4f5838', armor: 0.55,
    rifle: W('HK416 A8', 'rifle', 780, 30, 1.0, 0.0165, 2.4, 0.88), mg: W('MG5', 'mg', 800, 120, 1.65, 0.028, 6.0, 1.16),
    marksman: W('G28', 'sniper', 90, 20, 1.9, 0.004, 3.0, 1.1), pistol: W('P8', 'pistol', 300, 15, 0.45, 0.034, 1.7, 0.2),
    traits: T(0.8, 0.9, 0.5, 0.68, 0.8, 0.96, 0.6, 0.8), ability: 'marksman',
    doctrine: 'Методичность: сектора огня, точные короткие очереди, ни одного лишнего шага.',
    character: 'Спокойные, педантичные, считают патроны и секунды.', quote: '«Verwundeter! Сектор держу, работайте».',
    names: ['Weber', 'Schulz', 'Becker', 'Hoffmann', 'Krüger', 'Wolf', 'Brandt', 'Fuchs', 'Lange', 'Otto', 'Stein', 'Vogel'], skin: LIGHT,
    extras: ['radio', 'kneepads', 'backpack'],
  },
  {
    id: 'gb', name: 'Великобритания', flag: { t: 'uk' },
    camo: 'multicam', colors: ['#857a55', '#5a6040', '#a89c74', '#4c3f2a'], vest: '#77704e', helmet: 'mk7', helmetColor: '#736c4a', armor: 0.55,
    rifle: W('L85A3', 'rifle', 650, 30, 1.0, 0.0155, 2.7, 0.78), mg: W('L7A2 GPMG', 'mg', 700, 100, 1.7, 0.03, 7.0, 1.23),
    marksman: W('L129A1', 'sniper', 90, 20, 1.9, 0.0042, 3.1, 1.0), pistol: W('Glock 17', 'pistol', 320, 17, 0.45, 0.035, 1.6, 0.19),
    traits: T(0.8, 0.85, 0.6, 0.78, 0.8, 0.98, 0.65, 0.8), ability: 'smoke',
    doctrine: 'Профессиональные малые группы: дым, манёвр, штыковая дистанция без суеты.',
    character: 'Сухой юмор под обстрелом. Никакой паники.', quote: '«Bit of a problem. Smoke out, get him».',
    names: ['Hughes', 'Ellis', 'Taff', 'Jock', 'Harris', 'Cole', 'Sully', 'Baines', 'Ward', 'Moss', 'Tanner', 'Reid'], skin: MIX,
    extras: ['radio', 'kneepads', 'backpack', 'goggles'],
  },
  {
    id: 'fr', name: 'Франция', flag: { t: 'v', c: ['#0055a4', '#ffffff', '#ef4135'] },
    camo: 'woodland', colors: ['#6d6a48', '#3f4a2c', '#8c7450', '#242118'], vest: '#65603f', helmet: 'spectra', helmetColor: '#5f5e3e', armor: 0.52,
    rifle: W('HK416 F', 'rifle', 780, 30, 1.0, 0.0175, 2.4, 0.86), mg: W('Minimi 7.62', 'mg', 750, 100, 1.55, 0.031, 6.4, 1.0),
    marksman: W('SCAR-H PR', 'sniper', 90, 20, 1.85, 0.0046, 3.0, 1.05), pistol: W('Glock 17', 'pistol', 320, 17, 0.45, 0.035, 1.6, 0.19),
    traits: T(0.76, 0.78, 0.68, 0.76, 0.78, 1.0, 0.62, 0.76), ability: 'smoke',
    doctrine: 'Экспедиционная школа: быстрые перемещения, охват с фланга под дымом.',
    character: 'Гордые, резкие, держатся тесной группой.', quote: '«Blessé ! Fumigène, on le sort de là !»',
    names: ['Lefèvre', 'Moreau', 'Diallo', 'Roux', 'Fontaine', 'Benali', 'Garnier', 'Morel', 'Petit', 'Faure', 'Girard', 'Renard'], skin: MIX,
    extras: ['radio', 'kneepads', 'backpack', 'scarf'],
  },
  {
    id: 'cn', name: 'Китай', flag: { t: 'cn' },
    camo: 'digital', colors: ['#6b7150', '#475236', '#8d8a66', '#353a28'], vest: '#535a3e', helmet: 'tall', helmetColor: '#586040', armor: 0.5,
    rifle: W('QBZ-191', 'rifle', 750, 30, 1.05, 0.018, 2.3, 0.85), mg: W('QJY-201', 'mg', 700, 100, 1.55, 0.03, 6.0, 1.0),
    marksman: W('QBU-191', 'sniper', 90, 20, 1.6, 0.005, 2.8, 0.95), pistol: W('QSZ-92', 'pistol', 300, 15, 0.55, 0.038, 1.8, 0.19),
    traits: T(0.73, 0.88, 0.68, 0.76, 0.66, 1.0, 0.55, 0.84), ability: 'drone_recon',
    doctrine: 'Сетевое отделение: разведдрон, синхронный огонь и перекаты парами.',
    character: 'Молчаливые и синхронные, действуют как один механизм.', quote: '«伤员! Прикрытие установлено, выносим».',
    names: ['Ли', 'Ван', 'Чжан', 'Лю', 'Чэнь', 'Ян', 'Чжао', 'Хуан', 'Чжоу', 'У', 'Сюй', 'Сунь'], skin: EAST,
    extras: ['nvg', 'radio', 'kneepads', 'backpack', 'goggles'],
  },
  {
    id: 'kp', name: 'Северная Корея', flag: { t: 'kp' },
    camo: 'woodland', colors: ['#6a6a3f', '#3f4a28', '#86723f', '#2a2a18'], vest: '#57552f', helmet: 'type88', helmetColor: '#4d5230', armor: 0.12,
    rifle: W('Тип 88', 'rifle', 650, 30, 1.0, 0.027, 2.8, 0.93), mg: W('Тип 73', 'mg', 700, 100, 1.5, 0.038, 7.0, 1.19),
    marksman: W('СВД (Тип 78)', 'sniper', 50, 10, 1.85, 0.0075, 3.4, 1.22), pistol: W('Пэктусан', 'pistol', 280, 15, 0.45, 0.045, 2.1, 0.2),
    traits: T(0.6, 0.92, 0.94, 0.95, 0.35, 1.08, 0.7, 0.6), ability: 'rally',
    doctrine: 'Массированный натиск, фанатичная стойкость, почти нет брони и медицины.',
    character: 'Не отступают и не жалуются. Страшно молчат, когда ранены.', quote: '«Вперёд. Не останавливаться».',
    names: ['Пак', 'Ким', 'Ри', 'Чхве', 'Чон', 'Кан', 'Юн', 'Ан', 'Хон', 'Син', 'О', 'Квон'], skin: EAST,
    extras: ['backpack'],
  },
  {
    id: 'pk', name: 'Пакистан', flag: { t: 'pk' },
    camo: 'digital', colors: ['#9b8b66', '#6b6744', '#b8a67e', '#4d4a32'], vest: '#77704b', helmet: 'pasgt', helmetColor: '#857a55', armor: 0.3,
    rifle: W('G3A3', 'rifle', 550, 20, 1.45, 0.022, 2.8, 1.02, { dmg: 52, burst: [1, 3] }), mg: W('MG3', 'mg', 1100, 100, 1.65, 0.04, 6.5, 1.22),
    marksman: W('PSR-90', 'sniper', 70, 20, 1.95, 0.0055, 3.1, 1.2), pistol: W('PK-09', 'pistol', 300, 15, 0.45, 0.04, 1.9, 0.19),
    traits: T(0.72, 0.72, 0.7, 0.82, 0.55, 1.02, 0.62, 0.7), ability: 'mortar',
    doctrine: 'Горная школа: тяжёлый калибр, огонь на дальних дистанциях, миномётная поддержка.',
    character: 'Выносливые горцы, стреляют редко, но тяжело.', quote: '«Бхай, держись. Сейчас вытащу».',
    names: ['Ахмед', 'Билал', 'Фарук', 'Хамза', 'Имран', 'Юсуф', 'Асад', 'Саад', 'Талха', 'Умар', 'Зайн', 'Рашид'], skin: MED,
    extras: ['backpack', 'scarf'],
  },
  {
    id: 'in', name: 'Индия', flag: { t: 'in' },
    camo: 'digital', colors: ['#7d7452', '#525a38', '#a18f68', '#3c3826'], vest: '#5e5c3c', helmet: 'ach', helmetColor: '#636241', armor: 0.38,
    rifle: W('SIG 716i', 'rifle', 650, 20, 1.4, 0.019, 2.6, 0.99, { dmg: 50, burst: [1, 3] }), mg: W('Negev NG7', 'mg', 750, 125, 1.55, 0.033, 6.2, 1.0),
    marksman: W('Dragunov', 'sniper', 60, 10, 1.9, 0.0058, 3.2, 1.22), pistol: W('Browning 9mm', 'pistol', 280, 13, 0.45, 0.042, 2.0, 0.2),
    traits: T(0.73, 0.76, 0.68, 0.85, 0.6, 1.0, 0.66, 0.74), ability: 'mortar',
    doctrine: 'Высокогорье и джунгли: точный тяжёлый огонь, упорные ночные штурмы.',
    character: 'Полковое братство: за «своих» готовы на всё.', quote: '«Саатхи ранен! Не бросать!»',
    names: ['Арджун', 'Викрам', 'Гурприт', 'Радж', 'Санджай', 'Харприт', 'Нихил', 'Амар', 'Дев', 'Каран', 'Манодж', 'Сурья'], skin: MED,
    extras: ['backpack', 'kneepads'],
  },
  {
    id: 'br', name: 'Бразилия', flag: { t: 'br' },
    camo: 'woodland', colors: ['#5f6b3b', '#34421f', '#86714a', '#1d2114'], vest: '#4b5330', helmet: 'ach', helmetColor: '#4f5830', armor: 0.35,
    rifle: W('IMBEL IA2', 'rifle', 800, 30, 1.0, 0.022, 2.4, 0.85), mg: W('FN Minimi', 'mg', 750, 100, 1.1, 0.034, 6.4, 1.04),
    marksman: W('IMBEL .308', 'sniper', 40, 5, 1.9, 0.005, 3.6, 1.1), pistol: W('Taurus PT92', 'pistol', 320, 17, 0.45, 0.038, 1.7, 0.22),
    traits: T(0.69, 0.6, 0.78, 0.8, 0.66, 1.1, 0.75, 0.76), ability: 'ambush',
    doctrine: 'Мастера джунглей и фавел: скрытность, быстрые броски, засады накоротке.',
    character: 'Горячие, быстрые, держатся за своих как семья.', quote: '«Irmão caiu! Vamos buscar!»',
    names: ['Silva', 'Santos', 'Oliveira', 'Souza', 'Lima', 'Pereira', 'Costa', 'Rocha', 'Almeida', 'Nunes', 'Barros', 'Dias'], skin: MIX,
    extras: ['backpack', 'kneepads'],
  },
  {
    id: 'tr', name: 'Турция', flag: { t: 'tr' },
    camo: 'digital', colors: ['#877d5b', '#56603c', '#aa9a74', '#403a28'], vest: '#6b6848', helmet: 'ach', helmetColor: '#706c49', armor: 0.46,
    rifle: W('MPT-76', 'rifle', 650, 20, 1.4, 0.019, 2.6, 0.92, { dmg: 50, burst: [1, 3] }), mg: W('PMT-76', 'mg', 700, 100, 1.65, 0.031, 6.5, 1.2),
    marksman: W('KNT-308', 'sniper', 50, 10, 1.9, 0.0048, 3.2, 1.2), pistol: W('Canik TP9', 'pistol', 320, 18, 0.45, 0.035, 1.6, 0.2),
    traits: T(0.73, 0.76, 0.76, 0.82, 0.66, 1.0, 0.58, 0.74), ability: 'drone_bomb',
    doctrine: 'Барражирующие боеприпасы и ударные дроны впереди пехоты.',
    character: 'Решительные, дружные, не любят сидеть на месте.', quote: '«Yaralı var! Koru beni!»',
    names: ['Эмре', 'Мурат', 'Яман', 'Бурак', 'Кемаль', 'Серкан', 'Озан', 'Тунч', 'Волкан', 'Арда', 'Джан', 'Хакан'], skin: MED,
    extras: ['radio', 'backpack', 'kneepads', 'goggles'],
  },
  {
    id: 'ir', name: 'Иран', flag: { t: 'ir' },
    camo: 'desert', colors: ['#a08d66', '#7d7150', '#bfab82', '#5e5139'], vest: '#6f6241', helmet: 'pasgt', helmetColor: '#7b6e4a', armor: 0.28,
    rifle: W('AK-103', 'rifle', 600, 30, 1.2, 0.025, 2.6, 0.94, { dmg: 45 }), mg: W('PKM', 'mg', 700, 100, 1.6, 0.034, 6.8, 1.19),
    marksman: W('Нахджир', 'sniper', 55, 10, 1.85, 0.0062, 3.3, 1.22), pistol: W('PC-9 «Зоаф»', 'pistol', 290, 15, 0.45, 0.042, 2.0, 0.2),
    traits: T(0.68, 0.7, 0.76, 0.88, 0.52, 1.0, 0.7, 0.68), ability: 'mortar',
    doctrine: 'Асимметричная война: засады, миномёты, дешёвые дроны.',
    character: 'Стойкие, умеют ждать часами ради одного выстрела.', quote: '«Брат ранен. Прикрой меня».',
    names: ['Реза', 'Али', 'Хоссейн', 'Мехди', 'Амир', 'Саид', 'Бахрам', 'Кавех', 'Навид', 'Пейман', 'Фархад', 'Сохраб'], skin: MED,
    extras: ['backpack', 'shemagh'],
  },
  {
    id: 'sy', name: 'Сирия', flag: { t: 'sy' },
    camo: 'desert', colors: ['#9c8a63', '#6e6143', '#b39f77', '#4e4330'], vest: '#57503a', helmet: 'pasgt', helmetColor: '#6d6345', armor: 0.15,
    rifle: W('AKM', 'rifle', 600, 30, 1.2, 0.028, 2.7, 0.88, { dmg: 45 }), mg: W('РПК', 'mg', 600, 75, 1.2, 0.035, 4.5, 1.04),
    marksman: W('СВД', 'sniper', 55, 10, 1.85, 0.0065, 3.3, 1.22), pistol: W('ПМ', 'pistol', 260, 8, 0.3, 0.045, 2.0, 0.17),
    traits: T(0.66, 0.55, 0.68, 0.9, 0.55, 1.02, 0.74, 0.72), ability: 'ambush',
    doctrine: 'Война в руинах: лазы в стенах, снайперы, засады вблизи. Выжившие годами боёв.',
    character: 'Уставшие ветераны. Видели слишком много, но всё ещё тащат друзей.', quote: '«Я тебя не оставлю, ахи».',
    names: ['Омар', 'Самир', 'Халид', 'Тарик', 'Фади', 'Маджид', 'Набиль', 'Васим', 'Яхья', 'Басель', 'Гасан', 'Рами'], skin: MED,
    extras: ['shemagh', 'backpack'],
  },
  {
    id: 'pl', name: 'Польша', flag: { t: 'h', c: ['#ffffff', '#dc143c'] },
    camo: 'woodland', colors: ['#6e6b48', '#414a2a', '#94815a', '#252318'], vest: '#585a38', helmet: 'fast', helmetColor: '#5a5e3a', armor: 0.5,
    rifle: W('MSBS Grot', 'rifle', 750, 30, 1.0, 0.018, 2.3, 0.9), mg: W('UKM-2000', 'mg', 750, 100, 1.6, 0.031, 6.4, 1.15),
    marksman: W('Bor', 'sniper', 40, 10, 1.95, 0.0046, 3.4, 1.15), pistol: W('VIS 100', 'pistol', 320, 17, 0.45, 0.036, 1.7, 0.2),
    traits: T(0.76, 0.76, 0.7, 0.84, 0.74, 1.0, 0.6, 0.8), ability: 'rally',
    doctrine: 'Упорная оборона и резкие контратаки. Сплочённость выше всего.',
    character: 'Упрямые, прямые, не сдают ни метра.', quote: '«Ranny! Osłaniam, ciągnij go!»',
    names: ['Kowalski', 'Nowak', 'Wiśniewski', 'Zieliński', 'Kamil', 'Bartek', 'Piotrek', 'Wojtek', 'Sikora', 'Lis', 'Orzeł', 'Duda'], skin: LIGHT,
    extras: ['radio', 'kneepads', 'backpack'],
  },
  {
    id: 'kr', name: 'Южная Корея', flag: { t: 'kr' },
    camo: 'digital', colors: ['#77775a', '#4c5540', '#9c9270', '#34342a'], vest: '#575a44', helmet: 'ach', helmetColor: '#5f6148', armor: 0.5,
    rifle: W('K2C1', 'rifle', 750, 30, 1.0, 0.018, 2.3, 0.97), mg: W('K15', 'mg', 800, 200, 1.1, 0.033, 6.6, 1.03),
    marksman: W('K14', 'sniper', 40, 5, 1.95, 0.0044, 3.5, 1.15), pistol: W('K5', 'pistol', 300, 13, 0.45, 0.038, 1.7, 0.19),
    traits: T(0.77, 0.86, 0.64, 0.76, 0.76, 1.04, 0.56, 0.82), ability: 'drone_recon',
    doctrine: 'Высокая готовность: дроны-разведчики и быстрые реакции отделения.',
    character: 'Дисциплинированные и собранные, не теряют голову.', quote: '«부상자! Эвакуируем!»',
    names: ['Мин-джун', 'Со-джун', 'До-юн', 'Джи-хо', 'Хён-у', 'Сон-мин', 'Тэ-ян', 'Джун-со', 'Ын-у', 'Ю-чан', 'Си-у', 'Кон-у'], skin: EAST,
    extras: ['nvg', 'radio', 'kneepads', 'backpack'],
  },
  {
    id: 'jp', name: 'Япония', flag: { t: 'jp' },
    camo: 'digital', colors: ['#6f7048', '#3f4a2c', '#8a7b52', '#2c2f1e'], vest: '#4f5432', helmet: 'type88', helmetColor: '#525a34', armor: 0.45,
    rifle: W('Howa Type 20', 'rifle', 750, 30, 1.0, 0.0155, 2.4, 0.85), mg: W('Minimi', 'mg', 750, 200, 1.1, 0.03, 6.6, 1.04),
    marksman: W('M24 SWS', 'sniper', 30, 5, 1.95, 0.0038, 3.6, 1.1), pistol: W('SFP9', 'pistol', 320, 15, 0.45, 0.033, 1.6, 0.19),
    traits: T(0.82, 0.94, 0.42, 0.7, 0.86, 0.98, 0.7, 0.86), ability: 'marksman',
    doctrine: 'Оборонительная точность: маскировка, выверенный огонь, забота о каждом бойце.',
    character: 'Тихие, вежливые, предельно внимательные.', quote: '«負傷者! Я рядом, не шевелись».',
    names: ['Сато', 'Судзуки', 'Такахаси', 'Танака', 'Ито', 'Ватанабэ', 'Кимура', 'Хаяси', 'Мори', 'Ода', 'Фудзии', 'Накано'], skin: EAST,
    extras: ['radio', 'kneepads', 'backpack'],
  },
  {
    id: 'au', name: 'Австралия', flag: { t: 'au' },
    camo: 'multicam', colors: ['#9b8e68', '#6b7452', '#c0ab80', '#7a5c3c'], vest: '#7d7452', helmet: 'ach', helmetColor: '#857b58', armor: 0.52,
    rifle: W('EF88 Austeyr', 'rifle', 700, 30, 1.0, 0.016, 2.6, 0.73), mg: W('MAG 58', 'mg', 700, 100, 1.7, 0.03, 7.0, 1.26),
    marksman: W('HK417', 'sniper', 90, 20, 1.9, 0.0046, 3.0, 1.0), pistol: W('F9 (SIG)', 'pistol', 300, 15, 0.45, 0.035, 1.7, 0.2),
    traits: T(0.79, 0.74, 0.64, 0.8, 0.8, 1.02, 0.76, 0.82), ability: 'ambush',
    doctrine: 'Дальние дозоры: тихо подойти, ударить из засады, уйти.',
    character: 'Расслабленные до первого выстрела, потом — хищники.', quote: '«Mate down. I got ya, stay with me».',
    names: ['Macca', 'Davo', 'Kenno', 'Shaz', 'Bluey', 'Tommo', 'Robbo', 'Jonesy', 'Wazza', 'Smitty', 'Hendo', 'Gibbo'], skin: MIX,
    extras: ['radio', 'kneepads', 'backpack', 'goggles'],
  },
  {
    id: 'ca', name: 'Канада', flag: { t: 'ca' },
    camo: 'digital', colors: ['#5b6a3f', '#35452a', '#86714c', '#1f2316'], vest: '#4d5534', helmet: 'mich', helmetColor: '#505a36', armor: 0.52,
    rifle: W('C8A3', 'rifle', 750, 30, 1.0, 0.0165, 2.3, 0.84), mg: W('C9A2', 'mg', 750, 200, 1.1, 0.032, 6.6, 1.0),
    marksman: W('C14 Timberwolf', 'sniper', 30, 5, 2.1, 0.003, 3.8, 1.25, { dmg: 95 }), pistol: W('P320', 'pistol', 320, 17, 0.45, 0.035, 1.6, 0.2),
    traits: T(0.82, 0.76, 0.54, 0.76, 0.84, 0.98, 0.68, 0.84), ability: 'marksman',
    doctrine: 'Лучшие снайперы: дальний точный огонь и холодный расчёт.',
    character: 'Вежливые даже под огнём. Стреляют один раз.', quote: '«Sorry, eh. Один патрон — один».',
    names: ['Tremblay', 'Gagnon', 'MacDonald', 'Roy', 'Leblanc', 'Fraser', 'Singh', 'Bouchard', 'Kane', 'Wilson', 'Côté', 'Young'], skin: MIX,
    extras: ['radio', 'kneepads', 'backpack'],
  },
  {
    id: 'it', name: 'Италия', flag: { t: 'v', c: ['#009246', '#ffffff', '#ce2b37'] },
    camo: 'woodland', colors: ['#726d4a', '#46512f', '#96805a', '#2c2a1c'], vest: '#605d3d', helmet: 'mich', helmetColor: '#646240', armor: 0.48,
    rifle: W('Beretta ARX160', 'rifle', 700, 30, 1.0, 0.0185, 2.2, 0.82), mg: W('MG42/59', 'mg', 900, 100, 1.65, 0.038, 6.5, 1.22),
    marksman: W('ARX200', 'sniper', 90, 20, 1.85, 0.005, 3.0, 1.0), pistol: W('Beretta APX', 'pistol', 320, 17, 0.45, 0.035, 1.6, 0.19),
    traits: T(0.73, 0.68, 0.64, 0.72, 0.84, 1.0, 0.62, 0.82), ability: 'smoke',
    doctrine: 'Альпийская и городская пехота: дым, взаимовыручка, гибкий манёвр.',
    character: 'Эмоциональные, шумные, сердечные — раненого не бросят никогда.', quote: '«Ferito! Fumo, fumo! Lo prendo io!»',
    names: ['Rossi', 'Russo', 'Ferrari', 'Esposito', 'Bianchi', 'Romano', 'Greco', 'Conti', 'Marino', 'Bruno', 'Gallo', 'Rizzo'], skin: LIGHT,
    extras: ['radio', 'kneepads', 'backpack', 'scarf'],
  },
  {
    id: 'es', name: 'Испания', flag: { t: 'es' },
    camo: 'digital', colors: ['#7f7a54', '#545d38', '#a39069', '#3d3a26'], vest: '#66643f', helmet: 'spectra', helmetColor: '#696844', armor: 0.45,
    rifle: W('HK G36 E', 'rifle', 750, 30, 1.0, 0.019, 2.4, 0.9), mg: W('MG4', 'mg', 850, 100, 1.1, 0.033, 6.2, 1.03),
    marksman: W('Accuracy AW', 'sniper', 30, 5, 2.0, 0.0038, 3.6, 1.2), pistol: W('FN FNP-9', 'pistol', 320, 16, 0.45, 0.036, 1.7, 0.2),
    traits: T(0.74, 0.7, 0.72, 0.82, 0.74, 1.02, 0.6, 0.78), ability: 'rally',
    doctrine: 'Легионерский дух: быстрый натиск и взаимовыручка.',
    character: '«Легион не бросает своих» — и это не лозунг.', quote: '«¡Herido! ¡Cubridme, voy a por él!»',
    names: ['García', 'Martín', 'López', 'Ruiz', 'Navarro', 'Torres', 'Ramos', 'Gil', 'Serrano', 'Molina', 'Ortega', 'Vega'], skin: LIGHT,
    extras: ['radio', 'kneepads', 'backpack'],
  },
  {
    id: 'se', name: 'Швеция', flag: { t: 'nordic', bg: '#006aa7', c: '#fecc00' },
    camo: 'splinter', colors: ['#6c7449', '#2f3d25', '#9a8a5c', '#1c211a'], vest: '#525a36', helmet: 'fast', helmetColor: '#586238', armor: 0.55,
    rifle: W('AK 24', 'rifle', 700, 30, 1.05, 0.016, 2.3, 0.88), mg: W('Ksp 58', 'mg', 750, 100, 1.7, 0.03, 6.8, 1.26),
    marksman: W('Psg 90', 'sniper', 30, 10, 2.0, 0.0036, 3.5, 1.2), pistol: W('Glock 17', 'pistol', 320, 17, 0.45, 0.035, 1.6, 0.19),
    traits: T(0.8, 0.82, 0.56, 0.74, 0.82, 0.98, 0.8, 0.84), ability: 'ambush',
    doctrine: 'Тотальная оборона: маскировка, засады на дорогах, гибкий отход.',
    character: 'Сдержанные, самостоятельные, отлично маскируются.', quote: '«Skadad! Дым, отходим вместе».',
    names: ['Andersson', 'Lindqvist', 'Berg', 'Nyström', 'Holm', 'Sandberg', 'Ek', 'Lund', 'Åberg', 'Dahl', 'Sjöberg', 'Norén'], skin: LIGHT,
    extras: ['radio', 'kneepads', 'backpack'],
  },
  {
    id: 'fi', name: 'Финляндия', flag: { t: 'nordic', bg: '#f4f4f4', c: '#003580' },
    camo: 'm05', colors: ['#5d6a45', '#303f2a', '#7f7350', '#1d2318'], vest: '#47523a', helmet: 'ach', helmetColor: '#4b5838', armor: 0.45,
    rifle: W('RK 62M', 'rifle', 650, 30, 1.2, 0.0175, 2.5, 0.92, { dmg: 45 }), mg: W('PKM', 'mg', 700, 100, 1.6, 0.03, 6.5, 1.19),
    marksman: W('TKIV 85', 'sniper', 30, 10, 2.0, 0.0028, 3.6, 1.2, { dmg: 92 }), pistol: W('Glock 17', 'pistol', 320, 17, 0.45, 0.033, 1.6, 0.19),
    traits: T(0.85, 0.82, 0.55, 0.88, 0.76, 0.98, 0.94, 0.72), ability: 'ambush',
    doctrine: 'Тактика «мотти»: невидимость, дробление противника, убийственно точный огонь.',
    character: 'Молчат. Ждут. Стреляют. Сису.', quote: '«Haavoittunut. Sisu. Встанешь».',
    names: ['Virtanen', 'Korhonen', 'Mäkinen', 'Nieminen', 'Häyhä', 'Laine', 'Heikkinen', 'Koski', 'Aalto', 'Salo', 'Rinne', 'Lehto'], skin: LIGHT,
    extras: ['backpack', 'balaclava'],
  },
  {
    id: 'vn', name: 'Вьетнам', flag: { t: 'vn' },
    camo: 'tiger', colors: ['#6f7045', '#33401f', '#8b7a4a', '#161a10'], vest: '#525030', helmet: 'boonie', helmetColor: '#565a34', armor: 0.15,
    rifle: W('STV-380', 'rifle', 650, 30, 1.15, 0.023, 2.6, 0.9, { dmg: 44 }), mg: W('РПД', 'mg', 650, 100, 1.2, 0.033, 6.0, 1.04),
    marksman: W('SGL-762', 'sniper', 50, 10, 1.85, 0.0052, 3.3, 1.2), pistol: W('K54', 'pistol', 270, 8, 0.6, 0.042, 2.0, 0.19),
    traits: T(0.72, 0.8, 0.66, 0.9, 0.7, 1.06, 0.96, 0.8), ability: 'ambush',
    doctrine: 'Невидимая пехота: ползком, из зарослей, удар в упор и отход.',
    character: 'Лёгкие, тихие, терпеливые. Земля — их укрытие.', quote: '«Đồng chí! Я тащу тебя, не кричи».',
    names: ['Нгуен', 'Чан', 'Ле', 'Фам', 'Хоанг', 'Фан', 'Ву', 'Данг', 'Буй', 'До', 'Хо', 'Нго'], skin: EAST,
    extras: ['backpack', 'scarf'],
  },
];

export const ABILITY_INFO: Record<Ability, { name: string; icon: string; desc: string; cd: number; target: boolean }> = {
  mortar: { name: 'Миномёт', icon: '💥', desc: 'Три 82-мм мины по указанной точке (задержка 3 с).', cd: 60, target: true },
  barrage: { name: 'Арт-залп', icon: '🎯', desc: 'Залп из пяти снарядов по площади (задержка 4 с).', cd: 75, target: true },
  drone_recon: { name: 'Разведдрон', icon: '🛰️', desc: 'Вскрывает всех противников на 14 с.', cd: 45, target: false },
  drone_bomb: { name: 'Дрон-бомбер', icon: '🛸', desc: 'FPV-дрон сбрасывает гранаты на точку.', cd: 45, target: true },
  smoke: { name: 'Дымовая завеса', icon: '🌫️', desc: 'Плотная стена дыма в точке.', cd: 30, target: true },
  medevac: { name: 'CASEVAC', icon: '⛑️', desc: 'Жгуты и гемостатики: останавливает кровотечение у раненых, выносит без паники.', cd: 70, target: false },
  ambush: { name: 'Засада', icon: '🌿', desc: 'Отделение 15 с почти невидимо и стреляет точнее.', cd: 55, target: false },
  rally: { name: 'Держать строй', icon: '📣', desc: 'Снимает подавление и панику, поднимает мораль.', cd: 45, target: false },
  marksman: { name: 'Прицельный огонь', icon: '🔭', desc: '12 с удвоенной точности всего отделения.', cd: 50, target: false },
  nvg: { name: 'ПНВ', icon: '🌙', desc: 'Ночное видение.', cd: 40, target: false },
};
