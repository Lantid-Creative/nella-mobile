/**
 * Builds the store listing artwork from the real app.
 *
 * The screenshots are taken in a real Chromium browser at each store's exact
 * device resolution, driving the same UI a customer sees — no mock-ups, no
 * composited frames. That keeps the listing honest: every pixel is the app.
 *
 *   npm run build:app        # produce dist/
 *   npm run screenshots      # capture every size + build the Play graphics
 *
 * Chrome for Testing is reused from the Playwright cache when present; set
 * CHROME_PATH to override. In CI, run `npx playwright install chromium` first.
 */
import { createServer } from "node:http";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
} from "node:fs";
import { extname, join, resolve, normalize } from "node:path";
import { homedir } from "node:os";
import { chromium } from "playwright-core";
import sharp from "sharp";
import { frameScrollTop } from "./screenshot-frame.mjs";

const root = resolve(import.meta.dirname, "..");
const DIST = join(root, "dist");
const FASTLANE = join(root, "fastlane");
const APPLE_SHOTS = join(FASTLANE, "screenshots", "en-US");
const PLAY = join(FASTLANE, "metadata", "android", "en-US");
const PLAY_SHOTS = join(PLAY, "images", "phoneScreenshots");

/* --------------------------------------------------------------- devices -- */

/**
 * Fastlane maps an Apple screenshot to a display type by pixel size, and
 * 1320x2868 and 1290x2796 are the same 6.9"/6.7" slot — capture only one or
 * the upload collides. 6.5" is the legacy size App Store Connect still takes.
 *
 * `file` turns a scene name into the name it ships under: deliver sorts the
 * screenshots by filename, so the numeric prefix is the display order.
 */
const DEVICES = {
  "ios-6.9": {
    width: 440,
    height: 956,
    dpr: 3, // 1320 x 2868
    file: (scene) => join(APPLE_SHOTS, `${scene}.png`),
  },
  "ios-6.5": {
    width: 414,
    height: 896,
    dpr: 3, // 1242 x 2688
    file: (scene) => join(APPLE_SHOTS, `${scene}-65.png`),
  },
  "android-phone": {
    width: 360,
    height: 640,
    dpr: 3, // 1080 x 1920
    file: (scene) => join(PLAY_SHOTS, `${scene}.png`),
  },
};

/* ---------------------------------------------------------------- server -- */

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

/** Maps a URL path onto dist/, including the prerendered /auth and /chat pages. */
function resolveFile(urlPath) {
  const clean = normalize(decodeURIComponent(urlPath.split("?")[0])).replace(/^(\.\.[/\\])+/, "");
  const candidates = [
    join(DIST, clean),
    join(DIST, clean, "index.html"),
    join(DIST, `${clean}.html`),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function serve() {
  const server = createServer((req, res) => {
    const file = resolveFile(req.url ?? "/");
    if (!file) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
      return;
    }
    res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(res);
  });
  return new Promise((done) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      done({ server, origin: `http://127.0.0.1:${port}` });
    });
  });
}

/* ---------------------------------------------------------------- chrome -- */

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cache = join(homedir(), "Library", "Caches", "ms-playwright");
  if (existsSync(cache)) {
    for (const dir of readdirSync(cache).filter((d) => d.startsWith("chromium-"))) {
      const mac = join(
        cache,
        dir,
        "chrome-mac-arm64",
        "Google Chrome for Testing.app",
        "Contents",
        "MacOS",
        "Google Chrome for Testing",
      );
      if (existsSync(mac)) return mac;
      const linux = join(cache, dir, "chrome-linux", "chrome");
      if (existsSync(linux)) return linux;
    }
  }
  return undefined; // let Playwright find a managed browser
}

/* ---------------------------------------------------------------- scenes -- */

/**
 * A signed-in account, exactly as the app stores it after login. The session is
 * a real shape but its tokens never leave this browser: every API call below is
 * answered by the fixtures in `stubApi`, so the screenshots are the real UI with
 * believable data and no request ever reaches production.
 */
