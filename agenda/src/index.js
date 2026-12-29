// Agenda do flat: lê o calendário do Airbnb e devolve só as noites ocupadas.
// O link do calendário fica no segredo AIRBNB_ICAL, nunca neste arquivo.
const ORIGENS = [
  "https://musashidev23.github.io",
  "https://locacaocaldas.com.br",
  "https://www.locacaocaldas.com.br",
];
const VALIDADE = 15 * 60 * 1000; // busca de novo no Airbnb a cada 15 minutos
const LIMITE = 24 * 60 * 60 * 1000; // depois de 24 h sem atualizar, para de mostrar
const TAMANHO = 1_000_000;

export const linkValido = (link) => {
  try {
    const u = new URL(link);
    return u.protocol === "https:" && /(^|\.)airbnb\.[a-z]{2,3}(\.[a-z]{2})?$/.test(u.hostname) && u.pathname.includes("/calendar/ical/");
  } catch {
    return false;
  }
};

const data = (v) => (/^\d{8}/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` : "");

// Devolve [[início, fim], ...]. O fim é o dia da saída, que já está livre.
export function lerCalendario(texto, hoje) {
  if (!texto.trimStart().startsWith("BEGIN:VCALENDAR") || !texto.includes("END:VCALENDAR")) throw new Error("calendario_invalido");
  const periodos = [];
  let ev = null;
  for (const linha of texto.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
    if (linha === "BEGIN:VEVENT") ev = {};
    else if (linha === "END:VEVENT") {
      if (ev?.a && ev.b > ev.a && ev.b > hoje && !ev.cancelado) periodos.push([ev.a < hoje ? hoje : ev.a, ev.b]);
      ev = null;
    } else if (ev) {
      const i = linha.indexOf(":");
      const nome = linha.slice(0, i).split(";")[0];
      const valor = linha.slice(i + 1).trim();
      if (nome === "DTSTART") ev.a = data(valor);
      else if (nome === "DTEND") ev.b = data(valor);
      else if (nome === "STATUS" && valor === "CANCELLED") ev.cancelado = true;
    }
  }
  periodos.sort((x, y) => (x[0] < y[0] ? -1 : 1));
  const juntos = [];
  for (const [a, b] of periodos) {
    const u = juntos.at(-1);
    if (u && a <= u[1]) u[1] = b > u[1] ? b : u[1];
    else juntos.push([a, b]);
  }
  return juntos;
}

const hojeBR = (t) => new Date(t).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

async function buscar(link, agora) {
  const r = await fetch(link, { signal: AbortSignal.timeout(8000), headers: { accept: "text/calendar" } });
  if (!r.ok) throw new Error(`airbnb_${r.status}`);
  if (Number(r.headers.get("content-length") ?? 0) > TAMANHO) throw new Error("grande_demais");
  const texto = await r.text();
  if (texto.length > TAMANHO) throw new Error("grande_demais");
  return { t: agora, ocupadas: lerCalendario(texto, hojeBR(agora)) };
}

export default {
  async fetch(req, env, ctx) {
    const origem = req.headers.get("origin");
    const cab = { "content-type": "application/json; charset=utf-8", vary: "Origin", "x-content-type-options": "nosniff" };
    if (ORIGENS.includes(origem)) cab["access-control-allow-origin"] = origem;
    const json = (corpo, status, cache) => new Response(JSON.stringify(corpo), { status, headers: { ...cab, "cache-control": cache } });

    if (new URL(req.url).pathname !== "/ocupadas") return json({ ok: false, erro: "nao_encontrado" }, 404, "no-store");
    if (req.method !== "GET") return json({ ok: false, erro: "metodo" }, 405, "no-store");
    if (!linkValido(env.AIRBNB_ICAL)) return json({ ok: false, erro: "falta_o_link" }, 503, "no-store");

    const agora = Date.now();
    let dados = await env.AGENDA.get("agenda", "json");
    if (!dados || agora - dados.t > VALIDADE) {
      try {
        dados = await buscar(env.AIRBNB_ICAL, agora);
        ctx.waitUntil(env.AGENDA.put("agenda", JSON.stringify(dados)));
      } catch (e) {
        // O link é secreto: registra só o motivo.
        console.error(JSON.stringify({ evento: "falha_ao_ler_airbnb", motivo: String(e?.message).slice(0, 40) }));
      }
    }
    if (!dados || agora - dados.t > LIMITE) return json({ ok: false, erro: "indisponivel" }, 503, "no-store");
    return json({ ok: true, atualizado: new Date(dados.t).toISOString(), ocupadas: dados.ocupadas }, 200, "public, max-age=300");
  },
};
