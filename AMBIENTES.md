# Legion Academy — ambientes após a inversão

> Decisão autorizada em 29/11/2026. Não excluir dados nem ativar cobranças reais sem autorização específica.

## Mapeamento definitivo PRETENDIDO

| Papel | Supabase | GitHub | Publicação |
| --- | --- | --- | --- |
| **Futura produção** | `vfbwdcdzfuupdsnlxhds` (original, mídias existentes) | `producao-validacao` (partindo da `main`) | `main` permanece site atual, em preparação |
| **Testes** | `mfporwyuwdgtrhoakrej` (projeto novo) | `testes-preparacao` | Não publicado em endereço independente |

A ramificação antiga `producao-preparacao` não deve ser publicada: ela foi criada antes da inversão e aponta para o Supabase novo (agora reservado a testes). Use `testes-preparacao` daqui em diante para novas alterações de testes.

## Dados preservados, sem copiar

**Supabase original (futura produção):** 1 curso, 24 aulas, 39 arquivos no Storage, 4 usuários em Auth, 2 administradores ativos e 22 registros de pagamentos históricos. **Não remover nem importar automaticamente esses registros para testes.** Os 22 registros devem ser analisados e segregados com segurança antes de entrar em operação real.

**Supabase novo (testes):** 1 curso, 5 módulos e 24 aulas importados como metadados, **todos despublicados**, sem arquivos, alunos ou pagamentos. Políticas RLS e buckets privados configurados.

## Segurança para promoção do original a produção

1. Não ativar credenciais reais do Mercado Pago, não alterar segredos existentes e não anunciar disponibilidade de compras reais antes da homologação.
2. Auditar e separar transações simuladas anteriores (inclusive webhooks, pagamentos, checkout_claims, matrículas e acesso ao Telegram). Preservar o histórico; a exclusão depende de autorização específica.
3. Verificar regras de cadastro, confirmação de e-mail, perfis administrativos, RLS, Storage e Edge Functions existentes.
4. Testar em ambiente separado qualquer migração de esquema e lógica de pagamentos.
5. Escolher e publicar URL exclusiva para testes; ajustar redirecionamentos do Supabase Auth, links de convite, fallback de front-end e funções que contenham URL fixa.
6. Somente mediante autorização específica, após testes de compra aprovada/recusada/estornada, substituir credenciais de teste por credenciais reais **no projeto original**.

## Armazenamento

- **Nenhuma cópia de vídeos/PDFs é necessária** para preservar o acervo da produção; os arquivos já estão no projeto original.
- O projeto novo de testes pode operar com conteúdo fictício, sem duplicar arquivos.
- O acervo original usa cerca de 1,20 GiB, acima da cota Free de 1 GB da organização. Evitar novos uploads até verificar a capacidade e a política de uso.
- Nenhum upgrade foi solicitado nem executado.

## Estado atual

Inversão da **atribuição** dos projetos e das ramificações concluída. A **entrada em operação como produção real** ainda não foi realizada.
