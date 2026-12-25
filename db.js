/* IndexedDB storage + image compression + store helpers */
const DB_NAME = 'wishnotes_db_v1';
const DB_VER = 1;
const STORE_STATE = 'state';
const STATE_KEY = 'main';

const CURRENCIES = {
  '₸': { label: '₸ (KZT)', name: 'Тенге' },
  '¥': { label: '¥ (CNY)', name: 'Юань' },
  '$': { label: '$ (USD)', name: 'Доллар' },
  '₽': { label: '₽ (RUB)', name: 'Рубль' }
};

const TYPE_COLORS = ['#f5b82e', '#60a5fa', '#a78bfa', '#34d399', '#fb7185', '#fb923c', '#94a3b8'];

function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function detectStore(url) {
  const s = (url || '').toLowerCase();
  if (!s) return { key: 'other', label: 'Ссылка', cls: '' };
  if (s.includes('yangkeduo.com') || s.includes('pinduoduo')) return { key: 'pinduoduo', label: 'Pinduoduo', cls: 'store-pinduoduo' };
  if (s.includes('kaspi.kz')) return { key: 'kaspi', label: 'Kaspi', cls: 'store-kaspi' };
  if (s.includes('wildberries.') || s.includes('wb.ru')) return { key: 'wb', label: 'Wildberries', cls: 'store-wb' };
  if (s.includes('ozon.')) return { key: 'ozon', label: 'Ozon', cls: 'store-ozon' };
  if (s.includes('aliexpress.') || s.includes('ali.click')) return { key: 'aliexpress', label: 'AliExpress', cls: 'store-aliexpress' };
  if (s.includes('taobao.com') || s.includes('tmall.com')) return { key: 'other', label: 'Taobao', cls: '' };
  try {
    const h = new URL(url.startsWith('http') ? url : 'https://' + url).hostname.replace(/^www\./, '');
    return { key: 'other', label: h, cls: '' };
  } catch {
    return { key: 'other', label: 'Ссылка', cls: '' };
  }
}

