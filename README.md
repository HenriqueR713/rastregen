# Rastreador Inteligente de Encomendas

PWA de rastreamento universal, **sem login**: encomendas ficam no navegador (LocalStorage + IndexedDB). Frontend em HTML/CSS/JS puro; backend Node.js **sem dependências** (só para guardar a chave da API).

## Como rodar
Requer Node 18+.
```bash
cp .env.example .env      # Windows: copy .env.example .env
# edite o .env e coloque PACOTEVICIO_API_KEY=sua_chave
npm start                 # http://localhost:3000
```
Chave gratuita: https://painel.pacotevicio.dev/ (plano Básico: 1.000 consultas/mês, exige telefone verificado e a atribuição ao PacoteVício, que o app já exibe e preserva).
Sem chave? Ative **Configurações > Modo demonstração** (dados fictícios, sempre marcados "DEMO").

## Mascote
Copie a imagem para `public/assets/imagens/icons/gato.png` (aceita .webp/.svg/.jpg/.gif). Sem ela, aparece um emoji.

## Estrutura
- `server.js` + `src/services/pacotevicio.js`: proxy `/api/track/:codigo` (valida entrada, cache de 5 min, limite de 30 req/min por IP, chave só no servidor).
- `public/js/`: `storage` (LS + IndexedDB + reconciliação), `api` (serviço + demo), `carriers`, `delay` (atrasos/previsão), `notify`, `map` (Leaflet), `app` (UI).
- `public/sw.js` + `manifest.json`: PWA instalável, cache offline dos arquivos e dos dados salvos.

## Status das funcionalidades
**Operam sem API:** painel, filtros, busca instantânea, adicionar/excluir (com confirmação)/editar apelido, duplicados bloqueados, copiar código, notificações internas, armazenamento local, PWA/offline, modo demonstração.
**Dependem da API (chave no .env):** status real, linha do tempo, previsão oficial, detecção da transportadora, atrasos, mapa.
**Exigem infraestrutura extra:** atualização com o app fechado (precisaria de Web Push + servidor guardando assinaturas). Hoje o app atualiza e notifica **só enquanto está aberto**.

## Decisões técnicas
- **Transportadora:** a API detecta pelo formato do código. O padrão local (`carriers.js`) é só dica visual e nunca bloqueia: o usuário pode escolher manualmente. **J&T** exige CPF/CNPJ do destinatário (cabeçalho `X-Tracking-Document`); o campo aparece ao escolher J&T e fica só no seu navegador.
- **Previsão:** só a oficial (`estimated_delivery`). Não há estimativa própria: sem método confiável, seria inventar datas.
- **Atrasos:** "prazo ultrapassado" (previsão vencida) e "problema da transportadora" entram em *Problemas ou atrasos*. "Sem movimentação há N dias" (7+, só sem previsão vigente) é um aviso, não classifica como atrasada.
- **Mapa:** Leaflet + OpenStreetMap; cidades geocodificadas via Nominatim (1 req/s, cache no IndexedDB). Pino = centro da cidade, avisado como aproximado. Sem cidades, mostra mensagem.
- **Cota:** consulta manual a cada 60 s por encomenda; automática a cada 15 min (só pendentes, app aberto).
- **Permissão de notificação** só é pedida ao ativar a opção em Configurações.

## Verificar antes de produção
Os slugs das transportadoras (`public/js/carriers.js`) seguem as rotas documentadas (`jtexpress` confirmado); confira os demais em `GET /v1/couriers`. O formato exato do JSON de erro foi tratado de forma defensiva. As fontes/Leaflet vêm de CDN (Google Fonts, unpkg).
