// Ψεύτικος server για το Test-InvoicePass.ps1. Η συμπεριφορά διαβάζεται από το αρχείο mode κάθε φορά.
import {createServer} from "node:http";
import {createHash} from "node:crypto";
import {appendFileSync, readFileSync, writeFileSync} from "node:fs";
const [dir] = process.argv.slice(2), source = new URL("./", import.meta.url);
const read = name => readFileSync(new URL(name, source), "utf8").replace(/^\ufeff/, "").replace(/\r?\n/g, "\r\n");
const server = createServer((req, res) => {
  let body = ""; req.on("data", c => (body += c)).on("end", () => {
    const mode = readFileSync(dir + "/mode", "utf8").trim(), version = JSON.parse(body || "{}").version ?? "";
    appendFileSync(dir + "/log", `${req.url} ${version} ${req.headers.authorization}\n`);
    if (req.url.includes("/device/reads/")) writeFileSync(dir + "/read.json", body);
    if (req.url.endsWith("/device/prices")) writeFileSync(dir + "/prices.json", body);
    let data = {store: String(req.headers.authorization).includes("mmm") ? "ΒΟΥΛΑ" : "ΚΑΤ", name: "Δοκιμή", latest: mode === "same" ? "1.0" : "9.9", batch: null};
    if (req.url.endsWith("/device/photos")) data = {photos: [{photoId: "1", status: "READ", supplier: "ΑΡΤΟΠΟΙΙΑ ΔΟΚΙΜΗ", number: "2041", date: "2026-12-28", gross: 92.66, lines: 4, why: [], at: "29/12 10:20"}, {photoId: "2", status: "READ", supplier: "ΧΥΜΟΙ ΔΟΚΙΜΗ", number: "18", date: "2026-12-28", gross: 40, lines: 3, why: ["είναι για άλλο ΑΦΜ (094043325)"], at: "29/12 10:21"}, {photoId: "3", status: "READING", at: "29/12 10:22", why: []}]};
    if (req.url.endsWith("/device/update")) data = {version: "9.9", files: ["InvoicePass.ps1", "perasma.ps1", "syndesi.ps1"].map(name => {
      let text = read(name);
      if (name === "syndesi.ps1") text = text.replace(/\$IpVersion = '[^']+'/, "$IpVersion = '9.9'");
      if (name === "syndesi.ps1" && mode === "broken") text += "\r\nfunction Call-Server { throw 'χαλασμένη έκδοση' }\r\n";
      if (name === "InvoicePass.ps1" && mode === "crash") text = "exit 7\r\n";
      if (name === "perasma.ps1" && mode === "syntax") text = "function {";
      const bytes = Buffer.from("\ufeff" + text, "utf8"), sha256 = createHash("sha256").update(bytes).digest("hex");
      return {name, sha256: name === "perasma.ps1" && mode === "badhash" ? "0".repeat(64) : sha256, content: bytes.toString("base64")};
    })};
    res.writeHead(200, {"content-type": "application/json; charset=utf-8"}).end(JSON.stringify(data));
  });
});
server.listen(0, "127.0.0.1", () => writeFileSync(dir + "/port", String(server.address().port)));
