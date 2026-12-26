/* Хотелки — AMOLED offline wishlist & product notes PWA */
let state = null;
let currentTab = 'home';
let activeTypeId = 'all';
let activeSubtype = 'all';
let searchQuery = '';
let activeListId = null;
let toastTimer = null;

// Temporary editor state for paste/file handling
let editorCtx = null;

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractFirstUrl(text) {
  const m = String(text || '').match(/https?:\/\/[^\s"'<>]+/i);
  return m ? m[0] : '';
}

function showToast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2200);
}

async function persist() {
  try {
    await saveState(state);
  } catch (e) {
    console.error(e);
    showToast('Ошибка сохранения: проверь память');
  }
}

function getType(typeId) {
  return state.types.find((t) => t.id === typeId) || state.types[0] || { id: 'none', name: 'Другое', color: '#94a3b8', subtypes: [] };
}

function getList(listId) {
  return state.lists.find((l) => l.id === listId) || null;
}

function calcListTotals(list, includeBought = false) {
  const map = {};
  for (const it of list.items) {
    if (!includeBought && it.status === 'bought') continue;
    const p = Number(it.price) || 0;
    if (p > 0) {
      const c = it.currency || '₸';
      map[c] = (map[c] || 0) + p;
    }
  }
  return map;
}

function formatTotalsMap(map) {
  const entries = Object.entries(map).filter(([, v]) => v > 0);
  if (!entries.length) return '';
  return entries.map(([c, v]) => formatMoney(v, c)).join(' · ');
}

function firstPhotosFromList(list, limit = 4) {
  const out = [];
  for (const it of list.items) {
    for (const p of it.photos || []) {
      if (p) out.push(p);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/* ==================== RENDERING ==================== */

function renderAll() {
  renderHome();
  if (currentTab === 'items') renderAllItems();
  if (currentTab === 'budget') renderBudget();
  if (activeListId) renderListDetail();
}

function renderTypeChips() {
  const chips = $('#type-chips');
  const allActive = activeTypeId === 'all' ? 'active' : '';
  let html = `<button class="chip ${allActive}" data-type="all">Все</button>`;
  for (const t of state.types) {
    const act = activeTypeId === t.id ? 'active' : '';
    html += `<button class="chip ${act}" data-type="${esc(t.id)}">
      <span class="dot" style="background:${esc(t.color)}"></span>${esc(t.name)}
    </button>`;
  }
  html += `<button class="chip chip-edit-pill" data-open-cats="1">Изм.</button>`;
  chips.innerHTML = html;

  chips.querySelectorAll('.chip[data-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTypeId = btn.dataset.type;
      activeSubtype = 'all';
      renderHome();
    });
  });
  chips.querySelector('[data-open-cats]')?.addEventListener('click', openTypesManager);

  // Subtypes row
  const subWrap = $('#subtype-chips-wrap');
  const subEl = $('#subtype-chips');
  if (activeTypeId === 'all') {
    subWrap.classList.add('hidden');
    return;
  }
  const t = getType(activeTypeId);
  if (!t || !t.subtypes || !t.subtypes.length) {
    subWrap.classList.add('hidden');
    return;
  }
  subWrap.classList.remove('hidden');
  let sh = `<button class="chip chip-sub ${activeSubtype === 'all' ? 'active' : ''}" data-sub="all">Все подтипы</button>`;
  for (const s of t.subtypes) {
    sh += `<button class="chip chip-sub ${activeSubtype === s ? 'active' : ''}" data-sub="${esc(s)}">${esc(s)}</button>`;
  }
  sh += `<button class="chip chip-sub chip-edit-pill" data-open-cats="1">Изм.</button>`;
  subEl.innerHTML = sh;
  subEl.querySelectorAll('.chip[data-sub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeSubtype = btn.dataset.sub;
      renderHome();
    });
  });
  subEl.querySelector('[data-open-cats]')?.addEventListener('click', openTypesManager);
}

function listMatchesFilter(list) {
  if (activeTypeId !== 'all' && list.typeId !== activeTypeId) return false;
  if (activeSubtype !== 'all' && list.subtype !== activeSubtype) return false;
  const q = searchQuery.trim().toLowerCase();
  if (!q) return true;
  if ((list.title || '').toLowerCase().includes(q)) return true;
  if ((list.subtype || '').toLowerCase().includes(q)) return true;
  const t = getType(list.typeId);
  if ((t.name || '').toLowerCase().includes(q)) return true;
  return list.items.some((it) => {
    if ((it.title || '').toLowerCase().includes(q)) return true;
    if ((it.series || '').toLowerCase().includes(q)) return true;
    if ((it.note || '').toLowerCase().includes(q)) return true;
    return (it.links || []).some((l) => (l.url || '').toLowerCase().includes(q) || (l.label || '').toLowerCase().includes(q));
  });
}

function renderListCard(list) {
  const t = getType(list.typeId);
  const count = list.items.length;
  const bought = list.items.filter((i) => i.status === 'bought').length;
  const snippet = list.items.slice(0, 4).map((i, idx) => `${idx + 1}. ${i.title}`).join('  ') || 'Пусто — нажми, чтобы добавить товары';
  const totals = formatTotalsMap(calcListTotals(list, false));
  const photos = firstPhotosFromList(list, 2);

  let thumbHtml = '';
  if (photos.length === 1) {
    thumbHtml = `<div class="list-thumb"><img src="${photos[0]}" alt="" loading="lazy"/></div>`;
  } else if (photos.length >= 2) {
    thumbHtml = `<div class="list-thumb grid-2"><img src="${photos[0]}" alt="" loading="lazy"/><img src="${photos[1]}" alt="" loading="lazy"/></div>`;
  } else {
    thumbHtml = `<div class="list-thumb"><span class="list-thumb-empty" style="color:${esc(t.color)}">▣</span></div>`;
  }

  const tagLabel = list.subtype ? `${t.name} · ${list.subtype}` : t.name;
  return `<article class="list-card" data-list-id="${esc(list.id)}">
    <div class="list-card-body">
      <h3 class="list-card-title">${esc(list.title || 'Без названия')}</h3>
      <p class="list-card-snippet">${esc(snippet)}</p>
      <div class="list-card-meta">
        <span>${formatDateShort(list.updatedAt)} · ${bought}/${count}</span>
        ${totals ? `<span class="price-badge">${esc(totals)}</span>` : ''}
        <span class="folder-tag"><span class="tag-dot" style="background:${esc(t.color)}"></span>${esc(tagLabel)}</span>
      </div>
    </div>
    ${thumbHtml}
  </article>`;
}

