// Checks that a production build can open offline. Run it after `npm run build`.
//
// If the build tool finds no files, it only warns, and the icons it adds separately still make the
// list look non-empty. So this checks for the files the app needs to start, not just for any entry.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dist = process.argv[2] ?? "dist";
const read = (file) => {
  if (existsSync(join(dist, file))) return readFileSync(join(dist, file), "utf8");
  console.error(`Offline check failed: ${join(dist, file)} is missing. Run the build first.`);
  process.exit(1);
};

const listed = new Set([...read("sw.js").matchAll(/\burl:\s*"([^"]+)"/g)].map((match) => match[1]));
const startFiles = [...read("index.html").matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="\/(assets\/[^"]+)"/g)].map((match) => match[1]);

const problems = [];
for (const extension of [".js", ".css"]) {
  if (!startFiles.some((file) => file.endsWith(extension))) problems.push(`index.html loads no ${extension} file from assets/`);
}
for (const file of ["index.html", ...startFiles]) {
  if (!listed.has(file)) problems.push(`${file} is needed to start the app but isn't saved for offline use`);
}
for (const file of listed) {
  if (!existsSync(join(dist, file))) problems.push(`${file} is on the offline list but isn't in the build`);
}

if (problems.length) {
  console.error(`Offline check failed:\n${problems.map((problem) => `- ${problem}`).join("\n")}`);
  process.exit(1);
}
console.log(`Offline check passed: ${listed.size} files saved, including everything needed to start the app.`);
