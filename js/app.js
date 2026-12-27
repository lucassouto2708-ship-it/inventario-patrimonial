/* =========================================================
   Inventário Patrimonial — Tombamento de Bens (vanilla JS)
   ========================================================= */
(function(){
  "use strict";

  var P = window.Plaqueta, U = P.util;
  var $=U.$, uid=U.uid, toast=U.toast, escapeHtml=U.escapeHtml, fmtBR=U.fmtBR, fileStamp=U.fileStamp;
  var normalizeFotos=P.banco.normalizeFotos, generatePdf=P.relatorio.gerarPdf;

  var records = [];
  var editingId = null;
  var currentFotos = []; // {src, desc, rot}

  var fRelatorio=$("fRelatorio"), fData=$("fData"), fSetor=$("fSetor"), fPlaqueta=$("fPlaqueta"), fDescricao=$("fDescricao");
  var gallery=$("gallery");
  var recordList=$("recordList"), emptyState=$("emptyState"), recordCount=$("recordCount");
  var editBadge=$("editBadge");

  function persist(){
    P.banco.salvarTudo(records).catch(function(){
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
  function compressImage(source, cb){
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
      if(source instanceof Blob) URL.revokeObjectURL(source);
    };
    img.onerror=function(){ toast("Não foi possível ler a imagem.", "error"); };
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
    recordCount.textContent=records.length+(records.length===1?" bem":" bens");
    $("abaContador").textContent=records.length||"";
    emptyState.style.display = records.length ? "none" : "block";

    records.forEach(function(r){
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
    if(editingId){
      var r=records.find(function(x){ return x.id===editingId; });
      if(r){
        r.relatorio=v.relatorio; r.data=v.data; r.setor=v.setor; r.plaqueta=v.plaqueta;
        r.descricao=v.descricao; r.fotos=fotosOut;
      }
      toast("Registro atualizado.");
    }else{
      records.push({
        id:uid(), relatorio:v.relatorio, data:v.data, setor:v.setor,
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
    files.forEach(function(file){ compressImage(file, addFoto); });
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
    if(!records.length){ toast("Não há bens salvos para gerar o relatório.", "warn"); return; }
    generatePdf(records);
  });

  $("btnLimparRegistros").addEventListener("click", function(){
    if(!records.length){ toast("Não há bens salvos para limpar."); return; }
    if(!confirm("Apagar TODOS os "+records.length+" bens salvos da lista? Se ainda precisar deles, baixe antes o backup (JSON). Essa ação não pode ser desfeita.")) return;
    records=[];
    persist(); render();
    if(editingId){ editingId=null; editBadge.classList.remove("show"); }
    toast("Lista de bens salvos esvaziada.");
  });

  /* ---------- Backup: exportar / restaurar ---------- */
  $("btnBackup").addEventListener("click", function(){
    if(!records.length){ toast("Não há bens para backup.", "warn"); return; }
    var payload={ app:"inventario-tombamento", versao:3, exportadoEm:new Date().toISOString(), records:records };
    var blob=new Blob([JSON.stringify(payload,null,2)], {type:"application/json"});
    var a=document.createElement("a");
    a.href=URL.createObjectURL(blob);
    a.download="backup-inventario-"+fileStamp()+".json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function(){ URL.revokeObjectURL(a.href); }, 1500);
    toast("Backup JSON baixado ("+records.length+" bem(ns)).");
  });

  $("btnRestore").addEventListener("click", function(){ $("fileRestore").click(); });
  $("fileRestore").addEventListener("change", function(e){
    var file=e.target.files && e.target.files[0];
    if(!file) return;
    var reader=new FileReader();
    reader.onload=function(){
      try{
        var data=JSON.parse(reader.result);
        var arr = Array.isArray(data) ? data : (Array.isArray(data.records)?data.records:null);
        if(!arr) throw new Error("formato");
        var valid=arr.filter(function(x){
          return x && typeof x==="object" && (x.plaqueta||x.setor||x.descricao);
        }).map(function(x){
          return {
            id: x.id || uid(),
            relatorio: x.relatorio || "",
            data: x.data || "",
            setor: x.setor || "",
            plaqueta: x.plaqueta || "",
            descricao: x.descricao || "",
            fotos: normalizeFotos(Array.isArray(x.fotos)?x.fotos:(x.foto?[x.foto]:[])),
            criadoEm: x.criadoEm || new Date().toISOString()
          };
        });
        if(!valid.length) throw new Error("vazio");
        if(records.length && !confirm("O backup contém "+valid.length+" bem(ns). Substituir os "+records.length+" atuais?")){
          toast("Restauração cancelada."); return;
        }
        records=valid;
        persist(); render(); clearForNext();
        toast("Backup restaurado: "+valid.length+" bem(ns).");
      }catch(err){
        toast("Arquivo inválido. Escolha um backup JSON gerado por este sistema.", "error");
      }
      e.target.value="";
    };
    reader.readAsText(file);
  });

  /* ---------- Init ---------- */
  window.__app={
    getRecords:function(){ return records; },
    resetBanco:function(){ records=[]; return P.banco.salvarTudo([]).then(function(){ render(); }); }
  };
  P.banco.carregar().then(function(lista){ records=lista; render(); renderGallery(); });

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
})();
