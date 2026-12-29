import test from "node:test";
import assert from "node:assert/strict";
import { createTestHarness } from "wrangler";
import { lerCalendario, linkValido } from "./src/index.js";

const dia = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const ev = (a, b, extra = "") => `BEGIN:VEVENT\r\nDTEND;VALUE=DATE:${b.replaceAll("-", "")}\r\nDTSTART;VALUE=DATE:${a.replaceAll("-", "")}\r\nSUMMARY:Reserved\r\nDESCRIPTION:Reservation URL: https://www.airbnb.com/hosting/reservations/de\r\n tails/SEGREDO\\nPhone Number (Last 4 Digits): 1234\r\n${extra}END:VEVENT\r\n`;
const cal = (...e) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${e.join("")}END:VCALENDAR\r\n`;
const LINK = "https://www.airbnb.com.br/calendar/ical/1.ics?s=abc";

test("junta períodos, ignora passado e cancelado", () => {
  const t = cal(ev("2027-01-12", "2027-01-15"), ev("2027-01-10", "2027-01-12"), ev("2026-01-01", "2026-01-05"), ev("2027-02-01", "2027-02-03", "STATUS:CANCELLED\r\n"), ev("2026-12-27", "2026-12-31"));
  assert.deepEqual(lerCalendario(t, "2026-12-29"), [["2026-12-29", "2026-12-31"], ["2027-01-10", "2027-01-15"]]);
  assert.throws(() => lerCalendario("<html>erro</html>", "2026-12-29"));
});

test("só aceita link de calendário do Airbnb", () => {
  assert.ok(linkValido(LINK));
  assert.ok(linkValido("https://pt.airbnb.com/calendar/ical/1.ics?t=x"));
  for (const l of [undefined, "", "http://www.airbnb.com/calendar/ical/1.ics", "https://airbnb.com.golpe.net/calendar/ical/1.ics", "https://falsoairbnb.com/calendar/ical/1.ics"]) assert.equal(linkValido(l), false);
});

// O simulador passa as buscas do serviço por este fetch, então nada sai para a internet.
const real = globalThis.fetch;
const subir = async (t, link, airbnb) => {
  globalThis.fetch = async (alvo, op) => {
    const url = String(alvo?.url ?? alvo);
    return url.includes("/calendar/ical/") ? airbnb() : real(alvo, op);
  };
  const s = createTestHarness({ workers: [{ configPath: "./wrangler.jsonc", secrets: { AIRBNB_ICAL: link } }] });
  t.after(async () => { await s.close(); globalThis.fetch = real; });
  await s.listen();
  return s;
};
const pedir = (s, origem = "https://musashidev23.github.io") => s.fetch("/ocupadas", { headers: { origin: origem } });

test("serviço completo", async (t) => {
  let n = 0, cai = false;
  const mf = await subir(t, LINK, () => { n++; return cai ? new Response("erro", { status: 500 }) : new Response(cal(ev(dia(5), dia(8)))); });
  const r = await pedir(mf);
  const texto = await r.text();
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(texto).ocupadas, [[dia(5), dia(8)]]);
  assert.ok(!/SEGREDO|1234|Reserved/.test(texto));
  assert.equal(r.headers.get("access-control-allow-origin"), "https://musashidev23.github.io");
  assert.equal((await pedir(mf, "https://outro.com")).headers.get("access-control-allow-origin"), null);
  assert.equal(n, 1, "a segunda visita usa a cópia guardada");
  // Airbnb fora do ar: usa a cópia por até 24 h
  const kv = (await mf.getWorker().getEnv()).AGENDA;
  cai = true;
  const guarda = (h) => kv.put("agenda", JSON.stringify({ t: Date.now() - h * 36e5, ocupadas: [["2027-03-01", "2027-03-04"]] }));
  await guarda(2);
  assert.equal((await pedir(mf)).status, 200);
  await guarda(25);
  assert.equal((await pedir(mf)).status, 503);
});

test("sem o link, avisa e não quebra", async (t) => {
  const mf = await subir(t, "", () => new Response("nunca"));
  const r = await pedir(mf);
  assert.equal(r.status, 503);
  assert.equal((await r.json()).erro, "falta_o_link");
});
