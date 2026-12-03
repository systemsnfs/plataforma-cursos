const sb = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY
);

const area =
  document.getElementById("courseArea");

const msg =
  document.getElementById("message");


/* =====================================
   INICIAR ÁREA DO ALUNO
===================================== */

async function init() {

  const {
    data: { user },
    error: userError
  } = await sb.auth.getUser();


  if (userError || !user) {

    location.href = "login.html";

    return;
  }

  if (user.app_metadata?.legion_force_password_change === true) {
    location.replace("trocar-senha.html");
    return;
  }


  /* =====================================
     PERFIL DO ALUNO
  ===================================== */

  const {
    data: profile
  } = await sb
    .from("profiles")
    .select("full_name")
    .eq("id", user.id)
    .maybeSingle();


  const name =
    profile?.full_name ||
    user.user_metadata?.full_name ||
    user.email?.split("@")[0] ||
    "Aluno";


  /* =====================================
   EXIBIR DADOS DO ALUNO
===================================== */

const welcome =
  document.getElementById("welcome");

const studentTopName =
  document.getElementById("studentTopName");

const userName =
  document.getElementById("userName");

const studentAvatar =
  document.getElementById("studentAvatar");


/* NOME NA BOAS-VINDAS */

if (welcome) {

  welcome.textContent = name;

}


/* NOME NO CABEÇALHO */

if (studentTopName) {

  studentTopName.textContent = name;

}


/* E-MAIL NO CABEÇALHO */

if (userName) {

  userName.textContent =
    user.email || "";

}


/* PRIMEIRA LETRA DO NOME */

if (studentAvatar) {

  studentAvatar.textContent =
    name
      .charAt(0)
      .toUpperCase();

}


  // Vincula automaticamente compras aprovadas feitas antes do cadastro.
  try {
    const { data: { session } } = await sb.auth.getSession();
    if (session?.access_token) {
      const res = await fetch(SUPABASE_URL + "/functions/v1/claim-purchases-prod", {
        method: "POST",
        headers: { "apikey": SUPABASE_ANON_KEY, "Authorization": "Bearer " + session.access_token, "Content-Type": "application/json" },
        body: "{}"
      });
      if (!res.ok) console.warn("Ainda não foi possível ativar uma compra pendente.");
    }
  } catch (error) { console.warn("Falha ao consultar pagamentos:", error); }

  /* =====================================
     MATRÍCULAS ATIVAS
  ===================================== */

  const {
    data: enrollments,
    error: enrollmentError
  } = await sb
    .from("enrollments")
    .select(`
      id,
      course_id,
      status,
      courses(
        id,
        title,
        description
      )
    `)
    .eq("user_id", user.id)
    .eq("status", "active");


  if (enrollmentError) {

    msg.textContent =
      enrollmentError.message;

    return;
  }


  // Mostra oferta somente a alunos com matrícula ativa, após checagem do benefício.
  if (enrollments?.length) {
    await initializeTelegramAccess();
  }

  if (!enrollments?.length) {

  area.innerHTML = `

    <div class="student-empty">

      <div class="student-empty-icon">
        ◇
      </div>

      <h2>
        Nenhum curso liberado ainda
      </h2>

      <p>
        Explore nossos cursos e escolha
        o próximo passo da sua jornada.
      </p>

      <a
        href="index.html#curso"
        class="student-empty-button"
      >
        Ver cursos
        <span>→</span>
      </a>

    </div>

  `;

  return;
}


  /* =====================================
     CARREGAR TODOS OS CURSOS
  ===================================== */

  area.innerHTML = "";


  for (const enrollment of enrollments) {

    const course =
      enrollment.courses;


    if (!course) continue;


    await renderCourse(course, user.id);

  }

  // Aplica o mesmo fundo a todos os banners dos cursos, sem depender do ID.
  await applySharedCourseBackground();

}


