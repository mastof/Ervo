// Captcha próprio do "Entre em contato" (o CSP só aceita script do próprio site: reCAPTCHA, hCaptcha e Turnstile não
// carregam). Cinco dígitos pintados pixel a pixel num PNG (rasterizado aqui mesmo, sem biblioteca): a imagem não tem
// estrutura nenhuma para um robô ler (um SVG entregaria cada dígito pelo número e pelo formato dos traços). Cada dígito
// tem traço tremido, giro, escala, cor e posição sorteados; a linha ondula, há riscos e pontos da mesma cor por cima e
// a imagem inteira passa por uma distorção de onda na amostragem.
// O desafio fica só na memória do servidor (hash da resposta), vale 10 minutos, aceita UMA tentativa (certa ou errada,
// é apagado) e só vale depois de 3 segundos (robô responde na hora).
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const VALIDADE_MS = 10 * 60000;
const TEMPO_MINIMO_MS = 3000;
const MAXIMO = 5000; // desafios guardados ao mesmo tempo (os mais velhos saem primeiro)
const DIGITOS = 5;
// Só para os testes automáticos, fora de produção (sem cookie seguro): todo desafio passa a ter esta resposta
const RESPOSTA_FIXA = process.env.COOKIE_SECURE !== '1' && /^\d{5}$/.test(process.env.CAPTCHA_TESTE || '') ? process.env.CAPTCHA_TESTE : null;
if (RESPOSTA_FIXA) console.warn('[captcha] CAPTCHA_TESTE ligado: todos os desafios têm a mesma resposta (só para testes locais).');

const L = 230, A = 76;       // tamanho na tela
const ESCALA = 2;            // pintado em dobro: nítido em tela de celular
const W = L * ESCALA, H = A * ESCALA;

// traços de cada dígito numa grade de 10 x 16 (y para baixo); cada traço é uma linha que passa pelos pontos
const oval = (cx, cy, rx, ry, n = 14) => Array.from({ length: n + 1 }, (_, i) => [cx + rx * Math.sin((i / n) * 2 * Math.PI), cy - ry * Math.cos((i / n) * 2 * Math.PI)]);
const GLIFOS = {
  0: [oval(5, 8, 4, 7)],
  1: [[[2.5, 4.5], [6, 1], [6, 15]], [[2.5, 15], [9, 15]]],
  2: [[[1.5, 4.5], [3, 2], [5.2, 1], [7.6, 2], [8.6, 4.6], [7.6, 7.6], [1.5, 15], [9.2, 15]]],
  3: [[[1.4, 2.6], [4, 1], [7, 1.4], [8.6, 4], [7, 7], [4, 8], [7.6, 9], [9, 12], [7, 14.6], [4, 15], [1.4, 13.4]]],
  4: [[[7, 15], [7, 1], [1, 11], [9.6, 11]]],
  5: [[[8.6, 1], [2.2, 1], [1.6, 7.2], [4.2, 6.2], [7, 6.6], [9, 9.6], [8, 13.6], [5, 15], [1.4, 14]]],
  6: [[[8, 2], [5.6, 1], [3, 2.6], [1.5, 6], [1.5, 11], [3, 14.5], [5.6, 15], [8, 13.6], [8.6, 10.6], [7, 8], [4.5, 7.6], [1.8, 9.6]]],
  7: [[[1, 1], [9.2, 1], [4.2, 15]]],
  8: [oval(5, 4.4, 3.3, 3.4), oval(5, 11.4, 4, 3.6)],
  9: [[[8.2, 6], [6.6, 8], [4, 8.5], [2, 7], [1.5, 4.5], [3, 1.8], [5.6, 1], [7.9, 2.5], [8.6, 6], [8, 11], [6, 14.5], [3, 15], [1.4, 13.8]]],
};
const RETOS = '147'; // dígitos de canto vivo: traço reto, sem arredondar
const CORES = [[19, 57, 47], [47, 116, 100], [31, 79, 67], [61, 90, 30], [75, 58, 107], [107, 58, 42]];

// o desenho só muda a aparência; o número em si vem do crypto.randomInt (novoDesafio)
const acaso = (a, b) => a + Math.random() * (b - a);
const umDe = (lista) => lista[Math.floor(Math.random() * lista.length)];

// curva suave pelos pontos (passa pelos pontos médios), devolvida como pontos bem próximos
function amostrar(pts, reto) {
  if (reto || pts.length < 3) return pts;
  const saida = [pts[0]];
  let ini = pts[0];
  for (let i = 1; i < pts.length - 1; i++) {
    const c = pts[i], fim = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2];
    for (let s = 1; s <= 6; s++) {
      const t = s / 6, u = 1 - t;
      saida.push([u * u * ini[0] + 2 * u * t * c[0] + t * t * fim[0], u * u * ini[1] + 2 * u * t * c[1] + t * t * fim[1]]);
    }
    ini = fim;
  }
  saida.push(pts[pts.length - 1]);
  return saida;
}
const bezier = (p0, p1, p2, p3, n = 40) => Array.from({ length: n + 1 }, (_, s) => {
  const t = s / n, u = 1 - t;
  return [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]);
});

