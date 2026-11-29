# Legion Academy — ativação da produção usando o Supabase original

## Status atual: PRODUÇÃO EM PREPARAÇÃO; PAGAMENTOS AINDA DE TESTE

Por autorização da proprietária em 29/11/2026, o projeto Supabase original `vfbwdcdzfuupdsnlxhds` foi escolhido como **futura produção**, pois contém o acervo completo de vídeos/PDFs e a conta de administradora existente.

O segundo projeto `mfporwyuwdgtrhoakrej` foi designado como ambiente de **testes**, usando o GitHub branch `testes-preparacao`.

### O que permanece preservado
- Banco, arquivos, cursos, módulos, aulas, usuários, administradores e histórico de pagamentos do projeto original.
- As funções e os segredos do Mercado Pago existentes continuam no modo/configuração atual. Nenhuma credencial real foi aplicada.
- O GitHub Pages continua publicado pela branch `main`, conectado ao banco original.
- A branch `producao-validacao` foi criada a partir de `main` para preparar a ativação sem interromper o site existente.

### Pendências obrigatórias antes de vendas reais
1. Distinguir, preservar e isolar historicamente os pedidos de teste e quaisquer reivindicações/entitlements derivados (há 22 pagamentos registrados no banco original).
2. Revisar os caminhos de compras, callbacks de Mercado Pago, checkout claims, webhook autenticado, políticas RLS e cadastro/ativação de contas.
3. Configurar um endereço separado para testes e autenticação do novo Supabase; ele continua despublicado.
4. Testar integralmente compra aprovada, recusada e estornada; matrícula, Telegram, e-mails e acesso a curso.
5. Verificar limites de Storage e banda do projeto original (já contém aproximadamente 1,20 GiB, acima da franquia de 1 GB da organização).
6. **Somente com autorização específica** ativar credenciais de pagamento real e publicar o aviso final de ambiente de produção.
7. Nunca excluir cursos, arquivos, usuários, matrículas, registros de pagamento ou credenciais sem autorização específica.

### Comandos/configurações a não alterar ainda
- Não sobrescrever `js/config.js` da `main`: já aponta ao Supabase original.
- Não publicar automaticamente a antiga branch `producao-preparacao`, que foi concebida antes da inversão.
- Não copiar os arquivos do projeto original para o de testes: o objetivo da inversão foi evitar a duplicação.
