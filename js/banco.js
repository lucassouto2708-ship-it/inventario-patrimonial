(function(){
  "use strict";
  var P = window.Plaqueta = window.Plaqueta || {};

  /* Única porta de entrada e saída dos dados.
     Para ligar um servidor, troque só este arquivo e mantenha P.banco com
     carregar() e salvarTudo(lista), ambos devolvendo Promise. */
  var STORAGE_KEY = "tombamento_bens_v2"; // versão antiga, em localStorage

  /* ---------- Banco local grátis: IndexedDB (sem cadastro) ---------- */
  var DB_NAME="tombamento_bens_db", DB_STORE="bens";
  var dbPromise=null;
  function openDB(){
    if(dbPromise) return dbPromise;
    dbPromise=new Promise(function(resolve,reject){
      var req=indexedDB.open(DB_NAME,1);
      req.onupgradeneeded=function(e){
        var db=e.target.result;
        if(!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE,{keyPath:"id"});
      };
      req.onsuccess=function(e){ resolve(e.target.result); };
      req.onerror=function(){ reject(req.error); };
    });
    return dbPromise;
  }
  function dbPutAll(items){
    return openDB().then(function(db){
      return new Promise(function(resolve,reject){
        var tx=db.transaction(DB_STORE,"readwrite");
        var store=tx.objectStore(DB_STORE);
        store.clear();
        tx.oncomplete=function(){ resolve(); };
        tx.onerror=tx.onabort=function(){ reject(tx.error); };
        // Se um item falhar, desfaz também o clear(): o que já estava salvo não se perde.
        try{ items.forEach(function(it){ store.put(it); }); }
        catch(e){ tx.abort(); reject(e); }
      });
    });
  }
  function dbGetAll(){
    return openDB().then(function(db){
      return new Promise(function(resolve,reject){
        var rq=db.transaction(DB_STORE).objectStore(DB_STORE).getAll();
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
    }).filter(function(f){ return f.src; });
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
      return dbGetAll().then(function(existing){
        if(existing && existing.length) return;
        return dbPutAll(old);
      }).then(function(){
        try{ localStorage.removeItem(STORAGE_KEY); }catch(e){}
      });
    }catch(e){ return Promise.resolve(); }
  }
  async function initStorage(){
    try{
      await migrateLegacy();
      return normalizeRecords(await dbGetAll());
    }catch(e){ return []; }
  }

  P.banco={ carregar:initStorage, salvarTudo:dbPutAll, normalizeFotos:normalizeFotos };

})();