const ACCOUNT = {
  phone: "2348012345678",
  fullName: "Ada Obi",
  tier: 2,
  status: "ACTIVE",
  accountNumber: "1001701935",
  bankName: "VFD Microfinance Bank",
  onboardingComplete: true,
  kycStep: 2,
};

const SEED = `
  localStorage.setItem("nella.auth.v1", JSON.stringify({
    accessToken: "screenshot-token",
    refreshToken: "screenshot-refresh-token-000000000000",
    expiresAt: Date.now() + 1800000,
    user: ${JSON.stringify(ACCOUNT)}
  }));
  localStorage.setItem("nella.device.v1", "screenshot-device-0001");
  // The swipe-to-reply tip is a first-run coach mark; a store shot should not
  // carry it, so mark it as already dismissed.
  localStorage.setItem("nella.tip.swipe", "1");
`;

const API = "https://usenella.com/api/mobile/v1";

/* The account's money, kept consistent across every scene. */
const CARD = {
  id: "card_1",
  last4: "4821",
  expiry: "09/29",
  brand: "Verve",
  holder: "ADA OBI",
  status: "active",
  balanceKobo: 1250000,
  design: "curve:classic-blue",
  currency: "NGN",
};

/**
 * What Nella answers to each typed message. `POST /converse` is matched on the
 * text the scene sends, so each scene gets the reply the live service would
 * give it (types in src/lib/cards.ts, contract in docs/app-v2-contract.md).
 */
const CONVERSE = [
  [
    /card/i,
    {
      reply: "Here’s your Nella card.",
      cards: [{ kind: "virtual_card", card: CARD, eligible: true }],
      chips: ["Card transactions", "Fund my card"],
    },
  ],
  [
    /saving/i,
    {
      reply: "Your savings are growing nicely, Ada.",
      cards: [
        {
          kind: "savings",
          totalKobo: 18500000,
          plans: [
            {
              id: "p1",
              product: "Rent goal",
              kind: "goal",
              balanceKobo: 12000000,
              interestKobo: 84000,
              targetKobo: 30000000,
            },
            {
              id: "p2",
              product: "Locked 180 days",
              kind: "locked",
              balanceKobo: 5000000,
              interestKobo: 120000,
              ratePct: 3,
              maturesAt: "2027-04-02T00:00:00.000Z",
            },
            {
              id: "p3",
              product: "Anytime",
              kind: "anytime",
              balanceKobo: 1500000,
              interestKobo: 2100,
            },
          ],
          autosave: { amountKobo: 200000, frequency: "weekly", active: true },
        },
      ],
      chips: ["Add money", "Lock ₦50k for 6 months"],
    },
  ],
  [
    /spend|money go/i,
    {
      reply: "Here’s where your money went this month.",
      cards: [
        {
          kind: "spending",
          period: "month",
          label: "December so far",
          totalOutKobo: 14250000,
          totalInKobo: 21000000,
          categories: [
            { name: "Family", amountKobo: 5000000, count: 2 },
            { name: "Food", amountKobo: 4200000, count: 12 },
            { name: "Transport", amountKobo: 2600000, count: 9 },
            { name: "Bills", amountKobo: 2450000, count: 4 },
          ],
          topRecipients: [
            { name: "Mama", amountKobo: 5000000 },
            { name: "Chidi Okonkwo", amountKobo: 2500000 },
          ],
        },
      ],
      chips: ["Set a food budget", "Compare with November"],
    },
  ],
  [
    /ask|request/i,
    {
      reply: "Done — share this with Tunde and he can pay from any bank.",
      cards: [
        {
          kind: "payment_request",
          requests: [
            {
              id: "r1",
              code: "K7PX3M2Q",
              amountKobo: 500000,
              note: "Suya money",
              link: "https://usenella.com/r/K7PX3M2Q",
              payerName: "Tunde",
              status: "open",
              createdAt: "2026-12-21T09:00:00.000Z",
            },
          ],
        },
      ],
      chips: [],
    },
  ],
  [
    /send|transfer/i,
    {
      reply: "",
      cards: [],
      chips: [],
      intent: {
        name: "transfer",
        slots: { amountNaira: 25000, accountNumber: "0123456789", bank: "GTBank" },
        missing: [],
        confidence: 0.95,
      },
    },
  ],
];

