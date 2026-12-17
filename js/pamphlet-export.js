/**
 * પેમ્ફ્લેટ એક્સપોર્ટ અને વ્હોટ્સએપ શેર મોડ્યુલ
 * html2canvas અને jsPDF દ્વારા ઉચ્ચ ગુણવત્તાવાળા 1:1 સ્ક્વેર ઈમેજ અને પીડીએફ ડાઉનલોડ
 */

/**
 * ક્લોન કરેલ પેમ્ફ્લેટ કાર્ડમાં રહેલી બધી ઈમેજ અને ફોન્ટ લોડ થાય તેની રાહ જુઓ
 */
async function waitForAssets(container) {
  if (document.fonts && document.fonts.ready) {
    try {
      await document.fonts.ready;
    } catch (e) {}
  }

  const images = Array.from(container.querySelectorAll('img'));
  await Promise.all(
    images.map(img => {
      if (img.complete && img.naturalWidth > 0) return Promise.resolve();
      return new Promise(resolve => {
        const done = () => resolve();
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
        setTimeout(done, 2500);
      });
    })
  );
}

/**
 * માત્ર પૂજા વિગત અને સામગ્રી કાર્ડ કન્ટેનરને ઓફ-સ્ક્રીન ક્લોન કરીને કેપ્ચર કરો
 * જેથી મોડલ સ્ક્રોલ, ટ્રાન્સફોર્મ કે આખા પેજનો સ્ક્રીનશોટ ન આવે
 */
async function captureCardContainer(element, { targetWidth = 960, scale = 2 } = {}) {
  const exportHost = document.createElement('div');
  exportHost.setAttribute('aria-hidden', 'true');
  exportHost.style.cssText = [
    'position: fixed',
    'left: -99999px',
    'top: 0',
    'width: auto',
    'height: auto',
    'margin: 0',
    'padding: 0',
    'background: transparent',
    'z-index: -1',
    'pointer-events: none',
    'opacity: 1',
    'visibility: visible'
  ].join(';');

  const clone = element.cloneNode(true);
  clone.removeAttribute('id');
  clone.style.width = `${targetWidth}px`;
  clone.style.maxWidth = `${targetWidth}px`;
  clone.style.margin = '0';
  clone.style.boxSizing = 'border-box';
  clone.style.transform = 'none';

  // Ensure hero banner stays horizontal in desktop card layout during export
  const heroBanner = clone.querySelector('.pamphlet-hero-banner');
  if (heroBanner) {
    heroBanner.style.flexDirection = 'row';
    heroBanner.style.textAlign = 'left';
  }
  const heroMeta = clone.querySelector('.pamphlet-hero-meta');
  if (heroMeta) {
    heroMeta.style.textAlign = 'left';
  }

  exportHost.appendChild(clone);
  document.body.appendChild(exportHost);

  try {
    await waitForAssets(clone);

    // If tall samagri list makes height much larger than width, widen slightly (up to 1120px)
    // so the card sits naturally balanced inside a 1:1 square frame
    const measuredHeight = clone.scrollHeight;
    if (measuredHeight > targetWidth * 1.15) {
      const balancedWidth = Math.min(1120, Math.max(targetWidth, Math.round(measuredHeight * 0.92)));
      clone.style.width = `${balancedWidth}px`;
      clone.style.maxWidth = `${balancedWidth}px`;
    }

    const rect = clone.getBoundingClientRect();
    const captureWidth = Math.ceil(rect.width);
    const captureHeight = Math.ceil(clone.scrollHeight);

    const cardCanvas = await window.html2canvas(clone, {
      scale,
      useCORS: true,
      backgroundColor: '#FFFDF8',
      logging: false,
      scrollX: 0,
      scrollY: 0,
      width: captureWidth,
      height: captureHeight,
      windowWidth: Math.max(captureWidth + 100, 1280),
      windowHeight: Math.max(captureHeight + 100, 1280)
    });

    return cardCanvas;
  } finally {
    if (exportHost.parentNode) {
      exportHost.parentNode.removeChild(exportHost);
    }
  }
}

/**
 * કેપ્ચર કરેલા કાર્ડને સુંદર પેડિંગ સાથે ચોરસ (1:1) કેનવાસમાં ગોઠવો
 */
