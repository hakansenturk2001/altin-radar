let data = { offers: [], sources: [], tracked: [] };
const $ = selector => document.querySelector(selector);
const snapshotMode = document.documentElement.dataset.mode === 'snapshot';
const stores = [
  { id: 'harem', name: 'Harem Altın' },
  { id: 'eharem', name: 'e-Harem Altın' },
  { id: 'aga', name: 'AgaKulche' },
  { id: 'rima', name: 'RimaGold' },
  { id: 'ahlatci', name: 'Ahlatcı Store' },
  { id: 'asme', name: 'ASME Gold' }
];
for (const store of stores) $('#seller').add(new Option(store.name, store.id));
let preferences = {};
try { preferences = JSON.parse(localStorage.getItem('offer-sites') || '{}') || {}; } catch {}
const enabled = product => preferences[product] || stores.map(store => store.id);
let requestNumber = 0;
let sortKey = '';
let sortDirection = 1;
const sortButtons = document.querySelectorAll('[data-sort]');
const sortValue = offer => {
  if (sortKey !== 'installments') return offer[sortKey];
  return Math.min(...(offer.installments || []).filter(value => Number.isFinite(value) && value > 0));
};
for (const button of sortButtons) {
  button.onclick = () => {
    sortDirection = sortKey === button.dataset.sort ? -sortDirection : 1;
    sortKey = button.dataset.sort;
    for (const control of sortButtons) {
      const header = control.closest('th');
      if (control === button) header.setAttribute('aria-sort', sortDirection === 1 ? 'ascending' : 'descending');
      else header.removeAttribute('aria-sort');
    }
    if (data.updatedAt) render();
  };
}
const money = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });
const price = value => value ? money.format(value) : '<span class="muted" aria-label="Fiyat bulunamadı">—</span>';
const escapeHtml = value => String(value).replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

function render() {
  const products = [...new Set([...(data.tracked || []), ...data.offers.map(offer => offer.product)])];
  const select = $('#product');
  const selected = select.value;
  select.innerHTML = '<option value="">Tüm ürünler</option>' + products.map(product =>
    '<option>' + escapeHtml(product) + '</option>').join('');
  select.value = products.includes(selected) ? selected : '';
  const groups = select.value ? [select.value] : products;
  const seller = $('#seller').value;
  const rows = groups.flatMap(product => {
    const active = enabled(product);
    const offers = data.offers.filter(offer => offer.product === product &&
      stores.some(store => store.name === offer.source && active.includes(store.id) &&
        (!seller || store.id === seller)));
    const label = '<span class="product ' + (product.includes('Ajda') ? 'weight' : '') + '">' +
      escapeHtml(product.replace('Ajda Bilezik', '22 Ayar Ajda Bilezik')) + '</span>';
    if (!offers.length && seller) return [];
    if (!offers.length) return { html: '<tr><td>' + label + '</td><td colspan="6" class="muted">' +
      (active.length ? 'Seçili mağazalarda teklif bulunamadı' : 'Mağaza seçilmedi') + '</td></tr>' };
    return offers.map(offer => {
      const installments = (offer.installments || []).map((total, i) =>
        price(total) + '<small>' + ((offer.installmentCount || 2) + i) + ' taksit</small>').join('<br>');
      const thumbnail = offer.image
        ? '<img class="product-thumb" src="' + escapeHtml(offer.image) + '" alt="" width="56" height="56" referrerpolicy="no-referrer">'
        : '';
      const html = '<tr><td><a class="product-link" href="' + escapeHtml(offer.url) + '" title="' + escapeHtml(offer.name) +
        '" target="_blank" rel="noopener">' + thumbnail + label + '</a></td><td>' + escapeHtml(offer.source) +
        '</td><td>' + price(offer.transfer) + '</td><td>' + price(offer.card) +
        '</td><td>' + (installments || price(null)) + '</td><td>' + price(offer.buy) +
        '</td><td>' + price(offer.sell) + '</td></tr>';
      return { html, value: sortKey ? sortValue(offer) : null };
    });
  });
  if (sortKey) rows.sort((a, b) => {
    const aHasPrice = Number.isFinite(a.value) && a.value > 0;
    const bHasPrice = Number.isFinite(b.value) && b.value > 0;
    if (aHasPrice !== bHasPrice) return aHasPrice ? -1 : 1;
    return aHasPrice ? sortDirection * (a.value - b.value) : 0;
  });
  $('#offers').innerHTML = rows.map(row => row.html).join('') || '<tr><td colspan="7">Bu filtrelerle eşleşen teklif yok.</td></tr>';
  $('#sources').innerHTML = data.sources.map(source =>
    '<div class="source">' + escapeHtml(source.name) + '<span>' +
    (source.ok ? source.count + ' teklif' : escapeHtml(source.error || 'Erişim hatası')) + '</span></div>').join('');
  $('#updated').textContent = 'Son kontrol: ' + new Date(data.updatedAt).toLocaleTimeString('tr-TR');
  renderSettings();
}

function renderSettings() {
  const product = $('#product').value;
  $('#site-title').textContent = product ? product + ' · Kontrol edilecek mağazalar' : 'Mağaza ayarları';
  $('#site-options').replaceChildren();
  if (!product) {
    $('#site-options').textContent = 'Mağazalarını seçmek için önce bir ürün seç.';
    return;
  }
  for (const store of stores) {
    const label = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = enabled(product).includes(store.id);
    checkbox.onchange = () => {
      const ids = new Set(enabled(product));
      if (checkbox.checked) ids.add(store.id);
      else ids.delete(store.id);
      preferences[product] = [...ids];
      try { localStorage.setItem('offer-sites', JSON.stringify(preferences)); } catch {}
      render();
      load();
    };
    label.append(checkbox, ' ' + store.name);
    $('#site-options').append(label);
  }
}

