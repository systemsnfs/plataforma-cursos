const passwordSb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const form = document.getElementById("passwordChangeForm");
const message = document.getElementById("passwordChangeMessage");
const submit = document.getElementById("passwordChangeSubmit");

async function initPasswordChange() {
  const { data: { user }, error } = await passwordSb.auth.getUser();
  if (error || !user) {
    location.replace("login.html");
    return;
  }
  // Só solicita troca obrigatória para contas marcadas no Supabase pelo administrador.
  if (user.app_metadata?.legion_force_password_change !== true) {
    location.replace("aluno.html");
    return;
  }
  document.getElementById("passwordChangePage").hidden = false;
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  const password = document.getElementById("newPassword").value;
  const confirmation = document.getElementById("confirmPassword").value;
  if (password.length < 12 || password.length > 128) {
    message.textContent = "A nova senha deve ter entre 12 e 128 caracteres.";
    return;
  }
  if (password !== confirmation) {
    message.textContent = "As senhas não coincidem.";
    return;
  }
  submit.disabled = true;
  message.textContent = "Atualizando sua senha...";
  try {
    const { error } = await passwordSb.auth.updateUser({ password });
    if (error) throw error;
    // O banco remove a marcação apenas após a senha ter sido realmente modificada.
    const { data: { user }, error: verifyError } = await passwordSb.auth.getUser();
    if (verifyError || !user || user.app_metadata?.legion_force_password_change === true) {
      message.textContent = "A senha foi enviada, mas não conseguimos confirmar a liberação. Entre novamente ou procure o suporte.";
      submit.disabled = false;
      return;
    }
    message.textContent = "Senha atualizada com sucesso! Abrindo sua área do aluno...";
    location.replace("aluno.html");
  } catch (error) {
    message.textContent = error?.message || "Não foi possível trocar a senha agora. Tente novamente.";
    submit.disabled = false;
  }
});
initPasswordChange();