/* =====================================
   FUNDO PADRÃO PARA TODOS OS CURSOS
===================================== */
async function applySharedCourseBackground() {
  const banners = document.querySelectorAll(".legion-student .student-course-hero");
  if (!banners.length) return;

  try {
    const { data, error } = await sb.from("homepage_media")
      .select("background_image_path").eq("id", 1).single();
    if (error) throw error;
    const path = data?.background_image_path;
    if (typeof path !== "string" ||
        !/^homepage[/]hero-[0-9a-f-]{36}[.](jpg|jpeg|png|webp)$/.test(path)) return;

    const url = new URL(sb.storage.from("materiais").getPublicUrl(path).data.publicUrl);
    if (url.protocol !== "https:") return;

    const background = "linear-gradient(90deg,rgba(14,30,21,.93),rgba(19,37,27,.68) 55%,rgba(18,34,25,.36)),url('" + url.href + "')";
    banners.forEach(banner => {
      banner.style.setProperty("background-image", background, "important");
      banner.style.setProperty("background-size", "cover", "important");
      banner.style.setProperty("background-position", "center 35%", "important");
      banner.style.setProperty("background-repeat", "no-repeat", "important");
    });
  } catch (error) {
    console.warn("Não foi possível atualizar a imagem de todos os cursos:", error);
  }
}

/* =====================================
   RENDERIZAR CURSO
===================================== */

async function renderCourse(course, userId) {

  const {
    data: modules,
    error
  } = await sb
    .from("modules")
    .select(`
      id,
      title,
      position,
      lessons(
        id,
        title,
        description,
        position,
        published
      )
    `)
    .eq("course_id", course.id)
    .order(
      "position",
      { ascending: true }
    );


  if (error) {

    console.error(
      "Erro ao carregar curso:",
      error
    );

    return;
  }


  /* =====================================
     ORGANIZAR MÓDULOS E AULAS
  ===================================== */

  const orderedModules =
    [...(modules || [])]
      .sort(
        (a, b) =>
          (a.position || 0) -
          (b.position || 0)
      );


  let totalLessons = 0;


  orderedModules.forEach(module => {

    module.lessons =
      [...(module.lessons || [])]

        .filter(
          lesson =>
            lesson.published === true
        )

        .sort(
          (a, b) =>
            (a.position || 0) -
            (b.position || 0)
        );


    totalLessons +=
      module.lessons.length;

  });


  // Status individual: só aulas abertas pelo próprio aluno são concluídas.
  const lessonIds = orderedModules.flatMap(module => module.lessons.map(lesson => lesson.id));
  const completedLessonIds = new Set();
  if (lessonIds.length) {
    const { data: progress, error: progressError } = await sb
      .from("lesson_progress")
      .select("lesson_id")
      .eq("user_id", userId)
      .eq("completed", true)
      .in("lesson_id", lessonIds);
    if (progressError) {
      console.warn("Não foi possível carregar o progresso das aulas:", progressError);
    } else {
      (progress || []).forEach(item => completedLessonIds.add(item.lesson_id));
    }
  }

  const completedCount = completedLessonIds.size;
  const progressPercent = totalLessons > 0
    ? Math.min(100, Math.round((completedCount / totalLessons) * 100))
    : 0;

  /* =====================================
     CARD DO CURSO
  ===================================== */

  const courseCard =
    document.createElement("section");


  courseCard.className =
    "student-course-card";


  let modulesHtml = "";


  orderedModules.forEach(
    (module, moduleIndex) => {

      if (!module.lessons.length) {
        return;
      }


      const lessonsHtml =
        module.lessons
          .map(
            (lesson, lessonIndex) => `

              <a
                href="aula.html?id=${encodeURIComponent(
                  lesson.id
                )}"
                class="student-lesson${completedLessonIds.has(lesson.id) ? " is-completed" : ""}"
              >

                <div class="student-lesson-number">
                  ${lessonIndex + 1}
                </div>


                <div class="student-lesson-info">

                  <strong>
                    ${escapeHtml(
                      lesson.title
                    )}
                  </strong>

                  ${lesson.description?.trim()
                    ? `<p class="legion-student-lesson-description">${escapeHtml(lesson.description.trim())}</p>`
                    : ""}
                  <small class="${completedLessonIds.has(lesson.id) ? "lesson-completed-status" : ""}">
                    ${completedLessonIds.has(lesson.id) ? "✓ Aula concluída" : "Aula disponível"}
                  </small>

                </div>


                <span class="student-lesson-open">
                  Abrir
                  <span>→</span>
                </span>

              </a>

            `
          )
          .join("");


      modulesHtml += `

        <div class="student-module">

          <div class="student-module-header">

            <div>

              <span class="premium-eyebrow">
                MÓDULO ${moduleIndex + 1}
              </span>

              <h3>
                ${escapeHtml(
                  module.title
                )}
              </h3>

            </div>


            <span class="student-module-count">

              ${module.lessons.length}

              ${
                module.lessons.length === 1
                  ? "aula"
                  : "aulas"
              }

            </span>

          </div>


          <div class="student-lessons">

            ${lessonsHtml}

          </div>

        </div>

      `;

    }
  );


  /* =====================================
     CURSO SEM AULAS PUBLICADAS
  ===================================== */

  if (!modulesHtml) {

    modulesHtml = `

      <div class="student-course-preparing">

        <span class="preparing-icon">
          ◇
        </span>

        <div>

          <strong>
            Conteúdo em preparação
          </strong>

          <small>
            As aulas deste curso ainda
            não foram publicadas.
          </small>

        </div>

      </div>

    `;

  }


  /* =====================================
     HTML FINAL
  ===================================== */

  courseCard.innerHTML = `

    <div class="student-course-hero">

      <div class="student-course-icon">
        ◇
      </div>


      <div class="student-course-title">

        <span class="premium-eyebrow">
          MEU CURSO
        </span>

        <h2>
          ${escapeHtml(
            course.title
          )}
        </h2>

        ${
          course.description
            ? `
                <p>
                  ${escapeHtml(
                    course.description
                  )}
                </p>
              `
            : ""
        }

      </div>


      <div class="student-course-total">

        <strong>
          ${totalLessons}
        </strong>

        <span>
          ${
            totalLessons === 1
              ? "AULA"
              : "AULAS"
          }
        </span>

      </div>

    </div>


    <div class="student-course-content">

      <section class="student-course-progress" aria-label="Progresso do curso">
        <div class="student-course-progress-header">
          <div>
            <span class="premium-eyebrow">SEU PROGRESSO</span>
            <p>${completedCount} de ${totalLessons} aulas concluídas</p>
          </div>
          <strong>${progressPercent}%</strong>
        </div>
        <div class="student-course-progress-track"
             role="progressbar"
             aria-label="Conclusão do curso"
             aria-valuemin="0"
             aria-valuemax="100"
             aria-valuenow="${progressPercent}">
          <span class="student-course-progress-fill" style="width:${progressPercent}%"></span>
        </div>
      </section>

      <div class="student-course-content-head">

        <span class="premium-eyebrow">
          CONTEÚDO DO CURSO
        </span>

        <h2>
          Módulos e aulas
        </h2>

      </div>


      ${modulesHtml}

    </div>

  `;


  area.appendChild(courseCard);

}


