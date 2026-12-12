// Issue 134: the page's Content Security Policy (index.html) allows no inline
// style. A ticket redrawn in place with a new line colour must keep the colour
// and log no CSP refusal (the runner fails a case on any console error).
//
// The refusal Trenton's WebKit phone logged in the simulation on every load
// came from Playwright itself: on WebKit its screenshot adds a <style> element
// to the page (to sync animations), which the CSP refuses. A real Safari never
// does that. In the WebKit slice the runner sets aside that one refusal while a
// screenshot is being taken (tests/e2e/run.cjs); this case runs in Chrome.

const assert = require("node:assert/strict");
const { WITH_PLAN, open, advance, until } = require("./helpers.cjs");

const DAY = "2037-12-12";
const OLD_COLOUR = "#9ACD32"; // tests/fixtures/plan.json, Dec 12
const NEW_COLOUR = "#E60012";

module.exports = [
  {
    name: "a ticket redrawn with a new line colour keeps it, with no CSP refusal",
    async run({ page }) {
      const backend = await open(page, { seed: WITH_PLAN, tab: "days" });
      await until(() => page.evaluate(() => document.querySelectorAll("article.tk").length > 0), "the tickets are drawn");
      // Mark the day's ticket, so the check below knows it was patched in place, not replaced.
      const marked = await page.evaluate((colour) => {
        const tk = [...document.querySelectorAll("article.tk")].find((t) => t.style.getPropertyValue("--line").trim() === colour);
        if (tk) tk.dataset.e2eSame = "1";
        return !!tk;
      }, OLD_COLOUR);
      assert.ok(marked, "the day's ticket has its line colour");

      const r = await backend.handle({ key: "test-key", actor: "Aron", via: "app", action: "setDay", args: { date: DAY, patch: { lineColour: NEW_COLOUR } } });
      assert.equal(r.ok, true, JSON.stringify(r));
      await advance(page, backend, 20000);
      const after = await until(() => page.evaluate((OLD) => {
        const tk = document.querySelector('article.tk[data-e2e-same="1"]');
        const line = tk && tk.style.getPropertyValue("--line").trim();
        return line && line !== OLD ? { line, ink: tk.style.getPropertyValue("--line-ink").trim() } : null;
      }, OLD_COLOUR), "the same ticket takes the new colour");
      assert.deepEqual(after, { line: NEW_COLOUR, ink: "#FFFFFF" });
    },
  },
];
