// Manda um e-mail para todos os administradores ativos da plataforma (avisos do servidor: teste de backup, monitor).
// Uso: node scripts/avisar-admins.mjs "Assunto" "Texto do aviso"
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(raiz, '.env')); } catch { /* usa as variáveis do ambiente */ }
const { pool } = await import('../src/db.js');
const { enviarEmail } = await import('../src/email.js');

const [assunto, texto] = [String(process.argv[2] || '').trim(), String(process.argv[3] || '').trim()];
if (!assunto || !texto) {
  console.error('Uso: node scripts/avisar-admins.mjs "Assunto" "Texto do aviso"');
  process.exit(1);
}
try {
  const { rows } = await pool.query('SELECT email FROM admins WHERE ativo = 1');
  for (const { email } of rows) {
    await enviarEmail({ para: email, assunto: `Ervo · ${assunto}`.slice(0, 150), titulo: assunto, paragrafos: [texto], rodape: 'Aviso automático do servidor do Ervo.' });
  }
  console.log(`Aviso enviado para ${rows.length} administrador(es).`);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
