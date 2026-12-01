import {createClient} from "npm:@supabase/supabase-js@2.57.0";
const OLD_SITE = "https://systemsnfs.github.io";
const NEW_SITE = "https://www.missaolegiao.com.br";
Deno.serve(async (req:Request)=>{
 const callerOrigin = req.headers.get("origin");
 const SITE = callerOrigin === NEW_SITE ? NEW_SITE : OLD_SITE;

const hdr={"Access-Control-Allow-Origin":SITE,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"content-type, apikey, authorization, x-client-info","Content-Type":"application/json","Cache-Control":"no-store"};
const send=(o:unknown,status=200)=>new Response(JSON.stringify(o),{status,headers:hdr});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hex=(arr:Uint8Array)=>Array.from(arr).map(v=>v.toString(16).padStart(2,"0")).join("");

  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:hdr});
  if(req.method!=="POST"||req.headers.get("origin")!==SITE)return send({error:"Requisição não permitida."},403);
  try{
    const data=await req.json().catch(()=>null);
    const paymentId=data?.payment_id, secret=data?.checkout_secret,password=data?.password;
    if(typeof paymentId!=="string"||!uuid.test(paymentId)||
       typeof secret!=="string"||!/^[0-9a-f]{64}$/.test(secret)||
       typeof password!=="string"||password.length<10||password.length>128)
      return send({error:"Dados inválidos. Utilize o mesmo navegador em que fez o pagamento e crie uma senha de 10 a 128 caracteres."},400);
    const admin=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:claim,error:claimError}=await admin.from("checkout_claims")
      .select("token_hash,expires_at,used_at").eq("payment_id",paymentId).maybeSingle();
    if(claimError)throw claimError;
    if(!claim||claim.used_at||Date.parse(claim.expires_at)<Date.now())return send({error:"Este acesso expirou ou já foi utilizado. Entre em contato com a administração."},403);
    const hash=hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(secret))));
    // Comparação de hashes em tempo constante.
    let diff=0;
    if(hash.length!==claim.token_hash.length)return send({error:"Comprovante de compra inválido."},403);
    for(let i=0;i<hash.length;i++)diff|=hash.charCodeAt(i)^claim.token_hash.charCodeAt(i);
    if(diff!==0)return send({error:"Comprovante de compra inválido."},403);
    const {data:payment,error:paymentError}=await admin.from("payments")
      .select("id,buyer_email,buyer_name,course_id,status,user_id,amount,provider_order_id,provider,telegram_addon,raw_payload")
      .eq("id",paymentId).maybeSingle();
    if(paymentError||!payment||payment.provider!=="mercadopago"||!payment.provider_order_id) return send({error:"Compra não encontrada."},404);
    // Produção: aceitar somente compra oficial criada pelo servidor.
    if(payment.raw_payload?.payment_environment!=="production")
      return send({error:"Pedido de teste não autorizado nesta função."},403);
    const mpToken=Deno.env.get("MP_ACCESS_TOKEN_PROD");
    if(!mpToken)return send({error:"Confirmação de pagamento indisponível."},503);
    const mpResponse=await fetch("https://api.mercadopago.com/v1/orders/"+encodeURIComponent(payment.provider_order_id),{
      headers:{"Authorization":"Bearer "+mpToken}
    });
    if(!mpResponse.ok)return send({error:"Não foi possível verificar a aprovação. Tente novamente."},503);
    const order=await mpResponse.json();
    const expected=Math.round(Number(payment.amount)*100);
    const charged=Math.round(Number(order.total_amount??0)*100);
    const paid=Math.round(Number(order.total_paid_amount??0)*100);
    const confirmed=String(order.id)===payment.provider_order_id&&String(order.external_reference)===payment.id&&
       order.status==="processed"&&order.status_detail==="accredited"&&
       (order.currency??order.currency_id)==="BRL"&&order.live_mode!==false&&
       Number.isSafeInteger(expected)&&expected>0&&expected===charged&&paid>=expected;
    if(!confirmed)return send({error:"O Mercado Pago ainda não confirmou a aprovação do pagamento."},409);
    if(payment.status!=="approved"){
      const {error:e}=await admin.from("payments").update({status:"approved",updated_at:new Date().toISOString()}).eq("id",payment.id);
      if(e)throw e;
    }
    const email=String(payment.buyer_email??"").trim().toLowerCase();
    if(!email||!email.includes("@"))return send({error:"E-mail de compra inválido."},400);
    // Nunca sobrescrever a senha de alguém que já possua conta.
    let existing=null;
    for(let page=1;page<=10;page++){
      const {data, error}=await admin.auth.admin.listUsers({page,perPage:200});
      if(error)throw error;
      existing=(data?.users??[]).find(u=>u.email?.trim().toLowerCase()===email)??null;
      if(existing)break;
      if((data?.users??[]).length<200)break;
    }
    if(existing)return send({ok:true,existing_account:true});
    const {data:created,error:createError}=await admin.auth.admin.createUser({
      email,password,email_confirm:true,user_metadata:{full_name:String(payment.buyer_name||"Aluno").slice(0,120)}
    });
    if(createError||!created?.user){
      console.error("Não foi possível criar usuário no retorno",createError?.message);
      return send({error:"Não foi possível criar sua conta. Confira os dados ou procure a administração."},502);
    }
    const user=created.user;
    const {data:profile,error:profileError}=await admin.from("profiles").select("role,active").eq("id",user.id).maybeSingle();
    if(profileError||profile?.role!=="student"||profile?.active!==true) {
      console.error("Perfil criado sem permissão de aluno",profileError?.message);
      return send({error:"Sua conta foi criada, mas precisamos validar o acesso. Entre em contato com a administração."},500);
    }
    const {error:enrollmentError}=await admin.from("enrollments").upsert({
      user_id:user.id,course_id:payment.course_id,status:"active",payment_id:String(order.id),
      updated_at:new Date().toISOString()
    },{onConflict:"user_id,course_id"});
    if(enrollmentError) {
      console.error("Falha ao criar matrícula",enrollmentError.message);
      return send({error:"Conta criada, mas não foi possível liberar a matrícula. Entre em contato com a administração."},500);
    }
    const {error:linkError}=await admin.from("payments").update({
      user_id:user.id,status:"approved",updated_at:new Date().toISOString()
    }).eq("id",payment.id).is("user_id",null);
    if(linkError)throw linkError;
    const {error:usedError}=await admin.from("checkout_claims").update({used_at:new Date().toISOString()})
      .eq("payment_id",payment.id).is("used_at",null);
    if(usedError)console.warn("Falha ao marcar comprovante utilizado",usedError.message);
    return send({ok:true,account_created:true});
  }catch(e){
    console.error("checkout-create-account",e);
    return send({error:"Não foi possível concluir sua conta agora. Tente novamente."},500);
  }
});
