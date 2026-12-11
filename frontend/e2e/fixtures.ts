/**
 * Every e2e test uses this `test`: it fails the test when the browser reports a
 * Content-Security-Policy violation on any page, so a policy that silently
 * blocks a script, a style, the live stream or speech cannot pass (SPEC 04
 * section 4.5). It also hides the voice bank's manifest by default.
 */
import { test as base, expect } from "@playwright/test";

export * from "@playwright/test";

export const test = base.extend({
  page: async ({ page }, use) => {
    const violations: string[] = [];
    page.on("console", (message) => {
      if (/Content Security Policy|Content-Security-Policy|Refused to (load|execute|apply|connect|frame)/i.test(message.text())) {
        violations.push(message.text());
      }
    });
    // The Chalán's voice bank (SPEC 05): tests hear the phone's voice unless they
    // serve their own clips (voice.spec.ts), whatever frontend/public/voz/ holds.
    await page.route("**/voz/manifest.json", (route) => route.fulfill({ status: 404, body: "Not found" }));
    await page.addInitScript(() => {
      document.addEventListener("securitypolicyviolation", (e) => {
        console.error(`Content-Security-Policy violation: ${e.violatedDirective} ${e.blockedURI}`);
      });
    });
    await use(page);
    expect(violations, "Content-Security-Policy violations").toEqual([]);
  },
});

export { expect };
