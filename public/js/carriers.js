// Slugs conforme o padrão das rotas da API PacoteVício. Confirme em GET /v1/couriers.
export const CARRIERS = [
  { slug: 'correios', name: 'Correios' },
  { slug: 'jtexpress', name: 'J&T Express Brazil', needsDocument: true },
  { slug: 'shopee', name: 'Shopee' },
  { slug: 'aliexpress', name: 'AliExpress' },
  { slug: 'anjun', name: 'Anjun Express' },
  { slug: 'totalexpress', name: 'Total Express' },
  { slug: 'jadlog', name: 'Jadlog' },
];
export const carrierName = (slug) => slug === 'demo' ? 'Demonstração' : CARRIERS.find(c => c.slug === slug)?.name || (slug ? slug : 'Detectando…');

// Heurística AUXILIAR (nunca infalível): só serve de dica visual até a API responder.
export function hintCarrier(code) {
  if (/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(code)) return 'correios';
  if (/^\d{44}$/.test(code)) return 'jtexpress'; // chave NF-e aceita pela J&T
  if (/^\d{12,15}$/.test(code)) return 'jtexpress'; // padrão numérico comum; pode haver ambiguidade
  return '';
}

export const STATUS = {
  pending: 'Aguardando postagem', collected: 'Postado', in_transit: 'Em trânsito',
  out_for_delivery: 'Saiu para entrega', available_for_pickup: 'Aguardando retirada',
  tax: 'Aguardando tributo', delivered: 'Entregue', exception: 'Problema na entrega',
  returned: 'Devolvido', unknown: 'Sem informação',
};
export const statusLabel = (s) => STATUS[s] || STATUS.unknown;

export const FILTERS = [
  { id: 'all', label: 'Todos' }, { id: 'pending', label: 'Aguardando postagem' },
  { id: 'transit', label: 'Em trânsito' }, { id: 'out', label: 'Saiu para entrega' },
  { id: 'delivered', label: 'Entregues' }, { id: 'problem', label: 'Problemas ou atrasos' },
];
// Em qual filtro cada encomenda entra (um status pode entrar em "problem" também por atraso)
export function groupOf(status) {
  if (['collected', 'in_transit', 'tax'].includes(status)) return 'transit';
  if (['out_for_delivery', 'available_for_pickup'].includes(status)) return 'out';
  if (status === 'delivered') return 'delivered';
  if (['exception', 'returned'].includes(status)) return 'problem';
  return 'pending';
}
export const STEPS = ['Postado', 'Em trânsito', 'Saiu para entrega', 'Entregue'];
const STEP_OF = { collected: 0, in_transit: 1, tax: 1, out_for_delivery: 2, available_for_pickup: 2, delivered: 3 };
export function stepIndex(events = [], status) {
  let max = STEP_OF[status] ?? -1;
  for (const e of events) max = Math.max(max, STEP_OF[e.status] ?? -1);
  return max;
}
