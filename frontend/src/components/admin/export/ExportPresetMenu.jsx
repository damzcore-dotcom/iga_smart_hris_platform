import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Bookmark, Plus, Trash2, Check, ChevronDown, Sparkles } from 'lucide-react';
import { exportAPI } from '../../../services/api';

export default function ExportPresetMenu({ currentConfig, onApplyPreset }) {
  const { t } = useTranslation();
  const [presets, setPresets] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');

  const loadPresets = async () => {
    try {
      setLoading(true);
      const res = await exportAPI.getPresets();
      if (res?.data) {
        setPresets(res.data);
      }
    } catch (err) {
      console.warn('Gagal memuat preset export:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPresets();
  }, []);

  const handleSelectPreset = (presetId) => {
    setSelectedPresetId(presetId);
    const found = presets.find(p => p.id === presetId);
    if (found) {
      onApplyPreset(found);
    }
  };

  const handleSaveCurrentAsPreset = async (e) => {
    e.preventDefault();
    if (!newPresetName.trim()) return;

    try {
      setLoading(true);
      const payload = {
        name: newPresetName.trim(),
        reportType: currentConfig.reportType,
        period: currentConfig.period,
        scope: currentConfig.scope,
        grouping: currentConfig.grouping,
        columns: currentConfig.columns,
        format: currentConfig.format,
        options: currentConfig.options
      };

      const res = await exportAPI.savePreset(payload);
      if (res?.data) {
        setPresets(prev => [...prev, res.data]);
        setSelectedPresetId(res.data.id);
        setIsSaving(false);
        setNewPresetName('');
      }
    } catch (err) {
      alert(`Gagal menyimpan preset: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleDeletePreset = async (presetId, e) => {
    e.stopPropagation();
    if (!window.confirm('Hapus preset ini?')) return;

    try {
      await exportAPI.deletePreset(presetId);
      setPresets(prev => prev.filter(p => p.id !== presetId));
      if (selectedPresetId === presetId) setSelectedPresetId('');
    } catch (err) {
      alert(`Gagal menghapus preset: ${err.message}`);
    }
  };

  return (
    <div className="bg-card border border-border rounded-xl p-3.5 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bookmark className="w-4 h-4 text-blue-600" />
          <span className="text-xs font-semibold text-foreground/80">
            {t('exportDialog.presetConfig', 'Preset Konfigurasi')}
          </span>
        </div>
        {!isSaving && (
          <button
            type="button"
            onClick={() => setIsSaving(true)}
            className="flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700 hover:underline"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('exportDialog.saveAsPreset', 'Simpan Sebagai Preset')}</span>
          </button>
        )}
      </div>

      {isSaving ? (
        <form onSubmit={handleSaveCurrentAsPreset} className="flex items-center gap-2">
          <input
            type="text"
            value={newPresetName}
            onChange={(e) => setNewPresetName(e.target.value)}
            placeholder={t('exportDialog.presetNamePlaceholder', 'Nama preset (mis. Rekap Produksi Bulanan)')}
            className="flex-1 px-3 py-1.5 text-xs bg-background border border-border rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
            autoFocus
          />
          <button
            type="submit"
            disabled={!newPresetName.trim() || loading}
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold disabled:opacity-50"
          >
            {t('common.save', 'Simpan')}
          </button>
          <button
            type="button"
            onClick={() => { setIsSaving(false); setNewPresetName(''); }}
            className="px-2 py-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            {t('common.cancel', 'Batal')}
          </button>
        </form>
      ) : (
        <div className="relative">
          <select
            value={selectedPresetId}
            onChange={(e) => handleSelectPreset(e.target.value)}
            className="w-full px-3 py-2 text-xs bg-background border border-border rounded-xl appearance-none pr-8 font-medium text-foreground/80 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
          >
            <option value="">-- {t('exportDialog.selectSavedPreset', 'Pilih preset tersimpan')} --</option>
            {presets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.isDefault ? `★ ${preset.name}` : preset.name}
              </option>
            ))}
          </select>
          <ChevronDown className="w-4 h-4 text-muted-foreground absolute right-2.5 top-2.5 pointer-events-none" />
        </div>
      )}

      {selectedPresetId && (
        <div className="flex items-center justify-between text-[11px] bg-accent/50 px-2.5 py-1.5 rounded-lg border border-border">
          <span className="text-foreground/70 truncate">
            {presets.find(p => p.id === selectedPresetId)?.description || t('exportDialog.customPresetActive', 'Preset kustom Anda aktif.')}
          </span>
          {!String(selectedPresetId).startsWith('preset_default_') && (
            <button
              type="button"
              onClick={(e) => handleDeletePreset(selectedPresetId, e)}
              className="text-rose-600 hover:text-rose-700 p-0.5 ml-2"
              title={t('exportDialog.deletePreset', 'Hapus preset ini')}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
