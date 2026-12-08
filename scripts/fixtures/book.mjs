// Text-based physical pages and padding exercise both extraction and the upload body limit.
export function syntheticBook() {
  const objects = [];
  const put = value => { objects.push(value); return objects.length; };
  put("<</Type/Catalog/Pages 2 0 R>>");
  put("<</Type/Pages/Count 395/Kids[" + Array.from({length:395}, (_,i) => (4+i*2)+" 0 R").join(" ") + "]>>");
  put("<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>");
  for (let page = 1; page <= 395; page++) {
    const heading = page === 198 ? "Chapter 10. Synthetic" : page === 223 ? "Part IV. Synthetic" : "";
    let stream = `BT /F1 12 Tf 20 150 Td (${heading} Physical page ${page}.) Tj ET`;
    if (page === 201) stream = "q 120 0 0 40 30 80 cm BI /W 1 /H 1 /CS /RGB /BPC 8 /F /AHx ID FF0000> EI Q";
    if (page === 202) stream += "\n0.2 0.4 0.8 rg 20 20 m 100 100 l 150 20 l f";
    if (page === 203) stream += "\n0.8 g 20 20 m 100 100 l 150 20 l f";
    if ([197, 200, 219, 223].includes(page)) {
      if (page === 200) stream += "\nq 120 0 0 40 30 80 cm BI /W 1 /H 1 /CS /RGB /BPC 8 /F /AHx ID FF0000> EI Q";
      stream += "\n0.2 0.4 0.8 rg 30 80 60 40 re f 0 g BT /F1 10 Tf 40 94 Td (Vector label) Tj ET";
      stream += `\nBT /F1 9 Tf 15 60 Td (Figure ${page}. Synthetic diagram.) Tj 0 -22 Td (Following passage.) Tj ET`;
    }
    put(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents ${objects.length+2} 0 R/Resources<</Font<</F1 3 0 R>>>>>>`);
    put(`<</Length ${stream.length}>>\nstream\n${stream}\nendstream`);
  }
  let pdf = "%PDF-1.4\n%" + "x".repeat(5 * 1024 * 1024) + "\n";
  const offsets = [0];
  objects.forEach((value,i) => { offsets.push(pdf.length); pdf += `${i+1} 0 obj\n${value}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += String(offset).padStart(10,"0") + " 00000 n \n";
  return Buffer.from(pdf + `trailer\n<</Root 1 0 R/Size ${offsets.length}>>\nstartxref\n${xref}\n%%EOF`);
}