/* ==========================================================
   CONSULTORIA TELEGRAM - PAGAMENTO APROVADO E ADICIONAL ATIVO
========================================================== */

async function telegramAccessRequest(action) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session?.access_token) throw new Error("Faça login novamente.");
  const response = await fetch(SUPABASE_URL + "/functions/v1/telegram-access", {
    method: "POST",
    headers: {
      "apikey": SUPABASE_ANON_KEY,
      "Authorization": "Bearer " + session.access_token,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({action})
  });
  if (!response.ok) throw new Error("Não foi possível confirmar seu acesso. Tente novamente.");
  return response.json();
}

// Compra posterior da consultoria: apenas para aluno matriculado e autenticado.
// O servidor calcula o valor e valida a matrícula antes de criar o pedido no Mercado Pago.
let startingTelegramUpgrade = false;
async function buyTelegramLater() {
  if (location.protocol !== "https:") {
    alert("Para sua segurança, acesse a Legion Academy com https:// antes de realizar a compra.");
    return;
  }
  if (startingTelegramUpgrade) return;
  const button = document.getElementById("buyTelegramLater");
  if (!button) return;
  startingTelegramUpgrade = true;
  button.disabled = true;
  const previous = button.innerHTML;
  button.textContent = "Preparando pagamento...";
  try {
    const {data:{session},error:sessionError} = await sb.auth.getSession();
    if (sessionError || !session?.access_token) throw new Error("Sua sessão expirou. Entre novamente na área do aluno.");
    const {data:enrollments,error:enrollError}=await sb.from("enrollments")
      .select("course_id").eq("user_id",session.user.id).eq("status","active").limit(1);
    if(enrollError || !enrollments?.length) throw new Error("É necessário ter um curso ativo antes de adquirir o Telegram.");
    const response = await fetch(SUPABASE_URL + "/functions/v1/telegram-upgrade-create", {
      method:"POST",
      headers:{"apikey":SUPABASE_ANON_KEY,"Authorization":"Bearer "+session.access_token,"Content-Type":"application/json"},
      body:JSON.stringify({course_id:enrollments[0].course_id})
    });
    const data=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(data.error || "Não foi possível preparar o pagamento.");
    if(data.already_active) {
      alert("Seu Telegram já está liberado! Atualize a página para visualizar o acesso.");
      location.reload();
      return;
    }
    const target=new URL(data.checkout_url);
    if(target.protocol!=="https:" || !(
      target.hostname==="mercadopago.com.br" ||
      target.hostname.endsWith(".mercadopago.com.br")
    )) throw new Error("Endereço de pagamento inválido.");
    location.assign(target.href);
  } catch(error) {
    alert(error?.message || "Não foi possível iniciar o pagamento.");
    button.disabled=false;
    button.innerHTML=previous;
    startingTelegramUpgrade=false;
  }
}

