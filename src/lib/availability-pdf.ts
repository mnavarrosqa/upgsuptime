import PDFDocument from "pdfkit";
import { reportMetrics, reportGroups, type ReportRow } from "@/lib/availability-report";

type Range = { from: Date; to: Date };
const colors = { ink: "#182c29", green: "#087957", muted: "#506761", pale: "#ecf4f0", line: "#dce6e1", red: "#b42337", blue: "#376b9c" };

const strings = {
  es: { title: "Informe de disponibilidad", scope: "Cliente", all: "Todos los clientes", unassigned: "Sin cliente", availability: "Disponibilidad", checks: "Comprobaciones", failed: "Fallidas", latency: "Respuesta promedio", detail: "Detalle por monitor", noData: "Sin datos", method: "Disponibilidad = comprobaciones exitosas / comprobaciones registradas, excluyendo mantenimiento. Se pondera por cantidad de comprobaciones, no por tiempo. Los períodos sin datos no implican disponibilidad. Latencia: promedio de respuestas exitosas. No constituye un SLA contractual. Se utiliza la asignación actual de clientes.", empty: "No hay monitores en esta selección.", page: "Página", max: "Escala de respuesta", notes: "Metodología" },
  en: { title: "Availability report", scope: "Client", all: "All clients", unassigned: "Unassigned", availability: "Availability", checks: "Checks", failed: "Failed", latency: "Average response", detail: "Monitor breakdown", noData: "No data", method: "Availability = successful recorded checks / recorded checks, excluding maintenance. Weighted by check count, not elapsed time. Missing samples do not imply uptime. Latency averages successful responses only. Not a contractual SLA. Current client assignments are used.", empty: "No monitors in this selection.", page: "Page", max: "Response scale", notes: "Methodology" },
};

