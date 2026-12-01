import { createClient } from "npm:@supabase/supabase-js@2.57.0";
const ALLOWED=new Set(["https://systemsnfs.github.io","https://www.missaolegiao.com.br"]);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async(req:Request)=>{
  const origin=req.headers.get("origin")||"";
  const headers={"Access-Control-Allow-Origin":ALLOWED.has(origin)?origin:"null",
    "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json",
    "Cache-Control":"no-store","Vary":"Origin"};
  const reply=(obj:unknown,status=200)=>new Response(JSON.stringify(obj),{status,headers});
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
  if(req.method!=="POST"||!ALLOWED.has(origin))return reply({error:"Origem não permitida."},403);
  const authorization=req.headers.get("authorization")||"";
  if(!authorization.startsWith("Bearer "))return reply({error:"Faça login para continuar."},401);
  try{
    const input=await req.json().catch(()=>null);
    if(typeof input?.payment_id!=="string"||!uuid.test(input.payment_id))return reply({error:"Pedido inválido."},400);
    const endpoint=Deno.env.get("SUPABASE_URL")!;
    const auth=createClient(endpoint,Deno.env.get("SUPABASE_ANON_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:{user},error:userError}=await auth.auth.getUser(authorization.slice(7));
    if(userError||!user)return reply({error:"Sessão inválida."},401);
    const admin=createClient(endpoint,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:payment,error:lookupError}=await admin.from("payments")
      .select("id,user_id,course_id,provider,provider_order_id,amount,status,raw_payload")
      .eq("id",input.payment_id).eq("user_id",user.id).maybeSingle();
    if(lookupError)throw lookupError;
    if(!payment||payment.provider!=="mercadopago"||payment.raw_payload?.purchase_type!=="telegram_later")
      return reply({error:"Compra não encontrada para esta conta."},404);
    if(payment.raw_payload?.payment_environment!=="production")
      return reply({error:"Pedido não pertence ao ambiente de produção."},403);
    // Compra separada não dá acesso sem matrícula ativa no curso original.
    const {data:enrollment,error:enrollmentError}=await admin.from("enrollments")
      .select("id").eq("user_id",user.id).eq("course_id",payment.course_id)
      .eq("status","active").maybeSingle();
    if(enrollmentError)throw enrollmentError;
    if(!enrollment)return reply({confirmed:false,state:"course_inactive"});
    if(payment.status==="refunded")return reply({confirmed:false,state:"refunded"});
    if(!payment.provider_order_id)return reply({confirmed:false,state:"pending"});
    const token=Deno.env.get("MP_ACCESS_TOKEN_PROD");
    if(!token)return reply({confirmed:false,state:"pending"});
    const r=await fetch("https://api.mercadopago.com/v1/orders/"+encodeURIComponent(payment.provider_order_id),{
      headers:{"Authorization":"Bearer "+token,"Accept":"application/json"}
    });
    if(!r.ok)return reply({confirmed:false,state:"pending"});
    const order=await r.json();
    const amount=Math.round(Number(payment.amount)*100);
    const total=Math.round(Number(order.total_amount??0)*100);
    const paid=Math.round(Number(order.total_paid_amount??0)*100);
    const confirmed=String(order.id)===payment.provider_order_id&&
      String(order.external_reference)===payment.id&&
      order.status==="processed"&&order.status_detail==="accredited"&&
      (order.currency??order.currency_id)==="BRL"&&order.live_mode!==false&&
      amount>0&&Number.isSafeInteger(amount)&&amount===total&&paid>=amount;
    if(confirmed){
      if(payment.status!=="approved"){
        const {error:updateError}=await admin.from("payments")
          .update({status:"approved",updated_at:new Date().toISOString()})
          .eq("id",payment.id).in("status",["pending","processed","accredited"]);
        if(updateError)throw updateError;
      }
      return reply({confirmed:true,state:"approved"});
    }
    const refunded=["refunded","charged_back","cancelled"].includes(String(order.status).toLowerCase());
    if(refunded && payment.status!=="refunded"){
      const {error:e}=await admin.from("payments")
        .update({status:"refunded",updated_at:new Date().toISOString()}).eq("id",payment.id);
      if(e)throw e;
    }
    return reply({confirmed:false,state:refunded?"refunded":"pending"});
  }catch(error){
    console.error("telegram-upgrade-status",error);
    return reply({error:"Não foi possível verificar o pedido agora."},503);
  }
});