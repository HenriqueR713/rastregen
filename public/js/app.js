import { $, $$, esc, norm, fmtDate, fmtDateTime, debounce, toast, sleep } from './util.js';
import { parcels, prefs, db, reconcile, normCode } from './storage.js';
import { CARRIERS, carrierName, hintCarrier, statusLabel, FILTERS, groupOf, STEPS, stepIndex } from './carriers.js';
import { etaInfo, detectFlags, hasProblem } from './delay.js';
import * as api from './api.js';
import * as notify from './notify.js';
import { renderMap } from './map.js';
import { initFx, confetti } from './fx.js';

const MIN_AUTO = 15 * 60 * 1000, MIN_MANUAL = 60 * 1000;

// documents e sessionDoc guardam CPF/CNPJ somente na memória da página.
// Nada é gravado no LocalStorage, SessionStorage ou IndexedDB.
// Ao recarregar ou fechar a página, o documento é perdido e pedido de novo.
const S = {
  filter: prefs.get().filter,
  q: '',
  sel: null,
  view: 'parcels',
  loading: new Set(),
  cache: new Map(),
  documents: new Map(),   // documento por encomenda (memória)
  sessionDoc: '',         // documento informado ao entrar (memória)
  apiOk: false,
  seen: new Set(),
  lastSel: null,
  playDetail: null
};

// ---------- helpers ----------
const catImg = () => `<span class="cat" data-cat role="img" aria-label="Mascote">🐱</span>`;

function loadCat() {
  const el = $('[data-cat]');
  if (!el) return;

  const exts = ['png', 'webp', 'svg', 'jpg', 'gif'];

  (function next(i) {
    if (i >= exts.length) return;

    const img = new Image();
    img.alt = 'Gato carteiro, mascote do app';
    img.className = 'cat';
    img.onload = () => el.replaceWith(img);
    img.onerror = () => next(i + 1);
    img.src = `assets/imagens/icons/gato.${exts[i]}`;
  })(0);
}

function view(p) {
  const data = S.cache.get(p.code);
  const status = data?.status || p.status || 'pending';
  const flags = data ? detectFlags(data) : [];

  return {
    p,
    data,
    status,
    flags,
    group: hasProblem(flags) ? 'problem' : groupOf(status),
    eta: data ? etaInfo(data) : null
  };
}

const matches = (v) => {
  const q = norm(S.q.trim());
  if (!q) return true;

  return [
    v.p.nick,
    v.p.code,
    carrierName(v.data?.courier || v.p.courier),
    statusLabel(v.status)
  ].some(x => norm(x).includes(q));
};

// ---------- render: abas e grade ----------
function renderTabs() {
  const vs = parcels.all().map(view);

  $('#tabs').innerHTML = FILTERS.map(f => {
    const n = f.id === 'all'
      ? vs.length
      : vs.filter(v => v.group === f.id).length;

    return `<button class="tab ${S.filter === f.id ? 'active' : ''}" role="tab" aria-selected="${S.filter === f.id}" data-f="${f.id}">${f.label} (${n})</button>`;
  }).join('');
}

function renderGrid() {
  const all = parcels.all();

  const list = all.map(view).filter(v =>
    (S.filter === 'all' || v.group === S.filter) && matches(v)
  );

  const addCard = `<button class="card add ${S.seen.has('__add') ? '' : 'anim'}" style="--i:0" id="addCard" aria-label="Adicionar encomenda">${catImg()}<b>adicionar encomenda</b><small>adicione uma encomenda e rastreie</small><span class="plus ${all.length ? '' : 'pulse'}" aria-hidden="true">+</span></button>`;

  let html = addCard;

  if (!all.length) {
    html += `<div class="empty"><div class="big">📦</div><b>Nenhuma encomenda ainda</b><span>Toque em “adicionar encomenda” para começar. Tudo fica salvo só neste navegador.</span></div>`;
  } else if (!list.length) {
    html += `<div class="empty"><div class="big">🔎</div><b>Nada encontrado</b><span>Nenhuma encomenda combina com este filtro ou busca.</span></div>`;
  }

  html += list.map((v, i) =>
    cardHtml(v, i + 1, !S.seen.has(v.p.code))
  ).join('');

  $('#grid').innerHTML = html;
  loadCat();

  S.seen.add('__add');
  list.forEach(v => S.seen.add(v.p.code));
}

