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

  /* ---------- Desenho do relatório ----------
     Bens um abaixo do outro: primeira foto à esquerda, dados à direita, demais fotos em grade de 3.
     Nada passa do rodapé: o que não cabe segue na próxima página, que repete a identificação do bem. */
  function drawReport(list){
    var doc=new window.jspdf.jsPDF({unit:"mm", format:"a4"});
    var PW=210, PH=297, M=14, W=PW-2*M, FIM=PH-17;      // FIM: limite do conteúdo, acima do rodapé
    var AZUL=[29,78,137], AZUL_CLARO=[232,239,247], TINTA=[28,39,51], APOIO=[91,107,123], LINHA=[205,214,223], FUNDO=[243,246,249];
    var COL=3, VAO=5, CW=(W-VAO*(COL-1))/COL, CH=CW*0.75; // célula da grade, 4:3
    var TX=M+CW+VAO+1;                                    // texto começa na segunda coluna
    var relatorio=list[0].relatorio||"", y=0;

    function fonte(estilo, tam, cor){ doc.setFont("helvetica",estilo); doc.setFontSize(tam); doc.setTextColor(cor[0],cor[1],cor[2]); }
    function plural(n, um, varios){ return n+" "+(n===1?um:varios); }
    // Encurta com reticências o que não cabe em uma linha.
    function caber(txt, larg){
      txt=String(txt);
      if(doc.getTextWidth(txt)<=larg) return txt;
      while(txt && doc.getTextWidth(txt+"…")>larg) txt=txt.slice(0,-1);
      return txt.replace(/[\s,]+$/,"")+"…";
    }
    function unicos(campo){
      return list.map(function(r){ return String(r[campo]||"").trim(); }).filter(function(v,k,a){ return v && a.indexOf(v)===k; });
    }
    function fotosDe(r){ return (r.fotos||[]).filter(function(f){ return f._img; }); }
    var totalFotos=list.reduce(function(n,r){ return n+fotosDe(r).length; },0);

    /* Topo: completo na primeira página, compacto nas outras */
    function topo(primeira){
      doc.setFillColor(AZUL[0],AZUL[1],AZUL[2]);
      if(!primeira){
        doc.rect(0,0,PW,12,"F");
        fonte("bold",9.5,[255,255,255]); doc.text("Inventário Patrimonial — Tombamento de Bens", M, 7.7);
        if(relatorio){ fonte("normal",8.5,[255,255,255]); doc.text(caber(relatorio,80), PW-M, 7.7, {align:"right"}); }
        y=19; return;
      }
      doc.rect(0,0,PW,27,"F");
      fonte("bold",16,[255,255,255]); doc.text("Inventário Patrimonial — Tombamento de Bens", M, 12.5);
      fonte("normal",10.5,[255,255,255]); doc.text(caber(relatorio?"Relatório: "+relatorio:"Relatório de bens", W), M, 20);

      var datas=unicos("data").sort(), setores=unicos("setor");
      var periodo=!datas.length ? "—" : datas.length===1 ? fmtBR(datas[0]) : fmtBR(datas[0])+" a "+fmtBR(datas[datas.length-1]);
      var x=M;
      [["Bens",String(list.length),24],["Fotos",String(totalFotos),24],["Verificação",periodo,52]].forEach(function(c){
        fonte("normal",8,APOIO); doc.text(c[0], x, 35);
        fonte("bold",11,TINTA); doc.text(c[1], x, 40.5);
        x+=c[2];
      });
      fonte("normal",8,APOIO); doc.text(setores.length>1?"Setores ("+setores.length+")":"Setor", x, 35);
      fonte("bold",11,TINTA);
      var linhas=doc.splitTextToSize(setores.join(", ")||"—", PW-M-x);
      if(linhas.length>2) linhas=[linhas[0], caber(linhas[1]+" "+linhas[2], PW-M-x)];
      doc.text(linhas, x, 40.5);
      y=40.5+(linhas.length-1)*4.6+6;
      doc.setDrawColor(LINHA[0],LINHA[1],LINHA[2]); doc.setLineWidth(0.3); doc.line(M,y,PW-M,y);
      y+=6;
    }

    /* Faixa que identifica o bem, repetida quando ele continua em outra página */
    function faixa(r, n, direita, continua){
      doc.setFillColor(AZUL_CLARO[0],AZUL_CLARO[1],AZUL_CLARO[2]); doc.rect(M,y,W,8.5,"F");
      doc.setFillColor(AZUL[0],AZUL[1],AZUL[2]); doc.rect(M,y,1.4,8.5,"F");
      fonte("normal",8.5,APOIO);
      var ld=direita?doc.getTextWidth(direita):0;
      if(direita) doc.text(direita, PW-M-3, y+5.6, {align:"right"});
      fonte("bold",10.5,AZUL); var bem="Bem "+n; doc.text(bem, M+4.5, y+5.8);
      var x=M+4.5+doc.getTextWidth(bem)+4, fim=continua?"  (continuação)":"";
      fonte("bold",10,TINTA); doc.text(caber("Nº "+(r.plaqueta||"—"), W-(x-M)-ld-8-(continua?26:0))+fim, x, y+5.8);
      y+=8.5+4;
    }
    function novaPagina(){ doc.addPage(); topo(false); }

    function foto(f, n, x, y0){
      var w=CW, h=CH;
      doc.setFillColor(FUNDO[0],FUNDO[1],FUNDO[2]); doc.rect(x,y0,w,h,"F");
      var ar=f._img.naturalWidth/f._img.naturalHeight, iw=w, ih=w/ar;
      if(ih>h){ ih=h; iw=h*ar; }
      doc.addImage(f._img,"JPEG",x+(w-iw)/2,y0+(h-ih)/2,iw,ih);
      doc.setDrawColor(LINHA[0],LINHA[1],LINHA[2]); doc.setLineWidth(0.25); doc.rect(x,y0,w,h);
      fonte("bold",8,AZUL); doc.text("Foto "+n, x, y0+h+4.2);
      if(f._leg.length){ fonte("normal",8,APOIO); doc.text(f._leg, x, y0+h+7.8); }
    }
    function legendas(fotos){
      fotos.forEach(function(f,k){
        fonte("normal",8,APOIO);
        var l=f.desc?doc.splitTextToSize(String(f.desc).trim(), CW):[];
        if(l.length>40){ l=l.slice(0,40); l[39]+="…"; } // mais que isso não caberia em uma página
        f._leg=l;
      });
    }
    function alturaFoto(f){ return CH+4.2+(f._leg.length?f._leg.length*3.25+0.8:0); }

    function desenharBem(r, n){
      var fotos=fotosDe(r), total=fotos.length;
      legendas(fotos);
      var tx=total?TX:M+4.5, tw=PW-M-tx-2;
      var campos=[["Nº do patrimônio:",r.plaqueta],["Setor:",r.setor],["Data da verificação:",fmtBR(r.data)]];
      fonte("normal",9.5,TINTA);
      var linhas=[]; // {rotulo, texto}: tudo vira linha para poder quebrar entre páginas
      campos.forEach(function(c){
        fonte("bold",9.5,APOIO); var lr=doc.getTextWidth(c[0])+2;
        fonte("normal",9.5,TINTA);
        doc.splitTextToSize(String(c[1]||"—"), tw-lr).forEach(function(l,k){ linhas.push({ r:k?"":c[0], x:lr, t:l, d:k?0:1 }); });
      });
      linhas.push({ r:"Descrição:", x:0, t:"", d:1 });
      fonte("normal",9.5,TINTA);
      doc.splitTextToSize(String(r.descricao||"—").trim(), tw).forEach(function(l){ linhas.push({ r:"", x:0, t:l, d:0 }); });
      var PASSO=4.6, altTexto=linhas.reduce(function(s,l){ return s+PASSO+l.d*0.9; },0);
      var altFoto=total?alturaFoto(fotos[0]):0;

      // Não deixa a faixa sozinha no pé da página: pede espaço para a primeira parte do bem.
      if(y+12.5+Math.max(altFoto, Math.min(altTexto,40))>FIM) novaPagina();
      faixa(r, n, total?plural(total,"foto","fotos"):"Sem foto", false);

      var y0=y, yt=y+3.2, k=0;
      if(total) foto(fotos[0], 1, M, y0);
      for(; k<linhas.length; k++){
        var l=linhas[k]; yt+=l.d*0.9;
        if(yt>FIM-1) break;
        if(l.r){ fonte("bold",9.5,APOIO); doc.text(l.r, tx, yt); }
        if(l.t){ fonte("normal",9.5,TINTA); doc.text(l.t, tx+l.x, yt); }
        yt+=PASSO;
      }
      y=Math.max(y0+altFoto, yt-PASSO+2);

      // Descrição maior que a página: o restante segue na largura toda.
      if(k<linhas.length){
        fonte("normal",9.5,TINTA);
        var resto=doc.splitTextToSize(linhas.slice(k).map(function(l){ return l.t; }).join(" "), W-6);
        while(resto.length){
          novaPagina(); faixa(r, n, "Descrição", true);
          var cabem=Math.max(1,Math.floor((FIM-y-3)/PASSO));
          fonte("normal",9.5,TINTA); doc.text(resto.slice(0,cabem), M+4.5, y+3, {lineHeightFactor:PASSO/(9.5*0.3528)});
          y+=Math.min(cabem,resto.length)*PASSO+2; resto=resto.slice(cabem);
        }
      }

      // Demais fotos, em fileiras de 3
      var i=1;
      if(total>1) y+=4;
      while(i<total){
        var fila=fotos.slice(i,i+COL), alt=Math.max.apply(null, fila.map(alturaFoto));
        if(y+alt>FIM){
          novaPagina();
          // Quantas fotos cabem nesta página, para a faixa dizer quais são
          var yy=y+12.5, u=i;
          while(u<total){
            var a=Math.max.apply(null, fotos.slice(u,u+COL).map(alturaFoto));
            if(u>i && yy+a>FIM) break;
            yy+=a+4; u+=COL;
          }
          u=Math.min(u,total);
          faixa(r, n, (u-i===1?"Foto "+u:"Fotos "+(i+1)+" a "+u)+" de "+total, true);
        }
        fila.forEach(function(f,c){ foto(f, i+c+1, M+c*(CW+VAO), y); });
        y+=alt+4; i+=COL;
      }
      y+=total>1?3:7;
    }

    function assinaturas(){
      if(y+36>FIM) novaPagina();
      var s=FIM-9;
      fonte("normal",9,APOIO);
      doc.text(caber("Conferência de "+plural(list.length,"bem","bens")+" e "+plural(totalFotos,"foto","fotos")+(relatorio?", relatório "+relatorio:"")+".", W), M, s-19);
      doc.setDrawColor(TINTA[0],TINTA[1],TINTA[2]); doc.setLineWidth(0.35);
      doc.line(M,s,M+80,s); doc.line(PW-M-80,s,PW-M,s);
      fonte("normal",9,TINTA);
      doc.text("Responsável pelo setor", M+40, s+5, {align:"center"});
      doc.text("Conferidor do patrimônio", PW-M-40, s+5, {align:"center"});
    }

    function rodapes(){
      var n=doc.getNumberOfPages();
      for(var p=1;p<=n;p++){
        doc.setPage(p);
        doc.setDrawColor(LINHA[0],LINHA[1],LINHA[2]); doc.setLineWidth(0.3); doc.line(M,PH-12,PW-M,PH-12);
        fonte("normal",8,APOIO);
        doc.text(plural(list.length,"bem","bens"), M, PH-7.5);
        doc.text("Página "+p+" de "+n, PW-M, PH-7.5, {align:"right"});
      }
    }

    topo(true);
    list.forEach(function(r,k){ desenharBem(r,k+1); });
    assinaturas();
    rodapes();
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
    sheet.innerHTML = list.map(function(r, i){
      var fotos=r.fotos||[];
      var photos=fotos.map(function(f,j){
        return '<img class="p-photo" src="'+f.src+'">' +
          '<div class="p-cap">Foto '+(j+1)+(f.desc?" — "+escapeHtml(f.desc):"")+'</div>';
      }).join("") || '<p><i>Sem foto.</i></p>';
      return '<div class="p-page'+(i>0?" p-break":"")+'">'+
        '<div class="p-band"><h1>Inventário Patrimonial — Tombamento de Bens</h1>'+
        '<div class="p-setor">Setor: '+escapeHtml(r.setor||"—")+' · Bem '+(i+1)+' de '+list.length+'</div></div>'+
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
