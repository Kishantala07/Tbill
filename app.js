(() => {
  "use strict";

  // Normalized ratios calibrated against the A4 landscape bill layout
  // (e.g., White.pdf 841.92 x 595.2 pt and Bill.pdf 1683.84 x 1190.4 pt).
  const A4_LANDSCAPE_SIZE = [841.92, 595.2];
  const LR_BOX_RATIO = {
    x: 705 / 841.92,
    maxWidth: 94 / 841.92,
    centerY: 431.5 / 595.2,
    defaultFontSize: 15 / 595.2,
    minFontSize: 7 / 595.2,
  };

  const form = document.getElementById("lr-form");
  const input = document.getElementById("lr-input");
  const submitBtn = document.getElementById("submit-btn");
  const printNumberBtn = document.getElementById("print-number-btn");
  const whatsappBtn = document.getElementById("whatsapp-btn");
  const statusEl = document.getElementById("status");

  let cachedTemplateBytes = null;
  let activePrintFrame = null;
  let activePrintUrl = null;

  function setStatus(message, type = "") {
    statusEl.textContent = message;
    statusEl.className = type ? `status ${type}` : "status";
  }

  function decodeBase64ToUint8Array(base64) {
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function getTemplateBytes() {
    if (!cachedTemplateBytes) {
      if (!window.BILL_PDF_BASE64) {
        throw new Error("PDF template data could not be loaded.");
      }
      cachedTemplateBytes = decodeBase64ToUint8Array(window.BILL_PDF_BASE64);
    }
    return cachedTemplateBytes;
  }

  function sanitizeFilenamePart(value) {
    const cleaned = value.replace(/[\\/:*?"<>|]+/g, "_").trim();
    return cleaned || "bill";
  }

  function triggerDownload(pdfBytes, filename) {
    const blob = new Blob([pdfBytes], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function drawLrNoOnPage(page, font, lrValue, textColor) {
    const { width, height } = page.getSize();
    const maxWidth = width * LR_BOX_RATIO.maxWidth;
    let fontSize = height * LR_BOX_RATIO.defaultFontSize;
    const minFontSize = height * LR_BOX_RATIO.minFontSize;

    const measuredAtDefault = font.widthOfTextAtSize(lrValue, fontSize);
    if (measuredAtDefault > maxWidth) {
      fontSize = Math.max(
        minFontSize,
        (maxWidth / measuredAtDefault) * fontSize
      );
    }

    // Center vertically inside the L.R. No. box (cap height ~0.72 * fontSize)
    const textY = height * LR_BOX_RATIO.centerY - (fontSize * 0.72) / 2;

    page.drawText(lrValue, {
      x: width * LR_BOX_RATIO.x,
      y: textY,
      size: fontSize,
      font,
      color: textColor,
    });
  }

  async function generatePdfWithLrNo(lrValue) {
    const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
    const templateBytes = getTemplateBytes();
    const pdfDoc = await PDFDocument.load(templateBytes);
    const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const textColor = rgb(0.86, 0.06, 0.06);

    for (const page of pdfDoc.getPages()) {
      drawLrNoOnPage(page, font, lrValue, textColor);
    }

    return pdfDoc.save();
  }

  async function generateNumberOnlyPdf(lrValue) {
    const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage(A4_LANDSCAPE_SIZE);
    const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    drawLrNoOnPage(page, font, lrValue, rgb(0, 0, 0));

    return pdfDoc.save();
  }

  function printPdfBytes(pdfBytes, filename, lrValue) {
    if (activePrintFrame) {
      activePrintFrame.remove();
      activePrintFrame = null;
    }
    if (activePrintUrl) {
      URL.revokeObjectURL(activePrintUrl);
      activePrintUrl = null;
    }

    const blob = new Blob([pdfBytes], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    activePrintUrl = url;

    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "1px";
    iframe.style.height = "1px";
    iframe.style.border = "0";
    iframe.style.opacity = "0";
    iframe.style.pointerEvents = "none";
    iframe.setAttribute("aria-hidden", "true");

    iframe.addEventListener("load", () => {
      setTimeout(() => {
        try {
          iframe.contentWindow.focus();
          iframe.contentWindow.print();
          setStatus(`Print dialog opened for L.R. No. ${lrValue}.`, "success");
        } catch (err) {
          console.error(err);
          const opened = window.open(url, "_blank", "noopener,noreferrer");
          if (opened) {
            setStatus(`Opened ${filename} in a new tab to print.`, "success");
          } else {
            triggerDownload(pdfBytes, filename);
            setStatus(
              `Downloaded ${filename}. Open it to print.`,
              "success"
            );
          }
        }
      }, 150);
    });

    iframe.src = url;
    document.body.appendChild(iframe);
    activePrintFrame = iframe;
  }

  function setButtonsDisabled(disabled) {
    submitBtn.disabled = disabled;
    printNumberBtn.disabled = disabled;
    whatsappBtn.disabled = disabled;
  }

  async function runPdfAction(actionHandler, pdfGenerator = generatePdfWithLrNo) {
    const lrValue = input.value.trim();

    if (!lrValue) {
      setStatus("Please enter an L.R. No. first.", "error");
      input.focus();
      return;
    }

    setButtonsDisabled(true);
    setStatus("Generating PDF...");

    try {
      const pdfBytes = await pdfGenerator(lrValue);
      const filename = `LR_${sanitizeFilenamePart(lrValue)}.pdf`;
      await actionHandler({ pdfBytes, filename, lrValue });
      input.select();
    } catch (err) {
      if (err && err.name === "AbortError") {
        setStatus("Share cancelled.");
        return;
      }
      console.error(err);
      setStatus("Could not generate PDF. Please check the console.", "error");
    } finally {
      setButtonsDisabled(false);
    }
  }

  async function sharePdfToWhatsApp({ pdfBytes, filename, lrValue }) {
    const pdfFile = new File([pdfBytes], filename, { type: "application/pdf" });
    const shareData = {
      files: [pdfFile],
      title: filename,
      text: `L.R. No. ${lrValue}`,
    };

    if (navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
      await navigator.share(shareData);
      setStatus(`Shared ${filename}`, "success");
      return;
    }

    // Fallback when OS/browser file-sharing is unavailable (e.g., file:// or unsupported desktop browser)
    triggerDownload(pdfBytes, filename);
    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(
      `L.R. No. ${lrValue}`
    )}`;
    window.open(whatsappUrl, "_blank", "noopener,noreferrer");
    setStatus(
      `Downloaded ${filename}. Attach it in the opened WhatsApp tab.`,
      "success"
    );
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    runPdfAction(({ pdfBytes, filename }) => {
      triggerDownload(pdfBytes, filename);
      setStatus(`Downloaded ${filename}`, "success");
    });
  });

  printNumberBtn.addEventListener("click", () => {
    runPdfAction(({ pdfBytes, lrValue }) => {
      const filename = `LR_${sanitizeFilenamePart(lrValue)}_number_only.pdf`;
      printPdfBytes(pdfBytes, filename, lrValue);
    }, generateNumberOnlyPdf);
  });

  whatsappBtn.addEventListener("click", () => {
    runPdfAction(sharePdfToWhatsApp);
  });

  window.addEventListener("DOMContentLoaded", () => {
    input.focus();
  });
})();