function composeSquareCanvas(sourceCanvas, paddingRatio = 0.06, minPadding = 96) {
  const maxDim = Math.max(sourceCanvas.width, sourceCanvas.height);
  const pad = Math.max(minPadding, Math.round(maxDim * paddingRatio));
  const squareSize = maxDim + pad * 2;

  const squareCanvas = document.createElement('canvas');
  squareCanvas.width = squareSize;
  squareCanvas.height = squareSize;

  const ctx = squareCanvas.getContext('2d');
  // Warm cream background matching the Dharmik Light Theme
  ctx.fillStyle = '#FFFDF7';
  ctx.fillRect(0, 0, squareSize, squareSize);

  // Subtle decorative outer border inside the square frame
  const inset = Math.max(16, Math.round(pad * 0.25));
  ctx.strokeStyle = '#FDE68A';
  ctx.lineWidth = Math.max(3, Math.round(squareSize * 0.002));
  ctx.strokeRect(inset, inset, squareSize - inset * 2, squareSize - inset * 2);

  // Center the captured pooja card inside the 1:1 square
  const drawX = Math.round((squareSize - sourceCanvas.width) / 2);
  const drawY = Math.round((squareSize - sourceCanvas.height) / 2);

  ctx.save();
  ctx.shadowColor = 'rgba(139, 30, 15, 0.12)';
  ctx.shadowBlur = Math.round(pad * 0.45);
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = Math.round(pad * 0.14);
  ctx.drawImage(sourceCanvas, drawX, drawY);
  ctx.restore();

  return squareCanvas;
}

function getSafeFilename(poojaTitle, ext) {
  const cleanTitle = (poojaTitle || "Pooja_Pamphlet").replace(/[^a-zA-Z0-9\u0A80-\u0AFF]/g, '_');
  return `${cleanTitle}_Pamphlet.${ext}`;
}

function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => {
        if (blob) resolve(blob);
        else reject(new Error("PNG બ્લોબ બનાવવામાં નિષ્ફળ"));
      },
      'image/png',
      1.0
    );
  });
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = filename;
  link.href = url;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * 1:1 ચોરસ પેમ્ફ્લેટ PNG Blob તૈયાર કરો (ડાઉનલોડ અને WhatsApp શેર બંને માટે સમાન ઈમેજ)
 */
export async function generateSquarePamphletBlob(elementId) {
  const element = document.getElementById(elementId);
  if (!element) {
    throw new Error("પેમ્ફ્લેટ મળ્યું નથી");
  }
  if (!window.html2canvas) {
    throw new Error("html2canvas લાઇબ્રેરી લોડ થઈ નથી");
  }

  const cardCanvas = await captureCardContainer(element, { targetWidth: 960, scale: 2 });
  const squareCanvas = composeSquareCanvas(cardCanvas, 0.06, 96);
  const blob = await canvasToPngBlob(squareCanvas);
  return { blob, squareCanvas };
}

export async function downloadPamphletAsImage(elementId, poojaTitle = "Pooja_Pamphlet") {
  const safeFilename = getSafeFilename(poojaTitle, 'png');

  try {
    const { blob } = await generateSquarePamphletBlob(elementId);
    triggerBlobDownload(blob, safeFilename);
  } catch (error) {
    console.error("ઈમેજ ડાઉનલોડ કરવામાં ખામી:", error);
    alert("ફોટો બનાવવામાં સમસ્યા આવી. કૃપા કરીને ફરી પ્રયાસ કરો.");
  }
}

export async function sharePamphletImageOnWhatsApp(elementId, service, profile, notifyFn = null) {
  const poojaTitle = service?.title || "Pooja_Pamphlet";
  const safeFilename = getSafeFilename(poojaTitle, 'png');

  try {
    const { blob } = await generateSquarePamphletBlob(elementId);
    const file = new File([blob], safeFilename, { type: 'image/png' });

    // ૧. મોબાઈલ અને સપોર્ટેડ બ્રાઉઝરમાં સીધી PNG ઈમેજ ફાઈલ શેર કરો (Web Share API)
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: poojaTitle
        });
        return;
      } catch (shareErr) {
        if (shareErr && shareErr.name === 'AbortError') {
          return;
        }
        // અન્ય શેર એરર હોય તો નીચેના ડેસ્કટોપ ફોલબેક પર જાઓ
      }
    }

    // ૨. ડેસ્કટોપ ફોલબેક: ઈમેજ ક્લિપબોર્ડમાં કોપી + PNG ડાઉનલોડ + WhatsApp વેબ ખોલો
    let copiedToClipboard = false;
    if (navigator.clipboard && window.ClipboardItem) {
      try {
        await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })]);
        copiedToClipboard = true;
      } catch (clipErr) {
        copiedToClipboard = false;
      }
    }

    triggerBlobDownload(blob, safeFilename);

    const msg = copiedToClipboard
      ? 'ફોટો કોપી અને ડાઉનલોડ થઈ ગયો છે! હવે WhatsApp ચેટમાં Paste (Ctrl+V) કરીને મોકલો.'
      : 'ફોટો ડાઉનલોડ થઈ ગયો છે! હવે WhatsApp માં જઈને આ ફોટો અટેચ કરીને શેર કરો.';
    if (typeof notifyFn === 'function') {
      notifyFn(msg);
    } else {
      alert(msg);
    }

    window.open('https://web.whatsapp.com/', '_blank', 'noopener,noreferrer');
  } catch (error) {
    console.error("ઈમેજ શેર કરવામાં ખામી:", error);
    alert("ફોટો શેર કરવામાં સમસ્યા આવી. કૃપા કરીને ફરી પ્રયાસ કરો.");
  }
}

