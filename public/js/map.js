import { db } from './storage.js';
import { sleep, esc } from './util.js';

let map, layer, running = 0;
const GEO_DELAY = 1100; // política do Nominatim: no máx. 1 requisição por segundo

async function geocode(place) {
  const key = place.toLowerCase();
  const hit = await db.get('geo', key);
  if (hit) return hit.coords;
  await sleep(GEO_DELAY);
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(place)}`, { headers: { 'Accept-Language': 'pt-BR' } });
    const j = await r.json();
    const coords = j[0] ? [+j[0].lat, +j[0].lon] : null;
    await db.put('geo', { key, coords });
    return coords;
  } catch { return undefined; } // falha de rede: não cacheia
}

// Mostra o mapa só com cidades/unidades reais informadas pela transportadora. Posição = centro da cidade (aproximada).
export async function renderMap(el, events, demo) {
  const places = []; const seen = new Set();
  for (const e of events || []) {
    const l = e.location; if (!l?.city) continue;
    const q = [l.city, l.state, l.country || 'Brasil'].filter(Boolean).join(', ');
    if (seen.has(q.toLowerCase())) continue; seen.add(q.toLowerCase());
    places.push({ q, city: l.city, desc: e.description, at: e.timestamp });
  }
  if (!places.length || demo) { el.innerHTML = `<p class="muted">${demo ? 'Mapa indisponível no modo demonstração (os locais são fictícios).' : 'Mapa indisponível: a transportadora não informou cidades ou unidades para esta encomenda.'}</p>`; return; }
  if (!window.L) { el.innerHTML = '<p class="muted">Mapa indisponível (a biblioteca Leaflet não carregou; verifique a conexão).</p>'; return; }
  const my = ++running;
  el.innerHTML = '<div class="skeleton" style="height:220px"></div>';
  const pts = [];
  for (const p of places.slice(-8)) { const c = await geocode(p.q); if (my !== running) return; if (c) pts.push({ ...p, c }); }
  if (!pts.length) { el.innerHTML = '<p class="muted">Não foi possível localizar essas cidades no mapa.</p>'; return; }
  el.innerHTML = '<div id="leaflet" class="leaflet-box" role="img" aria-label="Mapa com as cidades por onde a encomenda passou"></div><p class="muted small">Posições aproximadas: centro de cada cidade informada. Não é a localização exata do pacote.</p>';
  if (map) { map.remove(); map = null; }
  map = L.map('leaflet', { scrollWheelZoom: false });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  layer = L.layerGroup().addTo(map);
  pts.forEach((p, i) => L.circleMarker(p.c, { radius: i === pts.length - 1 ? 10 : 6, color: '#1a7dff', fillColor: i === pts.length - 1 ? '#1a7dff' : '#fff', fillOpacity: 1, weight: 3 }).bindPopup(`<b>${esc(p.city)}</b><br>${esc(p.desc || '')}`).addTo(layer));
  if (pts.length > 1) L.polyline(pts.map(p => p.c), { color: '#1a7dff', dashArray: '6 8', weight: 2 }).addTo(layer);
  map.fitBounds(L.latLngBounds(pts.map(p => p.c)), { padding: [30, 30], maxZoom: 9 });
}