function cardHtml(v, i = 0, fresh = false) {
  const { p, data, status, flags, eta } = v;
  const loading = S.loading.has(p.code);

  const last = data?.status_updated_at
    ? `Última mov.: ${fmtDateTime(data.status_updated_at)}`
    : (p.lastError ? '' : 'Ainda sem consulta');

  const tone = hasProblem(flags)
    ? 'bad'
    : status === 'delivered'
      ? 'ok'
      : '';

  const idx = data ? stepIndex(data.events, status) : -1;

  const mini = `<div class="pbar ${tone}" aria-hidden="true">${[0, 1, 2, 3].map(n => `<i class="${n <= idx ? 'on' : ''}"></i>`).join('')}</div>`;

  return `<button class="card pcard ${fresh ? 'anim' : ''} ${S.sel === p.code ? 'sel' : ''}" style="--i:${i}" data-open="${esc(p.code)}" aria-label="Abrir ${esc(p.nick || p.code)}">
    <h3>${esc(p.nick || p.code)}</h3>
    <div class="flags">${loading ? '<span class="chip"><span class="spin"></span>Atualizando…</span>' : `<span class="chip ${tone}">${esc(statusLabel(status))}</span>`}${data?.demo ? '<span class="chip demo">DEMO</span>' : ''}${flags.map(f => `<span class="chip ${f.tone}">${esc(f.text)}</span>`).join('')}</div>
    ${mini}
    <div class="meta">${esc(carrierName(data?.courier || p.courier || hintCarrier(p.code)))}${last ? `<br>${esc(last)}` : ''}${eta && status !== 'delivered' ? `<br>${esc(eta.label)}` : ''}${p.lastError ? `<br><span style="color:var(--bad)">${esc(p.lastError)}</span>` : ''}</div>
    <div class="code">${esc(p.code)}</div>
  </button>`;
}

