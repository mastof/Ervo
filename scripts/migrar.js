// npm run migrar — cria/atualiza as tabelas no PostgreSQL.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(raiz, '.env')); } catch { /* usa as variáveis do ambiente */ }
const { migrar } = await import('../src/migrar.js');
const { pool } = await import('../src/db.js');

try {
  const feitas = await migrar(path.join(raiz, 'migracoes'));
  console.log(feitas.length ? `Migrações aplicadas: ${feitas.join(', ')}` : 'Banco já está atualizado.');
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