export async function downloadPamphletAsPDF(elementId, poojaTitle = "Pooja_Pamphlet") {
  const element = document.getElementById(elementId);
  if (!element) {
    alert("પેમ્ફ્લેટ મળ્યું નથી");
    return;
  }

  const safeFilename = `${poojaTitle.replace(/[^a-zA-Z0-9\u0A80-\u0AFF]/g, '_')}_Pamphlet.pdf`;

  try {
    if (!window.html2canvas) {
      throw new Error("html2canvas લાઇબ્રેરી લોડ થઈ નથી");
    }

    const { jsPDF } = window.jspdf || {};
    if (!jsPDF) {
      throw new Error("jsPDF લાઇબ્રેરી લોડ થઈ નથી");
    }

    const canvas = await captureCardContainer(element, { targetWidth: 900, scale: 2 });

    const imgData = canvas.toDataURL('image/jpeg', 0.95);
    const pdf = new jsPDF('p', 'mm', 'a4');
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = pdf.internal.pageSize.getHeight();
    const margin = 10;
    const availWidth = pdfWidth - margin * 2;
    const availHeight = pdfHeight - margin * 2;

    const imgWidth = canvas.width;
    const imgHeight = canvas.height;
    const ratio = Math.min(availWidth / imgWidth, availHeight / imgHeight);
    const renderWidth = imgWidth * ratio;
    const renderHeight = imgHeight * ratio;
    const xOffset = (pdfWidth - renderWidth) / 2;
    const yOffset = margin;

    pdf.addImage(imgData, 'JPEG', xOffset, yOffset, renderWidth, renderHeight);
    pdf.save(safeFilename);
  } catch (error) {
    console.error("PDF ડાઉનલોડ કરવામાં ખામી:", error);
    alert("PDF બનાવવામાં સમસ્યા આવી. કૃપા કરીને ફરી પ્રયાસ કરો.");
  }
}

function formatItemsAsBullets(rawText) {
  if (!rawText) return '';
  const items = String(rawText)
    .split(/[,،;\n]+/)
    .map(item => item.trim())
    .filter(Boolean);
  if (items.length === 0) return '';
  return items.map(item => `• ${item}`).join('\n');
}

export function formatPoojaWhatsAppMessage(service, profile) {
  if (!service) return '';

  const shastrijiName = profile?.name || 'શાસ્ત્રીજી જીતેન્દ્ર જોષી (જીતુભાઈ જોષી)';
  const shastrijiPhone = profile?.phone || '99252 64929';
  const descriptionParts = [service.subtitle, service.notes]
    .map(v => (v || '').trim())
    .filter(Boolean);

  const sections = [
    `।। શ્રી ગણેશાય નમઃ ।।`,
    `🕉️ *${service.title}*`,
    `📌 *વિભાગ:* ${service.category || 'ધાર્મિક વિધિ'}`,
    `💰 *દક્ષિણા/કિંમત:* ${service.price || 'દક્ષિણા માટે સંપર્ક કરો'}`
  ];

  if (descriptionParts.length > 0) {
    sections.push('', `📖 *વિગત અને મહત્વ:*`, descriptionParts.join('\n'));
  }

  const pujapoFormatted = formatItemsAsBullets(service.pujapo);
  if (pujapoFormatted) {
    sections.push('', `🌿 *પૂજાપો / મુખ્ય સામગ્રી:*`, pujapoFormatted);
  } else {
    sections.push('', `🌿 *પૂજાપો / મુખ્ય સામગ્રી:*`, `• સામગ્રી માટે શાસ્ત્રીજીનો સંપર્ક કરો.`);
  }

  const anajFormatted = formatItemsAsBullets(service.anajNaivedya);
  if (anajFormatted) {
    sections.push('', `🌾 *અનાજ અને નૈવેદ્ય (પ્રસાદ):*`, anajFormatted);
  }

  const taiyariFormatted = formatItemsAsBullets(service.taiyari);
  if (taiyariFormatted) {
    sections.push('', `🪔 *મૂર્તિ, વાસણ અને ઘરની તૈયારી:*`, taiyariFormatted);
  }

  sections.push(
    '',
    `----------------------------------`,
    `🙏 *${shastrijiName}*`,
    `📞 *સંપર્ક નંબર:* ${shastrijiPhone}`,
    `કર્મકાંડ, ધાર્મિક, સામાજિક તથા વ્રત વિધાન સંબંધિત આવશ્યક માર્ગદર્શન`
  );

  return sections.join('\n');
}

export function shareOnWhatsApp(service, profile) {
  if (!service) return;

  const message = formatPoojaWhatsAppMessage(service, profile);
  const fullMessage = encodeURIComponent(message);
  const whatsappUrl = `https://wa.me/?text=${fullMessage}`;
  window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
}
