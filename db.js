/* IndexedDB storage + image compression + store helpers */
const DB_NAME = 'wishnotes_db_v2';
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
  return {
    version: 2,
    settings: {
      savedMoney: { '₸': 0, '¥': 0, '$': 0, '₽': 0 },
      hideBoughtInLists: false
    },
    types: [
      { id: 't_main', name: 'Общее', color: '#f5b82e', subtypes: [] }
    ],
    lists: []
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
