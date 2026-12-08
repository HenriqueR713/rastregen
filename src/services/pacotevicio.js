
// Camada de serviço da API PacoteVício.
// A chave da API fica SOMENTE no backend.

const crypto = require('crypto');

const BASE = () =>
  process.env.PACOTEVICIO_BASE_URL || 'https://api.pacotevicio.dev';

const KEY = () =>
  process.env.PACOTEVICIO_API_KEY || '';

const CODE_RE = /^[A-Za-z0-9-]{1,44}$/;
const COURIER_RE = /^[a-z0-9_-]{1,30}$/;
const DOCUMENT_RE = /^(?:\d{11}|\d{14})$/;

const cache = new Map(); // Cache temporário no servidor.
const TTL = 5 * 60 * 1000;

function isConfigured() {
  return KEY().length > 0;
}

async function track({ code, courier, document }) {
  if (!CODE_RE.test(code)) {
    return {
      status: 400,
      body: {
        error: {
          code: 'invalid_tracking_code',
          message: 'Código inválido.'
        }
      }
    };
  }

  if (courier && !COURIER_RE.test(courier)) {
    return {
      status: 400,
      body: {
        error: {
          code: 'courier_not_supported',
          message: 'Transportadora inválida.'
        }
      }
    };
  }

  if (!isConfigured()) {
    return {
      status: 503,
      body: {
        error: {
          code: 'api_key_missing',
          message: 'Chave da API não configurada no servidor.'
        }
      }
    };
  }

  // Valida o documento antes de utilizá-lo.
  if (document && !DOCUMENT_RE.test(document)) {
    return {
      status: 400,
      body: {
        error: {
          code: 'invalid_document',
          message: 'CPF ou CNPJ inválido.'
        }
      }
    };
  }

  // Usa hash para não manter o CPF/CNPJ em texto puro na chave do cache.
  const documentHash = document
    ? crypto.createHash('sha256').update(document).digest('hex')
    : '';

  const cacheKey = [
    courier || 'auto',
    code.toUpperCase(),
    documentHash
  ].join('|');

  const hit = cache.get(cacheKey);

  if (hit && Date.now() - hit.ts < TTL) {
    return {
      status: 200,
      body: hit.body,
      cached: true
    };
  }

  const route = courier
    ? `/v1/track/${courier}/${code}`
    : `/v1/track/${code}`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 55000);

  try {
    const headers = {
      'X-API-Key': KEY(),
      Accept: 'application/json'
    };

    // O documento é utilizado somente durante a requisição.
    if (document) {
      headers['X-Tracking-Document'] = document;
    }

    const res = await fetch(
      `${BASE()}${route}?retry_level=medium`,
      {
        headers,
        signal: ctrl.signal
      }
    );

    const body = await res.json().catch(() => ({
      error: {
        code: 'bad_upstream',
        message: 'Resposta inválida da API.'
      }
    }));

    if (res.ok) {
      cache.set(cacheKey, {
        ts: Date.now(),
        body
      });
    }

    return {
      status: res.status,
      body
    };

  } catch (e) {
    return {
      status: 504,
      body: {
        error: {
          code: 'upstream_unreachable',
          message: 'Não foi possível falar com a API de rastreamento.'
        }
      }
    };

  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  track,
  isConfigured
};
