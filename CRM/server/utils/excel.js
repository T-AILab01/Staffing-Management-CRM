const ExcelJS = require('exceljs');
const { badRequest } = require('./errors');

const sendWorkbook = async (res, filename, sheets) => {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Staffing Management CRM';
  workbook.created = new Date();

  const list = Array.isArray(sheets) ? sheets : [sheets];
  list.forEach(({ name, columns, rows }) => {
    const sheet = workbook.addWorksheet(String(name || 'Sheet1').slice(0, 31));
    sheet.columns = columns.map((col) => ({
      header: col.header,
      key: col.key,
      width: col.width || 20,
      style: col.style,
    }));
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } };
    sheet.getRow(1).height = 22;
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    rows.forEach((row) => sheet.addRow(row));
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  });

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/[^\w.-]/g, '_')}"`);
  await workbook.xlsx.write(res);
  res.end();
};

const readWorkbook = async (buffer) => {
  if (!buffer || !buffer.length) throw badRequest('An Excel file is required');
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch (err) {
    throw badRequest('Invalid Excel file. Please upload a valid .xlsx workbook.');
  }
  return workbook;
};

const sheetToRows = (worksheet) => {
  if (!worksheet) return { headers: [], rows: [] };
  const headers = [];
  const headerRow = worksheet.getRow(1);
  headerRow.eachCell((cell, colNumber) => {
    headers[colNumber] = String(cell.text || '').trim();
  });
  const rows = [];
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const record = {};
    let hasValue = false;
    headers.forEach((header, colNumber) => {
      if (!header) return;
      const value = row.getCell(colNumber).value;
      const normalized = value && typeof value === 'object' && value.text ? value.text : value;
      if (normalized !== undefined && normalized !== null && String(normalized).trim() !== '') {
        record[header] = typeof normalized === 'string' ? normalized.trim() : normalized;
        hasValue = true;
      }
    });
    if (hasValue) rows.push(record);
  });
  return { headers: headers.filter(Boolean), rows };
};

const parseDateCell = (value) => {
  if (!value) return null;
  if (value instanceof Date) return value;
  const text = String(value).trim();
  const iso = /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : null;
  const parsed = iso ? new Date(`${iso}T00:00:00.000Z`) : new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const parseNumberCell = (value) => {
  if (value === undefined || value === null || value === '') return undefined;
  const num = Number(String(value).replace(/,/g, ''));
  return Number.isFinite(num) ? num : undefined;
};

module.exports = { sendWorkbook, readWorkbook, sheetToRows, parseDateCell, parseNumberCell };
