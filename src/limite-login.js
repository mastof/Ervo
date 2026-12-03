// Bloqueio progressivo de login (equipe, portal do paciente e painel admin). Fica em memória (um processo só).
//   5 senhas erradas  → espera de 5 minutos
//   6 e 7             → a resposta pergunta se a pessoa esqueceu a senha
//   8                 → espera de 15 minutos (e de novo a sugestão de redefinir)
//   10                → bloqueio de 24 horas: "entre em contato com um administrador"
// As falhas são contadas ANTES de conferir a senha: pedidos em paralelo não furam o limite (o scrypt é lento
// e, se a contagem fosse depois, 200 pedidos simultâneos passariam todos pela verificação).
// Chaves: `ip|email` (os estágios acima), `email` sozinho (vários IPs atacando a mesma conta: 30 erros/hora →
// 30 min de espera) e `ip` sozinho (um IP tentando muitas contas: 40 erros em 15 min → 15 min de espera).
// Uma redefinição de senha pelo link do e-mail (que prova ser o dono) zera tudo daquele e-mail.

const ESPERA_1 = 5, ESPERA_2 = 15, HORAS_BANIDO = 24;
const FALHAS_ESPERA_1 = 5, FALHAS_ESPERA_2 = 8, FALHAS_BANIDO = 10;
const ESQUECEU_A_PARTIR = FALHAS_ESPERA_1 + 1;
const POR_EMAIL = { limite: 30, janela: 60, espera: 30 };
const POR_IP = { limite: 40, janela: 15, espera: 15 };

const estados = new Map(); // chave → { falhas, ate (bloqueado até), esquece (apaga se ficar parado até) }
const MIN = 60000;

function estado(chave, janelaMin) {
  const agora = Date.now();
  let e = estados.get(chave);
  if (!e || (e.esquece < agora && e.ate < agora)) { e = { falhas: 0, ate: 0, esquece: agora + janelaMin * MIN }; estados.set(chave, e); }
  return e;
}

const minutosAte = (ms) => Math.max(1, Math.ceil((ms - Date.now()) / MIN));
const textoMin = (m) => (m >= 120 ? `${Math.round(m / 60)} horas` : m === 1 ? '1 minuto' : `${m} minutos`);

// resposta 429 padronizada; `esqueci` faz a tela destacar "Esqueceu a senha?", `banido` mostra o contato do suporte
function bloqueio(e, { banido = false, esqueci = false, escopo = '' } = {}) {
  const m = minutosAte(e.ate);
  if (banido) {
    return { banido: true, espera_min: m,
      erro: `Acesso bloqueado por segurança depois de muitas tentativas erradas. ${escopo === 'portal' ? 'Fale com a sua nutricionista para liberar.' : 'Entre em contato com um administrador para liberar.'}` };
  }
  return { espera_min: m, esqueci,
    erro: `Por excesso de tentativas, aguarde ${textoMin(m)} antes de tentar novamente.${esqueci ? ' Esqueceu a senha? Você pode criar uma nova por e-mail.' : ''}` };
}

const chavesDe = (escopo, ip, email) => ({
  par: `${escopo}|${ip}|${email}`,
  email: `${escopo}|e|${email}`,
  ip: `${escopo}|i|${ip}`,
});

