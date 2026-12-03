// Catálogo de exames — transcrito da "Planilha Assertiva".
// ideal: '<99' | '>60' | '>=1' | '<=300' | '45-55'  (ou { F: ..., M: ..., padrao: ... } quando depende do sexo)
// calc: marcadores calculados a partir de outros (não são digitados)
// nota: interpretação/observações que estavam nos comentários da planilha

const CATALOGO_EXAMES = [
  {
    id: 'serie_vermelha', titulo: 'Série Vermelha', icone: '🩸',
    itens: [
      { id: 'hemacias', nome: 'Hemácias', nota: 'Alta:\n• Gestantes\n• Hiperinsulinemia\n• Pessoas que correm' },
      { id: 'hemoglobina', nome: 'Hemoglobina', un: 'g/dL', nota: 'Valor de referência válido para quem não menstrua ou homem.\nSe tiver fluxo menstrual mais alto, avaliar ferritina se está baixando.\n\nBaixa = Def. B12, B5, B6, B2, Zinco e Ferro (possível intoxicação por chumbo caso tenha o quadro cronicamente).\nHemoglobina alta = aumenta estresse oxidativo!' },
      { id: 'hematocrito', nome: 'Hematócrito', un: '%', nota: 'Ideal: 3x Hemoglobina\n\nAlto = sangue mais concentrado (precisa beber mais água)\nBaixo = hemodiluição (verificar pH urinário)' },
      { id: 'vcm', nome: 'VCM', un: 'fL', ideal: '80-90', nota: '> 90: def. de B12 e B9\n< 80: problemas na síntese do heme (B12, B5, B6, B2, zinco, ferro e cromo) ou intoxicação por metais pesados (chumbo).' },
      { id: 'chcm', nome: 'CHCM', un: 'g/dL' },
      { id: 'rdw', nome: 'RDW', un: '%', ideal: '<13', nota: 'Ótimo marcador inflamatório e cardiovascular – quanto maior o nível de RDW, maior o nível de TG.' },
    ],
  },
  {
    id: 'serie_branca', titulo: 'Série Branca', icone: '🛡️',
    itens: [
      { id: 'leucocitos', nome: 'Leucócitos', un: '/mm³', ideal: '5000-6500', nota: 'ALTO: estresse, cetoacidose diabética.\nBAIXO: def. B9 e B12, resposta adrenérgica baixa (verificar se LDL está alto e cansaço crônico).' },
      { id: 'linfocitos', nome: 'Linfócitos', un: '%', ideal: '25-35', nota: 'BAIXO: def. de B9, B12, Vit A, Vit D, Zinco e Ferro.' },
      { id: 'eosinofilos', nome: 'Eosinófilos', un: '%', ideal: '<2', nota: '2–4: Disbiose\n5–7: Hipersensibilidade tardia\n> 7: Parasitose' },
      { id: 'monocitos', nome: 'Monócitos', un: '%', ideal: '<8', nota: 'Indicador inflamatório.' },
      { id: 'neutrofilos', nome: 'Neutrófilos / Segmentados', un: '%', ideal: '45-55', nota: 'ALTO: disbiose, baixo pH urinário, verificar marcadores inflamatórios.\nInflamação, infecção bacteriana e fúngica.' },
      { id: 'neut_linf', nome: 'Relação Neut/Linf', ideal: '<1.5', calc: (v) => div(v.neutrofilos, v.linfocitos), formula: 'Neutrófilos ÷ Linfócitos', nota: 'Marcador precoce de disfunção endotelial (como começa a placa de ateroma).' },
      { id: 'plaquetas', nome: 'Plaquetas', un: '/mm³', ideal: '<300000', nota: 'Comparar o indivíduo com ele mesmo.' },
      { id: 'vpm', nome: 'Vol. Plaquetário (VPM)', un: 'fL', ideal: '6-10', nota: 'Quando alto checar def. de Vit D.' },
    ],
  },
  {
    id: 'hepatico', titulo: 'Funcionamento Hepático', icone: '🫀',
    itens: [
      { id: 'tgo', nome: 'AST / TGO', un: 'U/L', ideal: '<20', nota: 'Alta: deficiência de B6, Zinco, magnésio. Hipertrofia.' },
      { id: 'tgp', nome: 'ALT / TGP', un: 'U/L', ideal: '<20', nota: 'Indica morte de células hepáticas.' },
      { id: 'ggt', nome: 'GGT', un: 'U/L', ideal: '<16', nota: 'Avalia consumo de antioxidantes.\nMarcador de estresse oxidativo (verificar ácido úrico alto e selênio baixo).\nAumenta no emagrecimento devido à oxidação do tecido adiposo.' },
      { id: 'fa', nome: 'Fosfatase Alcalina (FA)', un: 'U/L', ideal: '50-136', nota: 'Verificar marcadores hepáticos e PTH.\nPode aumentar quando ocorre pico de crescimento ósseo (crianças, gestantes ou recuperação de fraturas).\n\nSe GGT alta → dano hepático e biliar.\nSe GGT baixa → perda óssea.' },
      { id: 'albumina', nome: 'Albumina', un: 'g/dL', ideal: '3.5-5', nota: 'Quando baixa causa retenção de líquidos (atenção em hepatopatas!).\nBaixa condução de hormônios.' },
      { id: 'bili_total', nome: 'Bilirrubina Total', un: 'mg/dL', ideal: '0.2-1.2', nota: 'Alto: disfunção hepática e biliar, Síndrome de Gilbert e hemólise aumentada (inflamação, infecção, oxidação).' },
      { id: 'bili_indireta', nome: 'Bilirrubina Indireta', un: 'mg/dL', ideal: '<0.9' },
      { id: 'bili_direta', nome: 'Bilirrubina Direta', un: 'mg/dL', ideal: '<0.3' },
      { id: 'ggt_fa', nome: 'GGT / FA', ideal: '<2.5', calc: (v) => div(v.ggt, v.fa), formula: 'GGT ÷ FA', nota: 'Acima desse valor indica abuso de álcool.' },
      { id: 'alt_ast', nome: 'ALT / AST', ideal: '<=1', calc: (v) => div(v.tgp, v.tgo), formula: 'TGP ÷ TGO', nota: '> 1: indica fibrose\n> 2: uso ativo de etanol' },
    ],
  },
  {
    id: 'glicose', titulo: 'Metabolismo da Glicose', icone: '🍬',
    itens: [
      { id: 'glicose', nome: 'Glicose', un: 'mg/dL', ideal: '<99' },
      { id: 'insulina', nome: 'Insulina', un: 'µUI/mL', ideal: '<7' },
      { id: 'hba1c', nome: 'Hemoglobina Glicada', un: '%', ideal: '<5.7' },
      { id: 'homa_ir', nome: 'HOMA-IR', ideal: '<2.5', calc: (v) => (v.glicose != null && v.insulina != null ? (v.glicose * v.insulina) / 405 : null), formula: 'Glicose × Insulina ÷ 405' },
      { id: 'frutosamina', nome: 'Frutosamina', un: 'µmol/L', ideal: '190-280', nota: 'Avalia consumo de 20 dias de carboidrato.' },
      { id: 'peptideo_c', nome: 'Peptídeo-C', un: 'ng/mL', ideal: '0.9-7', nota: 'Não se aplica a:\n• Pacientes DM1 com diagnóstico recente (secreção residual)\n• Tratamento com insulina' },
      { id: 'leptina', nome: 'Leptina', un: 'ng/mL' },
    ],
  },
  {
    id: 'renal', titulo: 'Funcionamento Renal', icone: '💧',
    itens: [
      { id: 'ureia', nome: 'Ureia', un: 'mg/dL', ideal: '15-40', nota: 'Alta: catabolismo proteico.\n\nVerificar creatinina, TGO, TGP, cortisol, B6, Zn e Mg.' },
      { id: 'creatinina', nome: 'Creatinina', un: 'mg/dL', ideal: '0.5-1.2', nota: 'Correlacionar com ureia, Mg e marcadores de função renal.\n\nAlta: def. de magnésio (molécula de ATP).\nCreatinina limítrofe com baixa massa magra indica falha na filtração renal.' },
      { id: 'ph_urinario', nome: 'pH Urinário', ideal: '>7', nota: 'Reflete o pH sanguíneo.\nBaixo: aumenta osteoclastos.' },
    ],
  },
  {
    id: 'ossea', titulo: 'Saúde Óssea', icone: '🦴',
    itens: [
      { id: 'pth', nome: 'PTH', un: 'pg/mL', ideal: '30-55', nota: 'O PTH mais alto aumenta a disponibilidade de cálcio.\n\nBaixo: falta de magnésio, excesso de vit. D.\nAlto: falta de cálcio, de vit. D e hiperparatireoidismo.' },
      { id: 'igf1', nome: 'IGF-1', un: 'ng/mL', nota: 'Quanto mais IGF-1, maior a densidade óssea e menor o risco de fraturas.' },
    ],
  },
  {
    id: 'lactose', titulo: 'Teste de Tolerância à Lactose', icone: '🥛',
    nota: 'Em pacientes intolerantes, a diferença da glicemia em todas as dosagens após a ingestão de lactose é inferior a 20 mg/dL, sendo o teste considerado positivo.',
    itens: [
      { id: 'lac_0', nome: 'Glicemia basal (jejum)', un: 'mg/dL' },
      { id: 'lac_30', nome: 'Glicemia 30 min', un: 'mg/dL' },
      { id: 'lac_60', nome: 'Glicemia 60 min', un: 'mg/dL' },
      { id: 'lac_90', nome: 'Glicemia 90 min', un: 'mg/dL' },
      { id: 'lac_120', nome: 'Glicemia 120 min', un: 'mg/dL' },
      {
        id: 'lac_delta', nome: 'Maior elevação da glicemia', un: 'mg/dL', ideal: '>=20', formula: 'Maior glicemia pós-lactose − basal',
        calc: (v) => {
          const pos = [v.lac_30, v.lac_60, v.lac_90, v.lac_120].filter((x) => x != null);
          return v.lac_0 != null && pos.length ? Math.max(...pos) - v.lac_0 : null;
        },
        nota: 'Abaixo de 20 mg/dL = teste POSITIVO para intolerância à lactose.',
      },
    ],
  },
  {
    id: 'cardiovascular', titulo: 'Sistema Cardiovascular', icone: '❤️',
    itens: [
      { id: 'ct', nome: 'Colesterol Total', un: 'mg/dL', ideal: '<200' },
      { id: 'ldl', nome: 'LDL', un: 'mg/dL', ideal: '<100', nota: 'Verificar Hemoglobina Glicada.\n\nImportante analisar ApoB. Quanto mais ApoB, mais pequeno, denso e aterogênico o LDL.' },
      { id: 'hdl', nome: 'HDL', un: 'mg/dL', ideal: { F: '60-93', M: '50-73', padrao: '>60' }, nota: 'Ideal > 60.\nReduzido na inflamação e em pacientes com insulina alta.\n\n60 a 93 para mulheres\n50 a 73 para homens' },
      { id: 'nao_hdl', nome: 'Não-HDL', un: 'mg/dL', calc: (v) => (v.ct != null && v.hdl != null ? v.ct - v.hdl : null), formula: 'Colesterol Total − HDL' },
      { id: 'tg', nome: 'Triglicerídeos', un: 'mg/dL', ideal: '<130' },
      { id: 'tg_hdl', nome: 'TG / HDL', ideal: '<2.5', calc: (v) => div(v.tg, v.hdl), formula: 'Triglicerídeos ÷ HDL', nota: 'Melhor preditor de risco cardiovascular.' },
      { id: 'apob_apoa1', nome: 'ApoB / ApoA1', ideal: { M: '<0.7', F: '<0.6' }, nota: 'Homens: < 0,7\nMulheres: < 0,6' },
      { id: 'lpa', nome: 'Lipoproteína (a)', un: 'mg/dL', ideal: '<30', nota: 'Se deposita na parede arterial e é mais sujeita à oxidação que a LDL.' },
      { id: 'ct_hdl', nome: 'CT / HDL', ideal: '<3', calc: (v) => div(v.ct, v.hdl), formula: 'Colesterol Total ÷ HDL', nota: 'Dislipidemia, resistência à insulina, excesso de carboidratos.' },
      { id: 'ldl_hdl', nome: 'LDL / HDL', ideal: '<2.3', calc: (v) => div(v.ldl, v.hdl), formula: 'LDL ÷ HDL', nota: 'Dislipidemia, resistência à insulina, hipotireoidismo.' },
    ],
  },
  {
    id: 'inflamatorios', titulo: 'Marcadores Inflamatórios', icone: '🔥',
    itens: [
      { id: 'ferritina', nome: 'Ferritina', un: 'ng/mL', ideal: '80-150', nota: 'Quando alto: o LPS bacteriano na disbiose aumenta ferritina, esteatose hepática, lesão hepática, artrite reumatoide.\n\nPara o cabelo não cair, ferritina não pode estar < 90.\n\nQuando baixa: verificar nutrientes do complexo B para melhor conduzir esse ferro.\n\nAtenção para obesos: avaliar estoque de ferro pela IST.' },
      { id: 'ist', nome: 'IST', un: '%', ideal: '20-50', nota: 'Se estiver abaixo, anemia ferropriva.' },
      { id: 'homocisteina', nome: 'Homocisteína', un: 'µmol/L', ideal: '<9', nota: 'Para ter Vit. B12 dentro da célula.\n\nAlta: def. B12, B9, B6 e B2 (ativa osteoclastos).\nÉ um indutor de disfunção endotelial e aumenta os fatores coagulantes.' },
      { id: 'pcr_us', nome: 'PCR-us', un: 'mg/dL', ideal: '<0.6', nota: 'Verificar:\n• Homocisteína\n• Ferritina alta\n• Fibrinogênio\n• Baixo HDL' },
      { id: 'fibrinogenio', nome: 'Fibrinogênio', un: 'mg/dL', ideal: '<=300', nota: 'Alto: dá origem à fibrina em locais de lesão vascular.\nDiminui em doenças hepáticas.' },
      { id: 'acido_urico', nome: 'Ácido Úrico', un: 'mg/dL', ideal: '<4.5', nota: 'Alto: inflamação (verificar GGT, Hcy, PCR).\nVerificar def. de selênio e vit. C.' },
    ],
  },
  {
    id: 'metais', titulo: 'Metais Pesados', icone: '⚠️',
    itens: [
      { id: 'aluminio', nome: 'Alumínio', un: 'µg/L', ideal: '<2' },
      { id: 'chumbo', nome: 'Chumbo', un: 'µg/dL', ideal: '<3' },
      { id: 'cadmio', nome: 'Cádmio', un: 'µg/L', ideal: '<0.5' },
      { id: 'mercurio', nome: 'Mercúrio', un: 'µg/L', ideal: '<1' },
      { id: 'arsenico', nome: 'Arsênico', un: 'µg/L', ideal: '<=23', nota: 'Valor de referência é até 23, porém o ideal é não detectar esse metal.' },
    ],
  },
  {
    id: 'vitaminas', titulo: 'Vitaminas e Minerais', icone: '💊',
    itens: [
      { id: 'b12', nome: 'Vitamina B12', un: 'pg/mL', ideal: '600-850', nota: 'Baixa: gera aumento de VCM, RDW, homocisteína; esquecimento, falha de memória, cãibras.\n\nAlta: doenças hepáticas, glossite.' },
      { id: 'b9', nome: 'Vitamina B9 (Folato)', un: 'ng/mL', ideal: '>10', nota: 'Baixo: irá aumentar VCM, RDW, homocisteína.' },
      { id: 'vit_d', nome: 'Vitamina D', un: 'ng/mL', ideal: '40-100', nota: 'Baixa: aumento de marcadores inflamatórios, volume plaquetário (risco CV).\n\nPara doenças autoimunes manter sempre > 50.' },
      { id: 'zinco', nome: 'Zinco', un: 'µg/dL', ideal: '>95', nota: 'Baixo: metabolismo ruim da glicose, baixa imunidade e problemas de pele, deficiência na síntese de hormônios sexuais, def. conversão T3.' },
      { id: 'selenio', nome: 'Selênio', un: 'µg/L', ideal: '120-160', nota: 'Verificar exames de tireoide, metabolismo da glicose, GGT, ácido úrico alto.' },
      { id: 'magnesio', nome: 'Magnésio', un: 'mg/dL', ideal: '>2', nota: 'Baixo: problemas no metabolismo da glicose, saúde óssea (verificar PTH), relaxamento, constipação.' },
      { id: 'ferro', nome: 'Ferro', un: 'µg/dL', nota: 'Para avaliar se tem ferro na hemoglobina tem que pedir IST!' },
      { id: 'calcio_ionico', nome: 'Cálcio Iônico', un: 'mmol/L', ideal: '1.1-1.32', nota: 'Ideal: 1,1 a 1,32 mmol/L (ou 4,6 a 5,08 mg/dL).\n\nAvalia o cálcio que está sendo absorvido.\nBaixo: falta de cálcio.\nAlto: falta de magnésio e K2.' },
      { id: 'calcio_serico', nome: 'Cálcio Sérico', un: 'mg/dL', ideal: '9.3-10.2', nota: 'Ideal 9,3 – 10,2 mg/dL (ou 2,28 – 2,52 mmol/L).\n\nBaixo: falta de cálcio, vitamina D, PTH, dieta ácida, disfunção mitocondrial.\nAlto: excesso de cálcio e vitamina D, falta de vitamina K2, hiperparatireoidismo.' },
      { id: 'sodio', nome: 'Sódio', un: 'mEq/L', nota: 'Baixo: disfunção adrenal, falta de sódio e carboidratos.\nAlto: excesso de sódio, carboidrato e disfunção renal.' },
      { id: 'fosforo', nome: 'Fósforo', un: 'mg/dL' },
      { id: 'cobre', nome: 'Cobre', un: 'µg/dL', ideal: '85-110', nota: 'Verificar zinco e ferro.\n\nBaixo: falta de cobre, excesso de zinco.\nAlto: inflamação, estresse oxidativo, anticoncepcionais.' },
      { id: 'zn_cu', nome: 'Zn / Cu', ideal: '>=1', calc: (v) => div(v.zinco, v.cobre), formula: 'Zinco ÷ Cobre', nota: 'Quanto menor, maior o risco de mortalidade.' },
      { id: 'vit_a', nome: 'Vitamina A', un: 'mg/L', ideal: '0.5-0.8', nota: 'Quando baixa influencia na distribuição de iodo na tireoide, além de diminuir linfócitos causando baixa imunidade. Queda capilar.\n\nBaixo: má conversão do betacaroteno por falta de ferro, zinco, T3 e sais biliares, falta de vitamina A.\nAlto: excesso de vitamina A.' },
      { id: 'potassio', nome: 'Potássio', un: 'mEq/L' },
      { id: 'cromo', nome: 'Cromo', un: 'µg/L', ideal: '2-3', nota: 'Quando baixo:\n• Verificar metabolismo de carboidratos\n• Verificar se o paciente está muito cansado, pois diminui formação de ATP' },
      { id: 'vit_c', nome: 'Vitamina C', un: 'mg/dL', ideal: '>1', nota: 'Ideal > 1 mg/dL (ou 10 mg/L).\n\nQuando baixa: cansaço crônico, deficiência no metabolismo do ferro.' },
      { id: 'iodo', nome: 'Iodo Urinário', un: 'µg/L', ideal: '200-299' },
      { id: 'coq10', nome: 'Coenzima Q10', un: 'µg/mL', ideal: '>1', nota: 'Baixa: falta de CoQ10 e uso de estatinas.' },
    ],
  },
  {
    id: 'tireoide', titulo: 'Metabolismo (Tireoide)', icone: '🦋',
    itens: [
      { id: 'tsh', nome: 'TSH', un: 'µUI/mL', ideal: '1-2.5', nota: 'Alto: def. ferro, selênio, B2, B3, B6, zinco, vitamina A, vitamina D, Mn, disbiose, excesso de xenobiótico.\n\nTSH > 2 aumenta prolactina e aí a mulher não engravida.' },
      { id: 't4l', nome: 'T4 Livre', un: 'ng/dL', ideal: '0.9-1.2' },
      { id: 't3_total', nome: 'T3 Total', un: 'ng/dL', ideal: '120-160', nota: 'Baixo: hipotireoidismo.\nAlto: hipertireoidismo.' },
      { id: 't3l', nome: 'T3 Livre', un: 'pg/mL', ideal: '3.1-3.6' },
      { id: 't3_reverso', nome: 'T3 Reverso', nota: 'Ideal < 0,25 ou < 25, conforme unidade do laboratório.\n\nAlto pode ser falta de zinco e selênio, presença de metais tóxicos, inflamação, jejuns prolongados e hipóxia (comum na anemia).' },
      { id: 'tireoglobulina', nome: 'Tireoglobulina', un: 'ng/mL', ideal: '8-13', nota: 'Alto: câncer de tireoide, falta de iodo.' },
      { id: 't3l_t4l', nome: 'Relação T3L / T4L', calc: (v) => div(v.t3l, v.t4l), formula: 'T3 Livre ÷ T4 Livre', nota: 'Ideal 0,31 ou 3,1, conforme unidade do laboratório.\n\nBaixo: conversão ruim do T4 em T3. Pode ser falta de zinco e selênio, presença de metais tóxicos, inflamação, jejuns prolongados e hipóxia (comum na anemia).' },
      { id: 'anti_tpo', nome: 'Anti-TPO', un: 'UI/mL', ideal: '<35', nota: 'Def. de Vit D aumenta agressão autoimune.' },
    ],
  },
  {
    id: 'energetico', titulo: 'Sistema Energético', icone: '⚡',
    itens: [
      { id: 'cortisol', nome: 'Cortisol (manhã)', un: 'µg/dL', ideal: '>13', nota: 'Colhido até as 8h.\n\nSe estiver < 10 o paciente acorda cansado, com muita dor de cabeça, possível fadiga crônica.\n\nQuando alto:\n• Aumenta HOMA-IR\n• Aumenta neutrófilos\n• Aumenta leucócitos devido ao aumento de glicose\n• Inibe ACTH' },
      { id: 'dhea', nome: 'DHEA', nota: 'Verificar valor de referência: DHEA aumenta só até os 20 anos, depois reduz.\nDá origem à testosterona e hormônios sexuais.\n\nESTRESSE CRÔNICO desvia a pregnenolona para a produção de cortisol e não sobra para produzir DHEA.\nQuanto maiores os níveis de cortisol, menores os níveis de DHEA.\n\nBAIXO: pode ser uso de carbamazepina, estatina e anticoncepcional.' },
      { id: 'dhea_s', nome: 'DHEA-S', un: 'µg/dL', nota: 'O DHEA sulfato é o metabólito mais ativo do DHEA.\nDHEA-S alto e DHEA baixo: indicativo de intoxicação por metais.\n\nImportante: em pacientes com depressão ou transtorno de ansiedade, dosar/monitorar níveis de DHEA-S (mais associado à parte neurológica).' },
      { id: 'acth', nome: 'ACTH', un: 'pg/mL' },
      { id: 'prolactina', nome: 'Prolactina', un: 'ng/mL', ideal: { F: '2-23.3', M: '2-15.2' }, nota: 'Feminino: 2,0 a 23,3 ng/mL\nMasculino: 2,0 a 15,2 ng/mL\n\nAcima de 20 a mulher não engravida.\nAté 50: tratar nutricionalmente.\nAcima de 50: apenas com medicamentos.' },
      { id: 'serotonina', nome: 'Serotonina', un: 'ng/mL' },
      { id: 'ldh', nome: 'LDH', un: 'UI/L', ideal: '120-246', nota: 'Avalia disfunção mitocondrial, falta de B1, B2, B3, B5, ácido lipoico e CoQ10.' },
    ],
  },
  {
    id: 'curva_cortisol', titulo: 'Curva de Cortisol', icone: '🕒',
    itens: [
      { id: 'cort_total', nome: 'Cortisol Total', ideal: '17.7-25.7' },
      { id: 'cort_despertar', nome: 'Cortisol Despertar', ideal: '13.1-18.3' },
      { id: 'cort_tarde', nome: 'Cortisol Tarde', ideal: '3-5.5' },
      { id: 'cort_noite', nome: 'Cortisol Noite', ideal: '1-1.9' },
    ],
  },
  {
    id: 'hormonios', titulo: 'Hormônios Sexuais', icone: '⚧️',
    nota: '• Colher exames de hormônios no 2º dia menstrual.\n• Colher exame de progesterona no 21º dia do ciclo.',
    itens: [
      { id: 'testo_total', nome: 'Testosterona Total', un: 'ng/dL', ideal: { M: '>300', F: '>20' }, nota: 'Masculino > 300 ng/dL\nFeminino > 20 ng/dL' },
      { id: 'testo_livre', nome: 'Testosterona Livre', ideal: { F: '>1.2' }, nota: 'Feminino > 1,2' },
      { id: 'shbg', nome: 'SHBG', un: 'nmol/L', ideal: '<=150', nota: 'Alto em mulheres que usam anticoncepcional.\nHomens só fica alto se tiver hipertireoidismo.\n\nSHBG baixo: resistência à insulina, excesso de GH, hipotireoidismo, glicocorticoides, andrógenos, progestógenos, estresse, obesidade, dano hepático, vitamina D baixa, síndrome nefrótica.' },
      { id: 'lh', nome: 'LH', un: 'mUI/mL', nota: 'Medir do 3º ao 5º dia.\n\nHomens: baixo pode ser magreza, hiperprolactinemia. Alto: resistência à insulina.\n\nMulheres: alto: resistência à insulina, hiperandrogenismo, acne, queda de cabelo, aumento de DHT, menopausa. Baixo: insuficiência ovariana, magreza, infertilidade, alteração hipofisária, hiperprolactinemia.' },
      { id: 'fsh', nome: 'FSH', un: 'mUI/mL', nota: 'Medir no 3º–5º dia do ciclo.\n> 10: menopausa.' },
      { id: 'progesterona', nome: 'Progesterona', un: 'ng/mL', ideal: { F: '>10' }, nota: 'Mulher com escapes tem progesterona alta.\n< 3: não ovulou\n3 a 10: ovula porém insuficiente\n> 10: ideal para fertilidade' },
      { id: 'fai', nome: 'FAI', ideal: '<7.1', nota: 'Solicitado na SOP.' },
      { id: 'estradiol', nome: 'Estradiol', un: 'pg/mL' },
      { id: 'testo_estradiol', nome: 'Testosterona Total / Estradiol', ideal: '<10', calc: (v) => div(v.testo_total, v.estradiol), formula: 'Testosterona Total ÷ Estradiol', nota: 'Avalia a quantidade de aromatase.' },
      { id: 'dht', nome: 'DHT', un: 'pg/mL' },
    ],
  },
];

