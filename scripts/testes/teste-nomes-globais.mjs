// Os scripts de public/ são carregados em sequência no index.html e dividem o mesmo escopo global.
// Um "const x" declarado em dois arquivos faz o segundo arquivo inteiro falhar ("already declared") —
// e tudo o que ele define some (já derrubou a Agenda uma vez). Este teste lista declarações repetidas.
// Não precisa do servidor: node scripts/testes/teste-nomes-globais.mjs
import fs from 'node:fs';

const raiz = new URL('../../public/', import.meta.url);
// o painel da plataforma fica fora de public/ (privado/painel): o admin.js mora lá, o resto vem de public/
const painel = new URL('../../privado/painel/', import.meta.url);
const paginas = ['index.html', 'portal.html', 'entrar.html', 'pagina.html', 'site.html', '404.html'].map((p) => [p, raiz]).concat([['admin.html', painel]]);
let falhas = 0;
for (const [pagina, pasta] of paginas) {
  let html;
  try { html = fs.readFileSync(new URL(pagina, pasta), 'utf8'); } catch { console.log(`FALHOU ${pagina}: página não encontrada`); falhas++; continue; }
  const scripts = [...html.matchAll(/<script src="([^"?]+)/g)].map((m) => m[1]).filter((s) => !/^https?:/.test(s));
  const onde = new Map();
  for (const s of scripts) {
    let js;
    try { js = fs.readFileSync(new URL(s, pasta), 'utf8'); } catch {
      try { js = fs.readFileSync(new URL(s, raiz), 'utf8'); } catch { continue; }
    }
    for (const m of js.matchAll(/^(?:async function|function|const|let|class|var)\s+([A-Za-z_$][\w$]*)/gm)) {
      if (!onde.has(m[1])) onde.set(m[1], []);
      onde.get(m[1]).push(s);
    }
  }
  const repetidos = [...onde].filter(([, l]) => l.length > 1);
  if (repetidos.length) falhas += repetidos.length;
  console.log(`${repetidos.length ? 'FALHOU' : 'OK    '} ${pagina}: ${scripts.length} scripts${repetidos.length ? ` — repetidos: ${repetidos.map(([n, l]) => `${n} (${l.join(', ')})`).join('; ')}` : ', nenhum nome global repetido'}`);
}
console.log(falhas ? `\n${falhas} nome(s) repetido(s).` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
