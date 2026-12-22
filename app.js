(() => {
'use strict';
/* ================= base ================= */
const $ = id => document.getElementById(id);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const IN_CLAUDE = typeof window.claude?.use === 'function';
const TV = /SMART-TV|SmartTV|Tizen|Web0S|webOS|\bAFT[A-Z]|BRAVIA|GoogleTV|Android TV|HbbTV|CrKey/i.test(navigator.userAgent) || new URLSearchParams(location.search).has('tv');
if (TV) document.documentElement.classList.add('tv');

const ST = {want:'Quero ver', watching:'Assistindo', done:'Assistido'};
const ST_ICON = {want:'list', watching:'eye', done:'check'};
const KINDS = ['Filme','Série','Desenho','Anime','Documentário'];
const GENRES = {28:['Ação'],12:['Aventura'],16:['Animação'],35:['Comédia'],80:['Crime'],99:['Documentário'],18:['Drama'],10751:['Família'],14:['Fantasia'],36:['História'],27:['Terror'],10402:['Música'],9648:['Mistério'],10749:['Romance'],878:['Ficção científica'],53:['Suspense'],10752:['Guerra'],37:['Faroeste'],10759:['Ação','Aventura'],10762:['Família'],10765:['Ficção científica','Fantasia'],10768:['Guerra'],10764:['Reality'],10766:['Novela']};
const genreNames = ids => [...new Set((ids || []).flatMap(id => GENRES[id] || []))];
const PAL = [['#0c7c76','#063b39'],['#ff6250','#8a2216'],['#3b5bdb','#1b2a6b'],['#e8590c','#6b2706'],['#7048e8','#2f1c6e'],['#2b8a3e','#0f3d1a'],['#c2255c','#5c0f2b'],['#1098ad','#0a4652']];
const IMG = 'https://image.tmdb.org/t/p/';
const ic = n => `<svg class="i"><use href="#i-${n}"/></svg>`;
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const newId = () => 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function readJSON(k, d){ try{ const v = JSON.parse(localStorage.getItem(k)); return v ?? d; }catch(e){ return d; } }
function writeJSON(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} }

/* ================= estado ================= */
const LKEY = 'assisti.items.v1', PKEY = 'assisti.prefs.v2', KKEY = 'assisti.tmdbkey';
let items = new Map();
const prefs = Object.assign({layout:'grid', theme:'auto', pick:{time:'any', who:'solo', mood:'any', src:'any'}}, readJSON(PKEY, {}));
const savePrefs = () => writeJSON(PKEY, prefs);
const F = Object.assign({q:'', status:'all', kind:'all', genre:'all', decade:'all', rating:'0', sort:'recent'}, prefs.filters || {}, {q:''});
let view = 'list';
let col = null; // coleção no banco do Claude

function applyTheme(){ if (IN_CLAUDE) return; const t = prefs.theme; if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; }
applyTheme();

/* ================= armazenamento ================= */
const strip = it => { const o = {...it}; delete o._pending; return o; };
function saveLocal(){ writeJSON(LKEY, [...items.values()]); }
function put(it, quiet){
  it.updatedAt = Date.now();
  if (!it.bet && !it.rating && !it.betRes){ const b = predict(it); if (b) it.bet = b; }
  items.set(it.id, it); saveLocal(); if (!quiet) renderAll();
  if (col) col.doc(it.id).set(strip(it)).catch(() => toast('Não consegui salvar na sua conta agora. Ficou salvo neste aparelho.'));
  else if (IN_CLAUDE) it._pending = true;
  else pushRemote(it);
}
function del(id){
  items.delete(id); saveLocal(); renderAll();
  if (col) col.doc(id).delete().catch(() => {});
  else dropRemote(id);
}
const findByTmdb = t => t && [...items.values()].find(x => x.tmdb && x.tmdb.id === t.id && x.tmdb.type === t.type);
const inList = r => !!(findByTmdb(r.tmdb) || [...items.values()].find(x => norm(x.title) === norm(r.title) && (!r.year || !x.year || x.year === r.year)));

/* ================= TMDB (versão web) ================= */
const getKey = () => IN_CLAUDE ? '' : ((window.TMDB_KEY || '').trim() || (() => { try{ return localStorage.getItem(KKEY) || ''; }catch(e){ return ''; } })());
async function tmdb(path, params = {}){
  const key = getKey();
  if (!key) throw Object.assign(new Error('nokey'), {code:'nokey'});
  const u = new URL('https://api.themoviedb.org/3' + path);
  u.searchParams.set('language', 'pt-BR');
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') u.searchParams.set(k, v);
  const headers = {accept:'application/json'};
  if (key.length > 40) headers.Authorization = 'Bearer ' + key; else u.searchParams.set('api_key', key);
  const r = await fetch(u, {headers});
  if (r.status === 401) throw Object.assign(new Error('badkey'), {code:'badkey'});
  if (!r.ok) throw new Error('http ' + r.status);
  return r.json();
}
function kindOf(r, type){
  const g = r.genre_ids || (r.genres || []).map(x => x.id);
  if (g.includes(99)) return 'Documentário';
  if (g.includes(16)) return r.original_language === 'ja' ? 'Anime' : 'Desenho';
  return type === 'tv' ? 'Série' : 'Filme';
}
function fromTmdb(r, type){
  type = type || r.media_type;
  return {title:r.title || r.name || '', year:(r.release_date || r.first_air_date || '').slice(0, 4), kind:kindOf(r, type),
    poster:r.poster_path || '', overview:r.overview || '', genres:genreNames(r.genre_ids), score:r.vote_average || 0, tmdb:{id:r.id, type}};
}
// "Netflix Standard with Ads", "HBO Max Amazon Channel" etc. contam como o mesmo serviço
const provBase = n => norm(n).replace(/\s+(amazon channel|apple tv channel|roku premium channel|standard with ads|basic with ads|with ads|com anuncios|standard|basic|premium)$/, '').replace(/\s+(amazon channel|apple tv channel)$/, '').trim();
const provCache = new Map();
async function enrich(obj){
  if (!obj.tmdb || !getKey()) return null;
  const k = obj.tmdb.type + obj.tmdb.id;
  if (provCache.has(k)) return provCache.get(k);
  const d = await tmdb(`/${obj.tmdb.type}/${obj.tmdb.id}`, {append_to_response:'watch/providers'});
  const br = d['watch/providers']?.results?.BR || {};
  const seen = new Set();
  const out = {
    genres: genreNames((d.genres || []).map(g => g.id)),
    runtime: obj.tmdb.type === 'movie' ? (d.runtime || 0) : (d.episode_run_time?.[0] || d.last_episode_to_air?.runtime || 0),
    seasons: d.number_of_seasons || 0,
    episodes: d.number_of_episodes || 0,
    tscore: d.vote_average || 0,
    overview: d.overview || '',
    providers: [...(br.flatrate || []), ...(br.free || []).map(p => ({...p, _free:1})), ...(br.ads || []).map(p => ({...p, _free:1}))].filter(p => { const k = provBase(p.provider_name); return !seen.has(k) && seen.add(k); }),
    rentOnly: !br.flatrate && !!(br.rent || br.buy)
  };
  provCache.set(k, out);
  return out;
}
function tmdbErr(e){
  if (e.code === 'nokey') return 'Pra ver capas e sugestões, cole sua chave do TMDB em Ajustes.';
  if (e.code === 'badkey') return 'A chave do TMDB não funcionou. Confira em Ajustes.';
  return navigator.onLine ? 'Não consegui falar com o TMDB agora.' : 'Sem internet no momento.';
}

/* ================= Claude (versão dentro do Claude) ================= */
let sampleP = null;
const getSample = () => IN_CLAUDE ? (sampleP ??= window.claude.use('sample')) : Promise.resolve(null);
async function aiRecs(task, n){
  const sample = await getSample();
  if (!sample) throw Object.assign(new Error('nosample'), {code:'nosample'});
  const list = [...items.values()].slice(0, 120).map(i => `- ${i.title}${i.year ? ' (' + i.year + ')' : ''} [${i.kind}, ${ST[i.status]}${i.rating ? ', nota ' + i.rating + '/5' : ''}${i.fav ? ', favorito' : ''}]${i.note ? ' — ' + i.note.slice(0, 100) : ''}`).join('\n') || '(lista vazia)';
  const prompt = `Você recomenda filmes, séries, desenhos, animes e documentários para um brasileiro.
${task}
Não recomende nada que já esteja na lista. Use os títulos como são conhecidos no Brasil. Só títulos reais.
Lista da pessoa:
${list}
Responda só com JSON: {"recs":[{"title":"","year":"AAAA","kind":"Filme|Série|Desenho|Anime|Documentário","genres":["Comédia"],"runtime":0,"overview":"sinopse em 1 frase","why":"por que combina, em até 8 palavras"}]} com ${n} itens. runtime em minutos (por episódio, se for série).
Sorteio: ${Math.random().toString(36).slice(2, 8)}`;
  const v = await sample.json(prompt, {cache:false});
  return (v?.recs || []).filter(r => r && r.title).slice(0, n).map(r => ({
    title:String(r.title).slice(0, 120), year:String(r.year || '').replace(/\D/g, '').slice(0, 4),
    kind:KINDS.includes(r.kind) ? r.kind : 'Filme', genres:Array.isArray(r.genres) ? r.genres.slice(0, 4).map(String) : [],
    runtime:+r.runtime || 0, overview:String(r.overview || '').slice(0, 400), why:String(r.why || '').slice(0, 80), ai:true}));
}
function aiErr(e){
  if (e.code === 'nosample') return 'As sugestões só funcionam abrindo o app pelo Claude.';
  if (e.code === 'not_granted') return 'É preciso permitir o acesso ao Claude pra receber sugestões.';
  if (e.code === 'rate_limited') return 'Muitos pedidos seguidos. Espere um pouco e tente de novo.';
  return 'Algo deu errado. Tente de novo.';
}

/* ================= visual ================= */
function hash(s){ let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); }
const loadedImg = new Set();
window.__ld = (img, ok) => { if (ok) loadedImg.add(img.getAttribute('src')); else img.remove(); img.parentNode?.classList.remove('sk'); };
function ph(it, {size = 'w342', badge = '', fav = false} = {}){
  const [a, b] = PAL[hash(norm(it.title)) % PAL.length];
  const src = it.poster && !IN_CLAUDE ? IMG + size + it.poster : '';
  const img = src ? `<img src="${esc(src)}" alt="" loading="lazy" onload="__ld(this,1)" onerror="__ld(this,0)">` : '';
  return `<div class="ph${src && !loadedImg.has(src) ? ' sk' : ''}" style="background:linear-gradient(160deg,${a},${b})">${badge}${fav ? `<span class="fav" aria-label="Favorito">${ic('heart')}</span>` : ''}<span class="gt">${esc(it.title)}</span>${img}</div>`;
}
const stBadge = it => `<span class="badge">${ic(ST_ICON[it.status])}${ST[it.status]}</span>`;
const mini = n => n ? `<span class="mini">${ic('star')}${n}</span>` : '';
const fmtRun = m => !m ? '' : m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`;
const DAY = 864e5;
const money = v => 'R$ ' + v.toFixed(2).replace('.', ',');

/* ================= aposta de nota ================= */
const RLBL = ['', 'Não gostei', 'Mais ou menos', 'Bom', 'Muito bom', 'Amei'];
function tasteModel(){
  const rated = [...items.values()].filter(i => i.rating);
  if (rated.length < 3) return null;
  const m = rated.reduce((s, i) => s + i.rating, 0) / rated.length;
  const g = {}, k = {};
  for (const i of rated){
    const d = i.rating - m;
    for (const x of i.genres || []){ g[x] ??= [0, 0]; g[x][0] += d; g[x][1]++; }
    k[i.kind] ??= [0, 0]; k[i.kind][0] += d; k[i.kind][1]++;
  }
  const off = o => Object.fromEntries(Object.entries(o).map(([x, [s, n]]) => [x, s / (n + 2)]));  // poucos exemplos pesam menos
  return {m, g:off(g), k:off(k)};
}
function predict(it, M = tasteModel()){
  if (!M) return 0;
  const gs = (it.genres || []).map(x => M.g[x]).filter(v => v !== undefined);
  let p = M.m + (gs.length ? gs.reduce((a, b) => a + b, 0) / gs.length * 1.4 : 0) + (M.k[it.kind] || 0) * .6;
  const ts = it.tscore || it.score;
  if (ts) p += Math.max(-1, Math.min(.8, (ts - 7) * .45));
  return Math.max(1, Math.min(5, Math.round(p)));
}
function betScore(){ const r = [...items.values()].filter(i => i.betRes); return {n:r.length, hit:r.filter(i => i.betRes === 'hit').length, near:r.filter(i => i.betRes === 'near').length}; }
function betHTML(it){
  const sc = betScore(), plac = sc.n ? `Placar: acertei ${sc.hit} de ${sc.n}${sc.near ? ` (e quase em ${sc.near})` : ''}.` : '';
  if (it.betRes && it.bet){
    const t = {hit:'Acertei!', near:'Quase!', miss:'Errei essa'}[it.betRes];
    return `<div class="bet ${it.betRes}">${ic('target')}<div><b>Apostei ${it.bet}★ · ${t}</b><small>${plac}</small></div></div>`;
  }
  if (it.bet && !it.rating) return `<div class="bet">${ic('target')}<div><b>Minha aposta: você vai dar ${it.bet}★</b><small>${RLBL[it.bet]}. Dê sua nota depois de assistir e veja se eu acertei.${plac ? ' ' + plac : ''}</small></div></div>`;
  if (!it.rating && !tasteModel()) return `<div class="bet soft">${ic('target')}<div><small>Dê nota pra 3 títulos e eu começo a apostar quanto você vai gostar de cada um.</small></div></div>`;
  return '';
}

/* ================= episódios e ritmo ================= */
function pace(it){
  const log = (it.epLog || []).filter(t => t > Date.now() - 21 * DAY);
  if (log.length < 3) return 0;
  return log.length / Math.max(1, (Date.now() - log[0]) / DAY);
}
const fmtDay = d => d.toLocaleDateString('pt-BR', {day:'numeric', month:'long'});
function forecast(it){
  const N = it.eps || 0, ep = it.ep || 0, r = pace(it);
  if (!r) return ep ? 'Continue marcando os episódios e eu calculo quando você termina.' : 'Marque cada episódio que assistir. Depois de alguns, eu digo quando você termina.';
  const rate = (Math.round(r * 10) / 10).toString().replace('.', ',');
  if (!N || ep >= N) return `Seu ritmo: ~${rate} episódio${r >= 1.5 ? 's' : ''} por dia.`;
  const days = Math.ceil((N - ep) / r);
  const hrs = it.runtime ? (N - ep) * it.runtime : 0;
  const left = hrs ? ` Faltam ~${hrs < 90 ? fmtRun(Math.round(hrs)) : Math.round(hrs / 60) + 'h'}.` : '';
  const when = days > 365 ? 'daqui a mais de um ano' : days <= 1 ? 'até amanhã' : 'em ' + fmtDay(new Date(Date.now() + days * DAY));
  return `No seu ritmo (~${rate} por dia), você termina ${when}.${left}`;
}
function progHTML(it){
  const ep = it.ep || 0, N = it.eps || 0;
  return `<div class="prog"><div class="ph1"><b>${N ? `Episódio ${ep} de ${N}` : `${ep} episódio${ep === 1 ? '' : 's'} assistido${ep === 1 ? '' : 's'}`}</b>
    <div class="pbtn"><button type="button" class="icon-btn" data-act="ep-" aria-label="Desmarcar um episódio" ${ep ? '' : 'disabled'}>−</button><button type="button" class="btn tonal sm" data-act="ep+">${ic('plus')}1 episódio</button></div></div>
    ${N ? `<div class="bar"><i style="width:${Math.min(100, ep / N * 100)}%"></i></div>` : ''}<small>${esc(forecast(it))}</small></div>`;
}

/* ================= até a hora de dormir ================= */
function bedMins(){
  const [h, m] = (prefs.bed || '23:30').split(':').map(Number);
  const n = new Date(), b = new Date(n); b.setHours(h, m, 0, 0);
  if (b <= n){ if (n - b < 3 * 36e5) return 0; b.setDate(b.getDate() + 1); }
  return Math.max(0, Math.round((b - n) / 6e4) - 5);
}
const endAt = min => new Date(Date.now() + min * 6e4).toLocaleTimeString('pt-BR', {hour:'2-digit', minute:'2-digit'});
const freeTxt = m => m <= 0 ? 'já passou da hora' : `você tem ${fmtRun(m)} livre`;

/* ================= busca tolerante ================= */
function lev(a, b){
  const m = a.length, n = b.length; let prev = Array.from({length:n + 1}, (_, j) => j);
  for (let i = 1; i <= m; i++){ const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n];
}
// 3 = começa igual, 2 = contém, 1 = parecido (erro de digitação), 0 = não bate
function fuzzy(title, q){
  const t = norm(title), nq = norm(q).trim();
  if (!nq) return 0;
  const i = t.indexOf(nq); if (i >= 0) return i === 0 ? 3 : 2;
  if (nq.length < 4) return 0;
  const tol = nq.length >= 8 ? 2 : 1;
  const starts = [0, ...[...t.matchAll(/\s+/g)].map(m => m.index + m[0].length)];
  for (const st of starts){ for (const extra of [-1, 0, 1]){ const seg = t.slice(st, st + nq.length + extra); if (seg.length >= nq.length - 1 && lev(seg, nq) <= tol) return 1; } }
  return 0;
}

/* ================= filtros ================= */
function fillFilterOptions(){
  const all = [...items.values()];
  const gs = [...new Set(all.flatMap(i => i.genres || []))].sort((a, b) => a.localeCompare(b, 'pt'));
  const ds = [...new Set(all.map(i => i.year && Math.floor(+i.year / 10) * 10).filter(Boolean))].sort((a, b) => b - a);
  const keep = (sel, opts, first) => { const v = sel.value; sel.innerHTML = first + opts; sel.value = [...sel.options].some(o => o.value === v) ? v : 'all'; };
  keep($('fGenre'), gs.map(g => `<option>${esc(g)}</option>`).join(''), '<option value="all">Gênero</option>');
  keep($('fDecade'), ds.map(d => `<option value="${d}">Anos ${String(d).slice(2)} (${d})</option>`).join(''), '<option value="all">Qualquer ano</option>');
  F.genre = $('fGenre').value; F.decade = $('fDecade').value;
}
const DEF = {status:'all', kind:'all', genre:'all', decade:'all', rating:'0', sort:'recent'};
function filtered(){
  const q = norm(F.q.trim());
  const minR = +F.rating;
  const a = [...items.values()].filter(i =>
    (F.status === 'all' || (F.status === 'fav' ? i.fav : i.status === F.status)) &&
    (F.kind === 'all' || i.kind === F.kind) &&
    (F.genre === 'all' || (i.genres || []).includes(F.genre)) &&
    (F.decade === 'all' || (i.year && Math.floor(+i.year / 10) * 10 === +F.decade)) &&
    (minR === 0 || (minR === -1 ? !i.rating : i.rating >= minR)) &&
    (!q || fuzzy(i.title, q) || norm((i.note || '') + ' ' + (i.genres || []).join(' ')).includes(q)));
  const by = {recent:(x, y) => y.updatedAt - x.updatedAt, rating:(x, y) => (y.rating || 0) - (x.rating || 0) || y.updatedAt - x.updatedAt,
    title:(x, y) => x.title.localeCompare(y.title, 'pt'), year:(x, y) => (+y.year || 0) - (+x.year || 0)};
  return a.sort(by[F.sort]);
}
function syncFilterUI(){
  const {q, ...keep} = F; prefs.filters = keep; savePrefs();
  const map = {status:'fStatus', kind:'fKind', genre:'fGenre', decade:'fDecade', rating:'fRating', sort:'fSort'};
  let adv = 0, any = false;
  for (const [k, id] of Object.entries(map)){
    $(id).value = F[k];
    const on = F[k] !== DEF[k];
    $(id).parentElement.classList.toggle('on', on);
    if (on){ any = true; if (['decade', 'rating', 'sort'].includes(k)) adv++; }
  }
  $('moreBtn').classList.toggle('on', adv > 0);
  $('moreBtn').lastChild.textContent = adv ? `Mais (${adv})` : 'Mais';
  $('clearF').hidden = !any;
}

/* ================= render ================= */
function renderList(){
  fillFilterOptions(); syncFilterUI();
  const a = filtered(), out = $('out'), e = $('empty');
  const plain = !F.q && Object.keys(DEF).every(k => F[k] === DEF[k]);
  const watching = plain ? [...items.values()].filter(i => i.status === 'watching').sort((x, y) => y.updatedAt - x.updatedAt) : [];
  $('cont').innerHTML = watching.length ? `<div class="shelf"><h2>Continuar assistindo</h2><div class="hs">${watching.map(it => `<button type="button" class="card" data-open="${esc(it.id)}">${ph(it, {fav:it.fav})}<div class="ct">${esc(it.title)}</div><div class="cm">${isSeries(it) && it.ep ? `Ep ${it.ep}${it.eps ? ' de ' + it.eps : ''}` : esc(it.kind)}</div>${it.eps && it.ep ? `<div class="bar"><i style="width:${Math.min(100, it.ep / it.eps * 100)}%"></i></div>` : ''}</button>`).join('')}</div></div>` : '';
  const total = items.size;
  $('count').textContent = total ? (a.length === total ? `${total} título${total > 1 ? 's' : ''}` : `${a.length} de ${total}`) : '';
  $$('.toggle button').forEach(b => b.setAttribute('aria-pressed', b.dataset.layout === prefs.layout));
  if (prefs.layout === 'rows'){
    out.className = 'rows';
    out.innerHTML = a.map(it => `<button type="button" class="rowi" data-open="${esc(it.id)}">${ph(it, {size:'w92'})}<div><b>${esc(it.title)}</b><span>${esc(it.kind)}${it.year ? ' · ' + esc(it.year) : ''}${it.rating ? ' · ' : ''}${mini(it.rating)}${it.fav ? ' · ♥' : ''}</span></div><span class="stp ${it.status}">${ST[it.status]}</span></button>`).join('');
  } else {
    out.className = 'grid';
    out.innerHTML = a.map(it => `<button type="button" class="card" data-open="${esc(it.id)}">${ph(it, {badge:stBadge(it), fav:it.fav})}<div class="ct">${esc(it.title)}</div><div class="cm">${esc(it.year || it.kind)}${mini(it.rating)}</div></button>`).join('');
  }
  out.hidden = !a.length;
  if (!total){
    e.hidden = false;
    e.innerHTML = `<div class="art">${ic('list')}</div><h2>Comece sua lista</h2><div>Busque um filme, série ou desenho lá em cima. ${IN_CLAUDE ? 'Ele entra na lista com um toque.' : 'A capa e as informações vêm sozinhas.'}</div><div class="btns"><button type="button" class="btn primary" data-act="focus-search">${ic('search')}Buscar um título</button><button type="button" class="btn out" data-view="discover">${ic('compass')}Ver ideias</button></div>`;
  } else if (!a.length){
    e.hidden = false;
    const onlyQ = F.q && Object.keys(DEF).every(k => F[k] === DEF[k]);
    e.innerHTML = onlyQ ? `<div>“${esc(F.q)}” não está na sua lista. Escolha um resultado da busca pra adicionar.</div>`
      : `<h2>Nada por aqui</h2><div>Nenhum título bate com esses filtros${F.q ? ' e com a busca' : ''}.</div><div class="btns"><button type="button" class="btn out" data-act="clear-all">Limpar filtros</button></div>`;
  } else e.hidden = true;
}
function renderHistory(){
  const done = [...items.values()].filter(i => i.status === 'done').sort((a, b) => (b.watchedAt || b.updatedAt) - (a.watchedAt || a.updatedAt));
  const h = $('hist');
  if (!done.length){ h.innerHTML = `<div class="empty"><div class="art">${ic('clock')}</div><h2>Nada assistido ainda</h2><div>Quando você marcar algo como Assistido, ele aparece aqui com a data.</div></div>`; return; }
  const rated = done.filter(i => i.rating);
  const avg = rated.length ? (rated.reduce((s, i) => s + i.rating, 0) / rated.length).toFixed(1).replace('.', ',') : '–';
  const mins = done.filter(i => i.kind !== 'Série' && i.kind !== 'Anime' && i.runtime).reduce((s, i) => s + i.runtime, 0);
  const gc = {}; done.forEach(i => (i.genres || []).forEach(g => gc[g] = (gc[g] || 0) + (i.rating || 3)));
  const top = Object.entries(gc).sort((a, b) => b[1] - a[1])[0]?.[0] || '–';
  const yr = new Date().getFullYear(), inYear = done.filter(i => i.watchedAt && new Date(i.watchedAt).getFullYear() === yr).length;
  let html = inYear ? `<button type="button" class="promo wrap" data-act="wrapped"><span class="ico">${ic('spark')}</span><span><b>Sua retrospectiva ${yr} está pronta</b><span>${inYear} título${inYear > 1 ? 's' : ''} no ano. Gere a imagem e poste nos stories.</span></span>${ic('chev').replace('class="i"', 'class="i chev"')}</button>` : '';
  html += `<div class="stats"><div class="stat hl"><b>${done.length}</b><span>assistidos</span></div><div class="stat"><b>${!mins ? '–' : mins < 600 ? fmtRun(mins) : Math.round(mins / 60) + 'h'}</b><span>em filmes</span></div><div class="stat"><b>${avg}</b><span>nota média</span></div><div class="stat"><b style="font-size:1.3rem;padding:.3rem 0">${esc(top)}</b><span>seu gênero</span></div></div>`;
  const bs = betScore();
  if (bs.n) html += `<div class="betsum">${ic('target')}<span>Minhas apostas de nota: acertei <b>${bs.hit} de ${bs.n}</b>${bs.near ? ` e quase acertei mais ${bs.near}` : ''}.</span></div>`;
  let cur = '';
  const fmt = new Intl.DateTimeFormat('pt-BR', {month:'long', year:'numeric'});
  const groups = [];
  for (const it of done){
    const m = fmt.format(new Date(it.watchedAt || it.updatedAt));
    if (m !== cur){ groups.push({m, list:[]}); cur = m; }
    groups[groups.length - 1].list.push(it);
  }
  html += groups.map(g => `<div class="month">${esc(g.m[0].toUpperCase() + g.m.slice(1))}</div><div class="rows">${g.list.map(it => `<button type="button" class="rowi" data-open="${esc(it.id)}">${ph(it, {size:'w92'})}<div><b>${esc(it.title)}</b><span>${esc(it.kind)}${it.year ? ' · ' + esc(it.year) : ''}${it.note ? ' · “' + esc(it.note.slice(0, 60)) + (it.note.length > 60 ? '…' : '') + '”' : ''}</span></div>${it.rating ? mini(it.rating) : '<span class="stp">sem nota</span>'}</button>`).join('')}</div>`).join('');
  h.innerHTML = html;
}
$('hist').addEventListener('click', e => { if (e.target.closest('[data-act="wrapped"]')) openStory({kind:'wrap', year:new Date().getFullYear()}); });
function renderAll(){
  renderList(); if (typeof renderAccount === 'function') renderAccount();
  if (view === 'history') renderHistory();
  if (view === 'discover') markDiscover();
}
function setView(v){
  view = v; prefs.view = v; savePrefs();
  $$('nav button[data-view]').forEach(b => b.getAttribute('data-view') === v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  for (const s of ['list', 'discover', 'history']) $('v-' + s).hidden = s !== v;
  if (v === 'history') renderHistory();
  if (v === 'discover') loadDiscover();
  scrollTo({top:0});
}

/* ================= busca com autocompletar ================= */
let acOpts = [], acIdx = -1, acSeq = 0, acT = null, remote = [];
function hl(t, q){
  const i = norm(t).indexOf(norm(q));
  return i < 0 ? esc(t) : esc(t.slice(0, i)) + '<mark>' + esc(t.slice(i, i + q.length)) + '</mark>' + esc(t.slice(i + q.length));
}
function renderRecent(){
  const rec = (prefs.recent || []).slice(0, 6);
  if (!rec.length){ closeAc(); return; }
  acOpts = rec.map(t => ({type:'recent', title:t}));
  $('ac').innerHTML = `<h4>Buscas recentes<button type="button" class="clr" data-clear-recent>Limpar</button></h4>` + rec.map((t, n) => `<button type="button" class="opt recent" role="option" id="opt${n}" data-i="${n}" aria-selected="false" tabindex="-1"><div class="th">${ic('hist')}</div><div><b>${esc(t)}</b></div><em></em></button>`).join('');
  $('ac').hidden = false; $('q').setAttribute('aria-expanded', 'true'); acIdx = -1;
}
function remember(t){ t = String(t || '').trim(); if (!t) return; prefs.recent = [t, ...(prefs.recent || []).filter(x => norm(x) !== norm(t))].slice(0, 8); savePrefs(); }
function renderAc(){
  const q = $('q').value.trim();
  const ac = $('ac');
  if (!q){ document.activeElement === $('q') ? renderRecent() : closeAc(); return; }
  const nq = norm(q);
  const mine = [...items.values()].map(i => [i, fuzzy(i.title, q)]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).map(x => x[0]).slice(0, 4);
  const rem = remote.filter(r => !findByTmdb(r.tmdb)).slice(0, 7);
  acOpts = [...mine.map(it => ({type:'mine', it})), ...rem.map(it => ({type:'new', it})), {type:'manual', title:q}];
  let html = '', n = 0;
  const opt = (o, inner, cls = '') => `<button type="button" class="opt ${cls}" role="option" id="opt${n}" data-i="${n++}" aria-selected="false" tabindex="-1">${inner}</button>`;
  if (mine.length) html += '<h4>Na sua lista</h4>' + mine.map(it => opt(null, `<div class="th">${ph(it, {size:'w92'})}</div><div><b>${hl(it.title, q)}</b><span>${esc(it.kind)}${it.year ? ' · ' + esc(it.year) : ''}</span></div><em>${ST[it.status]}</em>`)).join('');
  if (rem.length) html += '<h4>Adicionar</h4>' + rem.map(it => opt(null, `<div class="th">${it.poster ? `<img src="${IMG}w92${esc(it.poster)}" alt="" loading="lazy">` : ph(it, {size:'w92'})}</div><div><b>${hl(it.title, q)}</b><span>${esc(it.kind)}${it.year ? ' · ' + esc(it.year) : ''}</span></div><em>${ic('plus').replace('class="i"', 'class="i" style="width:16px;height:16px"')}</em>`)).join('');
  else if (acLoading) html += '<div class="hint">Procurando títulos…</div>';
  else if (acErr) html += `<div class="hint">${esc(acErr)}</div>`;
  html += opt(null, `<div class="th">${ic('plus')}</div><div><b>Adicionar “${esc(q)}”</b><span>${IN_CLAUDE ? 'Escrever os detalhes você mesmo' : 'Sem capa, do seu jeito'}</span></div>`, 'manual');
  ac.innerHTML = html; ac.hidden = false; $('q').setAttribute('aria-expanded', 'true');
  acIdx = -1; ghost();
}
let acLoading = false, acErr = '';
function ghost(){
  const q = $('q').value, g = $('ghost');
  const first = acOpts.find(o => o.type !== 'manual');
  const t = first?.it.title || '';
  if (q && t && norm(t).startsWith(norm(q)) && t.length > q.length && document.activeElement === $('q')){
    g.innerHTML = `<i>${esc(q)}</i>${esc(t.slice(q.length))}`;
  } else g.innerHTML = '';
}
function closeAc(){ $('ac').hidden = true; $('q').setAttribute('aria-expanded', 'false'); $('q').removeAttribute('aria-activedescendant'); acIdx = -1; $('ghost').innerHTML = ''; }
function moveAc(d){
  const opts = $$('.opt', $('ac')); if (!opts.length) return;
  acIdx += d;
  if (acIdx >= opts.length) acIdx = -1; else if (acIdx < -1) acIdx = opts.length - 1;
  opts.forEach((o, i) => o.setAttribute('aria-selected', i === acIdx));
  if (acIdx >= 0){ opts[acIdx].scrollIntoView({block:'nearest'}); $('q').setAttribute('aria-activedescendant', opts[acIdx].id); }
  else $('q').removeAttribute('aria-activedescendant');
}
function chooseAc(i){
  const o = acOpts[i]; if (!o) return;
  if (o.type === 'recent'){ $('q').value = o.title; $('q').dispatchEvent(new Event('input')); return; }
  remember(o.type === 'manual' ? o.title : o.it.title);
  closeAc(); $('q').blur();
  if (o.type === 'mine'){ openDetail(o.it); }
  else if (o.type === 'new'){ openDetail(o.it); }
  else openDetail({title:o.title, kind:'Filme', year:'', manual:true});
  $('q').value = ''; F.q = ''; $('qClear').hidden = true; renderList();
}
$('q').addEventListener('input', () => {
  const q = $('q').value;
  F.q = q; $('qClear').hidden = !q; renderList();
  remote = []; acErr = ''; acLoading = false;
  clearTimeout(acT);
  if (q.trim().length >= 2 && getKey()){
    acLoading = true;
    const seq = ++acSeq;
    acT = setTimeout(async () => {
      try{
        const d = await tmdb('/search/multi', {query:q.trim(), include_adult:'false'});
        if (seq !== acSeq) return;
        remote = (d.results || []).filter(r => r.media_type === 'movie' || r.media_type === 'tv').map(r => fromTmdb(r));
        if (!remote.length && q.trim().length >= 5){
          const d2 = await tmdb('/search/multi', {query:q.trim().slice(0, -2), include_adult:'false'});
          if (seq !== acSeq) return;
          remote = (d2.results || []).filter(r => (r.media_type === 'movie' || r.media_type === 'tv') && fuzzy(r.title || r.name, q)).map(r => fromTmdb(r));
        }
      }catch(e){ if (seq === acSeq) acErr = tmdbErr(e); }
      if (seq === acSeq){ acLoading = false; renderAc(); }
    }, 250);
  } else if (q.trim().length >= 2 && !IN_CLAUDE && !getKey()) acErr = 'Cole sua chave do TMDB em Ajustes pra buscar com capa.';
  renderAc();
});
$('q').addEventListener('keydown', e => {
  if ($('ac').hidden) return;
  if (e.key === 'ArrowDown'){ e.preventDefault(); moveAc(1); }
  else if (e.key === 'ArrowUp'){ e.preventDefault(); moveAc(-1); }
  else if (e.key === 'Enter'){ e.preventDefault(); if (acIdx >= 0) chooseAc(acIdx); else { closeAc(); $('q').blur(); } }
  else if (e.key === 'Escape'){ closeAc(); }
  else if ((e.key === 'Tab' || e.key === 'ArrowRight') && $('ghost').textContent && $('q').selectionStart === $('q').value.length){
    const first = acOpts.find(o => o.type !== 'manual');
    if (first){ e.preventDefault(); $('q').value = first.it.title; F.q = first.it.title; renderList(); renderAc(); }
  }
});
$('q').addEventListener('focus', () => renderAc());
$('ac').addEventListener('mousedown', e => e.preventDefault());
$('ac').addEventListener('click', e => { if (e.target.closest('[data-clear-recent]')){ prefs.recent = []; savePrefs(); closeAc(); return; } const b = e.target.closest('.opt'); if (b) chooseAc(+b.dataset.i); });
document.addEventListener('click', e => { if (!e.target.closest('#sbox')) closeAc(); });
$('qClear').onclick = () => { $('q').value = ''; F.q = ''; $('qClear').hidden = true; closeAc(); renderList(); $('q').focus(); };

/* ================= detalhe ================= */
let cur = null, noteT = null;
function openDetail(obj){
  const existing = obj.id && items.has(obj.id) ? items.get(obj.id) : findByTmdb(obj.tmdb);
  cur = existing || {...obj};
  if (items.has(cur.id) && !cur.bet && !cur.rating && !cur.betRes && predict(cur)) put(cur, true);  // aposta antes de assistir
  drawDetail();
  if (!$('detail').open) $('detail').showModal();
  if (cur.tmdb && getKey()){
    const mine = cur;
    enrich(cur).then(x => {
      if (!x || cur !== mine) return;
      cur.genres = x.genres.length ? x.genres : cur.genres; cur.runtime = x.runtime; cur.seasons = x.seasons;
      if (x.episodes) cur.eps = x.episodes;
      if (x.tscore && !cur.tscore) cur.tscore = x.tscore;
      if (!cur.overview && x.overview) cur.overview = x.overview;
      cur._prov = x;
      if (items.has(cur.id)) put(cur, true);
      drawDetail(true);
    }).catch(() => {});
  }
}
function drawDetail(keepFocus){
  const it = cur, has = items.has(it.id);
  const metaBits = [it.year, it.kind, it.tmdb?.type === 'tv' ? (it.seasons ? `${it.seasons} temporada${it.seasons > 1 ? 's' : ''}` : '') : fmtRun(it.runtime), it.tmdb?.type === 'tv' && it.runtime ? `episódios de ${fmtRun(it.runtime)}` : ''].filter(Boolean);
  const p = it._prov;
  const mineP = p ? p.providers.filter(x => myProv().includes(x.provider_id)) : [];
  const prov = p ? (p.providers.length ? `<span>Onde assistir:</span>${[...mineP, ...p.providers.filter(x => !mineP.includes(x))].slice(0, 6).map(x => `<img src="${IMG}w92${esc(x.logo_path)}" alt="${esc(x.provider_name)}" title="${esc(x.provider_name)}"${mineP.includes(x) ? ' class="mine"' : ''}>`).join('')}${mineP.length ? '<span class="tagmine">Você assina</span>' : ''}` : `<span>${p.rentOnly ? 'No Brasil, só pra alugar ou comprar.' : 'Não está em streaming no Brasil agora.'}</span>`) : '';
  const editable = !it.tmdb;
  let html = `<div class="grab"></div>
  <div class="shead"><span class="meta">${has ? 'Na sua lista' : 'Adicionar à lista'}</span><button type="button" class="icon-btn" data-act="close" aria-label="Fechar">${ic('x')}</button></div>
  <div class="dtop">${ph(it, {size:'w342'})}<div>
    <h2>${esc(it.title)}</h2>
    <div class="meta">${esc(metaBits.join(' · '))}</div>
    ${(it.genres || []).length ? `<div class="tags">${it.genres.map(g => `<span>${esc(g)}</span>`).join('')}</div>` : ''}
    ${it.overview ? `<p class="syn" data-act="syn">${esc(it.overview)}</p>` : ''}
    ${prov ? `<div class="prov">${prov}</div>` : ''}
    ${!has && predict(it) ? `<div class="betline">${ic('target')}Aposto que você daria ${predict(it)}★</div>` : ''}
  </div></div>`;
  if (editable) html += `<div class="r3">
    <label class="fld">Título<input id="dTitle" value="${esc(it.title)}" maxlength="120"></label>
    <label class="fld">Tipo<select id="dKindSel">${KINDS.map(k => `<option ${k === it.kind ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
    <label class="fld">Ano<input id="dYear" inputmode="numeric" maxlength="4" value="${esc(it.year || '')}" placeholder="2024"></label></div>`;
  if (!has){
    html += `<div class="addrow">
      <button type="button" class="btn primary" data-add="want">${ic('plus')}Quero ver</button>
      <button type="button" class="btn tonal" data-add="done">${ic('check')}Já assisti</button>
      <button type="button" class="btn out wide" data-add="watching">${ic('eye')}Estou assistindo</button></div>`;
  } else {
    html += `<div class="seg" role="radiogroup" aria-label="Status">${Object.entries(ST).map(([k, l]) => `<button type="button" role="radio" aria-checked="${it.status === k}" data-st="${k}">${ic(ST_ICON[k])}${l}</button>`).join('')}</div>
    <div class="rate" role="group" aria-label="Sua nota">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-r="${n}" class="${n <= (it.rating || 0) ? 'on' : ''}" aria-label="${n} estrela${n > 1 ? 's' : ''}">${ic('star')}</button>`).join('')}<small>${it.rating ? RLBL[it.rating] : 'Toque pra dar nota'}</small></div>
    ${isSeries(it) && it.status === 'watching' ? progHTML(it) : ''}
    ${betHTML(it)}
    <div class="notebox"><label class="fld">Comentário<textarea id="dNote" maxlength="1000" placeholder="O que você achou?">${esc(it.note || '')}</textarea></label>
    <div class="noterow"><span class="saved" id="noteState">${it.note ? 'Comentário salvo' : ''}</span><button type="button" class="btn primary sm" data-act="save-note" id="noteSave" disabled>${ic('check')}Salvar comentário</button></div></div>
    <div class="dfoot">
      <div><button type="button" class="tbtn ${it.fav ? 'on' : ''}" data-act="fav" aria-pressed="${!!it.fav}">${ic('heart')}${it.fav ? 'Favorito' : 'Favoritar'}</button>
      <button type="button" class="tbtn" data-act="share">${ic('share')}Compartilhar</button></div>
      <button type="button" class="tbtn danger" data-act="del">${ic('trash')}Excluir</button>
    </div>
    <span class="saved">${it.watchedAt && it.status === 'done' ? 'Assistido em ' + new Date(it.watchedAt).toLocaleDateString('pt-BR') + ' · ' : ''}Status, nota e favorito salvam na hora</span>`;
  }
  const active = keepFocus && document.activeElement?.id;
  const oldTop = keepFocus && $('dBody').querySelector('.dtop');
  if (oldTop){
    // só atualiza a parte de informações, pra não perder um toque no meio
    const tmp = document.createElement('div'); tmp.innerHTML = html;
    oldTop.replaceWith(tmp.querySelector('.dtop'));
    return;
  }
  $('dBody').innerHTML = html;
  if (active && $(active)) $(active).focus();
}
function readEditable(){
  if (!$('dTitle')) return;
  cur.title = $('dTitle').value.trim() || cur.title;
  cur.kind = $('dKindSel').value;
  cur.year = $('dYear').value.replace(/\D/g, '').slice(0, 4);
}
$('detail').addEventListener('click', e => {
  const t = e.target;
  if (t === $('detail')){ $('detail').close(); return; }
  const add = t.closest('[data-add]');
  if (add){
    readEditable();
    if (!cur.title) return;
    const now = Date.now(), st = add.dataset.add;
    const {_prov, score, why, ai, manual, ...rest} = cur;
    const it = {...rest, tscore:rest.tscore || score || 0, id:newId(), status:st, rating:0, note:'', fav:false, createdAt:now, watchedAt:st === 'done' ? now : null};
    buzz(); it._prov = _prov; put(it); cur = it;
    if (st === 'done'){ drawDetail(); toast('Adicionado como assistido. Que tal dar uma nota?'); }
    else { $('detail').close(); toast(`“${it.title}” foi pra ${ST[st]}`, () => del(it.id)); }
    return;
  }
  const s = t.closest('[data-st]');
  if (s){ buzz(); cur.status = s.dataset.st; cur.watchedAt = cur.status === 'done' ? (cur.watchedAt || Date.now()) : null; put(cur); drawDetail(); return; }
  const r = t.closest('[data-r]');
  if (r){
    buzz(); const n = +r.dataset.r; cur.rating = cur.rating === n ? 0 : n;
    if (cur.rating && cur.status === 'want'){ cur.status = 'done'; cur.watchedAt = Date.now(); }
    let msg = '';
    if (cur.rating && cur.bet && !cur.betRes){
      const d = Math.abs(cur.rating - cur.bet);
      cur.betRes = d === 0 ? 'hit' : d === 1 ? 'near' : 'miss';
      msg = {hit:`Acertei! Eu tinha apostado ${cur.bet}★`, near:`Quase! Eu tinha apostado ${cur.bet}★`, miss:`Errei, apostei ${cur.bet}★. Tô aprendendo seu gosto.`}[cur.betRes];
    }
    put(cur); drawDetail(); if (msg) toast(msg); return;
  }
  const a = t.closest('[data-act]')?.dataset.act;
  if (a === 'ep+'){
    buzz(); cur.ep = (cur.ep || 0) + 1; cur.epLog = [...(cur.epLog || []), Date.now()].slice(-30);
    if (cur.eps && cur.ep >= cur.eps){ cur.ep = cur.eps; cur.status = 'done'; cur.watchedAt = Date.now(); put(cur); drawDetail(); toast(`Você terminou “${cur.title}”! Que tal dar uma nota?`); }
    else { put(cur); drawDetail(); }
    return;
  }
  if (a === 'ep-'){ cur.ep = Math.max(0, (cur.ep || 0) - 1); cur.epLog = (cur.epLog || []).slice(0, -1); put(cur); drawDetail(); return; }
  if (a === 'close') $('detail').close();
  if (a === 'save-note') saveNote();
  if (a === 'syn') t.closest('.syn').classList.toggle('open');
  if (a === 'fav'){ buzz(); cur.fav = !cur.fav; put(cur); drawDetail(); }
  if (a === 'del'){ const it = cur; $('detail').close(); del(it.id); toast(`“${it.title}” saiu da lista`, () => put(it)); }
  if (a === 'share') openStory({kind:'review', it:cur});
});
$('detail').addEventListener('input', e => {
  if (!items.has(cur?.id)) return;
  if (e.target.id === 'dNote'){
    const dirty = e.target.value.trim() !== (cur.note || '');
    $('noteSave').disabled = !dirty;
    $('noteState').textContent = dirty ? 'Não salvo' : (cur.note ? 'Comentário salvo' : '');
  }
  if (['dTitle', 'dYear'].includes(e.target.id)){ clearTimeout(noteT); noteT = setTimeout(() => { readEditable(); put(cur, true); }, 500); }
});
function saveNote(){
  if (!items.has(cur?.id) || !$('dNote')) return;
  cur.note = $('dNote').value.trim(); put(cur, true); buzz();
  const msg = cur.note ? 'Comentário salvo ✓' : 'Comentário apagado';
  $('detail').close();   // salva e volta pra tela anterior
  toast(msg);
}
$('detail').addEventListener('keydown', e => { if (e.target.id === 'dNote' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)){ e.preventDefault(); saveNote(); } });
$('detail').addEventListener('change', e => { if (e.target.id === 'dKindSel' && items.has(cur?.id)){ readEditable(); put(cur, true); } });
$('detail').addEventListener('close', () => {
  if (cur && items.has(cur.id) && $('dTitle')){ clearTimeout(noteT); readEditable(); put(cur, true); }
  if (cur && items.has(cur.id) && $('dNote')){
    const v = $('dNote').value.trim(), it = cur;
    if (v !== (it.note || '')) toast('Seu comentário não foi salvo', () => { it.note = v; put(it); toast('Comentário salvo ✓'); }, 'Salvar');
  }
  renderAll();
});
async function share(it){
  const text = `${it.kind === 'Filme' ? '🎬' : '📺'} ${it.title}${it.year ? ' (' + it.year + ')' : ''}\n${it.rating ? '★'.repeat(it.rating) + '☆'.repeat(5 - it.rating) + '\n' : ''}${it.note ? '“' + it.note + '”\n' : ''}— ${ST[it.status]}, no meu Assisti!${IN_CLAUDE ? '' : '\n' + location.href.split('#')[0].split('?')[0]}`;
  try{
    if (!IN_CLAUDE && navigator.share){ await navigator.share({text}); return; }
    await navigator.clipboard.writeText(text); toast('Copiado. É só colar no WhatsApp ou Instagram.');
  }catch(e){ if (e.name !== 'AbortError') toast('Não deu pra compartilhar neste navegador.'); }
}

/* ================= Escolha por mim ================= */
const PQ = [
  ['time', 'Quanto tempo você tem?', [['any', 'Tanto faz'], ['bed', 'Até eu dormir'], ['short', 'Até 40 min'], ['movie', 'Um filme'], ['long', 'Filme longo, 2h+'], ['binge', 'Maratona']]],
  ['who', 'Com quem?', [['solo', 'Só eu'], ['duo', 'A dois'], ['family', 'Com crianças']]],
  ['mood', 'Qual a vibe?', [['any', 'Tanto faz'], ['laugh', 'Rir'], ['tense', 'Tensão'], ['feel', 'Me emocionar'], ['adv', 'Aventura']]],
  ['src', 'De onde?', [['any', 'Tanto faz'], ['list', 'Da minha lista'], ['new', 'Algo novo']]]
];
const MOOD_G = {laugh:['Comédia', 'Animação', 'Família'], tense:['Suspense', 'Terror', 'Crime', 'Mistério'], feel:['Drama', 'Romance', 'História'], adv:['Ação', 'Aventura', 'Ficção científica', 'Fantasia']};
const MOOD_ID = {movie:{laugh:'35', tense:'53|27|80|9648', feel:'18|10749', adv:'28|12|878|14'}, tv:{laugh:'35', tense:'9648|80', feel:'18', adv:'10759|10765'}};
const ADULT = ['Terror', 'Suspense', 'Crime'];
const LBL = Object.fromEntries(PQ.map(([k, , o]) => [k, Object.fromEntries(o)]));
let seenPick = new Set(), lastPick = null;
const isSeries = it => it.tmdb ? it.tmdb.type === 'tv' : ['Série', 'Anime'].includes(it.kind);

function drawPickForm(){
  const c = prefs.pick;
  $('pBody').innerHTML = `<div class="grab"></div>
  <div class="shead"><h2>Escolha por mim</h2><button type="button" class="icon-btn" data-act="close" aria-label="Fechar">${ic('x')}</button></div>
  ${PQ.map(([k, label, opts]) => `<div class="q"><b>${label}</b><div class="chips" role="radiogroup" aria-label="${label}">${opts.map(([v, l]) => `<button type="button" class="chip" role="radio" data-k="${k}" data-v="${v}" aria-checked="${c[k] === v}">${l}</button>`).join('')}</div>${k === 'time' && c.time === 'bed' ? `<label class="bedrow">${ic('moon')}Vou dormir às <input type="time" id="bedT" value="${esc(prefs.bed || '23:30')}"><span id="bedInfo">${freeTxt(bedMins())}</span></label>` : ''}</div>`).join('')}
  <button type="button" class="btn hot" data-act="go">${ic('shuffle')}Escolher agora</button>`;
}
function scoreList(c){
  const pool = [...items.values()].filter(i => i.status === 'want' || (['binge', 'bed'].includes(c.time) && i.status === 'watching'));
  const av = c.time === 'bed' ? bedMins() : 0;
  const out = [];
  for (const it of pool){
    if (seenPick.has(it.id)) continue;
    let s = 1; const why = ['Da sua lista'];
    const ser = isSeries(it), g = it.genres || [];
    if (c.time === 'short'){ if (ser || (it.runtime && it.runtime <= 45)){ s += 2; why.push(ser ? 'Dá pra ver um episódio' : 'Curtinho'); } else if (it.runtime || !ser && it.kind === 'Filme') continue; }
    if (c.time === 'movie'){ if (ser) continue; if (it.runtime && it.runtime <= 115){ s += 2; why.push(`Dura ${fmtRun(it.runtime)}`); } else if (it.runtime > 130) continue; }
    if (c.time === 'long'){ if (ser) continue; if (it.runtime >= 120){ s += 2; why.push(`Dura ${fmtRun(it.runtime)}`); } else if (it.runtime) continue; }
    if (c.time === 'bed'){
      if (ser){ const n = Math.floor(av / (it.runtime || 45)); if (n < 1) continue; s += it.status === 'watching' ? 3 : 1; if (it.status === 'watching') why[0] = 'Você já começou'; why.push(n === 1 ? 'Cabe 1 episódio' : `Cabem ${Math.min(n, 9)} episódios`); }
      else if (!it.runtime) s -= 1;
      else if (it.runtime > av) continue;
      else { s += 2 + (it.runtime > av * .6 ? 1 : 0); why.push(`Acaba às ${endAt(it.runtime)}`); }
    }
    if (c.time === 'binge'){ if (!ser) continue; s += 2; why.push(it.status === 'watching' ? 'Você já começou' : 'Pra maratonar'); }
    if (c.mood !== 'any'){ const m = MOOD_G[c.mood]; if (g.some(x => m.includes(x))){ s += 3; why.push(g.find(x => m.includes(x))); } else if (g.length) s -= 1; }
    if (c.who === 'family'){ if (g.some(x => ADULT.includes(x))) continue; if (g.includes('Animação') || g.includes('Família') || it.kind === 'Desenho'){ s += 3; why.push('Bom pra crianças'); } else if (!g.length) s -= 0.5; }
    if (c.who === 'duo' && (g.includes('Romance') || g.includes('Comédia'))){ s += 1; why.push('Bom a dois'); }
    out.push({it, s:s + Math.random() * 1.5, why});
  }
  out.sort((a, b) => b.s - a.s);
  return out[0] || null;
}
function discoverFor(c){
  const av = c.time === 'bed' ? bedMins() : 0;
  const type = ['short', 'binge'].includes(c.time) || (c.time === 'bed' && av < 80) ? 'tv' : ['movie', 'long'].includes(c.time) ? 'movie' : c.time === 'bed' ? (Math.random() < .7 ? 'movie' : 'tv') : (Math.random() < .5 ? 'movie' : 'tv');
  const p = {sort_by:'popularity.desc', 'vote_average.gte':'7', 'vote_count.gte':'300', without_genres:type === 'tv' ? '10767,10763,10764' : ''};
  if (c.mood !== 'any') p.with_genres = MOOD_ID[type][c.mood];
  if (myProv().length){ p.watch_region = 'BR'; p.with_watch_providers = myProv().join('|'); }
  if (c.time === 'movie') p['with_runtime.lte'] = '115';
  if (c.time === 'long') p['with_runtime.gte'] = '120';
  if (c.time === 'bed'){ p['with_runtime.lte'] = String(type === 'movie' ? av : Math.min(av, 60)); p['with_runtime.gte'] = type === 'movie' ? '70' : '15'; }
  if (c.who === 'family'){
    if (type === 'movie'){ p.certification_country = 'BR'; p['certification.lte'] = '10'; }
    p.with_genres = p.with_genres ? p.with_genres : (type === 'tv' ? '10751|16|10762' : '10751|16');
    p.without_genres = [p.without_genres, '27,53,80'].filter(Boolean).join(',');
  }
  return [type, p];
}
async function pickNew(c){
  if (IN_CLAUDE){
    const task = `A pessoa quer UMA sugestão pra assistir agora. Tempo: ${c.time === 'bed' ? `até a hora de dormir, ${bedMins()} minutos (se for filme, precisa acabar antes; se for série, diga quantos episódios cabem)` : LBL.time[c.time]}. Com quem: ${LBL.who[c.who]}${c.who === 'family' ? ' (precisa ser adequado pra crianças)' : ''}. Vibe: ${LBL.mood[c.mood]}. Use o gosto da lista (notas altas e favoritos) como guia. Evite: ${[...seenPick].slice(-10).join(', ') || 'nada'}.`;
    const r = (await aiRecs(task, 1))[0];
    if (!r) return null;
    seenPick.add(r.title);
    return {it:r, why:['Algo novo', r.why].filter(Boolean), isNew:true};
  }
  const [type, p] = discoverFor(c);
  const first = await tmdb(`/discover/${type}`, {...p, page:1});
  const pages = Math.min(first.total_pages || 1, 10);
  const d = pages > 1 ? await tmdb(`/discover/${type}`, {...p, page:1 + Math.floor(Math.random() * pages)}) : first;
  const cand = shuffle((d.results || []).map(r => fromTmdb(r, type))).filter(r => !inList(r) && !seenPick.has('t' + r.tmdb.id));
  const r = cand[0]; if (!r) return null;
  seenPick.add('t' + r.tmdb.id);
  const why = ['Algo novo'];
  if (r.score) why.push(`Nota ${r.score.toFixed(1).replace('.', ',')} no TMDB`);
  if (c.mood !== 'any'){ const m = r.genres.find(x => MOOD_G[c.mood].includes(x)); if (m) why.push(m); }
  if (c.who === 'family') why.push('Bom pra crianças');
  if (myProv().length || c.time === 'bed'){
    try{
      const x = await enrich(r); r.runtime = x?.runtime || r.runtime;
      if (c.time === 'bed' && r.runtime){ const av = bedMins(); if (type === 'movie') why.push(`Acaba às ${endAt(r.runtime)}`); else { const n = Math.floor(av / r.runtime); if (n) why.push(n === 1 ? 'Cabe 1 episódio' : `Cabem ${Math.min(n, 9)} episódios`); } }
      if (myProv().length){ const m = x?.providers.find(p => myProv().includes(p.provider_id)); why.push(m ? 'Na ' + m.provider_name : 'Nos seus streamings'); }
    }
    catch(e){ if (myProv().length) why.push('Nos seus streamings'); }
  }
  return {it:r, why, isNew:true};
}
async function doPick(){
  const c = prefs.pick;
  if (c.time === 'bed' && bedMins() < 20){
    $('pBody').innerHTML = `<div class="grab"></div><div class="shead"><h2>Hora de dormir</h2><button type="button" class="icon-btn" data-act="close" aria-label="Fechar">${ic('x')}</button></div>
    <p class="meta" style="margin:0">Pelo horário que você marcou (${esc(prefs.bed || '23:30')}), não dá tempo de ver nada. Mude o horário ou escolha outro tempo.</p>
    <div class="addrow"><button type="button" class="btn out wide" data-act="edit">Mudar escolhas</button></div>`;
    return;
  }
  $('pBody').innerHTML = `<div class="grab"></div><div class="loading"><span class="spin"></span>Escolhendo…</div>`;
  let res = null, err = '';
  if (c.time !== 'any' && c.src !== 'new') await fillRuntimes();
  try{
    if (c.src !== 'new'){ res = scoreList(c); if (res) seenPick.add(res.it.id); }
    if (!res && c.src !== 'list'){
      if (IN_CLAUDE || getKey()) res = await pickNew(c);
      else err = 'Pra sugerir algo novo, cole sua chave do TMDB em Ajustes.';
    }
  }catch(e){ err = IN_CLAUDE ? aiErr(e) : tmdbErr(e); }
  lastPick = res;
  if (!res){
    const listEmpty = ![...items.values()].some(i => i.status === 'want');
    $('pBody').innerHTML = `<div class="grab"></div><div class="shead"><h2>Hmm…</h2><button type="button" class="icon-btn" data-act="close" aria-label="Fechar">${ic('x')}</button></div>
    <p class="meta" style="margin:0">${esc(err || (c.src === 'list' ? (listEmpty ? 'Sua lista “Quero ver” está vazia.' : 'Nada na sua lista combina com essas escolhas.') : 'Não achei nada com essas escolhas.'))}${seenPick.size && !err ? ' Já mostrei todas as opções que combinam.' : ''}</p>
    <div class="addrow"><button type="button" class="btn out" data-act="edit">Mudar escolhas</button><button type="button" class="btn dark" data-act="reset">Começar de novo</button></div>`;
    return;
  }
  const it = res.it;
  const meta = [it.year, it.kind, isSeries(it) ? '' : fmtRun(it.runtime)].filter(Boolean).join(' · ');
  $('pBody').innerHTML = `<div class="grab"></div>
  <div class="shead"><span class="meta">Hoje é dia de…</span><button type="button" class="icon-btn" data-act="close" aria-label="Fechar">${ic('x')}</button></div>
  <div class="result">${ph(it)}<div><h3>${esc(it.title)}</h3><div class="meta">${esc(meta)}</div>
    <div class="why">${res.why.filter(Boolean).map(w => `<span>${esc(w)}</span>`).join('')}</div>
    ${(() => { const b = it.bet && !it.rating ? it.bet : predict(it); return b ? `<div class="betline">${ic('target')}Aposto que você vai dar ${b}★</div>` : ''; })()}
    ${it.overview ? `<p class="syn">${esc(it.overview)}</p>` : ''}</div></div>
  <div class="addrow">
    ${res.isNew ? `<button type="button" class="btn hot" data-act="save-new">${ic('plus')}Salvar em Quero ver</button>` : `<button type="button" class="btn hot" data-act="start">${ic('eye')}Vou ver agora</button>`}
    <button type="button" class="btn out" data-act="again">${ic('shuffle')}Outra opção</button>
    <button type="button" class="btn out wide" data-act="edit">Mudar escolhas</button>
  </div>`;
}
// títulos adicionados pela busca ainda não têm duração; busca antes de filtrar por tempo
async function fillRuntimes(){
  if (IN_CLAUDE || !getKey()) return;
  const need = [...items.values()].filter(i => ['want', 'watching'].includes(i.status) && i.tmdb && !i.runtime).slice(0, 24);
  for (let k = 0; k < need.length; k += 6) await Promise.all(need.slice(k, k + 6).map(i => enrich(i).then(x => {
    if (!x) return; i.runtime = x.runtime || i.runtime; if (x.genres.length) i.genres = x.genres; if (x.episodes) i.eps = x.episodes; if (x.tscore && !i.tscore) i.tscore = x.tscore; put(i, true);
  }).catch(() => {})));
}
$('pick').addEventListener('input', e => { if (e.target.id === 'bedT' && e.target.value){ prefs.bed = e.target.value; savePrefs(); $('bedInfo').textContent = freeTxt(bedMins()); } });
function openPick(){ seenPick = new Set(); drawPickForm(); if (!$('pick').open) $('pick').showModal(); }
$('pick').addEventListener('click', e => {
  if (e.target.closest('[data-act="go"],[data-act="again"]')) buzz();
  if (e.target === $('pick')){ $('pick').close(); return; }
  const chip = e.target.closest('.chip');
  if (chip){
    prefs.pick[chip.dataset.k] = chip.dataset.v; savePrefs();
    if (chip.dataset.k === 'time'){ const y = $('pBody').scrollTop; drawPickForm(); $('pBody').scrollTop = y; $('pBody').querySelector(`.chip[data-k="time"][data-v="${chip.dataset.v}"]`)?.focus(); }
    else $$(`.chip[data-k="${chip.dataset.k}"]`, $('pBody')).forEach(x => x.setAttribute('aria-checked', x === chip));
    return;
  }
  const a = e.target.closest('[data-act]')?.dataset.act;
  if (a === 'close') $('pick').close();
  if (a === 'go' || a === 'again') doPick();
  if (a === 'edit') drawPickForm();
  if (a === 'reset'){ seenPick = new Set(); drawPickForm(); }
  if (a === 'start' && lastPick){ const it = lastPick.it; it.status = 'watching'; put(it); $('pick').close(); toast(`Bom programa! “${it.title}” foi pra Assistindo`); }
  if (a === 'save-new' && lastPick){
    const now = Date.now(); const {why, ai, score, ...r} = lastPick.it;
    put({...r, tscore:score || 0, id:newId(), status:'want', rating:0, note:'', fav:false, createdAt:now, watchedAt:null});
    $('pick').close(); toast(`“${r.title}” foi pra Quero ver`);
  }
});

/* ================= Descobrir ================= */
let discState = {kind:null, data:null, loading:false, err:''};
const tile = (it, i, shelf) => `<button type="button" class="card" data-disc="${shelf}:${i}">${ph(it, {badge:inList(it) ? `<span class="badge">${ic('check')}Na lista</span>` : ''})}<div class="ct">${esc(it.title)}</div><div class="cm">${esc(it.year || '')}${it.score ? mini(it.score.toFixed(1).replace('.', ',')) : ''}${it.why ? esc(it.why) : ''}</div></button>`;
const planPromo = () => `<button type="button" class="promo plan" data-act="plan"><span class="ico">${ic('wallet')}</span><span><b>Qual streaming assinar este mês?</b><span>Monto um rodízio pela sua lista “Quero ver” e mostro quanto você economiza.</span></span>${ic('chev').replace('class="i"', 'class="i chev"')}</button>`;
function markDiscover(){ if (discState.data) drawDiscover(); }
function drawDiscover(){
  const d = $('disc'), s = discState;
  if (s.loading){ d.innerHTML = '<div class="loading"><span class="spin"></span>Procurando boas ideias…</div>'; return; }
  if (s.err){ d.innerHTML = (IN_CLAUDE || !getKey() ? '' : planPromo()) + (IN_CLAUDE ? '' : `<button type="button" class="promo match" data-act="compat"><span class="ico">${ic('heart')}</span><span><b>Combina comigo?</b><span>Mande um link e descubra a compatibilidade de gosto com quem você quiser.</span></span></button>`) + `<div class="note">${esc(s.err)}</div>`; return; }
  if (!s.data){
    d.innerHTML = IN_CLAUDE
      ? `<div class="note"><b>Sugestões feitas pelo Claude.</b> Ele olha suas notas, favoritos e comentários e traz títulos que você ainda não tem. Cada pedido usa um pouco do seu limite do Claude.<div class="btns" style="justify-content:flex-start"><button type="button" class="btn dark" data-act="gen">${ic('spark')}Gerar sugestões</button></div></div>`
      : '';
    return;
  }
  const promo = IN_CLAUDE ? '' : planPromo() + `<button type="button" class="promo match" data-act="compat"><span class="ico">${ic('heart')}</span><span><b>Combina comigo?</b><span>Mande um link e descubra a compatibilidade de gosto com quem você quiser.</span></span>${ic('chev').replace('class="i"', 'class="i chev"')}</button>`;
  d.innerHTML = promo + s.data.map((sh, si) => sh.list.length ? `<div class="shelf"><h2>${esc(sh.title)}${sh.sub ? `<small>${esc(sh.sub)}</small>` : ''}</h2><div class="hs">${sh.list.map((it, i) => tile(it, i, si)).join('')}</div></div>` : '').join('')
    + (IN_CLAUDE ? `<div class="btns" style="justify-content:flex-start"><button type="button" class="btn out" data-act="gen">${ic('spark')}Gerar outras</button></div>` : '');
  if (!s.data.some(x => x.list.length)) d.innerHTML = promo + '<div class="note">Não achei nada novo com esse filtro. Tente outro tipo.</div>';
}
async function loadDiscover(force){
  const kind = $('dKind').value;
  if (!force && discState.data && discState.kind === kind) return drawDiscover();
  if (IN_CLAUDE && !force){ discState = {kind, data:null, loading:false, err:''}; $('discSub').textContent = 'Ideias novas a partir do que você curte.'; return drawDiscover(); }
  if (!IN_CLAUDE && !getKey()){ discState = {kind, data:null, loading:false, err:'Pra descobrir títulos, cole sua chave gratuita do TMDB em Ajustes.'}; return drawDiscover(); }
  discState = {kind, data:null, loading:true, err:''}; drawDiscover();
  try{
    let shelves = [];
    if (IN_CLAUDE){
      const recs = await aiRecs(`Recomende 8 títulos que combinem com o gosto da pessoa (notas altas e favoritos pesam mais).${kind ? ' Todos do tipo ' + kind + '.' : ''}`, 8);
      shelves = [{title:'Pra você', list:recs}];
    } else {
      const fit = r => (!kind || r.kind === kind) && !r.adult;
      const loved = shuffle([...items.values()].filter(i => i.tmdb && (i.rating >= 4 || i.fav))).slice(0, 4);
      const recLists = await Promise.all(loved.map(s => tmdb(`/${s.tmdb.type}/${s.tmdb.id}/recommendations`).then(d => ({s, list:(d.results || []).map(r => fromTmdb(r, s.tmdb.type)).filter(r => fit(r) && !inList(r)).slice(0, 12)})).catch(() => ({s, list:[]}))));
      recLists.filter(x => x.list.length).slice(0, 2).forEach(x => shelves.push({title:'Porque você curtiu', sub:x.s.title, list:x.list}));
      if (myProv().length){
        const pt = kind === 'Série' || kind === 'Anime' ? 'tv' : kind === 'Filme' || kind === 'Documentário' ? 'movie' : (Math.random() < .5 ? 'movie' : 'tv');
        const extra2 = kind === 'Anime' ? {with_genres:'16', with_original_language:'ja'} : kind === 'Desenho' ? {with_genres:'16'} : kind === 'Documentário' ? {with_genres:'99'} : {};
        const pd = await tmdb(`/discover/${pt}`, {watch_region:'BR', with_watch_providers:myProv().join('|'), sort_by:'popularity.desc', 'vote_count.gte':'200', ...extra2, page:1 + Math.floor(Math.random() * 3)});
        shelves.push({title:'Nos seus streamings', list:(pd.results || []).map(r => fromTmdb(r, pt)).filter(r => fit(r) && !inList(r)).slice(0, 16)});
      }
      const tType = kind === 'Filme' || kind === 'Documentário' ? 'movie' : kind === 'Série' || kind === 'Anime' ? 'tv' : 'all';
      const tr = await tmdb(`/trending/${tType}/week`);
      shelves.push({title:'Em alta essa semana', list:(tr.results || []).filter(r => r.media_type !== 'person' && (r.vote_count || 0) >= 30 && (r.vote_average || 0) >= 6 && !/premiere|making of|behind the scenes/i.test(r.title || r.name || '')).map(r => fromTmdb(r, r.media_type || tType)).filter(fit).slice(0, 16)});
      const [dt, dp] = discoverFor({time:'any', who:'solo', mood:'any'});
      const t2 = kind ? ({Filme:'movie', Documentário:'movie', Série:'tv', Anime:'tv', Desenho:dt}[kind]) : dt;
      const extra = kind === 'Anime' ? {with_genres:'16', with_original_language:'ja'} : kind === 'Desenho' ? {with_genres:'16'} : kind === 'Documentário' ? {with_genres:'99'} : {};
      const top = await tmdb(`/discover/${t2}`, {...dp, ...extra, without_genres:kind === 'Filme' || kind === 'Série' ? '16,99' : dp.without_genres, sort_by:'vote_average.desc', 'vote_count.gte':'2000', page:1 + Math.floor(Math.random() * 3)});
      shelves.push({title:'Clássicos bem avaliados', list:shuffle((top.results || []).map(r => fromTmdb(r, t2))).filter(r => fit(r) && !inList(r)).slice(0, 14)});
      if (!loved.length) $('discSub').textContent = 'Dê nota 4 ou 5 pra alguns títulos e aparecem sugestões só pra você.';
      else $('discSub').textContent = 'Ideias novas a partir do que você curte.';
    }
    discState = {kind, data:shelves, loading:false, err:''};
  }catch(e){ discState = {kind, data:null, loading:false, err:IN_CLAUDE ? aiErr(e) : tmdbErr(e)}; }
  drawDiscover();
}
$('dKind').onchange = () => loadDiscover(!IN_CLAUDE);
$('disc').addEventListener('click', e => {
  if (e.target.closest('[data-act="gen"]')) return loadDiscover(true);
  if (e.target.closest('[data-act="compat"]')) return askLink();
  if (e.target.closest('[data-act="plan"]')) return openPlan();
  const b = e.target.closest('[data-disc]'); if (!b) return;
  const [si, i] = b.dataset.disc.split(':').map(Number);
  openDetail(discState.data[si].list[i]);
});

/* ================= transição do pôster ================= */
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function openFrom(el, obj){
  const p = el?.querySelector('.ph');
  if (!document.startViewTransition || calm() || !p || $('detail').open){ openDetail(obj); return; }
  p.style.viewTransitionName = 'poster';
  let dp = null;
  const vt = document.startViewTransition(() => { p.style.viewTransitionName = ''; openDetail(obj); dp = $('dBody').querySelector('.dtop .ph'); if (dp) dp.style.viewTransitionName = 'poster'; });
  vt.finished.finally(() => { if (dp) dp.style.viewTransitionName = ''; p.style.viewTransitionName = ''; });
}

/* ================= segurar o card: ações rápidas ================= */
let lpT = null, lpStart = null, suppressClick = false, qItem = null;
function openQuick(it){
  qItem = it; buzz(18);
  $('qBody').innerHTML = `<div class="grab"></div><div class="qhead">${ph(it, {size:'w92'})}<div><b>${esc(it.title)}</b><div class="meta">${esc(it.kind)}${it.year ? ' · ' + esc(it.year) : ''}</div></div></div>
  <div class="qlist">
    ${Object.entries(ST).map(([k, l]) => `<button type="button" data-q="st:${k}" aria-current="${it.status === k}">${ic(ST_ICON[k])}${it.status === k ? l + ' (agora)' : 'Marcar como ' + l.toLowerCase()}</button>`).join('')}
    <button type="button" data-q="fav">${ic('heart')}${it.fav ? 'Tirar dos favoritos' : 'Favoritar'}</button>
    <button type="button" data-q="open">${ic('star')}Dar nota e comentar</button>
    <button type="button" data-q="share">${ic('share')}Compartilhar</button>
    <button type="button" class="danger" data-q="del">${ic('trash')}Excluir</button>
  </div>`;
  $('quick').showModal();
}
$('quick').addEventListener('click', e => {
  if (e.target === $('quick')) return $('quick').close();
  const q = e.target.closest('[data-q]')?.dataset.q; if (!q || !qItem) return;
  const it = qItem; $('quick').close();
  if (q.startsWith('st:')){ const st = q.slice(3); if (it.status !== st){ it.status = st; it.watchedAt = st === 'done' ? (it.watchedAt || Date.now()) : null; buzz(); put(it); toast(`“${it.title}” agora está em ${ST[st]}`); } }
  if (q === 'fav'){ it.fav = !it.fav; buzz(); put(it); toast(it.fav ? 'Adicionado aos favoritos' : 'Saiu dos favoritos'); }
  if (q === 'open') openDetail(it);
  if (q === 'share') openStory({kind:'review', it});
  if (q === 'del'){ buzz(); del(it.id); toast(`“${it.title}” saiu da lista`, () => put(it)); }
});
document.addEventListener('pointerdown', e => {
  const c = e.target.closest('[data-open]'); if (!c || e.button > 0) return;
  lpStart = [e.clientX, e.clientY]; c.classList.add('press');
  clearTimeout(lpT);
  lpT = setTimeout(() => { c.classList.remove('press'); suppressClick = true; const it = items.get(c.dataset.open); if (it) openQuick(it); setTimeout(() => suppressClick = false, 700); }, 480);
});
const lpCancel = () => { clearTimeout(lpT); $$('.press').forEach(x => x.classList.remove('press')); };
document.addEventListener('pointerup', lpCancel);
document.addEventListener('pointercancel', lpCancel);
document.addEventListener('pointermove', e => { if (lpStart && Math.hypot(e.clientX - lpStart[0], e.clientY - lpStart[1]) > 10) lpCancel(); });
document.addEventListener('contextmenu', e => { const c = e.target.closest('[data-open]'); if (!c) return; e.preventDefault(); lpCancel(); const it = items.get(c.dataset.open); if (it && !$('quick').open) openQuick(it); });

/* ================= arrastar a janela pra baixo pra fechar ================= */
for (const d of $$('dialog')){
  let y0 = null, dy = 0;
  d.addEventListener('touchstart', e => { if (innerWidth >= 700 || d.scrollTop > 0 || e.target.closest('textarea,input,select,.hs,.chips')) { y0 = null; return; } y0 = e.touches[0].clientY; dy = 0; d.classList.add('dragging'); d.classList.remove('snap'); }, {passive:true});
  d.addEventListener('touchmove', e => { if (y0 === null) return; dy = Math.max(0, e.touches[0].clientY - y0); if (dy > 0) d.style.transform = `translateY(${dy}px)`; }, {passive:true});
  d.addEventListener('touchend', () => {
    if (y0 === null) return; d.classList.remove('dragging'); y0 = null;
    if (dy > 110){ d.close(); d.style.transform = ''; }
    else { d.classList.add('snap'); d.style.transform = ''; }
  });
}

/* ================= aviso sem internet ================= */
const netUI = () => { $('net').hidden = navigator.onLine || IN_CLAUDE; };
addEventListener('hashchange', checkHash);
addEventListener('online', () => { netUI(); toast('Internet de volta'); if (view === 'discover' && !discState.data) loadDiscover(); });
addEventListener('offline', netUI);
netUI();

/* ================= card pros stories (imagem 9:16) ================= */
const CW = 1080, CH = 1920;
const appUrl = () => IN_CLAUDE ? '' : (location.origin + location.pathname).replace(/index\.html$/, '');
function loadImg(src){ return new Promise(res => { if (!src) return res(null); const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }); }
function rr(ctx, x, y, w, h, r){ ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function wrapText(ctx, text, x, y, maxW, lh, maxLines){
  const words = String(text).split(/\s+/); let line = '', n = 0;
  for (let i = 0; i < words.length; i++){
    const test = line ? line + ' ' + words[i] : words[i];
    if (ctx.measureText(test).width > maxW && line){
      n++; if (n === maxLines){ ctx.fillText(line.replace(/\s*\S*$/, '') + '…', x, y); return y + lh; }
      ctx.fillText(line, x, y); y += lh; line = words[i];
    } else line = test;
  }
  if (line){ ctx.fillText(line, x, y); y += lh; }
  return y;
}
function posterBox(ctx, it, img, x, y, w, h, r){
  ctx.save(); rr(ctx, x, y, w, h, r); ctx.clip();
  if (img){ const s = Math.max(w / img.width, h / img.height); ctx.drawImage(img, x + (w - img.width * s) / 2, y + (h - img.height * s) / 2, img.width * s, img.height * s); }
  else {
    const [a, b] = PAL[hash(norm(it.title)) % PAL.length]; const g = ctx.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, a); g.addColorStop(1, b);
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#fff'; ctx.font = `800 ${Math.round(w / 8)}px Figtree, system-ui, sans-serif`; ctx.textBaseline = 'alphabetic';
    wrapText(ctx, it.title, x + w * .08, y + h - w * .5, w * .84, w / 7, 3);
  }
  ctx.restore();
}
function bgFor(ctx, base){
  const g = ctx.createLinearGradient(0, 0, CW, CH); g.addColorStop(0, base[0]); g.addColorStop(1, base[1]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, CW, CH);
  ctx.globalAlpha = .12; ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(CW * .95, CH * .08, 340, 0, 7); ctx.fill(); ctx.beginPath(); ctx.arc(CW * .05, CH * .92, 260, 0, 7); ctx.fill();
  ctx.globalAlpha = 1;
}
function brandFooter(ctx){
  ctx.fillStyle = '#ff6250'; rr(ctx, 80, CH - 190, 64, 46, 12); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(104, CH - 178); ctx.lineTo(104, CH - 156); ctx.lineTo(124, CH - 167); ctx.fill();
  ctx.font = '800 46px Figtree, system-ui, sans-serif'; ctx.fillText('Assisti!', 162, CH - 150);
  const u = appUrl().replace(/^https?:\/\//, '').replace(/\/$/, '');
  if (u){ ctx.font = '500 32px Figtree, system-ui, sans-serif'; ctx.globalAlpha = .8; ctx.fillText(u, 80, CH - 90); ctx.globalAlpha = 1; }
}
async function drawReview(it, withImg){
  const c = document.createElement('canvas'); c.width = CW; c.height = CH; const ctx = c.getContext('2d');
  bgFor(ctx, ['#0c7c76', '#062a29']);
  const img = withImg && it.poster && !IN_CLAUDE ? await loadImg(IMG + 'w780' + it.poster) : null;
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 60; ctx.shadowOffsetY = 24; ctx.fillStyle = '#000'; rr(ctx, 200, 200, 680, 1020, 36); ctx.fill(); ctx.restore();
  posterBox(ctx, it, img, 200, 200, 680, 1020, 36);
  ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.font = '800 76px Figtree, system-ui, sans-serif';
  let y = wrapText(ctx, it.title, 80, 1340, CW - 160, 84, 2);
  ctx.font = '500 38px Figtree, system-ui, sans-serif'; ctx.globalAlpha = .8;
  ctx.fillText([it.year, it.kind, ST[it.status]].filter(Boolean).join('  ·  '), 80, y + 4); ctx.globalAlpha = 1; y += 80;
  if (it.rating){ ctx.font = '64px system-ui, sans-serif'; ctx.fillStyle = '#f5c04a'; ctx.fillText('★'.repeat(it.rating), 80, y + 20); ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.fillText('★'.repeat(5 - it.rating), 80 + ctx.measureText('★'.repeat(it.rating)).width, y + 20); ctx.fillStyle = '#fff'; y += 90; }
  if (it.note){ ctx.font = 'italic 500 40px Figtree, system-ui, sans-serif'; wrapText(ctx, '“' + it.note + '”', 80, y + 10, CW - 160, 54, 3); }
  brandFooter(ctx);
  return c;
}
async function drawPlanImg(P, withImg){
  const c = document.createElement('canvas'); c.width = CW; c.height = CH; const ctx = c.getContext('2d');
  bgFor(ctx, ['#0c7c76', '#062a29']);
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  ctx.font = '600 44px Figtree, system-ui, sans-serif'; ctx.globalAlpha = .85; ctx.fillText('Meu rodízio de streaming', 80, 200); ctx.globalAlpha = 1;
  if (P.months.length > 1){
    ctx.font = '800 132px Figtree, system-ui, sans-serif'; ctx.fillText(money(P.save), 72, 350);
    ctx.font = '500 42px Figtree, system-ui, sans-serif'; ctx.globalAlpha = .85; ctx.fillText('de economia, assinando um por mês', 80, 420); ctx.globalAlpha = 1;
  } else { ctx.font = '800 100px Figtree, system-ui, sans-serif'; ctx.fillText('Só preciso de um', 72, 340); }
  const logos = await Promise.all(P.months.map(m => withImg && m.p.logo ? loadImg(IMG + 'w154' + m.p.logo) : null));
  let y = 520;
  P.months.slice(0, 6).forEach((m, i) => {
    ctx.fillStyle = 'rgba(255,255,255,.13)'; rr(ctx, 80, y, CW - 160, 170, 30); ctx.fill();
    if (logos[i]){ ctx.save(); rr(ctx, 110, y + 25, 120, 120, 24); ctx.clip(); ctx.drawImage(logos[i], 110, y + 25, 120, 120); ctx.restore(); }
    else { ctx.fillStyle = 'rgba(255,255,255,.2)'; rr(ctx, 110, y + 25, 120, 120, 24); ctx.fill(); }
    ctx.fillStyle = '#fff'; ctx.font = '700 30px Figtree, system-ui, sans-serif'; ctx.globalAlpha = .75;
    ctx.fillText(MESES[(P.start + i) % 12].toUpperCase(), 270, y + 62); ctx.globalAlpha = 1;
    ctx.font = '800 50px Figtree, system-ui, sans-serif'; ctx.fillText(m.p.name.length > 22 ? m.p.name.slice(0, 21) + '…' : m.p.name, 270, y + 120);
    ctx.textAlign = 'right'; ctx.font = '700 40px Figtree, system-ui, sans-serif'; ctx.fillText(`${m.list.length} título${m.list.length > 1 ? 's' : ''}`, CW - 115, y + 105); ctx.textAlign = 'left';
    y += 195;
  });
  brandFooter(ctx);
  return c;
}
async function drawWrapped(year){
  const done = [...items.values()].filter(i => i.status === 'done' && i.watchedAt && new Date(i.watchedAt).getFullYear() === year);
  const c = document.createElement('canvas'); c.width = CW; c.height = CH; const ctx = c.getContext('2d');
  bgFor(ctx, ['#ff6250', '#7a1f12']);
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'alphabetic';
  ctx.font = '600 44px Figtree, system-ui, sans-serif'; ctx.globalAlpha = .85; ctx.fillText('Minha retrospectiva', 80, 190); ctx.globalAlpha = 1;
  ctx.font = '800 170px Figtree, system-ui, sans-serif'; ctx.fillText(String(year), 72, 360);
  const mins = done.filter(i => !isSeries(i) && i.runtime).reduce((s, i) => s + i.runtime, 0);
  const rated = done.filter(i => i.rating);
  const avg = rated.length ? (rated.reduce((s, i) => s + i.rating, 0) / rated.length).toFixed(1).replace('.', ',') : '–';
  const gc = {}; done.forEach(i => (i.genres || []).forEach(g => gc[g] = (gc[g] || 0) + 1));
  const topG = Object.entries(gc).sort((a, b) => b[1] - a[1])[0]?.[0] || '–';
  const mc = {}; done.forEach(i => { const m = new Date(i.watchedAt).getMonth(); mc[m] = (mc[m] || 0) + 1; });
  const topM = Object.entries(mc).sort((a, b) => b[1] - a[1])[0];
  const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const box = (x, y, w, big, small) => { ctx.fillStyle = 'rgba(255,255,255,.14)'; rr(ctx, x, y, w, 210, 28); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = `800 ${big.length > 8 ? 52 : 92}px Figtree, system-ui, sans-serif`; ctx.fillText(big, x + 36, y + (big.length > 8 ? 110 : 125)); ctx.font = '500 34px Figtree, system-ui, sans-serif'; ctx.globalAlpha = .85; ctx.fillText(small, x + 36, y + 175); ctx.globalAlpha = 1; };
  box(80, 430, 445, String(done.length), done.length === 1 ? 'título assistido' : 'títulos assistidos');
  box(555, 430, 445, mins ? Math.round(mins / 60) + 'h' : '–', 'de filme');
  box(80, 670, 445, avg, 'nota média');
  box(555, 670, 445, topG, 'gênero do ano');
  ctx.fillStyle = '#fff'; ctx.font = '700 44px Figtree, system-ui, sans-serif'; ctx.fillText('Meus favoritos do ano', 80, 990);
  const top = [...done].sort((a, b) => (b.rating || 0) - (a.rating || 0) || (b.fav ? 1 : 0) - (a.fav ? 1 : 0)).slice(0, 3);
  const imgs = await Promise.all(top.map(t => t.poster && !IN_CLAUDE ? loadImg(IMG + 'w342' + t.poster) : null));
  top.forEach((t, i) => posterBox(ctx, t, imgs[i], 80 + i * 320, 1030, 280, 420, 22));
  if (topM){ ctx.font = '500 38px Figtree, system-ui, sans-serif'; ctx.fillStyle = '#fff'; ctx.fillText(`Mês mais cinéfilo: ${MES[topM[0]]} (${topM[1]})`, 80, 1540); }
  brandFooter(ctx);
  return c;
}
let storyState = null;
async function renderStory(){
  const s = storyState;
  $('stBody').innerHTML = `<div class="grab"></div><div class="shead"><h2>${s.kind === 'wrap' ? 'Sua retrospectiva' : 'Compartilhar'}</h2><button type="button" class="icon-btn" data-act="close" aria-label="Fechar">${ic('x')}</button></div><div class="loading"><span class="spin"></span>Montando a imagem…</div>`;
  const draw = img => s.kind === 'wrap' ? drawWrapped(s.year) : s.kind === 'plan' ? drawPlanImg(s.plan, img) : drawReview(s.it, img);
  let canvas = await draw(true), url;
  try{ url = canvas.toDataURL('image/png'); }
  catch(e){ canvas = await draw(false); url = canvas.toDataURL('image/png'); }
  s.canvas = canvas;
  $('stBody').innerHTML = `<div class="grab"></div><div class="shead"><h2>${s.kind === 'wrap' ? 'Sua retrospectiva' : 'Compartilhar'}</h2><button type="button" class="icon-btn" data-act="close" aria-label="Fechar">${ic('x')}</button></div>
  <img class="storyimg" src="${url}" alt="Imagem pra compartilhar">
  ${IN_CLAUDE ? '<p class="meta" style="text-align:center;margin:0">Toque e segure a imagem pra salvar ou compartilhar.</p>' : '<p class="meta" style="text-align:center;margin:0">No tamanho certo pros stories do Instagram e o status do WhatsApp.</p>'}
  <div class="addrow">${IN_CLAUDE ? '' : `<button type="button" class="btn hot" data-act="share-img">${ic('share')}Compartilhar</button>`}<button type="button" class="btn out${IN_CLAUDE ? ' wide' : ''}" data-act="share-txt">Copiar texto</button></div>`;
}
function openStory(st){ storyState = st; if (!$('story').open) $('story').showModal(); renderStory(); }
$('story').addEventListener('click', async e => {
  if (e.target === $('story')) return $('story').close();
  const a = e.target.closest('[data-act]')?.dataset.act; const s = storyState;
  if (a === 'close') $('story').close();
  if (a === 'share-txt'){
    if (s.kind === 'plan'){ const P = s.plan; const t = `Meu rodízio de streaming no Assisti!\n${P.months.map((m, i) => `${MESES[(P.start + i) % 12]}: ${m.p.name} (${m.list.length} título${m.list.length > 1 ? 's' : ''})`).join('\n')}${P.months.length > 1 ? `\nEconomia: ${money(P.save)}` : ''}${appUrl() ? '\n' + appUrl() : ''}`; try{ await navigator.clipboard.writeText(t); toast('Texto copiado'); }catch(err){ toast('Não deu pra copiar'); } }
    else if (s.kind === 'wrap') { const t = `Minha retrospectiva ${s.year} no Assisti! 🎬${appUrl() ? '\n' + appUrl() : ''}`; try{ await navigator.clipboard.writeText(t); toast('Texto copiado'); }catch(err){ toast('Não deu pra copiar'); } }
    else share(s.it);
  }
  if (a === 'share-img'){
    buzz();
    const blob = await new Promise(r => s.canvas.toBlob(r, 'image/png'));
    const name = s.kind === 'plan' ? 'assisti-rodizio-streaming.png' : s.kind === 'wrap' ? `assisti-retrospectiva-${s.year}.png` : `assisti-${norm(s.it.title).replace(/[^a-z0-9]+/g, '-')}.png`;
    const file = new File([blob], name, {type:'image/png'});
    try{
      if (navigator.canShare?.({files:[file]})){ await navigator.share({files:[file], text:appUrl()}); return; }
    }catch(err){ if (err.name === 'AbortError') return; }
    const l = document.createElement('a'); l.href = URL.createObjectURL(blob); l.download = name; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(l.href), 2000);
    toast('Imagem baixada. É só postar!');
  }
});

/* ================= Combina comigo? (link de compatibilidade) ================= */
const STC = {want:'w', watching:'a', done:'d'}, CTS = {w:'want', a:'watching', d:'done'};
const b64u = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function packList(name){
  const all = [...items.values()];
  const score = i => (i.fav ? 6 : 0) + (i.rating || 0) + (i.status === 'want' ? 2.5 : 0) + (i.tmdb ? 1 : 0);
  const pick = all.sort((a, b) => score(b) - score(a)).slice(0, 40);
  const data = {v:1, n:String(name || '').slice(0, 24), i:pick.map(i => [i.tmdb ? (i.tmdb.type === 'tv' ? 't' : 'm') + i.tmdb.id : '', i.title.slice(0, 60), i.year || '', KINDS.indexOf(i.kind), STC[i.status], i.rating || 0, i.fav ? 1 : 0, i.poster || ''])};
  const raw = new TextEncoder().encode(JSON.stringify(data));
  if (window.CompressionStream){
    const zs = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return 'z' + b64u(new Uint8Array(await new Response(zs).arrayBuffer()));
  }
  return 'j' + b64u(raw);
}
async function unpackList(s){
  let bytes = unb64u(s.slice(1));
  if (s[0] === 'z'){ const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')); bytes = new Uint8Array(await new Response(ds).arrayBuffer()); }
  const d = JSON.parse(new TextDecoder().decode(bytes));
  return {name:d.n || 'Alguém', items:(d.i || []).map(x => {
    const tm = x[0] ? {type:x[0][0] === 't' ? 'tv' : 'movie', id:+x[0].slice(1)} : null;
    return {title:String(x[1] || ''), year:String(x[2] || ''), kind:KINDS[x[3]] || 'Filme', status:CTS[x[4]] || 'want', rating:+x[5] || 0, fav:!!x[6], poster:/^\/[\w.-]+$/.test(x[7] || '') ? x[7] : '', tmdb:tm, genres:[], overview:''};
  }).filter(x => x.title)};
}
function matchMine(o){ return findByTmdb(o.tmdb) || [...items.values()].find(x => norm(x.title) === norm(o.title) && (!o.year || !x.year || o.year === x.year)); }
function compatScore(theirs){
  const pairs = theirs.map(o => [o, matchMine(o)]).filter(p => p[1]);
  const both = pairs.filter(([o, m]) => o.rating && m.rating);
  const overlap = pairs.length / Math.max(1, Math.min(theirs.length, items.size));
  let s;
  if (both.length){ const agree = both.reduce((t, [o, m]) => t + (1 - Math.abs(o.rating - m.rating) / 4), 0) / both.length; s = .65 * agree + .35 * Math.min(1, overlap * 2.2); }
  else s = Math.min(.9, .25 + overlap * 1.6);
  return {pct:Math.max(5, Math.min(99, Math.round(s * 100))), pairs, both};
}
let compatData = null;
function renderCompat(){
  const {name, items:th} = compatData;
  const empty = !items.size;
  const {pct, pairs, both} = compatScore(th);
  const bothWant = pairs.filter(([o, m]) => o.status === 'want' && m.status === 'want').map(p => p[1]);
  const loved = th.filter(o => (o.rating >= 4 || o.fav) && !matchMine(o));
  const agree = both.filter(([o, m]) => Math.abs(o.rating - m.rating) <= 1).map(p => p[1]);
  const fight = both.filter(([o, m]) => Math.abs(o.rating - m.rating) >= 3);
  const row = (list, add) => `<div class="mini-hs">${list.map((it, i) => `<div class="card">${ph(it, {size:'w185'})}<div class="ct">${esc(it.title)}</div>${add ? `<button type="button" class="addmini" data-cadd="${i}" ${inList(it) ? 'disabled' : ''}>${inList(it) ? 'Na lista' : '+ Quero ver'}</button>` : ''}</div>`).join('')}</div>`;
  compatData.loved = loved;
  $('cBody').innerHTML = `<div class="grab"></div><div class="shead"><span class="meta">${esc(name)} mandou a lista</span><button type="button" class="icon-btn" data-act="close" aria-label="Fechar">${ic('x')}</button></div>
  ${empty ? `<h2>Descubra se vocês combinam</h2><p class="meta" style="margin:0">Adicione alguns títulos que você já viu, com nota, e abra este link de novo. Enquanto isso, veja o que ${esc(name)} recomenda:</p>`
    : `<div class="score"><b>${pct}%</b><span>de compatibilidade entre você e ${esc(name)}</span></div>`}
  ${bothWant.length ? `<div class="q"><b>Vocês dois querem ver</b>${row(bothWant)}</div>` : ''}
  ${loved.length ? `<div class="q"><b>${esc(name)} amou e você ainda não viu</b>${row(loved.slice(0, 15), true)}</div>` : ''}
  ${agree.length ? `<div class="q"><b>Vocês concordam sobre</b>${row(agree.slice(0, 12))}</div>` : ''}
  ${fight.length ? `<p class="meta" style="margin:0">Pra discutir: vocês discordam sobre ${fight.slice(0, 3).map(([o]) => '“' + esc(o.title) + '”').join(', ')}.</p>` : ''}
  <div class="addrow"><button type="button" class="btn hot wide" data-act="mylink">${ic('share')}Mandar meu link de volta</button></div>`;
}
$('compat').addEventListener('click', e => {
  if (e.target === $('compat')) return $('compat').close();
  const a = e.target.closest('[data-act]')?.dataset.act;
  if (a === 'close') $('compat').close();
  if (a === 'mylink'){ $('compat').close(); askLink(); }
  const add = e.target.closest('[data-cadd]');
  if (add){ const o = compatData.loved[+add.dataset.cadd]; const now = Date.now(); buzz(); put({...o, id:newId(), status:'want', rating:0, fav:false, note:'', createdAt:now, watchedAt:null}); renderCompat(); toast(`“${o.title}” foi pra Quero ver`); }
});
function askLink(){
  $('cBody').innerHTML = `<div class="grab"></div><div class="shead"><h2>Combina comigo?</h2><button type="button" class="icon-btn" data-act="close" aria-label="Fechar">${ic('x')}</button></div>
  <p class="meta" style="margin:0">Mande um link pra um amigo, crush ou pra família. Quem abrir vê a porcentagem de compatibilidade com o seu gosto, o que vocês dois querem ver e o que você amou. Não precisa de cadastro.</p>
  <label class="fld">Seu nome<input id="myName" maxlength="24" autocomplete="given-name" value="${esc(prefs.myName || '')}" placeholder="Como vão te ver"></label>
  <button type="button" class="btn hot" data-act="mklink">${ic('share')}Criar e enviar link</button>`;
  if (!$('compat').open) $('compat').showModal();
}
$('compat').addEventListener('click', async e => {
  if (!e.target.closest('[data-act="mklink"]')) return;
  if (!items.size) return toast('Adicione alguns títulos à sua lista primeiro.');
  const name = $('myName').value.trim(); prefs.myName = name; savePrefs();
  const link = appUrl() + '#c=' + await packList(name);
  const text = `${name ? name + ' quer' : 'Quero'} saber se a gente combina em filmes e séries 🎬 Abre aqui:`;
  buzz();
  try{
    if (navigator.share){ await navigator.share({text, url:link}); $('compat').close(); return; }
    await navigator.clipboard.writeText(text + ' ' + link); toast('Link copiado. Cole no WhatsApp!'); $('compat').close();
  }catch(err){ if (err.name !== 'AbortError') toast('Não deu pra compartilhar neste navegador.'); }
});
async function checkHash(){
  if (IN_CLAUDE) return;
  if (location.hash.startsWith('#u=')){
    const uid = location.hash.slice(3).replace(/[^\w-]/g, '');
    if (!cloud() && !window.__cloudChecked){ addEventListener('cloud:ready', checkHash, {once:true}); return; }
    history.replaceState(null, '', location.pathname + location.search);
    return openProfile(uid);
  }
  if (!location.hash.startsWith('#c=')) return;
  try{ compatData = await unpackList(location.hash.slice(3)); }catch(e){ toast('Esse link de compatibilidade está incompleto.'); }
  history.replaceState(null, '', location.pathname + location.search);
  if (compatData){ renderCompat(); $('compat').showModal(); }
}

/* ================= meus streamings ================= */
let provList = null;
async function loadProvList(){
  if (provList) return provList;
  const d = await tmdb('/watch/providers/movie', {watch_region:'BR'});
  const seen = new Set();
  const notSub = /store|amazon video|google play|justwatch|youtube|microsoft|rakuten|sky store|curiosity/i;
  provList = (d.results || []).filter(p => !notSub.test(p.provider_name)).sort((a, b) => (a.display_priorities?.BR ?? 99) - (b.display_priorities?.BR ?? 99)).filter(p => { const k = provBase(p.provider_name); return !seen.has(k) && seen.add(k); }).slice(0, 16);
  return provList;
}
const myProv = () => prefs.myProv || [];

/* ================= qual streaming assinar (rodízio) ================= */
// preço do plano mais barato de cada serviço no Brasil, aproximado (dez/2026)
const PRICES = [[/^netflix/, 20.90], [/prime video|^amazon prime/, 19.90], [/^disney/, 27.99], [/^(hbo )?max$/, 29.90], [/^globoplay/, 22.90], [/^apple tv/, 29.90], [/^paramount/, 34.90], [/^crunchyroll/, 19.90], [/^mubi/, 34.90], [/^looke/, 16.90]];
const priceOf = name => { const b = provBase(name); return PRICES.find(([r]) => r.test(b))?.[1] || 0; };
const PCK = 'assisti.provcache.v1';
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
let planData = null;
const tKey = it => it.tmdb.type + it.tmdb.id;
async function buildPlan(progress){
  const pool = [...items.values()].filter(i => ['want', 'watching'].includes(i.status) && i.tmdb);
  const cache = readJSON(PCK, {}), now = Date.now();
  const todo = pool.filter(i => !(cache[tKey(i)]?.t > now - 3 * DAY));
  let done = pool.length - todo.length; progress(done, pool.length);
  for (let k = 0; k < todo.length; k += 6){
    await Promise.all(todo.slice(k, k + 6).map(i => enrich(i).then(x => {
      if (x) cache[tKey(i)] = {t:now, p:x.providers.map(p => [p.provider_id, p.provider_name, p.logo_path, p._free ? 1 : 0]), r:x.runtime || 0, e:x.episodes || 0};
    }).catch(() => {})));
    done = Math.min(pool.length, done + 6); progress(done, pool.length);
  }
  for (const [k, v] of Object.entries(cache)) if (v.t < now - 7 * DAY) delete cache[k];
  writeJSON(PCK, cache);
  const prov = new Map(), free = new Map(), none = [], unknown = [];
  const mins = it => { const c = cache[tKey(it)] || {}; const r = c.r || it.runtime || 0; if (!isSeries(it)) return r; const left = Math.max(0, (c.e || it.eps || 0) - (it.ep || 0)); return r * left; };
  for (const it of pool){
    const c = cache[tKey(it)];
    if (!c){ unknown.push(it); continue; }
    const paid = c.p.filter(p => !p[3]), fr = c.p.filter(p => p[3]);
    if (!c.p.length){ none.push(it); continue; }
    if (!paid.length){ const f = fr[0]; if (!free.has(f[0])) free.set(f[0], {name:f[1], list:[]}); free.get(f[0]).list.push(it); continue; }
    for (const [id, name, logo] of paid){
      if (!prov.has(id)) prov.set(id, {id, name, logo, price:priceOf(name), list:[]});
      prov.get(id).list.push(it);
    }
  }
  // guloso: a cada mês, o serviço que libera mais títulos (série em andamento vale mais)
  const left = new Set([...prov.values()].flatMap(p => p.list.map(i => i.id)));
  const months = [];
  while (left.size && months.length < 6){
    let best = null, bs = 0;
    for (const p of prov.values()){
      const got = p.list.filter(i => left.has(i.id));
      const sc = got.reduce((s, i) => s + (i.status === 'watching' ? 1.5 : 1), 0) - (p.price || 25) / 100;
      if (got.length && sc > bs){ best = p; bs = sc; }
    }
    if (!best) break;
    const got = best.list.filter(i => left.has(i.id)); got.forEach(i => left.delete(i.id));
    months.push({p:best, list:got, mins:got.reduce((s, i) => s + mins(i), 0)});
  }
  const priced = months.filter(m => m.p.price);
  const sum = priced.reduce((s, m) => s + m.p.price, 0);
  const all = [...prov.values()].filter(p => p.price);
  return {pool:pool.length, months, free:[...free.values()], none, unknown, sum, save:sum * (priced.length - 1), allSum:all.reduce((s, p) => s + p.price, 0), allN:all.length, start:new Date().getMonth()};
}
function planHead(){ return `<div class="grab"></div><div class="shead"><h2>Qual streaming assinar?</h2><button type="button" class="icon-btn" data-act="close" aria-label="Fechar">${ic('x')}</button></div>`; }
function drawPlan(){
  const P = planData, b = $('plBody');
  if (!P.months.length){
    b.innerHTML = planHead() + `<p class="meta" style="margin:0">${P.free.length ? 'Os títulos da sua lista que estão em streaming estão de graça. Não precisa assinar nada!' : 'Nenhum título da sua lista “Quero ver” está nos streamings por assinatura agora.'}</p>${planExtras(P)}`;
    return;
  }
  const mine = myProv();
  const head = P.months.length > 1
    ? `<div class="save"><span>No rodízio você economiza</span><b>${money(P.save)}</b><span>Assinando os ${P.months.length} juntos por ${P.months.length} meses, você pagaria ${money(P.sum * P.months.length)}. Um por mês, paga ${money(P.sum)}.</span></div>`
    : `<div class="save"><span>Você só precisa de um</span><b>${esc(P.months[0].p.name)}</b><span>Todos os títulos da sua lista que estão em streaming por assinatura estão lá.</span></div>`;
  b.innerHTML = planHead() + `<p class="meta" style="margin:0">Assine um serviço por mês, veja o que tem lá e cancele antes de renovar. Montei a ordem pela sua lista “Quero ver”.</p>${head}
  <div class="plist">${P.months.map((m, i) => `<div class="month-p">${m.p.logo ? `<img src="${IMG}w92${esc(m.p.logo)}" alt="">` : '<span class="nologo"></span>'}<div>
    <div class="mh">${i === 0 ? 'Este mês' : 'Mês ' + (i + 1)} · ${MESES[(P.start + i) % 12]}</div>
    <b>${esc(m.p.name)}${mine.includes(m.p.id) ? '<span class="tagmine">você assina</span>' : ''}</b>
    <div class="meta">${m.p.price ? money(m.p.price) + ' · ' : ''}${m.list.length} título${m.list.length > 1 ? 's' : ''}${m.mins ? ` · ~${m.mins < 90 ? fmtRun(Math.round(m.mins)) : Math.round(m.mins / 60) + 'h'} pra ver` : ''}</div>
    <div class="mp">${m.list.slice(0, 6).map(it => ph(it, {size:'w92'})).join('')}</div>
    ${m.mins > 45 * 60 ? '<div class="meta" style="margin-top:6px">É bastante coisa: talvez valha ficar 2 meses.</div>' : ''}
  </div></div>`).join('')}</div>${planExtras(P)}
  <p class="meta" style="margin:0;font-size:.8rem">Preços do plano mais barato de cada serviço, aproximados (dez/2026). Confira no site antes de assinar.</p>
  <div class="addrow"><button type="button" class="btn hot" data-act="plan-share">${ic('share')}Compartilhar</button><button type="button" class="btn out" data-act="plan-redo">Atualizar</button></div>`;
}
function planExtras(P){
  const names = l => l.slice(0, 4).map(i => '“' + esc(i.title) + '”').join(', ') + (l.length > 4 ? ` e mais ${l.length - 4}` : '');
  let h = P.free.map(f => `<div class="pextra"><b>De graça no ${esc(f.name)}:</b> ${names(f.list)}</div>`).join('');
  if (P.none.length) h += `<div class="pextra"><b>Fora dos streamings agora:</b> ${names(P.none)}. Só pra alugar ou ainda não chegou.</div>`;
  return h;
}
async function openPlan(){
  $('plBody').innerHTML = planHead() + `<div class="loading"><span class="spin"></span><span id="plProg">Vendo onde estão seus títulos…</span></div>`;
  if (!$('plan').open) $('plan').showModal();
  if (![...items.values()].some(i => ['want', 'watching'].includes(i.status) && i.tmdb)){
    $('plBody').innerHTML = planHead() + `<p class="meta" style="margin:0">Adicione alguns títulos em “Quero ver” e eu monto o melhor rodízio de streaming pra você.</p>`;
    return;
  }
  try{
    planData = await buildPlan((d, n) => { const e = $('plProg'); if (e) e.textContent = `Vendo onde estão seus títulos… ${d} de ${n}`; });
    drawPlan();
  }catch(e){ $('plBody').innerHTML = planHead() + `<p class="meta">${esc(tmdbErr(e))}</p>`; }
}
$('plan').addEventListener('click', e => {
  if (e.target === $('plan')) return $('plan').close();
  const a = e.target.closest('[data-act]')?.dataset.act;
  if (a === 'close') $('plan').close();
  if (a === 'plan-redo'){ writeJSON(PCK, {}); openPlan(); }
  if (a === 'plan-share' && planData){ $('plan').close(); openStory({kind:'plan', plan:planData}); }
});

/* ================= nuvem: login com Google e sincronização ================= */
let cloudUser = null, cloudUnsub = null, cloudProfile = null, cloudState = '';
const cloud = () => (!IN_CLAUDE && window.AssistiCloud) || null;
const clean = it => { const o = {...it}; delete o._pending; delete o._prov; return JSON.parse(JSON.stringify(o)); };
const SYNCK = uid => 'assisti.synced.' + uid;
function pushRemote(it){ const C = cloud(); if (C && cloudUser) C.setItem(cloudUser.uid, clean(it)).catch(() => toast('Ficou salvo aqui. Envio pra nuvem quando a internet voltar.')); }
function dropRemote(id){ const C = cloud(); if (C && cloudUser) C.deleteItem(cloudUser.uid, id).catch(() => {}); }
function startCloud(){
  const C = cloud(); if (!C || startCloud.done) return; startCloud.done = true;
  C.onUser(async u => {
    cloudUnsub?.(); cloudUnsub = null; cloudUser = u; cloudProfile = null;
    renderAccount();
    if (!u){ cloudState = ''; return; }
    cloudState = 'Sincronizando…'; renderAccount();
    try{
      const p = await C.getProfile(u.uid) || {};
      cloudProfile = {name:u.name, photo:u.photo, public:!!p.public, since:p.since || Date.now()};
      await C.setProfile(u.uid, cloudProfile);
    }catch(e){ cloudProfile = cloudProfile || {name:u.name, photo:u.photo, public:false}; }
    const otherAccount = prefs.lastUid && prefs.lastUid !== u.uid;
    prefs.lastUid = u.uid; savePrefs();
    let merged = false;
    cloudUnsub = C.watchItems(u.uid, (list, fromCache) => {
      if (fromCache && !merged) return;
      const remoteMap = new Map(list.map(x => [x.id, x]));
      if (!merged){
        merged = true;
        const synced = new Set(readJSON(SYNCK(u.uid), []));
        let up = 0;
        if (!otherAccount) for (const it of items.values()){
          const r = remoteMap.get(it.id);
          if (!r){ if (synced.has(it.id)) continue; /* excluído em outro aparelho */ C.setItem(u.uid, clean(it)).catch(() => {}); remoteMap.set(it.id, clean(it)); up++; }
          else if ((it.updatedAt || 0) > (r.updatedAt || 0)){ C.setItem(u.uid, clean(it)).catch(() => {}); remoteMap.set(it.id, clean(it)); }
        }
        if (up) toast(`Sua lista foi salva na nuvem ✓ (${up} título${up > 1 ? 's' : ''})`);
      }
      // mantém o que só existe aqui por enquanto (ex.: sem internet), sem ressuscitar excluídos
      items = remoteMap; saveLocal();
      if (!fromCache) writeJSON(SYNCK(u.uid), [...remoteMap.keys()]);
      cloudState = fromCache ? 'Sem internet: salvo neste aparelho, envia quando voltar' : 'Tudo salvo na nuvem ✓';
      renderAll(); renderAccount();
    }, () => { cloudState = 'Não consegui sincronizar agora'; renderAccount(); });
  });
}
async function signIn(){
  const C = cloud(); if (!C) return toast('A nuvem ainda não foi configurada.');
  try{ buzz(); await C.signIn(); }
  catch(e){ if (e?.code !== 'auth/popup-closed-by-user') toast('Não deu pra entrar agora. Tente de novo.'); }
}
async function signOutCloud(){
  const C = cloud(); if (!C) return;
  await C.signOut().catch(() => {});
  items = new Map(); saveLocal(); renderAll();
  toast('Você saiu. Sua lista continua guardada na nuvem.');
}
const avatar = (u, size = 32) => u?.photo ? `<img class="ava" src="${esc(u.photo)}" alt="" referrerpolicy="no-referrer" style="width:${size}px;height:${size}px">` : `<span class="ava ini" style="width:${size}px;height:${size}px">${esc((u?.name || '?')[0].toUpperCase())}</span>`;
function renderAccount(){
  if (IN_CLAUDE) return;
  const g = $('topGear');
  if (g) g.innerHTML = cloudUser ? avatar(cloudUser, 30) : ic('gear');
  const rs = document.querySelector('.rail [data-settings]');
  if (rs) rs.innerHTML = cloudUser ? `${avatar(cloudUser, 24)}<span class="rname">${esc(cloudUser.name.split(' ')[0])}</span>` : `${ic('gear')}Ajustes`;
  const n = $('nudge');
  if (n){
    const show = cloud() && !cloudUser && items.size >= 3 && !prefs.nudgeOff;
    n.hidden = !show;
    if (show) n.innerHTML = `<span class="ico">${ic('check')}</span><span><b>Não perca sua lista</b><span>Entre com o Google e ela fica salva na nuvem, em todos os seus aparelhos.</span></span><button type="button" class="btn primary sm" data-act="signin">Entrar</button><button type="button" class="icon-btn" data-act="nudge-off" aria-label="Agora não">${ic('x')}</button>`;
  }
  if ($('settings').open && $('acct')) $('acct').innerHTML = accountHTML();
}
function accountHTML(){
  if (!cloud()) return `<p class="meta" style="margin:0">A nuvem ainda não foi configurada neste app. Enquanto isso, use o backup abaixo.</p>`;
  if (!cloudUser) return `<p class="meta" style="margin:0">Entre com o Google pra salvar sua lista na nuvem: você não perde nada se trocar de celular e vê a mesma lista no computador e na TV.</p><button type="button" class="btn primary" data-act="signin" style="align-self:flex-start">${googleG}Entrar com Google</button>`;
  const pub = !!cloudProfile?.public;
  return `<div class="who">${avatar(cloudUser, 44)}<div><b>${esc(cloudUser.name)}</b><span class="meta">${esc(cloudState || 'Conectado')}</span></div></div>
  <label class="switch"><input type="checkbox" id="pubToggle" ${pub ? 'checked' : ''}><span class="sl"></span><span><b>Perfil público</b><span class="meta">Amigos com o link veem suas avaliações, favoritos e o que você quer ver. Ninguém pode editar.</span></span></label>
  <div class="addrow"><button type="button" class="btn ${pub ? 'hot' : 'out'}" data-act="myprofile" ${pub ? '' : 'disabled'}>${ic('share')}Compartilhar perfil</button><button type="button" class="btn out" data-act="viewprofile" ${pub ? '' : 'disabled'}>Ver meu perfil</button></div>
  <button type="button" class="tbtn" data-act="signout" style="align-self:flex-start">Sair da conta</button>`;
}
const googleG = '<svg class="i" viewBox="0 0 24 24" style="stroke:none"><path fill="#fff" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3z"/><path fill="#fff" opacity=".85" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z"/><path fill="#fff" opacity=".7" d="M6.4 14a6 6 0 0 1 0-3.9V7.5H3.1a10 10 0 0 0 0 9z"/><path fill="#fff" opacity=".55" d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.8-2.8A10 10 0 0 0 3.1 7.5l3.3 2.6C7.2 7.7 9.4 5.9 12 5.9z"/></svg>';
async function shareProfile(){
  const link = appUrl() + '#u=' + cloudUser.uid;
  const text = `Minhas avaliações de filmes e séries no Assisti! 🎬`;
  buzz();
  try{
    if (navigator.share){ await navigator.share({text, url:link}); return; }
    await navigator.clipboard.writeText(text + ' ' + link); toast('Link do perfil copiado');
  }catch(e){ if (e.name !== 'AbortError') toast('Não deu pra compartilhar neste navegador.'); }
}

/* ================= perfil público ================= */
let profData = null;
async function openProfile(uid){
  const C = cloud();
  $('pfBody').innerHTML = `<div class="grab"></div><div class="loading"><span class="spin"></span>Abrindo perfil…</div>`;
  if (!$('profile').open) $('profile').showModal();
  if (!C){ $('pfBody').innerHTML = `<div class="grab"></div><div class="shead"><h2>Perfil</h2><button type="button" class="icon-btn" data-act="close" aria-label="Fechar">${ic('x')}</button></div><p class="meta">Não consegui abrir perfis agora. Confira a internet e tente de novo.</p>`; return; }
  try{
    const d = await C.readPublic(uid);
    if (!d || !d.profile?.public) throw Object.assign(new Error('private'), {code:'private'});
    profData = {uid, ...d}; drawProfile();
  }catch(e){
    $('pfBody').innerHTML = `<div class="grab"></div><div class="shead"><h2>Perfil privado</h2><button type="button" class="icon-btn" data-act="close" aria-label="Fechar">${ic('x')}</button></div><p class="meta" style="margin:0">Esse perfil não está público agora, ou o link está incompleto.</p>`;
  }
}
function drawProfile(){
  const {uid, profile:p, items:list} = profData;
  const mine = cloudUser?.uid === uid;
  const done = list.filter(i => i.status === 'done').sort((a, b) => (b.watchedAt || b.updatedAt || 0) - (a.watchedAt || a.updatedAt || 0));
  const rated = done.filter(i => i.rating);
  const avg = rated.length ? (rated.reduce((s, i) => s + i.rating, 0) / rated.length).toFixed(1).replace('.', ',') : '–';
  const gc = {}; done.forEach(i => (i.genres || []).forEach(g => gc[g] = (gc[g] || 0) + 1));
  const topG = Object.entries(gc).sort((a, b) => b[1] - a[1])[0]?.[0];
  const favs = list.filter(i => i.fav);
  const want = list.filter(i => i.status === 'want');
  profData.pool = [];
  const row = arr => `<div class="mini-hs">${arr.map(it => { const k = profData.pool.push(it) - 1; const have = inList(it);
    return `<div class="card">${ph(it, {size:'w185'})}<div class="ct">${esc(it.title)}</div>${it.rating ? `<div class="cm">${mini(it.rating)}</div>` : ''}${mine ? '' : `<button type="button" class="addmini" data-padd="${k}" ${have ? 'disabled' : ''}>${have ? 'Na lista' : '+ Quero ver'}</button>`}</div>`; }).join('')}</div>`;
  const reviews = done.filter(i => i.note).slice(0, 8).map(it => `<div class="rev">${ph(it, {size:'w92'})}<div><b>${esc(it.title)}</b>${it.rating ? ' ' + mini(it.rating) : ''}<p>“${esc(it.note)}”</p></div></div>`).join('');
  const compat = !mine && items.size ? compatScore(list.map(i => ({...i}))).pct : null;
  $('pfBody').innerHTML = `<div class="grab"></div>
  <div class="shead"><span class="meta">${mine ? 'É assim que seus amigos veem' : 'Perfil no Assisti!'}</span><button type="button" class="icon-btn" data-act="close" aria-label="Fechar">${ic('x')}</button></div>
  <div class="phead">${avatar({name:p.name, photo:p.photo}, 64)}<div><h2>${esc(p.name || 'Alguém')}</h2><span class="meta">${done.length} assistido${done.length === 1 ? '' : 's'} · nota média ${avg}${topG ? ' · curte ' + esc(topG) : ''}</span></div></div>
  ${compat !== null ? `<div class="score" style="padding:0"><b style="font-size:2.4rem">${compat}%</b><span>de compatibilidade com o seu gosto</span></div>` : ''}
  ${favs.length ? `<div class="q"><b>Favoritos</b>${row(favs.slice(0, 15))}</div>` : ''}
  ${done.length ? `<div class="q"><b>Assistiu por último</b>${row(done.slice(0, 15))}</div>` : ''}
  ${reviews ? `<div class="q"><b>Comentários</b><div class="revs">${reviews}</div></div>` : ''}
  ${want.length ? `<div class="q"><b>Quer ver</b>${row(want.slice(0, 15))}</div>` : ''}
  ${!list.length ? '<p class="meta">Ainda não tem nada por aqui.</p>' : ''}
  ${mine ? `<button type="button" class="btn hot" data-act="myprofile">${ic('share')}Compartilhar meu perfil</button>` : `<button type="button" class="btn out" data-act="close">${items.size ? 'Voltar pra minha lista' : 'Criar minha lista'}</button>`}`;
}
$('profile').addEventListener('click', e => {
  if (e.target === $('profile')) return $('profile').close();
  const a = e.target.closest('[data-act]')?.dataset.act;
  if (a === 'close') $('profile').close();
  if (a === 'myprofile') shareProfile();
  const b = e.target.closest('[data-padd]');
  if (b){ const o = profData.pool[+b.dataset.padd], now = Date.now(); buzz();
    put({title:o.title, year:o.year || '', kind:o.kind || 'Filme', poster:o.poster || '', overview:o.overview || '', genres:o.genres || [], runtime:o.runtime || 0, tmdb:o.tmdb || null, id:newId(), status:'want', rating:0, note:'', fav:false, createdAt:now, watchedAt:null});
    drawProfile(); toast(`“${o.title}” foi pra Quero ver`); }
});

/* ================= mais filtros (celular) ================= */
function openMore(){
  const copy = id => { const s = $(id); return `<select data-src="${id}">${s.innerHTML}</select>`; };
  $('mBody').innerHTML = `<div class="grab"></div><div class="shead"><h2>Mais filtros</h2><button type="button" class="icon-btn" data-act="close" aria-label="Fechar">${ic('x')}</button></div>
  <label class="fld">Ano${copy('fDecade')}</label><label class="fld">Nota${copy('fRating')}</label><label class="fld">Ordenar por${copy('fSort')}</label>
  <div class="addrow"><button type="button" class="btn out" data-act="reset">Limpar</button><button type="button" class="btn dark" data-act="close">Ver resultados</button></div>`;
  $$('select', $('mBody')).forEach(s => s.value = $(s.dataset.src).value);
  $('more').showModal();
}
$('more').addEventListener('change', e => { const s = e.target.closest('[data-src]'); if (!s) return; $(s.dataset.src).value = s.value; $(s.dataset.src).dispatchEvent(new Event('change')); });
$('more').addEventListener('click', e => {
  if (e.target === $('more')) return $('more').close();
  const a = e.target.closest('[data-act]')?.dataset.act;
  if (a === 'close') $('more').close();
  if (a === 'reset'){ F.decade = 'all'; F.rating = '0'; F.sort = 'recent'; renderList(); $$('select', $('mBody')).forEach(s => s.value = $(s.dataset.src).value); }
});

/* ================= ajustes ================= */
function openSettings(){
  const fixed = !!(window.TMDB_KEY || '').trim();
  $('sBody').innerHTML = `<div class="grab"></div><div class="shead"><h2>Ajustes</h2><button type="button" class="icon-btn" data-act="close" aria-label="Fechar">${ic('x')}</button></div>
  ${IN_CLAUDE ? `<div class="note" id="syncNote">${esc(syncText)}</div>` : `
  <div class="q"><b>Sua conta</b><div class="q" id="acct">${accountHTML()}</div></div>
  <div class="q"><b>Tema</b><div class="seg" role="radiogroup" aria-label="Tema">${[['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Escuro']].map(([v, l]) => `<button type="button" role="radio" data-theme-v="${v}" aria-checked="${prefs.theme === v}">${l}</button>`).join('')}</div></div>
  ${fixed ? '' : `<div class="q"><b>Chave da API do TMDB</b>
    ${`<label class="fld"><span class="sr">Chave</span><input id="keyIn" autocomplete="off" spellcheck="false" placeholder="Cole aqui a chave (API Key)" value="${esc(getKey())}"></label>
    <p class="meta" style="margin:0">Crie de graça em themoviedb.org → Configurações → API. Fica salva só neste aparelho.</p>
    <button type="button" class="btn dark" data-act="key" style="align-self:flex-start">Salvar chave</button>`}
  </div>`}
  ${getKey() ? `<div class="q"><b>Meus streamings</b><p class="meta" style="margin:0">Marque os que você assina. O Escolha por mim e o Descobrir passam a sugerir o que dá pra ver neles.</p><div class="provs" id="provs"><div class="loading"><span class="spin"></span></div></div></div>` : ''}
  <div class="q"><b>Combina comigo?</b><p class="meta" style="margin:0">Crie um link pra descobrir a compatibilidade de gosto com alguém.</p><button type="button" class="btn out" data-act="compat" style="align-self:flex-start">${ic('heart')}Criar meu link</button></div>
  <div class="q"><b>Backup</b><p class="meta" style="margin:0">${cloudUser ? 'Sua lista já está salva na nuvem. O backup é uma cópia extra, num arquivo.' : 'Sem entrar com o Google, a lista fica só neste aparelho. Baixe um backup pra não perder.'}</p>
    <div class="addrow"><button type="button" class="btn out" data-act="exp">Baixar backup</button><button type="button" class="btn out" data-act="imp">Restaurar backup</button></div>
    <input type="file" id="impFile" accept="application/json,.json" hidden></div>
  <p class="meta" style="margin:0;font-size:.8rem">Este app usa a API do TMDB, mas não é endossado nem certificado pelo TMDB. Dados de onde assistir: JustWatch.</p>`}`;
  $('settings').showModal();
  if (!IN_CLAUDE && getKey()) loadProvList().then(list => {
    if (!$('provs')) return;
    $('provs').innerHTML = list.map(p => `<button type="button" data-prov="${p.provider_id}" aria-pressed="${myProv().includes(p.provider_id)}"><img src="${IMG}w92${esc(p.logo_path)}" alt="">${esc(p.provider_name)}</button>`).join('');
  }).catch(e => { if ($('provs')) $('provs').innerHTML = `<p class="meta" style="margin:0">${esc(tmdbErr(e))}</p>`; });
}
$('settings').addEventListener('click', async e => {
  if (e.target === $('settings')) return $('settings').close();
  const th = e.target.closest('[data-theme-v]');
  if (th){ prefs.theme = th.dataset.themeV; savePrefs(); applyTheme(); $$('[data-theme-v]').forEach(b => b.setAttribute('aria-checked', b === th)); return; }
  const pv = e.target.closest('[data-prov]');
  if (pv){ const id = +pv.dataset.prov, set = new Set(myProv()); set.has(id) ? set.delete(id) : set.add(id); prefs.myProv = [...set]; savePrefs(); pv.setAttribute('aria-pressed', set.has(id)); discState = {kind:null, data:null}; buzz(8); return; }
  const a = e.target.closest('[data-act]')?.dataset.act;
  if (a === 'close') $('settings').close();
  if (a === 'compat'){ $('settings').close(); askLink(); }
  if (a === 'signin') signIn();
  if (a === 'signout') signOutCloud();
  if (a === 'myprofile') shareProfile();
  if (a === 'viewprofile'){ $('settings').close(); openProfile(cloudUser.uid); }
  if (a === 'key'){
    const k = $('keyIn').value.trim();
    try{ k ? localStorage.setItem(KKEY, k) : localStorage.removeItem(KKEY); }catch(err){}
    if (!k) return toast('Chave removida');
    try{ await tmdb('/configuration'); toast('Chave funcionando ✓'); discState = {kind:null, data:null}; $('settings').close(); }catch(err){ toast(tmdbErr(err)); }
  }
  if (a === 'exp'){
    const d = new Date(), stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const blob = new Blob([JSON.stringify({app:'assisti', version:2, items:[...items.values()].map(strip)}, null, 1)], {type:'application/json'});
    const l = document.createElement('a'); l.href = URL.createObjectURL(blob); l.download = `assisti-backup-${stamp}.json`;
    document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(l.href), 2000);
    toast('Backup baixado');
  }
  if (a === 'imp') $('impFile').click();
});
$('settings').addEventListener('change', async e => {
  if (e.target.id === 'pubToggle'){
    const on = e.target.checked; buzz();
    try{ await cloud().setProfile(cloudUser.uid, {public:on}); cloudProfile = {...cloudProfile, public:on}; $('acct').innerHTML = accountHTML(); toast(on ? 'Perfil público: agora dá pra compartilhar o link' : 'Perfil privado de novo'); }
    catch(err){ e.target.checked = !on; toast('Não deu pra mudar agora. Confira a internet.'); }
    return;
  }
  if (e.target.id !== 'impFile') return;
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try{
    const d = JSON.parse(await f.text()); const list = Array.isArray(d) ? d : d.items;
    if (!Array.isArray(list)) throw 0;
    let n = 0;
    list.forEach(it => { if (it && it.id && it.title){ const c = items.get(it.id); if (!c || (it.updatedAt || 0) > (c.updatedAt || 0)){ items.set(it.id, it); pushRemote(it); n++; } } });
    saveLocal(); renderAll(); $('settings').close(); toast(`${n} título${n === 1 ? '' : 's'} restaurado${n === 1 ? '' : 's'}`);
  }catch(err){ toast('Esse arquivo não é um backup do Assisti!'); }
});

/* ================= vibração curta ================= */
const buzz = (ms = 12) => { try{ navigator.vibrate?.(ms); }catch(e){} };

/* ================= toast ================= */
let undo = null, toastT = null;
function toast(msg, fn, label = 'Desfazer'){
  $('toastMsg').textContent = msg; $('toastBtn').hidden = !fn; $('toastBtn').textContent = label; undo = fn; $('toast').hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { $('toast').hidden = true; undo = null; }, fn ? 6000 : 3500);
}
$('toastBtn').onclick = () => { undo && undo(); undo = null; $('toast').hidden = true; };

/* ================= eventos gerais ================= */
const fmap = {fStatus:'status', fKind:'kind', fGenre:'genre', fDecade:'decade', fRating:'rating', fSort:'sort'};
for (const [id, k] of Object.entries(fmap)) $(id).addEventListener('change', e => { F[k] = e.target.value; renderList(); });
$('moreBtn').onclick = openMore;
$('clearF').onclick = () => { Object.assign(F, DEF); renderList(); };
document.addEventListener('click', e => {
  const v = e.target.closest('[data-view]'); if (v){ setView(v.dataset.view); return; }
  if (e.target.closest('[data-pick]')) return openPick();
  if (e.target.closest('[data-settings]')) return openSettings();
  const lay = e.target.closest('[data-layout]'); if (lay){ prefs.layout = lay.dataset.layout; savePrefs(); renderList(); return; }
  const o = e.target.closest('[data-open]'); if (o){ if (suppressClick){ suppressClick = false; return; } openFrom(o, items.get(o.dataset.open)); return; }
  const na = e.target.closest('#nudge [data-act]')?.dataset.act;
  if (na === 'signin') return signIn();
  if (na === 'nudge-off'){ prefs.nudgeOff = true; savePrefs(); renderAccount(); return; }
  const a = e.target.closest('#empty [data-act]')?.dataset.act;
  if (a === 'focus-search'){ scrollTo({top:0}); $('q').focus(); }
  if (a === 'clear-all'){ Object.assign(F, DEF); F.q = ''; $('q').value = ''; $('qClear').hidden = true; renderList(); }
});
addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList?.contains('logo')) e.target.click(); });
addEventListener('keydown', e => {
  if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) && !document.querySelector('dialog[open]')){ e.preventDefault(); $('q').focus(); }
});
// navegação por setas (TV e teclado)
addEventListener('keydown', e => {
  const dir = {ArrowLeft:[-1, 0], ArrowRight:[1, 0], ArrowUp:[0, -1], ArrowDown:[0, 1]}[e.key];
  if (!dir || e.defaultPrevented) return;
  const a = document.activeElement;
  if (a && /INPUT|TEXTAREA/.test(a.tagName)) return;
  if (a && a.tagName === 'SELECT' && dir[1] !== 0) return;
  const root = document.querySelector('dialog[open]') || document;
  const cand = $$('button,a[href],input,select,textarea', root).filter(el => !el.disabled && el.offsetParent !== null && el !== a && !el.closest('[hidden]') && el.tabIndex !== -1);
  if (!a || a === document.body){ cand[0]?.focus(); e.preventDefault(); return; }
  const r = a.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, bd = Infinity;
  for (const el of cand){
    const b = el.getBoundingClientRect(), x = b.left + b.width / 2 - cx, y = b.top + b.height / 2 - cy;
    const along = x * dir[0] + y * dir[1]; if (along <= 4) continue;
    const across = Math.abs(x * dir[1] + y * dir[0]), dd = along + across * 2.2;
    if (dd < bd){ bd = dd; best = el; }
  }
  if (best){ e.preventDefault(); best.focus({preventScroll:true}); best.scrollIntoView({block:'nearest', inline:'nearest'}); }
});
addEventListener('claude:export', e => e.detail.setRows('#out', filtered().map(i => ({'Título':i.title, 'Tipo':i.kind, 'Ano':i.year || '', 'Status':ST[i.status], 'Nota':i.rating || '', 'Favorito':i.fav ? 'Sim' : '', 'Gêneros':(i.genres || []).join(', '), 'Comentário':i.note || ''}))));

/* ================= início ================= */
let syncText = 'Conectando à sua conta…';
items = new Map(readJSON(LKEY, []).filter(x => x && x.id).map(x => [x.id, x]));
addEventListener('cloud:ready', () => { startCloud(); renderAccount(); });
if (window.AssistiCloud) startCloud();
checkHash(); renderList(); setView(['list', 'discover', 'history'].includes(prefs.view) ? prefs.view : 'list'); renderAll();
if (!IN_CLAUDE && 'serviceWorker' in navigator && location.protocol === 'https:'){
  // quando sai versão nova, o app recarrega sozinho uma vez
  const hadCtrl = !!navigator.serviceWorker.controller; let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadCtrl && !reloaded){ reloaded = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js', {updateViaCache:'none'}).then(r => r.update()).catch(() => {});
}
if (IN_CLAUDE){
  const slow = setTimeout(() => { if (!col) syncText = 'Funcionando sem conta: a lista fica salva só neste aparelho.'; }, 10000);
  (async () => {
    try{
      const [d, u] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
      if (!d || !u){ clearTimeout(slow); syncText = 'Funcionando sem conta: a lista fica salva só neste aparelho.'; return; }
      const uid = await u.id();
      col = d.collection('data/users/' + uid + '/items');
      col.onSnapshot(snap => {
        if (snap.metadata?.fromCache) return;
        clearTimeout(slow);
        const remoteMap = new Map(snap.docs.map(s => [s.id, {...s.data()}]));
        const pend = [...items.values()].filter(i => i._pending && !remoteMap.has(i.id));
        items = remoteMap;
        pend.forEach(i => { delete i._pending; items.set(i.id, i); col.doc(i.id).set(strip(i)).catch(() => {}); });
        saveLocal(); renderAll();
        syncText = 'Sua lista está salva na sua conta Claude e aparece em qualquer aparelho.';
      }, () => { clearTimeout(slow); col = null; syncText = 'Funcionando sem conta: a lista fica salva só neste aparelho.'; });
    }catch(e){ clearTimeout(slow); syncText = 'Funcionando sem conta: a lista fica salva só neste aparelho.'; }
  })();
}
})();
