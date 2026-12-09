# Vita4Me — Product & Marketing Intelligence Master Document

> **Fonte Única de Verdade de Produto, Posicionamento, Copy, Aquisição e Mensuração**  
> **Produto:** Vita4Me (`https://vita4me.com`)  
> **Organização / Controlador:** Ascend Tech Global / Luís Eduardo da Silva Weber  
> **Versão:** 1.0 • Auditado diretamente contra código-fonte e produção em 16 de novembro de 2026

---

## Como Ler Este Documento

Para impedir alucinações comerciais, claims ilegais na área de saúde ou campanhas baseadas em métricas fictícias, toda afirmação neste documento é classificada em:

- **`[FATO / IMPLEMENTADO]`** — Funcionalidade, preço, fluxo ou configuração existente no código-fonte e validada no produto.
- **`[VALIDADO EM PROD]`** — Confirmado no ambiente live (`https://vita4me.com`) em 16/11/2026.
- **`[HIPÓTESE]`** — Suposição estratégica de ICP, persona, dor, ângulo, keyword ou público a ser **testada com dados reais**.
- **`[PLANEJADO / RECOMENDAÇÃO]`** — Oportunidade de CRO, conteúdo, SEO ou mensuração futura ainda não implementada.

> **Aviso de Integridade:** Não existem dados históricos consolidados de usuários pagantes, taxa de conversão, CAC, CPA ou LTV no repositório. Nenhuma métrica de campanha é inventada neste documento.

---

## 1. Definição do Produto `[FATO / IMPLEMENTADO]`

- **O que é o Vita4Me:** Plataforma web (SPA responsiva e instalável via PWA) de **prontuário pessoal e familiar digital com apoio de Inteligência Artificial** voltada para letramento em saúde, organização de exames e preparação para consultas médicas.
- **Qual problema real resolve:** Pessoas acumulam exames laboratoriais e laudos em PDFs soltos no WhatsApp, e-mail, portais de laboratórios diferentes e pastas físicas. Quando precisam comparar resultados ao longo do tempo, lembrar medicações/alergias ou entender termos médicos antes ou depois de uma consulta, perdem tempo e sofrem ansiedade com jargões clínicos técnicos.
- **Como funciona na prática:**
  1. O usuário cria conta (e-mail/senha ou Google), escolhe o plano com **7 dias de teste grátis** e organiza seu perfil de saúde (titular e até 5 dependentes no plano Família).
  2. Faz upload de laudos médicos em PDF ou foto (ou digita o texto/dados) na **Central de Exames**.
  3. O backend processa o arquivo com **Google Gemini (`gemini-2.5-flash`)**, extrai biomarcadores estruturados, gera um resumo clínico e traduz o significado para português simples (ou inglês/espanhol na interface), preservando o documento original na **Gaveta de Exames** privada.
  4. O usuário acompanha indicadores ao longo do tempo, registra medicamentos, vacinas/consultas na **Linha do Tempo** e rotina diária, conversa com o **Assistente de Saúde IA** conectado ao próprio histórico e exporta um **Dossiê Médico em PDF** com 1 clique para levar às consultas.
- **Para quem existe:** Pacientes adultos que querem controle do próprio histórico clínico e cuidadores responsáveis pela saúde de filhos, cônjuge ou pais idosos.
- **Por que alguém pagaria:** Para eliminar a perda de exames e tempo pré-consulta, compreender resultados com clareza imediata sem depender apenas de buscas caóticas na internet, ter um dossiê organizado pronto para qualquer médico/emergência e centralizar a saúde familiar em um único ambiente privado.
- **Proposta de Valor:** **Todo o seu histórico médico e exames originais organizados em um só lugar, traduzidos em linguagem simples pela IA e prontos para levar ao seu médico em segundos.**
- **Visão Atual:** Ser o hub pessoal e familiar confiável de organização e letramento em saúde — ponte informativa que prepara o paciente, nunca substituindo o médico.

---

## 2. Funcionalidades Reais Mapeadas

| Funcionalidade (`[FATO / IMPLEMENTADO]`) | Problema Resolvido | Benefício para o Usuário | Valor Percebido | Possível Uso em Marketing |
|---|---|---|---|---|
| **Central de Exames + Leitura/Tradução IA** (`ExamsCentralView.tsx`, `/api/ai/analyze-exam-document`, `/api/ai/translate-exam`) | Laudos em PDF/imagem difíceis de ler, cheios de siglas e valores soltos | Extrai biomarcadores, indica status (`normal`, `altered`, `attention`) e explica em linguagem acessível | Economia de tempo e redução de ansiedade pós-exame | Demonstração "Antes (laudo técnico) x Depois (explicação clara)" — já usada no simulador da landing |
| **Gaveta de Exames (Biblioteca Documental Privada)** (`ExamDrawerView.tsx`, `/api/exams/drawer`, `/api/exams/signed-url`) | PDFs originais perdidos entre WhatsApp, portais de vários laboratórios e pastas | Acesso rápido aos PDFs/imagens originais, busca por nome/laboratório, filtro por familiar, preview e download seguro (link de 5 min) | Nunca mais chegar na consulta sem o arquivo original do exame | Ângulo "Cadê aquele exame do ano passado?" / arquivo médico no bolso |
| **Assistente Conversacional de Saúde IA 24/7** (`HealthAIChatView.tsx`, `/api/ai/chat`) | Dúvidas pontuais fora do horário de consulta sem contexto do histórico pessoal | Responde perguntas considerando perfil, alergias, últimos exames, indicadores, remédios ativos, eventos e hábitos registrados | Sensação de ter um organizador clínico pessoal conectado aos próprios dados | Mostrar perguntas reais sobre comparação histórica de exames (com disclaimer ético claro) |
| **Dossiê Médico para Consultas em PDF** (`ExportDossierModal.tsx`, `jsPDF` + `html2canvas`) | Paciente esquece datas, remédios contínuos, alergias ou últimos exames na hora da consulta | Gera PDF consolidado e isolado por perfil familiar (com IMC estimado, vitais, exames, remédios e histórico) em 1 clique | Chegar na consulta como paciente preparado e ganhar tempo com o médico | Criativo "Consulta amanhã? Gere seu resumo médico em PDF em segundos" |
| **Gestão Familiar (Até 5 Perfis no Plano Família)** (`FamilyProfilesModal.tsx`) | Cuidar de exames e remédios de filhos, cônjuge e pais idosos em contas ou chats misturados | Perfis independentes sob uma conta titular, cada um com seus exames, indicadores, medicamentos, dossiê PDF e Gaveta própria | Paz mental para quem cuida da saúde da família inteira | Principal argumento de upsell e diferenciação do Plano Família (R$ 59/mês) |
| **Indicadores Clínicos & Gráficos** (`IndicatorsView.tsx`, `Recharts`) | Acompanhar evolução de glicemia, colesterol, pressão, TSH etc. ao longo de meses | Visualização temporal com valores de referência mínima/máxima e alertas | Enxergar tendências ao longo do tempo em vez de números isolados | Criativo visual de gráfico de evolução de biomarcadores |
| **Medicamentos & Lembretes + Notificações** (`MedicationsView.tsx`, `MedicationNotificationToast.tsx`) | Esquecer dosagens, horários e prescrições contínuas ou temporárias | Controle de nome, dose, frequência, horários e instruções + alertas visuais no app | Mais segurança na rotina terapêutica e histórico completo para o médico | Uso complementar para rotina de tratamento contínuo/familiar |
| **Linha do Tempo Médica** (`TimelineView.tsx`) | Esquecer datas de cirurgias, vacinas, internações, alergias e consultas passadas | Registro cronológico tipado (`consulta`, `vacina`, `cirurgia`, `internacao`, `alergia`, `procedimento`) | Memória clínica vitalícia acessível a qualquer momento | Ângulo "Sua história de saúde organizada pela vida toda" |
| **Rotina Diária de Hábitos** (`HabitsView.tsx`) | Falta de acompanhamento simples de sono, hidratação (meta 2.500 ml), exercício e humor | Registro rápido diário conectado ao contexto do Assistente IA | Conexão prática entre estilo de vida e indicadores clínicos | Apoio de engajamento/retenção pós-cadastro |
| **Onboarding Guiado + Multi-idioma + Tema** (`HealthOnboardingModal.tsx`, PT/EN/ES, Claro/Escuro) | Dificuldade inicial de preencher perfil clínico | Coleta estruturada de anamnese básica (tipo sanguíneo, altura/peso, condições crônicas, alergias) e interface em Português, Inglês ou Espanhol | Início rápido no produto e potencial internacional (USD via Stripe) | Segmentação Brasil (BRL/Pix) + Brasileiros no exterior / mercado global (USD) |

