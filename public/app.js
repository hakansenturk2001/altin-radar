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
    if (snapshotMode) renderGram(next);
  } catch {
    if (number !== requestNumber) return;
    $('#offers').innerHTML = '<tr><td colspan="7">Fiyatlar alınamadı. Yeniden deneyin.</td></tr>';
    $('#updated').textContent = 'Erişim hatası';
  } finally {
    if (number === requestNumber) $('#refresh').disabled = false;
  }
}

function renderGram(snapshot) {
  const quote = snapshot.offers.find(offer => offer.source === 'Harem Altın' && offer.product === 'Gram Altın');
  if (!quote) {
    $('#gram-status').textContent = 'Gram fiyatı alınamadı';
    return;
  }
  $('#gram-buy').textContent = money.format(quote.buy);
  $('#gram-sell').textContent = money.format(quote.sell);
  $('#gram-status').textContent = 'Son okuma ' + new Date(snapshot.updatedAt)
    .toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' });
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
if (!snapshotMode) refreshGram();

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
