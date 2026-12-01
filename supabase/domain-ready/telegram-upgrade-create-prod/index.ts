import { createClient } from "npm:@supabase/supabase-js@2.57.0";
const ALLOWED = new Set(["https://systemsnfs.github.io","https://www.missaolegiao.com.br"]);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async(req:Request)=>{
  const origin=req.headers.get("origin")||"";
  const cors={"Access-Control-Allow-Origin":ALLOWED.has(origin)?origin:"null",
    "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json",
    "Cache-Control":"no-store","Vary":"Origin"};
  const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  if(req.method!=="POST"||!ALLOWED.has(origin))return reply({error:"Origem não permitida."},403);
  const bearer=req.headers.get("authorization")||"";
  if(!bearer.startsWith("Bearer "))return reply({error:"Faça login para continuar."},401);
  try{
    // Este checkout permanece inativo até habilitação deliberada de vendas reais.
    if(true /* BLOQUEADO: liberar somente após homologação e autorização explícita */)
      return reply({error:"Compra oficial ainda não liberada."},503);
    const endpoint=Deno.env.get("SUPABASE_URL")!;
    const auth=createClient(endpoint,Deno.env.get("SUPABASE_ANON_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:{user},error:authError}=await auth.auth.getUser(bearer.slice(7));
    if(authError||!user?.id||!user.email||!user.email_confirmed_at)return reply({error:"Confirme seu e-mail e entre novamente."},401);
    const input=await req.json().catch(()=>null);
    if(typeof input?.course_id!=="string"||!uuid.test(input.course_id))return reply({error:"Curso inválido."},400);
    const admin=createClient(endpoint,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:profile,error:profileError}=await admin.from("profiles").select("active,role").eq("id",user.id).maybeSingle();
    if(profileError)throw profileError;
    if(profile?.active!==true||profile.role!=="student")return reply({error:"Compra disponível apenas para alunos ativos."},403);
    const {data:enrollment,error:enrollError}=await admin.from("enrollments")
      .select("course_id").eq("user_id",user.id).eq("course_id",input.course_id)
      .eq("status","active").maybeSingle();
    if(enrollError)throw enrollError;
    if(!enrollment)return reply({error:"Você precisa ter acesso ativo ao curso antes de comprar o Telegram."},403);
    const {data:manual,error:manualError}=await admin.from("telegram_access_overrides")
      .select("allowed").eq("user_id",user.id).maybeSingle();
    if(manualError)throw manualError;
    if(manual?.allowed===true)return reply({already_active:true});
    if(manual?.allowed===false)return reply({error:"A consultoria está indisponível para esta conta. Fale com o suporte."},403);
    const {data:approved,error:approvedError}=await admin.from("payments").select("id")
      .eq("user_id",user.id).eq("course_id",input.course_id)
      .eq("status","approved").eq("telegram_addon",true).limit(1);
    if(approvedError)throw approvedError;
    if(approved?.length)return reply({already_active:true});
    const {data:pricing,error:priceError}=await admin.from("telegram_pricing")
      .select("later_price_cents").eq("id",1).single();
    if(priceError||!pricing||!Number.isSafeInteger(pricing.later_price_cents)||
      pricing.later_price_cents<100||pricing.later_price_cents>1000000){
      return reply({error:"Preço indisponível. Tente novamente."},503);
    }
    const cents=pricing.later_price_cents, amount=(cents/100).toFixed(2);
    const {data:recent,error:recentError}=await admin.from("payments")
      .select("id,raw_payload,created_at,amount").eq("user_id",user.id).eq("course_id",input.course_id)
      .eq("provider","mercadopago").eq("status","pending")
      .contains("raw_payload",{purchase_type:"telegram_later",payment_environment:"production"})
      .gte("created_at",new Date(Date.now()-15*60*1000).toISOString())
      .order("created_at",{ascending:false}).limit(1);
    if(recentError)throw recentError;
    const existingPayment=recent?.[0];
    // Pedido do Mercado Pago tem valor imutável: só reutilizar se o
    // preço coincidir com o valor ATUAL definido pela administradora.
    // Caso contrário, abrir outro pedido e preservar o anterior.
    const existingAmountCents=Math.round(Number(existingPayment?.amount)*100);
    const canReuse=existingPayment && Number.isSafeInteger(existingAmountCents) &&
      existingAmountCents===cents;
    const existingUrl=canReuse ? existingPayment.raw_payload?.checkout_url : null;
    if(typeof existingUrl==="string"){
      try{
        const target=new URL(existingUrl);
        if(target.protocol==="https:"&&
          (target.hostname==="mercadopago.com.br"||target.hostname.endsWith(".mercadopago.com.br")))
          return reply({checkout_url:target.href,payment_id:recent[0].id});
      }catch{/* Ignorar endereço inválido */}
    }
    const {data:payment,error:insertError}=await admin.from("payments").insert({
      user_id:user.id,course_id:input.course_id,provider:"mercadopago",
      status:"pending",amount,telegram_addon:true,buyer_email:user.email.toLowerCase(),
      buyer_name:String(user.user_metadata?.full_name||"Aluno").slice(0,120),
      raw_payload:{purchase_type:"telegram_later",payment_environment:"production"}
    }).select("id").single();
    if(insertError||!payment)throw insertError||new Error("Falha ao criar registro.");
    const token=Deno.env.get("MP_ACCESS_TOKEN_PROD");
    if(!token)return reply({error:"Checkout de teste indisponível."},503);
    const returnPage=origin==="https://www.missaolegiao.com.br"
      ?origin+"/telegram-retorno.html"
      :origin+"/plataforma-cursos/telegram-retorno.html";
    const returnPath=returnPage+"?pedido="+encodeURIComponent(payment.id);
    const orderPayload={
      type:"online",processing_mode:"manual",total_amount:amount,
      external_reference:payment.id,payer:{email:user.email},
      items:[{title:"Consultoria vitalícia pelo Telegram",quantity:1,unit_price:amount}],
      config:{online:{success_url:returnPath+"&retorno=sucesso",
        pending_url:returnPath+"&retorno=pendente",failure_url:returnPath+"&retorno=falha"}}
    };
    const mp=await fetch("https://api.mercadopago.com/v1/orders",{
      method:"POST",headers:{"Authorization":"Bearer "+token,
        "Content-Type":"application/json","X-Idempotency-Key":payment.id},
      body:JSON.stringify(orderPayload)
    });
    const order=await mp.json().catch(()=>({}));
    if(!mp.ok||typeof order.id!=="string"||typeof order.checkout_url!=="string"){
      await admin.from("payments").update({status:"error"}).eq("id",payment.id);
      return reply({error:"O Mercado Pago não conseguiu iniciar o checkout."},502);
    }
    let target:URL;
    try{target=new URL(order.checkout_url)}catch{
      await admin.from("payments").update({status:"error"}).eq("id",payment.id);
      return reply({error:"Checkout inválido."},502);
    }
    if(target.protocol!=="https:"||
      !(target.hostname==="mercadopago.com.br"||target.hostname.endsWith(".mercadopago.com.br"))){
      await admin.from("payments").update({status:"error"}).eq("id",payment.id);
      return reply({error:"Endereço de checkout não permitido."},502);
    }
    const {error:saveError}=await admin.from("payments").update({
      provider_order_id:order.id,
      raw_payload:{purchase_type:"telegram_later",payment_environment:"production",checkout_url:target.href}
    }).eq("id",payment.id);
    if(saveError)throw saveError;
    return reply({checkout_url:target.href,payment_id:payment.id});
  }catch(error){
    console.error("telegram-upgrade-create:",error);
    return reply({error:"Não foi possível iniciar a compra. Tente novamente."},500);
  }
});