// Chamar ANTES de conferir a senha. Devolve { bloqueio } (responder 429) ou { falhou, ok } para chamar depois.
export function tentarLogin(escopo, ip, email) {
  const k = chavesDe(escopo, ip, String(email || '').toLowerCase());
  const agora = Date.now();
  const par = estado(k.par, HORAS_BANIDO * 60);
  const porEmail = estado(k.email, POR_EMAIL.janela);
  const porIp = estado(k.ip, POR_IP.janela);

  if (par.ate > agora) return { bloqueio: bloqueio(par, { banido: par.falhas >= FALHAS_BANIDO, esqueci: par.falhas >= FALHAS_ESPERA_2, escopo }) };
  if (porEmail.ate > agora) return { bloqueio: bloqueio(porEmail, { esqueci: true }) };
  if (porIp.ate > agora) return { bloqueio: bloqueio(porIp) };

  // conta já agora (síncrono, sem await no meio) e, se esta tentativa fecha um estágio, o bloqueio começa JÁ:
  // pedidos em paralelo que chegam depois dela recebem 429 sem conferir a senha. Se ela acertar, ok() desfaz.
  const f = ++par.falhas; // o número DESTA tentativa (os pedidos paralelos mudam par.falhas depois)
  porEmail.falhas += 1; porIp.falhas += 1;
  par.esquece = agora + HORAS_BANIDO * 60 * MIN;
  if (f >= FALHAS_BANIDO) par.ate = agora + HORAS_BANIDO * 60 * MIN;
  else if (f === FALHAS_ESPERA_1) par.ate = agora + ESPERA_1 * MIN;
  else if (f === FALHAS_ESPERA_2) par.ate = agora + ESPERA_2 * MIN;
  if (porEmail.falhas >= POR_EMAIL.limite && porEmail.ate <= agora) porEmail.ate = agora + POR_EMAIL.espera * MIN;
  if (porIp.falhas >= POR_IP.limite && porIp.ate <= agora) porIp.ate = agora + POR_IP.espera * MIN;

  return {
    // senha certa: a tentativa não conta e o bloqueio que ela abriu (se abriu) some
    ok() { par.falhas = 0; par.ate = 0; porEmail.falhas = Math.max(0, porEmail.falhas - 1); porIp.falhas = Math.max(0, porIp.falhas - 1); },
    // nem certa nem errada (ex.: senha do admin certa, falta o código do 2FA): devolve a tentativa
    devolver() {
      if (par.falhas === f) { par.falhas -= 1; if ([FALHAS_ESPERA_1, FALHAS_ESPERA_2].includes(f) || f >= FALHAS_BANIDO) par.ate = 0; }
      porEmail.falhas = Math.max(0, porEmail.falhas - 1); porIp.falhas = Math.max(0, porIp.falhas - 1);
    },
    // senha errada: devolve o que a tela mostra (o bloqueio desta tentativa, ou o aviso de quantas restam)
    falhou() {
      if (f >= FALHAS_BANIDO) {
        console.warn(`[seguranca] login bloqueado ip=${ip} escopo=${escopo}`); // o fail2ban (jail ervo-login) lê esta linha
        return { bloqueio: bloqueio(par, { banido: true, escopo }) };
      }
      if (f === FALHAS_ESPERA_1 || f === FALHAS_ESPERA_2) return { bloqueio: bloqueio(par, { esqueci: f === FALHAS_ESPERA_2 }) };
      const proximo = f < FALHAS_ESPERA_1 ? FALHAS_ESPERA_1 : f < FALHAS_ESPERA_2 ? FALHAS_ESPERA_2 : FALHAS_BANIDO;
      return {
        tentativas_restantes: proximo - f,
        esqueci: f >= ESQUECEU_A_PARTIR,
        ultima: f === FALHAS_BANIDO - 1,
      };
    },
  };
}

// limite simples por chave (ex.: troca de senha por usuário): mesma escada, sem mensagem de "esqueceu"
export function tentarSenhaAtual(usuarioId, ip) { return tentarLogin('senha-atual', ip, `u${usuarioId}`); }

// redefinição pelo link do e-mail: libera aquele e-mail em todos os IPs e escopos
export function liberarEmail(email) {
  const alvo = `|${String(email || '').toLowerCase()}`;
  for (const k of estados.keys()) if (k.endsWith(alvo)) estados.delete(k);
}

setInterval(() => {
  const agora = Date.now();
  for (const [k, e] of estados) if (e.esquece < agora && e.ate < agora) estados.delete(k);
}, 10 * MIN).unref();
