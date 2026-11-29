# Legion Academy — separação de ambientes

## Situação atual (testes)
- Código publicado no GitHub Pages: `main` do repositório `systemsnfs/plataforma-cursos`.
- Banco de dados: Supabase `vfbwdcdzfuupdsnlxhds` (`plataforma-cursos`).
- Pagamentos: Mercado Pago em ambiente de TESTE (`MP_ACCESS_TOKEN_TEST`).
- Não transferir os usuários, pagamentos, matrículas ou permissões do Telegram existentes para produção.
- Não usar credenciais reais de Mercado Pago neste ambiente.

## Preparação da produção (esta ramificação: `producao-preparacao`)
- Esta ramificação **não é o site público de produção**; não foi publicada via GitHub Pages.
- Projeto Supabase de produção criado: `mfporwyuwdgtrhoakrej`, organização `naysantana98's Org`, região `sa-east-1`.
- `js/config.js` nesta ramificação aponta exclusivamente para o Supabase de produção, com chave pública.
- **Feito:** criadas 14 tabelas com chaves, FKs e restrições, RLS e políticas para cursos, módulos, aulas, alunos, matrículas, pagamentos, Telegram e mídia.
- **Feito:** criada proteção de cadastro pago, perfis padrão de aluno, funções privadas de autorização, buckets privados `videos` e `materiais`.
- **Feito:** importados apenas metadados de 1 curso, 5 módulos e 24 aulas, sem alunos, pagamentos, matrículas ou acessos de teste.
- **Importante:** curso importado `active=false`, aulas `published=false` e seus `video_url` / `material_url` vazios até a **migração dos arquivos**. Não ativar conteúdo antes disso.
- **Pendente:** migrar arquivos de vídeo/PDF para storage de produção, ajustar autenticação da mídia, finalizar políticas de discussão/progresso e implantar Edge Functions revisadas.
- **Pendente:** criar a conta administradora independente via fluxo seguro de convite/autenticação, configurar e testar URLs de redirecionamento e recuperação de senha; remetente SMTP se necessário.
- Definir uma URL pública distinta para produção ou para testes; atualizar `js/config.js` e os endereços de redirecionamento embutidos nas Edge Functions para cada ambiente.
- Só configurar credenciais reais e habilitar cobranças reais após teste de ponta a ponta e confirmação explícita.
- Testar webhook com validação de assinatura, compras aprovadas, recusadas e estornadas, criação de conta sem e-mail, acesso ao curso e regras do Telegram.
- Revisar a segurança do fluxo de criação de contas, controle de autorizações e recuperação de contas antes da entrada em produção.

## Como manter os dados isolados
- **Teste**: apenas pedidos e alunos fictícios.
- **Produção**: banco, autenticação e storage novos; não importar `payments`, `auth.users`, `enrollments` nem `telegram_access_overrides` do teste.
- **Feito:** preço `courses.price` e tabela `telegram_pricing` reproduzidos como configuração, não como pagamentos.
- **Confirmado:** zero pagamentos, zero usuários e zero matrículas em produção.

## Importante
Uma ramificação do GitHub, por si só, **não** separa bancos de dados, pagamentos ou sessões.
Este documento registra as etapas pendentes para uma implantação isolada e segura.

## Validação realizada
- Produção: 14 tabelas protegidas por RLS, curso público visível para `anon`: 0 (intencional).
- Buckets de produção `videos` e `materiais` estão privados e vazios.
- Nenhum cliente pode comprar ainda: credenciais reais e fluxo de pagamentos em produção não estão ativos.
- As tabelas `checkout_claims`, `signup_admin_invitations`, `lesson_discussions` e `lesson_progress` ficam sem políticas públicas intencionalmente, até os fluxos de uso correspondentes serem homologados.
