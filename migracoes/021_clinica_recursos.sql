-- O plano Clínica é "tudo do Plus + página própria do consultório e portal do paciente", mas a 018 o deixou só com
-- {site, portal}: faltavam a cor própria nos PDFs e os PDFs sem a marca do Ervo. Continua desativado (fora de venda).
UPDATE planos_assinatura
  SET recursos = '{"site": true, "portal": true, "pdf_cor": true, "pdf_sem_marca": true}'
  WHERE nome = 'Clínica';
