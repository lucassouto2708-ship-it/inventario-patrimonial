(function(){
  "use strict";
  var P = window.Plaqueta = window.Plaqueta || {};
  var $ = function(id){ return document.getElementById(id); };

  /* ---------- Utilidades ---------- */
  function uid(){ return Date.now().toString(36) + Math.random().toString(36).slice(2,8); }

  function toast(msg, type){
    var box=$("toastBox");
    var el=document.createElement("div");
    el.className="toast"+(type?" "+type:"");
    el.textContent=msg;
    box.appendChild(el);
    setTimeout(function(){ el.remove(); }, 3400);
  }

  function escapeHtml(s){
    return String(s==null?"":s)
      .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
      .replace(/"/g,"&quot;").replace(/'/g,"&#39;");
  }

  function fmtBR(iso){
    if(!iso) return "—";
    var p=String(iso).split("-");
    if(p.length!==3) return iso;
    return p[2]+"/"+p[1]+"/"+p[0];
  }

  function fileStamp(){
    var d=new Date();
    var p=function(n){ return String(n).padStart(2,"0"); };
    return d.getFullYear()+p(d.getMonth()+1)+p(d.getDate())+"-"+p(d.getHours())+p(d.getMinutes());
  }

  function safeName(s){
    return String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");
  }

  P.util={ $:$, uid:uid, toast:toast, escapeHtml:escapeHtml, fmtBR:fmtBR, fileStamp:fileStamp, safeName:safeName };
})();