// traço grosso com borda suave: cobertura de cada pixel pela distância até o segmento mais perto (sem somar nas
// emendas), depois mistura a cor uma vez só. Pontos e raio em coordenadas da tela (1x).
const cobertura = new Float32Array(W * H);
function traco(px, pontos, raio, cor, opacidade) {
  const p = pontos.map(([x, y]) => [x * ESCALA, y * ESCALA]);
  const r = raio * ESCALA;
  let bx0 = W, by0 = H, bx1 = -1, by1 = -1;
  for (let k = 0; k === 0 || k < p.length - 1; k++) {
    const [x0, y0] = p[k], [x1, y1] = p[Math.min(k + 1, p.length - 1)];
    const minx = Math.max(0, Math.floor(Math.min(x0, x1) - r - 1)), maxx = Math.min(W - 1, Math.ceil(Math.max(x0, x1) + r + 1));
    const miny = Math.max(0, Math.floor(Math.min(y0, y1) - r - 1)), maxy = Math.min(H - 1, Math.ceil(Math.max(y0, y1) + r + 1));
    if (minx > maxx || miny > maxy) continue;
    bx0 = Math.min(bx0, minx); by0 = Math.min(by0, miny); bx1 = Math.max(bx1, maxx); by1 = Math.max(by1, maxy);
    const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy;
    for (let y = miny; y <= maxy; y++) {
      for (let x = minx; x <= maxx; x++) {
        const qx = x + 0.5 - x0, qy = y + 0.5 - y0;
        const t = l2 ? Math.max(0, Math.min(1, (qx * dx + qy * dy) / l2)) : 0;
        const ex = qx - t * dx, ey = qy - t * dy;
        const c = r + 0.5 - Math.sqrt(ex * ex + ey * ey);
        if (c > 0) { const i = y * W + x; const v = c > 1 ? 1 : c; if (v > cobertura[i]) cobertura[i] = v; }
      }
    }
  }
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const i = y * W + x, c = cobertura[i];
      if (!c) continue;
      cobertura[i] = 0;
      const a = c * opacidade, j = i * 3;
      px[j] += (cor[0] - px[j]) * a; px[j + 1] += (cor[1] - px[j + 1]) * a; px[j + 2] += (cor[2] - px[j + 2]) * a;
    }
  }
}

// PNG à mão: assinatura + IHDR + IDAT (linhas com filtro 0, comprimidas pelo zlib) + IEND, com CRC32 em cada pedaço
const TABELA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = TABELA_CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function pedaco(tipo, dados) {
  const corpo = Buffer.concat([Buffer.from(tipo, 'ascii'), dados]);
  const tam = Buffer.alloc(4), crc = Buffer.alloc(4);
  tam.writeUInt32BE(dados.length);
  crc.writeUInt32BE(crc32(corpo));
  return Buffer.concat([tam, corpo, crc]);
}
function png(rgb, w, h) {
  const linhas = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) rgb.copy(linhas, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); // byte 0 de cada linha = filtro 0
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8 bits, RGB (compressão, filtro e entrelaçamento: 0)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pedaco('IHDR', ihdr), pedaco('IDAT', zlib.deflateSync(linhas, { level: 9 })), pedaco('IEND', Buffer.alloc(0))]);
}

