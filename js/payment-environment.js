"use strict";
// Versão de validação: nunca liberar produção apenas com alterações no navegador.
// A autorização e a trava definitiva ficam nas Edge Functions do Supabase.
window.LEGION_PAYMENT_MODE = "test";
// Para homologar a integração oficial, preparar uma revisão separada deste arquivo.
// Nunca usar parâmetros de URL/localStorage como autorização para cobrar dinheiro real.