function renderHome() {
  renderTypeChips();
  const totalItems = state.lists.reduce((a, l) => a + l.items.length, 0);
  const boughtItems = state.lists.reduce((a, l) => a + l.items.filter((i) => i.status === 'bought').length, 0);
  $('#home-subtitle').textContent = `${state.lists.length} списков · ${totalItems} товаров (${boughtItems} куплено)`;

  const filtered = state.lists.filter(listMatchesFilter).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const pinned = filtered.filter((l) => l.pinned);
  const regular = filtered.filter((l) => !l.pinned);

  const container = $('#lists-container');
  if (!filtered.length) {
    container.innerHTML = `<div class="empty-state">
      <div class="empty-emoji">🗂️</div>
      <h3>Пока пусто</h3>
      <p>Нажми кнопку «+» справа внизу, чтобы создать свой первый список покупок или заметок.</p>
    </div>`;
    return;
  }

  let html = '';
  if (pinned.length) {
    html += `<div class="section-label"><span>Закреплённые</span><span>${pinned.length}</span></div>`;
    html += `<div class="list-group">${pinned.map(renderListCard).join('')}</div>`;
  }
  if (regular.length) {
    if (pinned.length) html += `<div class="section-label"><span>Остальные</span><span>${regular.length}</span></div>`;
    html += `<div class="list-group">${regular.map(renderListCard).join('')}</div>`;
  }
  container.innerHTML = html;

  container.querySelectorAll('.list-card').forEach((card) => {
    card.addEventListener('click', () => openList(card.dataset.listId));
  });
}

function renderPhotoBlock(photos, title) {
  if (!photos || !photos.length) {
    return `<div class="photo-area"><div class="photo-single" data-edit-trigger="1"><img src="${createPlaceholderSvg(title)}" alt="${esc(title)}" /></div></div>`;
  }
  if (photos.length === 1) {
    return `<div class="photo-area"><div class="photo-single" data-zoom-src="${photos[0]}" data-zoom-cap="${esc(title)}"><img src="${photos[0]}" alt="${esc(title)}" loading="lazy"/></div></div>`;
  }
  const show = photos.slice(0, 4);
  const cls = `count-${show.length}`;
  return `<div class="photo-area"><div class="photo-grid ${cls}">
    ${show.map((src, i) => `<div class="photo-cell" data-zoom-src="${src}" data-zoom-cap="${esc(title)} (${i + 1})">
      <img src="${src}" alt="${esc(title)}" loading="lazy"/>
      <span class="photo-idx">${i + 1}</span>
    </div>`).join('')}
  </div></div>`;
}

function renderLinksBlock(links) {
  const valid = (links || []).filter((l) => (l.url || '').trim() || (l.label || '').trim());
  if (!valid.length) return '';
  return `<div class="links-stack">
    ${valid.map((l, idx) => {
      const rawUrl = (l.url || '').trim();
      const href = rawUrl ? normalizeUrl(rawUrl) : '';
      const st = detectStore(href);
      const displayLabel = l.label ? `${idx + 1}. ${l.label}` : (href ? st.label : `${idx + 1}. Без ссылки`);
      return `<div class="link-pill" data-open-url="${esc(href)}">
        <div class="link-pill-info">
          <div class="link-pill-label">
            <span class="store-tag ${st.cls}">${esc(st.label)}</span>
            <span>${esc(displayLabel)}</span>
          </div>
          <div class="link-pill-url">${esc(rawUrl || 'Нажми карандаш у товара, чтобы вставить ссылку')}</div>
        </div>
        ${href ? `<div class="link-pill-actions">
          <button class="link-action-btn copy-btn" data-copy-url="${esc(href)}" title="Скопировать ссылку" aria-label="Скопировать">
            <svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 012-2h9"/></svg>
          </button>
          <a class="link-action-btn" href="${esc(href)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" title="Открыть" aria-label="Открыть">
            <svg viewBox="0 0 24 24"><path d="M10 13a5 5 0 007.07 0l2.83-2.83a5 5 0 00-7.07-7.07L11 4.93"/><path d="M14 11a5 5 0 00-7.07 0L4.1 13.83a5 5 0 007.07 7.07L13 19.07"/></svg>
          </a>
        </div>` : ''}
      </div>`;
    }).join('')}
  </div>`;
}