// devolve o PNG (Buffer) com os dígitos do texto
export function desenhar(texto) {
  const px = new Float32Array(W * H * 3);
  // fundo claro com um leve degradê sorteado
  const f0 = [243, 248, 239], f1 = [acaso(226, 242), acaso(234, 248), acaso(224, 240)];
  for (let x = 0; x < W; x++) {
    const t = x / W, cor = [0, 1, 2].map((k) => f0[k] + (f1[k] - f0[k]) * t);
    for (let y = 0; y < H; y++) { const j = (y * W + x) * 3; px[j] = cor[0]; px[j + 1] = cor[1]; px[j + 2] = cor[2]; }
  }
  // riscos finos de fundo
  for (let i = 0; i < 3; i++) {
    traco(px, bezier([acaso(-10, 20), acaso(8, A - 8)], [acaso(40, 90), acaso(0, A)], [acaso(130, 190), acaso(0, A)], [acaso(210, 240), acaso(8, A - 8)]),
      acaso(0.5, 0.9), umDe(CORES), acaso(0.3, 0.5));
  }
  // dígitos
  const onda = { a: acaso(2, 4.5), f: acaso(0.025, 0.05), fase: acaso(0, 6.28) };
  const unidade = acaso(2.4, 2.75);
  [...texto].forEach((c, i) => {
    const giro = (acaso(-18, 18) * Math.PI) / 180, escala = acaso(0.88, 1.12);
    const cx = 26 + i * 44 + acaso(-4, 4), cy = A / 2 + acaso(-5, 5);
    const cor = umDe(CORES), raio = acaso(1.3, 1.8);
    for (const linha of GLIFOS[c]) {
      const pts = linha.map(([x, y]) => {
        const dx = (x - 5 + acaso(-0.45, 0.45)) * unidade * escala, dy = (y - 8 + acaso(-0.45, 0.45)) * unidade * escala;
        const rx = cx + dx * Math.cos(giro) - dy * Math.sin(giro), ry = cy + dx * Math.sin(giro) + dy * Math.cos(giro);
        return [rx, ry + onda.a * Math.sin(rx * onda.f + onda.fase)];
      });
      traco(px, amostrar(pts, RETOS.includes(c)), raio, cor, 1);
    }
  });
  // riscos e pontos por cima, nas mesmas cores dos dígitos
  for (let i = 0; i < 2; i++) {
    traco(px, bezier([acaso(0, 30), acaso(15, A - 15)], [acaso(60, 100), acaso(-10, A + 10)], [acaso(130, 170), acaso(-10, A + 10)], [acaso(200, 230), acaso(15, A - 15)]),
      acaso(0.6, 1), umDe(CORES), acaso(0.55, 0.8));
  }
  for (let i = 0; i < 70; i++) traco(px, [[acaso(2, L - 2), acaso(2, A - 2)]], acaso(0.4, 1), umDe(CORES), acaso(0.3, 0.7));

  // distorção de onda na amostragem (bilinear) e passagem para bytes
  const sai = Buffer.alloc(W * H * 3);
  const ax = acaso(1, 2) * ESCALA, ay = acaso(1, 2) * ESCALA, fx = acaso(0.03, 0.06) / ESCALA, fy = acaso(0.05, 0.09) / ESCALA;
  const f1x = acaso(0, 6.28), f1y = acaso(0, 6.28);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const sx = Math.min(W - 1.001, Math.max(0, x + ax * Math.sin(y * fy + f1x)));
      const sy = Math.min(H - 1.001, Math.max(0, y + ay * Math.sin(x * fx + f1y)));
      const x0 = Math.floor(sx), y0 = Math.floor(sy), tx = sx - x0, ty = sy - y0;
      const a = (y0 * W + x0) * 3, b = a + 3, c = a + W * 3, d = c + 3, o = (y * W + x) * 3;
      for (let k = 0; k < 3; k++) {
        const v = (px[a + k] * (1 - tx) + px[b + k] * tx) * (1 - ty) + (px[c + k] * (1 - tx) + px[d + k] * tx) * ty;
        sai[o + k] = v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
      }
    }
  }
  return png(sai, W, H);
}

const desafios = new Map(); // id → { hash, criado }
const hashDe = (id, resposta) => crypto.createHash('sha256').update(`${id}:${resposta}`).digest();

export function novoDesafio() {
  const resposta = RESPOSTA_FIXA || Array.from({ length: DIGITOS }, () => crypto.randomInt(0, 10)).join('');
  const id = crypto.randomBytes(18).toString('base64url');
  while (desafios.size >= MAXIMO) desafios.delete(desafios.keys().next().value);
  desafios.set(id, { hash: hashDe(id, resposta), criado: Date.now() });
  return { id, digitos: DIGITOS, imagem: `data:image/png;base64,${desenhar(resposta).toString('base64')}` };
}

// 'ok' | 'expirado' (não existe, já usado ou passou de 10 min) | 'rapido' (antes de 3 s) | 'errado'
export function conferirDesafio(id, resposta) {
  const d = typeof id === 'string' && id.length <= 40 ? desafios.get(id) : null;
  if (!d) return 'expirado';
  desafios.delete(id); // uma tentativa só, certa ou errada
  const idade = Date.now() - d.criado;
  if (idade > VALIDADE_MS) return 'expirado';
  if (idade < TEMPO_MINIMO_MS) return 'rapido';
  const limpa = String(resposta ?? '').replace(/\D/g, '').slice(0, 10);
  return crypto.timingSafeEqual(hashDe(id, limpa), d.hash) ? 'ok' : 'errado';
}

setInterval(() => {
  const limite = Date.now() - VALIDADE_MS;
  for (const [id, d] of desafios) if (d.criado < limite) desafios.delete(id);
}, 60000).unref();
