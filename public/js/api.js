
// Camada de serviço do frontend: fala SOMENTE com nosso backend (/api),
// nunca diretamente com a PacoteVício.

export class ApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const MSG = {
  api_key_missing: 'O servidor ainda não tem a chave da API. Configure o .env ou ative o modo demonstração.',
  tracking_not_found: 'Código não encontrado na transportadora (ainda pode não ter sido postado).',
  courier_not_detected: 'Não consegui detectar a transportadora. Escolha-a manualmente.',
  multiple_shipments: 'Esse código tem mais de um envio. Escolha a transportadora manualmente.',
  invalid_tracking_code: 'Código de rastreamento inválido.',
  quota_exceeded: 'A cota mensal da API acabou.',
  phone_verification_required: 'A conta da API exige telefone verificado.',
  local_rate_limited: 'Muitas consultas seguidas. Aguarde um minuto.',
  upstream_unreachable: 'Sem conexão com o serviço de rastreamento.',
};

export async function health() {
  try {
    const r = await fetch('/api/health');
    return await r.json();
  } catch {
    return { ok: false, apiConfigured: false };
  }
}

// O documento é recebido temporariamente, sem ser salvo no objeto da encomenda.
export async function track(parcel, { demo = false, document = '' } = {}) {
  if (demo) {
    return demoTrack(parcel.code);
  }

  const q = parcel.courier && parcel.courier !== 'auto'
    ? `?courier=${encodeURIComponent(parcel.courier)}`
    : '';

  let res;

  try {
    res = await fetch(
      `/api/track/${encodeURIComponent(parcel.code)}${q}`,
      {
        headers: document
          ? { 'X-Tracking-Document': document }
          : {}
      }
    );
  } catch {
    throw new ApiError('offline', 'Sem conexão com o servidor.', 0);
  }

  const body = await res.json().catch(() => ({}));

  if (!res.ok) {
    const code = body?.error?.code || body?.code || `http_${res.status}`;

    throw new ApiError(
      code,
      MSG[code] || body?.error?.message || `Erro ${res.status} na consulta.`,
      res.status
    );
  }

  return body;
}

// ---- MODO DEMONSTRAÇÃO ----
// Dados fictícios, SEMPRE marcados com demo:true e "[DEMO]".

function hash(s) {
  let h = 0;

  for (const c of s) {
    h = (h * 31 + c.charCodeAt(0)) >>> 0;
  }

  return h;
}

function demoTrack(code) {
  const h = hash(code);
  const now = Date.now();
  const day = 86400000;

  const flow = [
    ['collected', 'Objeto postado', 'Recife', 'PE'],
    ['in_transit', 'Objeto em transferência', 'Recife', 'PE'],
    ['in_transit', 'Chegou ao centro de distribuição', 'Salvador', 'BA'],
    ['in_transit', 'Objeto em transferência', 'Belo Horizonte', 'MG'],
    ['out_for_delivery', 'Saiu para entrega ao destinatário', 'São Paulo', 'SP'],
    ['delivered', 'Objeto entregue ao destinatário', 'São Paulo', 'SP']
  ];

  const n = 1 + ((h >>> 4) % flow.length);

  const events = flow.slice(0, n).map((f, i) => ({
    timestamp: new Date(now - (n - i) * day * 0.8).toISOString(),
    status: f[0],
    description: `[DEMO] ${f[1]}`,
    location: {
      country: 'BR',
      state: f[3],
      city: f[2],
      facility: 'Unidade fictícia'
    },
    destination: null,
    courier_status_code: null,
    courier_status_label: null,
    detail: null,
    comment: null,
  }));

  const last = events[events.length - 1];
  const iso = (t) => new Date(t).toISOString().slice(0, 10);

  const lateDemo = h % 4 === 0 && last.status !== 'delivered';

  return {
    demo: true,
    tracking_code: code,
    courier: 'demo',
    status: last.status,
    status_updated_at: last.timestamp,
    service: 'DEMONSTRAÇÃO',
    origin: null,
    destination: null,
    estimated_delivery_date: null,
    estimated_delivery: {
      type: 'range',
      from_date: iso(now + (lateDemo ? -6 : 1) * day),
      to_date: iso(now + (lateDemo ? -3 : 4) * day)
    },
    delivered_at: last.status === 'delivered' ? last.timestamp : null,
    recipient: null,
    events,
  };
}
