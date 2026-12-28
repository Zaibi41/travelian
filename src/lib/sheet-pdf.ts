/** Downloads an on-screen A4 sheet as a PDF, drawn at full size whatever the preview's scale (one page per A4 height).
 *  The PDF libraries are large, so they load only when asked for. */
export async function downloadSheet(sheet: HTMLElement, fileName: string) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas"), import("jspdf")]);
  const stage = document.createElement("div");
  stage.style.cssText = "position:fixed;left:-10000px;top:0";
  stage.appendChild(sheet.cloneNode(true));
  document.body.appendChild(stage);
  try {
    await document.fonts?.ready;
    const canvas = await html2canvas(stage.firstElementChild as HTMLElement, { scale: 2, useCORS: true, logging: false });
    const pdf = new jsPDF({ unit: "mm", format: "a4" });
    const height = (canvas.height * 210) / canvas.width;
    const image = canvas.toDataURL("image/jpeg", 0.95);
    for (let page = 0; page * 297 < height - 1; page += 1) {
      if (page) pdf.addPage();
      pdf.addImage(image, "JPEG", 0, -297 * page, 210, height);
    }
    pdf.save(fileName);
  } finally {
    stage.remove();
  }
}
