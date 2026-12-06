"use client";

/**
 * Convierte una imagen externa a Data URL usando un canvas temporal con CORS.
 * Si el servidor externo no permite CORS, devuelve null para reemplazarla sin contaminar el canvas principal.
 */
async function tryImageToDataUrl(src: string, timeoutMs = 2500): Promise<string | null> {
  if (!src) return null;
  if (src.startsWith("data:") || src.startsWith("blob:")) return src;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    let settled = false;

    const done = (val: string | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const timer = setTimeout(() => done(null), timeoutMs);

    img.onload = () => {
      clearTimeout(timer);
      try {
        const w = img.naturalWidth || img.width || 64;
        const h = img.naturalHeight || img.height || 64;
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d");
        if (!ctx) return done(null);
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = c.toDataURL("image/png");
        done(dataUrl);
      } catch {
        done(null);
      }
    };

    img.onerror = () => {
      clearTimeout(timer);
      done(null);
    };

    img.src = src;
  });
}

/**
 * Clona un elemento HTML en un contenedor temporal visible (opacity: 1) fuera del viewport,
 * sanitiza imágenes externas para evitar SecurityError (tainted canvas) y devuelve un PNG Data URL.
 */
export async function captureElementToPngDataUrl(
  element: HTMLElement,
  widthPx = 794
): Promise<string> {
  const wrapper = document.createElement("div");
  wrapper.setAttribute("data-export-wrapper", "true");
  wrapper.style.position = "fixed";
  wrapper.style.left = "-12000px";
  wrapper.style.top = "0";
  wrapper.style.width = `${widthPx}px`;
  wrapper.style.background = "#ffffff";
  wrapper.style.zIndex = "-1";
  wrapper.style.pointerEvents = "none";
  wrapper.style.opacity = "1";
  wrapper.style.overflow = "visible";

  const clone = element.cloneNode(true) as HTMLElement;
  clone.removeAttribute("id");
  // Quitar clases que ocultan el elemento cuando está en modo ticket térmico
  clone.classList.remove("opacity-0", "fixed", "-left-[9999px]", "pointer-events-none", "print:hidden", "hidden");
  clone.style.position = "static";
  clone.style.left = "auto";
  clone.style.top = "auto";
  clone.style.opacity = "1";
  clone.style.display = "block";
  clone.style.visibility = "visible";
  clone.style.width = `${widthPx}px`;
  clone.style.maxWidth = `${widthPx}px`;
  clone.style.margin = "0";
  clone.style.boxShadow = "none";
  clone.style.transform = "none";

  wrapper.appendChild(clone);
  document.body.appendChild(wrapper);

  try {
    // Sanitizar imágenes dentro del clon para que nunca contaminen el canvas
    const images = Array.from(clone.querySelectorAll("img"));
    await Promise.all(
      images.map(async (img) => {
        const src = img.getAttribute("src") || "";
        const safeDataUrl = await tryImageToDataUrl(src);
        if (safeDataUrl) {
          img.removeAttribute("crossorigin");
          img.src = safeDataUrl;
        } else {
          // Reemplazar imagen bloqueada por CORS con un contenedor limpio
          const fallback = document.createElement("div");
          fallback.style.width = img.style.width || "100%";
          fallback.style.height = img.style.height || "100%";
          fallback.style.display = "flex";
          fallback.style.alignItems = "center";
          fallback.style.justifyContent = "center";
          fallback.style.background = "#f8fafc";
          fallback.style.color = "#94a3b8";
          fallback.style.fontSize = "10px";
          fallback.style.fontWeight = "700";
          fallback.textContent = "IMG";
          img.replaceWith(fallback);
        }
      })
    );

    // Pequeña pausa para que el navegador aplique el layout del clon
    await new Promise((r) => setTimeout(r, 80));

    const html2canvasPro = (await import("html2canvas-pro")).default;
    const canvas = await html2canvasPro(clone, {
      scale: 2,
      useCORS: true,
      allowTaint: false,
      backgroundColor: "#ffffff",
      logging: false,
      width: widthPx,
      windowWidth: widthPx + 40,
    });

    return canvas.toDataURL("image/png");
  } finally {
    wrapper.remove();
  }
}

/**
 * Descarga un Data URL PNG como archivo usando Blob (compatible con escritorio y móviles).
 */
export async function downloadDataUrlAsPng(dataUrl: string, filename: string): Promise<void> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = filename.endsWith(".png") ? filename : `${filename}.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
}

/**
 * Genera y descarga un archivo PDF A4 a partir de un PNG Data URL, con paginación automática.
 */
export async function downloadDataUrlAsPdf(dataUrl: string, filename: string): Promise<void> {
  const { jsPDF } = await import("jspdf");

  const img = new Image();
  img.src = dataUrl;
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
  });

  const pdf = new jsPDF("p", "mm", "a4");
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 8;
  const contentWidth = pageWidth - margin * 2;
  const contentHeight = (img.height * contentWidth) / img.width;

  if (contentHeight <= pageHeight - margin * 2) {
    pdf.addImage(dataUrl, "PNG", margin, margin, contentWidth, contentHeight, undefined, "FAST");
  } else {
    let heightLeft = contentHeight;
    let position = margin;

    pdf.addImage(dataUrl, "PNG", margin, position, contentWidth, contentHeight, undefined, "FAST");
    heightLeft -= pageHeight - margin * 2;

    while (heightLeft > 0) {
      position = heightLeft - contentHeight + margin;
      pdf.addPage();
      pdf.addImage(dataUrl, "PNG", margin, position, contentWidth, contentHeight, undefined, "FAST");
      heightLeft -= pageHeight - margin * 2;
    }
  }

  pdf.save(filename.endsWith(".pdf") ? filename : `${filename}.pdf`);
}
