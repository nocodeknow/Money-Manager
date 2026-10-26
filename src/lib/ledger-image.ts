import { inr } from "./format";

export interface LedgerImage {
  name: string;
  personView: boolean;
  period: string;
  search: string;
  openingDate: string;
  openingBalance: number;
  rows: {
    date: string;
    detail: string;
    description: string;
    type: string;
    amount: number;
    balance?: number;
  }[];
}

/** Render all filtered entries, including entries beyond the screen's pagination. */
async function renderLedgerImage(statement: LedgerImage): Promise<Blob> {
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image export is unavailable in this browser.");
  const font = '"Manrope Variable", sans-serif';
  const widths = statement.personView ? [125, 515, 175, 225] : [125, 265, 300, 125, 175, 225];
  const headers = statement.personView
    ? ["Date", "Description", "Amount", "Running balance"]
    : ["Date", "Category / account", "Description", "Type", "Amount", "Running balance"];
  const width = widths.reduce((sum, value) => sum + value, 0) + 64;
  ctx.font = `16px ${font}`;
  const wrap = (text: string, max: number) => {
    const lines: string[] = [];
    let line = "";
    for (const character of text || "—") {
      if (character === "\n") {
        lines.push(line.trimEnd());
        line = "";
        continue;
      }
      if (line && ctx.measureText(line + character).width > max) {
        const space = line.lastIndexOf(" ");
        if (space > 0) {
          lines.push(line.slice(0, space));
          line = line.slice(space + 1);
        } else {
          lines.push(line);
          line = "";
        }
      }
      line += character;
    }
    lines.push(line);
    return lines;
  };
  const rows = statement.rows.map((row) => {
    const cells = [
      row.date,
      ...(!statement.personView ? [row.detail] : []),
      row.description,
      ...(!statement.personView ? [row.type] : []),
      inr(Math.abs(row.amount)),
      row.balance === undefined ? "—" : inr(row.balance),
    ];
    const lines = cells.map((cell, index) => wrap(cell, widths[index] - 28));
    return { row, lines, height: Math.max(...lines.map((cell) => cell.length)) * 24 + 24 };
  });
  const metadata = `${statement.period}${statement.search ? ` · Search: ${statement.search}` : ""}`;
  const metadataLines = wrap(metadata, width - 64);
  const headerHeight = 150 + metadataLines.length * 24;
  const height = headerHeight + 44 + rows.reduce((sum, row) => sum + row.height, 0) + 60;
  if (height > 30000) throw new Error("Choose a shorter date range to export this ledger as one image.");
  const scale = Math.min(2, 30000 / height, Math.sqrt(32_000_000 / (width * height)));
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  ctx.scale(scale, scale);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = "top";
  ctx.fillStyle = "#21201c";
  ctx.font = `600 26px ${font}`;
  // Names can be long; constrain the title without cutting off the table.
  ctx.fillText(`${statement.name} · Ledger`, 32, 28, width - 64);
  ctx.font = `16px ${font}`;
  ctx.fillStyle = "#63635e";
  ctx.fillText(statement.personView ? `${statement.name}’s view` : "Your view", 32, 68);
  metadataLines.forEach((line, index) => ctx.fillText(line, 32, 96 + index * 24));
  ctx.fillText(`Opening balance as on ${statement.openingDate}`, 32, headerHeight - 38);
  ctx.textAlign = "right";
  ctx.fillStyle = "#21201c";
  ctx.fillText(inr(statement.openingBalance), width - 32, headerHeight - 38);
  ctx.textAlign = "left";
  ctx.fillStyle = "#f1f0ee";
  ctx.fillRect(32, headerHeight, width - 64, 44);
  ctx.font = `600 14px ${font}`;
  let x = 32;
  headers.forEach((header, index) => {
    const right = index >= headers.length - 2;
    ctx.textAlign = right ? "right" : "left";
    ctx.fillStyle = "#63635e";
    ctx.fillText(header, x + (right ? widths[index] - 14 : 14), headerHeight + 14);
    x += widths[index];
  });
  let y = headerHeight + 44;
  ctx.font = `16px ${font}`;
  rows.forEach(({ row, lines, height }, index) => {
    if (index % 2 === 1) {
      ctx.fillStyle = "#faf9f8";
      ctx.fillRect(32, y, width - 64, height);
    }
    let x = 32;
    lines.forEach((cell, column) => {
      const isAmount = column === headers.length - 2;
      const right = column >= headers.length - 2;
      ctx.fillStyle = isAmount
        ? row.amount > 0
          ? "#008473"
          : row.amount < 0
            ? "#ce2c31"
            : "#63635e"
        : "#21201c";
      ctx.textAlign = right ? "right" : "left";
      cell.forEach((line, index) =>
        ctx.fillText(line, x + (right ? widths[column] - 14 : 14), y + 12 + index * 24),
      );
      x += widths[column];
    });
    y += height;
    ctx.fillStyle = "#e8e6e3";
    ctx.fillRect(32, y - 1, width - 64, 1);
  });
  ctx.textAlign = "left";
  ctx.fillStyle = "#63635e";
  ctx.font = `14px ${font}`;
  ctx.fillText(`${rows.length} ${rows.length === 1 ? "entry" : "entries"}`, 32, y + 22);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (value) => (value ? resolve(value) : reject(new Error("Could not create the ledger image."))),
      "image/png",
    ),
  );
  return blob;
}

export async function copyLedgerImage(statement: LedgerImage) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
    throw new Error(
      "Copying images is unavailable in this browser. Open the app in a browser that supports image copying.",
    );
  }
  try {
    // Start the clipboard write during the click; rendering may finish after user activation expires.
    await navigator.clipboard.write([new ClipboardItem({ "image/png": renderLedgerImage(statement) })]);
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotAllowedError") {
      throw new Error("Allow clipboard access in your browser, then try copying again.");
    }
    throw error;
  }
}
