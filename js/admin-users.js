/* Administração de contas — operações privilegiadas somente na Edge Function. */
(() => {
 const section=document.getElementById("adminUsersSection");
 if(!section)return;
 const client=window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY);
 const form=document.getElementById("adminInviteForm");
 const submit=document.getElementById("adminInviteSubmit");
 const list=document.getElementById("adminUsersList");
 const status=document.getElementById("adminUsersStatus");
 const refresh=document.getElementById("adminUsersRefresh");
 const studentsTab=document.getElementById("legionStudentsTab");
 const adminsTab=document.getElementById("legionAdminsTab");
 const studentsPanel=document.getElementById("legionStudentsPanel");
 const adminsPanel=document.getElementById("legionAdminsPanel");
 const studentCount=document.getElementById("legionStudentCount");
 const adminCount=document.getElementById("legionAdminCount");
 const studentsList=document.getElementById("students");
 const telegramButtons=Array.from(section.querySelectorAll("[data-telegram-filter]"));
 let telegramFilter="all";
 function applyTelegramFilter(){
   if(!studentsList)return;
   const cards=Array.from(studentsList.querySelectorAll(".legion-student-unified[data-telegram-access]"));
   const yes=cards.filter(card=>card.dataset.telegramAccess==="yes").length;
   const no=cards.filter(card=>card.dataset.telegramAccess==="no").length;
   const counts={all:cards.length,yes,no};
   for(const type of ["all","yes","no"]){
     const label=document.getElementById("legionTelegram"+({all:"All",yes:"Yes",no:"No"}[type])+"Count");
     if(label)label.textContent="("+counts[type]+")";
   }
   for(const card of cards){
     card.hidden=telegramFilter!=="all"&&card.dataset.telegramAccess!==telegramFilter;
   }
   let empty=studentsList.querySelector("#legionTelegramFilterEmpty");
   if(telegramFilter==="all"||counts[telegramFilter]>0){
     empty?.remove();
   }else if(!empty){
     empty=document.createElement("p");
     empty.id="legionTelegramFilterEmpty";
     empty.className="legion-users-empty";
     empty.textContent=telegramFilter==="yes"?"Nenhum aluno com acesso ao Telegram.":"Nenhum aluno sem acesso ao Telegram.";
     studentsList.appendChild(empty);
   }
 }
 for(const button of telegramButtons){
   button.addEventListener("click",()=>{
     telegramFilter=button.dataset.telegramFilter;
     for(const other of telegramButtons){
       const selected=other===button;
       other.setAttribute("aria-pressed",String(selected));
       other.classList.toggle("is-selected",selected);
     }
     applyTelegramFilter();
   });
 }
 if(studentsList){
   new MutationObserver(()=>applyTelegramFilter()).observe(studentsList,{childList:true});
 }

 function chooseTab(type){
   const showStudents=type!=="admin";
   studentsPanel.hidden=!showStudents;
   adminsPanel.hidden=showStudents;
   studentsTab.setAttribute("aria-selected",String(showStudents));
   adminsTab.setAttribute("aria-selected",String(!showStudents));
 }
 studentsTab.addEventListener("click",()=>chooseTab("student"));
 adminsTab.addEventListener("click",()=>chooseTab("admin"));
 chooseTab("student");
 let selfId=null,busy=false;
 const resentRecently=new Set();
 function show(text,error=false){status.textContent=text;status.classList.toggle("error",error)}
 function escape(value){return String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[ch]));}
 function toggleBusy(value){busy=value;submit.disabled=value;refresh.disabled=value;}
 async function request(payload){
   const {data:{session},error:sessionError}=await client.auth.getSession();
   if(sessionError||!session?.access_token)throw new Error("Sua sessão expirou. Faça login novamente.");
   const response=await fetch(SUPABASE_URL+"/functions/v1/admin-users",{
     method:"POST",
     headers:{"apikey":SUPABASE_ANON_KEY,"Authorization":"Bearer "+session.access_token,"Content-Type":"application/json"},
     body:JSON.stringify(payload)
   });
   let data={};try{data=await response.json()}catch{}
   if(!response.ok)throw new Error(data.error||"Não foi possível completar a operação.");
   return data;
 }
 function render(items,partial){
   if(!items.length){list.innerHTML='<p class="legion-users-empty">Nenhum administrador encontrado.</p>';return;}
   list.innerHTML=items.map(u=>{
     const own=u.id===selfId;
     const isAdmin=u.role==="admin";
     const canChange=!own&&u.active;
     const text=own?"Sua conta":isAdmin?"Remover ADM":"Tornar ADM";
     return `<article class="legion-user-entry">
       <div class="legion-user-identity">
         <strong>${escape(u.full_name||"Sem nome")}</strong>
         <small>${escape(u.email||"E-mail indisponível")}</small>
       </div>
       <div class="legion-user-meta">
         <span class="legion-user-role ${isAdmin?"admin":""}">${isAdmin?"Administrador":"Aluno"}</span>
         ${!u.confirmed?'<span class="legion-user-role pending">E-mail pendente</span>':""}
         ${!u.active?'<span class="legion-user-role pending">Desativado</span>':""}
         ${u.invited_at&&!u.confirmed&&u.email?
           `<button type="button" class="legion-user-resend-button" data-id="${escape(u.id)}" data-email="${escape(u.email)}" ${resentRecently.has(u.id)?"disabled title='Reenvio solicitado recentemente'":""}>✉ Reenviar e-mail</button>`:""}
         <button type="button" class="legion-user-role-button ${isAdmin?"demote":""}" data-id="${escape(u.id)}" data-name="${escape(u.full_name||u.email||"usuário")}" data-role="${isAdmin?"student":"admin"}" ${canChange?"":"disabled"}>${text}</button>
         <button type="button" class="legion-user-access-button" data-id="${escape(u.id)}" data-name="${escape(u.full_name||u.email||"usuário")}">Dar / editar acessos</button>
         <button type="button" class="legion-user-delete-button" data-id="${escape(u.id)}" data-email="${escape(u.email||"")}" ${own?"disabled title='Não é possível excluir sua própria conta'":""}>Excluir usuário</button>
       </div>
     </article>`;
   }).join("");
   for(const button of list.querySelectorAll(".legion-user-role-button")){
     button.addEventListener("click",async()=>{
       if(busy||button.disabled)return;
       const role=button.dataset.role,id=button.dataset.id;
       const name=button.dataset.name;
       const prompt=role==="admin"
         ?'Conceder acesso total ao painel ADM para "'+name+'"?'
         :'Remover o acesso de administrador de "'+name+'"?';
       if(!confirm(prompt))return;
       toggleBusy(true);button.disabled=true;show("Atualizando permissões...");
       try{
         const result=await request({action:"set-role",user_id:id,role});
         await load(result.message);
       }catch(error){show(error.message,true);button.disabled=false}
       finally{toggleBusy(false)}
     });
   }
   for(const button of list.querySelectorAll(".legion-user-resend-button")){
     button.addEventListener("click",async()=>{
       if(busy||button.disabled)return;
       const email=button.dataset.email;
       const id=button.dataset.id;
       if(!confirm('Reenviar o e-mail de acesso para "'+email+'"?'))return;
       toggleBusy(true);
       button.disabled=true;
       show("Solicitando novo e-mail de acesso...");
       try{
         const result=await request({action:"resend-invite",user_id:id});
         resentRecently.add(id);
         await load(result.message);
       }catch(error){
         show(error.message,true);
         button.disabled=false;
       }finally{toggleBusy(false)}
     });
   }
   for(const button of list.querySelectorAll(".legion-user-access-button")){
     button.addEventListener("click",()=>{
       if(busy)return;
       if(typeof window.manageAccess!=="function"){
         show("Não foi possível abrir o gerenciador de acessos. Atualize a página.",true);
         return;
       }
       window.manageAccess(button.dataset.id).catch(error=>{
         show("Erro ao abrir acessos: "+(error?.message||"Tente novamente."),true);
       });
     });
   }
   for(const button of list.querySelectorAll(".legion-user-delete-button")){
     button.addEventListener("click",async()=>{
       if(busy||button.disabled)return;
       const id=button.dataset.id;
       const email=button.dataset.email;
       const agree=confirm(
         'Excluir DEFINITIVAMENTE a conta "'+email+'"?\\n\\n'+
         'Isso remove o acesso, o perfil, as matrículas e as mensagens do fórum. '+ 
         'Esta ação não pode ser desfeita.'
       );
       if(!agree)return;
       const typed=prompt('Para confirmar a exclusão definitiva de "'+email+'", digite EXCLUIR:');
       if(typed!=="EXCLUIR"){
         if(typed!==null)show("Exclusão cancelada: digite EXCLUIR exatamente.",true);
         return;
       }
       toggleBusy(true);
       button.disabled=true;
       show("Excluindo usuário e removendo seus acessos...");
       try{
         const result=await request({action:"delete-user",user_id:id,confirmation:"EXCLUIR"});
         await load(result.message);
       }catch(error){
         show(error.message,true);
         button.disabled=false;
       }finally{toggleBusy(false)}
     });
   }
   if(partial)show("A lista foi limitada aos 2.000 usuários mais recentes.");
 }
 async function load(message){
   show(message||"Carregando usuários...");
   try{
     const data=await request({action:"list"});
     const people=data.users||[];
     const administrators=people.filter(person=>person.role==="admin");
     const students=people.filter(person=>person.role==="student");
     studentCount.textContent="("+students.length+")";
     adminCount.textContent="("+administrators.length+")";
     // Alunos usam a lista detalhada existente: cursos, Telegram, ativação e exclusão.
     // Esta segunda lista mostra apenas administradores, sem repetir as contas.
     render(administrators,data.partial);
     if(typeof window.legionRefreshStudents==="function")await window.legionRefreshStudents();
     if(!data.partial)show(message||students.length+" aluno(s) e "+administrators.length+" administrador(es).");
   }catch(error){show(error.message,true)}
 }
 async function init(){
   const {data:{user},error:authError}=await client.auth.getUser();
   if(authError||!user)return;
   const {data:profile,error:profileError}=await client.from("profiles").select("role,active").eq("id",user.id).maybeSingle();
   if(profileError||profile?.role!=="admin"||profile.active!==true)return;
   selfId=user.id;
   section.hidden=false;
   await load();
 }
 form.addEventListener("submit",async event=>{
   event.preventDefault();if(busy)return;
   const values=new FormData(form);
   const name=String(values.get("name")||"").trim();
   const email=String(values.get("email")||"").trim();
   const role=String(values.get("role")||"student");
   if(name.length<2||!email||!["student","admin"].includes(role)){show("Preencha os dados do usuário.",true);return}
   if(role==="admin"&&!confirm('Enviar convite concedendo acesso de ADMINISTRADOR para "'+email+'"?'))return;
   toggleBusy(true);show("Enviando convite...");
   try{
     const result=await request({action:"invite",name,email,role});
     form.reset();
     await load(result.message);
   }catch(error){show(error.message,true)}
   finally{toggleBusy(false)}
 });
 window.legionPromoteStudent=async function(studentId,studentName){
   if(busy)return;
   if(!confirm('Conceder acesso total ao painel ADM para "'+studentName+'"?'))return;
   toggleBusy(true);show("Atualizando permissões...");
   try{
     const result=await request({action:"set-role",user_id:studentId,role:"admin"});
     await load(result.message);
     chooseTab("admin");
   }catch(error){show(error.message,true)}
   finally{toggleBusy(false)}
 };
 refresh.addEventListener("click",()=>{if(!busy)load()});
 init().catch(error=>show("Não foi possível carregar a área de usuários: "+error.message,true));
})();
