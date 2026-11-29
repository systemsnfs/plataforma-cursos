# Legion Academy — separação de ambientes

## Situação atual (testes)
- Código publicado no GitHub Pages: `main` do repositório `systemsnfs/plataforma-cursos`.
- Banco de dados: Supabase `vfbwdcdzfuupdsnlxhds` (`plataforma-cursos`).
- Pagamentos: Mercado Pago em ambiente de TESTE (`MP_ACCESS_TOKEN_TEST`).
- Não transferir os usuários, pagamentos, matrículas ou permissões do Telegram existentes para produção.
- Não usar credenciais reais de Mercado Pago neste ambiente.

## Preparação da produção (esta ramificação: `producao-preparacao`)
- Esta ramificação **não é o site de produção**, nem dispõe de banco próprio ainda.
- Criar outro projeto Supabase separado, após confirmar organização e eventuais cobranças.
- Recriar **estrutura** de tabelas, funções, políticas RLS, storage e Edge Functions a partir de versões revisadas, sem copiar dados ou segredos de teste.
- Configurar remetente de autenticação, URLs de redirecionamento e política de cadastro segura para o ambiente de produção.
- Definir uma URL pública distinta para produção ou para testes; atualizar `js/config.js` e os endereços de redirecionamento embutidos nas Edge Functions para cada ambiente.
- Só configurar credenciais reais e habilitar cobranças reais após teste de ponta a ponta e confirmação explícita.
- Testar webhook com validação de assinatura, compras aprovadas, recusadas e estornadas, criação de conta sem e-mail, acesso ao curso e regras do Telegram.
- Revisar a segurança do fluxo de criação de contas, controle de autorizações e recuperação de contas antes da entrada em produção.

## Como manter os dados isolados
- **Teste**: apenas pedidos e alunos fictícios.
- **Produção**: banco, autenticação e storage novos; não importar `payments`, `auth.users`, `enrollments` nem `telegram_access_overrides` do teste.
- O preço `courses.price` e a tabela de preços do Telegram podem ser reproduzidos como **configuração**, mas a cobrança real não deve ser ativada automaticamente.

## Importante
Uma ramificação do GitHub, por si só, **não** separa bancos de dados, pagamentos ou sessões.
Este documento registra as etapas pendentes para uma implantação isolada e segura.
