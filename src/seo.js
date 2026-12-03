// SEO: robots.txt, sitemap.xml e llms.txt (um conteúdo para cada tipo de endereço) e as meta tags da página de
// cada consultório escritas no próprio HTML (título, descrição, canonical, Open Graph e schema.org).
// Robôs de busca e as prévias de link (WhatsApp, Instagram, Facebook) não rodam JavaScript: sem isso, todo
// consultório apareceria como "Consultório de nutrição", sem descrição nem imagem.
//   endereço principal (ervo.com.br): o site do Ervo e a política de privacidade são públicos; o sistema não.
//   endereço do consultório (<slug>.ervo.com.br): só a raiz (o site dele) é pública.
//   endereço do painel: nada é indexado.
import { enderecoPrincipal } from './dominios.js';

const TEXTO = 'text/plain; charset=utf-8';
const XML = 'application/xml; charset=utf-8';

// escapa para atributo/texto de HTML e para XML
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// texto dos blocos sem as marcações do editor (*destaque*) e sem espaços sobrando
const limpo = (s) => String(s ?? '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
const curto = (s, n) => { const t = limpo(s); return t.length > n ? `${t.slice(0, n - 1).replace(/\s+\S*$/, '')}…` : t; };
// texto de exemplo dos modelos ([Seu nome], [Instituição]…) não vira descrição pública
const exemplo = (s) => /\[[^\]]+\]/.test(String(s || ''));

function responder(res, req, status, tipo, corpo, extra = {}) {
  res.writeHead(status, { 'Content-Type': tipo, 'Cache-Control': 'public, max-age=3600', ...extra });
  res.end(req.method === 'HEAD' ? undefined : corpo);
}

// ---------- llms.txt (só no endereço principal): o que é o Ervo, para assistentes de IA ----------
const LLMS = (base) => `# Ervo

> Ervo é um sistema web brasileiro para nutricionistas e consultórios de nutrição: prontuário, anamnese,
> antropometria, plano alimentar com a tabela TACO, agenda, financeiro, documentos em PDF com a marca do
> consultório, portal do paciente e página própria do consultório (site em ${base.replace(/^https?:\/\//, '<seu-endereço>.')}).

Funciona no navegador, em português, com os dados de cada consultório isolados (LGPD).

## Páginas
- [Apresentação, recursos, planos e perguntas frequentes](${base}/)
- [Termos de uso](${base}/termos)
- [Política de privacidade](${base}/privacidade)
- [Entrar ou criar conta (teste grátis)](${base}/entrar.html)

## Para quem
- Nutricionistas que atendem sozinhas, em consultório ou online.
- Clínicas com equipe (várias nutricionistas e secretária), cada uma vendo os próprios pacientes.

## Observações
- Os dados dos pacientes não são públicos e não devem ser solicitados.
- Cada consultório pode ter o próprio site em um subdomínio; esses sites são dos consultórios, não do Ervo.
`;