function normalizeUrl(url) {
  const u = (url || '').trim();
  if (!u) return '';
  if (/^https?:\/\//i.test(u)) return u;
  return 'https://' + u;
}

function formatMoney(num, currency = '₸') {
  const n = Number(num) || 0;
  return `${n.toLocaleString('ru-RU')} ${currency}`;
}

function formatDateShort(ts) {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return 'Сегодня';
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Вчера';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}.${mm}.${d.getFullYear()}`;
}

function createPlaceholderSvg(label, bg = '#232328', accent = '#f5b82e') {
  const raw = String(label || 'Товар').trim();
  const clipped = raw.length > 16 ? raw.slice(0, 15).trim() + '…' : raw;
  const safe = clipped.replace(/[<>&"]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">
    <rect width="400" height="300" fill="${bg}"/>
    <rect x="24" y="24" width="352" height="252" rx="22" fill="none" stroke="${accent}" stroke-opacity="0.35" stroke-width="3" stroke-dasharray="10 8"/>
    <text x="200" y="142" fill="${accent}" font-family="sans-serif" font-size="28" font-weight="700" text-anchor="middle">${safe}</text>
    <text x="200" y="178" fill="#8e8e98" font-family="sans-serif" font-size="16" text-anchor="middle">Нажми, чтобы добавить скрин</text>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function getDefaultState() {
  const now = Date.now();
  return {
    version: 1,
    settings: {
      savedMoney: { '₸': 0, '¥': 0, '$': 0, '₽': 0 },
      hideBoughtInLists: false
    },
    types: [
      { id: 't_wishlist', name: 'Хотелки', color: '#f5b82e', subtypes: ['Первичные покупки', 'Периферия', 'Накопить'] },
      { id: 't_mecha', name: 'Gundam / Mecha', color: '#60a5fa', subtypes: ['Main', 'Модели', 'Подставки'] },
      { id: 't_combo', name: 'Сочетания', color: '#a78bfa', subtypes: ['Фигурки + боксы', 'Полки'] },
      { id: 't_tools', name: 'Инструменты', color: '#34d399', subtypes: ['Покраска', 'Сборка', 'Защита'] }
    ],
    lists: [
      {
        id: 'l_gundam',
        title: 'Gundam / Mecha',
        typeId: 't_mecha',
        subtype: 'Main',
        pinned: true,
        updatedAt: now - 3600_000 * 12,
        items: [
          {
            id: 'i_barbatos',
            title: 'Barbatos',
            series: 'Gundam: IBO',
            isCombo: false,
            price: 0,
            currency: '¥',
            status: 'bought',
            priority: 'medium',
            note: 'Пример — нажми на карточку, чтобы заменить скрин и вставить ссылку Pinduoduo',
            photos: [],
            links: [],
            createdAt: now - 3600_000 * 48
          },
          {
            id: 'i_ikaruga',
            title: 'Ikaruga',
            isCombo: false,
            price: 0,
            currency: '¥',
            status: 'saved',
            priority: 'high',
            note: 'Пример — добавь скриншот и ссылку',
            photos: [],
            links: [],
            createdAt: now - 3600_000 * 24
          }
        ]
      },
      {
        id: 'l_primary',
        title: 'Первичные покупки',
        typeId: 't_wishlist',
        subtype: 'Первичные покупки',
        pinned: true,
        updatedAt: now - 3600_000 * 36,
        items: [
          {
            id: 'i_phone',
            title: 'Смартфон',
            isCombo: false,
            price: 500000,
            currency: '₸',
            status: 'saving',
            priority: 'high',
            note: 'Ориентир 500к+-',
            photos: [],
            links: [],
            createdAt: now - 3600_000 * 38
          },
          {
            id: 'i_m2',
            title: 'M.2 SSD + корпус 40Gbps',
            isCombo: true,
            price: 150000,
            currency: '₸',
            status: 'saved',
            priority: 'medium',
            note: '150к+ · можно прикрепить сразу несколько скринов и ссылок',
            photos: [],
            links: [
              { id: 'lnk_ex1', label: 'Корпус 40Gbps', url: '' },
              { id: 'lnk_ex2', label: 'NVMe SSD', url: '' }
            ],
            createdAt: now - 3600_000 * 37
          },
          {
            id: 'i_hp',
            title: 'Наушники / периферия',
            isCombo: false,
            price: 80000,
            currency: '₸',
            status: 'saved',
            priority: 'medium',
            note: '80к+',
            photos: [],
            links: [],
            createdAt: now - 3600_000 * 36
          }
        ]
      },
      {
        id: 'l_combos',
        title: 'Сочетание товаров',
        typeId: 't_combo',
        subtype: 'Фигурки + боксы',
        pinned: false,
        updatedAt: now - 3600_000 * 60,
        items: [
          {
            id: 'i_combo_1',
            title: 'Сет: фигурка + акриловый бокс',
            series: 'Overlord',
            isCombo: true,
            price: 0,
            currency: '¥',
            status: 'saved',
            priority: 'medium',
            note: 'Режим «Сет»: загрузи 2–4 скрина коллажем и подпиши каждую ссылку ниже',
            photos: [],
            links: [
              { id: 'lnk_c1', label: 'Фигурка 1', url: '' },
              { id: 'lnk_c2', label: 'Фигурка 2', url: '' },
              { id: 'lnk_c3', label: 'Акриловый бокс', url: '' }
            ],
            createdAt: now - 3600_000 * 60
          }
        ]
      },
      {
        id: 'l_tools',
        title: 'Инструменты для изделий',
        typeId: 't_tools',
        subtype: 'Покраска',
        pinned: false,
        updatedAt: now - 3600_000 * 72,
        items: [
          {
            id: 'i_tools_1',
            title: 'Маркеры для покраски моделей',
            isCombo: true,
            price: 0,
            currency: '¥',
            status: 'saved',
            priority: 'low',
            note: 'Поддерживает 2 скрина рядом (как в твоих заметках)',
            photos: [],
            links: [],
            createdAt: now - 3600_000 * 72
          }
        ]
      }
    ]
  };
}

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_STATE)) {
        db.createObjectStore(STORE_STATE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadState() {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_STATE, 'readonly');
      const req = tx.objectStore(STORE_STATE).get(STATE_KEY);
      req.onsuccess = () => {
        db.close();
        if (req.result && req.result.lists && req.result.types) {
          resolve(req.result);
        } else {
          resolve(getDefaultState());
        }
      };
      req.onerror = () => { db.close(); reject(req.error); };
    });
  } catch {
    return getDefaultState();
  }
}

async function saveState(state) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_STATE, 'readwrite');
    const req = tx.objectStore(STORE_STATE).put(state, STATE_KEY);
    req.onsuccess = () => { db.close(); resolve(); };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

/* Compress screenshot/image on-device so 100+ screenshots stay small in IndexedDB */
function compressImageFile(file, maxDim = 1280, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Не удалось прочитать изображение'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Формат изображения не поддерживается'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        let dataUrl = canvas.toDataURL('image/webp', quality);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        resolve(dataUrl);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function downloadJsonBackup(state) {
  const payload = JSON.stringify(state);
  const blob = new Blob([payload], { type: 'application/json' });
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = URL.createObjectURL(blob);
  a.download = `wishnotes-backup-${stamp}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
