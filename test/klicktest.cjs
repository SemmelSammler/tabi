// Klick-Test wie ein Mensch: node test/klicktest.cjs
// Startet den Testserver, öffnet die App als „Computer“ und als „iPhone“, lädt eine ausgedachte Testreise,
// trägt Ausgaben ein, tauscht eine Aktivität, richtet den Abgleich ein und prüft:
// 1. Alles kommt auf dem anderen Gerät an. 2. Gleichzeitige Einträge auf beiden Geräten gehen nicht verloren.
// Screenshots landen in test/bilder/.
const { chromium, devices } = require("playwright"), { spawn, execSync } = require("child_process"), path = require("path"), fs = require("fs");
const root = path.join(__dirname, ".."), port = 8799, url = "http://localhost:" + port + "/";
const reise = path.join(__dirname, "reise-test.json");
(async () => {
  execSync("node build.cjs", { cwd: root, stdio: "pipe" });
  const srv = spawn("node", ["tools/server.mjs", String(port)], { cwd: root, stdio: "pipe" });
  await new Promise((r) => srv.stdout.once("data", r));
  const out = path.join(__dirname, "bilder"); fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch(), fehler = [];
  const ok = (c, t) => { console.log((c ? "✓ " : "✗ ") + t); if (!c) fehler.push(t); };
  async function ausgabe(p, betrag, payer, fuer, text) {
    await p.click("#fab"); await p.fill("#eBetrag", String(betrag));
    if (payer) await p.click(`.sheet [data-payer="${payer}"]`);
    if (fuer) await p.click(`.sheet [data-fuer="${fuer}"]`);
    await p.fill("#eNotiz", text); await p.click('#expForm button[type="submit"]');
  }
  try {
    const pc = await (await b.newContext({ viewport: { width: 1200, height: 800 } })).newPage();
    const ph = await (await b.newContext({ ...devices["iPhone 13"], colorScheme: "dark" })).newPage();
    for (const p of [pc, ph]) p.on("pageerror", (e) => fehler.push(e.message));

    // Computer: Reise laden, Testdatum, Ausgabe, Tausch, Abgleich einrichten
    await pc.goto(url);
    const [fc] = await Promise.all([pc.waitForEvent("filechooser"), pc.click('button:text-is("Reisedatei laden")')]);
    await fc.setFiles(reise);
    await pc.waitForSelector("text=Testreise");
    await pc.click('[data-tab="mehr"]'); await pc.fill("#simDate", "2030-12-18"); await pc.dispatchEvent("#simDate", "change");
    await pc.click('[data-tab="heute"]');
    await ausgabe(pc, 12000, "J", "beide", "Ramen");
    await pc.click('main [data-row*="Rathaus"]'); await pc.click(".sheet [data-swap]"); await pc.click('.sheet [data-reason="regen"]');
    await pc.click(".sheet [data-pick]");
    ok(await pc.locator("main .li-main .s", { hasText: "statt Aussicht Rathaus" }).count() === 1, "Aktivität getauscht");
    // To-do bearbeiten und neu anlegen
    await pc.click('[data-tab="mehr"]'); await pc.click('[data-tedit="t1"] .li-main'); await pc.fill("#tTitel", "Reisepass + Visum prüfen"); await pc.fill("#tDue", "2030-12-05"); await pc.click("#tOk");
    await pc.click('[data-tedit="neu"]'); await pc.fill("#tTitel", "Yen wechseln"); await pc.click("#tOk");
    await pc.click('[data-tcheck="t2"]');
    ok(await pc.locator("text=Reisepass + Visum prüfen").count() === 1 && await pc.locator("text=Yen wechseln").count() === 1, "To-do geändert und neu angelegt");
    await pc.click('[data-tab="heute"]');
    await pc.click('[data-tab="mehr"]'); await pc.click('button:text-is("Neu einrichten")');
    const key = (await pc.locator(".key").innerText()).trim();
    await pc.waitForTimeout(3500);

    // iPhone: verbinden → alles da
    await ph.goto(url); await ph.click('button:text-is("Mit Schlüssel verbinden")'); await ph.fill("#f-key", key.toLowerCase()); await ph.click('#kOk');
    await ph.waitForSelector("text=bis zum Abflug", { timeout: 8000 });
    await ph.click('[data-tab="geld"]'); await ph.click('[data-geld="ausgaben"]');
    ok(await ph.locator("text=Ramen").count() > 0, "Ausgabe vom Computer ist auf dem iPhone");
    await ph.click('[data-tab="plan"]');
    ok(await ph.locator("text=geändert").count() > 0, "Tausch vom Computer ist auf dem iPhone");
    await ph.click('[data-tab="mehr"]');
    ok(await ph.locator("text=Yen wechseln").count() === 1, "To-dos vom Computer sind auf dem iPhone");
    const lage = await ph.evaluate(() => ({ unten: document.querySelector(".tabs").getBoundingClientRect().bottom, hoehe: innerHeight, breit: document.documentElement.scrollWidth, sicht: innerWidth }));
    ok(Math.abs(lage.unten - lage.hoehe) < 1 && lage.breit <= lage.sicht, "Tab-Leiste sitzt ganz unten, nichts ragt seitlich raus");

    // Gleichzeitig: beide tragen etwas ein, bevor abgeglichen wird
    await ph.click('[data-tab="geld"]'); await ausgabe(ph, 3000, "L", "L", "Souvenir");
    await pc.click('[data-tab="geld"]'); await pc.click('[data-geld="ausgaben"]'); await ausgabe(pc, 4000, "G", "J", "Taxi");
    await pc.waitForTimeout(3800); await ph.waitForTimeout(3800);
    for (const p of [pc, ph]) { await p.click('[data-tab="mehr"]'); await p.click('button:text-is("Jetzt abgleichen")'); await p.waitForTimeout(1500); }
    await pc.click('button:text-is("Jetzt abgleichen")'); await pc.waitForTimeout(1500);
    for (const [p, n] of [[pc, "Computer"], [ph, "iPhone"]]) {
      await p.click('[data-tab="geld"]'); await p.click('[data-geld="ausgaben"]');
      ok(await p.locator("text=Souvenir").count() > 0 && await p.locator("text=Taxi").count() > 0, n + ": beide gleichzeitigen Einträge vorhanden");
    }
    await ph.click('[data-geld="abrechnung"]');
    const stand = await ph.locator(".hero .big").innerText();
    ok(stand.replace(/\s/g, "") === "22,94€", "Abrechnung stimmt (" + stand + ")");
    // Zu dritt: Gast eintragen, Gast zahlt 5.232 ¥ (= 30 €) für alle drei
    await ph.click('[data-tab="mehr"]'); await ph.fill("#gastName", "Kim"); await ph.dispatchEvent("#gastName", "change");
    await ph.click('[data-tab="geld"]'); await ph.click('[data-geld="ausgaben"]');
    await ph.click("#fab"); await ph.fill("#eBetrag", "5232"); await ph.click('.sheet [data-w="JPY"]'); await ph.click('.sheet [data-payer="P"]'); await ph.click('.sheet [data-fuer="alle"]');
    await ph.fill("#eNotiz", "Zug zu dritt"); await ph.screenshot({ path: path.join(out, "iphone-ausgabe-zu-dritt.png") }); await ph.click('#expForm button[type="submit"]');
    await ph.click('[data-geld="abrechnung"]');
    const txt = await ph.locator(".hero").innerText();
    ok(/Sam → Kim[\s\S]*20,00/.test(txt) && /Sam → Alex[\s\S]*12,94/.test(txt), "Abrechnung zu dritt stimmt (Sam → Kim 20,00 €, Sam → Alex 12,94 €)");
    await ph.click('.hero [data-tr="0"]'); await ph.click("#sOk");
    const txt2 = await ph.locator(".hero").innerText();
    ok(!/Kim/.test(txt2) && /12,94/.test(txt2), "Ausgleich an Kim eingetragen, Rest bleibt offen");
    await ph.screenshot({ path: path.join(out, "iphone-abrechnung.png") });
    await ph.click('[data-tab="akt"]'); await ph.screenshot({ path: path.join(out, "iphone-aktivitaeten.png") });
    await ph.click('[data-tab="heute"]'); await ph.screenshot({ path: path.join(out, "iphone-heute.png") });
    await pc.screenshot({ path: path.join(out, "computer.png") });
  } catch (e) { fehler.push(e.message); }
  await b.close(); srv.kill();
  console.log(fehler.length ? "✗ " + fehler.join("\n✗ ") : "✓ keine Fehler. Bilder: test/bilder/");
  process.exit(fehler.length ? 1 : 0);
})();
