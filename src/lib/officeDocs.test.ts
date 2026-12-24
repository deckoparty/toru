// @vitest-environment jsdom
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { docxHtml, xlsxHtml } from './officeDocs';

const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));

describe('office documents', () => {
  it('keeps headings, emphasis and tables of a docx without passing markup through', () => {
    const html = docxHtml(zip({ 'word/document.xml': '<w:document xmlns:w="w"><w:body>'
      + '<w:p><w:pPr><w:pStyle w:val="1"/></w:pPr><w:r><w:t>제목</w:t></w:r></w:p>'
      + '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>&lt;script&gt;</w:t></w:r></w:p>'
      + '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>칸</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>' }));
    expect(html).toBe('<h1>제목</h1><p><strong>&lt;script&gt;</strong></p><table><tr><td colspan="1"><p>칸</p></td></tr></table>');
  });
  it('reads shared strings, gaps and dates of an xlsx', () => {
    const html = xlsxHtml(zip({
      'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="가계부" r:id="a"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="a" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/sharedStrings.xml': '<sst><si><t>식비</t></si></sst>',
      'xl/styles.xml': '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
      'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" s="1"><v>46380</v></c></row></sheetData></worksheet>',
    }));
    expect(html).toBe('<h2>가계부</h2><table><tr><td>식비</td><td></td><td>2026-12-24</td></tr></table>');
  });
  it('rejects files that are not documents', () => {
    expect(() => docxHtml(zip({ 'a.txt': 'x' }))).toThrow();
    expect(() => xlsxHtml(strToU8('not a zip'))).toThrow();
  });
});
