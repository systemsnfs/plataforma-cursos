# Domínio personalizado — missaolegiao.com.br

## Estado da preparação
- Domínio adquirido pela proprietária: `missaolegiao.com.br` (registro apresentado em 29/11/2026).
- Endereço preferido: `https://www.missaolegiao.com.br/`.
- Arquivo `CNAME` criado **somente em `producao-validacao`** para não interromper o site existente no GitHub Pages.
- O site público **continua** em `https://systemsnfs.github.io/plataforma-cursos/` até completar DNS, publicação e HTTPS.
- O GitHub connector disponível não expõe operação de configurações do GitHub Pages: a configuração `Settings → Pages → Custom domain` requer ação manual da proprietária.
- Não modificar os segredos do Mercado Pago nem ativar cobrança real.

## Registros a criar no DNS do Registro.br
Utilizar somente quando o DNS do domínio é gerenciado pelo próprio Registro.br. Outros provedores exigem ajuste no provedor indicado.

| Tipo | Nome / host | Valor / destino |
|---|---|---|
| CNAME | www | systemsnfs.github.io |
| A | @ (ou campo em branco) | 185.199.108.153 |
| A | @ (ou campo em branco) | 185.199.109.153 |
| A | @ (ou campo em branco) | 185.199.110.153 |
| A | @ (ou campo em branco) | 185.199.111.153 |

A forma `www` é preferencial; os quatro registros A permitem redirecionamento do domínio sem www para o www.
Não colocar `/plataforma-cursos` no destino CNAME; não criar registros curinga. Não remover registros MX/TXT de e-mail, se existentes.

## Antes de publicar o CNAME na main
1. Configurar DNS no Registro.br e verificar propagação e ausência de registros conflitantes.
2. Revisar redirecionamento das compras já iniciadas: a Edge Function `create-payment` utiliza uma URL fixa com `https://systemsnfs.github.io/plataforma-cursos/checkout.html`; antes da mudança, testar preservação do parâmetro `pedido` e do segredo mantido no localStorage no *mesmo navegador*. A origem é diferente: o localStorage do domínio antigo não é compartilhado com o domínio novo. Uma compra iniciada na URL antiga pode voltar sem a prova de checkout na nova. **Não ativar domínio antes de atualizar e validar essa jornada**.
3. As Edge Functions `create-payment` e `payment-onboarding` verificam explicitamente a origem `https://systemsnfs.github.io`. Atualizar CORS e URL de retorno após preparar compatibilidade com ambos os endereços, de forma segura, sem expor credenciais. `checkout-create-account` e outras funções também exigem revisão de CORS/URL.
4. No Supabase Auth do projeto original, incluir `https://www.missaolegiao.com.br/nova-senha.html` e demais URLs necessárias em Authentication → URL Configuration. Conferir recuperação e confirmação de e-mail.
5. Conferir links internos, URLs absolutas, upload, área do aluno e painel administrativo.
6. Depois disso, adicionar `www.missaolegiao.com.br` em GitHub → repositório → Settings → Pages → Custom domain, publicar CNAME em `main` e habilitar Enforce HTTPS quando disponível.
7. Testar abertura de `https://www.missaolegiao.com.br/` e `https://missaolegiao.com.br/` (redirecionamento).
8. Preservar registros de alunos, cursos, mídias, compras e configurações do Mercado Pago de teste.

Documentação:
- https://docs.github.com/pt/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site
- https://registro.br/tecnologia/caracteristicas-tecnicas/

## Compatibilidade de Edge Functions preparada (29/11/2026)
- Foram implantadas no Supabase **original** versões que aceitam tanto `https://systemsnfs.github.io` como `https://www.missaolegiao.com.br` no controle de origem/CORS, sem permitir origem arbitrária:
  - `create-payment` v16; retorno de checkout escolhido com base na origem;
  - `payment-onboarding` v4;
  - `checkout-create-account` v2;
  - `claim-purchases` v9;
  - `admin-users` v10; redirecionamento de convite escolhido pela origem;
  - `contact-submit` v7;
  - `telegram-access` v11.
- O código versionado para auditoria está em `supabase/domain-ready/{slug}/index.ts` nesta branch.
- Foi verificado via Supabase que as sete versões estão `ACTIVE`. O teste HTTP externo de CORS foi **inconclusivo** no ambiente de execução por falta de resolução de DNS. Homologar em navegador antes de publicar o domínio.
- Os segredos privados permanecem inalterados. `MP_ACCESS_TOKEN_TEST` continua sendo o token utilizado: **nenhum pagamento real foi ativado**.
- **Pendente obrigatória:** adicionar os novos endereços de autenticação do Supabase, incluindo `https://www.missaolegiao.com.br/nova-senha.html` e `https://www.missaolegiao.com.br/definir-senha.html`. A conexão disponível não oferece alteração dessas configurações.
- **Pendente obrigatória:** alterar GitHub Pages → Settings → Pages → Custom domain para `www.missaolegiao.com.br` e efetivar `CNAME` na branch publicada `main`. O conector GitHub atual não dispõe de ação de gestão de Pages. **Não publicar CNAME prematuramente**: isso pode redirecionar visitantes e interromper links de recuperação.
- Os registros DNS foram revisados por screenshot enviado pela proprietária: CNAME de `www` para `systemsnfs.github.io` e quatro registros A válidos para o domínio raiz.