function renderListDetail() {
  const list = getList(activeListId);
  if (!list) {
    closeList();
    return;
  }
  const t = getType(list.typeId);
  $('#detail-title-input').value = list.title || '';
  $('#btn-detail-pin').classList.toggle('active', !!list.pinned);
  $('#btn-toggle-bought').classList.toggle('active', !!state.settings.hideBoughtInLists);

  const totals = formatTotalsMap(calcListTotals(list, false));
  const boughtCount = list.items.filter((i) => i.status === 'bought').length;
  $('#detail-meta').innerHTML = `
    <span>${formatDateShort(list.updatedAt)}</span>
    <span>·</span>
    <span>${list.items.length} поз. (${boughtCount} ✓)</span>
    ${totals ? `<span>·</span><span class="price-badge">Осталось: ${esc(totals)}</span>` : ''}
    <button id="btn-change-list-type"><span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${esc(t.color)};margin-right:4px"></span>${esc(t.name)}${list.subtype ? ' / ' + esc(list.subtype) : ''}</button>
  `;
  $('#btn-change-list-type')?.addEventListener('click', () => openListSettingsModal(list));

  const items = state.settings.hideBoughtInLists
    ? list.items.filter((i) => i.status !== 'bought')
    : list.items;

  const container = $('#detail-items-container');
  if (!items.length) {
    container.innerHTML = `<div class="empty-state">
      <div class="empty-emoji">📸</div>
      <h3>Список пуст</h3>
      <p>Нажми <b>«Фото»</b> для быстрого добавления скриншота, <b>«Сет»</b> для сочетания нескольких товаров или <b>«+»</b>.</p>
    </div>`;
    return;
  }

  container.innerHTML = items.map((it, idx) => {
    const isBought = it.status === 'bought';
    const priceStr = Number(it.price) > 0 ? formatMoney(it.price, it.currency || '₸') : '';
    const badges = [];
    if (it.series) badges.push(`<span class="series-badge">${esc(it.series)}</span>`);
    if (it.isCombo) badges.push(`<span class="combo-badge">Сет (${(it.photos || []).length} фото)</span>`);
    if (it.status === 'saving') badges.push(`<span class="prio-badge prio-saving">Коплю</span>`);
    if (it.priority === 'high' && !isBought) badges.push(`<span class="prio-badge prio-high">Важно</span>`);

    return `<div class="item-block ${it.isCombo ? 'combo-block' : ''} ${isBought ? 'bought' : ''}" data-item-id="${esc(it.id)}">
      <div class="item-header">
        <button class="check-circle ${isBought ? 'checked' : ''}" data-toggle-id="${esc(it.id)}" aria-label="Отметить купленным">
          ${isBought ? `<svg viewBox="0 0 24 24"><path d="M5 13l4.5 4.5L19 7"/></svg>` : ''}
        </button>
        <div class="item-head-main" data-edit-id="${esc(it.id)}">
          <div class="item-num-row">
            <span class="item-title-text">${idx + 1}. ${esc(it.title || 'Без названия')}</span>
            ${priceStr ? `<span class="item-price-text">${esc(priceStr)}</span>` : ''}
          </div>
          ${badges.length ? `<div class="item-subline">${badges.join('')}</div>` : ''}
          ${it.note ? `<div class="item-note-text">${esc(it.note)}</div>` : ''}
        </div>
        <button class="item-edit-btn" data-edit-id="${esc(it.id)}" aria-label="Редактировать" title="Редактировать">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg>
        </button>
      </div>
      ${renderPhotoBlock(it.photos, it.title)}
      ${renderLinksBlock(it.links)}
    </div>`;
  }).join('');

  // Bind item events
  container.querySelectorAll('[data-toggle-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const it = list.items.find((x) => x.id === btn.dataset.toggleId);
      if (!it) return;
      it.status = it.status === 'bought' ? 'saved' : 'bought';
      list.updatedAt = Date.now();
      await persist();
      renderListDetail();
      renderHome();
    });
  });

  container.querySelectorAll('[data-edit-id]').forEach((el) => {
    el.addEventListener('click', () => {
      const it = list.items.find((x) => x.id === el.dataset.editId);
      if (it) openItemEditor(list, it);
    });
  });

  container.querySelectorAll('[data-edit-trigger]').forEach((el) => {
    el.addEventListener('click', () => {
      const itemBlock = el.closest('.item-block');
      const it = list.items.find((x) => x.id === itemBlock?.dataset.itemId);
      if (it) openItemEditor(list, it);
    });
  });

  container.querySelectorAll('[data-zoom-src]').forEach((el) => {
    el.addEventListener('click', () => {
      $('#lightbox-img').src = el.dataset.zoomSrc;
      $('#lightbox-caption').textContent = el.dataset.zoomCap || '';
      $('#lightbox').classList.remove('hidden');
    });
  });

  container.querySelectorAll('[data-copy-url]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        await navigator.clipboard.writeText(btn.dataset.copyUrl);
        showToast('Ссылка скопирована');
      } catch {
        showToast('Не удалось скопировать');
      }
    });
  });

  container.querySelectorAll('.link-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      const u = pill.dataset.openUrl;
      if (u) window.open(u, '_blank', 'noopener,noreferrer');
    });
  });
}

function renderAllItems() {
  const statusFilter = $('#filter-status').value;
  const storeFilter = $('#filter-store').value;
  const sortMode = $('#filter-sort').value;

  const flat = [];
  for (const list of state.lists) {
    const t = getType(list.typeId);
    for (const it of list.items) {
      if (statusFilter !== 'all' && it.status !== statusFilter) continue;
      if (storeFilter !== 'all') {
        const hasStore = (it.links || []).some((l) => detectStore(l.url).key === storeFilter);
        if (!hasStore) continue;
      }
      flat.push({ list, type: t, item: it });
    }
  }

  const prioRank = { high: 0, medium: 1, low: 2 };
  flat.sort((a, b) => {
    if (sortMode === 'price-asc') return (Number(a.item.price) || 0) - (Number(b.item.price) || 0);
    if (sortMode === 'price-desc') return (Number(b.item.price) || 0) - (Number(a.item.price) || 0);
    if (sortMode === 'priority') return (prioRank[a.item.priority] ?? 1) - (prioRank[b.item.priority] ?? 1);
    return (b.item.createdAt || 0) - (a.item.createdAt || 0);
  });

  $('#items-subtitle').textContent = `Найдено: ${flat.length}`;
  const container = $('#all-items-container');
  if (!flat.length) {
    container.innerHTML = `<div class="empty-state">
      <div class="empty-emoji">🔍</div>
      <h3>Нет подходящих товаров</h3>
      <p>Попробуй сбросить фильтры сверху.</p>
    </div>`;
    return;
  }

  container.innerHTML = flat.map(({ list, type, item }) => {
    const thumb = (item.photos || [])[0];
    const price = Number(item.price) > 0 ? formatMoney(item.price, item.currency || '₸') : '';
    const firstLink = (item.links || []).find((l) => (l.url || '').trim());
    const st = firstLink ? detectStore(firstLink.url) : null;
    const statusLabel = item.status === 'bought' ? 'Куплено ✓' : item.status === 'saving' ? 'Коплю' : 'Отложено';
    return `<div class="flat-item-card" data-jump-list="${esc(list.id)}">
      <div class="flat-thumb">${thumb ? `<img src="${thumb}" alt="" loading="lazy"/>` : `<span style="color:${esc(type.color)}">▣</span>`}</div>
      <div class="flat-info">
        <div class="flat-title">${esc(item.title)}</div>
        <div class="flat-meta">${esc(list.title)} · ${statusLabel}</div>
        <div class="flat-bottom">
          <div style="display:flex;gap:5px;align-items:center">
            <span class="folder-tag"><span class="tag-dot" style="background:${esc(type.color)}"></span>${esc(type.name)}</span>
            ${st ? `<span class="store-tag ${st.cls}">${esc(st.label)}</span>` : ''}
          </div>
          ${price ? `<span class="price-badge" style="font-size:13px">${esc(price)}</span>` : ''}
        </div>
      </div>
    </div>`;
  }).join('');

  container.querySelectorAll('.flat-item-card').forEach((card) => {
    card.addEventListener('click', () => openList(card.dataset.jumpList));
  });
}

