import React from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowUp, ArrowDown, CheckSquare, Square, RotateCcw } from 'lucide-react';

export const ALL_COLUMNS = [
  { id: 'nik', label: 'NIK', defaultChecked: true },
  { id: 'name', label: 'Nama Karyawan', defaultChecked: true },
  { id: 'department', label: 'Departemen', defaultChecked: true },
  { id: 'section', label: 'Bagian', defaultChecked: false },
  { id: 'position', label: 'Jabatan', defaultChecked: false },
  { id: 'branch', label: 'Cabang / Lokasi', defaultChecked: false },
  { id: 'shift', label: 'Shift Kerja', defaultChecked: true },
  { id: 'date', label: 'Tanggal', defaultChecked: true },
  { id: 'checkIn', label: 'Jam Masuk', defaultChecked: true },
  { id: 'checkOut', label: 'Jam Pulang', defaultChecked: true },
  { id: 'lateMinutes', label: 'Telat (Menit)', defaultChecked: true },
  { id: 'overtime', label: 'Lembur (Jam)', defaultChecked: false },
  { id: 'statusCategory', label: 'Status Kehadiran', defaultChecked: true },
  { id: 'location', label: 'Lokasi GPS', defaultChecked: false },
  { id: 'notes', label: 'Catatan', defaultChecked: true },
  { id: 'scanSource', label: 'Sumber Scan', defaultChecked: false },
  { id: 'mode', label: 'Metode', defaultChecked: false }
];

export const DEFAULT_COLUMNS = ALL_COLUMNS.filter(c => c.defaultChecked).map(c => c.id);

export default function ColumnPicker({ selectedColumns = [], onChange }) {
  const { t } = useTranslation();
  const toggleColumn = (colId) => {
    if (selectedColumns.includes(colId)) {
      if (selectedColumns.length <= 1) return; // Keep at least one column
      onChange(selectedColumns.filter(id => id !== colId));
    } else {
      onChange([...selectedColumns, colId]);
    }
  };

  const moveUp = (index, e) => {
    e.stopPropagation();
    if (index === 0) return;
    const next = [...selectedColumns];
    const temp = next[index - 1];
    next[index - 1] = next[index];
    next[index] = temp;
    onChange(next);
  };

  const moveDown = (index, e) => {
    e.stopPropagation();
    if (index === selectedColumns.length - 1) return;
    const next = [...selectedColumns];
    const temp = next[index + 1];
    next[index + 1] = next[index];
    next[index] = temp;
    onChange(next);
  };

  const handleSelectAll = () => {
    onChange(ALL_COLUMNS.map(c => c.id));
  };

  const handleResetDefault = () => {
    onChange(DEFAULT_COLUMNS);
  };

  const handleClear = () => {
    onChange(['nik', 'name']);
  };

  return (
    <div className="bg-card border border-border rounded-xl p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
        <span className="text-xs font-semibold text-foreground/80">
          {t('exportDialog.pickAndOrderColumns', { count: selectedColumns.length, defaultValue: `Pilih & Urutkan Kolom (${selectedColumns.length} dipilih)` })}
        </span>
        <div className="flex items-center gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={handleSelectAll}
            className="text-blue-600 hover:text-blue-700 hover:underline font-medium"
          >
            {t('common.selectAll', 'Pilih semua')}
          </button>
          <span className="text-muted-foreground">·</span>
          <button
            type="button"
            onClick={handleResetDefault}
            className="text-foreground/70 hover:text-foreground hover:underline font-medium"
          >
            {t('common.default', 'Default')}
          </button>
          <span className="text-muted-foreground">·</span>
          <button
            type="button"
            onClick={handleClear}
            className="text-rose-600 hover:text-rose-700 hover:underline font-medium"
          >
            {t('common.clear', 'Kosongkan')}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5 max-h-56 overflow-y-auto pr-1">
        {ALL_COLUMNS.map((col) => {
          const isChecked = selectedColumns.includes(col.id);
          const orderIndex = selectedColumns.indexOf(col.id);

          return (
            <div
              key={col.id}
              onClick={() => toggleColumn(col.id)}
              className={`flex items-center justify-between p-2 rounded-lg border text-xs cursor-pointer transition-all ${
                isChecked
                  ? 'bg-blue-50/70 border-blue-200 text-blue-900 font-medium'
                  : 'bg-background border-border text-foreground/70 hover:bg-accent'
              }`}
            >
              <div className="flex items-center gap-2 truncate">
                {isChecked ? (
                  <CheckSquare className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                ) : (
                  <Square className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                )}
                <span className="truncate">{t(`exportDialog.columns.${col.id}`, col.label)}</span>
              </div>

              {isChecked && (
                <div className="flex items-center gap-0.5 shrink-0" onClick={e => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={(e) => moveUp(orderIndex, e)}
                    disabled={orderIndex === 0}
                    className="p-1 rounded hover:bg-blue-200/50 text-blue-800 disabled:opacity-30"
                    title={t('exportDialog.moveUp', 'Geser ke atas')}
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => moveDown(orderIndex, e)}
                    disabled={orderIndex === selectedColumns.length - 1}
                    className="p-1 rounded hover:bg-blue-200/50 text-blue-800 disabled:opacity-30"
                    title={t('exportDialog.moveDown', 'Geser ke bawah')}
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-[11px] text-muted-foreground italic">
        {t('exportDialog.columnOrderHint', 'Gunakan tombol panah untuk mengubah urutan kolom pada file Excel/CSV.')}
      </p>
    </div>
  );
}
