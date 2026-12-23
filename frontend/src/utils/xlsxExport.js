import * as XLSX from 'xlsx';

/**
 * Wrapper around XLSX.writeFile that injects a DEMO_NOTICE sheet
 * when the app is running in demo mode. All Excel exports should
 * use this function instead of calling XLSX.writeFile directly.
 */
export function writeFileWithDemo(wb, filename, opts) {
  if (import.meta.env.VITE_DEMO_MODE === 'true') {
    try {
      if (wb && wb.SheetNames && wb.Sheets) {
        const ws = XLSX.utils.aoa_to_sheet([
          ['🔶 SMART ATTENDANCE PRO — DEMO VERSION'],
          [],
          ['Status:', 'VERSI DEMO / TRIAL'],
          ['Hubungi:', '082124130065 (WhatsApp)'],
          ['Pemberitahuan:', 'Dilarang menggunakan data ini untuk keperluan produksi.'],
          [],
          ['⚠️ Silakan klik tab/sheet berikutnya di bagian bawah untuk melihat data.']
        ]);
        ws['!cols'] = [{ wch: 20 }, { wch: 50 }];
        if (!wb.SheetNames.includes('DEMO_NOTICE')) {
          wb.SheetNames.unshift('DEMO_NOTICE');
          wb.Sheets['DEMO_NOTICE'] = ws;
        }
      }
    } catch (err) {
      console.error('Failed to inject DEMO_NOTICE sheet:', err);
    }
  }
  return XLSX.writeFile(wb, filename, opts);
}
