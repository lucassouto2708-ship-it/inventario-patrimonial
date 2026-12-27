/* Nuvem (Supabase): entrar, enviar e receber.
   O aparelho continua sendo a fonte de trabalho: tudo é salvo em banco.js primeiro e sincronizado depois.

   Controle gravado junto com os dados, na mesma transação ("sinc" em banco.js):
     meta              conta dona deste aparelho e até onde já foi lido do servidor
     b:<id>, i:<id>    como o bem/inventário estava na última sincronização: { fp, em }
     x:b:<id>, x:i:<id> excluído aqui, falta avisar a nuvem
     f:<impressão>     nome do arquivo de uma foto que já está na nuvem */
(function(){
  "use strict";
  var P = window.Plaqueta, toast = P.util.toast, cfg = P.config || {};
  var sb = null, app = null, S = {};
  var rodando = false, denovo = false, timer = null;
  var estado = { tipo:"local", texto:"" }, ouvintes = [];
  var SESSAO = "plaqueta-conta", BUCKET = "fotos", PAGINA = 500, JUNTOS = 4;

  /* ---------- Estado mostrado na tela ---------- */
  function mudarEstado(tipo, texto){
    // Sem conta, ou com o acesso encerrado, o app mostra a tela de entrada até o servidor aceitar de novo.
    if(S.meta && S.meta.barrado){ tipo="login"; texto=S.meta.barrado; }
    estado = { tipo:tipo, texto:texto, email:S.meta ? paraNome(S.meta.email) : "", admin:!!(S.meta && S.meta.admin), fechado:!S.meta || !!S.meta.barrado };
    ouvintes.forEach(function(f){ f(estado); });
  }
  function plural(n, um, varios){ return n + " " + (n===1 ? um : varios); }
  function mostrarParado(){
    if(!S.meta){ mudarEstado("local", "Só neste aparelho"); return; }
    var n = pendentes();
    if(!navigator.onLine) mudarEstado("offline", "Sem internet" + (n ? " · " + n + " para enviar" : ""));
    else if(n) mudarEstado("pendente", n + " para enviar");
    else mudarEstado("ok", "Salvo na nuvem");
  }

  /* ---------- Comparação ---------- */
  function fpInv(i){ return i.nome; }
  function fpBem(b){ return P.banco.impressao(b); }
  function mudouBem(b){ var x=S["b:"+b.id]; return !x || x.fp!==fpBem(b); }
  function mudouInv(i){ var x=S["i:"+i.id]; return !x || x.fp!==fpInv(i); }
  function achar(lista, id){ return lista.find(function(x){ return x.id===id; }); }
  // Todo aparelho novo cria um "Inventário 1" vazio; ele só vai para a nuvem se for usado.
  function padraoVazio(inv, bens){
    return inv.nome==="Inventário 1" && !S["i:"+inv.id] && !bens.some(function(b){ return b.inventarioId===inv.id; });
  }
  function pendentes(){
    var d=app.dados();
    return d.records.filter(mudouBem).length +
      d.inventarios.filter(function(i){ return mudouInv(i) && !padraoVazio(i, d.records); }).length +
      Object.keys(S).filter(function(k){ return k.indexOf("x:")===0 && S[k.slice(2)]; }).length;
  }

  // Aplica mudanças na tela e no aparelho; "sinc" entra na mesma gravação.
  function aplicar(m){
    return app.aplicar(m);
  }

  /* ---------- Fotos ---------- */
  function dataParaBlob(d){ return fetch(d).then(function(r){ return r.blob(); }); }
  function blobParaData(b){
    return new Promise(function(ok, erro){
      var r=new FileReader();
      r.onload=function(){ ok(r.result); };
      r.onerror=function(){ erro(r.error); };
      r.readAsDataURL(b);
    });
  }
  async function enviarFoto(src, sinc){
    var chave="f:"+P.banco.resumo(src);
    if(S[chave]) return S[chave].nome;
    if(sinc[chave]) return sinc[chave].nome;
    var blob=await dataParaBlob(src);
    // O nome é a impressão digital do conteúdo: a mesma foto nunca sobe duas vezes.
    var hash=await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    var ext={ "image/png":"png", "image/webp":"webp" }[blob.type]||"jpg";
    var nome=Array.from(new Uint8Array(hash)).map(function(b){ return b.toString(16).padStart(2,"0"); }).join("")+"."+ext;
    var r=await sb.storage.from(BUCKET).upload(S.meta.equipe+"/"+nome, blob, { contentType:blob.type, cacheControl:"31536000" });
    if(r.error && !/exist|duplicate/i.test(r.error.message) && String(r.error.statusCode)!=="409") throw r.error;
    sinc[chave]={ nome:nome };
    return nome;
  }
  async function baixarFoto(nome, cache, sinc){
    if(!/^[0-9a-f]{64}\.(jpg|png|webp)$/.test(nome)) throw new Error("foto inválida");
    if(!cache[nome]){
      var r=await sb.storage.from(BUCKET).download(S.meta.equipe+"/"+nome);
      if(r.error) throw r.error;
      cache[nome]=await blobParaData(r.data);
    }
    sinc["f:"+P.banco.resumo(cache[nome])]={ nome:nome };
    return cache[nome];
  }

  /* ---------- Conversão ---------- */
  function dataValida(d){ return isNaN(Date.parse(d)) ? new Date().toISOString() : d; }
  async function linhaDoBem(b, sinc){
    var fotos=[];
    for(var f of b.fotos||[]){
      fotos.push({ src:await enviarFoto(f.src, sinc), orig:await enviarFoto(f.orig||f.src, sinc), desc:f.desc||"", rot:f.rot||0, crop:f.crop||null });
    }
    return { equipe_id:S.meta.equipe, id:b.id, inventario_id:b.inventarioId, relatorio:b.relatorio||"", data:b.data||"", setor:b.setor||"",
      plaqueta:b.plaqueta||"", descricao:b.descricao||"", fotos:fotos, criado_em:dataValida(b.criadoEm), excluido:false };
  }
  async function bemDaLinha(l, local, sinc){
    // Se a foto já está neste aparelho, não baixa de novo.
    var cache={};
    ((local&&local.fotos)||[]).forEach(function(f){
      [f.src,f.orig].forEach(function(s){ var x=s&&S["f:"+P.banco.resumo(s)]; if(x) cache[x.nome]=s; });
    });
    var fotos=[];
    for(var f of l.fotos){
      fotos.push({ src:await baixarFoto(f.src,cache,sinc), orig:await baixarFoto(f.orig||f.src,cache,sinc), desc:String(f.desc||""), rot:[90,180,270].indexOf(f.rot)>=0?f.rot:0, crop:f.crop||null });
    }
    return { id:l.id, inventarioId:l.inventario_id, relatorio:l.relatorio, data:l.data, setor:l.setor, plaqueta:l.plaqueta,
      descricao:l.descricao, fotos:P.banco.normalizeFotos(fotos), criadoEm:l.criado_em };
  }
  function mesmoConteudo(a, l){
    var campos=["inventario_id","relatorio","data","setor","plaqueta","descricao"];
    function fotos(x){ return JSON.stringify(x.fotos.map(function(f){ var c=f.crop; return [f.src,f.orig,f.desc,f.rot,c&&[c.x,c.y,c.w,c.h]]; })); }
    return campos.every(function(c){ return a[c]===l[c]; }) && fotos(a)===fotos(l);
  }

  async function emParalelo(itens, fazer){
    var i=0;
    await Promise.all(Array.from({ length:Math.min(JUNTOS, itens.length) }, async function(){
      while(i<itens.length) await fazer(itens[i++]);
    }));
  }

  /* ---------- Receber ---------- */
  async function lerMudancas(tabela){
    var ultimo=S.meta["cursor_"+tabela], por={};
    // Volta um minuto: outra gravação pode ter terminado fora de ordem.
    if(ultimo) ultimo=new Date(Date.parse(ultimo)-60000).toISOString();
    for(;;){
      var q=sb.from(tabela).select("*").order("atualizado_em").limit(PAGINA);
      if(ultimo) q=q.gt("atualizado_em", ultimo);
      var r=await q;
      if(r.error) throw r.error;
      r.data.forEach(function(l){ por[l.id]=l; });
      if(r.data.length) ultimo=r.data[r.data.length-1].atualizado_em;
      if(r.data.length<PAGINA) break;
    }
    return { linhas:Object.values(por), cursor:ultimo };
  }

  async function receber(){
    // Bens antes de inventários: assim todo bem lido já encontra o inventário dele.
    var rb=await lerMudancas("bens"), ri=await lerMudancas("inventarios");
    var novasInv=ri.linhas.filter(function(l){ var x=S["i:"+l.id]; return !x || x.em!==l.atualizado_em; });
    var novosBens=rb.linhas.filter(function(l){ var x=S["b:"+l.id]; return !x || x.em!==l.atualizado_em; });
    var d=app.dados(), m={ inventarios:[], removerInventarios:[], removerBens:[], sinc:{} }, baixar=[], conflitos=0;

    novasInv.forEach(function(l){
      var local=achar(d.inventarios, l.id), base=S["i:"+l.id], k="i:"+l.id;
      var temBemNovo=d.records.some(function(b){ return b.inventarioId===l.id && mudouBem(b); });
      if(l.excluido){
        if(!local){ m.sinc[k]=null; m.sinc["x:"+k]=null; }
        else if(!base || mudouInv(local) || temBemNovo) m.sinc[k]={ fp:null, em:l.atualizado_em }; // usado aqui: volta para a nuvem
        else{ m.removerInventarios.push(l.id); m.sinc[k]=null; }
      }else if(!local || !base || !mudouInv(local)){
        var novo={ id:l.id, nome:l.nome, criadoEm:l.criado_em };
        m.inventarios.push(novo); m.sinc[k]={ fp:fpInv(novo), em:l.atualizado_em }; m.sinc["x:"+k]=null;
      }else m.sinc[k]={ fp:null, em:l.atualizado_em };
    });
    novosBens.forEach(function(l){
      var local=achar(d.records, l.id), base=S["b:"+l.id], k="b:"+l.id;
      if(l.excluido){
        if(!local){ m.sinc[k]=null; m.sinc["x:"+k]=null; }
        else if(mudouBem(local)) m.sinc[k]={ fp:null, em:l.atualizado_em };
        else{ m.removerBens.push(l.id); m.sinc[k]=null; }
      }else if(local && base && mudouBem(local)){
        conflitos++; m.sinc[k]={ fp:null, em:l.atualizado_em }; // vale o deste aparelho; o outro fica no histórico
      }else baixar.push(l);
    });
    // O "Inventário 1" vazio criado neste aparelho sai quando chegam os inventários da conta.
    if(m.inventarios.length || d.inventarios.length>1){
      d.inventarios.forEach(function(i){
        if(padraoVazio(i, d.records) && !m.inventarios.some(function(x){ return x.id===i.id; })) m.removerInventarios.push(i.id);
      });
    }
    if(Object.keys(m.sinc).length || m.removerInventarios.length) await aplicar(m);

    var feitos=0, falhas=0, lote={ bens:[], sinc:{} };
    async function descarregar(){
      var x=lote; lote={ bens:[], sinc:{} };
      if(Object.keys(x.sinc).length) await aplicar(x);
    }
    await emParalelo(baixar, async function(l){
      var sinc={}, k="b:"+l.id, local=achar(app.dados().records, l.id), antes=local?fpBem(local):null;
      try{
        if(!achar(app.dados().inventarios, l.inventario_id)) throw new Error("inventário ainda não chegou");
        if(local && !S[k] && mesmoConteudo(await linhaDoBem(local, sinc), l)){
          sinc[k]={ fp:antes, em:l.atualizado_em };
        }else{
          var bem=await bemDaLinha(l, local, sinc);
          var agora=achar(app.dados().records, l.id);
          if((agora?fpBem(agora):null)!==antes) return; // mexido enquanto baixava: fica para a próxima
          // Mesmo id com dados diferentes e sem histórico em comum (backup restaurado antes de entrar): mantém os dois.
          if(local && !S[k]) lote.bens.push(Object.assign({}, local, { id:P.util.uid() }));
          lote.bens.push(bem);
          sinc[k]={ fp:fpBem(bem), em:l.atualizado_em };
        }
        sinc["x:"+k]=null;
        Object.assign(lote.sinc, sinc);
      }catch(e){
        if(semRede(e) || semLogin(e)) throw e;
        falhas++; console.warn("Bem não recebido", l.id, e);
      }
      mudarEstado("trabalhando", "Recebendo "+(++feitos)+" de "+baixar.length);
      if(lote.bens.length>=10) await descarregar();
    });
    await descarregar();
    if(!falhas && (rb.cursor!==S.meta.cursor_bens || ri.cursor!==S.meta.cursor_inventarios)){
      await aplicar({ sinc:{ meta:Object.assign({}, S.meta, { cursor_bens:rb.cursor, cursor_inventarios:ri.cursor }) } });
    }
    if(conflitos) toast(plural(conflitos,"bem foi alterado","bens foram alterados")+" em dois aparelhos. Ficou a versão deste.", "warn");
    return falhas;
  }

  /* ---------- Enviar ---------- */
  async function enviar(){
    var falhas=0, feitos=0;
    async function excluidos(tipo, tabela, lista){
      for(var k of Object.keys(S).filter(function(k){ return k.indexOf("x:"+tipo+":")===0; })){
        var id=k.slice(4), base=tipo+":"+id, sinc={};
        sinc[k]=null;
        if(S[base] && !achar(lista(), id)){
          var r=await sb.from(tabela).update({ excluido:true }).eq("id", id).select("id");
          if(r.error) throw r.error;
          sinc[base]=null;
        }
        await aplicar({ sinc:sinc });
      }
    }
    async function gravar(tabela, linha, k, fp, sinc){
      var r=await sb.from(tabela).upsert(linha, { onConflict:"equipe_id,id" }).select("atualizado_em").single();
      if(r.error) throw r.error;
      sinc[k]={ fp:fp, em:r.data.atualizado_em };
      await aplicar({ sinc:sinc });
    }
    async function tentar(fazer){
      try{ await fazer(); }
      catch(e){
        if(semRede(e) || semLogin(e)) throw e;
        falhas++; console.warn("Não enviado", e);
      }
    }
    await excluidos("b", "bens", function(){ return app.dados().records; });
    await excluidos("i", "inventarios", function(){ return app.dados().inventarios; });

    var d=app.dados();
    for(let i of d.inventarios.filter(function(i){ return mudouInv(i) && !padraoVazio(i, d.records); })){
      await tentar(function(){
        return gravar("inventarios", { equipe_id:S.meta.equipe, id:i.id, nome:i.nome, criado_em:dataValida(i.criadoEm), excluido:false }, "i:"+i.id, fpInv(i), {});
      });
    }
    var bens=d.records.filter(mudouBem);
    await emParalelo(bens, async function(b){
      await tentar(async function(){
        var sinc={}, copia=Object.assign({}, b), fp=fpBem(copia);
        await gravar("bens", await linhaDoBem(copia, sinc), "b:"+b.id, fp, sinc);
      });
      mudarEstado("trabalhando", "Enviando "+(++feitos)+" de "+bens.length);
    });
    return falhas;
  }

  /* ---------- Ciclo ---------- */
  function semRede(e){ return !navigator.onLine || (e && e.name==="AuthRetryableFetchError") || /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(String(e && e.message || e)); }
  function semLogin(e){ return e && (e.status===401 || String(e.statusCode)==="401" || e.code==="PGRST301" || e.code==="PGRST303" || /jwt|sem sessão/i.test(e.message||"")); }

  async function sincronizar(){
    if(!sb || !S.meta) return;
    if(rodando){ denovo=true; return; }
    if(!navigator.onLine){ mostrarParado(); return; }
    rodando=true; clearTimeout(timer);
    mudarEstado("trabalhando", "Sincronizando");
    try{
      var g=await sb.auth.getSession(), s=g.data.session;
      if(g.error) throw g.error;
      if(!s) throw new Error("sem sessão");
      if(s.user.id!==S.meta.usuario) throw new Error("sem sessão");
      await conferirPerfil(s.user.id);
      var falhas=await receber();
      falhas+=await enviar();
      if(falhas) mudarEstado("erro", plural(falhas,"item","itens")+" com problema");
      else mostrarParado();
    }catch(e){
      if(semRede(e)) mudarEstado("offline", navigator.onLine ? "Nuvem fora do ar" : "Sem internet");
      else if(e.bloqueada || semLogin(e)){
        await aplicar({ sinc:{ meta:Object.assign({}, S.meta, { barrado:e.bloqueada ? "Acesso bloqueado" : "Entre de novo" }) } });
        mostrarParado();
      }
      else{ console.error(e); mudarEstado("erro", "Falha ao sincronizar"); }
    }finally{
      rodando=false;
      if(denovo){ denovo=false; agendar(300); }
    }
  }
  function agendar(ms){
    if(!sb || !S.meta) return;
    if(!rodando) mostrarParado();
    clearTimeout(timer);
    timer=setTimeout(sincronizar, ms==null?1500:ms);
  }

  /* ---------- Conta ---------- */
  // Dá para entrar só com um nome de usuário. O Supabase exige formato de e-mail, então o app completa com um
  // domínio reservado, que não existe: nada é enviado nem verificado.
  var DOMINIO="@usuario.invalid";
  function paraLogin(t){
    t=String(t||"").trim().toLowerCase();
    if(t.indexOf("@")>=0) return t;
    t=t.normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/\s+/g,".").replace(/[^a-z0-9._-]/g,"").replace(/^[.]+|[.]+$/g,"");
    return t ? t+DOMINIO : "";
  }
  function paraNome(e){ e=String(e||""); return e.slice(-DOMINIO.length)===DOMINIO ? e.slice(0,-DOMINIO.length) : e; }

  function lerPerfil(id){ return sb.from("perfis").select("equipe_id,papel,ativo").eq("id", id).maybeSingle(); }
  // Conta bloqueada não dá erro no banco, só devolve vazio; por isso é conferida a cada ciclo.
  async function conferirPerfil(id){
    var p=await lerPerfil(id);
    if(p.error) throw p.error;
    if(!p.data || !p.data.ativo){ var e=new Error("conta bloqueada"); e.bloqueada=true; throw e; }
    if(p.data.equipe_id!==S.meta.equipe) throw new Error("conta mudou de equipe: saia e entre de novo");
    var admin=p.data.papel==="admin";
    if(admin!==!!S.meta.admin || S.meta.barrado) await aplicar({ sinc:{ meta:Object.assign({}, S.meta, { admin:admin, barrado:"" }) } });
  }
  async function entrar(usuario, senha){
    var r=await sb.auth.signInWithPassword({ email:paraLogin(usuario), password:senha });
    if(r.error) throw new Error(semRede(r.error) ? "Sem conexão. Tente de novo quando houver internet."
      : /banned/i.test(r.error.message) ? "Este acesso está bloqueado. Fale com o administrador."
      : /invalid/i.test(r.error.message) ? "Usuário ou senha incorretos." : "Não foi possível entrar: "+r.error.message);
    async function desistir(msg){ await sb.auth.signOut({ scope:"local" }); if(msg) throw new Error(msg); return false; }

    var u=r.data.user, p=await lerPerfil(u.id);
    if(p.error) return desistir("Não foi possível abrir a conta. Tente de novo.");
    if(!p.data || !p.data.ativo) return desistir("Este acesso está bloqueado. Fale com o administrador.");
    if(S.meta && (S.meta.usuario!==u.id || S.meta.equipe!==p.data.equipe_id)){
      return desistir("Este aparelho guarda inventários da conta "+paraNome(S.meta.email)+". Entre com ela e use Sair antes de trocar.");
    }
    if(!S.meta){
      var n=app.dados().records.length;
      if(n && !confirm("Enviar para a conta "+paraNome(u.email)+" os "+n+" bem(ns) que já estão neste aparelho?")) return desistir();
      await aplicar({ sinc:{ meta:{ usuario:u.id, equipe:p.data.equipe_id, email:u.email, admin:p.data.papel==="admin" } } });
    }
    else if(S.meta.barrado) await aplicar({ sinc:{ meta:Object.assign({}, S.meta, { barrado:"" }) } });
    agendar(0);
    return true;
  }
  async function sair(){
    await sincronizar();
    var n=pendentes();
    if(!confirm(n ? "Atenção: "+n+" alteração(ões) ainda não foram enviadas e serão perdidas. Baixe o backup antes. Sair mesmo assim?"
      : "Sair da conta? Os inventários saem deste aparelho e continuam na nuvem.")) return;
    clearTimeout(timer);
    await P.banco.apagarTudo();
    await sb.auth.signOut({ scope:"local" });
    try{ localStorage.removeItem(SESSAO); }catch(e){} // sem internet, o signOut não apaga a sessão
    location.reload();
  }
  async function trocarSenha(nova){
    var r=await sb.auth.updateUser({ password:nova });
    if(r.error) throw new Error(/different/i.test(r.error.message) ? "A senha nova precisa ser diferente da atual."
      : /least|short|weak|characters/i.test(r.error.message) ? "Senha fraca. Use pelo menos 8 caracteres, com letras e números." : "Não foi possível trocar a senha.");
  }

  // Administração de contas: quem decide se pode é o servidor (supabase/functions/contas).
  async function contas(acao, dados){
    if(!navigator.onLine) throw new Error("Sem internet. As contas só podem ser alteradas com conexão.");
    var r=await sb.functions.invoke("contas", { body:Object.assign({ acao:acao }, dados) });
    if(!r.error) return r.data;
    var msg=null;
    try{ msg=(await r.error.context.json()).erro; }catch(e){}
    throw new Error(msg || "Não foi possível falar com o servidor. Tente de novo.");
  }

  function iniciar(a){
    app=a; S=a.sinc||{};
    if(!cfg.url || !window.supabase) return false;
    sb=window.supabase.createClient(cfg.url, cfg.chave, { auth:{ detectSessionInUrl:false, storageKey:SESSAO } });
    window.addEventListener("online", function(){ agendar(500); });
    window.addEventListener("offline", mostrarParado);
    document.addEventListener("visibilitychange", function(){ if(!document.hidden) agendar(300); });
    setInterval(function(){ if(!document.hidden) agendar(0); }, 60000);
    mostrarParado(); agendar(0);
    return true;
  }

  P.nuvem={ iniciar:iniciar, agendar:agendar, sincronizar:sincronizar, entrar:entrar, sair:sair, trocarSenha:trocarSenha, contas:contas, paraLogin:paraLogin, paraNome:paraNome,
    aoMudar:function(f){ ouvintes.push(f); f(estado); } };
})();