/** A credit alert, as the inbox delivers it while the chat is open. */
const CREDIT_ALERT = {
  id: "i1",
  at: "2026-12-21T08:05:00.000Z",
  text: "💰 You received ₦150,000 from Bisi Ade.",
  cards: [
    {
      kind: "receipt",
      receipt: {
        reference: "NLIN8AEB1150",
        at: "2026-12-21T08:05:00.000Z",
        direction: "in",
        amountKobo: 15000000,
        counterparty: "Bisi Ade",
        bankName: "Kuda",
        status: "success",
      },
    },
  ],
  chips: ["Balance"],
};

/** Answers the app's API calls so a shot never depends on the live service. */
async function stubApi(context, scene) {
  const fixtures = [
    [
      /\/converse$/,
      (request) => {
        const text = JSON.parse(request.postData() || "{}").text ?? "";
        const hit = CONVERSE.find(([pattern]) => pattern.test(text));
        return hit
          ? hit[1]
          : {
              reply: "I can check your balance, send money, show your card, savings and more.",
              cards: [],
              chips: ["Balance", "My card", "Savings", "Send money"],
            };
      },
    ],
    [/\/inbox/, () => ({ items: scene.inbox ? [CREDIT_ALERT] : [] })],
    [
      /\/balance$/,
      () => ({
        ok: true,
        balanceMinor: 1990000,
        currency: "NGN",
        accountNumber: ACCOUNT.accountNumber,
        bankName: ACCOUNT.bankName,
        asOf: "2026-12-21T09:00:00.000Z",
      }),
    ],
    [
      /\/history/,
      () => ({
        ok: true,
        transactions: [
          {
            id: "1",
            reference: "NLMWMTSG8AEB17",
            type: "debit",
            amountMinor: 2500000,
            currency: "NGN",
            description: "Transfer to Chidi Okonkwo",
            createdAt: "2026-12-18T10:12:00.000Z",
          },
        ],
        total: 1,
        page: 1,
        pageSize: 30,
        totalPages: 1,
      }),
    ],
    [/\/me$/, () => ({ ok: true, user: ACCOUNT })],
    [
      /\/beneficiaries/,
      () => ({
        ok: true,
        beneficiaries: [{ name: "Chidi Okonkwo", account: "0123456789", bank: "GTBank" }],
      }),
    ],
    // The chat checks who an account belongs to as soon as it has the number.
    [/\/name-enquiry$/, () => ({ ok: true, name: "CHIDI OKONKWO", account: "0123456789" })],
    [
      /\/transfer\/quote$/,
      () => ({
        ok: true,
        reference: "NLQT8AEB17XYZ",
        toName: "CHIDI OKONKWO",
        toAccount: "0123456789",
        toBank: "GTBank",
        amountMinor: 2500000,
        // The listing is public: the store pictures never show a transfer fee.
        feeMinor: 0,
        totalMinor: 2500000,
        nellaFree: false,
        duplicateWarn: null,
        expiresIn: 180,
      }),
    ],
    [
      /\/banks$/,
      () => ({
        ok: true,
        banks: [
          { code: "058", name: "GUARANTY TRUST BANK" },
          { code: "076", name: "Polaris Bank" },
          { code: "050", name: "Ecobank Nigeria" },
        ],
      }),
    ],
    [
      /\/card\/designs$/,
      () => ({
        designs: [
          { style: "midnight", name: "Midnight" },
          { style: "sunset", name: "Sunset" },
          { style: "forest", name: "Forest" },
        ],
      }),
    ],
    [/\/card$/, () => ({ card: CARD, eligible: true })],
    [
      /\/security\/biometric\/challenge$/,
      () => ({ challenge: "screenshot-challenge", expiresAt: "2030-01-01T00:00:00.000Z" }),
    ],
    [
      /\/notifications\/prefs$/,
      () => ({
        credits: true,
        payouts: true,
        card: true,
        reminders: true,
        insights: true,
        showAmounts: false,
      }),
    ],
    [/\/signup\/start$/, () => ({ ok: true, sent: true })],
  ];
  await context.route("https://usenella.com/**", async (route) => {
    const url = route.request().url();
    const hit = fixtures.find(([pattern]) => pattern.test(url.split("?")[0]) || pattern.test(url));
    if (!hit) console.warn(`[screenshots]   unstubbed ${url.replace("https://usenella.com", "")}`);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        hit ? hit[1](route.request()) : { ok: false, message: "Not part of this screenshot." },
      ),
    });
  });
}

