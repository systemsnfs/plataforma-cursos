import { createClient } from "npm:@supabase/supabase-js@2.57.0";
const SUPABASE_ENDPOINT = Deno.env.get("SUPABASE_URL")!;
const ADMIN_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PUBLIC_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const OLD_SITE = "https://systemsnfs.github.io";
const NEW_SITE = "https://www.missaolegiao.com.br";
Deno.serve(async (req: Request) => {
 const callerOrigin = req.headers.get("origin");
 const SITE = NEW_SITE;

const cors = {
  "Access-Control-Allow-Origin": SITE,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  if (req.headers.get("origin") !== NEW_SITE) return json({ error: "Origem não permitida." }, 403);
  try {
    // Bloqueio explícito: preparar sem permitir cobranças antes da homologação.
    // Teste real restrito a administradores autenticados e ativos.
    const bearer=req.headers.get("authorization")??"";
    if(!bearer.startsWith("Bearer "))return json({error:"Faça login como administrador."},401);
    const authenticator=createClient(SUPABASE_ENDPOINT,PUBLIC_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:{user:operator},error:authError}=await authenticator.auth.getUser(bearer.slice(7));
    if(authError||!operator||!operator.email_confirmed_at)return json({error:"Sessão inválida."},401);
    const privileged=createClient(SUPABASE_ENDPOINT,ADMIN_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:operatorProfile,error:profileError}=await privileged.from("profiles")
      .select("role,active").eq("id",operator.id).maybeSingle();
    if(profileError||operatorProfile?.role!=="admin"||operatorProfile?.active!==true)
      return json({error:"Somente administradores podem iniciar esta compra real controlada."},403);

    const accessToken = Deno.env.get("MP_ACCESS_TOKEN_PROD");
    if (!accessToken) return json({ error: "Mercado Pago ainda não configurado. Cadastre MP_ACCESS_TOKEN_PROD nos segredos das Edge Functions." }, 503);
    const admin = createClient(SUPABASE_ENDPOINT, ADMIN_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const input = await req.json();
    if (!input || typeof input.course_id !== "string" || typeof input.telegram_addon !== "boolean" || typeof input.email !== "string" || typeof input.name !== "string") return json({ error: "Dados do pedido inválidos." }, 400);
    const email = input.email.trim().toLowerCase();
    const buyerName = input.name.trim();
    if(input.telegram_addon!==false) return json({error:"Este teste aceita somente o curso, sem Telegram."},400);
    if(email===operator.email?.toLowerCase())return json({error:"Use um e-mail comprador diferente da sua conta de administração."},400);
    if (email.length > 254 || email.length < 5 || !email.includes("@") || !email.includes(".") || email.includes(" ") || buyerName.length < 2 || buyerName.length > 120) return json({ error: "Informe nome e e-mail válidos." }, 400);
    const { data: course, error: courseError } = await admin.from("courses").select("id,title,price,active").eq("id",input.course_id).maybeSingle();
    if (courseError || !course || !course.active) return json({ error: "Curso indisponível." }, 404);
    const cents = Math.round(Number(course.price) * 100);
    if (!Number.isSafeInteger(cents) || cents <= 0) return json({ error: "Preço do curso inválido." }, 400);
    const { data: telegramPricing, error: telegramPricingError } = await admin.from("telegram_pricing").select("bundled_price_cents").eq("id", 1).single();
    if (telegramPricingError || !telegramPricing || !Number.isSafeInteger(telegramPricing.bundled_price_cents) || telegramPricing.bundled_price_cents <= 0) {
      return json({error:"Preço da consultoria indisponível. Tente novamente."},503);
    }
    const addonCents = telegramPricing.bundled_price_cents;
    // Previne que o preço mude enquanto o cliente está com o checkout aberto.
    if (input.telegram_addon && input.expected_telegram_cents !== addonCents) {
      return json({error:"O preço da consultoria foi atualizado. Recarregue a página e confirme o valor antes de pagar."},409);
    }
    const amountCents = cents + (input.telegram_addon ? addonCents : 0);
    const amount = (amountCents / 100).toFixed(2);
    const { data: payment, error: insertError } = await admin.from("payments").insert({
      user_id: null, buyer_email: email, buyer_name: buyerName, course_id: course.id, status: "pending",
      provider: "mercadopago", amount, telegram_addon: input.telegram_addon,
      raw_payload: {payment_environment:"production",purchase_type:"course",controlled_live_test:true},
    }).select("id").single();
    if (insertError || !payment) throw new Error("Não foi possível registrar a tentativa de compra.");
    // Comprovante aleatório de posse desta sessão de checkout; armazenar
    // apenas o SHA-256 no servidor. O segredo segue ao navegador antes do
    // redirecionamento ao Mercado Pago, nunca na URL.
    const checkoutSecret = Array.from(crypto.getRandomValues(new Uint8Array(32)))
      .map(byte=>byte.toString(16).padStart(2,"0")).join("");
    const checkoutHash = Array.from(new Uint8Array(await crypto.subtle.digest(
      "SHA-256", new TextEncoder().encode(checkoutSecret)
    ))).map(byte=>byte.toString(16).padStart(2,"0")).join("");
    const {error:tokenError}=await admin.from("checkout_claims").insert({
      payment_id:payment.id,token_hash:checkoutHash
    });
    if(tokenError) {
      console.error("Não foi possível registrar comprovante do checkout.",tokenError.message);
      return json({error:"Não foi possível iniciar a compra. Atualize a página."},503);
    }
    const items = [{ title: String(course.title).slice(0,120), quantity: 1, unit_price: (cents / 100).toFixed(2) }];
    if (input.telegram_addon) items.push({ title: "Consultoria vitalícia pelo Telegram", quantity: 1, unit_price: (addonCents/100).toFixed(2) });
    const returnPath = (SITE === NEW_SITE ? NEW_SITE + "/checkout.html" : OLD_SITE + "/plataforma-cursos/checkout.html") + "?course_id=" + encodeURIComponent(course.id) + "&pedido=" + encodeURIComponent(payment.id);
    const payload = {
      type: "online", processing_mode: "manual", total_amount: amount,
      external_reference: payment.id, payer: { email }, items,
      config: { online: {
        success_url: returnPath + "&retorno=sucesso",
        failure_url: returnPath + "&retorno=falha",
        pending_url: returnPath + "&retorno=pendente",
      } },
    };
    const response = await fetch("https://api.mercadopago.com/v1/orders", {
      method: "POST",
      headers: { "Authorization": "Bearer " + accessToken, "Content-Type": "application/json",
                 "X-Idempotency-Key": payment.id },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || typeof data.checkout_url !== "string" || typeof data.id !== "string") {
      console.error("Erro Mercado Pago ao criar order", response.status, JSON.stringify(data).slice(0,900));
      await admin.from("payments").update({ status: "error" }).eq("id",payment.id);
      return json({ error: "Não foi possível iniciar o pagamento. Tente novamente." }, 502);
    }
    const target = new URL(data.checkout_url);
    if (target.protocol !== "https:" || !(target.hostname === "mercadopago.com.br" || target.hostname.endsWith(".mercadopago.com.br"))) {
      await admin.from("payments").update({ status: "error" }).eq("id", payment.id);
      return json({ error: "URL de pagamento inválida." }, 502);
    }
    const { error: updateError } = await admin.from("payments").update({ provider_order_id: data.id }).eq("id",payment.id);
    if (updateError) {
      console.error("Falha ao salvar ID da order",updateError.message);
      return json({ error: "Não foi possível registrar a cobrança. Tente novamente." }, 500);
    }
    return json({ checkout_url: data.checkout_url, payment_id: payment.id, checkout_secret: checkoutSecret });
  } catch (e) {
    console.error("Erro create-payment",e);
    return json({ error: "Erro ao preparar o pagamento." }, 500);
  }
});