- **Diferenciação Produção vs Roadmap `[PLANEJADO]`:**
  - *Em produção hoje:* todas as funcionalidades listadas na tabela acima, incluindo Pix/Cartão Asaas (Brasil) e Stripe (USD), páginas legais públicas `/privacidade`, `/termos`, `/cookies`, recuperação de senha `/reset-password` e tracking com CMP.
  - *Preparado no código (`[IMPLEMENTADO]` aguardando aplicação da migration no Supabase):* **Referral & Affiliate Engine** (`/r/:code`, `?ref=CODIGO`, modelo **First Referrer Wins**, cookie `HttpOnly` assinado, ledger idempotente Stripe/Asaas, painel `/app/admin` e eventos analytics privacy-safe) — ver [docs/REFERRAL_AFFILIATE_ENGINE.md](file:///c:/Users/luise/OneDrive/Documentos/Weber/4%20SAAS/Vita4Me/docs/REFERRAL_AFFILIATE_ENGINE.md).
  - *Roadmap futuro (`[PLANEJADO]`):*
    - **Vita4Me Professional:** modelo conceitual `R$ X/mês OU grátis mantendo Y pacientes ativos no Vita4Me`, com **`X = TBD`** e **`Y = TBD`**. Valores finais dependerão de conversão, ARPU, MRR por profissional, churn, quantidade média de pacientes, margem, CAC e unit economics (sem preços ou gratuidades fixados ainda). Parceiros `professional`/`clinic` já podem ser atribuídos com `commission_model = NONE` sem qualquer acesso automático aos dados médicos dos pacientes.
    - WhatsApp/notificações push externas reais para remédios, campanhas Google Ads (labels vazias), Meta CAPI server-side (sem token ainda). **Nunca prometer integração automática direta com laboratórios/SUS.**

---

## 3. Inteligência Artificial — Escopo Real e Limites Clínicos `[FATO / IMPLEMENTADO]`

No Vita4Me, os prompts enviados ao Google Gemini (`gemini-2.5-flash`) possuem barreiras éticas explícitas (*non-negotiable directives*):

| O que a IA FAZ (`[FATO]`) | O que a IA NÃO FAZ (`[PROIBIDO]`) |
|---|---|
| **Organiza e extrai** dados de PDFs/imagens de exames (nome do exame, data, laboratório, médico, lista de biomarcadores com unidade e referência do próprio laudo). | **NÃO realiza diagnósticos médicos** definitivos nem afirma doenças. |
| **Traduz e simplifica** termos técnicos para português acessível ao paciente leigo. | **NÃO prescreve medicamentos**, tratamentos ou exames. |
| **Contextualiza** dúvidas no chat cruzando com exames, medicações, alergias e hábitos cadastrados pelo usuário. | **NÃO recomenda alterar, iniciar ou suspender doses** de medicamentos por conta própria. |
| **Gera informação preparatória:** perguntas sugeridas para levar ao médico, resumo histórico para consulta (`prep-consultation`) e dica educativa preventiva (`daily-tip`). | **NÃO substitui consulta médica** nem atendimento de urgência — instrui acionar SAMU (`192`) ou pronto-socorro em sintomas graves. |

---

## 4. Público-Alvo `[HIPÓTESE]` vs `[FATO]`

- **DADOS JÁ OBSERVADOS `[FATO]`:**
  - Infraestrutura de analytics com Consent Mode v2 + GTM (`GTM-N9WNJPJ5`) + GA4 (`G-SCFN648D6Z`) + Meta Pixel via GTM acabou de ser publicada e validada tecnicamente em **16/11/2026**.
  - Portanto, **ainda não existem dados quantitativos históricos** no repositório sobre demografia real, taxa de conversão por canal ou perfil predominante dos usuários pagantes.
- **HIPÓTESES DE ICP (Perfil de Cliente Ideal):**
  1. **Gestor(a) da Saúde Familiar (Principal ICP para Plano Família R$ 59):** Pessoas (tipicamente mães, pais ou filhos adultos cuidando de pais idosos) que centralizam exames, vacinas e medicações de 2 a 5 pessoas.
  2. **Paciente com Acompanhamento Recorrente / Crônico ou Check-up Anual (ICP Individual R$ 29):** Pessoas que fazem exames periódicos (tireoide, glicemia, perfil lipídico, pré-operatório, acompanhamento nutricional/esportivo) e querem comparar evolução sem depender de papel ou vários logins de laboratório.
  3. **Usuário Preventivo / Praticante de Saúde & Bem-Estar:** Pessoas interessadas em acompanhar biomarcadores metabólicos, sono, hidratação e histórico ao longo dos anos.
  4. **Brasileiros no Exterior / Expatriados (Oportunidade Stripe USD):** Brasileiros morando fora que traduzem exames ou guardam histórico unificado (o app já suporta PT/EN/ES e checkout em USD).
- **DADOS AINDA NECESSÁRIOS (via GA4, onboarding e pesquisa pós-cadastro):**
  - Qual porcentagem se cadastra para uso próprio vs família;
  - Quantos exames o usuário envia nos primeiros 7 dias;
  - Qual dispositivo predomina (mobile upload por foto vs desktop upload PDF);
  - Se o maior gatilho de conversão é a **tradução imediata do exame recém-saído** ou a **organização pré-consulta**.

---

## 5. Personas (Hipóteses de Marketing) `[HIPÓTESE]`

> *Todas as personas abaixo são hipóteses operacionais para testar criativos e mensagens — não representam dados demográficos medidos.*

### Persona A — "Cuidadora da Família" (Foco Plano Família R$ 59/mês)
- **Contexto:** Adulto(a) que guarda os exames dos filhos, do parceiro e/ou dos pais idosos em pastas no computador e grupos de WhatsApp.
- **Problema:** Quando o pediatra ou geriatra pede um exame de 6 meses atrás ou a lista exata de remédios dos pais, não encontra rapidamente.
- **Motivação:** Segurança emocional e praticidade para nunca travar em uma consulta ou emergência de um familiar.
- **Objeções:** *"Será que consigo separar tudo sem misturar os dados dos meus filhos?"*, *"Meus pais não vão mexer no app, eu consigo gerenciar tudo?"*.
- **Gatilho de compra:** Agendamento de consulta de um filho/pai ou acúmulo de novos exames da família.
- **Funcionalidade-chave:** Perfis Familiares (até 5 membros independentes) + Dossiê PDF individual por membro + Gaveta de Exames.
- **Mensagem:** *"Chega de procurar exame dos seus filhos ou pais no WhatsApp. Até 5 perfis familiares organizados com acesso em segundos."*
- **Canal provável:** Meta Ads (Reels/Stories), indicação orgânica, conteúdo em redes sociais.

### Persona B — "Paciente Ansioso Pós-Exame" (Foco Plano Individual R$ 29/mês)
- **Contexto:** Acabou de baixar o PDF do laboratório e ainda faltam dias para a consulta médica; vê siglas alteradas (`LDL`, `TSH`, `HbA1c`) e sente vontade de pesquisar sintomas assustadores no Google.
- **Problema:** Laudos são escritos em linguagem médica técnica, sem contexto didático.
- **Motivação:** Entender em linguagem clara o que cada marcador significa e chegar na consulta sabendo o que perguntar ao médico.
- **Objeções:** *"A IA é confiável ou inventa coisas?"*, *"Por que pagar se posso jogar em um chat genérico?"*.
- **Gatilho de compra:** Recebimento de resultado de exame por e-mail/SMS do laboratório.
- **Funcionalidade-chave:** Tradutor de Exames IA + Sugestões de perguntas para o médico + Simulador visual.
- **Mensagem:** *"Acabou de receber seu exame e não entendeu nada? Envie o PDF e receba a explicação clara dos marcadores + perguntas prontas para o seu médico."*
- **Canal provável:** Google Search (alta intenção pós-exame) + Meta Ads com gancho direto de laudo.

### Persona C — "Paciente Organizado / Acompanhamento Contínuo" (Foco Individual ou Anual)
- **Contexto:** Realiza check-ups periódicos ou acompanha parâmetros metabólicos/hormonais ao longo do tempo trocando às vezes de laboratório ou médico.
- **Problema:** Cada laboratório só mostra o próprio histórico no portal; na troca de clínica, o histórico fica fragmentado.
- **Motivação:** Ter linha do tempo contínua, gráficos comparativos e dossiê completo em qualquer médico.
- **Objeções:** *"Por que não deixar no Google Drive?"*, *"E se o sistema sair do ar, perco os PDFs?"*.
- **Gatilho de compra:** Troca de médico, check-up semestral/anual ou perda recente de um exame antigo.
- **Funcionalidade-chave:** Gaveta de Exames + Indicadores com gráficos + Dossiê PDF + Assistente IA conectado ao histórico.
- **Mensagem:** *"Os portais de laboratório ficam fragmentados. Tenha seu histórico médico vitalício, gráficos de evolução e Dossiê em PDF sempre com você."*
- **Canal provável:** Google Search, SEO, YouTube/Reels educativos.

---

## 6. Jobs To Be Done (JTBD) `[HIPÓTESE]`

1. **Entendimento pós-laudo:** *Quando* recebo o PDF de um exame com valores e siglas técnicas antes da minha consulta, *eu quero* traduzir e resumir cada marcador em português claro, *para poder* diminuir minha ansiedade e preparar boas perguntas para o médico.
2. **Recuperação em consulta:** *Quando* estou diante de um médico novo ou em uma emergência, *eu quero* abrir meu histórico completo, remédios contínuos, alergias e exames originais em um PDF ou tela única, *para poder* receber atendimento rápido e seguro sem esquecer informações críticas.
3. **Gestão de dependentes:** *Quando* acompanho exames, vacinas e medicações de filhos ou pais idosos, *eu quero* manter cada pessoa em um perfil isolado dentro da mesma conta, *para poder* nunca confundir documentos ou dosagens entre familiares.
4. **Centralização multi-laboratório:** *Quando* faço exames em clínicas e laboratórios diferentes ao longo dos anos, *eu quero* arquivar todos os PDFs originais em um lugar estruturado com busca e gráficos de evolução, *para poder* comparar meus resultados independentemente de onde coletei.

---

## 7. Mapeamento de Dores x Funcionalidades

| Categoria da Dor | Dor do Usuário (`[HIPÓTESE]` fundamentada no produto) | Funcionalidade que Resolve (`[FATO]`) |
|---|---|---|
| **Funcional** | PDFs com jargões médicos e números soltos sem contexto claro | Central de Exames + Tradutor IA com lista de biomarcadores e explicação simples |
| **Emocional** | Ansiedade e medo ao pesquisar termos laboratoriais aleatoriamente no Google | Explicação acolhedora e educativa + perguntas sugeridas para consulta (sem alarmismo nem diagnóstico) |
| **Operacional** | Exames perdidos entre WhatsApp, anexos de e-mail, downloads do celular e pastas | Gaveta de Exames privada com busca por título/laboratório/descrição e preview instantâneo |
| **Familiar** | Histórico de filhos, cônjuge e pais idosos misturado no mesmo drive ou conversa | Gestão Familiar (até 5 perfis independentes com Dossiê e Gaveta filtráveis por membro) |
| **Organização** | Falta de controle unificado de medicações contínuas, doses, horários e alergias | Módulo de Medicamentos + Lembretes + Anamnese de Alergias/Condições no Perfil |
| **Consulta médica** | Esquecer datas de exames, nome dos remédios ou evolução clínica na frente do médico | Dossiê Médico em PDF com 1 clique + módulo `prep-consultation` |
| **Exames** | Dificuldade em visualizar se um marcador subiu ou caiu entre anos diferentes | Indicadores Clínicos (`Recharts`) com faixas de referência e chat contextual comparando datas |
| **Histórico** | Portais de laboratórios diferentes e perda de histórico ao trocar de plano/cidade | Linha do Tempo Médica vitalícia + armazenamento consolidado de laudos originais |

---

## 8. Matriz Feature → Benefício → Resultado Percebido

| Feature Real (`[FATO]`) | Benefício Direto | Resultado Percebido pelo Paciente (Copy) |
|---|---|---|
| Leitura óptica/IA de PDF e imagem + extração de biomarcadores | Não precisa digitar resultados nem decifrar siglas sozinho | **Clareza em segundos** ao receber qualquer laudo |
| Gaveta de Exames com filtros e links seguros temporários | Encontra o laudo original exato por nome, laboratório ou familiar | **Fim do "cadê aquele exame?"** na sala de espera |
| Dossiê Médico em PDF (1 clique) | Consolida perfil, alergias, vitais, exames, remédios e histórico | **Consulta médica muito mais produtiva** e sem esquecimentos |
| Assistente IA conectado ao histórico completo | Tira dúvidas considerando suas datas, medicações e exames juntos | **Companheiro de organização 24/7** que conhece seu prontuário |
| Perfis Familiares (até 5 membros) | Separa completamente saúde do titular, filhos, cônjuge e pais | **Paz mental de cuidar da família inteira** em um só app |
| Indicadores com gráficos + Linha do tempo + Hábitos | Enxerga evolução cronológica de saúde e rotina | **Controle contínuo** da própria jornada de saúde |

---

## 9. Planos e Monetização (Auditoria Exata do Código) `[FATO / IMPLEMENTADO]`

> **Consistência Validada no Código e Schema:** Os valores antigos de `R$ 19/mês` / `R$ 35/mês` citados em rascunhos históricos (`[LEGACY / OUTDATED]`) **NÃO estão em uso**. O JSON-LD do `index.html` foi alinhado e **todo o checkout real, a landing page, o schema SEO e a documentação usam R$ 29 e R$ 59 (BRL) e US$ 9,90 e US$ 19,90 (USD)**:

| Plano | Preço Brasil Mensal (Asaas) | Preço Brasil Anual (Asaas -20%) | Preço Exterior Mensal (Stripe) | Preço Exterior Anual (Stripe) | Trial | Inclusões Principais no Código |
|---|---|---|---|---|---|---|
| **Individual** (`individual`) | **R$ 29/mês** | **R$ 23/mês** (R$ 276/ano) | **US$ 9,90/mês** | **US$ 7,90/mês** (US$ 94,80/ano) | **7 dias grátis** | 1 perfil individual, Central/Gaveta de Exames, Tradução IA (Uso Justo), Dossiê PDF, Assistente 24/7, Medicamentos, Indicadores. |
| **Família** (`family` — Destaque "MAIS POPULAR") | **R$ 59/mês** | **R$ 47/mês** (R$ 564/ano) | **US$ 19,90/mês** | **US$ 14,90/mês** (US$ 178,80/ano) | **7 dias grátis** | Tudo do Individual para **até 5 perfis familiares independentes**, Dossiês individuais por dependente, suporte prioritário WhatsApp/E-mail (conforme lista na UI). |

- **Lógica de Valor e Âncora:**
  - Individual a **R$ 29/mês** custa menos de R$ 1/dia (ou R$ 23/mês no anual).
  - Família a **R$ 59/mês** para até 5 pessoas sai por **R$ 11,80/pessoa/mês** (ou **R$ 9,40/pessoa/mês** no anual) — âncora forte para quem gerencia cônjuge, filhos ou pais.
- **Meios de Pagamento Reais:**
  - **Brasil:** Pix instantâneo (ativação imediata sem trial gratuito prévio no fluxo Pix avulso) ou Cartão de Crédito com **7 dias grátis** agendando cobrança para o 8º dia (`subscribeAsaasTrial`) + lembretes automáticos por e-mail nos dias 5 e 6 antes da cobrança.
  - **Exterior (USD):** Cartão via Stripe Checkout com **7 dias grátis** e autoatendimento no Stripe Customer Portal.
- **Mensagens adequadas sobre Trial e Cancelamento:** *"Teste completo por 7 dias. Avisamos antes do fim do período de teste no plano com lembretes automáticos; cancele quando quiser."* *(Evitar dizer "sem cartão" se o fluxo escolhido no checkout exigir pré-cadastro de cartão no Stripe/Asaas Trial.)*

---

## 10. Posicionamento `[HIPÓTESE]`

- **Categoria:** Plataforma Inteligente de Prontuário Pessoal e Familiar & Letramento em Saúde.
- **Posicionamento:** Entre o repositório genérico de arquivos (Google Drive, WhatsApp, pasta física) e o prontuário institucional fechado (que pertence ao hospital/convênio e não ao paciente). O Vita4Me coloca o histórico nas mãos do paciente, com tradução acessível por IA e exportação médica.
- **Promessa Central:** **Centralize seus exames e histórico médico em um só lugar, entenda seus resultados em linguagem simples e leve um Dossiê completo para suas consultas.**
- **Diferenciais Reais:**
  1. Entende PDFs/fotos de exames de qualquer laboratório e extrai biomarcadores automaticamente;
  2. Gera Dossiê Médico estruturado em PDF pronto para o consultório;
  3. Separa até 5 perfis familiares com isolamento rigoroso;
  4. Arquitetura desenhada desde a origem para privacidade em saúde (sem dados clínicos em `localStorage`, bucket privado, links temporários, isolamento RLS no banco e exclusão completa de conta).
- **Alternativas Existentes:** Google Drive / Dropbox, chats consigo mesmo no WhatsApp, pastas físicas de papel, múltiplos portais isolados de laboratórios, copiar/colar texto em IAs genéricas sem histórico conectado nem privacidade médica estruturada.
- **Razões para Acreditar (RTB):** Simulador interativo direto na página inicial; arquitetura transparente de privacidade/LGPD com URLs públicas dedicadas (`/privacidade`, `/termos`, `/cookies`); trial de 7 dias para testar com seus próprios exames.
- **O que NÃO devemos prometer:** Diagnóstico médico, detecção infalível de doenças, substituição do médico, "IA 100% livre de erros", integração direta com sistemas do SUS/convênios/laboratórios ou sigilo médico profissional equiparado a prontuário hospitalar CFM (o Vita4Me é prontuário *pessoal* de organização).

> **Frase Curta de Posicionamento:**  
> *"Para pacientes e famílias cansados de perder exames e não entender laudos médicos, o Vita4Me é o prontuário pessoal com IA que centraliza todo o histórico, traduz resultados em linguagem clara e gera Dossiês em PDF prontos para a consulta — com privacidade e controle total."*

---

## 11. Messaging House `[HIPÓTESE]`

### Promessa Principal
**"Sua saúde centralizada, traduzida em linguagem clara e pronta para qualquer consulta."**

### Pilares

| Pilar | Argumento Central | Prova no Produto Real | Mensagens-Chave |
|---|---|---|---|
| **1. Organização Sem Esforço** | Pare de caçar PDFs no WhatsApp e em 5 portais de laboratórios diferentes. | Gaveta de Exames + Linha do Tempo Médica + Medicamentos | *"Todos os seus exames originais e histórico médico no bolso, com busca em segundos."* |
| **2. Clareza Sem Medo (IA)** | Entenda seus biomarcadores sem jargões indecifráveis nem pânico no Google. | Central de Exames (OCR + Tradução) + Assistente IA 24/7 | *"Laudos traduzidos para português simples + perguntas inteligentes para levar ao médico."* |
| **3. Preparação para Consulta** | Aproveite cada minuto da consulta médica com histórico organizado. | Dossiê Médico em PDF (1 clique) + Preparação para Consulta | *"Consulta amanhã? Gere um Dossiê Médico completo em PDF em 1 clique."* |
| **4. Saúde da Família** | Cuide de filhos, pais e cônjuge sem misturar documentos ou remédios. | Plano Família com até 5 perfis isolados + Dossiê individual | *"Um único lugar seguro para a saúde de até 5 pessoas da sua família."* |
| **5. Privacidade & Controle** | Seus documentos médicos ficam em cofre privado isolado — não expostos ou vendidos. | Storage privado, Signed URLs 5 min, RLS, sem dados clínicos em `localStorage`, exclusão total LGPD | *"Seus dados clínicos nunca são usados para anúncios nem vendidos a terceiros."* |

---

## 12. Matriz de Objeções e Respostas Comerciais

| Objeção | Resposta Responsável e Útil |
|---|---|
| **"Por que não guardar no Google Drive?"** | O Google Drive guarda arquivos soltos em pastas; ele não lê biomarcadores de dentro do PDF, não traduz termos médicos, não monta gráficos de evolução de glicemia/colesterol, não gerencia doses de remédios nem gera um Dossiê Médico organizado em 1 clique. O Vita4Me guarda o arquivo original **e** transforma os dados em histórico vivo. |
| **"Por que não usar WhatsApp?"** | No WhatsApp, arquivos expiram ou somem em conversas, misturam membros da família, não têm pesquisa clínica estruturada e ficam vulneráveis caso alguém acesse seu celular/WhatsApp Web. No Vita4Me tudo fica categorizado por pessoa, data e tipo de exame, com acesso isolado por conta. |
| **"Meu laboratório já guarda meus exames."** | O portal do laboratório A não mostra os exames que você fez no laboratório B, nem os remédios que toma, suas alergias, vacinas ou cirurgias. Além disso, muitos portais limitam o tempo de acesso. O Vita4Me unifica **todos** os seus laboratórios e médicos para a vida toda. |
| **"Por que pagar?"** | Por R$ 29/mês (ou R$ 23/mês no anual), você tem um assistente estruturado que lê seus laudos, acompanha tendências, guarda originais e gera Dossiês profissionais — economizando horas de busca antes de consultas e evitando repetir exames por perda de histórico. |
| **"É seguro?"** | O sistema foi construído com proteção de tráfego HTTPS/TLS, isolamento estrito por conta no banco de dados (Row-Level Security), documentos originais em cofre privado acessados apenas via links temporários que expiram em minutos, e sem armazenamento de dados médicos no cache local do navegador nem envio de dados de saúde para plataformas de anúncios. |
| **"A IA pode errar?"** | Sim — nenhuma inteligência artificial é infalível, especialmente se um documento estiver borrado ou incompleto. Por isso o Vita4Me sempre preserva o **PDF/imagem original na Gaveta de Exames**, mostra exatamente os valores extraídos para você conferir e recomenda validar qualquer interpretação com seu médico. |
| **"Isso substitui médico?"** | **Nunca.** O Vita4Me é uma ferramenta de organização e letramento em saúde. Ele não faz diagnósticos e não prescreve nem altera medicações — ele ajuda você a chegar muito mais informado para conversar melhor com o seu médico. |
| **"Vale R$ 29 ou R$ 59?"** | R$ 29/mês no plano Individual custa menos de R$ 1 por dia. No plano Família por R$ 59/mês para até 5 pessoas, o custo cai para menos de R$ 12 por pessoa — menos que o preço de um estacionamento de clínica ou de repetir um exame perdido. E você pode testar tudo por 7 dias antes de decidir. |

---

## 13. Segurança como Argumento Comercial (Linguagem de Consumidor)

- **Como comunicar segurança sem revelar arquitetura interna explorável nem prometer invulnerabilidade:**
  - *"Seus documentos médicos ficam armazenados em área privada com acesso restrito à sua conta e links temporários."* ✅
  - *"Arquitetura pensada para a LGPD: cada conta tem acesso isolado ao seu próprio prontuário e você pode excluir sua conta e todos os arquivos a qualquer momento."* ✅
  - *"Seus dados clínicos e exames nunca são compartilhados com Google, Meta ou redes de anúncios."* ✅
  - **Evitar:** *"100% inviolável / à prova de hackers"* ❌ ou citar nomes técnicos internos (nomes de buckets, middlewares, headers de segredo, regras de trigger SQL).

---

## 14. Claims Permitidos, Condicionais e Proibidos

| Categoria | Exemplos |
|---|---|
| **`CLAIMS SEGUROS`** ✅ | • "Centralize seus exames em PDF e imagem em um único lugar"<br>• "Traduza termos técnicos de laudos para linguagem simples e acessível"<br>• "Gere um Dossiê Médico completo em PDF em 1 clique para levar à consulta"<br>• "Gerencie até 5 perfis familiares independentes no Plano Família"<br>• "Seus dados clínicos não são enviados para ferramentas externas de anúncios"<br>• "Teste grátis de 7 dias em ambos os planos" |
| **`CLAIMS QUE EXIGEM CONTEXTO`** ⚠️ | • *"Assistente de IA incluído"* → acrescentar *"sujeito à Política de Uso Justo"* e *"caráter educativo"*.<br>• *"Segurança e conformidade LGPD"* → explicar que é proteção técnica de trânsito/repouso/controle de acesso, não promessa absoluta de inviolabilidade.<br>• *"Cancele quando quiser durante os 7 dias"* → explicar claramente quando há cadastro de cartão para ativação do trial. |
| **`CLAIMS PROIBIDOS / ARRISCADOS`** 🚫 | • Qualquer promessa de **"diagnóstico médico"**, **"laudo médico oficial"**, **"detecta doenças precocemente"**, **"prescreve"**, **"substitui consulta"**.<br>• **"IA ilimitada sem limites"** (no código existe Fair Use / rate limit de 25 req/10m por usuário e coluna `ai_credits` no DB; CTAs e strings da UI já foram saneados para Política de Uso Justo).<br>• **"Mais de 10.000 pacientes"** / números de prova social inventados (strings antigas em `src/i18n/locales/*.ts` já foram removidas porque **não há base real comprovando esse número**).<br>• **"Preços a partir de R$ 19"** ou **"R$ 29,90"** (preço ativo em produção é **R$ 29/mês** Individual e **R$ 59/mês** Família).<br>• **"Integração direta com laboratórios / SUS / MeuSUS"** (não existe no produto). |

---

## 15. Arquitetura de Funil e Eventos

| Etapa do Funil | Evento / Mensuração no Vita4Me | Status Atual | Destino Consentido |
|---|---|---|---|
| **Impressão → Clique** | Impressões/Cliques em Meta Ads / Google Ads + parâmetros `utm_*`, `gclid`, `fbclid`, `msclkid` na URL de entrada | `[IMPLEMENTADO]` (captura UTM/click IDs condicionada ao CMP) | Local → `user_attribution` (após aceite) |
| **Landing View** | `landing_view` + `page_view` (SPA) | `[IMPLEMENTADO]` | `ANALYTICS_ALLOWED` (GTM → GA4) |
| **Visualização de Planos** | `pricing_viewed` (via `IntersectionObserver` na seção `#planos` e abertura do `BillingModal`) | `[IMPLEMENTADO]` | `MARKETING_ALLOWED` (GTM → GA4 / Meta) |
| **Clique em CTA** | `cta_clicked` (`cta_id: hero_start_trial`, `hero_login`, etc.) | `[IMPLEMENTADO]` | `ANALYTICS_ALLOWED` |
| **Início de Cadastro / OAuth** | `signup_started`, `oauth_initiated` | `[IMPLEMENTADO]` | `ANALYTICS_ALLOWED` |
| **Cadastro Concluído / Login** | `signup_completed` (apenas cadastro e-mail atualmente; Google OAuth primeiro acesso ainda pode ganhar detecção dedicada), `login_completed` | `[IMPLEMENTADO]` (parcial p/ OAuth novo usuário) | `signup_completed`: `MARKETING_ALLOWED`; `login_completed`: `ANALYTICS_ALLOWED` |
| **Onboarding** | `onboarding_started`, `onboarding_completed` | `[IMPLEMENTADO]` | `INTERNAL_ONLY` (nunca sai p/ externos) |
| **Paywall / Seleção / Checkout** | `paywall_viewed`, `plan_selected`, `checkout_started` | `[IMPLEMENTADO]` | `MARKETING_ALLOWED` |
| **Trial Iniciado** | `trial_started` (confirmado server-side por webhook Stripe/Asaas) | `[IMPLEMENTADO]` | `MARKETING_ALLOWED` |
| **Ativação / Uso Clínico** | `exam_upload_started`, `exam_upload_completed`, `drawer_opened`, `ai_first_use`, `ai_used`, `health_indicator_created`, `medication_created`, `family_member_created` | `[IMPLEMENTADO]` | **`INTERNAL_ONLY`** (Supabase `product_analytics_events` sem conteúdo clínico) |
| **Assinatura Paga Confirmada** | `subscription_started` / `subscription_activated` (confirmado exclusivamente por webhook Stripe/Asaas) | `[IMPLEMENTADO]` | `MARKETING_ALLOWED` |
| **Cancelamento / Falha** | `subscription_cancelled`, `payment_failed` | `[IMPLEMENTADO]` | `ANALYTICS_ALLOWED` / Interno |
| **Retenção / Dossier / Renovação** | `dossier_exported`, `invoice_renewal_paid` | `[PLANEJADO / RECOMENDADO]` | `dossier_exported` (`INTERNAL_ONLY` ou contagem agregada sem dados médicos) |

---

## 16. Analytics e Atribuição `[IMPLEMENTADO]` `[VALIDADO EM PROD]`

- **Stack Ativo em Produção (`https://vita4me.com`):**
  - **CMP LGPD próprio** (`CookieConsentBanner.tsx`) sem dark pattern (botões *Rejeitar não essenciais*, *Personalizar* e *Aceitar todos* + reabertura persistente no rodapé/legais/configurações).
  - **Google Consent Mode v2:** inicia com `analytics_storage`, `ad_storage`, `ad_user_data`, `ad_personalization` = `'denied'` antes de qualquer tag.
  - **Google Tag Manager (`GTM-N9WNJPJ5`):** única camada de carregamento de tags Google/Meta; **GA4 (`G-SCFN648D6Z`)** e **Meta Pixel** são gerenciados exclusivamente via GTM (sem tags diretas duplicadas no código).
  - **Validação em Produção (16/11/2026):** Confirmado em produção o carregamento consentido do `GTM-N9WNJPJ5`, disparo validado de **`page_view` e `scroll` no GA4 (`G-SCFN648D6Z`)**, processamento de **`PageView` na Meta**, e inspeção via **Tag Assistant** em navegador Chrome limpo *(observação prática: Brave com Shields ativo bloqueia tags e gera falsos negativos no debug)*.
  - **Microsoft Clarity (`zeoezbfi2a`):** ativo apenas mediante consentimento Analytics e bloqueado em todas as rotas privadas/auth (`/app/*`, `/login`, `/cadastro`, `/reset-password`, `/auth/confirm`).
  - **Atribuição:** modelo dual **First-Touch (imutável)** + **Last-Touch (atualizável)** gravando UTMs somente após consentimento e persistindo `gclid`/`fbclid`/`msclkid` exclusivamente com consentimento de Marketing (removidos na revogação).
- **Métricas Mais Importantes para Aquisição Inicial:** Taxa de aceite do CMP (para estimar parcela observável nos pixels vs consent mode), CTR de anúncio, Custo por Signup (`signup_completed`), Taxa de início de Trial (`trial_started`), Ativação no produto (1º exame enviado / 1º Dossiê gerado nos eventos internos), Conversão Trial-to-Paid (`subscription_started`) por canal/UTM (`first_touch` vs `last_touch`).

---

## 17. KPIs Essenciais (Sem Valores Inventados)

| Categoria | KPI | Fórmula / Definição Operacional |
|---|---|---|
| **Aquisição** | **CTR** (Click-Through Rate) | `Cliques ÷ Impressões × 100` |
| **Aquisição** | **CPC** (Custo por Clique) | `Investimento em Mídia ÷ Cliques` |
| **Aquisição** | **CVR Landing → Cadastro** | `signup_completed ÷ landing_view × 100` *(considerando amostra consentida + dados internos server-side)* |
| **Ativação** | **Taxa de Upload 1º Exame (D0–D7)** | `Usuários com exam_upload_completed ÷ Total de cadastros × 100` |
| **Conversão** | **CAC / CPA Trial** | `Investimento em Mídia ÷ trial_started` |
| **Conversão** | **CPA Pagante** | `Investimento em Mídia ÷ Novos pagantes (subscription_started)` |
| **Conversão** | **Trial-to-Paid Rate** | `Assinantes pagos convertidos após dia 7 ÷ Trials iniciados × 100` |
| **Receita** | **MRR** (Monthly Recurring Revenue) | `Soma da receita mensal recorrente ativa (mensal + anual/12)` |
| **Receita** | **Mix Individual vs Família** | `% assinantes Família (R$ 59) vs Individual (R$ 29)` |
| **Retenção** | **Churn Mensal** | `Assinaturas canceladas no mês ÷ Base pagante no início do mês × 100` |
| **Retenção** | **LTV Estimado** | `(Ticket Médio Mensal × Margem Bruta) ÷ Churn Mensal` |
| **Produto** | **Taxa de Opt-in CMP** | `Consentimentos analytics/marketing ÷ Sessões totais CMP` (via `tracking_consent_logs` + servidor) |

---

## 18. Estratégia Inicial — Meta Ads `[HIPÓTESE]`

- **Objetivo Inicial Recomendado:** Campanhas de **Conversão / Vendas** otimizadas inicialmente para evento mais frequente do funil (`CompleteRegistration` via `signup_completed` ou `StartTrial` via `trial_started` assim que houver volume; posteriormente `Purchase` com `subscription_started`).
- **Estrutura Inicial Simples (Anti-Fragmentação):**
  - 1 Campanha de Teste (ABO ou CBO controlada) com 2–3 Conjuntos amplos/temáticos segmentados apenas por idade/localização Brasil + posicionamentos automáticos (Reels, Stories, Feed):
    1. *Conjunto 1 — Aberto Brasil (25–55 anos):* deixar o criativo filtrar (foco dor de exames perdidos/tradução de laudo);
    2. *Conjunto 2 — Interesse Pais/Família:* ângulo de gestão de saúde de filhos e pais idosos (Plano Família R$ 59);
    3. *Conjunto 3 — Interesse Bem-Estar / Fitness / Saúde Preventiva:* ângulo de check-up e evolução de biomarcadores.
- **Formatos de Criativos para Testar:** Vídeos curtos (15–30s UGC/demonstração de tela mostrando laudo complexo virando resumo simples), Carrossel Antes x Depois do Dossiê PDF, Estáticos diretos com pergunta-gancho.
- **Remarketing Futuro `[PLANEJADO]`:** Visitantes da Landing / `ViewContent` (`pricing_viewed`) / `InitiateCheckout` (`checkout_started`) que não concluíram cadastro/trial em 7–14 dias *(respeitando apenas quem concedeu consentimento de Marketing)*.
- **Eventos Necessários via GTM:** `PageView`, `ViewContent` (`pricing_viewed`), `CompleteRegistration` (`signup_completed`), `InitiateCheckout` (`checkout_started`), `StartTrial` (`trial_started`), `Purchase` (`subscription_started`) — todos já disponíveis no `dataLayer` com `event_id`.

---

## 19. Estratégia Inicial — Google Ads `[PLANEJADO / PENDENTE]`

> *Status atual no código: variáveis `VITE_GOOGLE_ADS_ID` e labels estão vazias intencionalmente aguardando conclusão do faturamento da conta Google Ads.*

- **Canal Prioritário:** **Search (Rede de Pesquisa)** capturando demanda de alta intenção existente.
- **Grupos Temáticos de Keywords `[HIPÓTESE]` (Sem volume inventado):**
  1. *Entender / Traduzir Exames:* "como entender exame de sangue", "traduzir laudo médico", "explicação resultado exame laboratorial", "aplicativo para ler exame de sangue".
  2. *Organização de Exames / Prontuário:* "aplicativo para guardar exames médicos", "organizar histórico médico pessoal", "onde guardar exames pdf", "prontuário pessoal digital".
  3. *Saúde da Família:* "organizar exames da família", "aplicativo histórico médico família", "gerenciar remédios e exames dos pais".
  4. *Preparação de Consulta / Dossiê:* "resumo histórico médico para consulta", "dossiê médico pdf".
- **Negativas Conceituais Obrigatórias:** `"grátis para sempre"`, `"curso"`, `"faculdade medicina"`, `"vaga"`, `"receita médica pdf"`, `"atestado falso"`, `"remédio comprar"`, `"hospital perto de mim"`, `"prontuário SUS"`, `"software médico clínica"`, `"sistema para consultório"` *(evitar cliques B2B de médicos buscando prontuário eletrônico para clínica — o Vita4Me é **B2C paciente/família**!)*.
- **Landing Pages:** Início direcionado para `https://vita4me.com/` com âncora direta no simulador (`#tradutor-ia`) ou seção de planos (`#planos`) preservando parâmetros `utm_*` e `gclid`.
- **Conversões Futuras:** Importar via GTM ou Offline Conversions após faturamento ativo: `signup_completed`, `trial_started`, `subscription_started`.

---

## 20. Biblioteca de 16 Ângulos Estratégicos (Baseados no Produto Real) `[HIPÓTESE]`

1. **O "Cadê aquele exame?" na recepção:** Você está na clínica e precisa do exame de 8 meses atrás que ficou no portal de outro laboratório.
2. **Ansiedade pós-laudo antes da consulta:** O exame chegou na sexta à noite e você não entende uma palavra do PDF até a consulta na terça.
3. **Pare de jogar seus sintomas em pânico no Google:** Troque buscas assustadoras por explicação organizada dos seus próprios marcadores e perguntas para o médico.
4. **Consulta de 15 minutos bem aproveitada:** Leve um Dossiê Médico em PDF com exames, remédios contínuos e alergias para o médico ir direto ao que importa.
5. **Central da Saúde Familiar (Filhos & Pais):** Chega de confundir carteirinhas, receitas e exames de 4 pessoas diferentes no mesmo celular.
6. **Troca de médico sem recomeçar do zero:** Mudou de médico ou cidade? Seu histórico vitalício vai com você em um PDF único.
7. **Múltiplos laboratórios, zero fragmentação:** Fez sangue no laboratório A, imagem na clínica B e check-up no C — o Vita4Me junta tudo em uma única linha do tempo.
8. **Saúde dos pais idosos organizada à distância:** Filhos que acompanham exames, medicamentos e histórico médico dos pais em perfil dedicado.
9. **Perguntas prontas para o seu médico:** A IA traduz o exame **e** sugere o que vale perguntar na próxima consulta.
10. **Seu histórico em gráficos, não em PDFs soltos:** Veja como glicemia, colesterol e vitamina D evoluíram ao longo dos exames.
11. **Emergência não espera senha de portal de laboratório:** Tenha alergias, tipo sanguíneo e medicamentos em uso sempre acessíveis.
12. **WhatsApp não é arquivo médico:** Fotos e PDFs no WhatsApp vencem, misturam com trabalho e somem na troca de celular.
13. **Privacidade real para seus dados mais íntimos:** Documentos clínicos em cofre privado com controle exclusivo seu — nada de vender perfil de saúde.
14. **Prevenção & Check-up Anual Inteligente:** Compare o check-up deste ano com o do ano passado em segundos.
15. **Custando menos que um café por semana:** Plano Individual por R$ 29/mês (R$ 23/mês anual) e menos de R$ 12 por pessoa no Plano Família.
16. **Teste por 7 dias com um exame seu:** Faça upload de um laudo antigo ou recente hoje e veja na prática em segundos.

---

## 21. Biblioteca Criativa Estratégica `[HIPÓTESE]`

### 21.1 Hooks para Vídeo (20 opções)
1. *"Acabou de receber o PDF do seu exame e não entendeu nada dessas siglas?"*
2. *"Se você guarda seus exames médicos no WhatsApp ou numa pasta de papel, precisa ver isso."*
3. *"Você tem consulta amanhã e lembra exatamente todos os exames e remédios dos últimos 2 anos?"*
4. *"Por que cada exame seu fica preso no site de um laboratório diferente?"*
5. *"Antes de pesquisar seu resultado de exame no Google e ficar com medo, faz isso aqui."*
6. *"Quem cuida dos exames dos filhos, do marido e dos pais sabe o caos que é na hora da consulta."*
7. *"Olha a diferença entre chegar na consulta com 14 PDFs soltos vs levar isso aqui."*
8. *"Testei enviar um hemograma em PDF aqui e olha o que apareceu em segundos."*
9. *"O erro que quase todo mundo faz depois de fazer exame de sangue."*
10. *"Como eu organizo toda a saúde da minha família num único lugar sem depender do portal do laboratório."*
11. *"Médico perguntou qual remédio seu pai toma e deu branco? Nunca mais."*
12. *"Você sabia que seu histórico médico é seu, mas fica espalhado em 5 lugares diferentes?"*
13. *"Isso aqui substitui médico? Não — mas faz sua consulta render 3x mais."*
14. *"Tem algum exame de 2024 guardado no seu celular que você não acharia em 10 segundos?"*
15. *"Glicose, LDL, TSH... tudo explicado em português normal e sem susto."*
16. *"Como gerar um Dossiê Médico em PDF com 1 clique antes de ir ao médico."*
17. *"Menos de R$ 1 por dia para organizar toda a sua vida médica e nunca mais perder um laudo."*
18. *"Você faz exame todo ano, mas já comparou sua evolução dos últimos 3 check-ups?"*
19. *"Pare de tirar print de receita e perder na galeria do celular."*
20. *"Seus pais não usam aplicativo? Você consegue gerenciar o perfil deles no seu próprio celular."*

### 21.2 Headlines (10 opções)
1. *"Todos os seus exames organizados e traduzidos em linguagem simples."*
2. *"Chega de exames perdidos: seu prontuário pessoal e familiar em um só lugar."*
3. *"Entenda seus laudos médicos em segundos e chegue preparado à consulta."*
4. *"Transforme PDFs médicos complexos em um Dossiê claro para o seu médico."*
5. *"A saúde da sua família inteira organizada — até 5 perfis em uma conta."*
6. *"Seu histórico de exames, remédios e vacinas sempre no bolso."*
7. *"Menos ansiedade pós-exame, consultas médicas mais produtivas."*
8. *"Portais de laboratório somem com o tempo. Seu histórico fica para a vida toda."*
9. *"Centralize exames, acompanhe indicadores e entenda seus resultados com IA."*
10. *"Experimente 7 dias grátis e organize seu primeiro exame em segundos."*

### 21.3 CTAs (10 opções)
1. *"Começar Teste Grátis de 7 Dias"* (já ativo no site)
2. *"Testar com Meu Primeiro Exame"*
3. *"Ver Simulador Interativo"*
4. *"Organizar Meus Exames Agora"*
5. *"Conhecer o Plano Família"*
6. *"Criar Meu Prontuário Gratuito por 7 Dias"*
7. *"Gerar Meu Primeiro Dossiê Médico"*
8. *"Ver Planos e Preços"*
9. *"Experimentar Sem Compromisso por 7 Dias"*
10. *"Centralizar a Saúde da Família"*

### 21.4 Ideias de Reels (10 conceitos)
1. **Tela dividida "Laudo Bruto x Tradução Vita4Me":** Mostra PDF real fictício sendo enviado e os biomarcadores saindo explicados.
2. **POV Sala de Espera:** Pessoa desesperada procurando PDF no WhatsApp vs pessoa abrindo a Gaveta de Exames em 2 toques.
3. **Checklist de 30s antes da consulta:** Como gerar o Dossiê Médico PDF com alergias, remédios e últimos exames.
4. **Cuidando dos pais:** Filho organizando perfil separado para a mãe em segundos no Plano Família.
5. **Mito vs Fato sobre IA na saúde:** *"IA não diagnostica — ela organiza e traduz para você conversar melhor com o médico."*
6. **Evolução no gráfico:** Comparando check-up de 2024 vs 2025 vs 2026 sem precisar abrir 3 PDFs.
7. **3 sinais de que seu arquivo de saúde está desorganizado:** Pasta amassada, 4 apps de laboratório, print de receita na galeria.
8. **Tour rápido de 25s pelo painel:** Visão geral, Gaveta de Exames, Medicamentos, Assistente IA e Dossiê PDF.
9. **Quanto custa perder um exame?** R$ 29/mês vs tempo perdido e repetição de exames em consulta.
10. **Perguntas inteligentes para o médico:** Mostrando a caixa real de perguntas sugeridas gerada pelo sistema.

### 21.5 Conceitos de Anúncios Estáticos (10 opções)
1. **Card Comparativo Visual:** Esquerda (vermelho): Laudo técnico "LDL-C 154 mg/dL • HbA1c..." / Direita (verde Vita4Me): Explicação clara + "Pergunta sugerida para sua consulta".
2. **Mockup Dossiê Médico PDF:** Folha limpa "Dossiê Clínico Digital" com selo "Pronto para consulta em 1 clique".
3. **4 Ícones de Caos → 1 Solução:** Ícones de WhatsApp + E-mail + Papel + 3 Portais apontando para o ícone Vita4Me ("Centralize tudo").
4. **Card Plano Família:** "Até 5 perfis familiares por R$ 59/mês (menos de R$ 12 por pessoa)".
5. **Tipografia Direta Fundo Verde Escuro (`#0A3B2E`):** *"Consulta médica amanhã? Cadê seus últimos exames?"*
6. **Card Gaveta de Exames:** Visual da busca por laboratório/membro mostrando PDFs organizados e seguros.
7. **Card Privacidade & Ética:** *"Não faz diagnóstico. Prepara você para a consulta com seus dados isolados."*
8. **Checklist "Drive vs Vita4Me":** Drive guarda arquivo; Vita4Me lê biomarcadores, gera gráficos, organiza remédios e exporta Dossiê.
9. **Card Check-up Anual:** *"Você lembra quanto deu seu colesterol no ano passado?"*
10. **Banner Trial:** *"7 dias grátis para organizar seus laudos hoje — R$ 29/mês após o teste."*

---

## 22. Análise da Landing Page Atual & Oportunidades de CRO

### 22.1 Estrutura Atual Observada no Código (`src/components/LandingPageView.tsx`) `[FATO]`

1. **Top Announcement Bar:** Destaca "Vita4Me 2.0: Tradução instantânea... disponível com 7 dias grátis" + CTA direto.
2. **Navbar Sticky:** Logo, links âncora (`#como-funciona`, `#tradutor-ia`, `#dossie-medico`, `#planos`, `#seguranca`, `#faq`), `LanguageSelector` (PT/EN/ES), Login / Começar Trial.
3. **Hero Section:** Watermark do logo, badge "Plataforma Médica Inteligente com IA", H1, subtítulo, **dois CTAs** (Primário: Trial -> abre `BillingModal` diretamente; Secundário: Login), trust indicators (Criptografia, LGPD, Ética Clínica) e **Simulador Interativo Antes/Depois** (3 exemplos clicáveis: Perfil Lipídico, Glicemia/HbA1c, Hemograma).
4. **Faixa de Confiança/Valor (Seção 5):** 4 blocos não numéricos ("Privacidade", "Tudo em 1", "Segundos", "7 Dias").
5. **Grid de 6 Funcionalidades (`#como-funciona`)**: Central de Exames, Dossiê Médico, Assistente IA, Gestão Familiar, Linha do Tempo, Privacidade & LGPD.
6. **Seção de Planos (`#planos`)**: Seletor **Brasil (BRL) / Exterior (USD)** + seletor **Mensal / Anual (20% OFF)** + Cards **Individual (R$ 29)** e **Família (R$ 59)**.
7. **FAQ (7 perguntas)** + **CTA Final** + **Rodapé** (links modais + rotas `/privacidade`, `/termos`, `/cookies` e **Preferências de Cookies**).

### 22.2 Oportunidades de CRO (Sem Alterar Código Agora) `[PLANEJADO / RECOMENDAÇÃO]`

1. **CTA Primário indo direto para `BillingModal` antes do Cadastro/Demonstração:** Usuário frio clicando no CTA principal do Hero vê imediatamente o modal de checkout/planos antes mesmo de criar conta ou testar fluxo guiado — testar como experimento A/B (ver Seção 26) levar para `/cadastro` com trial ou manter modal com fluxo mais suave.
2. **JSON-LD do `index.html` (`[RESOLVIDO]`):** O schema foi alinhado para `"price": "29.00"`, `"priceCurrency": "BRL"` e descrição `"Planos Individual (R$ 29/mês) e Família (R$ 59/mês) com 7 dias de teste grátis"`, em consistência exata com `#planos`.
3. **Demonstração visual do Dossiê PDF e da Gaveta de Exames:** Hoje apenas o Tradutor IA tem simulador interativo visual; incluir uma prévia visual real (mockup anonimizado) do Dossiê Médico PDF e dos Perfis Familiares aumenta tangibilidade do valor antes do cadastro.
4. **Seção "Para Quem É / Casos de Uso":** Ajudar visitantes a se identificarem rápido ("Para você" vs "Para cuidar dos seus filhos e pais").
5. **Sinalização clara de Pix vs Cartão na própria seção `#planos`:** Reduz fricção mental sobre como funcionam os 7 dias grátis no Brasil antes de clicar.

---

## 23. SEO & AI Search (GEO) `[FATO]` + `[HIPÓTESE]`

- **Estado Atual Implementado `[FATO]`:**
  - `robots.txt` libera crawlers tradicionais e motores de IA (`GPTBot`, `ClaudeBot`, `PerplexityBot`, `Google-Extended`, `CCBot`) para páginas públicas e bloqueia `/api/`, `/app/`, `/settings/`, `/dashboard/`, `/checkout/`.
  - `sitemap.xml` indexa `https://vita4me.com/`, `/privacidade`, `/termos`, `/cookies`.
  - `llms.txt` resume o produto e limites éticos em `https://vita4me.com/llms.txt`.
  - `index.html` contém Open Graph, Twitter Card, Canonical e Schema.org (`WebSite`, `Organization`, `SoftwareApplication`, `FAQPage`).
- **Clusters / Intenções de Busca Futuros `[HIPÓTESE]` (Sem inventar volume):**
  1. *Cluster Letramento em Exames (Informacional / Meio de Funil):* páginas explicando como ler hemograma, perfil lipídico, TSH/T4, hemoglobina glicada, vitamina D, sempre com CTA para organizar/traduzir no Vita4Me.
  2. *Cluster Prontuário Pessoal & Organização:* *"como organizar exames médicos"*, *"aplicativo para guardar exames"*, *"como montar pasta de exames para consulta"*.
  3. *Cluster Saúde Familiar:* *"como organizar histórico médico dos pais idosos"*, *"carteira de vacinação e exames dos filhos digital"*.
- **Páginas Futuras Recomendadas:** `/tradutor-de-exames`, `/dossie-medico`, `/plano-familia`, `/blog` ou guias educativos revisados clinicamente.

---

## 24. Branding & Identidade Visual `[FATO]`

Extraído diretamente de `LandingPageView.tsx`, `index.html`, `src/index.css` e `public/`:
- **Nome Oficial:** `Vita4Me` (logotipo estilizado `vita` + `4` em verde-lima + `me`; subtítulo *"Saúde Inteligente"*).
- **Assets Públicos:** `/logo-icon-transparent.png`, `/logo-full-transparent.png`, ícones PWA (`16px` a `512px`).
- **Paleta da Marca Pública (Landing Dark Forest & Emerald):**
  - Fundo Canvas Escuro: `#061F18`
  - Verde Floresta Primário / Cards: `#0A3B2E`
  - Verde Médio / Bordas e Destaques de Seção: `#126D4A`
  - Verde Lima Ação / CTAs / Brand Accent (`4`): `#7AC943` (hover `#96DC63`)
  - Texto Secundário Suave: `#CDEBC5`
  - Texto Principal Claro: `#F3FAF6` / `#FFFFFF`
- **Sistema do App Interno (`index.css`):** Suporte completo a **Modo Claro** (fundos `#F8FAFC` / `#FFFFFF` com acento esmeralda `#059669`) e **Modo Escuro** (obsidian `#121212` / cards `#181818` com acento `#1DB954`).
- **Tipografia (`index.html`):** `Plus Jakarta Sans` (interface/headlines) e `JetBrains Mono` (badges técnicos, valores numéricos e datas).
- **Personalidade & Tom de Voz:** Acolhedor, claro, organizado, ético e empoderador — nunca alarmista, sensacionalista ou prescritivo.

---

## 25. Pilares Editoriais de Conteúdo `[PLANEJADO]`

| Pilar Editorial | Objetivo | Tipo de Conteúdo | Público | CTA Padrão |
|---|---|---|---|---|
| **1. "Decifrando seu Laudo"** | Atrair pessoas com dúvidas sobre exames comuns e gerar autoridade educativa | Reels curtos, carrosséis didáticos, guias SEO sobre marcadores (LDL, TSH, HbA1c) sem diagnóstico | Pacientes pós-exame | *"Traduza e organize seus exames no Vita4Me (7 dias grátis)"* |
| **2. "Consulta Sem Esquecimento"** | Mostrar o ganho prático antes da consulta médica | Checklists pré-consulta, demonstrações do Dossiê Médico PDF | Pacientes em acompanhamento / check-up | *"Gere seu Dossiê em PDF em 1 clique"* |
| **3. "Saúde da Família Organizada"** | Impulsionar adoção do Plano Família (ticket R$ 59) | Histórias de organização de exames de filhos, vacinas e acompanhamento de pais idosos | Mães, pais e cuidadores | *"Organize até 5 perfis no Plano Família"* |
| **4. "Privacidade & Controle dos Seus Dados"** | Quebrar objeções de segurança em IA e dados médicos | Explicações transparentes de como proteger seus exames (WhatsApp vs ambiente privado) | Usuários céticos quanto à IA/privacidade | *"Conheça nossa estrutura de privacidade"* |

---

## 26. Backlog Priorizado de Experimentos `[PLANEJADO]`

*(Nenhum baseline inventado; métricas base devem ser capturadas nas primeiras semanas pós-lançamento.)*

| Prioridade | Hipótese | Mudança Proposta | Métrica Alvo | Critério de Sucesso |
|---|---|---|---|---|
| **P0** | Abrir checkout (`BillingModal`) direto do Hero gera atrito maior em tráfego frio que levar primeiro para criação de conta com trial guiado | Testar CTA Hero → `/cadastro?plan=...` vs abertura direta do `BillingModal` | `CVR Landing → signup_completed` e `trial_started` | Aumento estatisticamente consistente de `trial_started` sem queda de `trial-to-paid` |
| **P0** | Mostrar o fluxo Pix x Cartão com 7 dias grátis já na seção `#planos` reduz abandono dentro do checkout | Explicitar nos cards da landing a opção de Cartão (7 dias grátis) e Pix Brasil | `plan_selected → checkout_started` e conclusão do checkout | Redução de abandono entre `checkout_started` e `trial_started`/`subscription_started` |
| **P1** | Exibir prévia visual real (anonimizada) do **Dossiê PDF** e dos **Perfis Familiares** na landing aumenta interesse no plano Família | Adicionar carrossel ou aba no simulador para Dossiê PDF + Família além do Tradutor IA | Taxa de seleção do plano `family` vs `individual` | Elevação da participação do plano Família (`plan_tier = family`) |
| **P1** | Identificar "quem está se cadastrando" no onboarding melhora ativação nos primeiros 3 dias | Pergunta opcional leve no início do onboarding (uso próprio vs família + principal objetivo) | `exam_upload_completed` em D0–D3 | Maior conclusão do primeiro upload de exame após o signup |
| **P2** | Páginas SEO dedicadas por tipo de exame (Hemograma, Perfil Lipídico, Tireoide) capturam intenção orgânica com CPA baixo | Criar landing pages educativas focadas conectadas ao CTA de teste 7 dias | Tráfego orgânico qualificado + `signup_completed` por `landing_path` | Conversão orgânica mensurada via `first_touch` igual ou superior à média do site |

---

## 27. Perguntas que Precisamos Responder com Dados (Pesquisa & Analytics)

Antes de escalar orçamento de mídia, usar eventos do funil + micro-pesquisa leve no onboarding (sem coletar diagnóstico público no analytics) para responder:
1. **Origem real:** Qual canal (Meta, Google Search, orgânico, indicação) traz usuários que realmente chegam ao `exam_upload_completed`?
2. **Motivo do cadastro:** O usuário entrou por **um exame recém-recebido** que queria entender hoje, ou para **organizar histórico antigo antes de uma consulta**?
3. **Principal dor percebida:** Tradução pela IA, Gaveta para não perder PDFs ou Dossiê PDF para consulta?
4. **Uso individual vs familiar:** Quem gerencia a conta — a própria pessoa ou um cuidador (mãe/pai/filho de idoso)? Quantos perfis de fato são criados?
5. **Frequência de uso:** Com que periodicidade os usuários voltam fora da semana de exame (lembretes de medicação / rotina / chat)?
6. **Momento "Aha!" (Ativação):** Enviar **1 exame** ou gerar **1 Dossiê PDF** prevê maior retenção e conversão de trial para pago?
7. **Abandono:** Em qual tela ocorre maior desistência — CMP, tela de cadastro, exigência de CPF/cartão no checkout ou após ver o app vazio?
8. **Disposição de pagamento:** A diferença entre R$ 29 (Individual) e R$ 59 (Família) e a opção Anual (20% OFF) estão equilibradas?

---

## 28. Marketing Guardrails (Regras Rígidas para Agências, IAs e Copywriters)

1. **NUNCA inventar funcionalidades** não implementadas no produto (ex.: integração automática com laboratórios/SUS, leitura de exame por Bluetooth/relógio).
2. **NUNCA inventar usuários, depoimentos, selos médicos ou números de prova social** (como "10.000 usuários", "99% de aprovação", "aprovado pelo CRM").
3. **NUNCA prometer diagnóstico clínico, prevenção garantida de doenças ou substituição do médico.**
4. **NUNCA usar medo médico irresponsável** (*"Você pode estar doente sem saber..."*, *"Descubra problemas graves agora"*).
5. **NUNCA prometer segurança absoluta** (*"100% impossível de hackear"*).
6. **NUNCA enviar ou sugerir envio de conteúdo clínico/saúde** em parâmetros de URL, UTMs ou eventos de pixels de mídia.
7. **SEMPRE usar os preços ativos reais do checkout:** Individual **R$ 29/mês** (R$ 23/mês anual) e Família **R$ 59/mês** (R$ 47/mês anual) no Brasil; **US$ 9,90** e **US$ 19,90** no Exterior; trial de **7 dias grátis**.
8. **SEMPRE distinguir claramente Fato do Produto, Hipótese de Campanha e Recomendação.**
9. **SEMPRE respeitar o CMP LGPD:** não tentar contornar Consent Mode v2 nem adicionar scripts diretos fora do GTM (`GTM-N9WNJPJ5`).

---

## 29. Resumo Executivo para Nova IA ou Agência (1 Página)

**O que é o Vita4Me (`https://vita4me.com`):**  
É um SaaS B2C de **prontuário pessoal e familiar com IA** voltado para organização de exames, letramento em saúde e preparação para consultas médicas. O paciente envia laudos em PDF ou imagem, o sistema extrai biomarcadores e explica em linguagem simples (sem diagnosticar nem prescrever), guarda os arquivos originais na **Gaveta de Exames**, acompanha indicadores/medicamentos/linha do tempo, oferece um **Assistente IA conectado ao histórico** e gera um **Dossiê Médico em PDF** com 1 clique para levar ao médico.

**Planos Ativos em Produção:**  
- **Individual:** **R$ 29/mês** (ou R$ 23/mês no plano anual — 20% OFF) | Exterior: **US$ 9,90/mês** (US$ 7,90 anual).  
- **Família (até 5 perfis independentes):** **R$ 59/mês** (ou R$ 47/mês no plano anual — 20% OFF) | Exterior: **US$ 19,90/mês** (US$ 14,90 anual).  
- **Período de Teste:** **7 dias grátis** (Brasil via Asaas Pix/Cartão; Exterior via Stripe).

**Como Posicionar:**  
*"Não é sistema para consultório nem substitui o médico; não é apenas um Google Drive passivo. É a forma mais clara, organizada e privada de guardar seus exames e da sua família, entender seus resultados sem jargões e chegar preparado em qualquer consulta."*

**O Que Está Medido e Validado Hoje (16/11/2026):**  
- Tagging via **GTM (`GTM-N9WNJPJ5`)** gerenciando **GA4 (`G-SCFN648D6Z`)** e **Meta Pixel** (sem duplicação no código), **Microsoft Clarity (`zeoezbfi2a`)** restrito estritamente às rotas públicas, **CMP LGPD próprio + Consent Mode v2 (`denied` por padrão)**, captura de **UTMs/First-Touch/Last-Touch** e conversões pagas confirmadas por webhooks server-side (`trial_started`, `subscription_started`).  
- **Regra de ouro de privacidade:** nenhum exame, medicamento, sintoma ou dado de prontuário vai para Google ou Meta.  
- **Ainda pendente de ativação externa:** conta/labels de conversão do **Google Ads** (após faturamento) e **Meta CAPI** (quando token for criado).

**Por Onde Começar Agora:**  
1. Validar funil limpo sem inventar provas sociais nem prometer diagnóstico;  
2. Testar 3 grandes ângulos iniciais no Meta Ads (*Tradução do exame pós-laudo*, *Dossiê PDF pré-consulta*, *Saúde da família até 5 perfis*) respeitando os guardrails da Seção 28;  
3. Acompanhar `signup_completed → exam_upload_completed (interno) → trial_started → subscription_started` para responder às perguntas da Seção 27 antes de escalar verba.
