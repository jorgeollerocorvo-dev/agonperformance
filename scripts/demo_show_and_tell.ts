/**
 * Captures an iPhone-framed, narrated tour of the Nature Diet demo client.
 *
 * Produces:
 *   recordings/agon-demo-<ts>/
 *     NN-<key>.png           — raw iPhone-viewport screenshots with caption
 *     frames/NN-<n>.png      — iPhone-framed composed frames (post-processed)
 *     agon-demo.gif          — animated GIF (iPhone frame + scroll motion)
 *     demo-show-and-tell.md  — stage-by-stage narration for Nature Diet
 *
 * Usage:
 *   npx tsx scripts/demo_show_and_tell.ts <email> <password> [baseUrl]
 */

import { chromium, type Page } from "playwright";
import { mkdirSync, writeFileSync, createWriteStream } from "fs";
import { join } from "path";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const GIFEncoder = require("gif-encoder-2");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createCanvas, loadImage } = require("canvas");

const [, , emailArg, passwordArg, baseUrlArg] = process.argv;
if (!emailArg || !passwordArg) {
  console.error("Usage: npx tsx scripts/demo_show_and_tell.ts <email> <password> [baseUrl]");
  process.exit(1);
}
const email = emailArg;
const password = passwordArg;
const baseUrl = (baseUrlArg ?? "https://web-production-83d44.up.railway.app").replace(/\/$/, "");

// iPhone 15 Pro-like viewport (what the browser actually renders).
const VIEWPORT = { width: 1170, height: 2532 } as const; // 3x of 390x844
const DSF = 3;
const CSS = { width: VIEWPORT.width / DSF, height: VIEWPORT.height / DSF } as const;

// Output GIF composition dims.
const FRAME = {
  width: 540, // final GIF canvas
  height: 1100,
  bodyRadius: 54, // iPhone body corner
  screenRadius: 44, // inner screen corner
  padX: 18, // iPhone bezel side thickness
  padTop: 18,
  padBottom: 18,
  notchWidth: 110,
  notchHeight: 30,
  homeIndicatorWidth: 130,
  homeIndicatorHeight: 5,
} as const;
// screen area inside the frame:
const SCREEN = {
  x: FRAME.padX,
  y: FRAME.padTop,
  width: FRAME.width - FRAME.padX * 2,
  height: FRAME.height - FRAME.padTop - FRAME.padBottom,
};

const OUT = join(process.cwd(), "recordings", `agon-demo-${Date.now()}`);
const FRAMES_DIR = join(OUT, "frames");
mkdirSync(OUT, { recursive: true });
mkdirSync(FRAMES_DIR, { recursive: true });

type Stage = {
  key: string;
  shots: string[]; // raw PNG filenames (one or more — the scroll sequence)
  title: string;
  subtitle: string;
  description: string;
  perFrameMs: number;
};
const stages: Stage[] = [];

async function captionOn(page: Page, title: string, subtitle: string) {
  await page.evaluate(
    ({ t, s }) => {
      let el = document.getElementById("__demo_caption");
      if (!el) {
        el = document.createElement("div");
        el.id = "__demo_caption";
        el.style.cssText = `
          position: fixed; top: 0; left: 0; right: 0; z-index: 2147483647;
          background: linear-gradient(180deg, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.55) 70%, rgba(0,0,0,0) 100%);
          color: #fff; padding: 56px 24px 110px; text-align: center;
          font-family: -apple-system, system-ui, "Segoe UI", sans-serif;
          pointer-events: none;
        `;
        document.body.appendChild(el);
      }
      el.innerHTML = `
        <div style="font-size: 44px; font-weight: 800; letter-spacing: -0.03em; text-shadow: 0 3px 14px rgba(0,0,0,0.75); line-height: 1.05;">${t}</div>
        <div style="margin-top: 14px; font-size: 22px; font-weight: 500; opacity: 0.95; text-shadow: 0 2px 10px rgba(0,0,0,0.7); line-height: 1.25;">${s}</div>
      `;
    },
    { t: title, s: subtitle },
  );
  await page.waitForTimeout(250);
}

async function snap(page: Page, filename: string) {
  await page.screenshot({ path: join(OUT, filename), fullPage: false });
}

/** Capture a single-frame stage. */
async function stageSingle(
  page: Page,
  key: string,
  title: string,
  subtitle: string,
  description: string,
  perFrameMs = 2800,
) {
  await captionOn(page, title, subtitle);
  const file = `${String(stages.length + 1).padStart(2, "0")}-${key}.png`;
  await snap(page, file);
  stages.push({ key, shots: [file], title, subtitle, description, perFrameMs });
  console.log(`  ${stages.length}. ${title}`);
}

