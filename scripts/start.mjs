// Lance le serveur Next en mode production, accessible depuis le wifi (iPhone).
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 3000;
// IA locale (llama.cpp) : même port que LOCAL_AI_PORT dans src/lib/constants.ts.
const AI_PORT = 8089;
const AI_MODEL = "ggml-org/gemma-3-4b-it-GGUF:Q4_K_M"; // ~2,5 Go, téléchargé une seule fois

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

function envLocal(key) {
  const file = join(root, ".env.local");
  if (!existsSync(file)) return null;
  const m = readFileSync(file, "utf8").match(new RegExp(`^${key}=[ \\t]*(\\S.*)$`, "m"));
  return m ? m[1].trim() : null;
}
const hasApiKey = () => !!envLocal("ELEVENLABS_API_KEY");

// La prof de français : lance le petit modèle local, sauf si Gemini est configuré ou si un serveur tourne déjà.
async function startLocalAi() {
  if (envLocal("GEMINI_API_KEY") || envLocal("AI_URL")) return null;
  try {
    await fetch(`http://127.0.0.1:${AI_PORT}/health`, { signal: AbortSignal.timeout(1000) });
    return null; // déjà lancé
  } catch {}
  try {
    execFileSync("which", ["llama-server"], { stdio: "ignore" });
  } catch {
    console.log("ℹ️  IA locale non disponible : installe llama.cpp (brew install llama.cpp) pour la prof de français.");
    return null;
  }
  const ctx = envLocal("AI_CONTEXT") ?? "32768";
  const model = envLocal("LOCAL_AI_MODEL") ?? AI_MODEL;
  mkdirSync(join(root, "data"), { recursive: true });
  const log = openSync(join(root, "data", "ia.log"), "a");
  console.log("🧠 IA locale : démarrage (au premier lancement, téléchargement du modèle, environ 2,5 Go).");
  return spawn("llama-server", ["-hf", model, "--no-mmproj", "-c", ctx, "--host", "127.0.0.1", "--port", String(AI_PORT)], {
    cwd: root, stdio: ["ignore", log, log],
  });
}
const ai = await startLocalAi();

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
  process.on(sig, () => { child.kill(sig); ai?.kill(sig); });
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
  ai?.kill();
  process.exit(code ?? (signal ? 1 : 0));
});