function renderBudget() {
  const remainByCur = {};
  const boughtByCur = {};
  const byType = {};

  for (const list of state.lists) {
    const t = getType(list.typeId);
    for (const it of list.items) {
      const p = Number(it.price) || 0;
      if (p <= 0) continue;
      const c = it.currency || '₸';
      if (it.status === 'bought') {
        boughtByCur[c] = (boughtByCur[c] || 0) + p;
      } else {
        remainByCur[c] = (remainByCur[c] || 0) + p;
        if (!byType[t.id]) byType[t.id] = { type: t, sums: {} };
        byType[t.id].sums[c] = (byType[t.id].sums[c] || 0) + p;
      }
    }
  }

  const savedMap = state.settings.savedMoney || {};
  const curs = Object.keys(CURRENCIES).filter((c) => (remainByCur[c] || 0) > 0 || (boughtByCur[c] || 0) > 0 || (savedMap[c] || 0) > 0);
  const container = $('#budget-container');

  if (!curs.length) {
    container.innerHTML = `<div class="empty-state">
      <div class="empty-emoji">💰</div>
      <h3>Цены пока не указаны</h3>
      <p>Укажи цену у товаров (в ₸, ¥, $ или ₽), и здесь автоматически посчитается сумма, которую нужно отложить.</p>
    </div>`;
    return;
  }

  let html = '';
  for (const c of curs) {
    const rem = remainByCur[c] || 0;
    const saved = Number(savedMap[c]) || 0;
    const bought = boughtByCur[c] || 0;
    const pct = rem > 0 ? Math.min(100, Math.round((saved / rem) * 100)) : 100;
    html += `<div class="budget-hero">
      <div class="budget-hero-title">Осталось накопить (${esc(CURRENCIES[c].name)})</div>
      <div class="budget-sum-row">
        <span class="budget-big">${esc(formatMoney(rem, c))}</span>
        <span class="budget-sub">Куплено: ${esc(formatMoney(bought, c))}</span>
      </div>
      ${saved > 0 || rem > 0 ? `<div class="budget-sub" style="margin-top:6px">Отложено: <b>${esc(formatMoney(saved, c))}</b> (${pct}%)</div>
      <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>` : ''}
    </div>`;
  }

  const typeRows = Object.values(byType);
  if (typeRows.length) {
    html += `<div class="section-label"><span>По типам (ещё не куплено)</span></div>`;
    for (const row of typeRows) {
      html += `<div class="budget-cat-card">
        <div class="budget-cat-top">
          <span class="budget-cat-name"><span class="type-color-dot" style="background:${esc(row.type.color)}"></span>${esc(row.type.name)}</span>
          <span class="budget-cat-val">${esc(formatTotalsMap(row.sums))}</span>
        </div>
      </div>`;
    }
  }
  container.innerHTML = html;
}

/* ==================== NAVIGATION ==================== */