// ---------- render: detalhe ----------
function renderDetail() {
  const panel = $('#panel');
  const p = S.sel && parcels.find(S.sel);

  const play = S.lastSel !== S.sel || S.playDetail === S.sel;
  S.lastSel = S.sel;
  S.playDetail = null;

  panel.classList.remove('slide');

  if (!p) {
    panel.innerHTML = `<div class="empty"><div class="big">📍</div><b>Selecione uma encomenda</b><span>Os detalhes e a linha do tempo aparecem aqui.</span></div>`;
    return;
  }

  const v = view(p);
  const { data, status, flags, eta } = v;
  const idx = data ? stepIndex(data.events, status) : -1;
  const showTl = prefs.get().showTimeline !== false;

  const steps = STEPS.map((_, i) =>
    `${i ? `<div class="bar ${i <= idx ? 'on' : ''}" style="--i:${i}"></div>` : ''}<div class="dotp ${i <= idx ? 'on' : ''}" style="--i:${i}"></div>`
  ).join('');

  const events = data ? [...data.events].reverse() : [];

  const real = (e) =>
    !(e.status === 'unknown' && !e.courier_status_code && /PacoteVicio/i.test(e.description || ''));

  const tl = events.map((e, i) => {
    const l = e.location;
    const where = l
      ? [l.facility, l.city, l.state].filter(Boolean).join(' · ')
      : '';

    return `<li class="${i === 0 ? 'first' : ''}" style="--i:${Math.min(i, 10)}">${esc(e.description)}<time datetime="${esc(e.timestamp)}">${fmtDateTime(e.timestamp)}</time>${where ? `<span class="where">${esc(where)}</span>` : ''}${real(e) && e.status !== 'unknown' ? ` <span class="chip">${esc(statusLabel(e.status))}</span>` : ''}</li>`;
  }).join('');

  panel.innerHTML = `<button class="closebtn" id="closeDetail" aria-label="Fechar detalhes">←</button>
    <h2>${esc(p.nick || p.code)}</h2>
    <div class="stepper" aria-label="Progresso: ${idx >= 0 ? esc(STEPS[idx]) : 'sem movimentação'}">${steps}</div>
    <div class="steplabels">${STEPS.map(s => `<span>${s}</span>`).join('')}</div>
    <div class="pinfo"><div class="carrier">${esc(carrierName(data?.courier || p.courier || hintCarrier(p.code)))} ${data?.demo ? '<span class="chip demo">DEMO</span>' : ''}</div>
      <div class="code">${esc(p.code)} <button class="btn ghost mini" id="copyCode" aria-label="Copiar código">Copiar</button></div>
      <div class="flags" style="justify-content:flex-start;margin-top:6px"><span class="chip ${hasProblem(flags) ? 'bad' : status === 'delivered' ? 'ok' : ''}">${esc(statusLabel(status))}</span>${flags.map(f => `<span class="chip ${f.tone}">${esc(f.text)}</span>`).join('')}</div></div>
    <div class="sub">
      ${S.loading.has(p.code) ? '<div class="skeleton" style="height:90px;margin-bottom:10px"></div><div class="skeleton" style="height:140px"></div>' : ''}
      ${p.lastError ? `<p class="error" role="alert">${esc(p.lastError)}</p>` : ''}
      ${eta ? `<h4>Previsão de entrega <span class="chip ${data.demo ? 'demo' : ''}">${data.demo ? 'fictícia (demo)' : 'oficial da transportadora'}</span></h4><div class="eta ${eta.tone === 'bad' ? 'bad' : ''}"><b>${esc(eta.label)}</b><small>${eta.range ? `${fmtDate(eta.from)} a ${fmtDate(eta.to)}` : fmtDate(eta.to)}</small></div>` : (data ? '<h4>Previsão de entrega</h4><div class="eta"><small>A transportadora não informou previsão. A plataforma não inventa datas.</small></div>' : '')}
      ${data ? `<div class="tl-head"><h4>Linha do tempo</h4>${tl ? `<button class="btn ghost mini" id="toggleTl" aria-expanded="${showTl}">${showTl ? 'Ocultar histórico' : 'Mostrar histórico'}</button>` : ''}</div>${!tl ? '<p class="muted small">Sem movimentações ainda.</p>' : showTl ? `<ol class="timeline">${tl}</ol>` : `<p class="tl-collapsed small">Histórico oculto (${events.length} movimentações). Última: ${esc(events[0].description)}</p>`}<h4>Mapa</h4><div id="mapBox"></div>` : (!S.loading.has(p.code) && !p.lastError ? '<p class="muted small">Toque em atualizar para consultar.</p>' : '')}
      ${data && !data.demo && data.courier ? '<a class="attrib" href="https://pacotevicio.dev" target="_blank" rel="noopener">Rastreamento por PacoteVício</a>' : ''}
      <div class="actions"><button class="btn" id="refresh" ${S.loading.has(p.code) ? 'disabled' : ''}>${S.loading.has(p.code) ? '<span class="spin white"></span>Atualizando…' : 'Atualizar'}</button><button class="btn ghost" id="editNick">Editar apelido</button><button class="btn ghost danger" id="delete">Excluir</button></div>
    </div>`;

  if (play) {
    void panel.offsetWidth;
    panel.classList.add('slide');
  }

  if (data) renderMap($('#mapBox'), data.events, data.demo);
}

const renderAll = () => {
  renderTabs();
  renderGrid();
  renderDetail();
};

// ---------- identificação de documento (CPF/CNPJ) ----------
function needsDocument(p) {
  const slug = p.courier === 'auto'
    ? hintCarrier(p.code)
    : p.courier;

  return Boolean(CARRIERS.find(c => c.slug === slug)?.needsDocument);
}

// Valida os dígitos verificadores do CPF.
function cpfValido(c) {
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;

  const dv = (n) => {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(c[i]) * (n + 1 - i);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };

  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}

// CPF: confere os dígitos. CNPJ: confere só o tamanho.
const docValido = (d) => d.length === 14 || cpfValido(d);

// Janela própria para pedir o documento (substitui o prompt()).
// Devolve só os dígitos, ou null se a pessoa cancelar.
let askPending = null;

