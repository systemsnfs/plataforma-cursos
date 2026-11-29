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
- **Feito:** a ramificação de produção grava novas referências de mídia como `storage://videos/...` e `storage://materiais/...`, e a página das aulas usa URLs assinadas por tempo limitado.
- **Feito:** RLS de Storage limita a leitura de arquivos privados a administradores ou alunos ativos matriculados no curso indicado no caminho do objeto.
- **Feito:** políticas de acesso a discussões de aula e progresso, com carimbo de autoria pelo servidor, verificação de matrícula e limite de comentários.
- **Pendente:** transferir os bytes dos vídeos/PDFs existentes para o Storage de produção; por isso nenhuma aula está publicada. Importação de metadados **não significa** que os arquivos tenham sido copiados.
- **Pendente:** implantar e testar Edge Functions revisadas para produção.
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

## Verificações adicionais de segurança
- Consultas com papel anônimo retornaram zero cursos e zero objetos de mídia.
- Produção segue com zero contas, zero matrículas, zero pagamentos e zero arquivos armazenados.
- Os scripts `js/aula.js` e `js/admin-curso.js` da ramificação de produção foram revisados quanto à sintaxe JavaScript.
- Buckets privados dependem de políticas RLS e de URLs assinadas; não funcionam com links `/object/public/`.
- É necessário criar e validar a conta de administradora antes de homologar upload/download.

## Primeira conta administrativa (29/11/2026)
- E-mail autorizado para a primeira conta de produção: `naysantana98@icloud.com` (mesmo e-mail que possui papel `admin` no ambiente de teste).
- Autorização de cadastro e tabela privada de e-mails permitidos válida por 30 dias a partir da criação.
- A confirmação de posse do e-mail é obrigatória antes da promoção para o papel `admin`; a função privada trata confirmação inicial e posterior.
- A conta de produção **ainda não existe**; zero usuários e zero administradores confirmados.
- Página de ativação `ativar-admin.html` preparada SOMENTE na ramificação `producao-preparacao`. Não está publicada.
- Antes de usar a página, publicar um segundo site e definir a URL de redirecionamento do Supabase Auth para o novo endereço. Verificar entrega de e-mail/SMTP (o remetente de testes não foi migrado).
- Depois de confirmar a conta, testar login, consulta RLS e perfil `admin` no Supabase de produção.

## Capacidade do Storage e migração de arquivos
- Inventário do ambiente de testes: 30 vídeos (aprox. **1226,6 MiB**) e 9 materiais (aprox. 1 MiB).
- Destes, **25 vídeos referenciados** pelas aulas ou pelo vídeo principal representam aprox. **1022,6 MiB**; outros 5 (204 MiB) não são referenciados e podem ser ignorados na migração depois de validar.
- O plano gratuito informa **1 GB de franquia de armazenamento de arquivos**. Mesmo somente os vídeos em uso estão acima/na margem desta franquia. Não migrar automaticamente nem publicar até resolver o tamanho.
- Alternativas: reduzir tamanho dos vídeos sem perda de conteúdo, hospedagem externa com proteção de acesso, ou upgrade explicitamente autorizado. Não fazer upgrade sem autorização.
- Os bytes dos vídeos não foram transferidos. Os dados `video_url` e `material_url` importados continuam `NULL` por segurança.

## Transferência exclusiva para produção — decisão da proprietária
- A proprietária autorizou **mover todos os arquivos exclusivamente para produção**, desde que sejam copiados e verificados **antes** de excluir qualquer original e **sem contratar plano pago**.
- Inventário conferido em 29/11/2026: **39 objetos**, **1.287.226.756 bytes** em testes (30 vídeos com **1.286.225.651 bytes**, 9 materiais com **1.001.105 bytes**). Produção: zero objetos.
- O plano Free inclui **1 GB de Storage para a organização** e ambos os projetos estão na mesma organização. A sobreposição das cópias de teste + produção ultrapassaria ainda mais essa franquia, mesmo comprimindo os vídeos.
- Por isso **não** foi iniciado upload, exclusão ou mudança de plano.
- Foi preparado um script de migração em `scripts/migrar-arquivos-producao.py` na ramificação `producao-preparacao`. Ele inventaria, prepara compactação, valida tamanho e hash SHA-256 de cada transferência; **não exclui nenhum original**. O upload é bloqueado por padrão até a cota/organização ser revisada e explicitamente liberada.
- Para usar o script é necessário ambiente com acesso à Internet e ffmpeg, além das credenciais `service_role` dos dois projetos **passadas por variáveis de ambiente**, nunca registradas no código ou enviadas em chat.
- Sem upload efetuado, os vídeos e PDFs em produção permanecem vazios e os conteúdos continuam despublicados.
- Caminho seguro sem pagamento: se viável, colocar produção em **outra organização gratuita** com cota própria, compactar para abaixo de 1 GB, copiar/verificar a produção e só então apagar os arquivos do projeto de teste. A transferência entre organizações requer validação de elegibilidade e recursos do Supabase e não foi feita automaticamente.
- A alternativa de staging temporário externo exigiria permitir excluir os arquivos de teste após verificar uma cópia externa, mas **antes** de concluir o upload na produção; isso não atende à exigência atual de verificação da cópia na produção, portanto não foi executado.
