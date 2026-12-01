import { createClient } from "npm:@supabase/supabase-js@2.57.0";
const OLD_SITE = "https://systemsnfs.github.io";
const NEW_SITE = "https://www.missaolegiao.com.br";
Deno.serve(async (req: Request) => {
 const callerOrigin = req.headers.get("origin");
 const origin = callerOrigin === NEW_SITE ? NEW_SITE : OLD_SITE;

const cors = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Content-Type": "application/json"
};
const reply = (data: unknown, status=200) => new Response(JSON.stringify(data), {status, headers:cors});

  if (req.method === "OPTIONS") return new Response(null, {status:204, headers:cors});
  if (req.method !== "POST" || req.headers.get("origin") !== origin) return reply({error:"Solicitação não permitida."},403);
  try {
    const authorization = req.headers.get("authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    if (!token) return reply({error:"Faça login para continuar."},401);
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const auth = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {auth:{persistSession:false,autoRefreshToken:false}});
    const {data:{user},error:authError} = await auth.auth.getUser(token);
    if (authError || !user || !user.email_confirmed_at) return reply({error:"Conta não autenticada ou e-mail não confirmado."},401);
    const admin = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:profile,error:profileError}=await admin.from("profiles").select("role,active").eq("id",user.id).maybeSingle();
    if (profileError || !profile || !["student","admin"].includes(profile.role) || profile.active !== true) return reply({eligible:false});
    // A consultoria só pode ser acessada com uma matrícula ativa.
    // A regra vale inclusive para liberações manuais feitas pelo administrador.
    const {data:activeEnrollments,error:activeEnrollmentError}=await admin.from("enrollments")
      .select("course_id").eq("user_id",user.id).eq("status","active").limit(100);
    if(activeEnrollmentError)throw activeEnrollmentError;
    const activeCourseIds=new Set((activeEnrollments??[]).map(e=>e.course_id).filter(Boolean));
    if(!activeCourseIds.size)return reply({eligible:false});
    const {data:manual,error:manualError} = await admin.from("telegram_access_overrides").select("allowed").eq("user_id",user.id).maybeSingle();
    if (manualError) throw manualError;
    // Administradores só acessam com liberação manual explícita.
    if (profile.role === "admin" && !manual?.allowed) return reply({eligible:false});
    if (manual) {
      if (!manual.allowed) return reply({eligible:false});
      const payload = await req.json().catch(()=>({}));
      if (payload.action === "open") return reply({eligible:true,url:"https://t.me/+5ZvUbVXnpPw3MjAx"});
      return reply({eligible:true});
    }
    const {data:payments,error:payError} = await admin.from("payments").select("course_id")
      .eq("user_id",user.id).eq("telegram_addon",true).eq("status","approved").limit(50);
    if (payError) throw payError;
    if (!payments?.length) return reply({eligible:false});
    const ids = [...new Set(payments.map(p=>p.course_id).filter(Boolean))];
    if (!ids.length || !ids.some(id=>activeCourseIds.has(id)))return reply({eligible:false});
    const payload = await req.json().catch(()=>({}));
    if (payload.action === "open") return reply({eligible:true,url:"https://t.me/+5ZvUbVXnpPw3MjAx"});
    return reply({eligible:true});
  } catch(e) {
    console.error("telegram-access",e);
    return reply({error:"Não foi possível verificar a consultoria no momento."},500);
  }
});