async function load(force = false) {
  const number = ++requestNumber;
  $('#refresh').disabled = true;
  try {
    const query = new URLSearchParams();
    if (force) query.set('refresh', '1');
    if ($('#product').value) query.set('sources', enabled($('#product').value).join(','));
    const response = await fetch(snapshotMode ? './prices.json' : '/api/prices?' + query, { cache: 'no-store' });
    if (!response.ok) throw new Error();
    const next = await response.json();
    if (number !== requestNumber) return;
    data = next;
    render();
    if (snapshotMode && !lastLiveGramAt) {
      renderGram(next);
      if (liveGramState === 'offline') showLiveGramOffline();
    }
  } catch {
    if (number !== requestNumber) return;
    $('#offers').innerHTML = '<tr><td colspan="7">Fiyatlar alınamadı. Yeniden deneyin.</td></tr>';
    $('#updated').textContent = 'Erişim hatası';
  } finally {
    if (number === requestNumber) $('#refresh').disabled = false;
  }
}

function paintGram(buy, sell, timestamp, label) {
  $('#gram-buy').textContent = money.format(buy);
  $('#gram-sell').textContent = money.format(sell);
  $('#gram-status').textContent = label + ' ' + new Date(timestamp)
    .toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' });
}

function renderGram(snapshot) {
  const quote = snapshot.offers.find(offer => offer.source === 'Harem Altın' && offer.product === 'Gram Altın');
  if (!quote) {
    $('#gram-status').textContent = 'Gram fiyatı alınamadı';
    return;
  }
  paintGram(quote.buy, quote.sell, snapshot.updatedAt, snapshotMode ? 'Son kayıt' : 'Son okuma');
}

let lastLiveGramAt = 0;
let liveGramState = 'connecting';
let liveRetryDelay = 5000;
const liveFeedUrl = 'wss://hrmsocketonly.haremaltin.com/socket.io/?EIO=4&transport=websocket';

function showLiveGramOffline() {
  const timestamp = lastLiveGramAt || data.updatedAt;
  const hasQuote = $('#gram-buy').textContent !== '—';
  $('#gram-status').textContent = timestamp && hasQuote
    ? 'Akış kapalı · Son fiyat ' + new Date(timestamp).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' })
    : 'Canlı bağlantı kurulamadı';
}

function connectLiveGram() {
  let socket;
  try {
    socket = new WebSocket(liveFeedUrl);
  } catch {
    liveGramState = 'offline';
    showLiveGramOffline();
    return;
  }
  let timeout = setTimeout(() => socket.close(), 12000);
  socket.onmessage = ({ data: packet }) => {
    if (typeof packet !== 'string') return;
    if (packet.startsWith('0')) { socket.send('40'); return; }
    if (packet === '2') { socket.send('3'); return; }
    if (!packet.startsWith('42')) return;
    try {
      const [event, payload] = JSON.parse(packet.slice(2));
      const quote = event === 'price_changed' && payload?.data?.KULCEALTIN;
      const buy = Number(quote?.alis);
      const sell = Number(quote?.satis);
      if (!(buy > 0 && sell > 0) || !Number.isFinite(buy + sell)) return;
      clearTimeout(timeout);
      timeout = setTimeout(() => socket.close(), 60000);
      liveGramState = 'live';
      liveRetryDelay = 5000;
      lastLiveGramAt = Date.now();
      paintGram(buy, sell, lastLiveGramAt, 'Canlı · Son okuma');
    } catch {
      // Ignore malformed packets and keep the most recent valid quote.
    }
  };
  socket.onclose = () => {
    clearTimeout(timeout);
    liveGramState = 'offline';
    showLiveGramOffline();
    setTimeout(connectLiveGram, liveRetryDelay);
    liveRetryDelay = Math.min(liveRetryDelay * 2, 60000);
  };
}

async function refreshGram() {
  try {
    const response = await fetch('/api/prices?sources=harem&refresh=1');
    if (!response.ok) throw new Error();
    const snapshot = await response.json();
    renderGram(snapshot);
  } catch {
    $('#gram-status').textContent = 'Güncel fiyat alınamadı';
  } finally {
    setTimeout(refreshGram, 10000);
  }
}

$('#refresh').onclick = () => load(true);
$('#product').onchange = () => { render(); load(); };
$('#seller').onchange = () => { if (data.updatedAt) render(); };
$('#settings').onclick = () => {
  const panel = $('#site-panel');
  panel.hidden = !panel.hidden;
  $('#settings').setAttribute('aria-expanded', String(!panel.hidden));
  renderSettings();
};
load();
if (snapshotMode) connectLiveGram();
else refreshGram();

const fullscreen = $('#fullscreen');
if (document.fullscreenEnabled) {
  fullscreen.hidden = false;
  fullscreen.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      fullscreen.textContent = 'F11 ile tam ekran';
    }
  };
  document.addEventListener('fullscreenchange', () => {
    fullscreen.textContent = document.fullscreenElement ? 'Tam ekrandan çık' : 'Tam ekran';
  });
}