function askDocument() {
  if (askPending) return askPending;

  askPending = new Promise((resolve) => {
    const dlg = document.createElement('dialog');

    dlg.innerHTML = `
      <form method="dialog" style="display:grid;gap:12px;min-width:280px">
        <h3 style="margin:0">Informe seu CPF</h3>
        <p class="muted small" style="margin:0">Usado só para consultar suas encomendas. Não é salvo e será pedido de novo na próxima vez que você entrar.</p>
        <input inputmode="numeric" autocomplete="off" maxlength="18" placeholder="Somente números" aria-label="CPF ou CNPJ">
        <p class="error small" role="alert" hidden></p>
        <div class="actions">
          <button type="button" class="btn ghost" data-cancel>Agora não</button>
          <button class="btn">Continuar</button>
        </div>
      </form>`;

    const input = dlg.querySelector('input');
    const err = dlg.querySelector('.error');
    let result = null;

    dlg.querySelector('[data-cancel]').onclick = () => dlg.close();

    dlg.querySelector('form').addEventListener('submit', (e) => {
      const d = input.value.replace(/\D/g, '');

      if (!docValido(d)) {
        e.preventDefault();
        err.textContent = 'CPF ou CNPJ inválido. Confira os números.';
        err.hidden = false;
        return;
      }

      result = d;
    });

    dlg.addEventListener('close', () => {
      dlg.remove();
      resolve(result);
    }, { once: true });

    document.body.appendChild(dlg);
    dlg.showModal();
    input.focus();
  }).finally(() => {
    askPending = null;
  });

  return askPending;
}

// Devolve: '' (não precisa de documento), o documento, ou null (não há documento).
async function getDocument(p, manual) {
  if (!needsDocument(p)) return '';

  // Reutiliza o que já foi informado nesta sessão.
  let doc = S.documents.get(p.code) || S.sessionDoc;

  // Atualizações automáticas nunca abrem a janela.
  if (!doc && manual) {
    doc = await askDocument();

    if (doc) {
      S.documents.set(p.code, doc);
      if (!S.sessionDoc) S.sessionDoc = doc;
    }
  }

  return doc || null;
}

// ---------- consulta / atualização ----------
async function refresh(code, { manual = false } = {}) {
  const p = parcels.find(code);

  if (!p || S.loading.has(code)) return;

  const demo = prefs.get().demo;
  const since = Date.now() - (p.lastCheck || 0);

  if (!demo && since < (manual ? MIN_MANUAL : MIN_AUTO)) {
    if (manual) {
      toast(`Consultado há pouco. Aguarde ${Math.ceil((MIN_MANUAL - since) / 1000)}s para poupar a cota da API.`);
    }
    return;
  }

  // Sem documento (cancelou ou consulta automática sem CPF): não consulta.
  const doc = demo ? '' : await getDocument(p, manual);

  if (doc === null) return;

  S.loading.add(code);
  renderAll();

  try {
    const prev = S.cache.get(code);
    const data = await api.track(p, { demo, document: doc || '' });

    S.cache.set(code, data);

    // Não guarda dados do destinatário no IndexedDB.
    const { recipient, ...semDestinatario } = data;

    await db.put('tracking', {
      code,
      data: semDestinatario,
      fetchedAt: Date.now()
    });

    await db.put('queries', {
      code,
      at: Date.now(),
      status: data.status,
      events: data.events.length
    });

    parcels.update(code, {
      status: data.status,
      courier: p.courier && p.courier !== 'auto'
        ? p.courier
        : (data.courier || 'auto'),
      lastCheck: Date.now(),
      lastError: ''
    });

    await diffNotify(p, prev, data);
  } catch (e) {
    parcels.update(code, {
      lastError: e.message,
      lastCheck: Date.now()
    });

    if (manual || e.code !== 'offline') {
      toast(e.message, 'error');
    }
  } finally {
    S.loading.delete(code);

    if (S.sel === code) {
      S.playDetail = code;
    }

    renderAll();
    refreshBell();
  }
}