async function initializeTelegramAccess() {
  const card = document.getElementById("telegramStudentCard");
  const offerCard = document.getElementById("telegramOfferStudentCard");
  const button = document.getElementById("openTelegramGroup");
  if (!card || !button) return;
  try {
    const status = await telegramAccessRequest("check");
    if (!status.eligible) {
      card.hidden = true;
      // Só exibe a oferta depois de consultar o preço mais recente.
      if (offerCard) {
        const {data:pricing,error:pricingError} = await sb.from("telegram_pricing")
          .select("later_price_cents").eq("id",1).single();
        const cents = pricing?.later_price_cents;
        if (pricingError || !Number.isSafeInteger(cents) || cents<=0) {
          console.warn("Preço da oferta Telegram indisponível.",pricingError);
          return;
        }
        const priceNode = document.getElementById("telegramLaterPrice");
        if (priceNode) priceNode.textContent=(cents/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
        offerCard.hidden = false;
        const laterButton = document.getElementById("buyTelegramLater");
        if (laterButton && !laterButton.dataset.paymentReady) {
          laterButton.dataset.paymentReady="true";
          laterButton.addEventListener("click", buyTelegramLater);
        }
      }
      return;
    }
    if (offerCard) offerCard.hidden = true;
    card.hidden = false;
    button.addEventListener("click", async () => {
      button.disabled = true;
      const newTab = window.open("", "_blank");
      try {
        const result = await telegramAccessRequest("open");
        if (!result.eligible || !result.url) throw new Error("Este acesso não está disponível para sua conta.");
        if (newTab) {
          newTab.opener = null;
          newTab.location.href = result.url;
        } else {
          window.location.assign(result.url);
        }
      } catch (error) {
        if (newTab) newTab.close();
        alert(error.message || "Não foi possível abrir o grupo.");
      } finally {
        button.disabled = false;
      }
    });
  } catch (error) {
    console.warn("Não foi possível verificar o acesso ao Telegram.", error);
  }
}

/* =====================================
   LOGOUT
===================================== */

document
  .getElementById("logout")
  .onclick =
  async () => {

    await sb.auth.signOut();

    location.href =
      "index.html";

  };


/* =====================================
   SEGURANÇA HTML
===================================== */

function escapeHtml(value) {

  return String(
    value ?? ""
  ).replace(
    /[&<>"']/g,
    character => ({

      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"

    }[character])
  );

}


init();