function switchTab(tab) {
  currentTab = tab;
  $$('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $('#view-home').classList.toggle('active', tab === 'home');
  $('#view-items').classList.toggle('active', tab === 'items');
  $('#view-budget').classList.toggle('active', tab === 'budget');
  if (tab === 'home') renderHome();
  if (tab === 'items') renderAllItems();
  if (tab === 'budget') renderBudget();
}

function openList(listId) {
  activeListId = listId;
  $('#bottom-chrome').classList.add('hidden');
  $('#view-list-detail').classList.add('active');
  renderListDetail();
}

function closeList() {
  activeListId = null;
  $('#view-list-detail').classList.remove('active');
  $('#bottom-chrome').classList.remove('hidden');
  renderHome();
}

/* ==================== MODALS ==================== */

function openModal(html) {
  $('#modal-content').innerHTML = html;
  $('#modal-backdrop').classList.remove('hidden');
}

function closeModal() {
  $('#modal-backdrop').classList.add('hidden');
  $('#modal-content').innerHTML = '';
  editorCtx = null;
}

function openCreateListModal() {
  const defaultType = activeTypeId !== 'all' ? activeTypeId : (state.types[0]?.id || '');
  const typeOpts = state.types.map((t) => `<option value="${esc(t.id)}" ${t.id === defaultType ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
  openModal(`
    <h2 class="sheet-title">Новая подборка товаров</h2>
    <div class="field">
      <label>Название</label>
      <input id="m-list-title" type="text" placeholder="Например: Одежда, Фигурки, Для ПК…" autofocus />
    </div>
    <div class="field-row">
      <div class="field">
        <label>Тип</label>
        <select id="m-list-type">${typeOpts}</select>
      </div>
      <div class="field">
        <label>Подтип</label>
        <select id="m-list-sub"></select>
      </div>
    </div>
    <div class="btn-row">
      <button class="btn btn-secondary" id="m-cancel">Отмена</button>
      <button class="btn btn-primary" id="m-create">Создать</button>
    </div>
  `);

  const fillSubs = () => {
    const t = getType($('#m-list-type').value);
    const opts = [`<option value="">Без подтипа</option>`]
      .concat((t.subtypes || []).map((s) => `<option value="${esc(s)}">${esc(s)}</option>`));
    $('#m-list-sub').innerHTML = opts.join('');
  };
  fillSubs();
  $('#m-list-type').addEventListener('change', fillSubs);
  $('#m-cancel').addEventListener('click', closeModal);
  $('#m-create').addEventListener('click', async () => {
    const title = $('#m-list-title').value.trim() || 'Новый список';
    const newList = {
      id: uid('list'),
      title,
      typeId: $('#m-list-type').value,
      subtype: $('#m-list-sub').value,
      pinned: false,
      updatedAt: Date.now(),
      items: []
    };
    state.lists.unshift(newList);
    await persist();
    closeModal();
    openList(newList.id);
  });
}

function openListSettingsModal(list) {
  const typeOpts = state.types.map((t) => `<option value="${esc(t.id)}" ${t.id === list.typeId ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
  openModal(`
    <h2 class="sheet-title">Настройки списка</h2>
    <div class="field">
      <label>Название списка</label>
      <input id="ls-title" type="text" value="${esc(list.title || '')}" placeholder="Название…" />
    </div>
    <div class="field-row">
      <div class="field">
        <label>Категория</label>
        <select id="ls-type">${typeOpts}</select>
      </div>
      <div class="field">
        <label>Подтип</label>
        <select id="ls-sub"></select>
      </div>
    </div>
    <div class="btn-row">
      <button class="btn btn-primary" id="ls-save">Сохранить</button>
    </div>
    <div class="menu-list" style="margin-top:12px">
      <button class="menu-item" id="ls-sort-price">Сортировать товары по цене ↓</button>
      <button class="menu-item danger" id="ls-delete">Удалить список</button>
    </div>
  `);

  const fillSubs = (sel) => {
    const t = getType($('#ls-type').value);
    const opts = [`<option value="">Без подтипа</option>`]
      .concat((t.subtypes || []).map((s) => `<option value="${esc(s)}" ${s === sel ? 'selected' : ''}>${esc(s)}</option>`));
    $('#ls-sub').innerHTML = opts.join('');
  };
  fillSubs(list.subtype);
  $('#ls-type').addEventListener('change', () => fillSubs(''));
  $('#ls-save').addEventListener('click', async () => {
    const newTitle = $('#ls-title').value.trim();
    if (newTitle) list.title = newTitle;
    list.typeId = $('#ls-type').value;
    list.subtype = $('#ls-sub').value;
    list.updatedAt = Date.now();
    await persist();
    closeModal();
    renderListDetail();
    renderHome();
    showToast('Список обновлён');
  });
  $('#ls-sort-price').addEventListener('click', async () => {
    list.items.sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0));
    await persist();
    closeModal();
    renderListDetail();
    showToast('Отсортировано по цене');
  });
  $('#ls-delete').addEventListener('click', async () => {
    if (!confirm(`Удалить список «${list.title}» и все его товары?`)) return;
    state.lists = state.lists.filter((l) => l.id !== list.id);
    await persist();
    closeModal();
    closeList();
    showToast('Список удалён');
  });
}

function openItemEditor(list, existing = null, preset = {}) {
  const isNew = !existing;
  const photos = existing ? [...(existing.photos || [])] : [...(preset.photos || [])];
  const links = existing
    ? (existing.links || []).map((l) => ({ ...l }))
    : (preset.links ? preset.links.map((l) => ({ ...l })) : [{ id: uid('lnk'), label: '', url: '' }]);

  editorCtx = {
    list,
    existing,
    isCombo: existing ? !!existing.isCombo : !!preset.isCombo,
    status: existing ? existing.status : (preset.status || 'saved'),
    priority: existing ? existing.priority : (preset.priority || 'medium'),
    photos,
    links
  };

  const renderPhotosRow = () => {
    const el = $('#ed-photos');
    if (!el) return;
    el.innerHTML = editorCtx.photos.map((src, i) => `
      <div class="editor-photo-item">
        <img src="${src}" alt=""/>
        <button type="button" data-del-photo="${i}">×</button>
      </div>
    `).join('') + (editorCtx.photos.length < 4 ? `<button type="button" class="editor-photo-add" id="ed-add-photo">
      <span style="font-size:20px;line-height:1">+</span><span>Скрин</span>
    </button>` : '');

    el.querySelectorAll('[data-del-photo]').forEach((b) => {
      b.addEventListener('click', () => {
        editorCtx.photos.splice(Number(b.dataset.delPhoto), 1);
        renderPhotosRow();
      });
    });
    $('#ed-add-photo')?.addEventListener('click', () => $('#ed-file-input').click());
  };

  const renderLinksRows = () => {
    const el = $('#ed-links');
    if (!el) return;
    el.innerHTML = editorCtx.links.map((lnk, i) => `
      <div class="editor-link-row" data-li="${i}">
        <div class="editor-link-top">
          <input type="text" class="lnk-label" value="${esc(lnk.label)}" placeholder="Подпись (напр. Бокс / Фигурка)" />
          <button type="button" class="editor-link-del" data-del-lnk="${i}">×</button>
        </div>
        <input type="text" class="lnk-url" value="${esc(lnk.url)}" placeholder="Вставь ссылку Pinduoduo или текст целиком…" />
      </div>
    `).join('');

    el.querySelectorAll('.editor-link-row').forEach((row) => {
      const idx = Number(row.dataset.li);
      row.querySelector('.lnk-label').addEventListener('input', (e) => { editorCtx.links[idx].label = e.target.value; });
      row.querySelector('.lnk-url').addEventListener('input', (e) => {
        // Automatically pull the clean URL from Pinduoduo share text!
        const raw = e.target.value;
        const found = extractFirstUrl(raw);
        if (found && found !== raw && raw.length > found.length + 3) {
          e.target.value = found;
          editorCtx.links[idx].url = found;
          showToast('Выделил ссылку автоматически');
        } else {
          editorCtx.links[idx].url = raw;
        }
      });
    });
    el.querySelectorAll('[data-del-lnk]').forEach((b) => {
      b.addEventListener('click', () => {
        editorCtx.links.splice(Number(b.dataset.delLnk), 1);
        renderLinksRows();
      });
    });
  };

  const curOpts = Object.entries(CURRENCIES)
    .map(([k, v]) => `<option value="${esc(k)}" ${(existing?.currency || '₸') === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('');

  openModal(`
    <h2 class="sheet-title">${isNew ? (editorCtx.isCombo ? 'Новое сочетание (сет)' : 'Новый товар') : 'Редактировать'}</h2>

    <div class="field">
      <div class="seg-row" id="ed-mode-seg">
        <button type="button" class="seg-btn ${!editorCtx.isCombo ? 'active' : ''}" data-mode="single">Один товар</button>
        <button type="button" class="seg-btn ${editorCtx.isCombo ? 'active' : ''}" data-mode="combo">Сет / сочетание</button>
      </div>
    </div>

    <div class="field">
      <label>Название</label>
      <input id="ed-title" type="text" value="${esc(existing?.title || preset.title || '')}" placeholder="Например: Barbatos + враг / Сет с боксом" />
    </div>

    <div class="field">
      <label>Аниме / серия (необязательно — для связок из одной вселенной)</label>
      <input id="ed-series" type="text" value="${esc(existing?.series || preset.series || '')}" placeholder="Например: Gundam: IBO, Overlord…" />
    </div>

    <div class="field-row">
      <div class="field">
        <label>Цена (ориентир)</label>
        <input id="ed-price" type="number" inputmode="decimal" value="${existing?.price || ''}" placeholder="0" />
      </div>
      <div class="field narrow">
        <label>Валюта</label>
        <select id="ed-currency">${curOpts}</select>
      </div>
    </div>

    <div class="field">
      <label>Статус</label>
      <div class="seg-row" id="ed-status-seg">
        <button type="button" class="seg-btn ${editorCtx.status === 'saved' ? 'active' : ''}" data-st="saved">Отложено</button>
        <button type="button" class="seg-btn ${editorCtx.status === 'saving' ? 'active' : ''}" data-st="saving">Коплю</button>
        <button type="button" class="seg-btn ${editorCtx.status === 'bought' ? 'active' : ''}" data-st="bought">Куплено ✓</button>
      </div>
    </div>

    <div class="field">
      <label>Приоритет</label>
      <div class="seg-row" id="ed-prio-seg">
        <button type="button" class="seg-btn ${editorCtx.priority === 'high' ? 'active' : ''}" data-pr="high">Важно</button>
        <button type="button" class="seg-btn ${editorCtx.priority === 'medium' ? 'active' : ''}" data-pr="medium">Обычно</button>
        <button type="button" class="seg-btn ${editorCtx.priority === 'low' ? 'active' : ''}" data-pr="low">Потом</button>
      </div>
    </div>

    <div class="field">
      <label>Скриншоты (до 4 шт. · можно Ctrl+V на ПК)</label>
      <div class="editor-photos" id="ed-photos"></div>
      <input id="ed-file-input" type="file" accept="image/*" multiple class="hidden" />
    </div>

    <div class="field">
      <label>Ссылки (Pinduoduo, Kaspi, WB, Ozon…)</label>
      <div id="ed-links"></div>
      <button type="button" class="btn btn-secondary" id="ed-add-link" style="height:38px;width:100%;font-size:13.5px">+ Добавить ссылку</button>
    </div>

    <div class="field">
      <label>Заметка (размер, цвет, продавец)</label>
      <textarea id="ed-note" placeholder="Любой комментарий…">${esc(existing?.note || preset.note || '')}</textarea>
    </div>

    <div class="btn-row">
      ${!isNew ? `<button type="button" class="btn btn-danger" id="ed-delete" style="flex:0 0 92px">Удалить</button>` : ''}
      <button type="button" class="btn btn-primary" id="ed-save">Сохранить</button>
    </div>
  `);

  renderPhotosRow();
  renderLinksRows();
  editorCtx.refreshPhotos = renderPhotosRow;

  $('#ed-mode-seg').querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => {
      editorCtx.isCombo = b.dataset.mode === 'combo';
      $('#ed-mode-seg').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    });
  });
  $('#ed-status-seg').querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => {
      editorCtx.status = b.dataset.st;
      $('#ed-status-seg').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    });
  });
  $('#ed-prio-seg').querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => {
      editorCtx.priority = b.dataset.pr;
      $('#ed-prio-seg').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    });
  });

  $('#ed-file-input').addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []).slice(0, 4 - editorCtx.photos.length);
    for (const file of files) {
      try {
        const dataUrl = await compressImageFile(file);
        editorCtx.photos.push(dataUrl);
      } catch (err) {
        showToast(err.message);
      }
    }
    e.target.value = '';
    renderPhotosRow();
  });

  $('#ed-add-link').addEventListener('click', () => {
    editorCtx.links.push({ id: uid('lnk'), label: '', url: '' });
    renderLinksRows();
  });

  $('#ed-delete')?.addEventListener('click', async () => {
    if (!confirm('Удалить этот товар?')) return;
    list.items = list.items.filter((x) => x.id !== existing.id);
    list.updatedAt = Date.now();
    await persist();
    closeModal();
    renderListDetail();
    renderHome();
    showToast('Товар удалён');
  });

  $('#ed-save').addEventListener('click', async () => {
    const cleanLinks = editorCtx.links
      .map((l) => ({ id: l.id || uid('lnk'), label: (l.label || '').trim(), url: (l.url || '').trim() }))
      .filter((l) => l.url || l.label);

    const payload = {
      id: existing ? existing.id : uid('item'),
      title: $('#ed-title').value.trim() || (editorCtx.isCombo ? 'Сочетание товаров' : 'Товар'),
      series: $('#ed-series').value.trim(),
      isCombo: editorCtx.isCombo || editorCtx.photos.length > 1,
      price: Number($('#ed-price').value) || 0,
      currency: $('#ed-currency').value,
      status: editorCtx.status,
      priority: editorCtx.priority,
      note: $('#ed-note').value.trim(),
      photos: editorCtx.photos,
      links: cleanLinks,
      createdAt: existing ? existing.createdAt : Date.now()
    };

    if (existing) {
      const idx = list.items.findIndex((x) => x.id === existing.id);
      if (idx >= 0) list.items[idx] = payload;
    } else {
      list.items.push(payload);
    }
    list.updatedAt = Date.now();
    await persist();
    closeModal();
    renderListDetail();
    renderHome();
    showToast(existing ? 'Сохранено' : 'Товар добавлен');
  });
}

function openTypesManager() {
  const render = () => {
    openModal(`
      <h2 class="sheet-title">Категории и подтипы</h2>
      <p style="font-size:12.5px;color:var(--text-2);margin:-8px 0 12px">Меняй названия категорий и подтипов прямо в строках — сохраняется автоматически. Нажми на цветную точку, чтобы сменить цвет.</p>
      <div id="tm-list">
        ${state.types.map((t, idx) => `
          <div class="type-row" data-tm-card="${esc(t.id)}">
            <div class="type-row-head">
              <div class="type-name-wrap" style="flex:1;min-width:0">
                <button type="button" class="type-color-btn" data-color-type="${esc(t.id)}" title="Сменить цвет" style="background:${esc(t.color)}"></button>
                <input type="text" class="tm-name-inp" data-tid="${esc(t.id)}" value="${esc(t.name)}" aria-label="Название категории" />
              </div>
              <div class="tm-ctrl-btns">
                <button type="button" class="tm-mini-btn" data-move-type="${idx}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} title="Выше">↑</button>
                <button type="button" class="tm-mini-btn" data-move-type="${idx}" data-dir="1" ${idx === state.types.length - 1 ? 'disabled' : ''} title="Ниже">↓</button>
                <button type="button" class="search-clear" data-del-type="${esc(t.id)}" title="Удалить категорию">×</button>
              </div>
            </div>
            <div class="sub-tags">
              ${(t.subtypes || []).map((s, si) => `<span class="sub-tag-pill"><input type="text" class="tm-sub-edit" data-sub-tid="${esc(t.id)}" data-sub-idx="${si}" value="${esc(s)}" aria-label="Название подтипа" /><button type="button" data-del-sub="${esc(t.id)}|||${esc(s)}">×</button></span>`).join('')}
            </div>
            <div class="tm-add-sub-row">
              <input type="text" class="tm-sub-inp" data-sub-inp="${esc(t.id)}" placeholder="Новый подтип…" />
              <button type="button" class="tm-mini-btn tm-sub-btn" data-add-sub="${esc(t.id)}">+ Подтип</button>
            </div>
          </div>
        `).join('')}
      </div>
      <div class="field" style="margin-top:12px">
        <label>Добавить новую категорию</label>
        <div class="field-row">
          <input id="tm-new-name" type="text" placeholder="Например: Одежда, Игры, Дом…" />
          <button class="btn btn-primary" id="tm-add-type" style="flex:0 0 110px;height:44px">Добавить</button>
        </div>
      </div>
    `);

    $('#modal-content').querySelectorAll('.tm-name-inp').forEach((inp) => inp.addEventListener('change', async () => {
      const val = inp.value.trim();
      if (!val) { inp.value = getType(inp.dataset.tid).name; return; }
      getType(inp.dataset.tid).name = val;
      await persist(); renderHome(); showToast('Категория переименована');
    }));

    $('#modal-content').querySelectorAll('[data-color-type]').forEach((btn) => btn.addEventListener('click', async () => {
      const t = getType(btn.dataset.colorType);
      const curIdx = TYPE_COLORS.indexOf(t.color);
      t.color = TYPE_COLORS[(curIdx + 1) % TYPE_COLORS.length];
      btn.style.background = t.color;
      await persist(); renderHome();
    }));

    $('#modal-content').querySelectorAll('[data-move-type]').forEach((btn) => btn.addEventListener('click', async () => {
      const i = Number(btn.dataset.moveType);
      const j = i + Number(btn.dataset.dir);
      if (j < 0 || j >= state.types.length) return;
      [state.types[i], state.types[j]] = [state.types[j], state.types[i]];
      await persist(); renderHome(); render();
    }));

    $('#modal-content').querySelectorAll('.tm-sub-edit').forEach((inp) => inp.addEventListener('change', async () => {
      const t = getType(inp.dataset.subTid);
      const si = Number(inp.dataset.subIdx);
      const oldSub = t.subtypes[si];
      const newSub = inp.value.trim();
      if (!newSub) { inp.value = oldSub; return; }
      t.subtypes[si] = newSub;
      for (const l of state.lists) if (l.typeId === t.id && l.subtype === oldSub) l.subtype = newSub;
      if (activeTypeId === t.id && activeSubtype === oldSub) activeSubtype = newSub;
      await persist(); renderHome(); showToast('Подтип переименован');
    }));

    if (activeTypeId !== 'all') {
      const activeCard = $('#modal-content').querySelector(`[data-tm-card="${activeTypeId}"]`);
      if (activeCard) setTimeout(() => activeCard.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
    }

    $('#tm-add-type').addEventListener('click', async () => {
      const name = $('#tm-new-name').value.trim();
      if (!name) return;
      const color = TYPE_COLORS[state.types.length % TYPE_COLORS.length];
      state.types.push({ id: uid('t'), name, color, subtypes: [] });
      await persist();
      renderHome();
      render();
      showToast('Категория добавлена');
    });

    $('#modal-content').querySelectorAll('[data-add-sub]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const tid = btn.dataset.addSub;
        const inp = $('#modal-content').querySelector(`[data-sub-inp="${tid}"]`);
        const sub = (inp?.value || '').trim();
        if (!sub) return;
        const t = getType(tid);
        if (!t.subtypes.includes(sub)) t.subtypes.push(sub);
        await persist();
        renderHome();
        render();
        showToast('Подтип добавлен');
      });
    });

    $('#modal-content').querySelectorAll('[data-del-sub]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const [tid, sub] = btn.dataset.delSub.split('|||');
        const t = getType(tid);
        t.subtypes = t.subtypes.filter((x) => x !== sub);
        await persist();
        renderHome();
        render();
      });
    });

    $('#modal-content').querySelectorAll('[data-del-type]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (state.types.length <= 1) {
          showToast('Нужна хотя бы одна категория');
          return;
        }
        const tid = btn.dataset.delType;
        if (!confirm('Удалить эту категорию? Списки перейдут в первую оставшуюся.')) return;
        state.types = state.types.filter((x) => x.id !== tid);
        for (const l of state.lists) {
          if (l.typeId === tid) { l.typeId = state.types[0].id; l.subtype = ''; }
        }
        if (activeTypeId === tid) { activeTypeId = 'all'; activeSubtype = 'all'; }
        await persist();
        renderHome();
        render();
      });
    });
  };
  render();
}

function openHomeMenu() {
  openModal(`
    <h2 class="sheet-title">Меню и бэкап</h2>
    <div class="menu-list">
      <button class="menu-item" id="hm-types"><span>Типы и подтипы</span><span>›</span></button>
      <button class="menu-item" id="hm-export"><span>Экспорт базы (JSON + скрины)</span><span>↓</span></button>
      <button class="menu-item" id="hm-import"><span>Импорт из бэкапа</span><span>↑</span></button>
      <button class="menu-item danger" id="hm-reset"><span>Очистить всё и начать с нуля</span><span>!</span></button>
    </div>
  `);
  $('#hm-types').addEventListener('click', openTypesManager);
  $('#hm-export').addEventListener('click', () => {
    downloadJsonBackup(state);
    closeModal();
    showToast('Бэкап скачан');
  });
  $('#hm-import').addEventListener('click', () => {
    closeModal();
    $('#input-import-json').click();
  });
  $('#hm-reset').addEventListener('click', async () => {
    if (!confirm('Удалить ВСЕ списки и товары? Сначала лучше сделать экспорт.')) return;
    state = {
      version: 1,
      settings: { savedMoney: { '₸': 0, '¥': 0, '$': 0, '₽': 0 }, hideBoughtInLists: false },
      types: state.types,
      lists: []
    };
    await persist();
    closeModal();
    renderAll();
    showToast('База очищена');
  });
}

function openSavedMoneyModal() {
  const sm = state.settings.savedMoney || {};
  openModal(`
    <h2 class="sheet-title">Сколько уже отложено</h2>
    ${Object.entries(CURRENCIES).map(([c, info]) => `
      <div class="field">
        <label>${esc(info.name)} (${esc(c)})</label>
        <input type="number" class="sm-inp" data-cur="${esc(c)}" value="${Number(sm[c]) || 0}" inputmode="decimal" />
      </div>
    `).join('')}
    <div class="btn-row">
      <button class="btn btn-primary" id="sm-save">Сохранить</button>
    </div>
  `);
  $('#sm-save').addEventListener('click', async () => {
    state.settings.savedMoney = state.settings.savedMoney || {};
    $$('.sm-inp').forEach((inp) => {
      state.settings.savedMoney[inp.dataset.cur] = Number(inp.value) || 0;
    });
    await persist();
    closeModal();
    renderBudget();
    showToast('Накопления обновлены');
  });
}

function handleIncomingShare() {
  const params = new URLSearchParams(location.search);
  const rawTitle = params.get('title') || '';
  const rawText = params.get('text') || '';
  const rawUrl = params.get('url') || extractFirstUrl(rawText) || '';
  if (!rawTitle && !rawText && !rawUrl) return;

  // Clear query params so refresh won't re-open modal
  history.replaceState({}, '', location.pathname);

  if (!state.lists.length) {
    state.lists.push({
      id: uid('list'),
      title: 'Входящие ссылки',
      typeId: state.types[0]?.id || '',
      subtype: '',
      pinned: true,
      updatedAt: Date.now(),
      items: []
    });
  }
  const targetList = state.lists[0];
  openList(targetList.id);
  openItemEditor(targetList, null, {
    title: rawTitle || '',
    note: rawText && rawText !== rawUrl ? rawText : '',
    links: rawUrl ? [{ id: uid('lnk'), label: '', url: rawUrl }] : [{ id: uid('lnk'), label: '', url: '' }]
  });
  showToast('Ссылка получена из «Поделиться»');
}

/* ==================== BOOT ==================== */

async function init() {
  state = await loadState();
  // Ensure starter save on first launch
  await persist();

  // Bottom nav
  $$('.nav-btn').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
  $('#btn-fab').addEventListener('click', openCreateListModal);

  // Search
  $('#btn-open-search').addEventListener('click', () => {
    $('#search-bar-wrap').classList.remove('hidden');
    $('#global-search-input').focus();
  });
  $('#btn-close-search').addEventListener('click', () => {
    searchQuery = '';
    $('#global-search-input').value = '';
    $('#search-bar-wrap').classList.add('hidden');
    renderHome();
  });
  $('#global-search-input').addEventListener('input', (e) => {
    searchQuery = e.target.value;
    renderHome();
  });

  // Home buttons
  $('#btn-manage-types').addEventListener('click', openTypesManager);
  $('#btn-home-menu').addEventListener('click', openHomeMenu);

  // Filters
  ['#filter-status', '#filter-store', '#filter-sort'].forEach((s) => $(s).addEventListener('change', renderAllItems));
  $('#btn-items-filter').addEventListener('click', () => {
    $('#filter-status').value = 'all';
    $('#filter-store').value = 'all';
    $('#filter-sort').value = 'newest';
    renderAllItems();
    showToast('Фильтры сброшены');
  });

  // Budget
  $('#btn-budget-goal').addEventListener('click', openSavedMoneyModal);

  // Detail controls
  $('#btn-detail-back').addEventListener('click', closeList);
  $('#btn-detail-pin').addEventListener('click', async () => {
    const list = getList(activeListId);
    if (!list) return;
    list.pinned = !list.pinned;
    await persist();
    renderListDetail();
    renderHome();
    showToast(list.pinned ? 'Закреплено' : 'Откреплено');
  });
  $('#btn-detail-menu').addEventListener('click', () => {
    const list = getList(activeListId);
    if (list) openListSettingsModal(list);
  });
  $('#detail-title-input').addEventListener('input', async (e) => {
    const list = getList(activeListId);
    if (!list) return;
    list.title = e.target.value;
    list.updatedAt = Date.now();
    await persist();
  });
  $('#btn-add-item').addEventListener('click', () => {
    const list = getList(activeListId);
    if (list) openItemEditor(list, null, { isCombo: false });
  });
  $('#btn-add-combo').addEventListener('click', () => {
    const list = getList(activeListId);
    if (list) openItemEditor(list, null, { isCombo: true, links: [{ id: uid('lnk'), label: 'Товар 1', url: '' }, { id: uid('lnk'), label: 'Товар 2', url: '' }] });
  });
  $('#btn-quick-photo').addEventListener('click', () => $('#input-quick-photo').click());
  $('#input-quick-photo').addEventListener('change', async (e) => {
    const list = getList(activeListId);
    if (!list) return;
    const files = Array.from(e.target.files || []).slice(0, 4);
    if (!files.length) return;
    const compressed = [];
    for (const f of files) {
      try { compressed.push(await compressImageFile(f)); } catch (err) { showToast(err.message); }
    }
    e.target.value = '';
    if (compressed.length) {
      openItemEditor(list, null, { isCombo: compressed.length > 1, photos: compressed });
    }
  });
  $('#btn-toggle-bought').addEventListener('click', async () => {
    state.settings.hideBoughtInLists = !state.settings.hideBoughtInLists;
    await persist();
    renderListDetail();
  });

  // Import JSON backup
  $('#input-import-json').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || !Array.isArray(parsed.lists) || !Array.isArray(parsed.types)) {
        throw new Error('Неверный формат файла');
      }
      state = parsed;
      await persist();
      activeTypeId = 'all';
      activeSubtype = 'all';
      renderAll();
      showToast('Бэкап восстановлен');
    } catch (err) {
      showToast('Ошибка импорта: ' + err.message);
    }
  });

  // Ctrl+V paste screenshot directly when item editor is open!
  window.addEventListener('paste', async (e) => {
    if (!editorCtx || !editorCtx.refreshPhotos) return;
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((x) => x.type.startsWith('image/'));
    if (!imgItem) return;
    if (editorCtx.photos.length >= 4) {
      showToast('Максимум 4 скриншота на карточку');
      return;
    }
    const file = imgItem.getAsFile();
    if (!file) return;
    try {
      editorCtx.photos.push(await compressImageFile(file));
      editorCtx.refreshPhotos();
      showToast('Скриншот вставлен');
    } catch (err) {
      showToast(err.message);
    }
  });

  // Modal & lightbox close
  $('#modal-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  $('#lightbox-close').addEventListener('click', () => $('#lightbox').classList.add('hidden'));
  $('#lightbox').addEventListener('click', (e) => {
    if (e.target.id === 'lightbox') $('#lightbox').classList.add('hidden');
  });

  renderAll();
  handleIncomingShare();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').then((reg) => { reg.update().catch(() => {}); }).catch(() => {});
  }
}

init();