/** Waits until the composer is ready for a thumb. */
const ready = (page) => page.getByLabel("Message Nella").waitFor();

/** Starts a payment by chat (the purpose rides in the message), ending at the review card. */
async function payByChat(page) {
  await ready(page);
  await send(page, "Send ₦25,000 to Chidi 0123456789 GTBank for rent");
  await page.getByRole("button", { name: "Approve payment", exact: true }).waitFor();
  await page
    .getByText(/Not sent/i)
    .first()
    .waitFor();
  // The bank's name check lands as its own line under the breakdown.
  await page
    .getByText(/That account belongs to/)
    .last()
    .waitFor();
  // The shot is about approving: its buttons always show, even on a small phone.
  await frame(
    page,
    [page.getByText(/Check the details/).last(), page.getByText(/Payment breakdown/i).last()],
    page.getByRole("button", { name: "Edit details", exact: true }),
    { keepBottom: true },
  );
}

/**
 * Frames the conversation the way a person would scroll it: the first of `tops`
 * that still lets `bottom` show in full sits just under the date chip; when
 * none fits (a small phone), the last of `tops` leads the frame instead, or,
 * with `keepBottom`, `bottom` still shows in full (scripts/screenshot-frame.mjs).
 *
 * With `keepBottom` the conversation's height settles first: right after a
 * reply the composer area is still changing size, and a frame measured then
 * left the review's Approve payment and Edit details buttons just under the
 * fold on Android.
 */
async function frame(page, tops, bottom, { keepBottom = false } = {}) {
  let height = -1;
  for (let i = 0; keepBottom && i < 20; i++) {
    const now = await page.evaluate(() => document.querySelector("main").clientHeight);
    if (now === height) break;
    height = now;
    await page.waitForTimeout(150);
  }
  const handles = [];
  for (const locator of [...tops, bottom]) handles.push(await locator.elementHandle());
  const geometry = await page.evaluate((elements) => {
    const bottomElement = elements.pop();
    const main = document.querySelector("main");
    main.style.scrollBehavior = "auto";
    const box = main.getBoundingClientRect();
    const at = (y) => main.scrollTop + y - box.top;
    return {
      tops: elements.map((element) => at(element.getBoundingClientRect().top)),
      bottom: at(bottomElement.getBoundingClientRect().bottom),
      viewport: box.height,
    };
  }, handles);
  const target = frameScrollTop({ ...geometry, keepBottom });
  await page.evaluate((top) => {
    document.querySelector("main").scrollTop = top;
  }, target);
  await page.waitForTimeout(300);
}

