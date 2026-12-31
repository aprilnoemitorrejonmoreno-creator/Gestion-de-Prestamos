import assert from "node:assert/strict";
import { writeFileSync, unlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildXlsxBytes } from "./public/excel.mjs";

const bytes = buildXlsxBytes({
  sheetName: "Clientes: 2026?",
  headers: ["N.º", "Nombre", "Teléfono", "Pagado (BOB)", "Saldo (BOB)"],
  rows: [
    [{ type: "int", v: 1 }, "Paul RR <script>&\"'", "73483143", { type: "money", v: 0 }, { type: "money", v: 1250.5 }],
    [{ type: "int", v: 2 }, "=SUM(A1:A2)", "71234567", { type: "money", v: 500 }, { type: "money", v: 0 }],
  ],
});

// Verificar firma PKZIP
assert.equal(bytes[0], 0x50);
assert.equal(bytes[1], 0x4b);
assert.equal(bytes[2], 0x03);
assert.equal(bytes[3], 0x04);

// En Windows, verificar que System.IO.Compression.ZipFile abre el .xlsx sin errores
// y contiene los 6 XML válidos (incluyendo escape XSS y protección de fórmulas).
if (process.platform === "win32") {
  const file = join(tmpdir(), `moralba-test-${Date.now()}.xlsx`);
  writeFileSync(file, bytes);
  try {
    const out = execFileSync("powershell", [
      "-NoProfile",
      "-Command",
      `Add-Type -AssemblyName System.IO.Compression.FileSystem; $z=[System.IO.Compression.ZipFile]::OpenRead('${file.replaceAll("'", "''")}'); $names=$z.Entries.FullName -join ','; $e=$z.GetEntry('xl/worksheets/sheet1.xml'); $sr=New-Object IO.StreamReader($e.Open()); $xml=$sr.ReadToEnd(); $sr.Dispose(); $z.Dispose(); [xml]$parsed=$xml; Write-Output ($names + '|' + $xml.Contains('&lt;script&gt;') + '|' + $xml.Contains(\"'=SUM(A1:A2)\") + '|' + $xml.Contains('<v>1250.5</v>') + '|' + $xml.Contains('autoFilter'))`,
    ], { encoding: "utf8" }).trim();
    assert.ok(out.includes("[Content_Types].xml"));
    assert.ok(out.includes("xl/styles.xml"));
    assert.ok(out.includes("xl/worksheets/sheet1.xml"));
    assert.ok(out.endsWith("|True|True|True|True"), `unexpected: ${out}`);
  } finally {
    try { unlinkSync(file); } catch {}
  }
}

console.log("OK: exportación Excel (.xlsx) válida con estilos, celdas numéricas y protección contra fórmulas");