async function diffNotify(p, prev, data) {
  const name = p.nick || p.code;
  const flagsNow = detectFlags(data).map(f => f.id);
  const flagsBefore = prev ? detectFlags(prev).map(f => f.id) : [];

  if (!prev) return;

  if (data.status !== prev.status && data.status === 'out_for_delivery') {
    await notify.push(p, 'out', `${name} saiu para entrega`, 'O entregador está a caminho.');
  } else if (data.status !== prev.status && data.status === 'delivered') {
    confetti();
    await notify.push(p, 'delivered', `${name} foi entregue`, 'Confira os detalhes no app.');
  } else if (data.status !== prev.status && data.status === 'exception') {
    await notify.push(p, 'problem', `Problema com ${name}`, 'A transportadora registrou uma ocorrência.');
  } else if (data.events.length > prev.events.length) {
    const e = data.events[data.events.length - 1];
    await notify.push(p, 'move', `Nova movimentação: ${name}`, e.description);
  }

  if (flagsNow.includes('overdue') && !flagsBefore.includes('overdue')) {
    await notify.push(p, 'late', `Possível atraso: ${name}`, 'O prazo oficial de entrega foi ultrapassado.');
  }
}

// ---------- notificações / configurações ----------
async function refreshBell() {
  const n = await notify.unread();

  $('#bellDot').hidden = n === 0;
  $('[data-view=notifications]').classList.toggle('ring', n > 0);

  if (S.view === 'notifications') renderNotifs();
}

async function renderNotifs() {
  const l = await notify.list();

  $('#notifList').innerHTML = l.length
    ? l.map(n => `<button class="ncard ${n.read ? '' : 'unread'}" data-n="${n.id}" data-code="${esc(n.code)}"><div><b>${esc(n.title)}</b><span>${esc(n.body)}</span><br><time>${fmtDateTime(n.at)}</time></div></button>`).join('')
    : '<div class="empty"><div class="big">🔔</div><b>Sem notificações</b><span>Avisaremos sobre novas movimentações, saídas para entrega, entregas e atrasos enquanto o app estiver aberto.</span></div>';
}

function renderSettings() {
  const pf = prefs.get();

  $('#optNotify').checked = pf.notify && window.Notification?.permission === 'granted';
  $('#optAuto').checked = pf.autoRefresh;
  $('#optDemo').checked = pf.demo;

  $('#notifHelp').textContent = !('Notification' in window)
    ? 'Seu navegador não suporta notificações.'
    : Notification.permission === 'denied'
      ? 'Permissão bloqueada no navegador. Libere nas configurações do site para ativar.'
      : 'Funcionam enquanto o app estiver aberto. A permissão só é pedida quando você ativa esta opção.';

  $('#apiStatus').textContent = S.apiOk
    ? 'API de rastreamento: chave configurada no servidor.'
    : 'API de rastreamento: sem chave no servidor. Use o modo demonstração ou configure o .env.';
}

function renderBanner() {
  const b = $('#banner');
  const pf = prefs.get();

  if (pf.demo) {
    b.hidden = false;
    b.className = 'banner';
    b.textContent = 'MODO DEMONSTRAÇÃO: os dados exibidos são fictícios e não vêm de nenhuma transportadora.';
  } else if (!S.apiOk) {
    b.hidden = false;
    b.className = 'banner warn';
    b.textContent = 'A chave da API não está configurada no servidor, então as consultas reais não funcionam. Veja o README ou ative o modo demonstração em Configurações.';
  } else {
    b.hidden = true;
  }
}

function go(v) {
  S.view = v;

  if (v === 'parcels') {
    S.seen.clear();
    renderGrid();
  }

  $$('.view').forEach(el => {
    el.hidden = el.id !== `view-${v}`;
  });

  $$('.nav').forEach(n => {
    n.classList.toggle('active', n.dataset.view === v);
  });

  $('#detail').style.visibility = v === 'parcels' ? '' : 'hidden';

  if (v === 'notifications') renderNotifs();
  if (v === 'settings') renderSettings();
}

// ---------- diálogos ----------
$$('[data-close]').forEach(b => {
  b.addEventListener('click', () => b.closest('dialog').close());
});

function openAdd() {
  $('#formAdd').reset();
  $('#fErr').hidden = true;
  $('#fDocWrap').hidden = true;
  $('#dlgAdd').showModal();
  $('#fCode').focus();
}

$('#fCourier').innerHTML += CARRIERS.map(c =>
  `<option value="${c.slug}">${esc(c.name)}</option>`
).join('');

const toggleDoc = () => {
  const slug = $('#fCourier').value === 'auto'
    ? hintCarrier(normCode($('#fCode').value))
    : $('#fCourier').value;

  $('#fDocWrap').hidden = !CARRIERS.find(c => c.slug === slug)?.needsDocument;
};

