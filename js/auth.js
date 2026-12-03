const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY
);

const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");
const message = document.getElementById("message");

/* =====================================================
   CURSO / REDIRECIONAMENTO
===================================================== */

const params =
  new URLSearchParams(window.location.search);

const courseId =
  params.get("course_id");

// Preserva apenas destinos internos válidos (evita redirecionamento externo).
const requestedNext = params.get("next");
const safeNext = requestedNext &&
  !requestedNext.startsWith("/") &&
  !requestedNext.includes("://") &&
  !requestedNext.includes("\\") &&
  /^(checkout|aluno)\.html(?:\?.*)?$/.test(requestedNext)
    ? requestedNext
    : null;
const purchaseCourseId = courseId || (safeNext?.startsWith("checkout.html")
  ? new URLSearchParams(safeNext.split("?")[1] || "").get("course_id")
  : null);


/* =====================================
   LINK LOGIN → CADASTRO
===================================== */

const registerLink =
  document.getElementById("registerLink");

if (registerLink && purchaseCourseId && !params.get("pedido")) {

  registerLink.href =
    `cadastro.html?course_id=${encodeURIComponent(purchaseCourseId)}`;

}


/* =====================================
   LINK CADASTRO → LOGIN
===================================== */

const loginLink =
  document.getElementById("loginLink");

if (loginLink && courseId && !params.get("pedido")) {

  loginLink.href =
    `login.html?course_id=${encodeURIComponent(courseId)}`;

}

async function activatePurchases() {
  try {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (!session?.access_token) return;
    // Primeiro concilia compras reais do checkout oficial.
    // A consulta legada preserva matrículas de compras anteriores à migração.
    for (const action of ["claim-purchases-prod", "claim-purchases"]) {
      const response = await fetch(SUPABASE_URL + "/functions/v1/" + action, {
        method: "POST",
        headers: { "apikey": SUPABASE_ANON_KEY, "Authorization": "Bearer " + session.access_token, "Content-Type": "application/json" },
        body: "{}"
      });
      if (!response.ok) console.warn("A conciliação de compras ainda não está disponível:", action);
    }
  } catch (error) {
    console.warn("Não foi possível verificar compras no momento.", error);
  }
}

/* =====================================================
   LOGIN
===================================================== */

if (loginForm) {

  loginForm.addEventListener("submit", async (e) => {

    e.preventDefault();

    message.textContent = "Entrando...";


    /* =========================
       FAZER LOGIN
    ========================= */

    const {
      data,
      error
    } = await supabaseClient.auth.signInWithPassword({

      email: document.getElementById("email").value,
      password: document.getElementById("password").value

    });


    if (error) {

      message.textContent = error.message;

      return;

    }


    const user = data.user;


    if (!user) {

      message.textContent =
        "Não foi possível identificar o usuário.";

      return;

    }


    /* =========================
       BUSCAR PERFIL
    ========================= */

    message.textContent =
      "Carregando seu perfil...";


    const {
      data: profile,
      error: profileError
    } = await supabaseClient
      .from("profiles")
      .select("role, active")
      .eq("id", user.id)
      .maybeSingle();


    if (profileError) {

      console.error(
        "Erro ao carregar perfil:",
        profileError
      );

      message.textContent =
        "Não foi possível carregar seu perfil.";

      return;

    }


    if (!profile) {

      message.textContent =
        "Perfil do usuário não encontrado.";

      return;

    }


    /* =========================
       VERIFICAR SE ESTÁ ATIVO
    ========================= */

    if (profile.active === false) {

      await supabaseClient.auth.signOut();

      message.textContent =
        "Seu acesso está desativado.";

      return;

    }


    /* =========================
       REDIRECIONAMENTO
    ========================= */

    if (profile.role === "admin") {

      location.href = "admin.html";

      return;

    }

if (profile.role === "student") {

  // Contas criadas com senha provisória precisam definir uma senha pessoal.
  // A marcação é controlada pelo Supabase e não por dados editáveis do aluno.
  if (user.app_metadata?.legion_force_password_change === true) {
    location.replace("trocar-senha.html");
    return;
  }

  message.textContent = "Verificando suas compras...";
  await activatePurchases();

  if (safeNext) {
    location.href = safeNext;
    return;
  }

  /* Veio da compra de um curso */
  if (courseId && !params.get("pedido")) {

    location.href =
      `checkout.html?course_id=${encodeURIComponent(courseId)}`;

    return;

  }


  /* Login normal */
  location.href = "aluno.html";

  return;

}

    /* =========================
       PERFIL DESCONHECIDO
    ========================= */

    await supabaseClient.auth.signOut();

    message.textContent =
      "Tipo de usuário não autorizado.";

  });

}


/* =====================================================
   CADASTRO
===================================================== */

if (registerForm) {

  registerForm.addEventListener("submit", async (e) => {

    e.preventDefault();

    message.textContent =
      "Criando conta...";


    const password = document.getElementById("password").value;
    if (password.length < 12) {
      message.textContent = "Escolha uma senha com pelo menos 12 caracteres.";
      return;
    }

    const {
      data,
      error
    } = await supabaseClient.auth.signUp({

      email: document.getElementById("email").value,

      password,

      options: {

        data: {

          full_name:
            document.getElementById("name").value

        },

      emailRedirectTo: "https://www.missaolegiao.com.br/login.html"

      }

    });


    if (error) {

      const detail = String(error.message || "");
      if (/user already registered|email already registered|already exists/i.test(detail)) {
        message.textContent = "Este e-mail já possui cadastro. Entre na sua conta ou use 'Esqueci minha senha' na página de login. Não é necessário criar outra conta.";
      } else if (/LEGION_PURCHASE_REQUIRED|database error saving new user/i.test(detail)) {
        message.textContent = "Não encontramos uma compra aprovada para este e-mail. Confira se você digitou o mesmo e-mail usado no pagamento. Se ainda não comprou o curso, faça sua inscrição para criar sua conta. Se recebeu um convite de acesso, utilize o link do convite.";
      } else {
        message.textContent = detail || "Não foi possível criar sua conta.";
      }

      return;

    }


    // O Supabase pode retornar um usuário ofuscado quando o e-mail já
    // está cadastrado e a confirmação por e-mail está habilitada.
    // Nunca apresentar esse retorno como uma conta nova.
    if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      message.textContent =
        "Não foi criado um novo cadastro com esse e-mail. Se você já possui conta, entre com sua senha ou use 'Esqueci minha senha' na página de login.";
      return;
    }

    if (data.session) {
      await activatePurchases();
      location.href = "aluno.html";
      return;
    }

    message.textContent =
      "Se o cadastro foi aceito, confira seu e-mail para confirmar a conta. Se você já se cadastrou, entre na sua conta ou recupere a senha. Não crie outra conta.";

  });

}
