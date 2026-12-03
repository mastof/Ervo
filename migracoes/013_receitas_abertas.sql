-- Receitas abertas ou fechadas: cada nutricionista decide, receita por receita.
--   aberta  = todo o consultório vê e usa (só quem criou — ou a responsável — edita e exclui)
--   fechada = só quem criou vê (a responsável da conta, "dono", vê e mexe em todas)
-- Vale com o modo clínica ligado ou desligado: "fechada" é uma escolha da nutricionista, não do modo.

-- A migração roda sem app.conta_id: desliga o FORCE durante a mudança (a checagem da chave estrangeira e o UPDATE
-- passariam pelo RLS) e religa no fim — tudo dentro da transação da migração, como na 007.
ALTER TABLE receitas NO FORCE ROW LEVEL SECURITY;

ALTER TABLE receitas
  ADD COLUMN nutricionista_id integer REFERENCES usuarios(id) ON DELETE SET NULL DEFAULT usuario_atual(),
  ADD COLUMN aberta boolean NOT NULL DEFAULT false;
CREATE INDEX receitas_nutri ON receitas (conta_id, nutricionista_id);

-- receitas que já existem eram compartilhadas: continuam abertas e passam a ser da responsável da conta.
UPDATE receitas r SET aberta = true, nutricionista_id =
  (SELECT u.id FROM usuarios u WHERE u.conta_id = r.conta_id AND u.papel = 'dono' ORDER BY u.id LIMIT 1);
ALTER TABLE receitas FORCE ROW LEVEL SECURITY;

-- a responsável da conta (ou um processo sem usuário: scripts, exportação do painel admin)
CREATE FUNCTION responsavel_atual() RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT usuario_atual() IS NULL
       OR EXISTS (SELECT 1 FROM usuarios WHERE id = usuario_atual() AND papel = 'dono' AND conta_id = conta_atual()) $$;

DROP POLICY isolamento ON receitas;
-- ver: as abertas do consultório, as próprias e (responsável) todas
CREATE POLICY receitas_ver ON receitas FOR SELECT
  USING (conta_id = conta_atual() AND (aberta OR nutricionista_id = usuario_atual() OR responsavel_atual()));
-- criar: sempre em nome de quem está logado
CREATE POLICY receitas_criar ON receitas FOR INSERT
  WITH CHECK (conta_id = conta_atual() AND (nutricionista_id = usuario_atual() OR responsavel_atual()));
-- editar e excluir: só a própria (a responsável, todas); ninguém transfere a receita para outra pessoa
CREATE POLICY receitas_editar ON receitas FOR UPDATE
  USING (conta_id = conta_atual() AND (nutricionista_id = usuario_atual() OR responsavel_atual()))
  WITH CHECK (conta_id = conta_atual() AND (nutricionista_id = usuario_atual() OR responsavel_atual()));
CREATE POLICY receitas_excluir ON receitas FOR DELETE
  USING (conta_id = conta_atual() AND (nutricionista_id = usuario_atual() OR responsavel_atual()));
