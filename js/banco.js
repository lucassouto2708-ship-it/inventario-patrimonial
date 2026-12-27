(function(){
  "use strict";
  var P = window.Plaqueta = window.Plaqueta || {};

  /* Dados no aparelho. carregar() -> { records, inventarios, sinc } e salvarTudo(records, inventarios, op),
     ambos devolvendo Promise. Cada bem aponta para o seu inventário por inventarioId.
     A cópia na nuvem é feita depois, por nuvem.js. */
  var STORAGE_KEY = "tombamento_bens_v2"; // versão antiga, em localStorage

  /* ---------- Banco local grátis: IndexedDB (sem cadastro) ---------- */
  var DB_NAME="tombamento_bens_db", DB_STORE="bens", DB_INV="inventarios", DB_SINC="sinc";
  var dbPromise=null;
  function openDB(){
    if(dbPromise) return dbPromise;
    dbPromise=new Promise(function(resolve,reject){
      var req=indexedDB.open(DB_NAME,3);
      req.onupgradeneeded=function(e){
        var db=e.target.result;
        if(!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE,{keyPath:"id"});
        if(!db.objectStoreNames.contains(DB_INV)) db.createObjectStore(DB_INV,{keyPath:"id"});
        if(!db.objectStoreNames.contains(DB_SINC)) db.createObjectStore(DB_SINC,{keyPath:"k"});
      };
      // Outra aba com a versão antiga segura a atualização do banco até ser fechada.
      req.onblocked=function(){ P.util.toast("Feche as outras abas do Inventário Patrimonial para continuar.", "warn"); };
      req.onsuccess=function(e){
        var db=e.target.result;
        db.onversionchange=function(){ db.close(); };
        resolve(db);
      };
      req.onerror=function(){ reject(req.error); };
    });
    return dbPromise;
  }
  /* Impressão de um texto longo (foto) por amostragem, e de um bem inteiro.
     Serve para saber o que mudou sem comparar tudo. */
  function resumo(s){
    s=String(s||"");
    var a=0xdeadbeef, b=0x41c6ce57, n=s.length, passo=n>2000?37:1;
    for(var i=0;i<n;i+=passo){
      var c=s.charCodeAt(i);
      a=Math.imul(a^c,2654435761); b=Math.imul(b^c,1597334677);
    }
    a=Math.imul(a^(a>>>16),2246822507)^Math.imul(b^(b>>>13),3266489909);
    b=Math.imul(b^(b>>>16),2246822507)^Math.imul(a^(a>>>13),3266489909);
    return n+"."+(4294967296*(2097151&b)+(a>>>0)).toString(36);
  }
  function impressao(r){
    return JSON.stringify([r.inventarioId||"",r.relatorio||"",r.data||"",r.setor||"",r.plaqueta||"",r.descricao||"",
      (r.fotos||[]).map(function(f){ var c=f.crop; return [resumo(f.src),resumo(f.orig||f.src),f.desc||"",f.rot||0,c?[c.x,c.y,c.w,c.h]:null]; })]);
  }

  var sinc={};                          // controle da nuvem, em memória
  var gravados={ b:{}, i:{} };          // como cada registro está no banco, segundo esta aba
  var fila=Promise.resolve();           // uma gravação por vez, na ordem em que foram pedidas

  /* Grava só o que mudou. Registros que esta aba nunca viu (criados em outra aba) não são tocados.
     op.sinc: controle da nuvem a gravar junto; op.remoto: a mudança veio da nuvem, então não avisa a nuvem. */
  function dbPutAll(items, inventarios, op){
    var vez=fila.then(function(){ return gravar(items, inventarios, op||{}); });
    fila=vez.catch(function(){});
    return vez;
  }
  function gravar(items, inventarios, op){
    return openDB().then(function(db){
      return new Promise(function(resolve,reject){
        var tx=db.transaction([DB_STORE,DB_INV,DB_SINC],"readwrite");
        var controle=Object.assign({}, op.sinc), novos={ b:{}, i:{} };
        function lado(tipo, nome, lista, marca){
          var st=tx.objectStore(nome), antes=gravados[tipo], agora=novos[tipo];
          lista.forEach(function(it){
            var m=marca(it);
            if(antes[it.id]!==m) st.put(it);
            agora[it.id]=m;
          });
          Object.keys(antes).forEach(function(id){
            if(id in agora) return;
            st.delete(id);
            if(sinc.meta && !op.remoto) controle["x:"+tipo+":"+id]={}; // excluído aqui: avisar a nuvem
          });
        }
        tx.oncomplete=function(){
          gravados=novos;
          Object.keys(controle).forEach(function(k){ if(controle[k]===null) delete sinc[k]; else sinc[k]=controle[k]; });
          resolve();
        };
        tx.onerror=tx.onabort=function(){ reject(tx.error); };
        // Tudo ou nada: se um item falhar, o que já estava salvo permanece.
        try{
          lado("b", DB_STORE, items, impressao);
          lado("i", DB_INV, inventarios, function(i){ return i.nome; });
          var st=tx.objectStore(DB_SINC);
          Object.keys(controle).forEach(function(k){
            if(controle[k]===null) st.delete(k); else st.put({ k:k, v:controle[k] });
          });
        }catch(e){ tx.abort(); reject(e); }
      });
    });
  }
  function apagarTudo(){
    return openDB().then(function(db){
      return new Promise(function(resolve,reject){
        var nomes=[DB_STORE,DB_INV,DB_SINC], tx=db.transaction(nomes,"readwrite");
        nomes.forEach(function(n){ tx.objectStore(n).clear(); });
        tx.oncomplete=function(){ resolve(); };
        tx.onerror=tx.onabort=function(){ reject(tx.error); };
      });
    });
  }
  function dbGetAll(nome){
    return openDB().then(function(db){
      return new Promise(function(resolve,reject){
        var rq=db.transaction(nome).objectStore(nome).getAll();
        rq.onsuccess=function(){ resolve(rq.result||[]); };
        rq.onerror=function(){ reject(rq.error); };
      });
    });
  }
  function normalizeFotos(arr){
    if(!Array.isArray(arr)) return [];
    return arr.map(function(f){
      if(typeof f==="string") return { src:f, orig:f, desc:"", rot:0, crop:null };
      return { src:f.src, orig:f.orig||f.src, desc:f.desc||"", rot:f.rot||0, crop:f.crop||null };
    }).filter(function(f){ return /^data:image\//.test(f.src) && /^data:image\//.test(f.orig); }); // só imagem embutida; nada de endereço externo
  }
  function normalizeRecords(arr){
    if(!Array.isArray(arr)) return [];
    arr.forEach(function(r){
      r.fotos = normalizeFotos(Array.isArray(r.fotos)?r.fotos:(r.foto?[r.foto]:[]));
    });
    return arr;
  }
  function migrateLegacy(){
    try{
      var raw=localStorage.getItem(STORAGE_KEY);
      if(!raw) return Promise.resolve();
      var old=normalizeRecords(JSON.parse(raw));
      if(!old.length) return Promise.resolve();
      return dbGetAll(DB_STORE).then(function(existing){
        if(existing && existing.length) return;
        return dbPutAll(old, []);
      }).then(function(){
        try{ localStorage.removeItem(STORAGE_KEY); }catch(e){}
      });
    }catch(e){ return Promise.resolve(); }
  }
  async function initStorage(){
    await migrateLegacy();
    var d={ records:normalizeRecords(await dbGetAll(DB_STORE)), inventarios:await dbGetAll(DB_INV), sinc:sinc };
    Object.keys(sinc).forEach(function(k){ delete sinc[k]; });
    (await dbGetAll(DB_SINC)).forEach(function(x){ sinc[x.k]=x.v; });
    gravados={ b:{}, i:{} };
    d.records.forEach(function(r){ gravados.b[r.id]=impressao(r); });
    d.inventarios.forEach(function(i){ gravados.i[i.id]=i.nome; });
    return d;
  }

  P.banco={ carregar:initStorage, salvarTudo:dbPutAll, apagarTudo:apagarTudo, resumo:resumo, impressao:impressao, normalizeFotos:normalizeFotos };

})();