/** Capture a stage that pans: scrolls between snaps so the GIF shows motion. */
async function stageScroll(
  page: Page,
  key: string,
  title: string,
  subtitle: string,
  description: string,
  totalScrollPx: number,
  frameCount = 4,
  perFrameMs = 350,
) {
  await captionOn(page, title, subtitle);
  const shots: string[] = [];
  const step = totalScrollPx / frameCount;
  for (let i = 0; i < frameCount; i++) {
    const file = `${String(stages.length + 1).padStart(2, "0")}-${key}-${i}.png`;
    await snap(page, file);
    shots.push(file);
    await page.evaluate((px) => window.scrollBy(0, px), step);
    await page.waitForTimeout(150);
  }
  stages.push({ key, shots, title, subtitle, description, perFrameMs });
  console.log(`  ${stages.length}. ${title} (${frameCount} frames, scrolls ${totalScrollPx}px)`);
}

async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({
    viewport: CSS,
    deviceScaleFactor: DSF,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();

  try {
    // 1. Login
    await page.goto(`${baseUrl}/en/login`, { waitUntil: "networkidle" });
    await stageSingle(
      page,
      "login",
      "Login",
      "One shared account for the team",
      "The Nature Diet team logs in with one shared account. We can split it into per-client accounts the moment they want their own history and PRs.",
    );

    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"], input[name="password"]', password);
    await page.press('input[type="password"], input[name="password"]', "Enter");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1500);

    // 2. Today's workout
    await page.goto(`${baseUrl}/en/athlete`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    await stageSingle(
      page,
      "today",
      "Today's workout",
      "Opens straight on today — no menus",
      "The app opens on today's session right away. No searching, no digging through menus — the client sees exactly what to do today, with the coach's notes alongside.",
    );

    // 3. Calendar
    await page.goto(`${baseUrl}/en/athlete/calendar`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    await stageSingle(
      page,
      "calendar",
      "Full week calendar",
      "Monday to Sunday at a glance",
      "The full week is visible from the start — Monday full body, Tuesday lower + core, Wednesday rest, Thursday upper, Friday conditioning, Saturday active recovery, Sunday rest. Tap any day to jump to that session.",
    );

    // 4. Session detail — open and scroll through it
    const sessionLink = page.locator('a[href*="/athlete/session/"]').first();
    let openedSession = false;
    if (await sessionLink.count()) {
      await sessionLink.click();
      await page.waitForLoadState("networkidle");
      openedSession = true;
    }
    await page.waitForTimeout(1500);

    if (openedSession) {
      await stageScroll(
        page,
        "session",
        "Session detail",
        "Warm-up · main work · cool-down",
        "Each session is broken into blocks with sets × reps × load. The client scrolls through the full programme the coach wrote — same clean layout every day.",
        600,
        4,
        380,
      );

      await stageScroll(
        page,
        "exercise-video",
        "Demo video on every exercise",
        "Tap any movement to watch the technique",
        "Every exercise has a demo video curated by the coach. No more 'how do I do a Romanian deadlift again?' mid-workout.",
        500,
        4,
        380,
      );

      await stageScroll(
        page,
        "actuals",
        "Log what you actually did",
        "Weights, reps and notes — all tracked",
        "After each set the client types what they actually lifted. This is the data the coach needs — not what was prescribed, but what really happened. The AI progression engine uses this to plan next week.",
        500,
        4,
        380,
      );

      await stageScroll(
        page,
        "intensity",
        "How did it feel?",
        "Autoregulation in one tap",
        "At the end the client rates intensity — easy to brutal. The coach sees it right away, and the AI uses it to autoregulate: harder next week if easy, deload if brutal.",
        400,
        3,
        420,
      );
    }

    // 5. Evolution / PRs
    await page.goto(`${baseUrl}/en/athlete/evolution`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    await stageScroll(
      page,
      "evolution",
      "Progress over time",
      "PRs, trends and weekly volume",
      "The client watches their own PRs climb. Great for retention — nothing keeps people training like seeing numbers go up. For Nature Diet, this is the 'before vs now' proof you can share on socials.",
      500,
      4,
      380,
    );

    // 6. Account → Plan tab
    await page.goto(`${baseUrl}/en/account?tab=plan`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    await stageSingle(
      page,
      "plan",
      "Your plan, in your pocket",
      "Programme · goals · coach's notes",
      "Everything the coach prescribed — current programme, goals, schedule — lives in one tab the client can check anytime. No PDF to lose, no WhatsApp to scroll back through.",
    );
  } finally {
    await context.close();
    await browser.close();
  }

  console.log(`\n✓ ${stages.length} stages captured → ${OUT}`);

  // ---------- Compose iPhone-framed GIF ----------
  console.log("\nComposing iPhone-framed GIF…");
  const gifPath = join(OUT, "agon-demo.gif");
  const enc = new GIFEncoder(FRAME.width, FRAME.height, "neuquant", true);
  const stream = createWriteStream(gifPath);
  enc.createReadStream().pipe(stream);
  enc.start();
  enc.setRepeat(0);
  enc.setQuality(10);

  const canvas = createCanvas(FRAME.width, FRAME.height);
  const ctx = canvas.getContext("2d");

  // helper: rounded rect path
  const rrect = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };

  const drawFrameChrome = () => {
    // Shadow pad background
    ctx.fillStyle = "#0b0b0e";
    ctx.fillRect(0, 0, FRAME.width, FRAME.height);
    // iPhone body (slightly bigger than screen area to look like bezel)
    ctx.fillStyle = "#111115";
    rrect(2, 2, FRAME.width - 4, FRAME.height - 4, FRAME.bodyRadius);
    ctx.fill();
  };
  const drawNotchAndHome = () => {
    // Dynamic Island notch
    ctx.fillStyle = "#000";
    const nx = FRAME.width / 2 - FRAME.notchWidth / 2;
    const ny = SCREEN.y + 18;
    rrect(nx, ny, FRAME.notchWidth, FRAME.notchHeight, 16);
    ctx.fill();
    // Home indicator pill
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    const hx = FRAME.width / 2 - FRAME.homeIndicatorWidth / 2;
    const hy = SCREEN.y + SCREEN.height - 18;
    rrect(hx, hy, FRAME.homeIndicatorWidth, FRAME.homeIndicatorHeight, 3);
    ctx.fill();
  };

  for (const s of stages) {
    for (const shotName of s.shots) {
      enc.setDelay(s.perFrameMs);
      const img = await loadImage(join(OUT, shotName));

      drawFrameChrome();

      // Clip to inner screen (rounded)
      ctx.save();
      rrect(SCREEN.x, SCREEN.y, SCREEN.width, SCREEN.height, FRAME.screenRadius);
      ctx.clip();
      // Fill screen bg under the image
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(SCREEN.x, SCREEN.y, SCREEN.width, SCREEN.height);
      // Scale screenshot (aspect-fit to width of screen area)
      const imgAspect = img.width / img.height;
      const screenAspect = SCREEN.width / SCREEN.height;
      let drawW: number, drawH: number, dx: number, dy: number;
      if (imgAspect > screenAspect) {
        drawW = SCREEN.width;
        drawH = SCREEN.width / imgAspect;
        dx = SCREEN.x;
        dy = SCREEN.y + (SCREEN.height - drawH) / 2;
      } else {
        drawH = SCREEN.height;
        drawW = SCREEN.height * imgAspect;
        dx = SCREEN.x + (SCREEN.width - drawW) / 2;
        dy = SCREEN.y;
      }
      ctx.drawImage(img, dx, dy, drawW, drawH);
      ctx.restore();

      drawNotchAndHome();

      enc.addFrame(ctx);
    }
  }
  enc.finish();
  await new Promise<void>((resolve) => stream.on("close", () => resolve()));
  console.log(`  → ${gifPath}`);

  // Also save one iPhone-framed PNG per stage for the Markdown doc.
  for (const s of stages) {
    const shot = s.shots[s.shots.length - 1]!;
    const img = await loadImage(join(OUT, shot));
    drawFrameChrome();
    ctx.save();
    rrect(SCREEN.x, SCREEN.y, SCREEN.width, SCREEN.height, FRAME.screenRadius);
    ctx.clip();
    ctx.fillStyle = "#fff";
    ctx.fillRect(SCREEN.x, SCREEN.y, SCREEN.width, SCREEN.height);
    const imgAspect = img.width / img.height;
    const screenAspect = SCREEN.width / SCREEN.height;
    let drawW: number, drawH: number, dx: number, dy: number;
    if (imgAspect > screenAspect) {
      drawW = SCREEN.width;
      drawH = SCREEN.width / imgAspect;
      dx = SCREEN.x;
      dy = SCREEN.y + (SCREEN.height - drawH) / 2;
    } else {
      drawH = SCREEN.height;
      drawW = SCREEN.height * imgAspect;
      dx = SCREEN.x + (SCREEN.width - drawW) / 2;
      dy = SCREEN.y;
    }
    ctx.drawImage(img, dx, dy, drawW, drawH);
    ctx.restore();
    drawNotchAndHome();
    const framedPath = join(FRAMES_DIR, `${s.key}.png`);
    writeFileSync(framedPath, canvas.toBuffer("image/png"));
  }
  console.log(`  → ${FRAMES_DIR}/<stage>.png (iPhone-framed per stage)`);

  // ---------- Markdown doc ----------
  const docPath = join(OUT, "demo-show-and-tell.md");
  const docLines: string[] = [
    "# Agon Performance — Nature Diet demo tour",
    "",
    "A step-by-step look at the demo client we built for Nature Diet, each screen shown on an iPhone and described.",
    "",
    "**Try it yourself:**",
    "",
    `- URL: ${baseUrl}/en/login`,
    `- Email: \`${email}\``,
    `- Password: ask Jorge`,
    "",
    "---",
    "",
  ];
  stages.forEach((s, i) => {
    docLines.push(`## ${i + 1}. ${s.title}`);
    docLines.push("");
    docLines.push(`*${s.subtitle}*`);
    docLines.push("");
    docLines.push(`![${s.title}](frames/${s.key}.png)`);
    docLines.push("");
    docLines.push(s.description);
    docLines.push("");
    docLines.push("---");
    docLines.push("");
  });
  writeFileSync(docPath, docLines.join("\n"));
  console.log(`  → ${docPath}`);

  console.log("\nDone.");
}

main().catch((e) => {
  console.error("✗ Demo tour failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
