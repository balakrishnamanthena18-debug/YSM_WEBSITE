import React from 'react';

interface AdminPageShellProps {
  eyebrow: string;
  title: string;
  description: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

export function AdminPageShell({
  eyebrow,
  title,
  description,
  actions,
  children,
}: AdminPageShellProps) {
  return (
    <div className="p-6 sm:p-8 lg:p-10 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E3ECEA] pb-6">
        <div>
          <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#176B68] block mb-1">
            {eyebrow}
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111817]">
            {title}
          </h1>
          <p className="text-xs sm:text-sm text-[#586765] mt-1">{description}</p>
        </div>
        {actions && <div className="flex items-center gap-2.5 shrink-0">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

interface PendingSchemaNoticeProps {
  moduleName: string;
  reason: string;
  requiredTable: string;
  notes?: string;
}

export function PendingSchemaNotice({
  moduleName,
  reason,
  requiredTable,
  notes,
}: PendingSchemaNoticeProps) {
  return (
    <div className="rounded-2xl bg-white border border-amber-200 p-6 shadow-2xs space-y-3">
      <div className="flex items-center gap-2.5">
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold uppercase tracking-wider bg-amber-50 text-amber-800 border border-amber-200">
          Pending Migration Approval
        </span>
        <h2 className="text-base font-bold text-[#111817]">{moduleName}</h2>
      </div>
      <p className="text-sm text-[#586765] leading-relaxed">{reason}</p>
      <div className="rounded-xl bg-[#F8FAFA] border border-[#E3ECEA] px-4 py-3 text-xs font-mono text-[#111817]">
        Required PostgreSQL schema addition: <span className="font-bold text-[#176B68]">{requiredTable}</span>
      </div>
      {notes && <p className="text-xs text-[#586765]">{notes}</p>}
    </div>
  );
}
