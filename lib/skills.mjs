// GROOT v2.0 Plugin / Skills Loader — drop any .mjs file into groot/skills/ to add custom tools!
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const SKILLS_DIR = path.resolve(process.cwd(), "skills");

export async function loadSkills() {
  if (!fs.existsSync(SKILLS_DIR)) {
    fs.mkdirSync(SKILLS_DIR, { recursive: true });
  }
  const files = fs.readdirSync(SKILLS_DIR).filter((f) => f.endsWith(".mjs"));
  const loaded = [];
  for (const file of files) {
    try {
      const mod = await import(pathToFileURL(path.join(SKILLS_DIR, file)).href);
      if (mod?.name && typeof mod?.run === "function") {
        loaded.push({
          file,
          name: mod.name,
          description: mod.description || "Custom skill",
          trigger: mod.trigger || null,
          run: mod.run,
        });
      }
    } catch (err) {
      console.warn(`[GROOT Skill] Failed to load ${file}:`, err.message);
    }
  }
  return loaded;
}
