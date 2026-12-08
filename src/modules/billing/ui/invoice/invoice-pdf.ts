/** PDF بسيط (A4، صفحة واحدة) فيه صورة الفاتورة. من غير مكتبة: الصورة JPEG (DCTDecode) جوه ملف PDF مكتوب بإيدينا. النص جوه الـ PDF مش قابل للتحديد (هو نفس الصورة). */
import { token } from '../../../../web/design-tokens';
const enc = (s: string) => new TextEncoder().encode(s);
export function buildImagePdf(jpeg: Uint8Array, w: number, h: number): Uint8Array<ArrayBuffer> {
  if (!(w > 0 && h > 0) || jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('bad image');
  const PW = 595, PH = 842, M = 28, k = Math.min((PW - 2 * M) / w, (PH - 2 * M) / h), dw = +(w * k).toFixed(2), dh = +(h * k).toFixed(2), x = +((PW - dw) / 2).toFixed(2), y = +(PH - M - dh).toFixed(2);
  const content = `q ${dw} 0 0 ${dh} ${x} ${y} cm /Im0 Do Q`;
  const parts: Uint8Array[] = [], offsets: number[] = [];
  let len = 0;
  const push = (b: Uint8Array) => { parts.push(b); len += b.length; };
  const obj = (n: number, head: string, stream?: Uint8Array) => {
    offsets[n] = len; push(enc(`${n} 0 obj\n${head}\n`));
    if (stream) { push(enc('stream\n')); push(stream); push(enc('\nendstream\n')); }
    push(enc('endobj\n'));
  };
  push(enc('%PDF-1.4\n'));
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`, jpeg);
  obj(5, `<< /Length ${content.length} >>`, enc(content));
  const xref = len;
  let t = 'xref\n0 6\n0000000000 65535 f \n';
  for (let i = 1; i <= 5; i++) t += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  push(enc(t + `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
  const out = new Uint8Array(len); let p = 0; for (const b of parts) { out.set(b, p); p += b.length; }
  return out;
}
/** PNG → PDF (A4): الصورة بتتحط على خلفية بيضا وتتحول JPEG جودة عالية. */
export async function pngToPdf(png: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(png), c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d'); if (!g) throw new Error('canvas');
  g.fillStyle = token('printPaper'); g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0); bmp.close?.();
  const jpg = await new Promise<Blob>((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('encode')), 'image/jpeg', 0.92));
  return new Blob([buildImagePdf(new Uint8Array(await jpg.arrayBuffer()), c.width, c.height)], { type: 'application/pdf' });
}