function div(a, b) {
  return a != null && b != null && b !== 0 ? a / b : null;
}

// ---------- Faixas e status ----------

function parseFaixa(txt) {
  if (!txt) return null;
  let m;
  if ((m = txt.match(/^([\d.]+)-([\d.]+)$/))) return { min: +m[1], max: +m[2], texto: `${fmtNum(+m[1])} – ${fmtNum(+m[2])}` };
  if ((m = txt.match(/^(<=?|>=?)([\d.]+)$/))) {
    const n = +m[2];
    const op = m[1];
    const f = { texto: `${op.replace('<=', '≤').replace('>=', '≥')} ${fmtNum(n)}` };
    if (op[0] === '<') { f.max = n; f.maxEx = op === '<'; } else { f.min = n; f.minEx = op === '>'; }
    return f;
  }
  return null;
}

function faixaDe(item, sexo) {
  const ideal = item.ideal;
  if (!ideal) return null;
  if (typeof ideal === 'string') return parseFaixa(ideal);
  return parseFaixa(ideal[sexo] ?? ideal.padrao);
}

// 'ideal' | 'baixo' | 'alto' | null
function statusDe(valor, faixa) {
  if (valor == null || !faixa) return null;
  if (faixa.min != null && (faixa.minEx ? valor <= faixa.min : valor < faixa.min)) return 'baixo';
  if (faixa.max != null && (faixa.maxEx ? valor >= faixa.max : valor > faixa.max)) return 'alto';
  return 'ideal';
}

function fmtNum(n, casas) {
  if (n == null || Number.isNaN(n)) return '';
  const c = casas ?? (Math.abs(n) >= 100 || Number.isInteger(n) ? 0 : Math.abs(n) >= 10 ? 1 : 2);
  return n.toLocaleString('pt-BR', { maximumFractionDigits: c, minimumFractionDigits: 0 });
}

// Aplica os cálculos sobre os valores digitados de um exame
function comCalculados(valores) {
  const v = { ...valores };
  for (const g of CATALOGO_EXAMES) {
    for (const it of g.itens) {
      if (it.calc) {
        const r = it.calc(v);
        v[it.id] = r == null || !Number.isFinite(r) ? null : r;
      }
    }
  }
  return v;
}
