// Lance le serveur Next en mode production, accessible depuis le wifi (iPhone).
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 3000;

function localHostName() {
  try {
    return execFileSync("scutil", ["--get", "LocalHostName"], { encoding: "utf8" }).trim() || null;
  } catch {
    return null; // pas macOS, ou scutil indisponible
  }
}

function lanIPv4() {
  for (const infos of Object.values(networkInterfaces())) {
    for (const info of infos ?? []) {
      if (info.family === "IPv4" && !info.internal) return info.address;
    }
  }
  return null;
}

function hasApiKey() {
  const file = join(root, ".env.local");
  if (!existsSync(file)) return false;
  return /^ELEVENLABS_API_KEY=[ \t]*\S/m.test(readFileSync(file, "utf8"));
}

const host = localHostName();
const ip = lanIPv4();
const phoneUrls = [
  host ? `http://${host}.local:${PORT}` : null,
  ip ? `http://${ip}:${PORT}` : null,
].filter(Boolean);

function printBanner() {
  console.log("📚 Livre audio est lancé");
  console.log(`  Sur ce Mac :      http://localhost:${PORT}`);
  if (phoneUrls.length) {
    console.log(`  Sur ton téléphone (même wifi) : ${phoneUrls.join("  ou  ")}`);
  } else {
    console.log("  Sur ton téléphone (même wifi) : pas d'adresse réseau trouvée (vérifie le wifi)");
  }
  if (!hasApiKey()) {
    console.log("⚠️  Ajoute ta clé ElevenLabs dans .env.local");
  }
  console.log("  Pour arrêter : Ctrl + C dans cette fenêtre.");
  console.log("");
}

const child = spawn(
  join(root, "node_modules", ".bin", "next"),
  ["start", "-H", "0.0.0.0", "-p", String(PORT)],
  { cwd: root, stdio: "inherit", env: process.env },
);

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => child.kill(sig));
}

// N'annonce « lancé » qu'une fois que le serveur répond vraiment.
let exited = false;
(async () => {
  while (!exited) {
    try {
      await fetch(`http://127.0.0.1:${PORT}/`, { signal: AbortSignal.timeout(2000) });
      printBanner();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 300));
    }
  }
})();

child.on("exit", (code, signal) => {
  exited = true;
  process.exit(code ?? (signal ? 1 : 0));
});
