(function(){
  "use strict";
  var P = window.Plaqueta = window.Plaqueta || {};
  var U=P.util, $=U.$, toast=U.toast, escapeHtml=U.escapeHtml, fmtBR=U.fmtBR, safeName=U.safeName;

  function rotatedSrc(f){
    return new Promise(function(resolve){
      if(!f.rot){ resolve(f.src); return; }
      var img=new Image();
      img.onload=function(){
        var swap = (f.rot%180!==0);
        var canvas=document.createElement("canvas");
        canvas.width=swap?img.naturalHeight:img.naturalWidth;
        canvas.height=swap?img.naturalWidth:img.naturalHeight;
        var ctx=canvas.getContext("2d");
        ctx.translate(canvas.width/2,canvas.height/2);
        ctx.rotate(f.rot*Math.PI/180);
        ctx.drawImage(img,-img.naturalWidth/2,-img.naturalHeight/2);
        resolve(canvas.toDataURL("image/jpeg",0.85));
      };
      img.onerror=function(){ resolve(f.src); };
      img.src=f.src;
    });
  }

  /* ---------- PDF (jsPDF) — layout do relatório de inventário ---------- */
  function loadImg(src){
    return new Promise(function(resolve,reject){
      var im=new Image();
      im.onload=function(){ resolve(im); };
      im.onerror=function(){ reject(new Error("img")); };
      im.src=src;
    });
  }

  /* desenho do relatório compacto dentro de drawReport */

  function drawReport(list){
    var doc=new window.jspdf.jsPDF({unit:"mm", format:"a4"});
    var PW=210, PH=297, M=13;
    var total=list.length;
    var setor=list[0]?list[0].setor:"";
    var relatorio=list[0]?list[0].relatorio:"";
    var page=1;

    function header(){
      doc.setFillColor(29,78,137);
      doc.rect(0,0,PW,22,"F");
      doc.setTextColor(255,255,255);
      doc.setFont("helvetica","bold"); doc.setFontSize(13.5);
      doc.text("Inventário Patrimonial — Tombamento de Bens", M, 9.5);
      doc.setFont("helvetica","bold"); doc.setFontSize(9);
      doc.text("Setor: "+(setor||"—"), M, 15.5);
      doc.setFontSize(8.5);
      doc.text(total+" bem(ns) | Página "+page, PW-M, 15.5, {align:"right"});
      doc.setTextColor(28,39,51);
      var y=27;
      if(relatorio){
        doc.setFont("helvetica","italic"); doc.setFontSize(8.5); doc.setTextColor(91,107,123);
        doc.text("Relatório: "+relatorio, M, y);
        doc.setTextColor(28,39,51);
        y+=4.5;
      }
      return y;
    }

    function drawSignatures(){
      var sigY=PH-16;
      doc.setDrawColor(28,39,51); doc.setLineWidth(0.4);
      doc.line(M, sigY, M+78, sigY);
      doc.line(PW-M-78, sigY, PW-M, sigY);
      doc.setFont("helvetica","normal"); doc.setFontSize(8.5); doc.setTextColor(91,107,123);
      doc.text("Responsável pelo setor", M+39, sigY+5,{align:"center"});
      doc.text("Conferidor do patrimônio", PW-M-39, sigY+5,{align:"center"});
    }

    /* bens empilhados um abaixo do outro: foto à esquerda, especificações à direita */
    var two = false;
    var maxH = PH-26;

    function measure(r){
      var fotos=r.fotos||[];
      var fotoMaxW, fotoMaxH, descCol, capW;
      if(two){ fotoMaxW=33; fotoMaxH=26; descCol=44; capW=30; }
      else   { fotoMaxW=56; fotoMaxH=46; descCol=108; capW=52; }
      var descLines=doc.splitTextToSize(String(r.descricao||"—"), descCol).length;
      var textH=(two?8:9) + 2*(two?4.2:5) + descLines*(two?3.6:4.2);
      var photoH=0, geo=[];
      fotos.forEach(function(f){
        if(!f._img){ geo.push(null); return; }
        var ar=f._img.naturalWidth/f._img.naturalHeight;
        var w=fotoMaxW, h=w/ar;
        if(h>fotoMaxH){ h=fotoMaxH; w=h*ar; }
        var capLines=f.desc?doc.splitTextToSize(f.desc,capW).length:0;
        geo.push({w:w,h:h,capLines:capLines});
        photoH += h + (two?4:5) + (capLines?(two?capLines*3+2:capLines*3.4+3):(two?1:1.5));
      });
      return { h:Math.max(textH,photoH)+(two?7:9), geo:geo };
    }

    function box(it, bx, colW, y, idx){
      var r=it.r;
      doc.setDrawColor(190,202,214); doc.setLineWidth(0.3);
      doc.rect(bx,y,colW,it.h);
      var fotos=r.fotos||[];
      if(two){
        doc.setFont("helvetica","bold"); doc.setFontSize(9.5); doc.setTextColor(28,39,51);
        var tx=bx+37, textW=colW-41;
        if(fotos.length){ doc.text("Bem "+(idx+1), tx, y+7.5); }
        else{ doc.text("Bem "+(idx+1), bx+4, y+7.5); }
        doc.setFontSize(8);
        doc.setFont("helvetica","bold"); doc.setTextColor(91,107,123);
        var lp="Nº patrimônio:"; doc.text(lp,tx,y+13);
        doc.setFont("helvetica","normal"); doc.setTextColor(28,39,51);
        doc.text(String(r.plaqueta||"—"), tx+doc.getTextWidth(lp)+2, y+13);
        doc.setFont("helvetica","bold"); doc.setTextColor(91,107,123);
        var ld="Data:"; doc.text(ld,tx,y+18.5);
        doc.setFont("helvetica","normal"); doc.setTextColor(28,39,51);
        doc.text(fmtBR(r.data), tx+doc.getTextWidth(ld)+2, y+18.5);
        doc.setFont("helvetica","bold"); doc.setTextColor(91,107,123);
        doc.text("Descrição:",tx,y+24);
        doc.setFont("helvetica","normal"); doc.setTextColor(28,39,51);
        doc.text(doc.splitTextToSize(String(r.descricao||"—"),textW),tx,y+28.5);
        var py=y+6;
        fotos.forEach(function(f,j){
          var g=it.geo[j]; if(!g||!f._img) return;
          var px=bx+4+(33-g.w)/2;
          doc.addImage(f._img,"JPEG",px,py,g.w,g.h);
          doc.setFont("helvetica","bold"); doc.setFontSize(7); doc.setTextColor(29,78,137);
          doc.text("Foto "+(j+1),bx+4,py+g.h+3.5);
          py+=g.h+4;
          if(f.desc){
            doc.setFont("helvetica","normal"); doc.setFontSize(6.8); doc.setTextColor(91,107,123);
            var cap=doc.splitTextToSize(f.desc,30);
            doc.text(cap,bx+4,py+2);
            py+=cap.length*2.9+2;
          }
        });
      }else{
        var tx=bx+64, textW=colW-70;
        doc.setFont("helvetica","bold"); doc.setFontSize(10.5); doc.setTextColor(28,39,51);
        doc.text("Bem "+(idx+1), tx, y+8.5);
        doc.setFontSize(9);
        doc.setFont("helvetica","bold"); doc.setTextColor(91,107,123);
        var lp="Nº do patrimônio:"; doc.text(lp,tx,y+15);
        doc.setFont("helvetica","normal"); doc.setTextColor(28,39,51);
        doc.text(String(r.plaqueta||"—"), tx+doc.getTextWidth(lp)+3, y+15);
        doc.setFont("helvetica","bold"); doc.setTextColor(91,107,123);
        var ld="Data:"; doc.text(ld,tx,y+21);
        doc.setFont("helvetica","normal"); doc.setTextColor(28,39,51);
        doc.text(fmtBR(r.data), tx+doc.getTextWidth(ld)+3, y+21);
        doc.setFont("helvetica","bold"); doc.setTextColor(91,107,123);
        doc.text("Descrição:",tx,y+27);
        doc.setFont("helvetica","normal"); doc.setTextColor(28,39,51);
        doc.text(doc.splitTextToSize(String(r.descricao||"—"),textW),tx,y+32);
        var py=y+7;
        fotos.forEach(function(f,j){
          var g=it.geo[j]; if(!g||!f._img) return;
          var px=bx+7+(56-g.w)/2;
          doc.addImage(f._img,"JPEG",px,py,g.w,g.h);
          doc.setFont("helvetica","bold"); doc.setFontSize(7.5); doc.setTextColor(29,78,137);
          doc.text("Foto "+(j+1), bx+7, py+g.h+4);
          py+=g.h+5;
          if(f.desc){
            doc.setFont("helvetica","normal"); doc.setFontSize(7); doc.setTextColor(91,107,123);
            var cap=doc.splitTextToSize(f.desc,52);
            doc.text(cap,bx+7,py+2.5);
            py+=cap.length*3.2+2.5;
          }
        });
      }
      return y+it.h;
    }

    var items=list.map(function(r){
      var m=measure(r);
      return {r:r, h:m.h, geo:m.geo};
    });

    function chunk(col, gap){
      var out=[[]], cur=0;
      col.forEach(function(it){
        if(out[out.length-1].length && cur + it.h + gap > maxH){ out.push([]); cur=0; }
        out[out.length-1].push(it); cur += it.h+gap;
      });
      return out;
    }

    if(!two){
      var pages=chunk(items,6);
      pages.forEach(function(colItems, pi){
        if(pi>0){ doc.addPage(); page++; }
        var y=header();
        colItems.forEach(function(it){
          y=box(it, M, PW-2*M, y, list.indexOf(it.r));
          y+=6;
        });
        if(pi===pages.length-1) drawSignatures();
      });
    }else{
      var gap=5, colW=(PW-2*M-gap)/2;
      var A=[],B=[],hA=0,hB=0;
      items.forEach(function(it){
        if(hA<=hB){ A.push(it); hA+=it.h+gap; } else { B.push(it); hB+=it.h+gap; }
      });
      var pA=chunk(A,gap), pB=chunk(B,gap);
      var n=Math.max(pA.length,pB.length);
      for(var pi=0; pi<n; pi++){
        if(pi>0){ doc.addPage(); page++; }
        var yA=header(), yB=yA;
        (pA[pi]||[]).forEach(function(it){ yA=box(it,M,colW,yA,list.indexOf(it.r)); yA+=gap; });
        (pB[pi]||[]).forEach(function(it){ yB=box(it,M+colW+gap,colW,yB,list.indexOf(it.r)); yB+=gap; });
        if(pi===n-1) drawSignatures();
      }
    }

    doc.setProperties({ title:(relatorio||"inventario") });
    return doc;
  }

  function generatePdf(list){
    if(!list || !list.length){ toast("Nenhum bem para gerar relatório.", "warn"); return; }
    if(typeof window.jspdf==="undefined"){ printFallback(list); return; }
    // Trabalha numa cópia: guardar a imagem carregada (_img) no bem original impedia o banco de gravar.
    list=list.map(function(r){
      return Object.assign({}, r, { fotos:(r.fotos||[]).map(function(f){ return Object.assign({}, f); }) });
    });
    Promise.all(list.map(function(r){
      var fotos=r.fotos||[];
      return Promise.all(fotos.map(function(f){
        return rotatedSrc(f).then(function(src){ return loadImg(src).catch(function(){ return null; }); });
      })).then(function(imgs){
        fotos.forEach(function(f,i){ f._img=imgs[i]; });
      });
    })).then(function(){
      var doc=drawReport(list);
      var nomeRel=safeName((list[0].relatorio||"").trim()) || "inventario";
      var base = list.length===1
        ? nomeRel+"-"+(safeName(list[0].plaqueta||"bem")||"bem")
        : nomeRel+"-inventario";
      doc.save(base+".pdf");
      toast("Relatório PDF gerado com "+list.length+(list.length===1?" bem":" bens")+".");
    }).catch(function(){
      printFallback(list);
    });
  }

  /* ---------- Fallback de impressão (CDN indisponível) ---------- */
  function printFallback(list){
    var sheet=$("printSheet");
    var setor=list[0]?list[0].setor:"";
    sheet.innerHTML = list.map(function(r, i){
      var fotos=r.fotos||[];
      var photos=fotos.map(function(f,j){
        return '<img class="p-photo" src="'+f.src+'">' +
          '<div class="p-cap">Foto '+(j+1)+(f.desc?" — "+escapeHtml(f.desc):"")+'</div>';
      }).join("") || '<p><i>Sem foto.</i></p>';
      return '<div class="p-page'+(i>0?" p-break":"")+'">'+
        '<div class="p-band"><h1>Inventário Patrimonial — Tombamento de Bens</h1>'+
        '<div class="p-setor">Setor: '+escapeHtml(setor)+' · Bem '+(i+1)+' de '+list.length+'</div></div>'+
        '<div class="p-box">'+
          '<h2>Bem '+(i+1)+'</h2>'+
          '<div class="p-row"><b>Nº do patrimônio:</b> '+escapeHtml(r.plaqueta||"—")+'</div>'+
          '<div class="p-row"><b>Data da verificação:</b> '+fmtBR(r.data)+'</div>'+
          '<div class="p-row"><b>Descrição:</b> '+escapeHtml(r.descricao||"—")+'</div>'+
          photos+
        '</div>'+
        (i===list.length-1?'<div class="p-sign"><div>Responsável pelo setor</div><div>Conferidor do patrimônio</div></div>':"")+
      '</div>';
    }).join("");
    window.print();
  }

  P.relatorio={ gerarPdf:generatePdf };
})();