export function availabilityPdf(rows: ReportRow[], range: Range, locale: "es" | "en", client: string | null): Promise<Buffer> {
  const t = strings[locale];
  const doc = new PDFDocument({ size: "A4", margin: 42, bufferPages: true, info: { Title: t.title, Author: "UPG Servicios" } });
  const output: Buffer[] = [];
  const completion = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => output.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(output)));
    doc.on("error", reject);
  });
  const left = 42, width = doc.page.width - 84, bottom = doc.page.height - 64;
  let y = 0;
  const num = (v: number) => v.toLocaleString(locale);
  const pct = (v: number | null) => v === null ? "—" : (v / 100).toLocaleString(locale, { style: "percent", maximumFractionDigits: 3 });
  const ms = (v: number | null) => v === null ? "—" : `${num(v)} ms`;
  // Standard PDF fonts support Spanish and Western European Latin glyphs.
  const safe = (s: string) => s.normalize("NFC").replace(/[^\x20-\x7e\xa0-\xff\u2013\u2014\u2018\u2019\u201c\u201d\u2022]/gu, "?");
  const txt = (s: string, x: number, yy: number, w: number, size = 10, color = colors.ink, bold = false) =>
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size).fillColor(color).text(safe(s), x, yy, { width: w });
  const date = (d: Date) => d.toLocaleString(locale, { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" });
  const bar = (x: number, yy: number, w: number, ratio: number | null, color: string) => {
    doc.roundedRect(x, yy, w, 5, 2).fill(colors.line);
    if (ratio !== null && ratio > 0) doc.roundedRect(x, yy, Math.min(w, w * ratio), 5, 1).fill(color);
  };
  function header() {
    doc.rect(0, 0, doc.page.width, 10).fill(colors.green);
    doc.roundedRect(left, 30, 26, 26, 6).fill(colors.ink);
    doc.save().translate(left+3, 33).scale(0.77).strokeColor("#ffffff").lineWidth(1.7).lineJoin("round").path("M 3 13 L 7 13 L 10 5 L 13 21 L 16 9 L 19 13 L 23 13").stroke().restore();
    txt("UPG Servicios", left+34, 32, 270, 15, colors.ink, true);
    txt("UPG Monitor", left+34, 49, 270, 9, colors.muted);
    doc.moveTo(left, 71).lineTo(left+width, 71).strokeColor(colors.line).stroke();
    y = 87;
  }
  function ensure(room: number) {
    if (y + room > bottom) { doc.addPage(); header(); }
  }
  header();
  txt(t.title, left, y, width, 23, colors.ink, true);
  y += 35;
  txt(`${t.scope}: ${client === null ? t.all : client || t.unassigned}`, left, y, width, 12, colors.ink, true);
  y = doc.y + 8;
  txt(`${date(range.from)} – ${date(range.to)} UTC`, left, y, width, 10, colors.muted);
  y = doc.y + 20;
  const summary = reportMetrics(rows);
  const cards = [[t.availability, pct(summary.availability)], [t.checks, num(summary.checks)], [t.failed, num(summary.failed)], [t.latency, ms(summary.avgMs)]];
  const cw = (width - 24) / 4;
  cards.forEach(([label, value], i) => {
    const x = left + i * (cw+8);
    doc.roundedRect(x, y, cw, 70, 7).fill(colors.pale);
    txt(label, x+9, y+9, cw-18, 9, colors.muted);
    txt(value, x+9, y+36, cw-18, 13, colors.ink, true);
  });
  y += 85;
  bar(left, y, width, summary.availability === null ? null : summary.availability/100, colors.green);
  y += 23;
  const maxMs = rows.reduce((max, r) => Math.max(max, reportMetrics([r]).avgMs ?? 0), 1);
  txt(t.detail, left, y, width, 15, colors.ink, true); y += 22;
  txt(`${t.availability}: 0–100%  |  ${t.max}: 0–${num(maxMs)} ms`, left, y, width, 9, colors.muted); y += 20;

  for (const group of reportGroups(rows)) {
    const heading = `${group.name ?? t.unassigned}  |  ${pct(group.metrics.availability)}`;
    doc.font("Helvetica-Bold").fontSize(10);
    const headingH = doc.heightOfString(safe(heading), { width: width-20 }) + 16;
    ensure(headingH + 76);
    doc.roundedRect(left, y, width, headingH, 5).fill(colors.pale);
    txt(heading, left+10, y+8, width-20, 10, colors.ink, true);
    y += headingH+8;
    for (const row of group.monitors) {
      const m = reportMetrics([row]);
      doc.font("Helvetica-Bold").fontSize(10);
      const nameH = doc.heightOfString(safe(row.name), { width: width - 15 });
      if (y + nameH + 57 > bottom) {
        doc.addPage(); header();
        txt(heading, left, y, width, 10, colors.ink, true);
        y = doc.y + 12;
      }
      txt(row.name, left, y, width-15, 10, colors.ink, true);
      y += nameH + 4;
      const half = (width - 24) / 2;
      txt(`${t.availability}: ${pct(m.availability)}`, left, y, half, 9, colors.muted);
      txt(`${t.latency}: ${ms(m.avgMs)}`, left+half+24, y, half, 9, colors.muted);
      bar(left, y+14, half, m.availability === null ? null : m.availability/100, colors.green);
      bar(left+half+24, y+14, half, m.avgMs === null ? null : m.avgMs/maxMs, colors.blue);
      txt(m.checks ? `${t.checks}: ${num(m.checks)}  |  ${t.failed}: ${num(m.failed)}` : t.noData, left, y+23, width, 9, m.failed ? colors.red : colors.muted);
      y += 43;
      doc.moveTo(left, y).lineTo(left+width, y).strokeColor(colors.line).stroke();
      y += 12;
    }
  }
  if (!rows.length) { txt(t.empty, left, y, width, 11, colors.muted); y += 25; }
  ensure(85);
  txt(t.notes, left, y, width, 11, colors.ink, true); y += 16;
  txt(t.method, left, y, width, 9, colors.muted);
  const pages = doc.bufferedPageRange();
  for (let i = pages.start; i < pages.start + pages.count; i++) {
    doc.switchToPage(i);
    // Keep footer above bottom margin to avoid PDFKit adding a new page.
    txt(`UPG Servicios  |  ${t.page} ${i+1} / ${pages.count}`, left, doc.page.height-60, width, 8, colors.muted);
  }
  doc.end();
  return completion;
}
