(function(){
  "use strict";
  var P = window.Plaqueta = window.Plaqueta || {};

  /* Única porta de entrada e saída dos dados.
     Para ligar um servidor, troque só este arquivo e mantenha P.banco com
     carregar() -> { records, inventarios } e salvarTudo(records, inventarios),
     ambos devolvendo Promise. Cada bem aponta para o seu inventário por inventarioId. */
  var STORAGE_KEY = "tombamento_bens_v2"; // versão antiga, em localStorage

  /* ---------- Banco local grátis: IndexedDB (sem cadastro) ---------- */
  var DB_NAME="tombamento_bens_db", DB_STORE="bens", DB_INV="inventarios";
  var dbPromise=null;
  function openDB(){
    if(dbPromise) return dbPromise;
    dbPromise=new Promise(function(resolve,reject){
      var req=indexedDB.open(DB_NAME,2);
      req.onupgradeneeded=function(e){
        var db=e.target.result;
        if(!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE,{keyPath:"id"});
        if(!db.objectStoreNames.contains(DB_INV)) db.createObjectStore(DB_INV,{keyPath:"id"});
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
  function dbPutAll(items, inventarios){
    return openDB().then(function(db){
      return new Promise(function(resolve,reject){
        var tx=db.transaction([DB_STORE,DB_INV],"readwrite");
        var store=tx.objectStore(DB_STORE), inv=tx.objectStore(DB_INV);
        store.clear(); inv.clear();
        tx.oncomplete=function(){ resolve(); };
        tx.onerror=tx.onabort=function(){ reject(tx.error); };
        // Se um item falhar, desfaz também o clear(): o que já estava salvo não se perde.
        try{
          items.forEach(function(it){ store.put(it); });
          inventarios.forEach(function(it){ inv.put(it); });
        }
        catch(e){ tx.abort(); reject(e); }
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
    return { records:normalizeRecords(await dbGetAll(DB_STORE)), inventarios:await dbGetAll(DB_INV) };
  }

  P.banco={ carregar:initStorage, salvarTudo:dbPutAll, normalizeFotos:normalizeFotos };

})();
