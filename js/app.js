/* =========================================================
   Inventário Patrimonial — Tombamento de Bens (vanilla JS)
   ========================================================= */
(function(){
  "use strict";

  var P = window.Plaqueta, U = P.util;
  var $=U.$, uid=U.uid, toast=U.toast, escapeHtml=U.escapeHtml, fmtBR=U.fmtBR, fileStamp=U.fileStamp;
  var normalizeFotos=P.banco.normalizeFotos, generatePdf=P.relatorio.gerarPdf;

  var records = [];           // bens de todos os inventários
  var inventarios = [];       // {id, nome, criadoEm}
  var inventarioAtual = null; // id do inventário aberto
  var carregado = false;
  try{ inventarioAtual=localStorage.getItem("plaqueta-inventario"); }catch(e){}
  var editingId = null;
  var currentFotos = []; // {src, desc, rot}

  var fRelatorio=$("fRelatorio"), fData=$("fData"), fSetor=$("fSetor"), fPlaqueta=$("fPlaqueta"), fDescricao=$("fDescricao");
  var gallery=$("gallery");
  var recordList=$("recordList"), emptyState=$("emptyState"), recordCount=$("recordCount");
  var editBadge=$("editBadge");

  function acharInventario(id){ return inventarios.find(function(x){ return x.id===id; }); }
  function doInventario(id){
    id=id||inventarioAtual;
    return records.filter(function(r){ return r.inventarioId===id; });
  }

  function persist(){
    // Sem ter lido o banco, gravar apagaria o que está nele.
    if(!carregado){ toast("Os dados não foram abertos. Recarregue a página antes de salvar.", "error"); return; }
    P.banco.salvarTudo(records, inventarios).then(function(){ P.nuvem.agendar(); }).catch(function(){
      toast("Não foi possível salvar no banco local. Baixe o backup JSON.", "warn");
    });
  }

  /* ---------- Navegação e resumo do setor (só interface) ---------- */
  var grpSetor=$("grpSetor"), celular=window.matchMedia("(max-width: 899px)");
  function irPara(aba){
    document.body.dataset.aba=aba;
    document.querySelectorAll(".abas button").forEach(function(b){
      if(b.dataset.ir===aba) b.setAttribute("aria-current","page"); else b.removeAttribute("aria-current");
    });
    window.scrollTo(0,0);
  }
  document.querySelectorAll(".abas button").forEach(function(b){
    b.addEventListener("click", function(){ irPara(b.dataset.ir); });
  });
  function resumirSetor(){
    var partes=[fSetor.value.trim(), fData.value?fmtBR(fData.value):""].filter(Boolean);
    $("resumoSetor").textContent=partes.join("\n");
  }
  grpSetor.addEventListener("toggle", resumirSetor);

  /* ---------- Imagem: compressão e rotação ---------- */
  function compressImage(source, cb, falhou){
    var img=new Image();
    img.onload=function(){
      var MAX=1200;
      var w=img.naturalWidth, h=img.naturalHeight;
      var scale=Math.min(1, MAX/Math.max(w,h));
      var cw=Math.round(w*scale), ch=Math.round(h*scale);
      var canvas=document.createElement("canvas");
      canvas.width=cw; canvas.height=ch;
      var ctx=canvas.getContext("2d");
      ctx.fillStyle="#fff"; ctx.fillRect(0,0,cw,ch);
      ctx.drawImage(img,0,0,cw,ch);
      cb(canvas.toDataURL("image/jpeg",0.82));
      if(source instanceof Blob) URL.revokeObjectURL(img.src);
    };
    img.onerror=function(){ toast("Não foi possível ler a imagem.", "error"); if(falhou) falhou(); };
    img.src = source instanceof Blob ? URL.createObjectURL(source) : source;
  }

  /* ---------- Corte (crop) das fotos ---------- */
  var cropModal=$("cropModal"), cropWrap=$("cropWrap"), cropImg=$("cropImg"), cropSel=$("cropSel");
  var cropTarget=-1, drag=null, cropRect=null;

  function openCrop(idx){
    cropTarget=idx; cropRect=null;
    var f=currentFotos[idx]; if(!f) return;
    cropImg.src=f.orig||f.src;
    $("btnCropReset").disabled=!f.crop;
    cropSel.style.display="none";
    cropModal.classList.add("show");
  }
  function closeCrop(){ cropModal.classList.remove("show"); cropTarget=-1; drag=null; cropRect=null; }
  function relPoint(e){
    var r=cropWrap.getBoundingClientRect();
    return { x:(e.clientX-r.left)/r.width, y:(e.clientY-r.top)/r.height };
  }
  cropWrap.addEventListener("pointerdown", function(e){
    e.preventDefault();
    var p=relPoint(e);
    drag={sx:Math.max(0,Math.min(1,p.x)), sy:Math.max(0,Math.min(1,p.y))};
    cropRect={x:drag.sx,y:drag.sy,w:0,h:0};
    drawCropSel();
  });
  window.addEventListener("pointermove", function(e){
    if(!drag) return;
    var p=relPoint(e);
    cropRect={ x:Math.min(drag.sx,p.x), y:Math.min(drag.sy,p.y),
               w:Math.abs(p.x-drag.sx), h:Math.abs(p.y-drag.sy) };
    drawCropSel();
  });
  window.addEventListener("pointerup", function(){ drag=null; });
  function drawCropSel(){
    if(!cropRect || cropRect.w<0.01 || cropRect.h<0.01){ cropSel.style.display="none"; return; }
    var r=cropWrap.getBoundingClientRect();
    cropSel.style.display="block";
    cropSel.style.left=(cropRect.x*r.width)+"px";
    cropSel.style.top=(cropRect.y*r.height)+"px";
    cropSel.style.width=(cropRect.w*r.width)+"px";
    cropSel.style.height=(cropRect.h*r.height)+"px";
  }
  $("btnCropCancel").addEventListener("click", closeCrop);
  cropModal.addEventListener("click", function(e){ if(e.target===cropModal) closeCrop(); });
  $("btnCropReset").addEventListener("click", function(){
    var f=currentFotos[cropTarget];
    if(f && f.orig){ f.src=f.orig; f.crop=null; closeCrop(); renderGallery(); toast("Imagem restaurada ao original."); }
  });
  $("btnCropApply").addEventListener("click", function(){
    var f=currentFotos[cropTarget];
    if(!f) return;
    if(!cropRect || cropRect.w<0.04 || cropRect.h<0.04){ toast("Arraste uma área maior para o corte.","warn"); return; }
    var c={ x:Math.max(0,cropRect.x), y:Math.max(0,cropRect.y),
            w:Math.min(cropRect.w,1-cropRect.x), h:Math.min(cropRect.h,1-cropRect.y) };
    var img=new Image();
    img.onload=function(){
      var sx=img.naturalWidth*c.x, sy=img.naturalHeight*c.y;
      var sw=img.naturalWidth*c.w, sh=img.naturalHeight*c.h;
      var canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(sw)); canvas.height=Math.max(1,Math.round(sh));
      canvas.getContext("2d").drawImage(img,sx,sy,sw,sh,0,0,canvas.width,canvas.height);
      f.orig=f.orig||f.src;
      f.src=canvas.toDataURL("image/jpeg",0.86);
      f.crop=c;
      closeCrop(); renderGallery(); toast("Foto cortada.");
    };
    img.onerror=function(){ toast("Não foi possível cortar esta imagem.","error"); };
    img.src=f.orig||f.src;
  });

  /* ---------- Galeria ---------- */
  var icRotate='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.6-6.3M21 4v5h-5"/></svg>';
  var icCrop='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14"/></svg>';
  var icDel='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  function renderGallery(){
    gallery.innerHTML="";
    $("btnLimparFotos").hidden=!currentFotos.length;
    if(!currentFotos.length){
      var empty=document.createElement("div");
      empty.className="g-empty";
      empty.innerHTML='<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M21 16l-5-5-9 9"/></svg>Nenhuma foto ainda. Você pode anexar mais de uma.';
      gallery.appendChild(empty);
      return;
    }
    currentFotos.forEach(function(f, idx){
      var item=document.createElement("div");
      item.className="g-item";

      var ph=document.createElement("div");
      ph.className="g-photo";
      var im=document.createElement("img");
      im.src=f.src; im.alt="Foto "+(idx+1);
      im.style.transform="rotate("+(f.rot||0)+"deg)"+((f.rot||0)%180?" scale(.75)":"");
      ph.appendChild(im);

      var tools=document.createElement("div");
      tools.className="g-tools";
      var btnRot=document.createElement("button");
      btnRot.type="button"; btnRot.className="g-btn"; btnRot.title="Girar 90°"; btnRot.innerHTML=icRotate+"Girar"; btnRot.setAttribute("aria-label","Girar foto "+(idx+1));
      btnRot.addEventListener("click", function(){
        f.rot=((f.rot||0)+90)%360;
        renderGallery();
      });
      var btnCrop=document.createElement("button");
      btnCrop.type="button"; btnCrop.className="g-btn crop"; btnCrop.title="Cortar foto"; btnCrop.innerHTML=icCrop+"Cortar"; btnCrop.setAttribute("aria-label","Cortar foto "+(idx+1));
      btnCrop.addEventListener("click", function(){ openCrop(idx); });
      var btnDel=document.createElement("button");
      btnDel.type="button"; btnDel.className="g-btn del"; btnDel.title="Remover esta foto"; btnDel.innerHTML=icDel; btnDel.setAttribute("aria-label","Remover foto "+(idx+1));
      btnDel.addEventListener("click", function(){
        currentFotos.splice(idx,1);
        renderGallery();
      });
      tools.appendChild(btnRot); tools.appendChild(btnCrop); tools.appendChild(btnDel);

      var cap=document.createElement("div");
      cap.className="g-caption";
      cap.textContent="Foto "+(idx+1);

      var ta=document.createElement("textarea");
      ta.className="g-desc"; ta.rows=2;
      ta.placeholder="Descrição desta foto (opcional)";
      ta.value=f.desc||"";
      ta.addEventListener("input", function(){ f.desc=ta.value; });

      ta.setAttribute("aria-label","Descrição da foto "+(idx+1));
      item.appendChild(cap); item.appendChild(ph); item.appendChild(tools); item.appendChild(ta);
      gallery.appendChild(item);
    });
  }

  function addFoto(dataURL){
    currentFotos.push({ src:dataURL, orig:dataURL, desc:"", rot:0, crop:null });
    renderGallery();
  }

  function syncFotoDescriptions(){
    gallery.querySelectorAll(".g-desc").forEach(function(ta, idx){
      if(currentFotos[idx]) currentFotos[idx].desc=ta.value;
    });
  }

  /* ---------- Formulário ---------- */
  function readForm(){
    return {
      relatorio: fRelatorio.value.trim(),
      data: fData.value.trim(),
      setor: fSetor.value.trim(),
      plaqueta: fPlaqueta.value.trim(),
      descricao: fDescricao.value.trim()
    };
  }
  // Leitor de tela acompanha o destaque vermelho.
  function marcarErros(){
    ["f-data","f-setor","f-plaqueta","f-desc"].forEach(function(id){
      var campo=$(id).querySelector("input,textarea"), ruim=$(id).classList.contains("invalid");
      campo.setAttribute("aria-invalid", ruim);
      if(ruim) campo.setAttribute("aria-describedby", id+"-erro"); else campo.removeAttribute("aria-describedby");
    });
  }
  ["f-data","f-setor","f-plaqueta","f-desc"].forEach(function(id){
    $(id).addEventListener("input", function(e){
      if(e.target.value.trim()){ $(id).classList.remove("invalid"); marcarErros(); }
    });
  });
  function validate(v){
    var bad=[];
    if(!v.data) bad.push("f-data");
    if(!v.setor) bad.push("f-setor");
    if(!v.plaqueta) bad.push("f-plaqueta");
    if(!v.descricao) bad.push("f-desc");
    ["f-data","f-setor","f-plaqueta","f-desc"].forEach(function(id){ $(id).classList.remove("invalid"); });
    bad.forEach(function(id){ $(id).classList.add("invalid"); });
    marcarErros();
    if(bad.length){
      if(bad[0]==="f-data"||bad[0]==="f-setor") grpSetor.open=true;
      $(bad[0]).querySelector("input,textarea").focus();
    }
    return bad;
  }

  // Mantém nome do relatório, setor e data entre bens; só mudam quando o usuário edita.
  function clearForNext(){
    fPlaqueta.value=""; fDescricao.value="";
    currentFotos=[]; renderGallery();
    editingId=null;
    editBadge.classList.remove("show");
    ["f-data","f-setor","f-plaqueta","f-desc"].forEach(function(id){ $(id).classList.remove("invalid"); });
  }
  function clearAll(){
    fRelatorio.value=""; fData.value=""; fSetor.value=""; fPlaqueta.value=""; fDescricao.value="";
    currentFotos=[]; renderGallery();
    editingId=null;
    editBadge.classList.remove("show");
    ["f-data","f-setor","f-plaqueta","f-desc"].forEach(function(id){ $(id).classList.remove("invalid"); });
  }

  /* ---------- Lista de bens ---------- */
  function render(){
    recordList.innerHTML="";
    var lista=doInventario();
    recordCount.textContent=lista.length+(lista.length===1?" bem":" bens");
    $("abaContador").textContent=lista.length||"";
    emptyState.style.display = lista.length ? "none" : "block";

    lista.forEach(function(r){
      var li=document.createElement("li");
      li.className="record-item";

      var thumb=document.createElement("div");
      thumb.className="record-thumb";
      var fotos=r.fotos||[];
      if(fotos.length){
        var im=document.createElement("img");
        im.src=fotos[0].src; im.alt="Foto de "+(r.plaqueta||"bem sem plaqueta");
        im.style.transform="rotate("+(fotos[0].rot||0)+"deg)";
        thumb.appendChild(im);
        if(fotos.length>1){
          var badge=document.createElement("span");
          badge.className="r-badge"; badge.textContent=fotos.length+" fotos";
          thumb.appendChild(badge);
        }
      }else{
        thumb.innerHTML='<span class="ph"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M21 16l-5-5-9 9"/></svg></span>';
      }

      var info=document.createElement("div");
      info.className="record-info";
      info.innerHTML=
        '<div class="r-top">'+
          '<span class="r-plaq">Nº '+escapeHtml(r.plaqueta||"Sem plaqueta")+'</span>'+
          '<span class="r-setor">'+escapeHtml(r.setor||"")+'</span>'+
          '<span class="r-date">'+fmtBR(r.data)+'</span>'+
        '</div>'+
        '<div class="r-desc">'+escapeHtml(r.descricao||"")+'</div>';

      var actions=document.createElement("div");
      actions.className="record-actions";
      function act(label, icon, cls, handler){
        var b=document.createElement("button");
        b.type="button"; b.className="icon-btn"+(cls?" "+cls:"");
        b.innerHTML=icon+label;
        b.setAttribute("aria-label", label+" bem Nº "+(r.plaqueta||"?"));
        b.addEventListener("click", handler);
        actions.appendChild(b);
      }
      var icPdf='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>';
      var icEdit='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17v3z"/></svg>';
      var icDel='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V5h6v2m-8 0l1 13h8l1-13"/></svg>';

      act("PDF", icPdf, "", function(){ generatePdf([r]); });
      act("Editar", icEdit, "", function(){ editRecord(r.id); });
      act("Excluir", icDel, "danger", function(){
        if(confirm("Excluir o bem Nº "+(r.plaqueta||"?")+"?")){
          records=records.filter(function(x){ return x.id!==r.id; });
          persist(); render();
          if(editingId===r.id) clearForNext();
          toast("Bem excluído.");
        }
      });

      li.appendChild(thumb); li.appendChild(info); li.appendChild(actions);
      recordList.appendChild(li);
    });
  }

  function editRecord(id){
    var r=records.find(function(x){ return x.id===id; });
    if(!r) return;
    editingId=id;
    fRelatorio.value=r.relatorio||"";
    fData.value=r.data||"";
    fSetor.value=r.setor||"";
    fPlaqueta.value=r.plaqueta||"";
    fDescricao.value=r.descricao||"";
    currentFotos=(r.fotos||[]).map(function(f){ return { src:f.src, orig:f.orig||f.src, desc:f.desc||"", rot:f.rot||0, crop:f.crop||null }; });
    renderGallery();
    editBadge.classList.add("show");
    grpSetor.open=true;
    irPara("cadastro");
  }

  /* ---------- Salvar ---------- */
  $("btnSalvar").addEventListener("click", function(){
    syncFotoDescriptions();
    var v=readForm();
    var bad=validate(v);
    if(bad.length){ toast("Preencha os campos obrigatórios destacados em vermelho.", "error"); return; }
    if(!currentFotos.length){
      if(!confirm("Este bem ficará sem foto. Deseja salvar mesmo assim?")) return;
    }
    var fotosOut=currentFotos.map(function(f){ return {src:f.src,orig:f.orig||f.src,desc:f.desc||"",rot:f.rot||0,crop:f.crop||null}; });
    // Se o bem foi excluído em outro aparelho durante a edição, salva como novo em vez de perder.
    var r=editingId && records.find(function(x){ return x.id===editingId; });
    if(r){
      r.relatorio=v.relatorio; r.data=v.data; r.setor=v.setor; r.plaqueta=v.plaqueta;
      r.descricao=v.descricao; r.fotos=fotosOut;
      toast("Registro atualizado.");
    }else{
      records.push({
        id:uid(), inventarioId:inventarioAtual, relatorio:v.relatorio, data:v.data, setor:v.setor,
        plaqueta:v.plaqueta, descricao:v.descricao, fotos:fotosOut,
        criadoEm:new Date().toISOString()
      });
      toast("Bem salvo.");
    }
    persist(); render(); clearForNext();
    // No celular, recolhe o setor (que se mantém) para o próximo bem já começar pelas fotos.
    if(celular.matches){ grpSetor.open=false; window.scrollTo(0,0); }
  });

  $("btnCancelEdit").addEventListener("click", clearForNext);
  $("btnLimparTudo").addEventListener("click", function(){
    var temConteudo = fRelatorio.value || fData.value || fSetor.value || fPlaqueta.value || fDescricao.value || currentFotos.length;
    if(!temConteudo){ toast("A página já está vazia."); return; }
    if(!confirm("Limpar esta página (nome do relatório, data, setor, plaqueta, descrição e fotos) para começar outro setor? Os bens já salvos na lista continuam guardados.")) return;
    clearAll();
    grpSetor.open=true; window.scrollTo(0,0);
    toast("Página limpa. Agora é só preencher o novo setor.");
  });

  /* ---------- Fotos: arquivo (múltiplos) ---------- */
  $("btnUploadFoto").addEventListener("click", function(){ $("fileFoto").click(); });
  $("fileFoto").addEventListener("change", function(e){
    var files=Array.prototype.slice.call(e.target.files||[]);
    // Uma de cada vez, para entrarem na ordem escolhida.
    files.reduce(function(antes, file){
      return antes.then(function(){
        return new Promise(function(ok){ compressImage(file, function(d){ addFoto(d); ok(); }, ok); });
      });
    }, Promise.resolve());
    e.target.value="";
  });

  $("btnLimparFotos").addEventListener("click", function(){
    if(!currentFotos.length){ toast("Não há fotos para limpar."); return; }
    if(!confirm("Remover todas as fotos deste bem? Os campos preenchidos (setor, data, plaqueta e descrição) serão mantidos.")) return;
    currentFotos=[];
    renderGallery();
    toast("Fotos removidas. Agora é só anexar as novas.");
  });

  /* ---------- Câmera ao vivo ---------- */
  var camStream=null;
  var camModal=$("camModal"), camVideo=$("camVideo");

  async function openCamera(){
    if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){
      toast("Câmera não disponível neste navegador. Use “Carregar fotos”.", "error");
      return;
    }
    try{
      var timeout = new Promise(function(_, reject){ setTimeout(function(){ reject(new Error("timeout")); }, 8000); });
      camStream = await Promise.race([
        navigator.mediaDevices.getUserMedia({ video:{ facingMode:"environment" }, audio:false }),
        timeout
      ]);
      camVideo.srcObject=camStream;
      camModal.classList.add("show");
    }catch(err){
      toast("Não foi possível acessar a câmera. Você também pode usar “Carregar fotos”.", "error");
    }
  }
  function closeCamera(){
    if(camStream){ camStream.getTracks().forEach(function(t){ t.stop(); }); camStream=null; }
    camVideo.srcObject=null;
    camModal.classList.remove("show");
  }
  $("btnCamera").addEventListener("click", openCamera);
  $("btnCancelCam").addEventListener("click", closeCamera);
  camModal.addEventListener("click", function(e){ if(e.target===camModal) closeCamera(); });
  $("btnCapturar").addEventListener("click", function(){
    if(!camStream) return;
    var vw=camVideo.videoWidth, vh=camVideo.videoHeight;
    if(!vw||!vh){ toast("Câmera ainda inicializando, tente novamente.", "warn"); return; }
    var canvas=document.createElement("canvas");
    canvas.width=vw; canvas.height=vh;
    canvas.getContext("2d").drawImage(camVideo,0,0,vw,vh);
    compressImage(canvas.toDataURL("image/jpeg",0.85), function(dataURL){
      addFoto(dataURL);
      toast("Foto adicionada. Capture mais uma ou clique em Concluir.");
    });
  });

  $("btnPdf").addEventListener("click", function(){
    syncFotoDescriptions();
    var v=readForm();
    var bad=validate(v);
    if(bad.length){ toast("Preencha os campos obrigatórios antes de gerar o PDF.", "error"); return; }
    var current={
      id:"corrente", relatorio:v.relatorio, data:v.data, setor:v.setor,
      plaqueta:v.plaqueta, descricao:v.descricao,
      fotos:currentFotos.map(function(f){ return {src:f.src,orig:f.orig||f.src,desc:f.desc||"",rot:f.rot||0,crop:f.crop||null}; })
    };
    generatePdf([current]);
  });

  $("btnPdfAll").addEventListener("click", function(){
    var lista=doInventario();
    if(!lista.length){ toast("Não há bens salvos para gerar o relatório.", "warn"); return; }
    generatePdf(lista);
  });

  $("btnLimparRegistros").addEventListener("click", function(){
    var lista=doInventario();
    if(!lista.length){ toast("Não há bens salvos para limpar."); return; }
    if(!confirm("Apagar TODOS os "+lista.length+" bens salvos de \""+acharInventario(inventarioAtual).nome+"\"? Se ainda precisar deles, baixe antes o backup (JSON). Essa ação não pode ser desfeita.")) return;
    records=records.filter(function(r){ return r.inventarioId!==inventarioAtual; });
    persist(); render();
    if(editingId){ editingId=null; editBadge.classList.remove("show"); }
    toast("Lista de bens salvos esvaziada.");
  });

  /* ---------- Inventários (um por câmara, prefeitura ou levantamento) ---------- */
  var dlgInv=$("dlgInv"), renomeando=null;

  function novoInventario(nome){
    return { id:uid(), nome:nome, criadoEm:new Date().toISOString() };
  }
  // Garante ao menos um inventário e que todo bem pertença a um deles (dados de versões anteriores).
  function arrumarInventarios(){
    var mudou=false;
    if(!inventarios.length){
      var antigo=records.find(function(r){ return r.relatorio; });
      inventarios.push(novoInventario(antigo?antigo.relatorio:"Inventário 1")); mudou=true;
    }
    records.forEach(function(r){
      if(!acharInventario(r.inventarioId)){ r.inventarioId=inventarios[0].id; mudou=true; }
    });
    if(!acharInventario(inventarioAtual)) inventarioAtual=inventarios[0].id;
    return mudou;
  }
  function mostrarInventarioAtual(){
    $("invNome").textContent=acharInventario(inventarioAtual).nome;
    try{ localStorage.setItem("plaqueta-inventario", inventarioAtual); }catch(e){}
  }
  function podeTrocar(){
    var rascunho=editingId || fPlaqueta.value || fDescricao.value || currentFotos.length;
    return !rascunho || confirm("O bem que está na tela ainda não foi salvo. Sair deste inventário mesmo assim?");
  }
  function abrirInventario(id){
    inventarioAtual=id;
    clearAll();
    // Repete o que foi usado por último neste inventário; se for novo, usa o nome dele no relatório.
    var ultimo=doInventario().slice(-1)[0];
    fRelatorio.value=ultimo?ultimo.relatorio:acharInventario(id).nome;
    grpSetor.open=true;
    mostrarInventarioAtual(); render();
  }

  function formInventario(inv){
    renomeando=inv?inv.id:null;
    $("invRotulo").textContent=inv?"Novo nome":"Novo inventário";
    $("invSalvar").textContent=inv?"Salvar nome":"Criar";
    $("invCampo").value=inv?inv.nome:"";
    $("invCampo").removeAttribute("aria-invalid");
    if(inv) $("invCampo").focus();
  }
  function botaoLista(rotulo, icone, nome, cls, acao){
    var b=document.createElement("button");
    b.type="button"; b.className="inv-acao "+cls; b.title=rotulo;
    b.setAttribute("aria-label", rotulo+" "+nome);
    b.innerHTML='<svg class="ic" aria-hidden="true"><use href="#'+icone+'"/></svg>';
    b.addEventListener("click", acao);
    return b;
  }
  function renderInventarios(){
    var ul=$("invLista");
    ul.innerHTML="";
    inventarios.forEach(function(inv){
      var n=doInventario(inv.id).length;
      var li=document.createElement("li");
      var abrir=document.createElement("button");
      abrir.type="button"; abrir.className="inv-abrir";
      if(inv.id===inventarioAtual) abrir.setAttribute("aria-current","true");
      var nome=document.createElement("b"); nome.textContent=inv.nome;
      var info=document.createElement("span");
      info.textContent=n+(n===1?" bem":" bens")+(inv.id===inventarioAtual?" · aberto":"");
      abrir.appendChild(nome); abrir.appendChild(info);
      abrir.addEventListener("click", function(){
        if(inv.id!==inventarioAtual){
          if(!podeTrocar()) return;
          abrirInventario(inv.id);
        }
        dlgInv.close();
      });
      li.appendChild(abrir);
      li.appendChild(botaoLista("Renomear","i-editar",inv.nome,"",function(){ formInventario(inv); }));
      li.appendChild(botaoLista("Excluir","i-lixo",inv.nome,"perigo",function(){ excluirInventario(inv, n); }));
      ul.appendChild(li);
    });
  }
  function excluirInventario(inv, n){
    if(!confirm("Excluir o inventário \""+inv.nome+"\""+(n?" e os "+n+" bem(ns) dele? Se ainda precisar, baixe antes o backup.":"?")+" Essa ação não pode ser desfeita.")) return;
    var eraAtual=inv.id===inventarioAtual;
    records=records.filter(function(r){ return r.inventarioId!==inv.id; });
    inventarios=inventarios.filter(function(x){ return x.id!==inv.id; });
    arrumarInventarios();
    if(eraAtual) abrirInventario(inventarioAtual);
    persist(); renderInventarios(); formInventario(null);
  }
  $("btnInv").addEventListener("click", function(){
    formInventario(null); renderInventarios(); dlgInv.showModal();
  });
  $("invFechar").addEventListener("click", function(){ dlgInv.close(); });
  // Safari ainda não fecha com toque fora (closedby).
  function fecharFora(dlg){
    if("closedBy" in HTMLDialogElement.prototype) return;
    dlg.addEventListener("click", function(e){
      if(e.target!==dlg) return;
      var r=dlg.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) dlg.close();
    });
  }
  fecharFora(dlgInv);
  $("invForm").addEventListener("submit", function(e){
    e.preventDefault();
    var nome=$("invCampo").value.trim();
    if(!nome){ $("invCampo").setAttribute("aria-invalid","true"); $("invCampo").focus(); return; }
    if(renomeando){
      acharInventario(renomeando).nome=nome;
      persist(); mostrarInventarioAtual(); renderInventarios(); formInventario(null);
      return;
    }
    if(!podeTrocar()) return;
    var inv=novoInventario(nome);
    inventarios.push(inv);
    abrirInventario(inv.id); persist(); irPara("cadastro"); dlgInv.close();
    toast("Inventário criado. Os próximos bens entram nele.");
  });

  /* ---------- Backup: exportar / restaurar ---------- */
  function baixarBackup(lista, invs, nome){
    if(!lista.length){ toast("Não há bens para backup.", "warn"); return; }
    var payload={ app:"inventario-tombamento", versao:4, exportadoEm:new Date().toISOString(), inventarios:invs, records:lista };
    var blob=new Blob([JSON.stringify(payload,null,2)], {type:"application/json"});
    var a=document.createElement("a");
    a.href=URL.createObjectURL(blob);
    a.download="backup-"+nome+"-"+fileStamp()+".json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function(){ URL.revokeObjectURL(a.href); }, 1500);
    toast("Backup JSON baixado ("+lista.length+" bem(ns)).");
  }
  $("btnBackup").addEventListener("click", function(){
    var inv=acharInventario(inventarioAtual);
    var nome=inv.nome.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");
    baixarBackup(doInventario(), [inv], nome||"inventario");
  });
  $("btnBackupTodos").addEventListener("click", function(){ baixarBackup(records, inventarios, "todos-inventarios"); });

  function lerBens(arr){
    return arr.filter(function(x){
      return x && typeof x==="object" && (x.plaqueta||x.setor||x.descricao);
    }).map(function(x){
      return {
        id: x.id || uid(),
        inventarioId: x.inventarioId || "",
        relatorio: x.relatorio || "",
        data: x.data || "",
        setor: x.setor || "",
        plaqueta: x.plaqueta || "",
        descricao: x.descricao || "",
        fotos: normalizeFotos(Array.isArray(x.fotos)?x.fotos:(x.foto?[x.foto]:[])),
        criadoEm: x.criadoEm || new Date().toISOString()
      };
    });
  }
  // Troca os bens de um inventário. Se um id já for de outro inventário, gera um novo para não sobrescrever.
  function trocarBens(invId, bens){
    records=records.filter(function(r){ return r.inventarioId!==invId; });
    var usados={};
    records.forEach(function(r){ usados[r.id]=true; });
    bens.forEach(function(b){
      if(usados[b.id]) b.id=uid();
      usados[b.id]=true;
      b.inventarioId=invId;
      records.push(b);
    });
  }
  function restaurar(data){
    var arr = Array.isArray(data) ? data : (Array.isArray(data.records)?data.records:null);
    if(!arr) throw new Error("formato");
    var valid=lerBens(arr);
    if(!valid.length) throw new Error("vazio");
    var invs=(Array.isArray(data.inventarios)?data.inventarios:[]).filter(function(x){ return x && x.id && x.nome; })
      .map(function(x){ return { id:String(x.id), nome:String(x.nome), criadoEm:x.criadoEm||new Date().toISOString() }; });
    var primeiro=null, total=0;

    if(!invs.length){
      // Backup antigo, sem inventários: entra no que está aberto, como sempre foi.
      var atuais=doInventario().length;
      if(atuais && !confirm("O backup contém "+valid.length+" bem(ns). Substituir os "+atuais+" atuais de \""+acharInventario(inventarioAtual).nome+"\"?")){
        toast("Restauração cancelada."); return;
      }
      trocarBens(inventarioAtual, valid);
      primeiro=inventarioAtual; total=valid.length;
    }else{
      invs.forEach(function(inv, i){
        var bens=valid.filter(function(b){
          return b.inventarioId===inv.id || (i===0 && !invs.some(function(x){ return x.id===b.inventarioId; }));
        });
        var ja=acharInventario(inv.id), n=ja?doInventario(inv.id).length:0;
        if(n && !confirm("O inventário \""+ja.nome+"\" já está neste aparelho com "+n+" bem(ns). Substituir pelos "+bens.length+" do backup?")) return;
        if(ja) ja.nome=inv.nome; else inventarios.push(inv);
        trocarBens(inv.id, bens);
        primeiro=primeiro||inv.id; total+=bens.length;
      });
      if(!primeiro){ toast("Restauração cancelada."); return; }
    }
    abrirInventario(primeiro); persist();
    toast("Backup restaurado: "+total+" bem(ns).");
  }

  $("btnRestore").addEventListener("click", function(){
    if(podeTrocar()) $("fileRestore").click();
  });
  $("fileRestore").addEventListener("change", function(e){
    var file=e.target.files && e.target.files[0];
    if(!file) return;
    var reader=new FileReader();
    reader.onload=function(){
      try{ restaurar(JSON.parse(reader.result)); }
      catch(err){ toast("Arquivo inválido. Escolha um backup JSON gerado por este sistema.", "error"); }
      e.target.value="";
    };
    reader.readAsText(file);
  });

  /* ---------- Instalar como aplicativo ---------- */
  var pedidoInstalar=null;
  var instalado=window.matchMedia("(display-mode: standalone)").matches || navigator.standalone===true;
  var ehIOS=/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform==="MacIntel" && navigator.maxTouchPoints>1);
  function mostrarInstalar(){
    var pode=!instalado && (pedidoInstalar || ehIOS), dispensado=false;
    try{ dispensado=localStorage.getItem("plaqueta-instalar")==="nao"; }catch(e){}
    $("avisoInstalar").hidden=!pode || dispensado;
    $("cartaoInstalar").hidden=!pode;
    document.querySelectorAll(".btn-instalar").forEach(function(b){ b.hidden=!pedidoInstalar; });
    document.querySelectorAll(".dica-ios").forEach(function(d){ d.hidden=!!pedidoInstalar; });
  }
  window.addEventListener("beforeinstallprompt", function(e){ e.preventDefault(); pedidoInstalar=e; mostrarInstalar(); });
  window.addEventListener("appinstalled", function(){ instalado=true; pedidoInstalar=null; mostrarInstalar(); });
  document.querySelectorAll(".btn-instalar").forEach(function(b){
    b.addEventListener("click", function(){
      if(!pedidoInstalar) return;
      pedidoInstalar.prompt(); // cada pedido só pode ser usado uma vez
      pedidoInstalar=null; mostrarInstalar();
    });
  });
  $("btnDispensar").addEventListener("click", function(){
    try{ localStorage.setItem("plaqueta-instalar","nao"); }catch(e){}
    $("avisoInstalar").hidden=true;
  });
  mostrarInstalar();
  // Instalado: pede ao navegador para não apagar os inventários quando faltar espaço.
  if(instalado && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function(){});

  /* ---------- Init ---------- */
  window.__app={
    getRecords:function(){ return records; },
    getInventarios:function(){ return inventarios; },
    resetBanco:function(){ records=[]; return P.banco.salvarTudo([], inventarios).then(function(){ render(); }); }
  };
  P.banco.carregar().then(function(d){
    records=d.records; inventarios=d.inventarios; carregado=true;
    inventarios.sort(function(a,b){ return a.criadoEm<b.criadoEm?-1:1; });
    if(arrumarInventarios() && records.length) persist();
    return d.sinc;
  }).catch(function(){
    arrumarInventarios();
    toast("Não foi possível abrir os dados salvos. Recarregue a página.", "error");
  }).then(function(sinc){
    mostrarInventarioAtual(); render(); renderGallery();
    if(!sinc) return; // banco não abriu: fica na entrada, com o aviso de recarregar
    // Sem nuvem configurada, o app abre direto, só no aparelho.
    if(P.nuvem.iniciar({ sinc:sinc, dados:dados, aplicar:aplicarDaNuvem })) ligarConta(); else abrirApp(true);
  });

  /* ---------- Nuvem ---------- */
  function dados(){ return { records:records, inventarios:inventarios }; }
  // Recebe o que veio da nuvem sem mexer no bem que está sendo preenchido.
  function aplicarDaNuvem(m){
    var bens=m.bens||[], invs=m.inventarios||[], tiraB=m.removerBens||[], tiraI=m.removerInventarios||[];
    if(bens.length || invs.length || tiraB.length || tiraI.length){
      var rascunho=editingId || fPlaqueta.value || fDescricao.value || currentFotos.length;
      if(rascunho) tiraI=tiraI.filter(function(id){ return id!==inventarioAtual; });
      var some=tiraI.indexOf(inventarioAtual)>=0;
      function trocar(lista, novos, tirar){
        var fora={};
        novos.forEach(function(x){ fora[x.id]=true; }); tirar.forEach(function(id){ fora[id]=true; });
        return lista.filter(function(x){ return !fora[x.id]; }).concat(novos);
      }
      records=trocar(records, bens, tiraB).sort(function(a,b){ return a.id<b.id?-1:a.id>b.id?1:0; });
      inventarios=trocar(inventarios, invs, tiraI).sort(function(a,b){ return Date.parse(a.criadoEm)-Date.parse(b.criadoEm); });
      arrumarInventarios();
      if(some) abrirInventario(inventarioAtual); else{ mostrarInventarioAtual(); render(); }
      if(dlgInv.open) renderInventarios();
    }
    return P.banco.salvarTudo(records, inventarios, { sinc:m.sinc, remoto:true });
  }

  /* ---------- Entrada e conta ---------- */
  function abrirApp(sim){ document.body.classList.toggle("fechado", !sim); }

  function ligarConta(){
    var dlg=$("dlgConta"), fechadoAntes=null;
    $("btnConta").hidden=false;
    P.nuvem.aoMudar(function(e){
      $("nuvemTexto").textContent=e.texto;
      $("btnConta").dataset.tipo=e.tipo;
      $("btnConta").setAttribute("aria-label", "Conta: "+e.texto);
      $("contaStatus").textContent=e.texto;
      $("contaEmail").textContent=e.email;
      mostrarUsuarios(e.admin && !e.fechado);
      if(e.fechado===fechadoAntes) return; // não mexe no formulário a cada mudança de estado
      fechadoAntes=e.fechado;
      abrirApp(!e.fechado);
      if(!e.fechado) return;
      document.querySelectorAll("dialog[open]").forEach(function(d){ d.close(); });
      var n=records.length, aviso="";
      if(e.email){ aviso=e.texto==="Acesso bloqueado" ? "O acesso de "+e.email+" está bloqueado. Fale com o administrador." : "Sua sessão terminou. Entre de novo para continuar."; $("cEmail").value=e.email; }
      else if(n) aviso="Este aparelho tem "+n+(n===1?" bem guardado":" bens guardados")+". Entre para enviar à sua conta.";
      $("entradaAviso").textContent=aviso; $("entradaAviso").hidden=!aviso;
      $("btnBackupEntrada").hidden=!n;
      $("frmEntrar").hidden=false;
    });
    $("textoBackup").textContent="Os inventários ficam neste aparelho e na nuvem, na sua conta. O backup é uma cópia extra em arquivo.";
    $("btnBackupEntrada").addEventListener("click", function(){ baixarBackup(records, inventarios, "todos-inventarios"); });
    $("btnConta").addEventListener("click", function(){ dlg.showModal(); });
    $("contaFechar").addEventListener("click", function(){ dlg.close(); });
    fecharFora(dlg);

    $("frmEntrar").addEventListener("submit", function(e){
      e.preventDefault();
      var email=$("cEmail").value.trim(), senha=$("cSenha").value;
      if(!email || !senha){ $("entrarErro").textContent="Preencha usuário e senha."; return; }
      enviando(this, $("entrarErro"), async function(){
        if(await P.nuvem.entrar(email, senha)) $("cSenha").value="";
      });
    });
    $("frmSenha").addEventListener("submit", function(e){
      e.preventDefault();
      var nova=$("cNova").value;
      if(nova.length<8){ $("senhaErro").textContent="Use pelo menos 8 caracteres."; return; }
      enviando(this, $("senhaErro"), async function(){
        await P.nuvem.trocarSenha(nova);
        $("cNova").value=""; dlg.close(); toast("Senha trocada.");
      });
    });
    $("btnSinc").addEventListener("click", function(){ P.nuvem.sincronizar(); });
    $("btnSair").addEventListener("click", function(){ P.nuvem.sair(); });
  }
  async function enviando(form, erro, fazer){
    var b=form.querySelector("[type=submit]");
    if(b.disabled) return;
    erro.textContent=""; b.disabled=true;
    try{ await fazer(); }catch(e){ erro.textContent=e.message; }
    b.disabled=false;
  }

  /* ---------- Usuários (administrador) ---------- */
  var dlgUsuario=$("dlgUsuario"), contaAlvo=null;
  function senhaSugerida(){
    var letras="abcdefghjkmnpqrstuvwxyz23456789"; // sem i, l, o, 0 e 1, que confundem
    return Array.from(crypto.getRandomValues(new Uint32Array(10))).map(function(n){ return letras[n%letras.length]; }).join("");
  }
  function quando(iso){
    if(!iso) return "Nunca entrou";
    var d=new Date(iso);
    return "Último login em "+d.toLocaleDateString("pt-BR")+" às "+d.toLocaleTimeString("pt-BR",{ hour:"2-digit", minute:"2-digit" });
  }
  function abrirUsuario(c){
    contaAlvo=c;
    $("contaTitulo").textContent=c ? "Nova senha para "+P.nuvem.paraNome(c.email) : "Novo usuário";
    $("contaSalvar").textContent=c ? "Trocar senha" : "Criar usuário";
    $("campoEmailNovo").hidden=$("campoTipo").hidden=!!c;
    $("nEmail").value=""; $("nSenha").value=senhaSugerida(); $("contaErro").textContent="";
    document.querySelector("[name=tipo][value=proprio]").checked=true;
    dlgUsuario.showModal(); $(c?"nSenha":"nEmail").focus();
  }
  async function listarContas(){
    $("contasErro").textContent="";
    try{
      var lista=(await P.nuvem.contas("listar")).contas, ul=$("contasLista");
      $("usuariosTotal").textContent=lista.length+(lista.length===1?" usuário":" usuários");
      ul.innerHTML="";
      lista.forEach(function(c){
        var nome=P.nuvem.paraNome(c.email), li=document.createElement("li"), txt=document.createElement("div");
        txt.className="conta-item";
        [["b",nome+(c.eu?" (você)":"")],
         ["span",(c.papel==="admin"?"Administrador":c.mesmaEquipe?"Equipe: mesmos inventários que você":"Usuário: só os inventários dele")+(c.ativo?"":" · Bloqueado")],
         ["span",quando(c.ultimoAcesso)]].forEach(function(x){ var e=document.createElement(x[0]); e.textContent=x[1]; txt.appendChild(e); });
        li.appendChild(txt);
        if(!c.ativo) li.className="bloqueada";
        if(!c.eu && !c.principal){
          li.appendChild(botaoLista("Trocar senha de","i-chave",nome,"",function(){ abrirUsuario(c); }));
          li.appendChild(botaoLista(c.ativo?"Bloquear":"Desbloquear", c.ativo?"i-bloquear":"i-salvar", nome, c.ativo?"perigo":"", async function(){
            if(c.ativo && !confirm("Bloquear o acesso de "+nome+"? A pessoa deixa de entrar e de sincronizar. Os inventários continuam guardados, e você pode desbloquear depois.")) return;
            this.disabled=true;
            try{ await P.nuvem.contas("bloquear", { id:c.id, ativo:!c.ativo }); await listarContas(); }
            catch(e){ this.disabled=false; $("contasErro").textContent=e.message; }
          }));
        }
        ul.appendChild(li);
      });
    }catch(e){ $("contasErro").textContent=e.message; }
  }
  function mostrarUsuarios(sim){
    if($("secUsuarios").hidden!==sim) return;
    $("secUsuarios").hidden=$("abaUsuarios").hidden=$("btnUsuarios").hidden=!sim;
    if(sim) listarContas();
    else if(document.body.dataset.aba==="usuarios") irPara("cadastro");
  }
  $("abaUsuarios").addEventListener("click", function(){ $("acessoPronto").hidden=true; listarContas(); });
  $("btnUsuarios").addEventListener("click", function(){ $("acessoPronto").hidden=true; listarContas(); $("secUsuarios").scrollIntoView({ block:"start" }); });
  $("btnNovoUsuario").addEventListener("click", function(){ abrirUsuario(null); });
  $("usuarioFechar").addEventListener("click", function(){ dlgUsuario.close(); });
  fecharFora(dlgUsuario);
  $("frmConta").addEventListener("submit", function(e){
    e.preventDefault();
    var c=contaAlvo, login=c?c.email:P.nuvem.paraLogin($("nEmail").value), senha=$("nSenha").value.trim();
    enviando(this, $("contaErro"), async function(){
      if(!login) throw new Error("Informe o usuário.");
      if(senha.length<8) throw new Error("A senha precisa de pelo menos 8 caracteres.");
      if(c) await P.nuvem.contas("senha", { id:c.id, senha:senha });
      else await P.nuvem.contas("criar", { email:login, senha:senha, tipo:document.querySelector("[name=tipo]:checked").value });
      $("acessoTexto").textContent="Inventário Patrimonial\n"+location.href.split(/[?#]/)[0]+"\nUsuário: "+P.nuvem.paraNome(login)+"\nSenha: "+senha;
      $("acessoPronto").hidden=false; $("btnCopiar").textContent="Copiar";
      dlgUsuario.close(); await listarContas();
      $("acessoPronto").scrollIntoView({ block:"center" });
    });
  });
  $("btnCopiar").addEventListener("click", function(){
    navigator.clipboard.writeText($("acessoTexto").textContent).then(function(){ $("btnCopiar").textContent="Copiado"; },
      function(){ getSelection().selectAllChildren($("acessoTexto")); $("btnCopiar").textContent="Selecionado: copie com o teclado"; });
  });

  /* ---------- Tema claro/escuro ---------- */
  $("btnTema").addEventListener("click", function(){
    var meta=document.querySelector('meta[name="color-scheme"]');
    var sistema=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";
    var atual=meta.content==="light dark"?sistema:meta.content;
    var novo=atual==="dark"?"light":"dark";
    meta.content=novo===sistema?"light dark":novo;
    try{
      if(novo===sistema) localStorage.removeItem("plaqueta-tema"); else localStorage.setItem("plaqueta-tema",novo);
    }catch(e){}
  });

  /* ---------- Uso sem internet (só quando publicado) ---------- */
  if("serviceWorker" in navigator && location.protocol.indexOf("http")===0 && !window.PLAQUETA_ARQUIVO_UNICO){
    navigator.serviceWorker.register("sw.js").catch(function(){});
  }

  P.pronto=true; // última linha: o index.html confere se o app abriu inteiro
})();
