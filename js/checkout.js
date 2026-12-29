const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const params = new URLSearchParams(location.search);
const courseId = params.get("course_id");
const courseTitle = document.getElementById("courseTitle");
const courseDescription = document.getElementById("courseDescription");
const coursePrice = document.getElementById("coursePrice");
const payButton = document.getElementById("payButton");
const checkoutMessage = document.getElementById("checkoutMessage");
const telegramAddon = document.getElementById("telegramAddon");
const telegramTotalNote = document.getElementById("telegramTotalNote");
const installmentsPrice = document.getElementById("checkoutInstallments");
const telegramOfferCard = document.getElementById("telegramOfferCard");
const telegramSelectHint = document.getElementById("telegramSelectHint");
const buyerName = document.getElementById("buyerName");
const buyerEmail = document.getElementById("buyerEmail");
const buyerDetails = document.getElementById("checkoutBuyerDetails");
const afterPayment = document.getElementById("checkoutAfterPayment");
const registerAfterPayment = document.getElementById("registerAfterPayment");
const loginAfterPayment = document.getElementById("loginAfterPayment");
// Pedidos novos do checkout público usam o fluxo de produção.
// Pagamentos antigos continuam verificáveis conforme o ambiente salvo.
// O servidor sempre verifica o token do MP, o pedido e o ambiente.
function checkoutVerificationUrl(action,paymentId){
  const mode=paymentId ? localStorage.getItem("legion_payment_env_"+paymentId) : null;
  return SUPABASE_URL+"/functions/v1/"+action+(mode==="production"?"-prod":"");
}
let baseCoursePrice = 0;
let bundledTelegramCents = null;

