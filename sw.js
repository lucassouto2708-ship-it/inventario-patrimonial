/* Guarda o app para abrir sem internet. Rede primeiro: com sinal, sempre a versão nova.
   Só cuida dos arquivos do site; os bens ficam no IndexedDB. */
var CACHE = "plaqueta-6";
var ARQUIVOS = ["./", "css/app.css", "fontes/inter.woff2", "js/jspdf.umd.min.js", "js/util.js", "js/banco.js",
  "js/relatorio.js", "js/supabase.js", "js/config.js", "js/nuvem.js", "js/app.js", "icones/icone.svg", "icones/icone-192.png", "manifest.webmanifest"];

self.addEventListener("install", function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){ return c.addAll(ARQUIVOS.map(function(a){ return new Request(a, {cache:"reload"}); })); }).then(function(){ return self.skipWaiting(); }));
});
self.addEventListener("activate", function(e){
  // O endereço github.io é dividido com outros projetos: apaga só os caches deste app.
  e.waitUntil(caches.keys().then(function(ks){
    return Promise.all(ks.filter(function(k){ return k.indexOf("plaqueta-")===0 && k!==CACHE; }).map(function(k){ return caches.delete(k); }));
  }).then(function(){ return self.clients.claim(); }));
});
self.addEventListener("fetch", function(e){
  var url=new URL(e.request.url);
  if(e.request.method!=="GET" || url.origin!==location.origin) return;
  var chave=url.origin+url.pathname; // sem o ?v=: guarda só a versão mais nova de cada arquivo
  // no-cache: confere com o servidor, para não misturar arquivos de versões diferentes.
  e.respondWith(fetch(e.request, {cache:"no-cache"}).then(function(r){
    if(r.ok){ var copia=r.clone(); e.waitUntil(caches.open(CACHE).then(function(c){ return c.put(chave, copia); })); }
    return r;
  }).catch(function(){ return caches.match(chave).then(function(r){ return r || Response.error(); }); }));
});
