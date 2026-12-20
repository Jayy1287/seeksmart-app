// Downloads a logo for every published tool into public/logos/<slug>.<ext> and
// points logo_url at the local file. The tool's own site is asked first, then
// icon services; a result is accepted only if it is a real image of a sensible size.
//
//   node scripts/fetch-logos.mjs            # only tools without a local logo
//   node scripts/fetch-logos.mjs --force    # refetch everything

import { createHash } from "node:crypto";
import { mkdir, writeFile, access } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const outDir = path.join(process.cwd(), "public", "logos");
const force = process.argv.includes("--force");

function domainOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

const userAgent = "Mozilla/5.0 (SeekSmart logo fetcher)";
const atOnce = 16;
/** Icons that hosting companies put on sites without their own. */
const defaultIcons = new Set(["c30c7d42707a47a3f4591831641e50dc"]); // Vercel
/** Sites whose icon belongs to the host, not to the product. */
const sharedHosts = new Set(["github.com"]);

/** Large icons the site declares for itself, biggest first. */
async function ownIcons(websiteUrl) {
  try {
    const response = await fetch(websiteUrl, {
      headers: { "user-agent": userAgent },
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) return [];
    const html = (await response.text()).slice(0, 400000);
    return [...html.matchAll(/<link\b[^>]*>/gi)]
      .map(([tag]) => {
        const value = (name) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)`, "i"))?.[1] ?? "";
        const touch = /apple-touch-icon/i.test(value("rel"));
        const size = Number.parseInt(value("sizes"), 10) || (touch ? 180 : /svg/i.test(value("type") + value("href")) ? 512 : 0);
        return { href: value("href").replaceAll("&amp;", "&"), icon: touch || /\bicon\b/i.test(value("rel")), size };
      })
      .filter(({ href, icon, size }) => icon && size >= 96 && href && !href.startsWith("data:"))
      .sort((a, b) => b.size - a.size)
      .slice(0, 3)
      .map(({ href }) => new URL(href, response.url).href)
      .concat(new URL("/apple-touch-icon.png", response.url).href);
  } catch {
    return [];
  }
}

// icon.horse is left out: it draws a grey letter when it has no logo.
function iconServices(domain) {
  return [
    `https://www.google.com/s2/favicons?domain=${domain}&sz=256`,
    `https://icons.duckduckgo.com/ip3/${domain}.ico`
  ];
}

function pngSize(buffer) {
  if (buffer.length < 24 || buffer.toString("ascii", 1, 4) !== "PNG") {
    return null;
  }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function extensionFor(contentType, buffer) {
  if (buffer.toString("ascii", 1, 4) === "PNG") return "png";
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return "jpg";
  if (contentType.includes("svg")) return "svg";
  if (contentType.includes("webp") || buffer.toString("ascii", 8, 12) === "WEBP") return "webp";
  if (contentType.includes("icon") || buffer[0] === 0 && buffer[1] === 0 && buffer[2] === 1) return "ico";
  return null;
}

async function fetchImage(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { "user-agent": userAgent },
      redirect: "follow"
    });
    if (!response.ok) return null;
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.startsWith("image/")) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length < 400 || defaultIcons.has(createHash("md5").update(buffer).digest("hex"))) return null;
    const extension = extensionFor(contentType, buffer);
    if (!extension) return null;
    const size = pngSize(buffer);
    if (size && (size.width < 48 || size.height < 48)) return null;
    return { buffer, extension };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  await mkdir(outDir, { recursive: true });
  const tools = await prisma.tool.findMany({
    where: { status: "PUBLISHED" },
    select: { id: true, slug: true, name: true, websiteUrl: true, logoUrl: true },
    orderBy: { name: "asc" }
  });
  let saved = 0;
  let kept = 0;
  const failed = [];

  async function handle(tool) {
    const hasLocal = tool.logoUrl?.startsWith("/logos/");
    if (hasLocal && !force && (await exists(path.join(process.cwd(), "public", tool.logoUrl)))) {
      kept += 1;
      return;
    }
    const domain = domainOf(tool.websiteUrl);
    let result = null;
    if (domain && !sharedHosts.has(domain)) {
      for (const url of [...(await ownIcons(tool.websiteUrl)), ...iconServices(domain)]) {
        result = await fetchImage(url);
        if (result) break;
      }
    }
    if (!result) {
      failed.push(tool.slug);
      // Initials look better than a broken image.
      if (hasLocal) await prisma.tool.update({ where: { id: tool.id }, data: { logoUrl: null } });
      return;
    }
    const fileName = `${tool.slug}.${result.extension}`;
    await writeFile(path.join(outDir, fileName), result.buffer);
    await prisma.tool.update({ where: { id: tool.id }, data: { logoUrl: `/logos/${fileName}` } });
    saved += 1;
  }

  const queue = [...tools];
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      for (let tool = queue.shift(); tool; tool = queue.shift()) await handle(tool);
    })
  );

  console.log(`\nLogos: ${saved} saved, ${kept} kept, ${failed.length} failed.`);
  if (failed.length) console.log("Failed:", failed.join(", "));
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
