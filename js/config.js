/* Endereço da nuvem. A chave "publishable" é feita para ficar no site: quem protege os dados são as
   regras de linha (RLS) em supabase/schema.sql. Nunca coloque aqui a chave secret ou service_role.
   Com url vazia, o app funciona só no aparelho, sem conta. */
window.Plaqueta = window.Plaqueta || {};
window.Plaqueta.config = {
  url: "https://ydmglebtyaqtzajnjsre.supabase.co",
  chave: "sb_publishable_8Acf6tlAczrsBHW7U4hoPg_yPWOHdlw"
};