$('#fCourier').addEventListener('change', toggleDoc);
$('#fCode').addEventListener('input', toggleDoc);

$('#formAdd').addEventListener('submit', async (e) => {
  e.preventDefault();

  const code = normCode($('#fCode').value);
  const err = (m) => {
    $('#fErr').textContent = m;
    $('#fErr').hidden = false;
  };

  if (!/^[A-Z0-9-]{4,44}$/.test(code)) {
    return err('Código inválido: use apenas letras, números e hífen (mínimo 4 caracteres).');
  }

  const doc = $('#fDoc').value.replace(/\D/g, '');

  if (!$('#fDocWrap').hidden && doc && !docValido(doc)) {
    return err('CPF ou CNPJ inválido. Confira os números.');
  }

  try {
    // IMPORTANTE: o documento não é salvo junto com a encomenda.
    parcels.add({
      code,
      nick: $('#fNick').value.trim(),
      courier: $('#fCourier').value
    });

    // Mantém o documento apenas na memória desta sessão.
    if (doc) {
      S.documents.set(code, doc);
      if (!S.sessionDoc) S.sessionDoc = doc;
    }
  } catch (x) {
    return err(
      x.message === 'duplicate'
        ? 'Esse código já está cadastrado.'
        : 'Não foi possível salvar (armazenamento cheio ou bloqueado).'
    );
  }

  $('#dlgAdd').close();
  S.sel = code;
  S.filter = 'all';

  renderAll();
  openDetailMobile();

  toast('Encomenda adicionada.', 'ok');
  refresh(code, { manual: true });
});

const confirmDlg = (dlg) => new Promise(res => {
  dlg.addEventListener('close', () => {
    res(dlg.returnValue === 'ok');
  }, { once: true });
});

// ---------- eventos ----------
const openDetailMobile = () => {
  if (matchMedia('(max-width:1180px)').matches) {
    $('#detail').classList.add('open');
  }
};

document.addEventListener('click', async (e) => {
  const t = e.target.closest('button');
  if (!t) return;

  if (t.id === 'addCard') return openAdd();

  if (t.dataset.f) {
    S.filter = t.dataset.f;
    prefs.set({ filter: S.filter });
    S.seen.clear();
    return (renderTabs(), renderGrid());
  }

  if (t.dataset.open) {
    S.sel = t.dataset.open;
    renderAll();
    openDetailMobile();

    const p = parcels.find(S.sel);

    // A consulta inicial automática não abre a janela de CPF.
    // Se o CPF já foi informado ao entrar, ele é reutilizado.
    if (!S.cache.has(S.sel) && !p.lastError && !p.lastCheck) {
      refresh(S.sel);
    }

    return;
  }

  if (t.dataset.view) return go(t.dataset.view);

  if (t.id === 'closeDetail') {
    return $('#detail').classList.remove('open');
  }

  if (t.id === 'toggleTl') {
    prefs.set({
      showTimeline: prefs.get().showTimeline === false
    });
    return renderDetail();
  }

  if (t.id === 'refresh') {
    return refresh(S.sel, { manual: true });
  }

  if (t.id === 'copyCode') {
    try {
      await navigator.clipboard.writeText(S.sel);
      toast('Código copiado.', 'ok');
      t.textContent = 'Copiado ✓';

      setTimeout(() => {
        if (t.isConnected) t.textContent = 'Copiar';
      }, 1600);
    } catch {
      toast('Não foi possível copiar automaticamente.', 'error');
    }

    return;
  }

  if (t.id === 'editNick') {
    const p = parcels.find(S.sel);
    $('#eNick').value = p.nick || '';

    const w = confirmDlg($('#dlgEdit'));
    $('#dlgEdit').showModal();

    if (await w) {
      parcels.update(S.sel, {
        nick: $('#eNick').value.trim()
      });

      renderAll();
      toast('Apelido atualizado.', 'ok');
    }

    return;
  }

  if (t.id === 'delete') {
    const p = parcels.find(S.sel);

    $('#delText').textContent =
      `“${p.nick || p.code}” será removida deste navegador, junto com o histórico.`;

    const w = confirmDlg($('#dlgDel'));
    $('#dlgDel').showModal();

    if (await w) {
      const code = S.sel;

      await parcels.remove(code);

      S.cache.delete(code);
      S.documents.delete(code);

      S.sel = null;
      $('#detail').classList.remove('open');

      renderAll();
      toast('Encomenda excluída.');
    }

    return;
  }

  if (t.dataset.n) {
    await notify.markRead(+t.dataset.n);

    if (parcels.find(t.dataset.code)) {
      S.sel = t.dataset.code;
      go('parcels');
      renderAll();
      openDetailMobile();
    }

    refreshBell();
    return;
  }

  if (t.id === 'readAll') {
    await notify.markAllRead();
    return refreshBell();
  }

  if (t.id === 'clearNotifs') {
    await notify.clear();
    return refreshBell();
  }

  if (t.id === 'wipe') {
    if (confirm('Apagar TODAS as encomendas e dados deste navegador?')) {
      localStorage.clear();

      for (const s of ['tracking', 'notifications', 'geo', 'queries']) {
        await db.clear(s);
      }

      S.cache.clear();
      S.documents.clear();
      S.sessionDoc = '';
      S.sel = null;
      S.filter = 'all';

      renderAll();
      refreshBell();
      renderBanner();

      toast('Dados apagados.');
    }
  }
});

