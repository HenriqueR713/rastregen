import { parseDay, startOfToday, daysBetween } from './util.js';

// Previsão OFICIAL = a informada pela transportadora (campo estimated_delivery). Não calculamos estimativa própria:
// não há dados suficientes nem método confiável para isso, e inventar datas é proibido pelo escopo.
export function etaInfo(data) {
  const e = data?.estimated_delivery;
  const from = parseDay(e?.from_date || data?.estimated_delivery_date), to = parseDay(e?.to_date || e?.from_date || data?.estimated_delivery_date);
  if (!from || !to) return null;
  if (data.status === 'delivered') return { from, to, range: from < to, label: 'Entregue', tone: 'ok', official: true };
  const today = startOfToday();
  let label, tone;
  if (today > to) { const n = daysBetween(to, today); label = `${n} dia${n > 1 ? 's' : ''} além da previsão`; tone = 'bad'; }
  else if (today >= from) { label = today.getTime() === to.getTime() ? 'Previsão é para hoje' : 'Dentro da janela de entrega'; tone = 'ok'; }
  else { const n = daysBetween(today, from); label = n === 1 ? 'Falta 1 dia' : `Faltam ${n} dias`; tone = 'ok'; }
  return { from, to, range: from.getTime() !== to.getTime(), label, tone, official: true };
}

// Retorna lista de sinais. Só "overdue" e "carrier" entram no filtro "Problemas ou atrasos".
export function detectFlags(data, opts = {}) {
  if (!data || ['delivered', 'returned'].includes(data.status)) return [];
  const flags = [];
  if (data.status === 'exception') flags.push({ id: 'carrier', tone: 'bad', text: 'Problema identificado pela transportadora', counts: true });
  const eta = etaInfo(data);
  if (eta && eta.tone === 'bad') flags.push({ id: 'overdue', tone: 'bad', text: 'Prazo de entrega ultrapassado', counts: true });
  // Sem movimentação: sinal informativo, só quando NÃO há previsão vigente (previsão futura explica a espera)
  const real = (data.events || []).filter(ev => ev.status !== 'unknown' || ev.courier_status_code);
  const last = real.length ? new Date(real[real.length - 1].timestamp) : (data.status_updated_at ? new Date(data.status_updated_at) : null);
  if (last && !(eta && eta.tone !== 'bad')) {
    const days = Math.floor((Date.now() - last) / 86400000);
    if (days >= (opts.staleDays || 7)) flags.push({ id: 'stale', tone: 'warn', text: `Sem movimentação há ${days} dias`, counts: false });
  }
  return flags;
}
export const hasProblem = (flags) => flags.some(f => f.counts);
