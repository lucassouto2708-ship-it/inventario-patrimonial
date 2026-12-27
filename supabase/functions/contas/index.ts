// Edge Function "contas": o administrador cria acessos, troca senha e bloqueia, de dentro do app.
// A função confere a sessão e o papel de quem chama, com "Verify JWT" ligado ou desligado no painel.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const responder = (corpo, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cors, "Content-Type": "application/json" } });

function chaveDeServico() {
  const antiga = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (antiga) return antiga;
  return Object.values(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"))[0];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return responder({ erro: "Método não permitido." }, 405);
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL"), chaveDeServico(), { auth: { persistSession: false, autoRefreshToken: false } });

    // Quem está chamando? O papel vem do banco, nunca do que o app diz.
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer /i, "");
    const { data: quem } = await db.auth.getUser(token);
    if (!quem?.user) return responder({ erro: "Sessão inválida. Entre de novo." }, 401);
    const { data: eu } = await db.from("perfis").select("equipe_id,papel,ativo").eq("id", quem.user.id).maybeSingle();
    if (!eu || !eu.ativo || eu.papel !== "admin") return responder({ erro: "Só o administrador pode mexer nas contas." }, 403);

    const { acao, id, email, senha, tipo, ativo } = await req.json();

    if (acao === "listar") {
      const { data, error } = await db.from("perfis").select("id,email,papel,ativo,principal,equipe_id").order("email");
      if (error) throw error;
      const { data: logins } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
      const acesso = Object.fromEntries((logins?.users || []).map((u) => [u.id, u.last_sign_in_at || null]));
      return responder({ contas: data.map((c) => ({
        id: c.id, email: c.email, papel: c.papel, ativo: c.ativo, principal: c.principal,
        mesmaEquipe: c.equipe_id === eu.equipe_id, eu: c.id === quem.user.id, ultimoAcesso: acesso[c.id] || null,
      })) });
    }

    if (acao === "criar" || acao === "senha") {
      if (typeof senha !== "string" || senha.length < 8) return responder({ erro: "A senha precisa de pelo menos 8 caracteres." }, 400);
    }

    if (acao === "criar") {
      const novoEmail = String(email || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+$/.test(novoEmail)) return responder({ erro: "Usuário inválido. Use letras, números, ponto ou traço." }, 400);
      if (!["proprio", "equipe", "admin"].includes(tipo)) return responder({ erro: "Escolha o tipo de conta." }, 400);
      // email_confirm: a conta já nasce liberada. Nenhum e-mail é enviado nem verificado.
      const { data: novo, error } = await db.auth.admin.createUser({ email: novoEmail, password: senha, email_confirm: true });
      if (error) {
        if (/already|exists/i.test(error.message)) return responder({ erro: "Já existe uma conta com esse usuário." }, 400);
        if (/password/i.test(error.message)) return responder({ erro: "Senha recusada. Use letras e números." }, 400);
        throw error;
      }
      // Toda conta nasce com equipe própria (gatilho no banco); aqui ela passa para a de quem criou, se for o caso.
      if (tipo !== "proprio") {
        const { data: p } = await db.from("perfis").select("equipe_id").eq("id", novo.user.id).single();
        const { error: e2 } = await db.from("perfis").update({ equipe_id: eu.equipe_id, papel: tipo === "admin" ? "admin" : "membro" }).eq("id", novo.user.id);
        if (e2) {
          await db.auth.admin.deleteUser(novo.user.id); // não deixa conta pela metade
          throw e2;
        }
        await db.from("equipes").delete().eq("id", p.equipe_id);
      }
      return responder({ ok: true });
    }

    // Daqui para baixo mexe numa conta existente: nunca na própria (para ninguém se trancar fora) nem na principal.
    const { data: alvo } = await db.from("perfis").select("id,principal").eq("id", String(id || "")).maybeSingle();
    if (!alvo) return responder({ erro: "Conta não encontrada." }, 404);
    if (alvo.id === quem.user.id) return responder({ erro: "Para mudar a sua conta, toque na nuvem, no topo." }, 403);
    if (alvo.principal) return responder({ erro: "A conta principal não pode ser alterada por outra pessoa." }, 403);

    if (acao === "senha") {
      const { error } = await db.auth.admin.updateUserById(alvo.id, { password: senha });
      if (error) return responder({ erro: "Senha recusada. Use letras e números." }, 400);
      return responder({ ok: true });
    }
    if (acao === "bloquear") {
      // ativo = false fecha os dados na hora; o ban impede novo login.
      const { error } = await db.from("perfis").update({ ativo: ativo === true }).eq("id", alvo.id);
      if (error) throw error;
      const { error: e2 } = await db.auth.admin.updateUserById(alvo.id, { ban_duration: ativo === true ? "none" : "876000h" });
      if (e2) throw e2;
      return responder({ ok: true });
    }
    return responder({ erro: "Ação desconhecida." }, 400);
  } catch (e) {
    console.error(e);
    return responder({ erro: "Erro no servidor. Tente de novo." }, 500);
  }
});