const onSearch = debounce((v) => {
  S.q = v;
  $('#searchM').value = v;
  $('#searchD').value = v;
  renderGrid();
}, 80);

$('#searchM').addEventListener('input', e => onSearch(e.target.value));
$('#searchD').addEventListener('input', e => onSearch(e.target.value));

$('#optAuto').addEventListener('change', e => {
  prefs.set({ autoRefresh: e.target.checked });
});

$('#optDemo').addEventListener('change', e => {
  prefs.set({ demo: e.target.checked });
  S.cache.clear();

  parcels.all().forEach(p => {
    parcels.update(p.code, {
      lastCheck: 0,
      lastError: ''
    });
  });

  renderBanner();
  renderAll();

  toast(
    e.target.checked
      ? 'Modo demonstração ativado.'
      : 'Modo demonstração desativado.'
  );
});

$('#optNotify').addEventListener('change', async (e) => {
  if (!e.target.checked) {
    prefs.set({ notify: false });
    return;
  }

  const r = await notify.requestPermission();

  prefs.set({ notify: r === 'granted' });
  e.target.checked = r === 'granted';

  renderSettings();

  toast(
    r === 'granted'
      ? 'Notificações ativadas.'
      : 'Permissão não concedida.',
    r === 'granted' ? 'ok' : 'error'
  );
});

// ---------- atualização automática (só com o app aberto) ----------
async function autoLoop() {
  if (!prefs.get().autoRefresh || document.hidden || !navigator.onLine) {
    return;
  }

  for (const p of parcels.all()) {
    if (['delivered', 'returned'].includes(p.status)) continue;

    if (Date.now() - (p.lastCheck || 0) >= MIN_AUTO) {
      await refresh(p.code);
      await sleep(1500);
    }
  }
}

// ---------- inicialização ----------
(async function init() {
  initFx();

  $('#grid').innerHTML =
    '<div class="skeleton sk-card"></div>'.repeat(4);

  await reconcile();

  for (const r of await db.all('tracking')) {
    S.cache.set(r.code, r.data);
  }

  S.apiOk = (await api.health()).apiConfigured;

  renderBanner();
  renderAll();
  refreshBell();
  go('parcels');

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  setInterval(autoLoop, 5 * 60 * 1000);

  window.addEventListener('online', () => {
    toast('Conexão restabelecida.');
  });

  window.addEventListener('offline', () => {
    toast('Você está offline: mostrando dados salvos.');
  });

  // Pede o CPF a cada entrada (só se houver encomenda que precise dele).
  // O valor fica apenas em memória e some ao recarregar a página.
  if (!prefs.get().demo && parcels.all().some(needsDocument)) {
    S.sessionDoc = (await askDocument()) || '';
  }

  autoLoop();
})();

// LocalStorage: encomendas, apelidos, preferências (nunca o CPF).
// IndexedDB: histórico completo, notificações, geocodificação.