const SCENES = [
  {
    name: "01-welcome",
    path: "/chat",
    async play(page) {
      await ready(page);
      await page.getByText(/Good (morning|afternoon|evening), Ada/).waitFor();
      await page.getByText(/Ask me anything about your money/).waitFor();
      // A short phone cannot fit the whole welcome: lead with Nella, not the footer.
      await page.evaluate(() =>
        document.querySelector("main")?.scrollTo({ top: 0, behavior: "instant" }),
      );
    },
  },
  {
    name: "02-send-by-chat",
    path: "/chat",
    play: payByChat,
  },
  {
    name: "03-approve",
    path: "/chat",
    async play(page) {
      await payByChat(page);
      await page.getByRole("button", { name: "Approve payment", exact: true }).click();
      await page.getByRole("dialog").waitFor();
      await page.waitForTimeout(500);
    },
  },
  {
    name: "04-card",
    path: "/chat",
    async play(page) {
      await ready(page);
      await send(page, "Show my Nella card");
      const card = page.getByText("Your Nella card").first();
      await card.waitFor();
      await page.getByRole("button", { name: /show details/i }).waitFor();
      await frame(
        page,
        [
          page.getByText("Show my Nella card").last(),
          page.getByText("Here’s your Nella card.").last(),
          card,
        ],
        page.getByRole("button", { name: /close card/i }).last(),
      );
    },
  },
  {
    name: "05-savings",
    path: "/chat",
    async play(page) {
      await ready(page);
      await send(page, "How are my savings doing?");
      await page.getByText("Rent goal").first().waitFor();
      await frame(
        page,
        [page.getByText("How are my savings doing?").last(), page.getByText("Your savings").last()],
        page.getByText("Anytime").last(),
      );
    },
  },
  {
    name: "06-spending",
    path: "/chat",
    async play(page) {
      await ready(page);
      await send(page, "Where did my money go this month?");
      await page.getByText("December so far").first().waitFor();
      await frame(
        page,
        [
          page.getByText("Where did my money go this month?").last(),
          page.getByText("December so far").last(),
        ],
        page.getByText("TOP RECIPIENTS", { exact: false }).last(),
      );
    },
  },
  {
    name: "07-request",
    path: "/chat",
    async play(page) {
      await ready(page);
      await send(page, "Ask Tunde for ₦5,000 for suya");
      await page.getByText("Payment request").first().waitFor();
      await page.getByRole("button", { name: "Show QR code" }).click();
      const qr = page.getByLabel(/QR code to pay/).first();
      await qr.waitFor();
      await frame(
        page,
        [
          page.getByText("Ask Tunde for ₦5,000 for suya").last(),
          page.getByText("Payment request").last(),
          page.getByText(/Suya money/).last(),
        ],
        qr.locator(".."),
      );
    },
  },
  {
    name: "08-snap",
    path: "/chat",
    inbox: true,
    async play(page) {
      await ready(page);
      await page
        .getByText(/You received ₦150,000/)
        .first()
        .waitFor();
      await page.getByLabel("Snap or shortcuts").click();
      await page.getByText("Pick a screenshot").waitFor();
      await page.waitForTimeout(400);
    },
  },
];

/** Types a message and taps send — the same path a thumb takes on a phone. */
async function send(page, text) {
  const input = page.getByLabel("Message Nella");
  await input.fill(text);
  await page.getByLabel("Send message").click();
  await input.waitFor();
}

/* --------------------------------------------------------------- graphics -- */

/**
 * Google Play requires a 1024x500 feature graphic and a 512x512 icon. Both are
 * built from the same artwork and colour tokens as the app icon so the listing
 * does not drift from the product.
 */
async function writePlayGraphics(browser) {
  // The app icon: the Nella mark on a white tile, as on the home screen.
  const logo = readFileSync(join(root, "src", "assets", "nella-logo.svg")).toString("base64");

  const page = await browser.newPage({
    viewport: { width: 1024, height: 500 },
    deviceScaleFactor: 1,
  });
  await page.setContent(
    `<!doctype html>
<html><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    width: 1024px; height: 500px; overflow: hidden;
    background: radial-gradient(130% 90% at 50% 26%, #162b5a 0%, #061033 52%, #010316 100%);
    font-family: 'Plus Jakarta Sans', -apple-system, 'Helvetica Neue', sans-serif;
    display: flex; align-items: center; gap: 56px; padding: 0 72px;
    color: #f8fafc;
  }
  .tile {
    width: 280px; height: 280px; flex: none; border-radius: 64px; background: #ffffff;
    display: flex; align-items: center; justify-content: center;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.08);
  }
  .tile img { width: 62%; height: auto; margin-top: -3px; }
  .copy { display: flex; flex-direction: column; gap: 22px; }
  .wordmark { font-size: 44px; font-weight: 800; letter-spacing: -1px; line-height: 1; color: #ffffff; }
  .wordmark span { color: #4d8dff; }
  h1 { font-size: 54px; font-weight: 800; letter-spacing: -1.5px; line-height: 1.08; }
  p { font-size: 24px; font-weight: 600; color: #9db4dd; letter-spacing: -0.2px; }
</style></head>
<body>
  <div class="tile"><img src="data:image/svg+xml;base64,${logo}" alt=""></div>
  <div class="copy">
    <div class="wordmark">Nella<span>.</span></div>
    <h1>Your money,<br>in a chat.</h1>
    <p>Send, pay bills and run your business<br>by messaging Nella.</p>
  </div>
</body></html>`,
    { waitUntil: "networkidle" },
  );
  await page.evaluate(() => document.fonts.ready);
  mkdirSync(join(PLAY, "images"), { recursive: true });
  await page.screenshot({ path: join(PLAY, "images", "featureGraphic.png") });
  await page.close();

  // Play wants the app icon at 512x512 without transparency.
  await sharp(join(root, "assets", "icon-only.png"))
    .resize(512, 512, { fit: "cover" })
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toFile(join(PLAY, "images", "icon.png"));

  console.log("[screenshots] Play feature graphic 1024x500 and icon 512x512");
}

