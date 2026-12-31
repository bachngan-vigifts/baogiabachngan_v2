// Bản xem trước mẫu in báo giá: chạy CHÍNH bộ tạo PDF (editable-pdf.js / hrc-pdf.js), chỉ thay tài liệu PDF bằng canvas,
// nên cột, ngắt trang và số tiền trên màn hình luôn khớp file tải về. Không lưu, không gửi dữ liệu báo giá đi đâu.
const css = color => color ? `rgb(${[color.red, color.green, color.blue].map(n => Math.round(n * 255)).join(',')})` : '';

/** Tài liệu PDF giả: cùng các lệnh vẽ của pdf-lib nhưng vẽ lên canvas. `fonts` = font pdf-lib thật, dùng để đo chữ. */
export function canvasDocument({ fonts, width, createCanvas }) {
  const pages = [];
  const pdf = {
    registerFontkit() {}, embedFont: async name => fonts[name], save: async () => null,
    addPage([w, h]) {
      const scale = width / w, canvas = createCanvas(Math.round(width), Math.round(h * scale)), c = canvas.getContext('2d');
      c.fillStyle = '#fff'; c.fillRect(0, 0, canvas.width, canvas.height); c.scale(scale, scale);
      pages.push(canvas);
      return {
        drawRectangle({ x, y, width: rw, height: rh, color, borderColor, borderWidth = 1 }) {
          if (color) { c.fillStyle = css(color); c.fillRect(x, h - y - rh, rw, rh); }
          if (borderColor) { c.strokeStyle = css(borderColor); c.lineWidth = borderWidth; c.strokeRect(x, h - y - rh, rw, rh); }
        },
        drawText(value, { x, y, size, font, color, ySkew }) {
          c.save(); c.font = `${font === fonts.bold ? 'bold ' : ''}${size}px "Times New Roman"`; c.fillStyle = css(color) || '#000';
          c.textBaseline = 'alphabetic'; c.textAlign = 'left';
          c.transform(1, 0, ySkew ? -Math.tan(ySkew.angle * Math.PI / 180) : 0, 1, x, h - y); c.fillText(value, 0, 0); c.restore();
        },
        drawImage(asset, { x, y, width: iw, height: ih }) { c.drawImage(asset.source, x, h - y - ih, iw, ih); }
      };
    }
  };
  const embed = async image => image && { source: image.source || image, width: image.naturalWidth || image.width, height: image.naturalHeight || image.height };
  return { pdf, embed, pages };
}

let metrics = null;
function pdfFonts() {
  return metrics ||= (async () => {
    const doc = await globalThis.PDFLib.PDFDocument.create(); doc.registerFontkit(globalThis.fontkit);
    const load = async file => { const r = await fetch('fonts/' + file); if (!r.ok) throw Error('Không tải được font PDF.'); return doc.embedFont(await r.arrayBuffer(), { subset: true }); };
    const [regular, bold] = await Promise.all(['TimesNewRoman.ttf', 'TimesNewRomanBold.ttf'].map(load));
    return { regular, bold };
  })().catch(error => { metrics = null; throw error; });
}

/**
 * `data` = báo giá đã duyệt đang mở (không bị sửa ở đây). Trả về hàm vẽ: ({format, layout, hideDiscount, width}) →
 * { pages: [canvas], fields } hoặc { html } (In nhanh). Ảnh và tiêu đề chỉ tải một lần cho mỗi lần mở form.
 */
export function createQuotePreview({ data, quickHtml, saleData, loadTools, loadFonts, loadImages, loadDisplayImage, loadBanner }) {
  const cache = new Map();
  const once = (name, load) => {
    if (!cache.has(name)) cache.set(name, load().catch(error => { cache.delete(name); throw error; }));
    return cache.get(name);
  };
  const createCanvas = (width, height) => Object.assign(document.createElement('canvas'), { width, height });
  const readable = () => once('images', () => loadImages(data.rows));
  return async ({ format, layout, hideDiscount, width }) => {
    if (format === 'quick') return { html: quickHtml(data, layout) };
    await Promise.all([loadTools(), loadFonts()]);
    const [images, banner, fonts] = await Promise.all([readable(), once('banner', loadBanner), pdfFonts()]);
    const fields = [], onField = field => fields.push(field);
    if (format === 'a4') {
      const state = { ...data, ...(data.type === 'HRC' ? { hideHrcDiscountColumn: !!hideDiscount } : {}), ...(data.type === 'B2B' ? { hideB2bDiscountColumn: !!hideDiscount } : {}) };
      // Ảnh không đọc được nội dung: lúc xuất cũng chuyển sang bản canvas này (printQuoteTemplate), nên xem trước theo đúng bản đó.
      if (data.rows.some((row, i) => row.image && !images[i])) {
        const shown = await once('display', () => Promise.all(data.rows.map(row => loadDisplayImage(row.image))));
        const rows = data.type === 'HRC' ? globalThis.EditableQuotePdf.hrcRows(state) : state.rows;
        return { pages: globalThis.HrcPdf.createPages({ layout, onField, state: { ...state, rows }, images: shown, banner, createCanvas }), fields };
      }
      const preview = canvasDocument({ fonts, width, createCanvas });
      await globalThis.EditableQuotePdf.create({ state, images, banner, layout, preview, onField, resources: { fonts: ['regular', 'bold'] } });
      return { pages: preview.pages, fields };
    }
    const [sale, module] = await Promise.all([once('sale', () => saleData(data)), import('./sale-quote-export.js')]);
    if (!banner) throw Error('Chưa tải được tiêu đề báo giá. Đóng form rồi mở lại.');
    const attach = list => module.canvasExportImages(list).map((image, i) => image && { ...image, source: list[i] });
    const encoded = await once('encoded', async () => ({ images: attach(images), banner: attach([banner])[0] }));
    const preview = canvasDocument({ fonts, width, createCanvas });
    await module.buildSalePdf(sale, { fonts: ['regular', 'bold'] }, { ...encoded, layout, preview, onField });
    return { pages: preview.pages, fields };
  };
}
