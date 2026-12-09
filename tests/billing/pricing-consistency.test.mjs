import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { transformSync } from "esbuild";
import { BILLING_PLANS } from "../../src/server/billing/types.ts";

const ROOT = process.cwd();

function loadPricingPlansFromClientFile(relativePath) {
  const source = fs.readFileSync(path.join(ROOT, relativePath), "utf8");
  const strippedImports = source
    .split(/\r?\n/)
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");

  const { code } = transformSync(strippedImports, {
    loader: "ts",
    format: "cjs",
    target: "es2022",
  });

  const sandbox = {
    exports: {},
    module: { exports: {} },
    console,
  };
  sandbox.module.exports = sandbox.exports;

  // Stub minimal browser globals in case trailing helper functions inspect types
  vm.runInNewContext(code, sandbox, { filename: relativePath });
  const exported = sandbox.module.exports.HEALTH_PRICING_PLANS ?? sandbox.exports.HEALTH_PRICING_PLANS;
  assert.ok(Array.isArray(exported), `${relativePath} must export HEALTH_PRICING_PLANS`);
  return exported;
}

function walkSourceFiles(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkSourceFiles(full));
    } else if (/\.(ts|tsx|js|jsx|html)$/i.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

test("HEALTH_PRICING_PLANS (stripe.ts & billing.ts) match backend BILLING_PLANS single source of truth", () => {
  const stripePlans = JSON.parse(JSON.stringify(loadPricingPlansFromClientFile("src/lib/stripe.ts")));
  const billingPlans = JSON.parse(JSON.stringify(loadPricingPlansFromClientFile("src/lib/billing.ts")));

  assert.deepEqual(stripePlans, billingPlans, "src/lib/stripe.ts and src/lib/billing.ts must stay identical");

  const expectedIds = Object.keys(BILLING_PLANS).sort();
  assert.deepEqual(
    stripePlans.map((p) => p.id).sort(),
    expectedIds,
    "Frontend plans must match backend BILLING_PLANS tiers"
  );

  for (const plan of stripePlans) {
    const backend = BILLING_PLANS[plan.id];
    assert.ok(backend, `Missing backend plan for ${plan.id}`);
    assert.equal(plan.priceMonthly, backend.monthlyBrl, `${plan.id} monthly BRL mismatch`);
    assert.equal(
      plan.priceYearlyMonthlyEquivalent,
      backend.yearlyMonthlyEquivalentBrl,
      `${plan.id} yearly equivalent BRL mismatch`
    );
    assert.equal(plan.priceMonthlyUsd, backend.monthlyUsd, `${plan.id} monthly USD mismatch`);
    assert.equal(
      plan.priceYearlyMonthlyEquivalentUsd,
      backend.yearlyMonthlyEquivalentUsd,
      `${plan.id} yearly equivalent USD mismatch`
    );
  }
});

test("server.ts Stripe checkout unitAmount cents match BILLING_PLANS USD amounts", () => {
  const serverSource = fs.readFileSync(path.join(ROOT, "server.ts"), "utf8");
  const checkoutStart = serverSource.indexOf('app.post("/api/stripe/create-checkout"');
  assert.ok(checkoutStart !== -1, "server.ts must define /api/stripe/create-checkout");
  const snippet = serverSource.slice(checkoutStart, checkoutStart + 1600);

  const familyMatch = snippet.match(/targetPlan === "family"\s*\?\s*\(isYearly \?\s*(\d+)\s*:\s*(\d+)\)\s*:\s*\(isYearly \?\s*(\d+)\s*:\s*(\d+)\)/);
  assert.ok(familyMatch, "Could not locate Stripe unitAmount branch in /api/stripe/create-checkout");

  const familyYearlyCents = Number(familyMatch[1]);
  const familyMonthlyCents = Number(familyMatch[2]);
  const individualYearlyCents = Number(familyMatch[3]);
  const individualMonthlyCents = Number(familyMatch[4]);

  assert.equal(familyMonthlyCents, Math.round(BILLING_PLANS.family.monthlyUsd * 100));
  assert.equal(familyYearlyCents, Math.round(BILLING_PLANS.family.yearlyMonthlyEquivalentUsd * 12 * 100));
  assert.equal(individualMonthlyCents, Math.round(BILLING_PLANS.individual.monthlyUsd * 100));
  assert.equal(individualYearlyCents, Math.round(BILLING_PLANS.individual.yearlyMonthlyEquivalentUsd * 12 * 100));
});

test("index.html JSON-LD offers match BILLING_PLANS without legacy 29,90 or 0.00 prices", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const ldMatches = [...html.matchAll(/<script\s+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)];
  assert.ok(ldMatches.length > 0, "index.html must contain application/ld+json");

  let foundOffer = false;
  for (const match of ldMatches) {
    const parsed = JSON.parse(match[1]);
    const graph = Array.isArray(parsed["@graph"]) ? parsed["@graph"] : [parsed];
    for (const node of graph) {
      if (node && node.offers) {
        foundOffer = true;
        assert.equal(node.offers.priceCurrency, "BRL");
        assert.equal(
          Number(node.offers.price),
          BILLING_PLANS.individual.monthlyBrl,
          "JSON-LD offers.price must match Individual monthly BRL price"
        );
        assert.notEqual(String(node.offers.price), "0.00");
        assert.ok(
          String(node.offers.description).includes(`R$ ${BILLING_PLANS.individual.monthlyBrl}/mês`),
          "JSON-LD offer description must cite actual Individual monthly BRL price"
        );
        assert.ok(
          String(node.offers.description).includes(`R$ ${BILLING_PLANS.family.monthlyBrl}/mês`),
          "JSON-LD offer description must cite actual Family monthly BRL price"
        );
        assert.equal(String(node.offers.description).includes("29,90"), false);
      }
    }
  }
  assert.ok(foundOffer, "Expected SoftwareApplication/Product offers in index.html JSON-LD");
});

test("Runtime frontend and index.html contain zero legacy prices or prohibited commercial claims", () => {
  const files = [
    path.join(ROOT, "index.html"),
    ...walkSourceFiles(path.join(ROOT, "src")),
  ];

  const forbiddenPatterns = [
    { name: "Legacy R$ 19", regex: /R\$\s*19(?:[.,]00)?(?![\d])/i },
    { name: "Legacy R$ 35", regex: /R\$\s*35(?:[.,]00)?(?![\d])/i },
    { name: "Legacy 29,90 / 59,90", regex: /(?:29,90|59,90)/ },
    { name: "Unverified 10,000 patients claim", regex: /(?:10\.000|10,000)\s*(?:pacientes|patients)/i },
    { name: "Unlimited AI promise", regex: /(?:IA\s+ilimitada|Assistente\s+Clínico\s+Ilimitado|Acesso\s+ilimitado\s+ao\s+seu\s+prontuário)/i },
  ];

  const violations = [];
  for (const file of files) {
    const content = fs.readFileSync(file, "utf8");
    const rel = path.relative(ROOT, file);
    for (const rule of forbiddenPatterns) {
      if (rule.regex.test(content)) {
        violations.push(`${rel}: matched ${rule.name}`);
      }
    }
  }

  assert.deepEqual(violations, [], `Consistency violations found:\n${violations.join("\n")}`);
});