// ---------- robots.txt / sitemap.xml / llms.txt ----------
// tipoHost: 'painel' | 'consultorio' | 'inexistente' | 'principal'; pagina: o que paginaPublicaDoHost devolveu
export function arquivoSeo(req, res, caminho, { tipoHost, pagina }) {
  const base = tipoHost === 'consultorio' && pagina ? pagina.endereco : enderecoPrincipal();
  if (caminho === '/robots.txt') {
    if (tipoHost === 'principal') {
      return responder(res, req, 200, TEXTO, [
        'User-agent: *', 'Allow: /', 'Disallow: /sistema', 'Disallow: /api/', 'Disallow: /entrar.html', 'Disallow: /portal.html',
        'Disallow: /codigo.html', 'Disallow: /index.html', '', `Sitemap: ${base}/sitemap.xml`, ''].join('\n'));
    }
    if (tipoHost === 'consultorio' && pagina && !pagina.padrao) {
      // o Allow mais específico das fotos vale mais que o Disallow de /api/ (as fotos aparecem na busca de imagens)
      return responder(res, req, 200, TEXTO, [
        'User-agent: *', 'Allow: /$', 'Allow: /api/publico/site/imagem/', 'Allow: /api/publico/logo', 'Disallow: /sistema', 'Disallow: /api/',
        'Disallow: /entrar.html', 'Disallow: /portal.html', 'Disallow: /codigo.html', 'Disallow: /index.html', 'Disallow: /site', '',
        `Sitemap: ${base}/sitemap.xml`, ''].join('\n'));
    }
    // painel, endereço inexistente, consultório sem site ou só com o modelo padrão (não publicado): nada para indexar
    return responder(res, req, 200, TEXTO, 'User-agent: *\nDisallow: /\n');
  }
  if (caminho === '/sitemap.xml') {
    let urls = [];
    if (tipoHost === 'principal') urls = [{ loc: `${base}/`, prioridade: '1.0' }, { loc: `${base}/termos`, prioridade: '0.3' }, { loc: `${base}/privacidade`, prioridade: '0.3' }];
    else if (tipoHost === 'consultorio' && pagina && !pagina.padrao) {
      const d = pagina.atualizado_em ? new Date(pagina.atualizado_em) : null;
      urls = [{ loc: `${base}/`, prioridade: '1.0', lastmod: d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : null }];
    } else return responder(res, req, 404, TEXTO, 'Não encontrado');
    const corpo = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) =>
      `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}<priority>${u.prioridade}</priority></url>`).join('\n')}\n</urlset>\n`;
    return responder(res, req, 200, XML, corpo);
  }
  if (caminho === '/llms.txt') {
    if (tipoHost !== 'principal') return responder(res, req, 404, TEXTO, 'Não encontrado');
    return responder(res, req, 200, TEXTO, LLMS(base));
  }
  return responder(res, req, 404, TEXTO, 'Não encontrado');
}

// ---------- meta tags da página do consultório (pagina.html) ----------
// troca o <title> e a descrição genéricos do arquivo e acrescenta canonical, Open Graph, Twitter e schema.org
export function metaDaPagina(html, p) {
  const c = p.consultorio || {};
  const visiveis = (p.pagina?.blocos || []).filter((b) => !b.oculto);
  const destaque = visiveis.find((b) => b.tipo === 'destaque');
  const sobre = visiveis.find((b) => b.tipo === 'sobre');
  const nome = limpo(c.nome || c.nutricionista || 'Consultório de nutrição');
  const titulo = curto(c.nutricionista && c.nome && c.nutricionista !== c.nome ? `${c.nome} · ${c.nutricionista}` : `${nome}${c.especializacao ? ` · ${c.especializacao}` : ''}`, 70);
  const candidatos = [destaque?.subtitulo, destaque?.titulo, sobre?.texto, c.especializacao && `${nome}: ${c.especializacao}`, `${nome}: consultório de nutrição. Agende sua consulta.`];
  const descricao = curto(candidatos.find((t) => limpo(t) && !exemplo(t)) || '', 160);
  const url = `${p.endereco}/`;
  // imagem da prévia: a foto do destaque (maior) ou a logo; sem nenhuma, a prévia fica só com o texto
  const fotoDestaque = destaque?.imagem ? `${p.endereco}/api/publico/site/imagem/${destaque.imagem}` : null;
  const logo = c.tem_logo ? `${p.endereco}/api/publico/logo?v=${encodeURIComponent(c.logo_versao ?? '')}` : null;
  const imagem = fotoDestaque || logo;

  const numero = String(c.whatsapp || c.telefone || '').replace(/\D/g, '');
  const telefone = numero.length === 10 || numero.length === 11 ? `+55${numero}` : numero ? `+${numero}` : undefined;
  const instagram = c.instagram ? `https://instagram.com/${String(c.instagram).replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/$/, '')}` : null;
  const site = c.site ? (/^https?:\/\//i.test(c.site) ? c.site : `https://${c.site}`) : null;
  const schema = {
    '@context': 'https://schema.org',
    '@type': ['MedicalBusiness', 'LocalBusiness'],
    name: nome,
    url,
    description: descricao || undefined,
    image: imagem || undefined,
    logo: logo || undefined,
    telephone: telefone,
    email: c.email || undefined,
    address: c.endereco ? { '@type': 'PostalAddress', streetAddress: limpo(c.endereco), addressCountry: 'BR' } : undefined,
    medicalSpecialty: 'https://schema.org/DietNutrition', // valor da lista do schema.org (não texto livre)
    sameAs: [instagram, site].filter(Boolean),
    employee: c.nutricionista ? { '@type': 'Person', name: limpo(c.nutricionista), jobTitle: 'Nutricionista', ...(c.crn ? { identifier: limpo(c.crn) } : {}) } : undefined,
  };
  if (!schema.sameAs.length) delete schema.sameAs;
  // "</" dentro do JSON fecharia o <script> antes da hora
  const jsonLd = JSON.stringify(schema).replace(/</g, '\\u003c');

  const tags = [
    `<link rel="canonical" href="${esc(url)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:locale" content="pt_BR">`,
    `<meta property="og:site_name" content="${esc(nome)}">`,
    `<meta property="og:title" content="${esc(titulo)}">`,
    descricao ? `<meta property="og:description" content="${esc(descricao)}">` : '',
    `<meta property="og:url" content="${esc(url)}">`,
    imagem ? `<meta property="og:image" content="${esc(imagem)}">` : '',
    `<meta name="twitter:card" content="${fotoDestaque ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${esc(titulo)}">`,
    descricao ? `<meta name="twitter:description" content="${esc(descricao)}">` : '',
    imagem ? `<meta name="twitter:image" content="${esc(imagem)}">` : '',
    `<script type="application/ld+json">${jsonLd}</script>`,
  ].filter(Boolean).join('\n');

  return String(html)
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(titulo)}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(descricao || `${nome}: consultório de nutrição.`)}">\n${tags}`);
}