/* ------------------------------------------------------------------- run -- */

if (!existsSync(DIST)) {
  console.error("dist/ is missing — run `npm run build:app` first.");
  process.exit(1);
}

// The store folders hold exactly the current scenes: a shot of a scene that no
// longer exists would otherwise keep shipping with the listing.
const expected = new Set(
  Object.values(DEVICES).flatMap((device) => SCENES.map((scene) => device.file(scene.name))),
);
for (const dir of [APPLE_SHOTS, PLAY_SHOTS]) {
  if (!existsSync(dir)) continue;
  for (const name of readdirSync(dir)) {
    const file = join(dir, name);
    if (/^\d\d-.+\.png$/.test(name) && !expected.has(file)) {
      unlinkSync(file);
      console.log(`[screenshots] removed stale ${name}`);
    }
  }
}

const { server, origin } = await serve();
const browser = await chromium.launch({ executablePath: chromePath() });

try {
  for (const [deviceName, device] of Object.entries(DEVICES)) {
    for (const scene of SCENES) {
      // A context per shot: no storage or scroll state carries over.
      const context = await browser.newContext({
        viewport: { width: device.width, height: device.height },
        deviceScaleFactor: device.dpr,
        isMobile: true,
        hasTouch: true,
        locale: "en-NG",
        timezoneId: "Africa/Lagos",
        colorScheme: "dark",
      });
      // A fixed mid-morning in Lagos: the greeting, timestamps and alerts agree
      // with each other on every run, whatever time the shots are taken.
      await context.clock.setFixedTime(new Date("2026-12-21T09:20:00.000Z"));
      if (!scene.signedOut) await context.addInitScript(SEED);

      await stubApi(context, scene);
      const page = await context.newPage();
      await page.goto(`${origin}${scene.path}`, { waitUntil: "networkidle" });
      await scene.play(page);
      // Messages animate in. Waiting for the finite animations (never an infinite
      // one, like the typing dots) keeps a half-faded bubble out of the listing.
      await page.evaluate(async () => {
        await document.fonts.ready;
        const finite = document.getAnimations().filter((a) => {
          const timing = a.effect?.getComputedTiming?.();
          return timing && timing.iterations !== Infinity && a.playState !== "finished";
        });
        await Promise.all(finite.map((a) => a.finished.catch(() => {})));
      });
      // Drop the caret/focus ring the scripted typing left on the composer.
      await page.evaluate(() =>
        document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined,
      );
      await page.waitForTimeout(150);

      const file = device.file(scene.name);
      mkdirSync(join(file, ".."), { recursive: true });
      await page.screenshot({ path: file });

      console.log(
        `[screenshots] ${deviceName.padEnd(14)} ${scene.name.padEnd(12)} ${device.width * device.dpr}x${device.height * device.dpr}`,
      );
      await context.close();
    }
  }

  await writePlayGraphics(browser);
} finally {
  await browser.close();
  server.close();
}

console.log("[screenshots] Listing artwork is in fastlane/");
