import * as XLSX from 'xlsx';
import i18n from '../i18n';

/**
 * Wrapper around XLSX.writeFile that injects a DEMO_NOTICE sheet
 * when the app is running in demo mode. All Excel exports should
 * use this function instead of calling XLSX.writeFile directly.
 */
export function writeFileWithDemo(wb, filename, opts) {
  if (import.meta.env.VITE_DEMO_MODE === 'true') {
    try {
      if (wb && wb.SheetNames && wb.Sheets) {
        const lang = i18n?.language || 'id';
        const isIndo = lang.startsWith('id');
        const isKo = lang.startsWith('ko');
        const isZh = lang.startsWith('zh');

        const rows = isIndo ? [
          ['SMART ATTENDANCE PRO — VERSI DEMO'],
          [],
          ['Status:', 'VERSI DEMO / TRIAL'],
          ['Hubungi:', '082124130065 (WhatsApp)'],
          ['Pemberitahuan:', 'Dilarang menggunakan data ini untuk keperluan produksi.'],
          [],
          ['Silakan klik tab/sheet berikutnya di bagian bawah untuk melihat data.']
        ] : isKo ? [
          ['SMART ATTENDANCE PRO — 데모 버전'],
          [],
          ['상태:', '데모 / 체험판'],
          ['문의:', '082124130065 (WhatsApp)'],
          ['안내:', '본 데이터를 운영/실무 목적으로 사용하지 마십시오.'],
          [],
          ['데이터를 보려면 아래쪽 다음 시트 탭을 클릭하십시오.']
        ] : isZh ? [
          ['SMART ATTENDANCE PRO — 演示版本'],
          [],
          ['状态:', '演示 / 试用版'],
          ['联系:', '082124130065 (WhatsApp)'],
          ['通知:', '请勿将此数据用于生产环境。'],
          [],
          ['请点击底部的下一个工作表标签查看数据。']
        ] : [
          ['SMART ATTENDANCE PRO — DEMO VERSION'],
          [],
          ['Status:', 'DEMO / TRIAL VERSION'],
          ['Contact:', '082124130065 (WhatsApp)'],
          ['Notice:', 'Do not use this data for production purposes.'],
          [],
          ['Please click the next sheet tab below to view the exported data.']
        ];

        const ws = XLSX.utils.aoa_to_sheet(rows);
        ws['!cols'] = [{ wch: 20 }, { wch: 55 }];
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