function brl(value) {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

let appliedCode = "";
const couponBox = document.createElement("details");
couponBox.hidden = true;
couponBox.innerHTML = `<summary style="cursor:pointer;font-weight:600;color:#264832">Tenho um cupom</summary>
  <div style="display:flex;gap:8px;margin:10px 0">
    <input aria-label="Código do cupom" autocomplete="off" placeholder="Digite o código" maxlength="32" style="min-width:0;flex:1;padding:12px;border-radius:8px;border:1px solid #b9a16f">
    <button type="button" style="background:#22402f;color:white;border-radius:8px;border:0;padding:10px 16px;cursor:pointer">Aplicar</button>
  </div><small role="status" style="display:block;color:#23432f;line-height:1.5"></small>`;
buyerDetails.prepend(couponBox);
const couponInput=couponBox.querySelector("input");
const couponAction=couponBox.querySelector("button");
const couponInfo=couponBox.querySelector("small");
function orderTotal(){
  return Math.round(baseCoursePrice*100)+(telegramAddon.checked?(bundledTelegramCents??0):0)-(appliedCode?1000:0);
}
couponInput.addEventListener("keydown",e=>{
  if(e.key==="Enter"){e.preventDefault();couponAction.click();}
});
couponAction.addEventListener("click",async()=>{
  if(appliedCode || couponAction.textContent==="Remover"){
    appliedCode="";couponInput.value="";couponInput.disabled=false;
    couponInfo.textContent="";couponAction.textContent="Aplicar";updateCheckoutTotal();return;
  }
  const code=couponInput.value.trim();
  if(!code){couponInfo.textContent="Digite o código.";return;}
  couponInput.disabled=couponAction.disabled=payButton.disabled=true;
  couponInfo.textContent="Consultando…";
  try{
    const result=await fetch(SUPABASE_URL+"/functions/v1/instagram-course-payment",{
      method:"POST",headers:{"Content-Type":"application/json","apikey":SUPABASE_ANON_KEY},
      body:JSON.stringify({course_id:courseId,coupon:code,quote:true})
    });
    const data=await result.json();
    if(!result.ok||data.discount_cents!==1000||data.course_cents!==Math.round(baseCoursePrice*100)-1000){
      couponInfo.textContent=data.error||"Cupom indisponível.";return;
    }
    appliedCode=code;couponAction.textContent="Remover";
    couponInfo.textContent="R$ 10,00 de desconto no curso. A vaga será confirmada ao avançar para o pagamento, se disponível. Finalize em 30 minutos.";
    updateCheckoutTotal();
  }catch{couponInfo.textContent="Não foi possível validar. Tente novamente.";}
  finally{couponInput.disabled=!!appliedCode;couponAction.disabled=payButton.disabled=false;}
});

function updateCheckoutTotal() {
  const selected = telegramAddon.checked;
  const amountCents = orderTotal();
  // Mostra o mesmo total efetivamente enviado ao checkout do Mercado Pago.
  installmentsPrice.textContent = brl(amountCents / 100);
  const promoDescription = document.getElementById("checkoutPromoDescription");
  if (promoDescription) promoDescription.textContent = selected
    ? "Curso + consultoria vitalícia pelo Telegram"
    : "Curso sem consultoria do Telegram";
  coursePrice.textContent = brl(amountCents / 100);
  telegramTotalNote.textContent = selected
    ? "Curso + consultoria vitalícia pelo Telegram"
    : "Curso sem consultoria adicional";
  telegramOfferCard.classList.toggle("is-selected", selected);
  telegramSelectHint.textContent = selected
    ? "✓ Consultoria adicionada ao seu pedido"
    : "Clique para adicionar ao seu curso";
}

// A aprovação pode chegar pelo webhook depois do retorno ao checkout.
// Verificações repetidas só consultam o pedido existente: não criam cobranças.
let paymentCheckTimer = null;
let paymentCheckAttempts = 0;
let checkingPayment = false;
const MAX_PAYMENT_CHECKS = 24;
const PAYMENT_CHECK_INTERVAL_MS = 5000;
const paymentHeading = document.getElementById("checkoutAfterPaymentHeading");
const paymentInstructions = document.getElementById("checkoutAfterPaymentInstructions");
const paymentRetry = document.getElementById("checkoutRetryVerification");

function stopPaymentChecks() {
  if (paymentCheckTimer !== null) clearTimeout(paymentCheckTimer);
  paymentCheckTimer = null;
}
function setPaymentState(heading, instruction, notice = "") {
  if (paymentHeading) paymentHeading.textContent = heading;
  if (paymentInstructions) paymentInstructions.textContent = instruction;
  if (notice) checkoutMessage.textContent = notice;
}
function schedulePaymentCheck() {
  stopPaymentChecks();
  if (paymentCheckAttempts < MAX_PAYMENT_CHECKS && !document.hidden) {
    paymentCheckTimer = setTimeout(() => void confirmPaidCheckout(), PAYMENT_CHECK_INTERVAL_MS);
  } else if (paymentCheckAttempts < MAX_PAYMENT_CHECKS) {
    // Suspende a busca em abas inativas; retoma quando o comprador voltar.
    setPaymentState("Aguardando confirmação...",
      "Volte a esta aba para continuar verificando sua compra.");
  } else {
    setPaymentState("Ainda não conseguimos confirmar sua compra",
      "A confirmação pode demorar. Não realize outro pagamento. Use o botão abaixo para verificar novamente.",
      "Nenhum novo pagamento foi criado. Você pode consultar este mesmo pedido novamente.");
    if (paymentRetry) paymentRetry.hidden = false;
  }
}
async function confirmPaidCheckout() {
  const paymentId = params.get("pedido");
  if (!paymentId || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(paymentId)) {
    stopPaymentChecks();
    setPaymentState("Não foi possível identificar seu pedido",
      "Abra o link de retorno da sua compra, que contém o identificador do pedido. Se precisar, fale com o suporte. Não pague novamente.");
    if (paymentRetry) paymentRetry.hidden = true;
    return;
  }
  if (checkingPayment) return;
  checkingPayment = true;
  paymentCheckAttempts += 1;
  if (paymentRetry) paymentRetry.hidden = true;
  setPaymentState("Verificando sua compra...",
    "Consultando a confirmação do Mercado Pago. Esta página é atualizada automaticamente.",
    "Verificando aprovação do pagamento e preparando o acesso...");
  try {
    const response = await fetch(checkoutVerificationUrl("payment-onboarding",paymentId), {
      method: "POST",
      headers: { "Content-Type": "application/json", "apikey": SUPABASE_ANON_KEY },
      body: JSON.stringify({ payment_id: paymentId })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Falha na verificação.");
    if (!result.confirmed) {
      setPaymentState("Aguardando confirmação do Mercado Pago",
        "A notificação de pagamento ainda está sendo processada. Vamos verificar novamente automaticamente.",
        "Pedido localizado. Ainda aguardamos a confirmação segura do pagamento.");
      schedulePaymentCheck();
      return;
    }
    stopPaymentChecks();
    const secret = localStorage.getItem("legion_checkout_" + paymentId);
    const accountForm = document.getElementById("checkoutCreatePasswordForm");
    const existingNote = document.getElementById("checkoutExistingAccount");
    const recoveryNote = document.getElementById("checkoutNoLocalProof");
    setPaymentState("Pagamento aprovado! ✓",
      "Sua compra foi confirmada. Veja abaixo como acessar o curso.");
    if (result.existing_account) {
      checkoutMessage.textContent = "Sua compra foi aprovada. Sua conta já existe: entre na área do aluno com o e-mail e a senha que você cadastrou.";
      if (paymentInstructions) paymentInstructions.textContent = "Seu curso foi vinculado à conta existente. Não é necessário criar uma nova senha.";
      if (existingNote) existingNote.hidden = false;
      if (accountForm) accountForm.hidden = true;
      if (recoveryNote) recoveryNote.hidden = true;
    } else if (secret && /^[a-f0-9]{64}$/.test(secret)) {
      checkoutMessage.textContent = "Pagamento aprovado! Defina sua senha abaixo para liberar o curso. Não é necessário aguardar um e-mail.";
      if (paymentInstructions) paymentInstructions.textContent = "Sua compra foi confirmada pelo Mercado Pago. Escolha uma senha para criar sua conta com segurança e entrar na área do aluno.";
      if (accountForm) accountForm.hidden = false;
      if (existingNote) existingNote.hidden = true;
      if (recoveryNote) recoveryNote.hidden = true;
    } else {
      checkoutMessage.textContent = "Pagamento aprovado! Perdeu a aba original? Você pode criar sua conta usando o e-mail informado na compra, sem pagar novamente.";
      if (paymentInstructions) paymentInstructions.textContent = "Como este navegador não tem o comprovante local da compra, use o cadastro após pagamento e confirme seu e-mail para receber acesso.";
      if (accountForm) accountForm.hidden = true;
      if (existingNote) existingNote.hidden = true;
      if (recoveryNote) recoveryNote.hidden = false;
    }
  } catch (error) {
    console.warn("Falha ao confirmar o pedido no retorno:", error);
    setPaymentState("Verificação temporariamente indisponível",
      "Não pague novamente. Vamos tentar consultar o mesmo pedido outra vez.",
      "Não foi possível consultar a confirmação agora. Seu pedido foi preservado.");
    schedulePaymentCheck();
  } finally {
    checkingPayment = false;
  }
}
paymentRetry?.addEventListener("click", () => {
  stopPaymentChecks();
  paymentCheckAttempts = 0;
  void confirmPaidCheckout();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && paymentCheckAttempts > 0 &&
      paymentCheckAttempts < MAX_PAYMENT_CHECKS && paymentCheckTimer === null &&
      paymentHeading?.textContent !== "Pagamento aprovado! ✓") {
    void confirmPaidCheckout();
  }
});

const passwordForm = document.getElementById("checkoutCreatePasswordForm");
passwordForm?.addEventListener("submit", async event => {
  event.preventDefault();
  const paymentId = params.get("pedido");
  const secret = paymentId ? localStorage.getItem("legion_checkout_" + paymentId) : null;
  const password = document.getElementById("checkoutNewPassword")?.value || "";
  const confirmPassword = document.getElementById("checkoutConfirmPassword")?.value || "";
  const submit = document.getElementById("checkoutSetPasswordButton");
  const status = document.getElementById("checkoutPasswordStatus");
  if (!secret) { status.textContent = "Comprovante de checkout indisponível neste navegador."; return; }
  if (password.length < 12 || password.length > 128) { status.textContent = "Escolha uma senha entre 12 e 128 caracteres."; return; }
  if (password !== confirmPassword) { status.textContent = "As senhas não coincidem."; return; }
  submit.disabled = true;
  status.textContent = "Validando compra e criando sua conta...";
  try {
    const response = await fetch(checkoutVerificationUrl("checkout-create-account",paymentId), {
      method: "POST",
      headers: { "Content-Type": "application/json", "apikey": SUPABASE_ANON_KEY },
      body: JSON.stringify({ payment_id: paymentId, checkout_secret: secret, password })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Não foi possível criar a conta.");
    if (result.existing_account) {
      status.textContent = "Você já possui conta. Entre na área do aluno com sua senha existente.";
      passwordForm.hidden = true;
      localStorage.removeItem("legion_checkout_" + paymentId);
      return;
    }
    if (!result.account_created) throw new Error("Não foi possível concluir a criação da conta.");
    // O usuário já pode entrar sem precisar confirmar e-mail, pois o servidor
    // validou o token secreto de checkout e a aprovação real do Mercado Pago.
    const email = localStorage.getItem("legion_checkout_email_" + paymentId);
    if (!email) {
      status.textContent = "Conta criada! Entre na área do aluno usando o e-mail da compra e sua nova senha.";
      passwordForm.hidden = true;
      localStorage.removeItem("legion_checkout_" + paymentId);
      return;
    }
    const { error:loginError } = await sb.auth.signInWithPassword({ email, password });
    localStorage.removeItem("legion_checkout_" + paymentId);
    localStorage.removeItem("legion_checkout_email_" + paymentId);
    if (loginError) {
      status.textContent = "Conta criada! Faça login com o e-mail da compra e a senha que você definiu.";
      passwordForm.hidden = true;
      return;
    }
    status.textContent = "Conta criada e curso liberado! Abrindo sua área...";
    location.assign("aluno.html");
  } catch(error) {
    status.textContent = error.message || "Não foi possível concluir. Tente novamente.";
    submit.disabled = false;
  }
});

function showReturn() {
  const status = params.get("retorno");
  if (!status) return;
  if (status === "sucesso") {
    payButton.hidden = true;
    buyerDetails.hidden = true;
    afterPayment.hidden = false;
    const qp = new URLSearchParams();
    if (courseId) qp.set("course_id", courseId);
    if (params.get("pedido")) qp.set("pedido", params.get("pedido"));
    if (registerAfterPayment) registerAfterPayment.href = "cadastro.html?" + qp.toString();
    if (loginAfterPayment) loginAfterPayment.href = "login.html?" + qp.toString();
    void confirmPaidCheckout();
  } else if (status === "pendente") {
    checkoutMessage.textContent = "Pagamento pendente. Aguarde a aprovação antes de criar sua conta.";
    payButton.disabled = true;
  } else if (status === "falha") {
    checkoutMessage.textContent = "Pagamento não concluído. Confira seus dados e tente novamente.";
  }
}

telegramAddon.addEventListener("change", updateCheckoutTotal);

async function initCheckout() {
  if (!courseId) {
    courseTitle.textContent = "Curso indisponível";
    checkoutMessage.textContent = "Volte para a página inicial e selecione o curso.";
    return;
  }
  const { data: course, error } = await sb.from("courses")
    .select("id,title,description,price,active").eq("id", courseId).maybeSingle();
  if (error || !course || !course.active) {
    courseTitle.textContent = "Curso indisponível";
    checkoutMessage.textContent = "Não foi possível carregar o curso.";
    return;
  }
  courseTitle.textContent = course.title;
  courseDescription.textContent = course.description || "Aulas e materiais da Legion Academy.";
  baseCoursePrice = Number(course.price || 0);
  // Lê o valor público que também é usado pelo servidor ao criar a cobrança.
  const {data:telegramPricing,error:pricingError} = await sb.from("telegram_pricing")
    .select("bundled_price_cents").eq("id",1).single();
  if(pricingError || !telegramPricing || !Number.isSafeInteger(telegramPricing.bundled_price_cents)){
    checkoutMessage.textContent = "Não foi possível consultar o preço da consultoria. Atualize a página para tentar novamente.";
    return;
  }
  bundledTelegramCents = telegramPricing.bundled_price_cents;
  const priceBadge = document.querySelector(".telegram-extra-price");
  if(priceBadge) priceBadge.textContent = "+ " + brl(bundledTelegramCents/100);
  updateCheckoutTotal();
  payButton.disabled = false;
  couponBox.hidden=params.has("pedido")||params.has("retorno");
  showReturn();
  const { data: { user } } = await sb.auth.getUser();
  if (user?.email) buyerEmail.value = user.email;
  if (user?.user_metadata?.full_name) buyerName.value = user.user_metadata.full_name;
}

payButton.addEventListener("click", async () => {
  if(!appliedCode && couponInput.value.trim()){
    couponBox.open=true;couponInfo.textContent="Aplique o cupom ou apague o código para continuar sem desconto.";couponInput.focus();return;
  }
  if (!buyerName.reportValidity() || !buyerEmail.reportValidity()) return;
  if(bundledTelegramCents===null){
    checkoutMessage.textContent="Preço do Telegram indisponível. Atualize a página e tente novamente.";
    return;
  }
  payButton.disabled = true;
  couponAction.disabled=couponInput.disabled=telegramAddon.disabled=true;
  checkoutMessage.textContent = "Preparando o pagamento seguro...";
  try {
    const response = await fetch(SUPABASE_URL + "/functions/v1/" + (appliedCode?"instagram-course-payment":"create-payment-prod"), {
      method: "POST",
      headers: { "Content-Type": "application/json", "apikey": SUPABASE_ANON_KEY },
      body: JSON.stringify({
        course_id: courseId,
        name: buyerName.value.trim(),
        email: buyerEmail.value.trim(),
        telegram_addon: telegramAddon.checked,
        ...(appliedCode?{coupon:appliedCode,expected_total:orderTotal()}:{}),
        expected_telegram_cents: bundledTelegramCents
      })
    });
    const data = await response.json();
    if (!response.ok || !data.checkout_url) {
      throw new Error(data.error || "Não foi possível iniciar o pagamento.");
    }
    if (!data.payment_id || !/^[a-f0-9-]{36}$/i.test(data.payment_id) ||
        !/^[0-9a-f]{64}$/.test(data.checkout_secret || "")) {
      throw new Error("Não foi possível preparar o acesso seguro. Tente novamente.");
    }
    localStorage.setItem("legion_payment_env_" + data.payment_id, "production");
    localStorage.setItem("legion_checkout_" + data.payment_id, data.checkout_secret);
    localStorage.setItem("legion_checkout_email_" + data.payment_id, buyerEmail.value.trim().toLowerCase());
    checkoutMessage.textContent = "Redirecionando para o Mercado Pago...";
    location.assign(data.checkout_url);
  } catch (error) {
    couponAction.disabled=telegramAddon.disabled=false;couponInput.disabled=!!appliedCode;
    checkoutMessage.textContent = error.message || "Não foi possível realizar a operação.";
    payButton.disabled = false;
  }
});

initCheckout();
