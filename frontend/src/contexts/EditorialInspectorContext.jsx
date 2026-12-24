import React, { createContext, useContext, useState, useCallback } from 'react';

const EditorialInspectorContext = createContext({
  inspectedEmployee: null,
  dismissed: false,
  openInspector: () => {},
  autoOpenInspector: () => {},
  closeInspector: () => {},
  resetInspector: () => {},
});

/**
 * Normalizes either an Attendance row or an Employee row into a unified
 * Inspector payload so the right-side Editorial Inspector works seamlessly
 * across Attendance, Employees, Director, and Manager views.
 */
const normalizeInspectorPayload = (raw) => {
  if (!raw) return null;
  const emp = raw.employee || raw;
  return {
    id: emp.dbId || emp.id || raw.employeeId || null,
    employeeCode: emp.employeeCode || raw.employeeCode || raw.nik || '',
    name: emp.name || raw.employeeName || raw.name || 'Karyawan',
    dept: emp.department?.name || emp.dept || raw.dept || raw.department || '-',
    position: emp.position || raw.position || '-',
    section: emp.section || raw.section || '',
    status: emp.status || raw.employeeStatus || 'ACTIVE',
    fingerPrintId: emp.fingerPrintId || raw.fingerPrintId || null,
    faceStatus: emp.faceStatus || raw.faceStatus || null,
    leaveQuota: emp.leaveQuota ?? raw.leaveQuota ?? null,
    usedLeave: emp.usedLeave ?? raw.usedLeave ?? null,
    shiftName: emp.shift?.name || raw.shiftName || raw.shift || '',
    // Optional attendance snapshot when opened from Attendance table
    attendanceDate: raw.date || null,
    checkIn: raw.checkIn || null,
    checkOut: raw.checkOut || null,
    attendanceStatus: raw.statusCategory || raw.status || null,
    mode: raw.mode || null,
    lateMinutes: raw.lateMinutes ?? null,
  };
};

export const EditorialInspectorProvider = ({ children }) => {
  const [inspectedEmployee, setInspectedEmployee] = useState(null);
  const [dismissed, setDismissed] = useState(false);

  const openInspector = useCallback((raw) => {
    const normalized = normalizeInspectorPayload(raw);
    if (!normalized) return;
    setDismissed(false);
    setInspectedEmployee(normalized);
  }, []);

  // Auto-select first row on wide desktop (xl >= 1280px) unless user explicitly closed Inspector
  const autoOpenInspector = useCallback((raw) => {
    if (typeof window !== 'undefined' && window.innerWidth < 1280) return;
    const normalized = normalizeInspectorPayload(raw);
    if (!normalized) return;
    setDismissed((wasDismissed) => {
      if (!wasDismissed) {
        setInspectedEmployee((cur) => cur || normalized);
      }
      return wasDismissed;
    });
  }, []);

  const closeInspector = useCallback(() => {
    setDismissed(true);
    setInspectedEmployee(null);
  }, []);

  // Called on route change so the next page can auto-open its first row cleanly
  const resetInspector = useCallback(() => {
    setDismissed(false);
    setInspectedEmployee(null);
  }, []);

  return (
    <EditorialInspectorContext.Provider
      value={{
        inspectedEmployee,
        dismissed,
        openInspector,
        autoOpenInspector,
        closeInspector,
        resetInspector,
      }}
    >
      {children}
    </EditorialInspectorContext.Provider>
  );
};

export const useEditorialInspector = () => useContext(EditorialInspectorContext);
